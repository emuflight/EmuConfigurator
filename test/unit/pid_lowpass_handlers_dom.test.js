'use strict';
// Runs the four real low-pass toggle handlers from pid_tuning.js against jsdom selects:
// the reported type must survive load and toggles; the default applies only to a filter that was off on load.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const vm = require('vm');
const path = require('path');
const { JSDOM } = require('jsdom');
const { ROOT } = require('./harness');

const SRC = fs.readFileSync(path.join(ROOT, 'src/js/tabs/pid_tuning.js'), 'utf8');

function block(startMarker) {
    const start = SRC.indexOf(startMarker);
    assert.ok(start >= 0, startMarker + ' not found');
    let depth = 0;
    for (let i = SRC.indexOf('{', start); i < SRC.length; i++) {
        if (SRC[i] === '{') { depth++; }
        if (SRC[i] === '}') { depth--; if (depth === 0) { return SRC.slice(start, SRC.indexOf(';', i) + 1); } }
    }
    throw new Error('unbalanced ' + startMarker);
}

const FILTERS = [
    { id: 'gyroLowpassEnabled', key: 'gyro_lowpass', select: 'gyroLowpassType', hz: 'gyroLowpassFrequency' },
    { id: 'gyroLowpass2Enabled', key: 'gyro_lowpass2', select: 'gyroLowpass2Type', hz: 'gyroLowpass2Frequency' },
    { id: 'dtermLowpassEnabled', key: 'dterm_lowpass', select: 'dtermLowpassType', hz: 'dtermLowpassFrequency' },
    { id: 'dtermLowpass2Enabled', key: 'dterm_lowpass2', select: 'dtermLowpass2Type', hz: 'dtermLowpass2Frequency' },
];

function open(f, cfg) {
    const options = '<option value="0">PT1</option><option value="1">PT2</option><option value="2">PT3</option>';
    const dom = new JSDOM('<!doctype html><body><div class="pid_filter">' +
        '<input type="checkbox" id="' + f.id + '">' +
        ['', 'Roll', 'Pitch', 'Yaw'].map((a) => '<input name="' + f.hz.replace('Frequency', 'Frequency' + a) + '">').join('') +
        '<select name="' + f.select + '">' + options + '</select></div></body>', { runScripts: 'outside-only' });
    const ctx = dom.getInternalVMContext();
    new vm.Script(fs.readFileSync(require.resolve('jquery/dist/jquery.js'), 'utf8')).runInContext(ctx);
    new vm.Script(fs.readFileSync(path.join(ROOT, 'libraries/semver.js'), 'utf8')).runInContext(ctx);
    const defaults = { type: 0, hz: 100 };
    const code = [
        'var CONFIG = { apiVersion: "1.55.4" };',
        'var FILTER_CONFIG = ' + JSON.stringify(cfg) + ';',
        'var FILTER_DEFAULT = { ' + ['', '_hz', '_hz_roll', '_hz_pitch', '_hz_yaw'].map((s) => f.key + (s || '_type') + ': ' + (s ? defaults.hz : defaults.type)).join(', ') + ' };',
        'function isExpertModeEnabled() { return true; }',
        'var self = { updateFilterWarning: function () {} };',
        'var TABS = { pid_tuning: {} };',
        block('TABS.pid_tuning.lowpassTypeToShow = '),
        block("$('input[id=\"" + f.id + "\"]').change("),
    ].join('\n');
    new vm.Script(code).runInContext(ctx);
    const run = (c) => new vm.Script(c).runInContext(ctx);
    const setChecked = (v) => run('$("#' + f.id + '").prop("checked", ' + v + ').change()');
    const type = () => run('$(\'select[name="' + f.select + '"]\').val()');
    return { setChecked, type };
}

function cfg(f, hz) {
    const c = {};
    c[f.key + '_type'] = 2;
    c[f.key + '_hz'] = hz[0];
    c[f.key + '_hz_roll'] = hz[1];
    c[f.key + '_hz_pitch'] = hz[2];
    c[f.key + '_hz_yaw'] = hz[3];
    return c;
}

for (const f of FILTERS) {
    test(f.key + ': off on load keeps the reported type', () => {
        const t = open(f, cfg(f, [0, 0, 0, 0]));
        t.setChecked(false);
        assert.equal(t.type(), '2');
    });
    test(f.key + ': off on load, pilot on, off, on: default, reported, default', () => {
        const t = open(f, cfg(f, [0, 0, 0, 0]));
        t.setChecked(true);
        assert.equal(t.type(), '0');
        t.setChecked(false);
        assert.equal(t.type(), '2');
        t.setChecked(true);
        assert.equal(t.type(), '0');
    });
    test(f.key + ': active on load, off, on keeps the reported type', () => {
        const t = open(f, cfg(f, [100, 100, 100, 100]));
        t.setChecked(true);
        assert.equal(t.type(), '2');
        t.setChecked(false);
        t.setChecked(true);
        assert.equal(t.type(), '2');
    });
    test(f.key + ': roll 0 with pitch above 0 keeps the reported type', () => {
        const t = open(f, cfg(f, [0, 0, 120, 0]));
        t.setChecked(true);
        assert.equal(t.type(), '2');
    });
}
