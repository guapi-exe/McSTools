import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';

const source = readFileSync(new URL('../src/modules/library_pages.ts', import.meta.url), 'utf8');
const {outputText} = ts.transpileModule(source, {compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS}});
const exports = {};
new Function('exports', outputText)(exports);
const {mergeRows, hasNextPage} = exports;

test('overlapping results do not duplicate IDs or collapse same-name blueprints', () => {
  const first = [{id: 81, name: 'Windmill'}, {id: 42, name: 'Windmill'}];
  const fresh = {id: 42, name: 'Mill'};
  const next = mergeRows(first, [fresh, {id: 13}, {id: 13}]);
  assert.deepEqual(next.map(item => item.id), [81, 42, 13]);
  assert.equal(next[1], fresh);
  assert.equal(first[1].name, 'Windmill');
});

test('a jumped-to page stops on the last page, even with missing earlier rows', () => {
  assert.equal(hasNextPage(4, 20, 20, 86), true);
  assert.equal(hasNextPage(5, 20, 6, 86), false);
  assert.equal(hasNextPage(5, 20, 20, 100), false);
  assert.equal(hasNextPage(2, 20, 0, 90), false);
});
