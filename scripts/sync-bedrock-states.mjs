// Offline only. Pass the data/bedrock/1.21.111 directory from PrismarineJS/minecraft-data
// at b43925ca90babfd63745de4bbcd84feb35c1b40c. Never downloads files at build time.
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const input = process.argv[2]
if (!input) throw new Error('Pass the local data/bedrock/1.21.111 directory')
function load(file, sha256) {
  const bytes = readFileSync(join(input, file))
  assert.equal(createHash('sha256').update(bytes).digest('hex'), sha256, `Unexpected ${file}`)
  return JSON.parse(bytes)
}
const fromBedrock = load('blocksB2J.json', 'c31b6532431e39545efb17cf8fe08191e9e2b78f03b989a80bdbce4d16a33f2a')
const toBedrock = load('blocksJ2B.json', '5b46453b1013a274ed4cfcc2175c63c92094658c5aa55420f7cb3abbbad05dfd')
const states = load('blockStates.json', '634ac4230df9b664c61d85eda793f103700408f0fac81bf4405292605fd2ad50')
const allowed = new Set(states.map(({name, states, version}) => {
  assert.equal(version, 18168865)
  const props = Object.entries(states).map(([key, {type, value}]) => {
    const text = type === 'byte' ? String(Boolean(value)) : String(value)
    const inferred = /^(true|false)$/.test(text) ? 'byte' : /^-?\d+$/.test(text) ? 'int' : 'string'
    assert.equal(inferred, type, `NBT tag type for ${name}.${key}`)
    return `${key}=${text}`
  })
  return `minecraft:${name}[${props.join(',')}]`
}))
for (const [java, bedrock] of Object.entries(toBedrock)) {
  assert(allowed.has(bedrock), `Invalid state: ${java} -> ${bedrock}`)
  if (bedrock === 'minecraft:air[]') assert(/^minecraft:(void_|cave_)?air\[\]$/.test(java), java)
}
const b2j = new URL('../src-tauri/data/bedrock_blocks_b2j.json', import.meta.url)
const j2b = new URL('../src-tauri/data/bedrock_blocks_j2b.json', import.meta.url)
// Older structures still contain e.g. leaves[old_leaf_type=...]. Preserve read-only aliases.
const merged = { ...JSON.parse(readFileSync(b2j)), ...fromBedrock }
assert.equal(Object.keys(merged).length, 13496)
// PlantBlock is position-specific, not a palette property.
merged['minecraft:flower_pot[update_bit=0]'] = 'minecraft:flower_pot[]'
toBedrock['minecraft:grass[]'] = toBedrock['minecraft:short_grass[]']
for (const [path, data] of [[b2j, merged], [j2b, toBedrock]]) {
  const output = JSON.stringify(data, null, 2) + '\n'
  if (process.argv.includes('--check')) {
    assert(readFileSync(path, 'utf8').replaceAll('\r\n', '\n') === output, `Out of date: ${path}`)
  } else writeFileSync(path, output)
}
console.log(`Validated ${allowed.size} BE states, ${Object.keys(merged).length} inputs, ${Object.keys(toBedrock).length} outputs`)
