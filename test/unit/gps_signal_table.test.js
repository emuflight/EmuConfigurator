'use strict';
// MSP_GPS_SV_INFO rows: more than 16 entries means chn is a u-blox gnssId and 255 marks an unused entry.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createContext, run } = require('./harness');

function rows(chn, svid, quality, nmea) {
    const ctx = createContext(['src/js/tabs/gps.js'], { TABS: {} });
    run(ctx, `var g = { chn: ${JSON.stringify(chn)}, svid: ${JSON.stringify(svid)},
        quality: ${JSON.stringify(quality)}, cno: ${JSON.stringify(chn.map(() => 30))} };`);
    return JSON.parse(run(ctx, `JSON.stringify(TABS.gps.satelliteRows(g, ${nmea}))`));
}

test('NMEA entries are GPS satellites: the constellation shows GPS', () => {
    const r = rows([0, 1, 2], [5, 6, 7], [0, 0, 0], true);
    assert.deepEqual(r.map((x) => x.gnss), ['GPS', 'GPS', 'GPS']);
});

test('16 or fewer entries: no constellation, every entry kept', () => {
    const r = rows([0, 1, 2], [5, 6, 7], [4, 4, 4], false);
    assert.equal(r.length, 3);
    assert.deepEqual(r.map((x) => x.gnss), ['-', '-', '-']);
    assert.deepEqual(r.map((x) => x.id), [5, 6, 7]);
});

test('more than 16 entries: chn is the gnssId and 255 entries are dropped', () => {
    const chn = new Array(17).fill(255); chn[0] = 0; chn[1] = 2; chn[2] = 6;
    const svid = new Array(17).fill(0); svid[0] = 7; svid[1] = 7; svid[2] = 9;
    const r = rows(chn, svid, new Array(17).fill(7), false);
    assert.deepEqual(r.map((x) => x.gnss + x.id), ['GPS7', 'Galileo7', 'GLONASS9']);
});

test('unknown gnssId shows ? instead of failing', () => {
    const chn = new Array(17).fill(0); chn[3] = 42;
    const r = rows(chn, new Array(17).fill(1), new Array(17).fill(0), false);
    assert.equal(r[3].gnss, '?');
});

test('quality maps to the lock label; high bits and NMEA are handled', () => {
    const r = rows([0, 0, 0, 0, 0], [1, 1, 1, 1, 1], [0, 1, 3, 4, 7 | 8], false);
    assert.deepEqual(r.map((x) => x.qualityKey), [null, 'gpsQualitySearching', 'gpsQualityUnusable', 'gpsQualityLocked', 'gpsQualityFullyLocked']);
    assert.ok(rows([0], [1], [5], true).every((x) => x.qualityKey === null));
});
