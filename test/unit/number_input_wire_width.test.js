'use strict';
// Each number input range in the tab HTML must fit the MSP field it is sent in.
// Widths come from the encoders in src/js/msp/MSPHelper.js (push8, push16 and
// the 16-bit current meter fields). A value outside the wire width wraps
// silently on save, so min/max must not exceed it.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { ROOT } = require('./harness');
const { numberInputs, stripNonMarkup, decodeEntities } = require('./html_inputs');

const U8 = [0, 255];
const U16 = [0, 65535];
const I16 = [-32768, 32767];

// name -> [wireMin, wireMax, scale applied before the push]
const WIRE = {
    receiver: {
        stick_min: [...U16, 1], stick_center: [...U16, 1], stick_max: [...U16, 1],
        deadband: [...U8, 1], yaw_deadband: [...U8, 1], '3ddeadbandthrottle': [...U16, 1],
        'rcSmoothingInputHz-number': [...U8, 1], 'rcSmoothingDerivativeCutoff-number': [...U8, 1],
        'rcInterpolationInterval-number': [...U8, 1],
    },
    power: {
        mincellvoltage: [...U8, 10], maxcellvoltage: [...U8, 10], warningcellvoltage: [...U8, 10],
        capacity: [...U16, 1], vbatscale: [...U8, 1], vbatresdivval: [...U8, 1], vbatresdivmultiplier: [...U8, 1],
        amperagescale: [...I16, 1], amperageoffset: [...I16, 1],
        // calibration helpers: read-out values typed by the user, never sent as-is
        vbatcalibration: null, amperagecalibration: null,
    },
    failsafe: {
        rx_min_usec: [...U16, 1], rx_max_usec: [...U16, 1], failsafe_delay: [...U8, 1],
        failsafe_throttle_low_delay: [...U16, 1], failsafe_throttle: [...U16, 1], failsafe_off_delay: [...U8, 1],
        gps_rescue_angle: [...U16, 1], gps_rescue_initial_altitude: [...U16, 1], gps_rescue_descent_distance: [...U16, 1],
        gps_rescue_ground_speed: [...U16, 100], gps_rescue_throttle_min: [...U16, 1],
        gps_rescue_throttle_max: [...U16, 1], gps_rescue_throttle_hover: [...U16, 1], gps_rescue_min_sats: [...U8, 1],
    },
    configuration: {
        fpvCamAngleDegrees: [...U8, 1], unsyncedpwmfreq: [...U16, 1], autodisarmdelay: [...U8, 1],
        digitalIdlePercent: [...U16, 100], minthrottle: [...U16, 1], maxthrottle: [...U16, 1], mincommand: [...U16, 1],
        motorPoleCount: [...U8, 1], board_align_roll: [...I16, 1], board_align_pitch: [...I16, 1], board_align_yaw: [...I16, 1],
        roll: [...I16, 1], pitch: [...I16, 1], configurationSmallAngle: [...U8, 1],
        '3ddeadbandlow': [...U16, 1], '3ddeadbandhigh': [...U16, 1], '3dneutral': [...U16, 1],
        mag_declination: [...I16, 100],
    },
    vtx: { vtx_frequency: [...U16, 1] },
    // Rates-type inputs get other ranges at run time (pid_tuning.js changeRatesType):
    // raceflight and actual stay within 2000/1000*100 = 200 and 255/100*100 = 255.
    pid_tuning: {
        p: [...U8, 1], i: [...U8, 1], d: [...U8, 1], f: [...U16, 1],
        'DFyaw-number': [...U8, 1], 'feedforwardTransition-number': [...U8, 100],
        'acroTrainerAngleLimit-number': [...U8, 1], 'throttleBoost-number': [...U8, 1],
        'absoluteControlGain-number': [...U8, 1], 'iDecay-number': [...U8, 1],
        'errorBoost-number': [...U16, 1], 'errorBoostLimit-number': [...U8, 1],
        'errorBoostYaw-number': [...U16, 1], 'errorBoostLimitYaw-number': [...U8, 1],
        'dtermBoost-number': [...U16, 1], 'dtermBoostLimit-number': [...U8, 1],
        'featheredPids-number': [...U8, 1], 'iRelax-number': [...U8, 1], 'iRelaxYaw-number': [...U8, 1],
        itermRelaxCutoff: [...U8, 1], itermAcceleratorGain: [...U16, 1000], itermThrottleThreshold: [...U16, 1],
        'emuGravity-number': [...U8, 1],
        p_angle_high: [...U8, 1], d_angle_high: [...U8, 1], p_angle_low: [...U8, 1], d_angle_low: [...U8, 1],
        f_angle: [...U16, 1], angle_expo: [...U8, 1], angleLimit: [...U8, 1],
        horizon_tilt_effect: [...U8, 1], horizon_transition: [...U8, 1],
        rc_rate: [...U8, 100], roll_rate: [...U8, 100], rc_expo: [...U8, 100],
        rc_rate_pitch: [...U8, 100], pitch_rate: [...U8, 100], rc_pitch_expo: [...U8, 100],
        rc_rate_yaw: [...U8, 100], yaw_rate: [...U8, 100], rc_yaw_expo: [...U8, 100],
        roll_pitch_rate: null, // pre API 1.7 only, never sent
        'rateSensCenter-number': [...U8, 1], 'rateCorrectionCenter-number': [...U8, 1], 'rateWeightCenter-number': [...U8, 1],
        'rateSensEnd-number': [...U8, 1], 'rateCorrectionEnd-number': [...U8, 1], 'rateWeightEnd-number': [...U8, 1],
        'addRollToYawRc-number': [...U8, 1], 'addYawToRollRc-number': [...U8, 1],
        tpa_P: [...U8, 100], tpa_I: [...U8, 100], tpa_D: [...U8, 100], 'tpa-breakpoint': [...U16, 1],
        spa_P: [...U8, 1], spa_I: [...U8, 1], spa_D: [...U8, 1],
        spaRoll_P: [...U8, 1], spaRoll_I: [...U8, 1], spaRoll_D: [...U8, 1],
        spaPitch_P: [...U8, 1], spaPitch_I: [...U8, 1], spaPitch_D: [...U8, 1],
        spaYaw_P: [...U8, 1], spaYaw_I: [...U8, 1], spaYaw_D: [...U8, 1],
        throttleLimitPercent: [...U8, 1], mid: [...U8, 100], expo: [...U8, 100],
        // API below 1.44 sends this value in a u8 slot and again in a u16 slot
        gyroLowpassFrequency: [...U8, 1],
        gyroLowpassFrequencyRoll: [...U16, 1], gyroLowpassFrequencyPitch: [...U16, 1], gyroLowpassFrequencyYaw: [...U16, 1],
        gyroLowpass2Frequency: [...U16, 1], gyroLowpass2FrequencyRoll: [...U16, 1],
        gyroLowpass2FrequencyPitch: [...U16, 1], gyroLowpass2FrequencyYaw: [...U16, 1],
        gyroNotch1Frequency: [...U16, 1], gyroNotch1Cutoff: [...U16, 1],
        gyroNotch2Frequency: [...U16, 1], gyroNotch2Cutoff: [...U16, 1],
        DynamicNotchQ: [...U16, 1], DynamicNotchCount: [...U8, 1], DynamicNotchMin: [...U16, 1], DynamicNotchMax: [...U16, 1],
        'gyroABGalpha-number': [...U16, 1], 'gyroABGboost-number': [...U16, 1], 'gyroABGhalflife-number': [...U8, 1],
        'dtermABGalpha-number': [...U16, 1], 'dtermABGboost-number': [...U16, 1], 'dtermABGhalflife-number': [...U8, 1],
        kalmanQCoefficient: [...U16, 1], kalmanRCoefficient: [...U16, 1],
        imuf_roll_q: [...U16, 1], imuf_pitch_q: [...U16, 1], imuf_yaw_q: [...U16, 1], imuf_w: [...U16, 1],
        imuf_sharpness: [...U16, 1], imuf_ptn_order: [...U16, 1],
        imuf_roll_lpf_cutoff_hz: [...U16, 1], imuf_pitch_lpf_cutoff_hz: [...U16, 1],
        imuf_yaw_lpf_cutoff_hz: [...U16, 1], imuf_acc_lpf_cutoff_hz: [...U16, 1],
        smartdTermRoll: [...U8, 1], smartdTermPitch: [...U8, 1], smartdTermYaw: [...U8, 1],
        witchcraftRoll: [...U8, 1], witchcraftPitch: [...U8, 1], witchcraftYaw: [...U8, 1],
        dtermLowpassFrequency: [...U16, 1], dtermLowpassFrequencyRoll: [...U16, 1],
        dtermLowpassFrequencyPitch: [...U16, 1], dtermLowpassFrequencyYaw: [...U16, 1],
        dtermLowpass2Frequency: [...U16, 1], dtermLowpass2FrequencyRoll: [...U16, 1],
        dtermLowpass2FrequencyPitch: [...U16, 1], dtermLowpass2FrequencyYaw: [...U16, 1],
        dTermNotchFrequency: [...U16, 1], dTermNotchCutoff: [...U16, 1],
        dynamicDNotchFilterNotch: [...U16, 1], yawLowpassFrequency: [...U16, 1],
        'pidTuningTLLowOuput-number': [...U8, 1], 'pidTuningTLHighOuput-number': [...U8, 1],
        'axisLockMultiplier-number': [...U8, 1], 'axisLockHz-number': [...U8, 1],
    },
};

// lenient count, independent of the tag parser: every "<input" tag (a quote-aware scan, so a ">" or "<"
// inside a value does not end it) must contain a whole "type" attribute name set to number in any quoting or spacing
function lenientCount(html) {
    return stripNonMarkup(html).split(/<input\b/i).slice(1)
        .map((chunk) => /^(?:[^>"']|"[^"]*"|'[^']*')*/.exec(chunk)[0])
        .filter((tag) => /(?<![\w:.-])type\s*=\s*["']?number/i.test(decodeEntities(tag))).length;
}

function tabInputs(tab) {
    const html = fs.readFileSync(path.join(ROOT, 'src', 'tabs', tab + '.html'), 'utf8');
    return { inputs: numberInputs(html), lenient: lenientCount(html) };
}

test('lenient count respects attribute names and tag boundaries', () => {
    assert.strictEqual(lenientCount('<input type="text" data-type="number" name="label">'), 0);
    assert.strictEqual(lenientCount('<input title="a < b" type="number" name="x" min="0" max="1">'), 1);
    assert.strictEqual(lenientCount('<input type = number name="a"><input type=\'number\' name="b">'), 2);
});

for (const tab of Object.keys(WIRE)) {
    test(tab + ': every number input has a wire width and a range inside it', () => {
        const { inputs, lenient } = tabInputs(tab);
        assert.ok(inputs.length > 0);
        assert.strictEqual(inputs.length, lenient, tab + ': parser missed a number input');
        for (const input of inputs) {
            assert.ok(input.name in WIRE[tab], tab + ': no wire width listed for ' + input.name);
            const wire = WIRE[tab][input.name];
            if (wire === null) { continue; }
            assert.notStrictEqual(input.min, null, input.name + ' has no min');
            assert.notStrictEqual(input.max, null, input.name + ' has no max');
            const [lo, hi, scale] = wire;
            assert.ok(parseFloat(input.min) * scale >= lo, input.name + ' min below wire minimum');
            assert.ok(parseFloat(input.max) * scale <= hi, input.name + ' max above wire maximum');
        }
    });
}

test('osd: position limits cover the video grid and fit the 5-bit row and 6-bit column fields', () => {
    const html = fs.readFileSync(path.join(ROOT, 'src', 'tabs', 'osd.html'), 'utf8');
    const grid = { PAL: [30, 16], NTSC: [30, 13], HD: [50, 18] }; // columns, rows
    for (const type of Object.keys(grid)) {
        const m = new RegExp('data-limit="position-' + type + '"[^>]*>').exec(html);
        assert.ok(m, 'missing position limit for ' + type);
        const max = parseInt(/max="(\d+)"/.exec(m[0])[1], 10);
        const min = parseInt(/min="(-?\d+)"/.exec(m[0])[1], 10);
        const [cols, rows] = grid[type];
        assert.strictEqual(min, 0);
        assert.strictEqual(max, cols * rows - 1);
        assert.ok(Math.floor(max / cols) <= 0x1F, type + ' row exceeds 5 bits');
        assert.ok(max % cols <= 0x3F, type + ' column exceeds 6 bits');
    }
});
