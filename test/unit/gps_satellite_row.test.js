'use strict';
// Betaflight layout: more than 16 MSP_GPS_SV_INFO entries means chn is a gnssId and 255 marks an unused entry.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createContext, run } = require('./harness');

function row(count, chn, i) {
    const ctx = createContext(['src/js/tabs/gps.js'], { TABS: {} });
    run(ctx, `var g = { chn: new Array(${count}).fill(${chn}), svid: new Array(${count}).fill(7),
        quality: new Array(${count}).fill(4), cno: new Array(${count}).fill(30) };`);
    return JSON.parse(run(ctx, `JSON.stringify(TABS.gps.satelliteRow(g, ${i}))`));
}

test('32 entries show the constellation letter', () => {
    assert.deepEqual(row(32, 2, 0), { id: 'E7', quality: 4, cno: 30 });
    assert.equal(row(32, 6, 31).id, 'R7');
});

test('16 entries or fewer show the plain satellite id', () => {
    assert.equal(row(16, 2, 0).id, 7);
    assert.equal(row(4, 0, 3).id, 7);
});

test('unused and unknown entries show no satellite', () => {
    for (const chn of [7, 255]) {
        assert.deepEqual(row(32, chn, 0), { id: '-', quality: '-', cno: 0 });
    }
    assert.deepEqual(row(4, 0, 4), { id: 0, quality: 0, cno: 0 });
});
