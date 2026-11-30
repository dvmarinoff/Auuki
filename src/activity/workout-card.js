//
// Workout card
//
// Places the stats object and the planned workout on the upload picture.
// The numbers are already on the stats object. This file only decides
// where the sections sit, and draws them.
//
// Zone cuts and colors come from models.trainingZones when a bar is drawn.
// Reading them while this file is loading would run before models.js has
// finished starting, because models.js imports this file.

import { equals, exists, isArray, isNumber } from '../functions.js';
import { formatTime } from '../utils.js';
import { appColors } from '../models/enums.js';
import { models } from '../models/models.js';

// Edit this object to move the picture.
// The two charts stack on the bottom of the card.
// section-stats is the duration and the zone blocks above those charts.
const SPEC = Object.freeze({
    card: { width: 1024, height: 683 },
    // Passed to canvas.toBlob. 1 keeps the most detail and makes the largest file.
    imageQuality: 0.80, // 0.92,
    // Bitmap pixels per layout pixel. 2 writes a 2048×1366 JPEG.
    // The layout numbers stay in 1024×683 space.
    exportScale: 2, // 1.0
    // A cooldown shorter than this is left off the picture.
    // A cooldown this long or longer stays, and the workout bars narrow
    // so the longer ride still fits the width.
    cooldownKeepSeconds: 10 * 60,
    ink: appColors.get('white'),
    font: 'Rubik',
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
        lineWidth: 3,
        // A single sample has no neighbor. The pen still draws this many pixels,
        // so that one reading is visible.
        loneMark: 2,
        divider: appColors.get('divider'),
    },
    // Each line reads one FIT field. The vertical scale uses the min and max
    // already stored on the matching stats metric, plus the padding here.
    // headroom lifts the top of the power chart. pad adds space above and below.
    // fixedMin/fixedMax pin the chart, which is what SmO2 uses (0 to 100).
    lines: [
        {
            key: 'power',
            field: 'power',
            color: appColors.get('zone-yellow'),
            floor: 0,
            headroom: 1.08,
            minTop: 100,
        },
        {
            key: 'heartRate',
            field: 'heart_rate',
            color: appColors.get('zone-red'),
            floor: 0,
            pad: 0.08,
        },
        {
            key: 'smo2',
            field: 'saturated_hemoglobin_percent',
            color: appColors.get('zone-green'),
            fixedMin: 0,
            fixedMax: 100,
        },
        {
            key: 'thb',
            field: 'total_hemoglobin_conc',
            color: appColors.get('zone-orange'),
            floor: 0,
            pad: 0.08,
        },
    ],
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
    // A target below relativeBelow is a fraction of FTP, same rule as
    // FTP.toAbsolute. Bar height is that watt target divided by the
    // recorded peak, stats.power.max, then multiplied by heightScale.
    // A very short bar is raised to minHeight so an easy step stays visible.
    workout: {
        relativeBelow: 9,
        heightScale: 0.84, // 0.90, 1.0
        shortBelow: 0.10,
        minHeight: 0.14,
    },
    // Tiles are drawn only when that metric's count is above 0.
    // THb is a line on the chart. It has no tile.
    tiles: [
        { key: 'power', label: 'power' },
        { key: 'heartRate', label: 'heart rate' },
        { key: 'smo2', label: 'smo2' },
    ],
});

// const COOLDOWN_KEEP_SECONDS = layout.cooldownKeepSeconds;

function singleStatHeight(spec) {
    return spec.labelHeight + spec.labelGap + spec.valueHeight;
}

function tripleStatHeight(spec, zone) {
    return spec.labelHeight
        + spec.valueHeight
        + spec.captionGap
        + spec.captionHeight
        + spec.zoneGap
        + zone.height;
}

function frames() {
    const cardWidth = SPEC.card.width;
    const cardHeight = SPEC.card.height;
    let chartWidth = SPEC.charts.width;
    if(equals(chartWidth, null)) chartWidth = cardWidth;
    const chartHeight = SPEC.charts.height;
    const workoutPlot = {
        x: SPEC.charts.x,
        y: cardHeight - SPEC.charts.bottom - chartHeight,
        width: chartWidth,
        height: chartHeight,
    };
    const plot = {
        x: SPEC.charts.x,
        y: workoutPlot.y - SPEC.charts.gap - chartHeight,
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

const CARD = frames();

function tileCount(stats, tiles) {
    if(!exists(stats)) return 0;
    let count = 0;
    for(let i = 0; i < tiles.length; i++) {
        const metric = stats[tiles[i].key];
        if(exists(metric) && metric.count > 0) count = count + 1;
    }
    return count;
}

function sectionStatsBox(card) {
    const spec = card.layout.sectionStats;
    const zone = card.layout.zoneBar;
    const count = tileCount(card.stats, card.layout.tiles);
    let groupWidth = 0;
    if(count > 0) {
        groupWidth = count * zone.width + (count - 1) * spec.columnGap;
    }
    let height = singleStatHeight(card.layout.singleStat);
    if(count > 0) {
        height = height + spec.rowGap + tripleStatHeight(card.layout.tripleStat, zone);
    }
    let left = (card.frame.width - groupWidth) / 2;
    if(isNumber(spec.x)) left = spec.x;
    let top = card.frame.plot.y - spec.aboveCharts - height;
    if(isNumber(spec.y)) top = spec.y;
    const rowTop = top + singleStatHeight(card.layout.singleStat) + spec.rowGap;
    return { left, top, width: groupWidth, height, count, rowTop };
}

// One layout pixel covers exportScale bitmap pixels. Rounding here parks an
// edge on a whole bitmap dot after the canvas transform.
function deviceEdge(layoutPixel, scale) {
    return Math.round(layoutPixel * scale) / scale;
}

function zoneLabel(percent, hideBelow = SPEC.zoneBar.hideLabelBelow) {
    if(percent < hideBelow) return '';
    return `${Math.round(percent)}`;
}

function chartWindow(activitySeconds, workoutSeconds) {
    let activity = 0;
    if(activitySeconds > 0) activity = activitySeconds;
    let workout = 0;
    if(workoutSeconds > 0) workout = workoutSeconds;

    if(equals(workout, 0)) {
        return { seconds: activity, mode: 'activity' };
    }

    const extra = activity - workout;
    if(extra >= SPEC.cooldownKeepSeconds) {
        return { seconds: activity, mode: 'compress' };
    }
    if(extra > 0) {
        return { seconds: workout, mode: 'crop' };
    }
    return { seconds: workout, mode: 'workout' };
}

// stats: the object returned by activityStats.from.
// workout: the planned intervals, or null when this ride has no plan.
function cardFromMessages(stats, workout) {
    let workoutSeconds = 0;
    if(exists(workout) && workout.duration > 0) workoutSeconds = workout.duration;
    return {
        stats,
        workout,
        window: chartWindow(stats.duration, workoutSeconds),
        SPEC,
        frame: CARD,
    };
}

// The saved activity stores this slim plan. The FIT file does not contain
// the interval targets, so the picture reads them from the activity record.
function workoutSnapshot(workout) {
    if(!exists(workout) || !isArray(workout.intervals) || equals(workout.intervals.length, 0)) {
        return null;
    }

    const slim = [];
    let duration = 0;
    for(let i = 0; i < workout.intervals.length; i++) {
        const interval = workout.intervals[i];
        let stepsIn = [];
        if(isArray(interval.steps)) stepsIn = interval.steps;
        const steps = [];
        let stepDuration = 0;
        for(let j = 0; j < stepsIn.length; j++) {
            const step = stepsIn[j];
            let stepSeconds = 0;
            if(step.duration > 0) stepSeconds = step.duration;
            let power = 0;
            if(exists(step.power)) power = step.power;
            steps.push({ duration: stepSeconds, power });
            stepDuration = stepDuration + stepSeconds;
        }
        let intervalSeconds = stepDuration;
        if(interval.duration > 0) intervalSeconds = interval.duration;
        duration = duration + intervalSeconds;
        slim.push({ duration: intervalSeconds, steps });
    }
    return { duration, intervals: slim };
}

function rangeFor(spec, metric) {
    if(exists(spec.fixedMin)) {
        return { min: spec.fixedMin, max: spec.fixedMax };
    }
    if(exists(spec.headroom)) {
        let top = metric.max * spec.headroom;
        if(top < spec.minTop) top = spec.minTop;
        return { min: spec.floor, max: top };
    }
    let lo = metric.min;
    let hi = metric.max;
    const spread = hi - lo;
    if(spread < 1) {
        lo = lo - 1;
        hi = hi + 1;
    } else {
        const pad = spread * spec.pad;
        lo = lo - pad;
        hi = hi + pad;
    }
    if(lo < spec.floor) lo = spec.floor;
    if(hi <= lo) hi = lo + 1;
    return { min: lo, max: hi };
}

function drawLines(ctx, card) {
    const stats = card.stats;
    if(!isArray(stats.records)) return;
    const windowSeconds = card.window.seconds;
    if(!(windowSeconds > 0)) return;

    const plot = card.frame.plot;
    const specs = card.layout.lines;
    const charts = card.layout.charts;
    const pens = [];
    const plotBottom = plot.y + plot.height;
    let mark = charts.lineWidth;
    if(mark < charts.loneMark) mark = charts.loneMark;

    for(let k = 0; k < specs.length; k++) {
        const metric = stats[specs[k].key];
        if(!exists(metric) || !(metric.count > 0)) continue;
        const scale = rangeFor(specs[k], metric);
        let span = scale.max - scale.min;
        if(!(span > 0)) span = 1;
        pens.push({
            path: new Path2D(),
            field: specs[k].field,
            color: specs[k].color,
            max: metric.max,
            min: scale.min,
            span,
            drawing: false,
            hasLone: false,
            loneX: 0,
            loneY: 0,
        });
    }
    if(equals(pens.length, 0)) return;

    const records = stats.records;
    const recordsLength = records.length;
    const span = stats.duration;
    const xScale = plot.width / windowSeconds;
    const pensLength = pens.length;

    for(let i = 0; i < recordsLength; i++) {
        let t = 0;
        if(recordsLength > 1) t = (i / (recordsLength - 1)) * span;
        // Records are placed in order, so the rest of the list is past the window.
        if(t > windowSeconds) break;

        const x = plot.x + t * xScale;
        const record = records[i];
        let fields = null;
        if(exists(record)) fields = record.fields;
        let rowHasSample = false;
        if(exists(fields) && !exists(fields.time)) rowHasSample = true;

        for(let k = 0; k < pensLength; k++) {
            const pen = pens[k];
            let value = 0;
            if(rowHasSample) {
                const raw = fields[pen.field];
                // A sample above the stats max was left out of the totals.
                if(raw > 0 && !(raw > pen.max)) value = raw;
            }
            if(equals(value, 0)) {
                if(pen.hasLone) pen.path.lineTo(pen.loneX + mark, pen.loneY);
                pen.drawing = false;
                pen.hasLone = false;
                continue;
            }
            const y = plotBottom - ((value - pen.min) / pen.span) * plot.height;
            if(!pen.drawing) {
                pen.path.moveTo(x, y);
                pen.drawing = true;
                pen.hasLone = true;
                pen.loneX = x;
                pen.loneY = y;
            } else {
                pen.path.lineTo(x, y);
                pen.hasLone = false;
            }
        }
    }

    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.lineWidth = charts.lineWidth;
    for(let k = 0; k < pensLength; k++) {
        const pen = pens[k];
        if(pen.hasLone) pen.path.lineTo(pen.loneX + mark, pen.loneY);
        ctx.strokeStyle = pen.color;
        ctx.stroke(pen.path);
    }
    ctx.restore();
}

function shownPower(power, ftp, spec) {
    if(power < spec.relativeBelow) {
        let value = power;
        if(ftp > 0) {
            value = Math.round((Math.round(power * 100) / 100) * ftp);
        }
        return value;
    }
    return power;
}

function barHeight(power, powerMax, spec) {
    const ratio = (power / powerMax) * spec.heightScale;
    if(ratio < spec.shortBelow) return spec.minHeight;
    if(ratio > 1) return 1;
    return ratio;
}

function drawWorkout(ctx, card) {
    const workout = card.workout;
    if(!exists(workout) || !isArray(workout.intervals) || equals(workout.intervals.length, 0)) {
        return;
    }
    const windowSeconds = card.window.seconds;
    if(!(windowSeconds > 0)) return;

    const plot = card.frame.workoutPlot;
    const spec = card.layout.workout;
    const trainingZones = models.trainingZones;
    const powerMax = card.stats.power.max;
    const powerBase = card.stats.powerBase;
    const scale = card.layout.exportScale;
    const dot = 1 / scale;
    const bottom = deviceEdge(plot.y + plot.height, scale);

    let cursor = 0;
    const intervalsLength = workout.intervals.length;

    for(let i = 0; i < intervalsLength; i++) {
        const interval = workout.intervals[i];
        let planned = 0;
        if(interval.duration > 0) planned = interval.duration;
        let steps = interval.steps;
        if(!isArray(steps) || equals(steps.length, 0)) {
            steps = [{ duration: planned, power: 0 }];
        }
        let share = 0;
        if(planned > 0) share = planned / steps.length;

        for(let j = 0; j < steps.length; j++) {
            const step = steps[j];
            let duration = share;
            let power = 0;
            if(exists(step) && step.duration > 0) duration = step.duration;
            if(exists(step) && exists(step.power)) power = step.power;
            const t0 = cursor;
            cursor = cursor + duration;
            if(!(duration > 0)) continue;
            if(t0 >= windowSeconds) continue;
            let end = cursor;
            if(cursor > windowSeconds) end = windowSeconds;

            const watts = shownPower(power, powerBase, spec);
            const fraction = barHeight(watts, powerMax, spec);
            const x0 = plot.x + (t0 / windowSeconds) * plot.width;
            const x1 = plot.x + (end / windowSeconds) * plot.width;
            const rawTop = plot.y + plot.height - fraction * plot.height;
            const left = deviceEdge(x0, scale);
            const right = deviceEdge(x1, scale);
            let barWidth = right - left;
            let barHeightPx = bottom - deviceEdge(rawTop, scale);
            if(!(barWidth > 0)) barWidth = dot;
            if(!(barHeightPx > 0)) barHeightPx = dot;
            ctx.fillStyle = trainingZones.powerToZone(watts, powerBase).color;
            ctx.fillRect(left, bottom - barHeightPx, barWidth, barHeightPx);
        }
    }
}

function metricZones(key) {
    const trainingZones = models.trainingZones;
    if(equals(key, 'power')) return trainingZones.powerZones;
    if(equals(key, 'heartRate')) return trainingZones.heartRateZones;
    if(equals(key, 'smo2')) return trainingZones.smo2Zones;
    return [];
}

function drawZoneBar(ctx, percentageInZone, zones, x, y, spec) {
    if(!exists(percentageInZone)) return;
    // Zone zero is time below the first heart-rate zone. It is not a slice,
    // and it is not part of the width total. The slices that remain fill the
    // same bar width for power, heart rate, and SmO2.
    let total = 0;
    for(let i = 0; i < zones.length; i++) {
        const zone = zones[i];
        if(equals(zone.name, 'zero')) continue;
        if(!exists(zone.color)) continue;
        const share = percentageInZone[zone.name];
        if(!exists(share)) continue;
        if(!(share.exact > 0)) continue;
        total = total + share.exact;
    }
    if(!(total > 0)) return;
    const bar = spec.zoneBar;
    const labelSize = spec.tripleStat.zoneLabelSize;
    let cursor = x;
    ctx.textAlign = 'center';
    // 'middle' centers the font box. Digits sit above that line, so the
    // label is placed from the measured ink instead.
    ctx.textBaseline = 'alphabetic';
    ctx.font = `700 ${labelSize}px ${spec.font}`;

    for(let i = 0; i < zones.length; i++) {
        const zone = zones[i];
        if(equals(zone.name, 'zero')) continue;
        const share = percentageInZone[zone.name];
        if(!exists(share)) continue;
        const percent = share.exact;
        if(!(percent > 0)) continue;
        const width = (percent / total) * bar.width;
        if(!exists(zone.color)) continue;
        const scale = spec.exportScale;
        const left = deviceEdge(cursor, scale);
        const right = deviceEdge(cursor + width, scale);
        const top = deviceEdge(y, scale);
        const bottom = deviceEdge(y + bar.height, scale);
        const sliceWidth = right - left;
        const sliceHeight = bottom - top;
        if(sliceWidth > 0 && sliceHeight > 0) {
            ctx.fillStyle = zone.color;
            ctx.fillRect(left, top, sliceWidth, sliceHeight);
            const label = zoneLabel(percent, bar.hideLabelBelow);
            if(!equals(label, '')) {
                const ink = ctx.measureText(label);
                const labelY = top
                    + (sliceHeight + ink.actualBoundingBoxAscent - ink.actualBoundingBoxDescent) / 2;
                ctx.fillStyle = spec.ink;
                ctx.fillText(label, left + sliceWidth / 2, labelY);
            }
        }
        cursor = cursor + width;
    }
}

function drawTriple(ctx, metric, tile, x, y, spec) {
    const triple = spec.tripleStat;
    const bar = spec.zoneBar;
    const centerX = x + bar.width / 2;
    const columns = [
        { key: 'min', width: triple.columnWidth.min, size: triple.minSize, caption: 'min' },
        { key: 'avg', width: triple.columnWidth.avg, size: triple.avgSize, caption: 'avg' },
        { key: 'max', width: triple.columnWidth.max, size: triple.maxSize, caption: 'max' },
    ];
    const valuesWidth = triple.columnWidth.min + triple.columnWidth.avg + triple.columnWidth.max
        + triple.columnGap * 2;
    const baseline = y + triple.labelHeight + triple.valueHeight;

    ctx.fillStyle = spec.ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `400 ${triple.labelSize}px ${spec.font}`;
    ctx.fillText(tile.label.toUpperCase(), centerX, y + triple.labelHeight / 2);

    let columnX = centerX - valuesWidth / 2;
    for(let i = 0; i < columns.length; i++) {
        const column = columns[i];
        ctx.textBaseline = 'alphabetic';
        ctx.font = `700 ${column.size}px ${spec.font}`;
        ctx.fillText(`${Math.round(metric[column.key])}`, columnX + column.width / 2, baseline);
        ctx.textBaseline = 'middle';
        ctx.font = `400 ${triple.captionSize}px ${spec.font}`;
        ctx.fillText(
            column.caption,
            columnX + column.width / 2,
            baseline + triple.captionGap + triple.captionHeight / 2,
        );
        columnX = columnX + column.width + triple.columnGap;
    }

    const barTop = baseline + triple.captionGap + triple.captionHeight + triple.zoneGap;
    drawZoneBar(ctx, metric.percentageInZone, metricZones(tile.key), x, barTop, spec);
}

function drawSection(ctx, card) {
    const box = sectionStatsBox(card);
    const spec = card.layout;
    const single = spec.singleStat;
    const centerX = box.left + box.width / 2;
    const clock = formatTime({
        value: Math.round(card.stats.duration),
        format: 'hh:mm:ss',
    });

    ctx.fillStyle = spec.ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `400 ${single.labelSize}px ${spec.font}`;
    ctx.fillText('DURATION', centerX, box.top + single.labelHeight / 2);
    ctx.font = `700 ${single.valueSize}px ${spec.font}`;
    ctx.fillText(
        clock,
        centerX,
        box.top + single.labelHeight + single.labelGap + single.valueHeight / 2,
    );

    const tiles = spec.tiles;
    let shown = 0;
    for(let i = 0; i < tiles.length; i++) {
        const tile = tiles[i];
        const metric = card.stats[tile.key];
        if(!exists(metric) || !(metric.count > 0)) continue;
        const x = box.left + shown * (spec.zoneBar.width + spec.sectionStats.columnGap);
        drawTriple(ctx, metric, tile, x, box.rowTop, spec);
        shown = shown + 1;
    }
}

function drawWorkoutCard(ctx, card) {
    const top = card.frame.plot;
    const bottom = card.frame.workoutPlot;

    ctx.save();
    ctx.beginPath();
    ctx.rect(top.x, top.y, top.width, (bottom.y + bottom.height) - top.y);
    ctx.clip();
    drawLines(ctx, card);
    drawWorkout(ctx, card);
    ctx.restore();

    ctx.strokeStyle = card.layout.charts.divider;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(top.x, bottom.y + 0.5);
    ctx.lineTo(top.x + top.width, bottom.y + 0.5);
    ctx.stroke();

    drawSection(ctx, card);
}

// Draws the photo in layout pixels. The caller has already scaled the
// context, so this 1024-wide draw covers the larger bitmap.
function drawBackground(ctx, image, frame) {
    const sw = image.naturalWidth || image.width;
    const sh = image.naturalHeight || image.height;
    const scale = Math.max(frame.width / sw, frame.height / sh);
    const dw = sw * scale;
    const dh = sh * scale;
    const dx = (frame.width - dw) / 2;
    const dy = (frame.height - dh) / 2;
    ctx.drawImage(image, dx, dy, dw, dh);
}

// The page already loads Rubik. Ask for the size the bitmap will actually
// paint. A 12px layout size at exportScale 2 is 24 bitmap pixels.
function loadType(scale) {
    if(!document.fonts || !document.fonts.load) return Promise.resolve();
    const faces = [
        [400, 12],
        [400, 10],
        [700, 14],
        [700, 24],
        [700, 32],
    ];
    const jobs = [];
    for(let i = 0; i < faces.length; i++) {
        const weight = faces[i][0];
        const size = faces[i][1] * scale;
        jobs.push(document.fonts.load(`${weight} ${size}px Rubik`));
    }
    return Promise.all(jobs);
}

// The photo does not change between exports. The first successful decode
// is kept and reused. Parcel rewrites this URL to the built file. A plain
// path is resolved from the page, and the dev server answers that with the
// HTML document.
let uploadBackground = null;

async function loadBackground() {
    if(exists(uploadBackground)) return uploadBackground;
    const backgroundUrl = new URL('../images/uploadable/uploadable-bg.jpg', import.meta.url);
    const response = await fetch(backgroundUrl);
    if(!response.ok) {
        throw new Error('Could not load the upload background.');
    }
    uploadBackground = await createImageBitmap(await response.blob());
    return uploadBackground;
}

async function renderWorkoutCard(card) {
    const background = await loadBackground();
    const scale = card.layout.exportScale;
    await loadType(scale);
    const frame = card.frame;
    const canvas = document.createElement('canvas');
    canvas.width = frame.width * scale;
    canvas.height = frame.height * scale;
    const ctx = canvas.getContext('2d');
    if(!ctx) throw new Error('This browser cannot draw the workout image.');

    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    // The photo is stretched onto the larger bitmap. Smoothing stays on so
    // that stretch does not turn the photo into blocks.
    ctx.imageSmoothingEnabled = true;
    drawBackground(ctx, background, frame);
    drawWorkoutCard(ctx, card);
    return canvas;
}

function canvasToJpeg(canvas, quality) {
    return new Promise((resolve, reject) => {
        canvas.toBlob((blob) => {
            if(!blob) {
                reject(new Error('Could not encode the workout image.'));
                return;
            }
            resolve(blob);
        }, 'image/jpeg', quality);
    });
}

async function renderWorkoutCardJpeg(card) {
    const canvas = await renderWorkoutCard(card);
    return canvasToJpeg(canvas, card.layout.imageQuality);
}

export {
    SPEC,
    CARD,
    cardFromMessages,
    chartWindow,
    drawWorkoutCard,
    layout,
    renderWorkoutCard,
    renderWorkoutCardJpeg,
    sectionStatsBox,
    workoutSnapshot,
    zoneLabel,
};
