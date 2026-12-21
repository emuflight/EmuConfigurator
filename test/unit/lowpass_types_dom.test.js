'use strict';
// The tabs fill their low-pass type selects through FC.fillLowpassTypeSelect; this runs it against real <select> elements.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const vm = require('vm');
const path = require('path');
const { JSDOM } = require('jsdom');
const { ROOT } = require('./harness');

const SCRIPTS = [
    require.resolve('jquery/dist/jquery.js'),
    path.join(ROOT, 'libraries/semver.js'),
    path.join(ROOT, 'src/js/fc.js'),
];

function open(apiVersion, flightControllerVersion) {
    const dom = new JSDOM('<!doctype html><body><select name="gyroLowpassType"><option value="9">stale</option></select>' +
        '<select name="rcSmoothingInputType-select"><option value="0">PT1</option><option value="1">BIQUAD</option></select></body>', { runScripts: 'outside-only' });
    const context = dom.getInternalVMContext();
    for (const file of SCRIPTS) {
        new vm.Script(fs.readFileSync(file, 'utf8'), { filename: file }).runInContext(context);
    }
    new vm.Script(`var CONFIG = { apiVersion: ${JSON.stringify(apiVersion)}, flightControllerVersion: ${JSON.stringify(flightControllerVersion)} };`).runInContext(context);
    const options = (name) => JSON.parse(new vm.Script(`JSON.stringify($('select[name="${name}"]').children().map(function () { return [[this.value, this.textContent]]; }).get())`).runInContext(context));
    const fill = (name) => new vm.Script(`FC.fillLowpassTypeSelect($('select[name="${name}"]'), CONFIG.flightControllerVersion)`).runInContext(context);
    const run = (code) => new vm.Script(code).runInContext(context);
    return { options: options, fill: fill, run: run };
}

test('API 1.55.4 select holds PT1, PT2, PT3 with values 0, 1, 2 and drops stale options', () => {
    const tab = open('1.55.4', '0.5.0');
    tab.fill('gyroLowpassType');
    assert.deepEqual(tab.options('gyroLowpassType'), [['0', 'PT1'], ['1', 'PT2'], ['2', 'PT3']]);
});

test('API 1.55.4 replaces the static RC smoothing input options', () => {
    const tab = open('1.55.4', '0.5.0');
    tab.fill('rcSmoothingInputType-select');
    assert.deepEqual(tab.options('rcSmoothingInputType-select'), [['0', 'PT1'], ['1', 'PT2'], ['2', 'PT3']]);
});

test('API 1.55.3 with firmware 0.5.0 keeps SVF and PT4 at their old values', () => {
    const tab = open('1.55.3', '0.5.0');
    tab.fill('gyroLowpassType');
    assert.deepEqual(tab.options('gyroLowpassType'), [['0', 'PT1'], ['1', 'SVF'], ['2', 'PT2'], ['3', 'PT3'], ['4', 'PT4']]);
});

test('D-term low-pass defaults match the firmware: PT1 at 90 Hz and 200 Hz', () => {
    const tab = open('1.55.4', '0.5.0');
    tab.run('FC.resetState()');
    tab.run('CONFIG.apiVersion = "1.55.4"');
    const d = JSON.parse(tab.run('(function () { var d = FC.getFilterDefaults(); return JSON.stringify([d.dterm_lowpass_hz, d.dterm_lowpass_type, d.dterm_lowpass2_hz, d.dterm_lowpass2_type]); })()'));
    assert.deepEqual(d, [90, 0, 200, 0]);
});

test('gyro low-pass 1 defaults match the firmware: PT1 at 115 Hz, yaw 105 Hz', () => {
    const tab = open('1.55.4', '0.5.0');
    tab.run('FC.resetState()');
    tab.run('CONFIG.apiVersion = "1.55.4"');
    const d = JSON.parse(tab.run('(function () { var d = FC.getFilterDefaults(); return JSON.stringify([d.gyro_lowpass_hz, d.gyro_lowpass_hz_yaw, d.gyro_lowpass_type]); })()'));
    assert.deepEqual(d, [115, 105, 0]);
});
