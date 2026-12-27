import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';

const source = readFileSync(new URL('../src/modules/blueprint_inspection.ts', import.meta.url), 'utf8');
const {outputText} = ts.transpileModule(source, {
  compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext},
});
const {compareMaterials, partitionPlan} = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`);

test('partition preview matches native X-major ordering and puts remainders on the last edge', () => {
  assert.deepEqual(partitionPlan('13,5,11', 3, 4).map(p => [p.width,p.height,p.length]), [
    [6,5,5],[6,5,6],[7,5,5],[7,5,6],
  ]);
  for (const method of [1,2,3]) {
    for (const count of method === 3 ? [4,9,16,25] : [2,4,8,16]) {
      const parts = partitionPlan('41,23,37',method,count);
      assert.equal(parts.length, count);
      assert.equal(parts.reduce((sum,p) => sum + p.width*p.height*p.length, 0), 41*23*37);
    }
  }
  for (const args of [['1,2,3',1,2], ['9,1,3',2,2], ['8,8,8',3,2], ['2,3,2',3,9], ['',1,4]]) {
    assert.deepEqual(partitionPlan(...args), []);
  }
});

test('material comparison is repeatable without rewriting stored quantities', () => {
  const block = (id, num) => Object.freeze({id, num, zh_cn:id});
  const current = [block('stone', 8), block('wood', 13), block('gold', 1)];
  const previous = [block('stone', 10), block('wool', 6), block('gold', 1)];
  for (let run=0; run<2; run++) {
    assert.deepEqual(compareMaterials(current, previous).map(({id,before,num,delta}) => [id,before,num,delta]), [
      ['wood',0,13,13], ['wool',6,0,-6], ['stone',10,8,-2], ['gold',1,1,0],
    ]);
  }
});
