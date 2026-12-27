import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { prepareDraft, finishRelease, replaceManifest, buildManifest } from './updater.mjs'

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)))
const tag = `v${version}`
const repo = { owner: 'owner', repo: 'project' }

function fixture() {
  const draft = { tag_name: tag, draft: true, id: 1, assets: [], created_at: '2026-01-01T00:00:00Z' }
  const updater = { tag_name: 'updater', draft: false, id: 2, assets: [] }
  const releases = [draft, updater]
  const files = new Map()
  const add = (release, name, data) => {
    const id = files.size + 1
    const bytes = Buffer.from(data)
    const asset = { name, id, size: bytes.length, state: 'uploaded' }
    release.assets.push(asset)
    files.set(id, bytes)
    return { data: asset }
  }
  const asset = id => releases.flatMap(item => item.assets).find(item => item.id === id)
  const release = id => releases.find(item => item.id === id)
  add(updater, 'latest.json', '{"version":"0.1.0"}')
  add(draft, `MCSTools_${version}_aarch64.dmg`, 'mac')
  for (const name of [
    `MCSTools_${version}_amd64.deb`, `MCSTools-${version}-1.x86_64.rpm`, `MCSTools_${version}_amd64.AppImage`,
    `MCSTools_${version}_x64_zh-CN.msi`, `MCSTools_${version}_x64-setup.exe`, 'MCSTools_aarch64.app.tar.gz',
  ]) {
    add(draft, name, name)
    add(draft, `${name}.sig`, `signed:${name}`)
  }
  const api = {
    listReleases: () => ({ data: releases }),
    getRelease: ({ release_id }) => ({ data: release(release_id) }),
    getReleaseAsset: ({ asset_id }) => ({ data: new Response(files.get(asset_id)).body }),
    getLatestRelease: () => ({ data: draft.draft ? { tag_name: 'v0.1.0', id: 3 } : draft }),
    getReleaseByTag: ({ tag }) => ({ data: releases.find(item => item.tag_name === tag && !item.draft) }),
    updateRelease: ({ release_id, ...changes }) => Object.assign(release(release_id), changes),
    uploadReleaseAsset: ({ release_id, name, data }) => {
      if (release_id === updater.id) assert.equal(draft.draft, false)
      return add(release(release_id), name, data)
    },
    deleteReleaseAsset: ({ asset_id }) => {
      for (const item of releases) item.assets = item.assets.filter(entry => entry.id !== asset_id)
    },
    updateReleaseAsset: ({ asset_id, name }) => { asset(asset_id).name = name },
  }
  const manifest = item => JSON.parse(files.get(item.assets.find(entry => entry.name === 'latest.json').id))
  const verify = (bytes, signature) => assert.equal(signature, `signed:${bytes}`, 'invalid signature')
  return { api, updater, draft, manifest, verify, files }
}

test('release preparation rejects mislabelled and already published builds', async () => {
  const { api, draft } = fixture()
  assert.equal(await prepareDraft(api, repo, tag), draft.id)
  await assert.rejects(prepareDraft(api, repo, 'v0.0.0'))
  draft.draft = false
  await assert.rejects(prepareDraft(api, repo, tag), /published/)
})

test('all installer signatures must match before publishing or switching the feed', async () => {
  const { api, draft, updater, manifest, verify, files } = fixture()
  const sig = draft.assets.at(-1)
  files.get(sig.id).fill(0)
  await assert.rejects(finishRelease(api, repo, tag, draft.id, verify), /invalid signature/)
  draft.assets.pop()
  await assert.rejects(buildManifest(api, repo, draft, { version }, verify), /Missing/)
  assert.equal(draft.draft, true)
  assert.equal(manifest(updater).version, '0.1.0')
})

test('publication retains all platform keys, direct links and a separate mirrored feed', async () => {
  const { api, draft, updater, manifest, verify } = fixture()
  await finishRelease(api, repo, tag, draft.id, verify)
  const direct = manifest(draft)
  assert.equal(Object.keys(direct.platforms).length, 9)
  assert.equal(draft.assets.length, 14)
  if (draft.draft) {
    assert.equal(manifest(updater).version, '0.1.0')
    return
  }
  const feed = manifest(updater)
  assert.equal(feed.version, version)
  for (const [key, { url, signature }] of Object.entries(direct.platforms)) {
    assert.ok(url.startsWith(`https://github.com/owner/project/releases/download/${tag}/`))
    assert.deepEqual(feed.platforms[key], { url: `https://ghcr.mcschematic.top/${url}`, signature })
  }
  await finishRelease(api, repo, tag, draft.id, verify)
  assert.equal(updater.assets.length, 1)
})

test('a failed promotion restores the old updater and cannot downgrade it', async () => {
  const { api, updater, draft, manifest } = fixture()
  draft.draft = false
  const rename = api.updateReleaseAsset
  api.updateReleaseAsset = args => {
    if (args.name === 'latest.json' && args.asset_id !== 1) throw Error('rename failed')
    rename(args)
  }
  await assert.rejects(replaceManifest(api, repo, updater, { version }), /rename failed/)
  assert.equal(manifest(updater).version, '0.1.0')
  await assert.rejects(replaceManifest(api, repo, updater, { version: '0.0.9' }), /newer/)
})
