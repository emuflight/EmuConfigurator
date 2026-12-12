'use strict';
// The board stores the declination as [sign]dddmm; the GPS tab shows that conversion next to the field.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createContext, run } = require('./harness');

function show(degrees) {
    const ctx = createContext(['src/js/tabs/gps.js'], { TABS: {} });
    return run(ctx, `TABS.gps.declinationDisplay(${degrees})`);
}

test('-1.12 degrees is -1 deg 07 min, CLI -107', () => {
    assert.equal(show(-1.12), "-1°07'  (CLI: -107)");
});

test('positive and whole-degree values', () => {
    assert.equal(show(5.5), "5°30'  (CLI: 530)");
    assert.equal(show(12), "12°00'  (CLI: 1200)");
});

test('zero and sub-minute values carry no sign', () => {
    assert.equal(show(0), "0°00'  (CLI: 0)");
    assert.equal(show(-0.004), "0°00'  (CLI: 0)");
});

test('a value that is not a number shows nothing', () => {
    assert.equal(show(NaN), '');
});

test('west and east limits', () => {
    assert.equal(show(-180), "-180°00'  (CLI: -18000)");
    assert.equal(show(0.99), "0°59'  (CLI: 59)");
});
