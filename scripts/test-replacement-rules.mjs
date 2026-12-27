import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import ts from 'typescript'

const source = readFileSync(new URL('../src/modules/replacement_rules.ts', import.meta.url), 'utf8')
const {outputText} = ts.transpileModule(source, {compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS}})
const exports = {}
new Function('exports', outputText)(exports)
const {replacementId, replacementProperties, nativeReplacementRules} = exports

test('manual IDs, mod names and properties are parsed without discarding malformed rows', () => {
  assert.equal(replacementId(' STONE '), 'minecraft:stone')
  assert.equal(replacementId('mod-id:wood/plank'), 'mod-id:wood/plank')
  for (const bad of ['', ':x','x:', 'x:y:z','x[a=1]']) assert.equal(replacementId(bad), '')
  assert.deepEqual(replacementProperties('axis=x\r\n\n waterlogged = false'), {axis:'x',waterlogged:'false'})
  for (const bad of ['axis','a=','a=b=c','a=b\na=c']) assert.equal(replacementProperties(bad),null)
})

test('queued replacement scopes and exact states remain separate in the IPC payload', () => {
  const source = {id:'minecraft:oak_log',properties:{axis:'x'}}
  const target = {id:'minecraft:spruce_log',properties:{axis:'z'}}
  const [brief,exact] = nativeReplacementRules(42,[{mode:0,source,target,quantity:3,global:false},
    {mode:1,source,target,quantity:1,global:true}])
  assert.equal(brief.global,false)
  assert.equal(brief.quantity,3)
  assert.equal(brief.original_id,source.id)
  assert.equal(brief.original_details,null)
  assert.equal(exact.global,true)
  assert.equal(exact.schematic_id,42)
  assert.equal(exact.replacement_id,null)
  assert.deepEqual(exact.replacement_details,{id:{name:target.id},properties:{axis:'z'}})
})
