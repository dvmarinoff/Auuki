//
// Workout card
//
// Maps a decoded FIT activity into the numbers and the two charts for the
// social media uploadable (Strava).
//
// The top chart is the recorded power, heart rate, SmO2, and THb.
// The bottom chart is the planned workout, the same interval bars as the
// graph under #graph-workout. Both charts share one clock.

import { equals, formatDate, isNumber } from '../functions.js';
import { formatTime } from '../utils.js';
import { activityStats } from './stats.js';

const BUCKETS = 1200;

// A cooldown shorter than this is left off the picture.
// A cooldown this long or longer stays, and the workout bars narrow
// so the longer ride still fits the width.
const COOLDOWN_KEEP_SECONDS = 10 * 60;

// Edit this object to move the picture.
// The two charts stack on the bottom of the card.
// section-stats is the duration and the zone blocks above those charts.
const layout = {
    card: { width: 1024, height: 683 },
    charts: {
        // Left edge of both charts. 0 is the left edge of the card.
        x: 0,
        // null uses the full card width.
        width: null,
        height: 140,
        // Pixels between the bottom of the workout chart and the bottom of the card.
        bottom: 0,
        // Pixels between the metric chart and the workout chart. 0 means they touch.
        gap: 0,
    },
    sectionStats: {
        // Used when y is 'above-charts': the gap between the bottom of this
        // block and the top of the metric chart.
        aboveCharts: 24,
        // 'center' centers the block. A number is its left edge, in pixels.
        x: 'center',
        // 'above-charts' sits the block on aboveCharts. A number is its top edge.
        y: 'above-charts',
        // Gap between the duration row and the zone row.
        rowGap: 24,
        // Gap between power, heart rate, and SmO2.
        columnGap: 24,
    },
    singleStat: {
        labelSize: 12,
        labelHeight: 12,
        labelGap: 5,
        valueSize: 32,
        valueHeight: 32,
    },
    tripleStat: {
        labelSize: 12,
        labelHeight: 11,
        columnWidth: { min: 60, avg: 80, max: 60 },
        columnGap: 2,
        minSize: 24,
        avgSize: 32,
        maxSize: 24,
        valueHeight: 32,
        captionGap: 4,
        captionSize: 10,
        captionHeight: 10,
        zoneGap: 10,
        zoneLabelSize: 14,
    },
    zoneBar: {
        width: 300,
        height: 24,
        // A slice smaller than this shows the color and hides the number.
        hideLabelBelow: 2,
    },
};

function singleStatHeight(spec = layout.singleStat) {
    return spec.labelHeight + spec.labelGap + spec.valueHeight;
}

function tripleStatHeight(spec = layout.tripleStat, zone = layout.zoneBar) {
    return spec.labelHeight
        + spec.valueHeight
        + spec.captionGap
        + spec.captionHeight
        + spec.zoneGap
        + zone.height;
}

// Turns the layout object into the pixel boxes the canvas paints.
function frames(spec = layout) {
    const cardWidth = spec.card.width;
    const cardHeight = spec.card.height;
    const chartWidth = spec.charts.width ?? cardWidth;
    const chartHeight = spec.charts.height;
    const workoutPlot = {
        x: spec.charts.x,
        y: cardHeight - spec.charts.bottom - chartHeight,
        width: chartWidth,
        height: chartHeight,
    };
    const plot = {
        x: spec.charts.x,
        y: workoutPlot.y - spec.charts.gap - chartHeight,
        width: chartWidth,
        height: chartHeight,
    };
    return {
        width: cardWidth,
        height: cardHeight,
        plot,
        workoutPlot,
    };
}

const CARD = frames(layout);

function metricsOnCard(stats) {
    const list = [];
    if(stats?.power) list.push(stats.power);
    if(stats?.heartRate) list.push(stats.heartRate);
    if(stats?.smo2) list.push(stats.smo2);
    return list;
}

// Where the whole section-stats block sits, for the metrics this ride has.
function sectionStatsBox(card) {
    const spec = card.layout.sectionStats;
    const count = metricsOnCard(card.stats).length;
    const groupWidth = equals(count, 0)
        ? 0
        : count * card.layout.zoneBar.width + (count - 1) * spec.columnGap;
    const height = equals(count, 0)
        ? singleStatHeight(card.layout.singleStat)
        : singleStatHeight(card.layout.singleStat) + spec.rowGap + tripleStatHeight(card.layout.tripleStat, card.layout.zoneBar);
    const left = isNumber(spec.x)
        ? spec.x
        : (card.width - groupWidth) / 2;
    const top = isNumber(spec.y)
        ? spec.y
        : card.plot.y - spec.aboveCharts - height;
    const rowTop = top + singleStatHeight(card.layout.singleStat) + spec.rowGap;
    return { left, top, width: groupWidth, height, count, rowTop };
}

// The number printed inside a zone slice. Empty when the slice is under the cutoff.
function zoneLabel(percent, hideBelow = layout.zoneBar.hideLabelBelow) {
    if(!isNumber(percent) || !Number.isFinite(percent) || percent < hideBelow) return '';
    return `${Math.round(percent)}`;
}

// Same zone colors as the bars in the on-screen workout graph.
const ZONE_COLOR = {
    one: '#636468',
    two: '#328AFF',
    three: '#44A5AB',
    four: '#57C057',
    five: '#F8C73A',
    six: '#FF663A',
    seven: '#FE340B',
};

// Same cut points as models.ftp. A target of 1 means FTP.
const ZONE_PERCENT = {
    one: 0.54,
    two: 0.75,
    three: 0.87,
    four: 0.94,
    five: 1.05,
    six: 1.20,
};

function isFiniteNumber(value) {
    return typeof value === 'number' && Number.isFinite(value);
}

function powerSample(value) {
    return isFiniteNumber(value) && value > 0 && value < 3000;
}

function heartSample(value) {
    return isFiniteNumber(value) && value >= 30 && value <= 220;
}

function smo2Sample(value) {
    return isFiniteNumber(value) && value > 0 && value <= 100;
}

function thbSample(value) {
    return isFiniteNumber(value) && value > 0 && value <= 40;
}

function isDataMessage(message) {
    if(!message || !message.fields || Array.isArray(message.fields)) return false;
    if(message.type && message.type !== 'data') return false;
    return true;
}

function isChartRecord(fields) {
    return isFiniteNumber(fields.timestamp) && fields.time === undefined;
}

// Keep one value per second. A missing sample stays a hole so the line breaks
// instead of dropping to zero.
function collect(records, read, accept) {
    const samples = [];
    let sum = 0;
    let count = 0;
    let min = Infinity;
    let max = -Infinity;

    for(let i = 0; i < records.length; i++) {
        const value = read(records[i]);
        if(!accept(value)) {
            samples.push(null);
            continue;
        }
        samples.push(value);
        sum += value;
        count += 1;
        if(value < min) min = value;
        if(value > max) max = value;
    }

    if(count === 0) return null;
    return { samples, avg: sum / count, min, max, count };
}

function bucketValues(values, bucketCount = BUCKETS) {
    if(!values || values.length === 0) return [];
    const count = Math.max(1, Math.min(bucketCount, values.length));
    const buckets = [];

    for(let i = 0; i < count; i++) {
        const start = Math.floor(i * values.length / count);
        const end = Math.max(start + 1, Math.floor((i + 1) * values.length / count));
        let sum = 0;
        let n = 0;
        for(let j = start; j < end; j++) {
            const value = values[j];
            if(!isFiniteNumber(value)) continue;
            sum += value;
            n += 1;
        }
        buckets.push(n ? sum / n : null);
    }

    return buckets;
}

function paddedScale(buckets, floor = null, ceil = null) {
    let min = Infinity;
    let max = -Infinity;
    for(let i = 0; i < buckets.length; i++) {
        const value = buckets[i];
        if(!isFiniteNumber(value)) continue;
        if(value < min) min = value;
        if(value > max) max = value;
    }
    if(!isFiniteNumber(min)) return { min: 0, max: 1 };

    if((max - min) < 1) {
        min -= 1;
        max += 1;
    } else {
        const pad = (max - min) * 0.08;
        min -= pad;
        max += pad;
    }
    if(floor !== null && min < floor) min = floor;
    if(ceil !== null && max > ceil) max = ceil;
    if(max <= min) max = min + 1;
    return { min, max };
}

function powerScale(buckets) {
    let max = 0;
    for(let i = 0; i < buckets.length; i++) {
        const value = buckets[i];
        if(isFiniteNumber(value) && value > max) max = value;
    }
    max = Math.max(100, max * 1.08);
    return { min: 0, max };
}

function seriesFrom(collected, scale, buckets) {
    return {
        avg: collected.avg,
        min: collected.min,
        max: collected.max,
        buckets,
        scale,
    };
}

// Place each sample on the activity clock, then average the samples that
// fall in each slice of the shared window. A slice with no sample stays empty.
function samplesOnClock(records, activitySeconds, read, accept) {
    const n = records.length;
    const samples = [];
    const span = activitySeconds > 0 ? activitySeconds : 0;

    for(let i = 0; i < n; i++) {
        const t = n === 1 ? 0 : (i / (n - 1)) * span;
        const value = read(records[i]);
        samples.push({ t, v: accept(value) ? value : null });
    }

    return samples;
}

function bucketByTime(samples, windowSeconds, bucketCount = BUCKETS) {
    if(!(windowSeconds > 0)) return [];
    const count = Math.max(1, Math.min(bucketCount, Math.ceil(windowSeconds)));
    const sums = new Array(count).fill(0);
    const ns = new Array(count).fill(0);

    for(let i = 0; i < samples.length; i++) {
        const sample = samples[i];
        if(!isFiniteNumber(sample.v)) continue;
        if(sample.t < 0 || sample.t > windowSeconds + 0.001) continue;
        let index = Math.floor((sample.t / windowSeconds) * count);
        if(index >= count) index = count - 1;
        if(index < 0) index = 0;
        sums[index] += sample.v;
        ns[index] += 1;
    }

    const buckets = [];
    for(let i = 0; i < count; i++) {
        buckets.push(ns[i] ? sums[i] / ns[i] : null);
    }
    return buckets;
}

// activitySeconds and workoutSeconds are both in seconds.
// Returns the shared clock the two charts use.
function chartWindow(activitySeconds, workoutSeconds) {
    const activity = activitySeconds > 0 ? activitySeconds : 0;
    const workout = workoutSeconds > 0 ? workoutSeconds : 0;

    if(workout === 0) {
        return { seconds: activity, mode: 'activity' };
    }

    const extra = activity - workout;
    if(extra >= COOLDOWN_KEEP_SECONDS) {
        return { seconds: activity, mode: 'compress' };
    }

    return { seconds: workout, mode: extra > 0 ? 'crop' : 'workout' };
}

function zoneName(relative) {
    if(!isFiniteNumber(relative)) return 'one';
    if(relative < ZONE_PERCENT.one) return 'one';
    if(relative < ZONE_PERCENT.two) return 'two';
    if(relative < ZONE_PERCENT.three) return 'three';
    if(relative < ZONE_PERCENT.four) return 'four';
    if(relative < ZONE_PERCENT.five) return 'five';
    if(relative < ZONE_PERCENT.six) return 'six';
    return 'seven';
}

// A target below 9 is a fraction of FTP, the same rule as models.ftp.toAbsolute.
function shownPower(power, ftp) {
    if(!isFiniteNumber(power)) return { value: 0, relative: 0 };
    if(power < 9) {
        const relative = power;
        const value = positive(ftp)
            ? Math.round((Math.round(power * 100) / 100) * ftp)
            : power;
        return { value, relative };
    }
    return {
        value: power,
        relative: positive(ftp) ? power / ftp : null,
    };
}

function intervalDuration(interval) {
    if(isFiniteNumber(interval?.duration) && interval.duration > 0) {
        return interval.duration;
    }
    const steps = Array.isArray(interval?.steps) ? interval.steps : [];
    let total = 0;
    for(let i = 0; i < steps.length; i++) {
        if(isFiniteNumber(steps[i]?.duration) && steps[i].duration > 0) {
            total += steps[i].duration;
        }
    }
    return total;
}

function workoutSecondsOf(workout) {
    const intervals = workout?.intervals;
    if(!Array.isArray(intervals)) return 0;
    let total = 0;
    for(let i = 0; i < intervals.length; i++) {
        total += intervalDuration(intervals[i]);
    }
    return total;
}

function powerMaxFor(intervals, ftp) {
    let highest = positive(ftp) ? ftp * 1.6 : 0;
    for(let i = 0; i < intervals.length; i++) {
        const steps = Array.isArray(intervals[i].steps) ? intervals[i].steps : [];
        for(let j = 0; j < steps.length; j++) {
            const shown = shownPower(steps[j]?.power, ftp);
            if(shown.value > highest) highest = shown.value;
        }
    }
    return highest > 0 ? highest : 1;
}

// The on-screen graph keeps short bars visible, so a very easy step
// is still 14% of the chart instead of a hairline.
function barHeight(power, powerMax) {
    const ratio = powerMax > 0 ? (power / powerMax) * 0.90 : 0;
    if(ratio < 0.10) return 0.14;
    return ratio;
}

function workoutBars(workout, windowSeconds, ftp) {
    const intervals = Array.isArray(workout?.intervals) ? workout.intervals : [];
    if(intervals.length === 0 || !(windowSeconds > 0)) return [];

    const powerMax = powerMaxFor(intervals, ftp);
    const bars = [];
    let cursor = 0;

    for(let i = 0; i < intervals.length; i++) {
        const interval = intervals[i];
        const planned = intervalDuration(interval);
        const steps = Array.isArray(interval.steps) && interval.steps.length > 0
            ? interval.steps
            : [{ duration: planned, power: 0 }];
        const share = steps.length > 0 ? planned / steps.length : 0;

        for(let j = 0; j < steps.length; j++) {
            const step = steps[j];
            const duration = isFiniteNumber(step?.duration) && step.duration > 0
                ? step.duration
                : share;
            const t0 = cursor;
            const t1 = cursor + duration;
            cursor = t1;
            if(t0 >= windowSeconds) continue;

            const end = Math.min(t1, windowSeconds);
            const shown = shownPower(step?.power, ftp);
            const zone = zoneName(shown.relative);
            bars.push({
                x0: t0 / windowSeconds,
                x1: end / windowSeconds,
                h: barHeight(shown.value, powerMax),
                color: ZONE_COLOR[zone],
            });
        }
    }

    return bars;
}

// Keep only the durations and power targets. The picture reads this later,
// because the saved FIT file does not contain the planned intervals.
function workoutSnapshot(workout) {
    const intervals = workout?.intervals;
    if(!Array.isArray(intervals) || intervals.length === 0) return null;

    const slim = [];
    for(let i = 0; i < intervals.length; i++) {
        const interval = intervals[i];
        const stepsIn = Array.isArray(interval?.steps) ? interval.steps : [];
        const steps = [];
        for(let j = 0; j < stepsIn.length; j++) {
            const step = stepsIn[j];
            steps.push({
                duration: isFiniteNumber(step?.duration) ? step.duration : 0,
                power: isFiniteNumber(step?.power) ? step.power : 0,
            });
        }
        slim.push({
            duration: isFiniteNumber(interval?.duration) ? interval.duration : 0,
            steps,
        });
    }

    let duration = 0;
    for(let i = 0; i < slim.length; i++) duration += intervalDuration(slim[i]);
    return { duration, intervals: slim };
}

function positive(value) {
    return isFiniteNumber(value) && value > 0;
}

function sessionNumber(sessionValue, computed) {
    if(positive(sessionValue)) return sessionValue;
    return computed;
}

function durationSeconds(records, session, summary) {
    if(isFiniteNumber(summary.duration) && summary.duration >= 0) {
        return summary.duration;
    }
    if(positive(session?.total_timer_time) || session?.total_timer_time === 0) {
        return session.total_timer_time;
    }
    if(records.length >= 2) {
        const firstTime = records[0].timestamp;
        const lastTime = records[records.length - 1].timestamp;
        return Math.max(0, (lastTime - firstTime) / 1000);
    }
    return 0;
}

function dateLabel(timestamp) {
    if(!isFiniteNumber(timestamp)) return '';
    return formatDate({ date: new Date(timestamp), separator: '/' });
}

function whole(value) {
    return `${Math.round(value)}`;
}

function places(value, digits) {
    return Number(value).toFixed(digits);
}

function timedSeries(records, activitySeconds, windowSeconds, read, accept, scaleFor) {
    const collected = collect(records, read, accept);
    if(!collected) return null;
    const samples = samplesOnClock(records, activitySeconds, read, accept);
    const buckets = bucketByTime(samples, windowSeconds);
    return seriesFrom(collected, scaleFor(buckets), buckets);
}

// messages: decoded FIT messages ({ type, name, fields }).
// summary: the label stored next to the file (name, timestamp, duration).
// workout: the planned intervals, or null when this ride has no plan.
// The FTP number is used only to size and color the plan. It is not returned.
function cardFromMessages(messages, summary = {}, workout = null) {
    const list = Array.isArray(messages) ? messages : [];
    const records = [];
    let session = null;

    for(let i = 0; i < list.length; i++) {
        const message = list[i];
        if(!isDataMessage(message)) continue;
        if(message.name === 'session') session = message.fields;
        if(message.name === 'record' && isChartRecord(message.fields)) {
            records.push(message.fields);
        }
    }

    const activitySeconds = durationSeconds(records, session, summary);
    const planSeconds = workoutSecondsOf(workout);
    const window = chartWindow(activitySeconds, planSeconds);
    const ftp = positive(session?.threshold_power) ? session.threshold_power : null;
    const series = {};

    const power = timedSeries(
        records, activitySeconds, window.seconds,
        (r) => r.power, powerSample, powerScale
    );
    const heart = timedSeries(
        records, activitySeconds, window.seconds,
        (r) => r.heart_rate, heartSample,
        (buckets) => paddedScale(buckets, 0, null)
    );
    const smo2 = timedSeries(
        records, activitySeconds, window.seconds,
        (r) => r.saturated_hemoglobin_percent, smo2Sample,
        (buckets) => paddedScale(buckets, 0, 100)
    );
    const thb = timedSeries(
        records, activitySeconds, window.seconds,
        (r) => r.total_hemoglobin_conc, thbSample,
        (buckets) => paddedScale(buckets, 0, null)
    );

    if(power) series.power = power;
    if(heart) series.heartRate = heart;
    if(smo2) series.smo2 = smo2;
    if(thb) series.thb = thb;

    const tiles = [
        { label: 'Duration', value: formatTime({
            value: Math.round(durationSeconds(records, session, summary)),
            format: 'hh:mm:ss',
        }) },
    ];

    if(series.power) {
        const avg = sessionNumber(session?.avg_power, series.power.avg);
        const max = sessionNumber(session?.max_power, series.power.max);
        tiles.push({ label: 'Avg Power', value: `${whole(avg)} W` });
        tiles.push({ label: 'Max Power', value: `${whole(max)} W` });
    }
    if(series.heartRate) {
        const avg = sessionNumber(session?.avg_heart_rate, series.heartRate.avg);
        const max = sessionNumber(session?.max_heart_rate, series.heartRate.max);
        tiles.push({ label: 'Avg HR', value: whole(avg) });
        tiles.push({ label: 'Max HR', value: whole(max) });
    }
    if(series.smo2) {
        tiles.push({ label: 'SmO2', value: `${places(series.smo2.avg, 1)}%` });
    }
    if(series.thb) {
        tiles.push({ label: 'THb', value: `${places(series.thb.avg, 2)} g/dL` });
    }

    const name = (typeof summary.name === 'string' && summary.name.trim())
        ? summary.name.trim()
        : 'Workout';

    const stats = activityStats.read({ records, session, summary });

    return {
        name,
        dateLabel: dateLabel(summary.timestamp),
        tiles,
        stats,
        series,
        window,
        workoutBars: workoutBars(workout, window.seconds, ftp),
        layout,
        plot: CARD.plot,
        workoutPlot: CARD.workoutPlot,
        width: CARD.width,
        height: CARD.height,
    };
}

// Canvas y grows downward, so a bigger value is a smaller y.
function pointsFor(buckets, scale, plot) {
    const n = buckets.length;
    const span = (scale.max - scale.min) || 1;
    const points = [];

    for(let i = 0; i < n; i++) {
        const value = buckets[i];
        if(!isFiniteNumber(value)) {
            points.push(null);
            continue;
        }
        const x = n === 1
            ? plot.x + plot.width / 2
            : plot.x + (i / (n - 1)) * plot.width;
        const t = (value - scale.min) / span;
        const y = plot.y + plot.height - t * plot.height;
        points.push({ x, y });
    }

    return points;
}

export {
    BUCKETS,
    CARD,
    COOLDOWN_KEEP_SECONDS,
    bucketValues,
    chartWindow,
    cardFromMessages,
    frames,
    layout,
    metricsOnCard,
    pointsFor,
    sectionStatsBox,
    workoutSnapshot,
    zoneLabel,
};
