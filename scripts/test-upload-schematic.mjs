import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';

const source = readFileSync(new URL('../src/modules/upload_schematic.ts', import.meta.url), 'utf8').replace(/^import .*;\r?\n/gm, '');
const {outputText} = ts.transpileModule(source, {compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS}});
function fixture(invoke = async () => {}) {
  const state = {value: {schematics: 10}};
  const intervals = new Map();
  let next = 0;
  const window = {setInterval: fn => { intervals.set(++next, fn); return next; }, clearInterval: id => intervals.delete(id)};
  const result = {};
  const selection = {value: 42};
  const refreshed = [];
  new Function('exports', 'ref', 'invoke', 'userData', 'toast', 'fetch_data', 'schematic_id', 'window', 'console', outputText)(
    result, value => ({value}), invoke, state, {info() {}, error() {}, success() {}}, async id => refreshed.push(id), selection, window, {error() {}},
  );
  return {...result, state, intervals, selection, refreshed};
}
const file = name => ({name, size: 3, arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer});
function unpack(body) {
  assert.ok(body instanceof Uint8Array);
  const size = new DataView(body.buffer).getUint32(0, true);
  assert.deepEqual([...body.slice(4+size)], [1,2,3]);
  return JSON.parse(new TextDecoder().decode(body.subarray(4,4+size)));
}

test('import validates the whole selection before reading any unsupported input', async () => {
  let reads = 0;
  const f = fixture();
  for (const name of ['extensionless', '.nbt', 'preview.litematic.txt', 'strange.zip', 'json']) {
    f.files.value = ['good.nbt', name].map(name => ({name, size: 2, arrayBuffer: async () => {reads++;}}));
    await f.handleUpload(-1);
    assert.equal(f.uploadStatus.value, 'error');
    assert.ok(f.uploadError.value.includes(name));
  }
  assert.equal(reads, 0);
  assert.ok(['a.NBT', 'b.LITEMATIC', 'c.schem', 'd.json', 'e.MCSTRUCTURE', 'f.schematic', 'g.BP'].every(name => f.isBlueprintFile({name})));
});

test('oversized inputs fail before File.arrayBuffer or native IPC is called', async () => {
  let reads = 0, calls = 0;
  const f = fixture(async () => { calls++; });
  f.files.value = [{name: 'large.schematic', size: 256 * 1024 * 1024 + 1, arrayBuffer: async () => { reads++; }}];
  await f.handleUpload(-1);
  assert.equal(reads, 0); assert.equal(calls, 0);
  assert.equal(f.uploadStatus.value, 'error');
  assert.match(f.uploadError.value, /256 MiB/);
  assert.equal(f.state.value.schematics, 10);
});

test('a failed batch keeps successful imports counted and the library invalidated', async () => {
  let calls = 0;
  const f = fixture(async () => { if (++calls === 2) throw 'Invalid NBT structure'; });
  f.files.value = [file('a.nbt'), file('broken.nbt')];
  await f.handleUpload(-1);
  assert.equal(calls, 2);
  assert.equal(f.state.value.schematics, 11);
  assert.equal(f.localSchematicsRefreshVersion.value, 1);
  assert.equal(f.uploadError.value, 'Invalid NBT structure');
});

test('a damaged file and an oversized file do not block later valid directory entries', async () => {
  const names = [];
  const f = fixture(async (_, body) => {
    const {name} = unpack(body);
    names.push(name);
    if (name === 'damaged.schem') throw new Error('Invalid NBT structure');
  });
  let readOversized = false;
  f.files.value = [file('first.bp'), file('damaged.schem'),
    {name:'huge.nbt', size:256 * 1024 * 1024 + 1, arrayBuffer(){readOversized=true;}}, file('last.litematic')];
  assert.equal(await f.handleUpload(-1), 2);
  assert.deepEqual(names, ['first.bp','damaged.schem','last.litematic']);
  assert.equal(readOversized, false);
  assert.equal(f.uploadStatus.value, 'error');
  assert.equal(f.uploadError.value, 'Invalid NBT structure');
  assert.equal(f.state.value.schematics, 12);
  assert.equal(f.localSchematicsRefreshVersion.value, 2);
});

test('updates do not count as new blueprints and retry clears old reset timers', async () => {
  const f = fixture();
  f.files.value = [file('a.nbt')];
  await f.handleUpload(42);
  assert.equal(f.state.value.schematics, 10);
  const old = f.progressTimer.value;
  await f.handleUpload(42);
  assert.equal(f.intervals.has(old), false);
  assert.equal(f.intervals.size, 1);
  assert.equal(f.state.value.schematics, 10);
});

test('finishing an old update never reopens it over a newer selection', async () => {
  const f = fixture(async () => { f.selection.value = 124; });
  f.files.value = [file('update.nbt')];
  await f.handleUpload(42);
  assert.deepEqual(f.refreshed, []);
  assert.equal(f.localSchematicsRefreshVersion.value, 1);
});

test('upload snapshots its queue and ignores duplicate submissions while busy', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const names = [];
  const f = fixture(async (_command, args) => { names.push(unpack(args).name); if (names.length === 1) await gate; });
  f.files.value = [file('a.nbt'), file('b.nbt')];
  const running = f.handleUpload(-1);
  await Promise.resolve();
  f.files.value = [file('replacement.nbt')];
  await f.handleUpload(-1);
  release(); await running;
  assert.deepEqual(names, ['a.nbt', 'b.nbt']);
  assert.equal(f.state.value.schematics, 12);
});

test('binary import retains relative paths and applies duplicate decisions to this batch only', async () => {
  const received = [];
  const f = fixture(async (_, body) => {
    const meta = unpack(body); received.push(meta);
    return {id:42, duplicate:!meta.keep_duplicate && meta.name !== 'new.bp'};
  });
  f.files.value = [{...file('桥.bp'), webkitRelativePath:'水乡/河边/桥.bp'}, file('old.bp'), file('new.bp')];
  const run = f.handleUpload(-1);
  await new Promise(setImmediate);
  assert.deepEqual(f.duplicateImport.value,{name:'桥.bp',id:42,remaining:2});
  f.applyToDuplicates.value = true;
  f.resolveDuplicate(false);
  await run;
  assert.equal(received[0].folder, '水乡/河边');
  assert.equal(received.length, 3);
  assert.equal(f.state.value.schematics, 11);
  assert.equal(f.localSchematicsRefreshVersion.value, 1);
  f.files.value = [file('old.bp')];
  const retry = f.handleUpload(-1);
  await new Promise(setImmediate);
  assert.equal(f.duplicateImport.value.id,42);
  f.resolveDuplicate(true);
  await retry;
  assert.equal(received.at(-1).keep_duplicate,true);
  assert.equal(f.state.value.schematics,12);
});
