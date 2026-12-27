import {execFileSync} from 'node:child_process'
import {createHash, randomUUID} from 'node:crypto'
import {chmod, mkdir, readFile, rename, rm, writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {fileURLToPath, pathToFileURL} from 'node:url'

// This release's built-in exclusion list leaves libwayland-client.so.0 to
// the host Mesa driver. Tauri CLI 2.4 otherwise downloads its older mirror.
const release = '1-alpha-20251107-1'
const tools = {
  x86_64: ['x86_64', 'c20cd71e3a4e3b80c3483cef793cda3f4e990aca14014d23c544ca3ce1270b4d'],
  aarch64: ['aarch64', '620095110d693282b8ebeb244a95b5e911cf8f65f76c88b4b47d16ae6346fcff'],
  armv7: ['armhf', 'e359161979fa4bee50b92ce7102fb510299caebf34f711d983fba7a8f4bb1c2e'],
  i686: ['i386', 'a2a88d142aac42db779483ca07c10dbf318b27f514691107fc88a202faae17b5'],
}
const sha256 = data => createHash('sha256').update(data).digest('hex')

export async function prepareLinuxdeploy(targetDir, arch, fetchRelease = fetch) {
  const tool = tools[arch]
  if (!tool) return // Let Tauri handle architectures outside its AppImage targets.
  const [assetArch, digest] = tool
  const cache = join(targetDir, '.tauri')
  // Tauri CLI 2.4.1 uses "i383" as its local filename for the i686 target.
  const file = join(cache, `linuxdeploy-${arch === 'i686' ? 'i383' : arch}.AppImage`)
  try {
    const cached = await readFile(file)
    // The bundler clears these three AppImage magic bytes after each run.
    if (cached.length > 10 && cached.subarray(8, 11).every(byte => byte === 0)) cached.set([65, 73, 2], 8)
    if (sha256(cached) === digest) {
      await chmod(file, 0o755)
      return
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  const url = `https://github.com/linuxdeploy/linuxdeploy/releases/download/${release}/linuxdeploy-${assetArch}.AppImage`
  const response = await fetchRelease(url)
  if (!response.ok) throw new Error(`Failed to fetch linuxdeploy (${response.status})`)
  const data = Buffer.from(await response.arrayBuffer())
  if (sha256(data) !== digest) throw new Error(`Invalid linuxdeploy checksum for ${assetArch}`)
  await mkdir(cache, {recursive: true})
  const temporary = `${file}.${randomUUID()}.tmp`
  try {
    await writeFile(temporary, data, {flag: 'wx', mode: 0o755})
    await rename(temporary, file)
  } finally {
    await rm(temporary, {force: true})
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const cwd = fileURLToPath(new URL('../src-tauri/', import.meta.url))
  const metadata = JSON.parse(execFileSync('cargo', ['metadata', '--format-version', '1', '--no-deps'], {cwd, encoding: 'utf8'}))
  const arch = process.env.TAURI_ENV_TARGET_TRIPLE?.split('-')[0]
    ?? ({x64: 'x86_64', arm64: 'aarch64', ia32: 'i686', arm: 'armv7'}[process.arch])
  await prepareLinuxdeploy(metadata.target_directory, arch)
}
