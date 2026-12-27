import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {mat4, vec3} from 'gl-matrix';
import ts from 'typescript';

const source = readFileSync(new URL('../src/modules/3DBLOCKS/runtime/viewPresets.ts', import.meta.url), 'utf8');
const {outputText} = ts.transpileModule(source, {compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS}});
const api = {};
new Function('exports', 'require', outputText)(api, createRequire(import.meta.url));
const {resolveOrbitViewPreset: fit, OrbitViewPreset, VIEW_FOV} = api;

test('only reset adapts the camera to the broad face of a thin map or mural', () => {
  for (const [size, face] of [[[128, 1, 256], 'top'], [[128, 128, 1], 'front'], [[2, 96, 128], 'side']]) {
    assert.deepEqual(fit(size, 'reset'), fit(size, face));
    assert.notEqual(fit(size, 'isometric').yRotation, fit(size, 'reset').yRotation);
  }
  const building = fit([36, 21, 30], 'reset');
  assert.ok(building.xRotation > 0 && building.xRotation < Math.PI / 4);
  assert.deepEqual(building.focus, [18, 10.5, 15]);
});

test('all eight corners remain inside the frame with both wide and narrow inspectors', () => {
  for (const size of [[1,1,1], [128,1,128], [36,21,30], [1,256,64], [512,11,3], [5,375,7], [512,512,512]]) {
    for (const aspectRatio of [.1, .6, 1, 625/385, 917/535, 3.5]) {
      for (const preset of Object.values(OrbitViewPreset)) {
        const {xRotation, yRotation, viewDist, focus} = fit(size, preset, {aspectRatio});
        const m = mat4.perspective(mat4.create(), VIEW_FOV, aspectRatio, .1, Infinity);
        mat4.translate(m, m, [0, 0, -viewDist]);
        mat4.rotateX(m, m, xRotation);
        mat4.rotateY(m, m, yRotation);
        mat4.translate(m, m, focus.map(v => -v));
        for (const x of [0,size[0]]) for (const y of [0,size[1]]) for (const z of [0,size[2]]) {
          const [u, v, depth] = vec3.transformMat4(vec3.create(), [x,y,z], m);
          assert.ok(Math.max(Math.abs(u), Math.abs(v)) < 1 && depth > -1 && depth < 1,
            `${preset} ${size} @ ${aspectRatio}: ${[u,v,depth]}`);
        }
      }
    }
  }
});
