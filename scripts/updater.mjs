import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'

const mirror = 'https://ghcr.mcschematic.top/'
const latest = 'latest.json'
const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8')

async function releaseConfig(tag) {
  const { version, plugins } = JSON.parse(await read('src-tauri/tauri.conf.json'))
  assert.match(tag, /^v\d+\.\d+\.\d+(?:-[\w.-]+)?$/)
  assert.equal(tag, `v${version}`)
  assert.equal(JSON.parse(await read('package.json')).version, version)
  assert.equal((await read('src-tauri/Cargo.toml')).match(/^version = "([^"]+)"/m)?.[1], version)
  // Only an explicitly prepared stable tag with its own release notes can go live.
  const notes = await read(`docs/releases/${tag}.md`).catch(error => {
    if (error.code !== 'ENOENT') throw error
    return ''
  })
  const marker = '<!-- publish:stable -->'
  const publish = notes.startsWith(marker) && !tag.includes('-')
  return { version, pubkey: plugins.updater.pubkey, notes: notes.replace(marker, '').trim(), publish }
}

export async function prepareDraft(api, repo, tag) {
  const config = await releaseConfig(tag)
  const { data: releases } = await api.listReleases({ ...repo, per_page: 100 })
  const matches = releases.filter(item => item.tag_name === tag)
  assert.ok(matches.length <= 1, `Ambiguous release ${tag}`)
  if (matches.length) {
    assert.ok(matches[0].draft, `Refusing to rebuild published release ${tag}`)
    return matches[0].id
  }
  const { data } = await api.createRelease({
    ...repo, tag_name: tag, name: `MCSTools ${tag}`, draft: true, body: config.notes,
  })
  return data.id
}

const download = async (api, repo, asset) => {
  const { data } = await api.getReleaseAsset({
    ...repo, asset_id: asset.id, headers: { accept: 'application/octet-stream' },
    request: { parseSuccessResponseBody: false },
  })
  const buffer = Buffer.from(await new Response(data).arrayBuffer())
  assert.equal(buffer.length, asset.size, `Incomplete asset ${asset.name}`)
  return buffer
}

const findAsset = (release, name) => {
  const asset = release.assets.find(item => item.name === name)
  assert.ok(asset?.state === 'uploaded' && asset.size > 0, `Missing or empty asset ${name}`)
  return asset
}

// Stage and read back the new file before touching the existing download URL.
export async function replaceManifest(api, repo, release, manifest) {
  const data = Buffer.from(JSON.stringify(manifest, null, 2))
  const old = release.assets.find(asset => asset.name === latest)
  if (!old) return upload(api, repo, release, latest, data)
  const previous = await download(api, repo, old)
  if (previous.equals(data)) return old
  assert.ok(release.draft || manifest.version.localeCompare(JSON.parse(previous).version, 'en', { numeric: true }) > 0,
    'Do not overwrite the current or a newer updater version')
  const id = randomUUID()
  const staged = await upload(api, repo, release, `pending-${id}.json`, data)
  const rename = (asset, name) => api.updateReleaseAsset({ ...repo, asset_id: asset.id, name })
  try {
    await rename(old, `previous-${id}.json`)
    await rename(staged, latest)
  } catch (error) {
    // A timeout can mean the server already applied the rename.
    const { data: current } = await api.getRelease({ ...repo, release_id: release.id })
    const live = current.assets.find(asset => asset.name === latest)
    if (!live) await rename(old, latest)
    if (live?.id !== staged.id) throw error
  }
  await api.deleteReleaseAsset({ ...repo, asset_id: old.id })
  return staged
}

async function verifyPackage(binary, signature, pubkey) {
  const cwd = await mkdtemp(join(tmpdir(), 'mcstools-signature-'))
  try {
    await writeFile(join(cwd, 'package'), binary)
    await writeFile(join(cwd, 'package.minisig'), Buffer.from(signature, 'base64'))
    await writeFile(join(cwd, 'updater.pub'), Buffer.from(pubkey, 'base64'))
    execFileSync('minisign', ['-V', '-p', 'updater.pub', '-m', 'package'], { cwd, stdio: 'inherit' })
  } finally {
    await rm(cwd, { recursive: true, force: true })
  }
}

// Preserve Tauri's generic keys as well as the installer-specific keys used by v2.
export async function buildManifest(api, repo, release, config, verify = verifyPackage) {
  const { version, pubkey, notes } = config
  assert.equal(release.tag_name, `v${version}`)
  const prefix = `MCSTools_${version}`
  findAsset(release, `${prefix}_aarch64.dmg`)
  const packages = [
    [`${prefix}_x64_zh-CN.msi`, 'windows-x86_64', 'windows-x86_64-msi'],
    [`${prefix}_x64-setup.exe`, 'windows-x86_64-nsis'],
    ['MCSTools_aarch64.app.tar.gz', 'darwin-aarch64', 'darwin-aarch64-app'],
    [`${prefix}_amd64.AppImage`, 'linux-x86_64', 'linux-x86_64-appimage'],
    [`${prefix}_amd64.deb`, 'linux-x86_64-deb'],
    [`MCSTools-${version}-1.x86_64.rpm`, 'linux-x86_64-rpm'],
  ]
  const platforms = {}
  for (const [name, ...targets] of packages) {
    const asset = findAsset(release, name)
    const signature = (await download(api, repo, findAsset(release, `${name}.sig`))).toString().trim()
    const url = `https://github.com/${repo.owner}/${repo.repo}/releases/download/${release.tag_name}/${name}`
    await verify(await download(api, repo, asset), signature, pubkey)
    for (const key of targets) platforms[key] = { signature, url }
  }
  return { version, notes, pub_date: release.created_at, platforms }
}

const upload = async (api, repo, release, name, data) => {
  const { data: asset } = await api.uploadReleaseAsset({
    ...repo, release_id: release.id, name, data,
    headers: { 'content-type': 'application/json', 'content-length': data.length },
  })
  assert.equal(asset.state, 'uploaded')
  assert.deepEqual(await download(api, repo, asset), data, `Read-back failed for ${name}`)
  return asset
}

export async function finishRelease(api, repo, tag, releaseId, verify = verifyPackage) {
  const config = await releaseConfig(tag)
  const { data: release } = await api.getRelease({ ...repo, release_id: releaseId })
  const manifest = await buildManifest(api, repo, release, config, verify)
  if (release.draft) await replaceManifest(api, repo, release, manifest)
  if (!config.publish) return

  // A rerun may resume after publication, but it must never demote a newer release.
  const { data: current } = await api.getLatestRelease(repo)
  if (current.id !== release.id) {
    assert.ok(config.version.localeCompare(current.tag_name.replace(/^v/, ''), 'en', { numeric: true }) > 0,
      `A newer release is live: ${current.tag_name}`)
  }
  if (release.draft) {
    await api.updateRelease({
      ...repo, release_id: release.id, draft: false, prerelease: false, make_latest: 'true', body: config.notes,
    })
  }
  const { data: live } = await api.getReleaseByTag({ ...repo, tag })
  assert.ok(!live.draft && !live.prerelease && live.id === release.id)
  const published = JSON.parse(await download(api, repo, findAsset(live, latest)))
  assert.deepEqual(published, manifest)
  const { data: updater } = await api.getReleaseByTag({ ...repo, tag: 'updater' })
  for (const target of Object.values(published.platforms)) target.url = mirror + target.url
  await replaceManifest(api, repo, updater, published)
}
