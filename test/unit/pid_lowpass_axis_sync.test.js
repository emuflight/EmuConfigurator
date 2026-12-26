'use strict';
// Normal mode shows only the Roll cutoff of each low-pass filter and copies a typed value to the
// hidden Pitch and Yaw inputs. Expert mode keeps the three axes independent.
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
    // a registration that shares its line with a condition would be extracted without it
    const lineStart = SRC.lastIndexOf('\n', start) + 1;
    assert.equal(SRC.slice(lineStart, start).trim(), '', startMarker + ' shares its line with other code');
    let depth = 0;
    for (let i = SRC.indexOf('{', start); i < SRC.length; i++) {
        if (SRC[i] === '{') { depth++; }
        if (SRC[i] === '}') { depth--; if (depth === 0) { const semi = SRC.indexOf(';', i);
            return SRC.slice(start, SRC.slice(i + 1, semi).trim() === ')' ? semi + 1 : i + 1); } }
    }
    throw new Error('unbalanced ' + startMarker);
}

const FILTERS = ['gyroLowpass', 'gyroLowpass2', 'dtermLowpass', 'dtermLowpass2'];

function open(expert) {
    const inputs = FILTERS.map((f) => ['Roll', 'Pitch', 'Yaw'].map((a) =>
        '<input type="number" name="' + f + 'Frequency' + a + '" min="0" max="16000" value="100">').join('')).join('');
    const dom = new JSDOM('<!doctype html><body><div class="pid_filter">' + inputs + '</div></body>', { runScripts: 'outside-only' });
    const ctx = dom.getInternalVMContext();
    new vm.Script(fs.readFileSync(require.resolve('jquery/dist/jquery.js'), 'utf8')).runInContext(ctx);
    const wiring = FILTERS.map((f) => block("$('.pid_filter input[name=\"" + f + "FrequencyRoll\"]').change(")).join('\n');
    new vm.Script('function isExpertModeEnabled() { return ' + expert + '; }\n' +
        block('function syncRollToPitchYaw') + '\n' + wiring).runInContext(ctx);
    const run = (c) => new vm.Script(c).runInContext(ctx);
    return {
        type(f, value) { run('$(\'input[name="' + f + 'FrequencyRoll"]\').val(' + value + ').change()'); },
        axes(f) { return JSON.parse(run('JSON.stringify(["Roll","Pitch","Yaw"].map(function (a) { return $(\'input[name="' + f + 'Frequency\' + a + \'"]\').val(); }))')); },
    };
}

for (const f of FILTERS) {
    test(f + ': normal mode copies a typed Roll value to Pitch and Yaw', () => {
        const t = open(false);
        t.type(f, 130);
        assert.deepEqual(t.axes(f), ['130', '130', '130']);
    });
    test(f + ': expert mode keeps the axes independent', () => {
        const t = open(true);
        t.type(f, 130);
        assert.deepEqual(t.axes(f), ['130', '100', '100']);
    });
    test(f + ': normal mode clamps above the field maximum before copying', () => {
        const t = open(false);
        t.type(f, 99999);
        assert.deepEqual(t.axes(f).slice(1), ['16000', '16000']);
    });
}

for (const typed of FILTERS) {
    test(typed + ': a normal mode edit leaves the other three filters unchanged', () => {
        const t = open(false);
        t.type(typed, 130);
        for (const other of FILTERS.filter((f) => f !== typed)) {
            assert.deepEqual(t.axes(other), ['100', '100', '100'], other);
        }
    });
}

test('normal mode clamps below the field minimum before copying', () => {
    const t = open(false);
    t.type('gyroLowpass', -5);
    assert.deepEqual(t.axes('gyroLowpass').slice(1), ['0', '0']);
});

test('normal mode leaves Pitch and Yaw alone for a fractional value', () => {
    const t = open(false);
    t.type('gyroLowpass', 130.5);
    assert.deepEqual(t.axes('gyroLowpass').slice(1), ['100', '100']);
});
