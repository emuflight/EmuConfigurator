'use strict';
// DOM-level tests for the Auxiliary tab: rendering and the save click handler run in jsdom.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const vm = require('vm');
const path = require('path');
const { JSDOM } = require('jsdom');
const { ROOT } = require('./harness');

const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const HTML = read('src/tabs/auxiliary.html');
const SCRIPTS = [
    require.resolve('jquery/dist/jquery.js'),
    path.join(ROOT, 'libraries/jquery.nouislider.all.min.js'),
    path.join(ROOT, 'libraries/semver.js'),
    path.join(ROOT, 'src/js/injected_methods.js'),
    path.join(ROOT, 'src/js/msp/MSPCodes.js'),
    path.join(ROOT, 'src/js/msp/MSPHelper.js'),
    path.join(ROOT, 'src/js/tabs/auxiliary.js'),
];

// Mode names and permanent IDs: ARM=0, ANGLE=1, HORIZON=2, BEEPER=13.
const MODES = { names: ['ARM', 'ANGLE', 'HORIZON', 'BEEPER'], ids: [0, 1, 2, 13] };

const contexts = new WeakMap();
// Runs code as a script in the window's context, as AGENTS.md requires, never eval.
const ev = (w, code) => new vm.Script(code).runInContext(contexts.get(w));

// Starts the tab in a fresh jsdom window and walks its init chain with a stubbed MSP.
function openTab({ apiVersion, modeRanges, extra, extraCrcFailures, holdEeprom, holdSlot, failName }) {
    const dom = new JSDOM('<!doctype html><html><body><div id="content"></div></body></html>', {
        runScripts: 'outside-only',
    });
    const w = dom.window;
    // run as scripts, not eval: the files start with 'use strict' and must still define globals
    const context = dom.getInternalVMContext();
    const runScript = (code, filename) => new vm.Script(code, { filename }).runInContext(context);
    contexts.set(w, context);
    runScript(`
        var CONFIG = { apiVersion: '${apiVersion}', mode: 0, armingDisableCount: 0, armingDisableFlags: 0 };
        var RC = { active_channels: 8, channels: [1500, 1500, 1500, 1500, 1500, 1500, 1500, 1500] };
        var RSSI_CONFIG = { channel: 0 };
        var AUX_CONFIG = ${JSON.stringify(MODES.names)};
        var AUX_CONFIG_IDS = ${JSON.stringify(MODES.ids)};
        var MODE_RANGES = ${JSON.stringify(modeRanges)};
        var MODE_RANGES_EXTRA = [];
        var EXTRA_REPLY = ${JSON.stringify(extra)};
        var crcFailuresLeft = ${extraCrcFailures || 0};
        var holdEeprom = ${holdEeprom ? 'true' : 'false'};
        var heldEeprom = null;
        var holdSlot = ${holdSlot ? 'true' : 'false'};
        var heldSlot = null;
        var failName = ${JSON.stringify(failName || null)};
        var sentMessages = [];
        var i18n = { getMessage: function (k) { return k; }, localizePage: function () {} };
        var logMessages = [];
        var GUI = { tab_switch_lock: false, interval_add: function () {}, content_ready: function (cb) { if (cb) { cb(); } }, log: function (m) { logMessages.push(m); } };
        var TABS = {};
        var ConfigStorage = { get: function (key, cb) { cb({}); }, set: function () {} };
        var MSP = {
            send_message: function (code, data, cbSent, cbMsp, callbackOnError) {
                sentMessages.push({ code: code, data: data });
                if (failName && code === MSPCodes[failName]) {
                    failName = null;
                    if (callbackOnError && cbMsp) { cbMsp({ crcError: true }); }
                    return;
                }
                if (code === MSPCodes.MSP_SET_MODE_RANGE && holdSlot && heldSlot === null) { heldSlot = cbMsp; return; }
                if (code === MSPCodes.MSP_EEPROM_WRITE && holdEeprom) { heldEeprom = cbMsp; return; }
                if (code === MSPCodes.MSP_MODE_RANGES_EXTRA) {
                    if (crcFailuresLeft > 0) {
                        crcFailuresLeft--;
                        if (callbackOnError && cbMsp) { cbMsp({ crcError: true }); }
                        return;
                    }
                    MODE_RANGES_EXTRA = EXTRA_REPLY.slice();
                }
                if (cbMsp) { cbMsp({}); }
            },
            activeSaveCount: 0,
            saveWatchdogTimeoutMs: 40,
            beginProtectedSave: function () { MSP.activeSaveCount++; return 1; },
            endProtectedSave: function () { MSP.activeSaveCount = Math.max(0, MSP.activeSaveCount - 1); }
        };
        var bit_check = function (n, b) { return (n >> b) & 1; };
        var adjustBoxNameIfPeripheralWithModeID = function (id, name) { return name; };
    `, 'setup.js');
    for (const file of SCRIPTS) {
        runScript(fs.readFileSync(file, 'utf8'), file);
    }
    runScript('var mspHelper = new MspHelper();', 'helper.js');
    // the real tab loads its HTML through jQuery .load(); serve the file synchronously instead
    w.$.fn.load = function (url, cb) {
        this.html(HTML);
        cb.call(this[0]);
        return this;
    };
    ev(w, 'TABS.auxiliary.initialize(function () {});');
    return w;
}

const sent = (w, codeName) => JSON.parse(ev(w,
    `JSON.stringify(sentMessages.filter(function (m) { return m.code === MSPCodes.${codeName}; })` +
    `.map(function (m) { return m.data; }))`));

const RANGES = [
    { id: 0, auxChannelIndex: 0, range: { start: 1700, end: 2100 } },   // ARM on AUX1
    { id: 1, auxChannelIndex: 1, range: { start: 1300, end: 1700 } },   // ANGLE on AUX2
    { id: 13, auxChannelIndex: 0, range: { start: 900, end: 900 } },    // BEEPER linked (sentinel range)
    { id: 0, auxChannelIndex: 0, range: { start: 900, end: 900 } },     // unused slot
];
const EXTRA_LINKED = [
    { id: 0, modeLogic: 0, linkedTo: 0 },
    { id: 1, modeLogic: 0, linkedTo: 0 },
    { id: 13, modeLogic: 1, linkedTo: 1 },                              // BEEPER AND-linked to ANGLE
    { id: 0, modeLogic: 0, linkedTo: 0 },
];

test('render: logic dropdown offers both OR and AND', () => {
    const w = openTab({ apiVersion: '1.55.2', modeRanges: RANGES, extra: EXTRA_LINKED });
    const options = JSON.parse(ev(w,
        `JSON.stringify($('#tab-auxiliary-templates .link .logic option').map(function () { return this.value; }).get())`));
    assert.deepEqual(options, ['0', '1']);
});

test('render: logic dropdown offers only OR on firmware below 1.55.2', () => {
    const w = openTab({ apiVersion: '1.55.0', modeRanges: RANGES, extra: [] });
    const options = JSON.parse(ev(w,
        `JSON.stringify($('#tab-auxiliary-templates .range .logic option').map(function () { return this.value; }).get())`));
    assert.deepEqual(options, ['0']);
});

test('render: a linked entry shows as a link with its target and AND logic', () => {
    const w = openTab({ apiVersion: '1.55.2', modeRanges: RANGES, extra: EXTRA_LINKED });
    // BEEPER is mode index 3
    assert.equal(ev(w, `$('#mode-3 .link').length`), 1);
    assert.equal(ev(w, `$('#mode-3 .link .linkedTo').val()`), '1');
    assert.equal(ev(w, `$('#mode-3 .link .logic').val()`), '1');
    assert.equal(ev(w, `$('#mode-3 .range').length`), 0, 'sentinel range must not render as a range');
    assert.equal(ev(w, `$('#mode-1 .range').length`), 1);
});

test('render: link targets are sorted by name with the empty option first', () => {
    const w = openTab({ apiVersion: '1.55.2', modeRanges: RANGES, extra: EXTRA_LINKED });
    const texts = JSON.parse(ev(w,
        `JSON.stringify($('#tab-auxiliary-templates .link .linkedTo option').map(function () { return this.text; }).get())`));
    assert.deepEqual(texts, ['', 'ANGLE', 'BEEPER', 'HORIZON']);
});

test('render: Add Link is visible for non-ARM modes and hidden for ARM when supported', () => {
    const w = openTab({ apiVersion: '1.55.2', modeRanges: RANGES, extra: EXTRA_LINKED });
    assert.equal(ev(w, `$('#mode-0 a.addLink').css('display')`), 'none');
    assert.notEqual(ev(w, `$('#mode-1 a.addLink').css('display')`), 'none');
});

test('render: Add Link is hidden for every mode on firmware below 1.55.2', () => {
    const w = openTab({ apiVersion: '1.55.0', modeRanges: RANGES, extra: [] });
    for (let i = 0; i < MODES.names.length; i++) {
        assert.equal(ev(w, `$('#mode-${i} a.addLink').css('display')`), 'none', `mode ${i}`);
    }
});

test('save: link fields are sent with every MSP_SET_MODE_RANGE when supported', () => {
    const w = openTab({ apiVersion: '1.55.2', modeRanges: RANGES, extra: EXTRA_LINKED });
    ev(w, `$('a.save').click();`);
    const messages = sent(w, 'MSP_SET_MODE_RANGE');
    assert.equal(messages.length, RANGES.length);
    for (const data of messages) {
        assert.equal(data.length, 7, 'index, id, aux, start, end, logic, linkedTo');
    }
    // slot order follows the DOM: ARM range, ANGLE range, BEEPER link, then default padding
    assert.deepEqual(messages[0], [0, 0, 0, 32, 48, 0, 0]);
    assert.deepEqual(messages[1], [1, 1, 1, 16, 32, 0, 0]);
    assert.deepEqual(messages[2], [2, 13, 0, 0, 0, 1, 1]);
    assert.deepEqual(messages[3], [3, 0, 0, 0, 0, 0, 0]);
    assert.equal(sent(w, 'MSP_EEPROM_WRITE').length, 1);
});

test('save: a link added through the UI is sent with the chosen target and logic', () => {
    const w = openTab({ apiVersion: '1.55.2', modeRanges: RANGES, extra: EXTRA_LINKED });
    // add a link to HORIZON (mode index 2, id 2) targeting ANGLE (id 1) with AND logic
    ev(w, `
        $('#mode-2 a.addLink').click();
        $('#mode-2 .link .linkedTo').val('1');
        $('#mode-2 .link .logic').val('1');
        $('a.save').click();
    `);
    const messages = sent(w, 'MSP_SET_MODE_RANGE');
    const link = messages.find((m) => m[1] === 2);
    assert.ok(link, 'HORIZON entry missing');
    assert.deepEqual(link.slice(2), [0, 0, 0, 1, 1]);
});

test('save: a link with no target selected is dropped', () => {
    const w = openTab({ apiVersion: '1.55.2', modeRanges: RANGES, extra: EXTRA_LINKED });
    ev(w, `
        $('#mode-2 a.addLink').click();   // target stays blank
        $('a.save').click();
    `);
    const messages = sent(w, 'MSP_SET_MODE_RANGE');
    assert.equal(messages.filter((m) => m[1] === 2).length, 0);
    assert.equal(messages.length, RANGES.length, 'slot count is preserved with padding');
});

const RANGES_PLAIN = [
    { id: 0, auxChannelIndex: 0, range: { start: 1700, end: 2100 } },   // ARM on AUX1
    { id: 1, auxChannelIndex: 1, range: { start: 1300, end: 1700 } },   // ANGLE on AUX2
    { id: 2, auxChannelIndex: 2, range: { start: 1300, end: 1700 } },   // HORIZON on AUX3
    { id: 0, auxChannelIndex: 0, range: { start: 900, end: 900 } },     // unused slot
];

test('save: firmware below 1.55.2 without linked entries receives the legacy 5-byte form', () => {
    for (const apiVersion of ['1.54.0', '1.55.0', '1.55.1']) {
        const w = openTab({ apiVersion, modeRanges: RANGES_PLAIN, extra: [] });
        ev(w, `$('a.save').click();`);
        const messages = sent(w, 'MSP_SET_MODE_RANGE');
        assert.equal(messages.length, RANGES_PLAIN.length, apiVersion);
        for (const data of messages) {
            assert.equal(data.length, 5, apiVersion);
        }
        assert.equal(sent(w, 'MSP_EEPROM_WRITE').length, 1, apiVersion);
    }
});

test('save: firmware below 1.55.2 refuses when a linked entry is hidden from the tab', () => {
    for (const apiVersion of ['1.54.0', '1.55.0', '1.55.1']) {
        const w = openTab({ apiVersion, modeRanges: RANGES, extra: [] });
        ev(w, `$('a.save').click();`);
        assert.equal(sent(w, 'MSP_SET_MODE_RANGE').length, 0, `${apiVersion}: nothing is written`);
        assert.equal(sent(w, 'MSP_EEPROM_WRITE').length, 0, apiVersion);
        assert.ok(JSON.parse(ev(w, 'JSON.stringify(logMessages)')).includes('auxiliaryLegacyLinksHidden'), apiVersion);
    }
});

test('save: a collapsed unused ARM-id slot is not mistaken for a hidden link', () => {
    const w = openTab({ apiVersion: '1.54.0', modeRanges: RANGES_PLAIN, extra: [] });
    ev(w, `$('a.save').click();`);
    assert.equal(sent(w, 'MSP_SET_MODE_RANGE').length, RANGES_PLAIN.length);
});

test('render: firmware 1.55.1 lacks MSP_MODE_RANGES_EXTRA, so Add Link is hidden and logic is OR only', () => {
    const w = openTab({ apiVersion: '1.55.1', modeRanges: RANGES, extra: EXTRA_LINKED });
    const options = JSON.parse(ev(w,
        `JSON.stringify($('#tab-auxiliary-templates .range .logic option').map(function () { return this.value; }).get())`));
    assert.deepEqual(options, ['0']);
    for (let i = 0; i < MODES.names.length; i++) {
        assert.equal(ev(w, `$('#mode-${i} a.addLink').css('display')`), 'none', `mode ${i}`);
    }
});

test('save: refused when MSP_MODE_RANGES_EXTRA failed the CRC check on every attempt', () => {
    const w = openTab({ apiVersion: '1.55.2', modeRanges: RANGES, extra: EXTRA_LINKED, extraCrcFailures: 3 });
    ev(w, `$('a.save').click();`);
    assert.equal(sent(w, 'MSP_SET_MODE_RANGE').length, 0, 'nothing is written');
    assert.equal(sent(w, 'MSP_EEPROM_WRITE').length, 0, 'EEPROM is not written');
    assert.ok(JSON.parse(ev(w, 'JSON.stringify(logMessages)')).includes('auxiliaryLinkedReadFailed'));
});

test('save: allowed when MSP_MODE_RANGES_EXTRA failed the CRC check once and the retry succeeded', () => {
    const w = openTab({ apiVersion: '1.55.2', modeRanges: RANGES, extra: EXTRA_LINKED, extraCrcFailures: 1 });
    ev(w, `$('a.save').click();`);
    assert.equal(sent(w, 'MSP_SET_MODE_RANGE').length, RANGES.length);
});

test('save: a second Save while the first chain is in flight sends nothing; Save works again after EEPROM_WRITE completes', () => {
    const w = openTab({ apiVersion: '1.55.2', modeRanges: RANGES, extra: EXTRA_LINKED, holdEeprom: true });
    ev(w, `$('a.save').click();`);
    ev(w, `$('a.save').click();`);
    assert.equal(sent(w, 'MSP_SET_MODE_RANGE').length, RANGES.length, 'only the first save writes');
    ev(w, 'heldEeprom({});');
    ev(w, `$('a.save').click();`);
    assert.equal(sent(w, 'MSP_SET_MODE_RANGE').length, RANGES.length * 2, 'a save after completion writes again');
});

test('save: a link to a mode that is itself linked is refused and nothing is sent', () => {
    const w = openTab({ apiVersion: '1.55.2', modeRanges: RANGES, extra: EXTRA_LINKED });
    // BEEPER (id 13) is linked to ANGLE; link HORIZON to BEEPER
    ev(w, `
        $('#mode-2 a.addLink').click();
        $('#mode-2 .link .linkedTo').val('13');
        $('a.save').click();
    `);
    assert.equal(sent(w, 'MSP_SET_MODE_RANGE').length, 0);
    assert.equal(sent(w, 'MSP_EEPROM_WRITE').length, 0);
    assert.deepEqual(JSON.parse(ev(w, 'JSON.stringify(logMessages)')), ['auxiliaryLinkToLinkedMode']);
});

test('save: linking to a mode that has only ranges is accepted', () => {
    const w = openTab({ apiVersion: '1.55.2', modeRanges: RANGES, extra: EXTRA_LINKED });
    // ANGLE (id 1) has a range and no link
    ev(w, `
        $('#mode-2 a.addLink').click();
        $('#mode-2 .link .linkedTo').val('1');
        $('a.save').click();
    `);
    assert.ok(sent(w, 'MSP_SET_MODE_RANGE').length > 0);
    assert.equal(sent(w, 'MSP_EEPROM_WRITE').length, 1);
    const log = JSON.parse(ev(w, 'JSON.stringify(logMessages)'));
    assert.equal(log.includes('auxiliaryLinkToLinkedMode'), false);
});

test('save: a CRC-failed MSP_SET_MODE_RANGE reply stops the chain, logs the failure and releases Save', () => {
    const w = openTab({ apiVersion: '1.55.2', modeRanges: RANGES, extra: EXTRA_LINKED, failName: 'MSP_SET_MODE_RANGE' });
    ev(w, `$('a.save').click();`);
    assert.equal(sent(w, 'MSP_SET_MODE_RANGE').length, 1, 'chain stops at the failed slot');
    assert.equal(sent(w, 'MSP_EEPROM_WRITE').length, 0);
    assert.ok(JSON.parse(ev(w, 'JSON.stringify(logMessages)')).includes('auxiliarySaveFailed'));
    ev(w, `$('a.save').click();`);
    assert.equal(sent(w, 'MSP_EEPROM_WRITE').length, 1, 'a later Save runs the whole chain');
});

test('save: a CRC-failed MSP_EEPROM_WRITE reply logs the failure and releases Save', () => {
    const w = openTab({ apiVersion: '1.55.2', modeRanges: RANGES, extra: EXTRA_LINKED, failName: 'MSP_EEPROM_WRITE' });
    ev(w, `$('a.save').click();`);
    const logs = JSON.parse(ev(w, 'JSON.stringify(logMessages)'));
    assert.ok(logs.includes('auxiliarySaveFailed'));
    assert.ok(!logs.includes('auxiliaryEepromSaved'));
    ev(w, `$('a.save').click();`);
    assert.equal(sent(w, 'MSP_SET_MODE_RANGE').length, RANGES.length * 2, 'a later Save writes again');
});

test('save: a MSP_MODE_RANGES read during the chain does not change the slots still to send', () => {
    const w = openTab({ apiVersion: '1.55.2', modeRanges: RANGES, extra: EXTRA_LINKED, holdSlot: true });
    ev(w, `$('a.save').click();`);
    // another tab's read replaces the ranges but not the extra array
    ev(w, `MODE_RANGES = [{ id: 5, auxChannelIndex: 0, range: { start: 900, end: 900 } }]; MODE_RANGES_EXTRA = []; heldSlot({});`);
    const messages = sent(w, 'MSP_SET_MODE_RANGE');
    assert.equal(messages.length, RANGES.length, 'every slot of the draft is sent');
    assert.deepEqual(messages[2], [2, 13, 0, 0, 0, 1, 1]);
    assert.deepEqual(messages[3], [3, 0, 0, 0, 0, 0, 0]);
});

test('save: reopening the tab while a save chain is still sending does not allow a second chain', () => {
    const w = openTab({ apiVersion: '1.55.2', modeRanges: RANGES, extra: EXTRA_LINKED, holdEeprom: true });
    ev(w, `$('a.save').click();`);
    ev(w, 'TABS.auxiliary.initialize(function () {});');
    ev(w, `$('a.save').click();`);
    assert.equal(sent(w, 'MSP_SET_MODE_RANGE').length, RANGES.length, 'only the first chain writes');
    ev(w, 'heldEeprom({});');
    ev(w, `$('a.save').click();`);
    assert.equal(sent(w, 'MSP_SET_MODE_RANGE').length, RANGES.length * 2, 'Save works after the chain ends');
});

test('save: refused when a stored link targets a mode missing from the mode list', () => {
    const extra = EXTRA_LINKED.map((e) => (e.linkedTo ? { id: e.id, modeLogic: e.modeLogic, linkedTo: 7 } : e));
    const w = openTab({ apiVersion: '1.55.2', modeRanges: RANGES, extra });
    ev(w, `$('a.save').click();`);
    assert.equal(sent(w, 'MSP_SET_MODE_RANGE').length, 0, 'nothing is written');
    assert.ok(JSON.parse(ev(w, 'JSON.stringify(logMessages)')).includes('auxiliaryLinkTargetMissing'));
});

const lock = (w) => ev(w, 'GUI.tab_switch_lock');

test('save: tab switching is locked while the chain runs and freed when EEPROM_WRITE completes', () => {
    const w = openTab({ apiVersion: '1.55.2', modeRanges: RANGES, extra: EXTRA_LINKED, holdEeprom: true });
    assert.equal(lock(w), false);
    ev(w, `$('a.save').click();`);
    assert.equal(lock(w), true);
    ev(w, 'heldEeprom({});');
    assert.equal(lock(w), false);
});

test('save: tab switching is freed when a write reply fails the CRC check', () => {
    const w = openTab({ apiVersion: '1.55.2', modeRanges: RANGES, extra: EXTRA_LINKED, failName: 'MSP_SET_MODE_RANGE' });
    ev(w, `$('a.save').click();`);
    assert.equal(lock(w), false);
});

test('save: a stalled chain frees tab switching after the save watchdog time', async () => {
    const w = openTab({ apiVersion: '1.55.2', modeRanges: RANGES, extra: EXTRA_LINKED, holdEeprom: true });
    ev(w, `$('a.save').click();`);
    assert.equal(lock(w), true);
    await new Promise((resolve) => setTimeout(resolve, 120));
    assert.equal(lock(w), false);
});

test('cleanup (tab exit or disconnect) frees tab switching', () => {
    const w = openTab({ apiVersion: '1.55.2', modeRanges: RANGES, extra: EXTRA_LINKED, holdEeprom: true });
    ev(w, `$('a.save').click();`);
    ev(w, 'TABS.auxiliary.cleanup();');
    assert.equal(lock(w), false);
});

test('cleanup does not touch a tab switch lock this tab never set', () => {
    const w = openTab({ apiVersion: '1.55.2', modeRanges: RANGES, extra: EXTRA_LINKED });
    ev(w, 'GUI.tab_switch_lock = true; TABS.auxiliary.cleanup();');
    assert.equal(lock(w), true);
});
