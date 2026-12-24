'use strict';
// A GUI save must not rewrite a low-pass type the flight controller reported.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { ROOT } = require('./harness');

const src = fs.readFileSync(path.join(ROOT, 'src', 'js', 'tabs', 'pid_tuning.js'), 'utf8');
const start = src.indexOf('TABS.pid_tuning.lowpassTypeToShow = ');
assert.ok(start >= 0, 'lowpassTypeToShow not found');
const end = src.indexOf('\n};', start) + 3;
const ctx = vm.createContext({ TABS: { pid_tuning: {} } });
vm.runInContext(src.slice(start, end), ctx);
const show = ctx.TABS.pid_tuning.lowpassTypeToShow;

const PT3 = 2;
const DEF = 0;

test('disabled filter on load keeps the reported type', () => {
    assert.strictEqual(show(PT3, DEF, false, [0, 0, 0, 0]), PT3);
});
test('pilot enables a filter that was off: default type', () => {
    assert.strictEqual(show(PT3, DEF, true, [0, 0, 0, 0]), DEF);
});
test('roll 0, pitch above 0: reported type kept (checkbox follows pitch)', () => {
    assert.strictEqual(show(PT3, DEF, true, [0, 0, 120, 0]), PT3);
});
test('scalar cutoff above 0: reported type kept', () => {
    assert.strictEqual(show(PT3, DEF, true, [100, 0, 0, 0]), PT3);
});
test('yaw-only cutoff keeps the reported type', () => {
    assert.strictEqual(show(PT3, DEF, true, [0, 0, 0, 90]), PT3);
});
test('handlers call the helper (no inline default fallback left)', () => {
    const calls = src.match(/TABS\.pid_tuning\.lowpassTypeToShow\(FILTER_CONFIG\./g) || [];
    assert.strictEqual(calls.length, 4);
    assert.ok(!/_hz_roll > 0\) \? FILTER_CONFIG\.\w+lowpass2?_type/.test(src));
});
