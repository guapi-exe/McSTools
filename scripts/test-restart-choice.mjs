import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import * as vue from 'vue';

const source = readFileSync(new URL('../src/modules/chuck_update.ts', import.meta.url), 'utf8');
const {outputText} = ts.transpileModule(source, {compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}});
async function installed(fail = false) {
  const updater = {}, events = [], timers = new Map();
  const clock = {setInterval(fn) {timers.set(1, fn); return 1}, clearInterval(id) {timers.delete(id)}};
  const mock = {
    'vue': vue,
    '../i18n': {default:{global:{t: key => key}}},
    './others.ts': {toast:{info() {}, error() { events.push('error') }}},
    '@tauri-apps/plugin-updater': {check: async () => ({downloadAndInstall:async () => { events.push('install') }})},
    '@tauri-apps/plugin-process': {relaunch: async () => {events.push('restart'); if(fail) throw Error('failed')}}
  };
  new Function('exports', 'require', 'window', 'setTimeout', outputText)(updater, id => mock[id], clock, cb => cb());
  await updater.confirmUpdate();
  assert.equal(updater.restartDialog.value, true);
  assert.deepEqual(events,['install']);
  return {events,updater,tick: () => timers.get(1)?.()};
}

test('later dismisses the countdown; checking again allows an explicit restart only', async () => {
  const {updater,events,tick} = await installed();
  tick(); updater.restartDialog.value = false; tick(); tick();
  await updater.checkUpdate(false);
  assert.equal(updater.restartDialog.value, true);
  assert.equal(updater.restartCountdownSeconds.value, 0);
  assert.deepEqual(events, ['install']);
  await Promise.all([updater.restartNow(), updater.restartNow()]);
  assert.deepEqual(events, ['install','restart']);
});

test('automatic restart runs once and manual restart supersedes it', async () => {
  for (const manual of [true,false]) {
    const {updater,events,tick} = await installed();
    tick(); tick();
    assert.deepEqual(events, ['install']);
    if(manual) await updater.restartNow();
    tick();tick();
    assert.deepEqual(events, ['install','restart']);
  }
});

test('relaunch failure leaves the installed update ready for a manual retry', async () => {
  const {updater,events,tick} = await installed(true);
  await updater.restartNow();tick();tick();tick();
  assert.equal(updater.updateState.value, updater.UpdateState.Ready);
  assert.deepEqual(events,['install','restart','error']);
  assert.equal(updater.restarting.value,false);
});
