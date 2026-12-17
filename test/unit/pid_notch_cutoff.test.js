'use strict';
// Notch cutoff max follows the notch frequency. The generic number clamp in main.js runs
// after the field's own change handler, so a typed frequency above the field max must not
// raise the cutoff max above what the frequency field allows (cutoff is sent as a u16).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { ROOT } = require('./harness');

const U16_MAX = 65535;

function loadAdjust() {
    const src = fs.readFileSync(path.join(ROOT, 'src', 'js', 'tabs', 'pid_tuning.js'), 'utf8');
    const start = src.indexOf('function adjustNotchCutoff');
    assert.ok(start >= 0, 'adjustNotchCutoff not found');
    let depth = 0;
    let end = -1;
    for (let i = src.indexOf('{', start); i < src.length; i++) {
        if (src[i] === '{') { depth++; }
        if (src[i] === '}') { depth--; if (depth === 0) { end = i + 1; break; } }
    }
    // minimal stand-in for jQuery: a map of named inputs with val and attr
    const inputs = {};
    const $ = (selector) => {
        const name = /name='([^']+)'/.exec(selector)[1];
        const el = inputs[name];
        return {
            val(v) { if (v === undefined) { return el.value; } el.value = String(v); return this; },
            attr(k, v) { if (v === undefined) { return el[k]; } el[k] = String(v); return this; },
        };
    };
    const ctx = vm.createContext({ $, parseInt, parseFloat });
    vm.runInContext(src.slice(start, end) + '\nthis.adjust = adjustNotchCutoff;', ctx);
    return { adjust: ctx.adjust, inputs };
}

function setup(freq, cutoff, fMin = '0') {
    const { adjust, inputs } = loadAdjust();
    inputs.f = { value: String(freq), min: fMin, max: '16000' };
    inputs.c = { value: String(cutoff), min: '0', max: '16000' };
    adjust('f', 'c');
    return inputs;
}

test('frequency 500 limits the cutoff to 499', () => {
    assert.strictEqual(setup(500, 100).c.max, '499');
});

test('frequency 0 limits the cutoff to 0', () => {
    assert.strictEqual(setup(0, 0).c.max, '0');
});

test('cutoff at or above the frequency is pulled below it', () => {
    const inputs = setup(300, 300);
    assert.strictEqual(inputs.c.max, '299');
    assert.strictEqual(inputs.c.value, '299');
});

test('adversarial: typed frequency 70000 keeps the cutoff max inside the u16 field', () => {
    const inputs = setup(70000, 66000);
    assert.ok(parseFloat(inputs.c.max) <= parseFloat(inputs.f.max), 'cutoff max above frequency max');
    assert.ok(parseFloat(inputs.c.value) <= U16_MAX);
    assert.strictEqual(inputs.c.max, '15999');
});

test('adversarial: typed negative frequency keeps the cutoff max and value at 0 or above', () => {
    const inputs = setup(-5, 100);
    assert.strictEqual(inputs.c.max, '0');
    assert.strictEqual(inputs.c.value, '0');
});

test('frequency below a field min of 1 is raised to 1, so the cutoff max is 0', () => {
    const inputs = setup(0, 5, '1');
    assert.strictEqual(inputs.c.max, '0');
    assert.strictEqual(inputs.c.value, '0');
});
