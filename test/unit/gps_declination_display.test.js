'use strict';
// The board keeps the declination in tenths of a degree (CLI -1.1 degrees = -11); the GPS tab rounds to one decimal.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createContext, run } = require('./harness');

function tenths(degrees) {
    const ctx = createContext(['src/js/tabs/gps.js'], { TABS: {} });
    return run(ctx, `TABS.gps.declinationTenths(${degrees})`);
}

test('-1.12 degrees rounds to -11 tenths', () => {
    assert.equal(tenths(-1.12), -11);
});

test('whole and positive values', () => {
    assert.equal(tenths(-11), -110);
    assert.equal(tenths(5.5), 55);
    assert.equal(tenths(180), 1800);
});

test('halves round away from zero', () => {
    assert.equal(tenths(-1.15), -12);
    assert.equal(tenths(1.15), 12);
});

test('a value that is not a number gives NaN', () => {
    assert.ok(Number.isNaN(tenths(NaN)));
});
