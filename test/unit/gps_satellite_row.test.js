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

test('the satellite arrays follow the entry count of each reply', () => {
    const ctx = createContext(['libraries/semver.js', 'src/js/injected_methods.js', 'src/js/msp/MSPCodes.js', 'src/js/msp/MSPHelper.js'],
        { MSP: {}, CONFIG: { apiVersion: '1.55.1' }, GPS_DATA: { chn: [], svid: [], quality: [], cno: [] } });
    run(ctx, `var h = new MspHelper();
        function reply(count) {
            var bytes = new Uint8Array(1 + 4 * count).fill(1);
            bytes[0] = count;
            var view = new DataView(bytes.buffer);
            view.offset = 0;
            view.readU8 = function () { return this.getUint8(this.offset++); };
            h.process_data({ dataView: view, code: MSPCodes.MSP_GPS_SV_INFO, crcError: false, unsupported: false, callbacks: [] });
        }`);
    for (const count of [32, 4, 0, 32]) {
        run(ctx, `reply(${count})`);
        assert.equal(run(ctx, '[GPS_DATA.chn.length, GPS_DATA.svid.length, GPS_DATA.quality.length, GPS_DATA.cno.length].join()'),
            [count, count, count, count].join());
    }
});
