import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import ts from 'typescript'

async function resource(name) {
  const source = readFileSync(new URL(`../src/modules/3DBLOCKS/resources/${name}.ts`, import.meta.url),'utf8')
  const {outputText} = ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.ESNext}})
  return import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`)
}
const {layoutAtlas} = await resource('atlasLayout')
const {parseModAssets,validateTextureLinks} = await resource('modAssets')
const {iconItem} = await resource('IconSprites')

test('block icon aliases use bundled items without claiming other namespaces', () => {
  for (const [name, item] of Object.entries({redstone_wire:'redstone', oak_wall_sign:'oak_sign',
    soul_wall_torch:'soul_torch', piston_head:'piston', skeleton_wall_skull:'skeleton_skull',
    red_wall_banner:'red_banner', oak_wall_hanging_sign:'oak_hanging_sign'})) {
    assert.equal(iconItem(`minecraft:${name}`), `minecraft:${item}`)
    assert.equal(iconItem(`other:${name}`), `other:${name}`)
    const png = readFileSync(new URL(`../src/assets/icon/icon-exports-x32/minecraft__${item}.png`, import.meta.url))
    assert.equal(png.subarray(1,4).toString(), 'PNG')
  }
})

test('repacked vanilla frames retain exact coverage without overlap or wasted animation rows',()=>{
  const uv = JSON.parse(readFileSync(new URL('../src-tauri/data/resource/minecraft/assets/atlas/data.min.json', import.meta.url)))
  const rawUvMap = Object.fromEntries(Object.entries(uv).map(([key,[u,v,w,h]])=>[key,[u,v,u+w,v+(key.startsWith('block/') ? w : h)]]))
  const {size,frames} = layoutAtlas([{rawUvMap},{rawUvMap:{'test:block/extra':[16,16,32,32]}}])
  assert.equal(frames.length,Object.keys(uv).length+1)
  assert(size<=1024)
  const pixels = new Uint8Array(size*size)
  for(const {x,y,width,height} of frames) {
    assert(x>=0 && y>=0 && x+width<=size && y+height<=size)
    for(let row=y;row<y+height;row++) for(let col=x;col<x+width;col++) assert.equal(pixels[row*size+col]++,0)
  }
  for (const frame of [[-1,0,1,2],[0,0,0,5],[0,0,Infinity,1],[0,0,1,20000]]) {
    assert.throws(()=>layoutAtlas([{rawUvMap:{bad:frame}}]))
  }
})

function pack(files) {
  const parts=[]
  for(const [path,data] of Object.entries(files)) {
    const name = Buffer.from('assets/'+path), body = Buffer.isBuffer(data) ? data : Buffer.from(JSON.stringify(data))
    const header = Buffer.alloc(6)
    header.writeUInt16LE(name.length);header.writeUInt32LE(body.length,2)
    parts.push(header,name,body)
  }
  return Uint8Array.from(Buffer.concat(parts)).buffer
}
const base={'demo/blockstates/rail.json':{variants:{'':{model:'demo:block/rail'}}}}
const model='demo/models/block/rail.json'
test('only isolated static assets are accepted, not vanilla replacements or path traversal',()=>{
  const [result]=parseModAssets('rail.jar',pack({...base,[model]:{parent:'minecraft:block/cube_all',textures:{all:'demo:block/iron'}},
    'minecraft/blockstates/water.json':{variants:{}},'demo/models/../bad.json':{elements:[]},'demo/models/block/__proto__.json':{elements:[]}}))
  assert.equal(result.namespace,'demo')
  assert.deepEqual(Object.keys(result.models),['block/rail'])
  assert.deepEqual(Object.keys(result.definitions),['rail'])
})

test('malformed frames and oversized or cyclic local resources fail before preview',()=>{
  const read = extras => parseModAssets('broken.jar',pack({...base,...extras}))
  assert.throws(()=>parseModAssets('bad.jar',new ArrayBuffer(3)),/Truncated/)
  assert.throws(()=>parseModAssets('bad.jar',pack(base).slice(0,-1)),/Truncated/)
  assert.throws(()=>read({[model]:{parent:'demo:block/other'},'demo/models/block/other.json':{parent:'demo:block/rail'}}),/model chain/)
  assert.throws(()=>read({[model]:{elements:[],textures:{a:'#b',b:'#a'}}}),/texture chain/)
  assert.throws(()=>read({[model]:{parent:1,elements:[]}}),/Invalid parent/)
  assert.throws(()=>read({[model]:{elements:[],textures:{a:4}}}),/Invalid texture/)
  assert.throws(()=>read({[model]:{elements:Array(2049).fill({})}}),/size limit/)
  assert.throws(()=>validateTextureLinks({particle:'#all',all:'#particle'},'merged'),/texture chain/)
  const bad=Buffer.alloc(33)
  bad.writeUInt32BE(0x89504e47,0);bad.writeUInt32BE(0x0d0a1a0a,4);bad.write('IHDR',12);bad.writeUInt32BE(4096,16);bad.writeUInt32BE(4096,20)
  assert.throws(()=>read({'demo/textures/block/rail.png':bad}),/PNG size/)
})
