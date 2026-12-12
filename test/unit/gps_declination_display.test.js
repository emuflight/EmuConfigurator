'use strict';
// The board keeps the declination in tenths of a degree (CLI -1.1 degrees = -11); the GPS tab rounds to one decimal.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createContext, run } = require('./harness');

function show(degrees) {
    const ctx = createContext(['src/js/tabs/gps.js'], { TABS: {} });
    return run(ctx, `TABS.gps.declinationDisplay(${degrees})`);
}

function tenths(degrees) {
    const ctx = createContext(['src/js/tabs/gps.js'], { TABS: {} });
    return run(ctx, `TABS.gps.declinationTenths(${degrees})`);
}

test('-1.12 degrees rounds to -1.1 and the CLI value -11', () => {
    assert.equal(show(-1.12), '-1.1\u00b0  (CLI: -11)');
    assert.equal(tenths(-1.12), -11);
});

test('whole values and positive values', () => {
    assert.equal(show(-11), '-11.0\u00b0  (CLI: -110)');
    assert.equal(show(5.5), '5.5\u00b0  (CLI: 55)');
    assert.equal(show(180), '180.0\u00b0  (CLI: 1800)');
});

test('halves round away from zero, tiny values are zero without a sign', () => {
    assert.equal(tenths(-1.15), -12);
    assert.equal(tenths(1.15), 12);
    assert.equal(show(-0.04), '0.0\u00b0  (CLI: 0)');
    assert.equal(show(0.05), '0.1\u00b0  (CLI: 1)');
});

test('a value that is not a number shows nothing', () => {
    assert.equal(show(NaN), '');
    assert.ok(Number.isNaN(tenths(NaN)));
});
