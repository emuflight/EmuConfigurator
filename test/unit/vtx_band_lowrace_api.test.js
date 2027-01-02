'use strict';
// Band 6 (LowRace) exists in the firmware band table from API 1.55.5. Older firmware knows bands 1 to 5 only.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { ROOT, createContext, run } = require('./harness');

function vtxFor(apiVersion) {
    const ctx = createContext(['libraries/semver.js', 'src/js/fc.js', 'src/js/tabs/vtx.js'], { TABS: {} });
    run(ctx, `CONFIG = { apiVersion: ${JSON.stringify(apiVersion)} };`);
    return ctx;
}

test('API 1.55.4 offers bands 1 to 5', () => {
    assert.equal(run(vtxFor('1.55.4'), 'TABS.vtx.bandCount()'), 5);
});

test('API 1.55.5 and later offer band 6', () => {
    assert.equal(run(vtxFor('1.55.5'), 'TABS.vtx.bandCount()'), 6);
    assert.equal(run(vtxFor('1.56.0'), 'TABS.vtx.bandCount()'), 6);
});

test('band 6 frequencies match the firmware LowRace row', () => {
    const ctx = vtxFor('1.55.5');
    assert.deepEqual(JSON.parse(run(ctx, 'JSON.stringify(vtxTable[5])')), [5362, 5399, 5436, 5473, 5510, 5547, 5584, 5621]);
    assert.deepEqual(JSON.parse(run(ctx, 'JSON.stringify(lookupTableFreq(5362))')), [6, 1]);
    assert.deepEqual(JSON.parse(run(ctx, 'JSON.stringify(lookupTableFreq(5621))')), [6, 8]);
});

test('every band 6 frequency is accepted by the frequency input range', () => {
    const html = fs.readFileSync(path.join(ROOT, 'src/tabs/vtx.html'), 'utf8');
    const m = html.match(/id="vtx_frequency" min="(\d+)" max="(\d+)"/);
    assert.ok(m);
    for (const f of [5362, 5621]) {
        assert.ok(f >= Number(m[1]) && f <= Number(m[2]));
    }
});

test('the band 6 table row is hidden in the markup until the tab shows it', () => {
    const html = fs.readFileSync(path.join(ROOT, 'src/tabs/vtx.html'), 'utf8');
    const row = html.match(/<tr class="vtx_band6" style="display: none;">[\s\S]*?<\/tr>/);
    assert.ok(row);
    assert.equal((row[0].match(/class="freq"/g) || []).length, 8);
});

test('max_msp covers the band 6 API', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    const ctx = createContext(['libraries/semver.js'], {});
    assert.equal(run(ctx, `semver.gte(${JSON.stringify(pkg.max_msp)}, "1.55.5")`), true);
});
