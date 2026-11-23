//
// Workout card canvas
//
// Draws the card defined by workout-card.js.

import { formatTime } from '../utils.js';
import { models } from '../models/models.js';
import { metricsOnCard, pointsFor, sectionStatsBox, zoneLabel } from './workout-card.js';

const COLOR = {
    power: models.appColors.get('zone-yellow'),
    powerFill: 'rgba(248, 199, 58, 0.35)',
    heartRate: models.appColors.get('zone-red'),
    smo2: models.appColors.get('zone-green'),
    thb: models.appColors.get('zone-orange'),
    divider: 'rgba(255, 255, 255, 0.35)',
};

const LINE = [
    { key: 'heartRate', color: COLOR.heartRate },
    { key: 'smo2', color: COLOR.smo2 },
    { key: 'thb', color: COLOR.thb },
];

function loadBackground() {
    const image = document.querySelector('#uploadable-bg');
    if(!image) return Promise.reject(new Error('Could not load the upload background.'));
    if(image.complete && image.naturalWidth > 0) return Promise.resolve(image);
    return new Promise((resolve, reject) => {
        image.addEventListener('load', () => resolve(image), { once: true });
        image.addEventListener('error', () => {
            reject(new Error('Could not load the upload background.'));
        }, { once: true });
    });
}

// Scale the photo so it covers the card. The card and the file are both
// 1024 by 683, so this draw is one-to-one unless the file changes size.
function drawBackground(ctx, image, card) {
    const sw = image.naturalWidth || image.width;
    const sh = image.naturalHeight || image.height;
    const scale = Math.max(card.width / sw, card.height / sh);
    const dw = sw * scale;
    const dh = sh * scale;
    const dx = (card.width - dw) / 2;
    const dy = (card.height - dh) / 2;
    ctx.drawImage(image, dx, dy, dw, dh);
}

function strokeSeries(ctx, points, color, width) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    let drawing = false;
    for(let i = 0; i < points.length; i++) {
        const point = points[i];
        if(!point) {
            drawing = false;
            continue;
        }
        if(!drawing) {
            ctx.moveTo(point.x, point.y);
            drawing = true;
        } else {
            ctx.lineTo(point.x, point.y);
        }
    }
    ctx.stroke();
    // A lone reading has no neighbor to connect to. Draw a short mark
    // so that one sample is still visible.
    ctx.beginPath();
    for(let i = 0; i < points.length; i++) {
        const point = points[i];
        if(!point) continue;
        const prev = i > 0 && points[i - 1];
        const next = i + 1 < points.length && points[i + 1];
        if(prev || next) continue;
        ctx.moveTo(point.x, point.y);
        ctx.lineTo(point.x + Math.max(2, width), point.y);
    }
    ctx.stroke();
    ctx.restore();
}

function fillPower(ctx, points, plot) {
    const baseline = plot.y + plot.height;
    ctx.save();
    ctx.beginPath();
    let run = [];
    function closeRun() {
        if(run.length === 0) return;
        const left = run[0].x;
        const right = run.length === 1 ? run[0].x + 2 : run[run.length - 1].x;
        ctx.moveTo(left, baseline);
        for(let i = 0; i < run.length; i++) ctx.lineTo(run[i].x, run[i].y);
        ctx.lineTo(right, baseline);
        ctx.closePath();
        run = [];
    }
    for(let i = 0; i < points.length; i++) {
        if(!points[i]) closeRun();
        else run.push(points[i]);
    }
    closeRun();
    ctx.fillStyle = COLOR.powerFill;
    ctx.fill();
    ctx.restore();
}

function drawMetrics(ctx, card) {
    const plot = card.plot;
    const power = card.series.power;
    const anyLine = power || card.series.heartRate || card.series.smo2 || card.series.thb;
    if(!anyLine) return;

    if(power) {
        const points = pointsFor(power.buckets, power.scale, plot);
        // fillPower(ctx, points, plot);
        strokeSeries(ctx, points, COLOR.power, 3);
    }
    for(let i = 0; i < LINE.length; i++) {
        const spec = LINE[i];
        const series = card.series[spec.key];
        if(!series) continue;
        strokeSeries(ctx, pointsFor(series.buckets, series.scale, plot), spec.color, 3);
    }
}

// Interval bars, same idea as the on-screen workout graph:
// width is time, height is the power target, color is the zone.
function drawWorkoutBars(ctx, card) {
    const plot = card.workoutPlot;
    const bars = card.workoutBars ?? [];
    for(let i = 0; i < bars.length; i++) {
        const bar = bars[i];
        const x0 = plot.x + bar.x0 * plot.width;
        const x1 = plot.x + bar.x1 * plot.width;
        const h = bar.h * plot.height;
        const y = plot.y + plot.height - h;
        ctx.fillStyle = bar.color;
        ctx.fillRect(x0, y, Math.max(1, x1 - x0), h);
    }
}

function drawCharts(ctx, card) {
    const top = card.plot;
    const bottom = card.workoutPlot;

    // No filled rectangle. The photo stays visible behind the lines and bars.
    ctx.save();
    ctx.beginPath();
    ctx.rect(top.x, top.y, top.width, (bottom.y + bottom.height) - top.y);
    ctx.clip();
    drawMetrics(ctx, card);
    drawWorkoutBars(ctx, card);
    ctx.restore();

    ctx.strokeStyle = COLOR.divider;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(top.x, bottom.y + 0.5);
    ctx.lineTo(top.x + top.width, bottom.y + 0.5);
    ctx.stroke();
}

// The page already loads Rubik. Ask for it before painting so the numbers
// are not drawn in a stand-in face.
function loadType() {
    if(!document.fonts?.load) return Promise.resolve();
    return Promise.all([
        document.fonts.load('400 12px Rubik'),
        document.fonts.load('400 10px Rubik'),
        document.fonts.load('700 14px Rubik'),
        document.fonts.load('700 24px Rubik'),
        document.fonts.load('700 32px Rubik'),
    ]).then(() => {});
}

function whole(value) {
    return `${Math.round(value)}`;
}

function drawSingleStat(ctx, card, box) {
    const spec = card.layout.singleStat;
    const centerX = box.left + box.width / 2;
    const clock = formatTime({
        value: Math.round(card.stats?.duration ?? 0),
        format: 'hh:mm:ss',
    });

    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `400 ${spec.labelSize}px Rubik`;
    ctx.fillText('DURATION', centerX, box.top + spec.labelHeight / 2);
    ctx.font = `700 ${spec.valueSize}px Rubik`;
    ctx.fillText(clock, centerX, box.top + spec.labelHeight + spec.labelGap + spec.valueHeight / 2);
}

function drawZoneBar(ctx, zones, x, y, layout) {
    const bar = layout.zoneBar;
    const labelSize = layout.tripleStat.zoneLabelSize;
    if(!zones || zones.length === 0) return;

    let cursor = x;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${labelSize}px Rubik`;
    for(let i = 0; i < zones.length; i++) {
        const zone = zones[i];
        if(!(zone.percent > 0)) continue;
        const width = (zone.percent / 100) * bar.width;
        ctx.fillStyle = zone.color;
        ctx.fillRect(cursor, y, width, bar.height);
        const label = zoneLabel(zone.percent, bar.hideLabelBelow);
        if(label) {
            ctx.fillStyle = '#FFFFFF';
            ctx.fillText(label, cursor + width / 2, y + bar.height / 2);
        }
        cursor += width;
    }
}

function drawTripleStat(ctx, stat, x, y, layout) {
    const spec = layout.tripleStat;
    const bar = layout.zoneBar;
    const centerX = x + bar.width / 2;
    const columns = [
        { key: 'min', width: spec.columnWidth.min, size: spec.minSize, caption: 'min' },
        { key: 'avg', width: spec.columnWidth.avg, size: spec.avgSize, caption: 'avg' },
        { key: 'max', width: spec.columnWidth.max, size: spec.maxSize, caption: 'max' },
    ];
    const valuesWidth = spec.columnWidth.min + spec.columnWidth.avg + spec.columnWidth.max
        + spec.columnGap * 2;
    const valuesTop = y + spec.labelHeight;
    const baseline = valuesTop + spec.valueHeight;

    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `400 ${spec.labelSize}px Rubik`;
    ctx.fillText(stat.label.toUpperCase(), centerX, y + spec.labelHeight / 2);

    let columnX = centerX - valuesWidth / 2;
    for(let i = 0; i < columns.length; i++) {
        const column = columns[i];
        ctx.textBaseline = 'alphabetic';
        ctx.font = `700 ${column.size}px Rubik`;
        ctx.fillText(whole(stat[column.key]), columnX + column.width / 2, baseline);
        ctx.textBaseline = 'middle';
        ctx.font = `400 ${spec.captionSize}px Rubik`;
        ctx.fillText(
            column.caption,
            columnX + column.width / 2,
            baseline + spec.captionGap + spec.captionHeight / 2,
        );
        columnX += column.width + spec.columnGap;
    }

    const barTop = baseline + spec.captionGap + spec.captionHeight + spec.zoneGap;
    drawZoneBar(ctx, stat.zones, x, barTop, layout);
}

function drawSectionStats(ctx, card) {
    if(!card.stats || !card.layout) return;
    const box = sectionStatsBox(card);
    const metrics = metricsOnCard(card.stats);
    const spec = card.layout.sectionStats;

    ctx.save();
    drawSingleStat(ctx, card, box);
    for(let i = 0; i < metrics.length; i++) {
        const x = box.left + i * (card.layout.zoneBar.width + spec.columnGap);
        drawTripleStat(ctx, metrics[i], x, box.rowTop, card.layout);
    }
    ctx.restore();
}

async function renderWorkoutCard(card) {
    const background = await loadBackground();
    await loadType();
    const canvas = document.createElement('canvas');
    canvas.width = card.width;
    canvas.height = card.height;
    const ctx = canvas.getContext('2d');
    if(!ctx) throw new Error('This browser cannot draw the workout image.');

    drawBackground(ctx, background, card);
    drawCharts(ctx, card);
    drawSectionStats(ctx, card);
    return canvas;
}

function canvasToJpeg(canvas) {
    return new Promise((resolve, reject) => {
        canvas.toBlob((blob) => {
            if(!blob) {
                reject(new Error('Could not encode the workout image.'));
                return;
            }
            resolve(blob);
        }, 'image/jpeg', 0.92);
    });
}

async function renderWorkoutCardJpeg(card) {
    const canvas = await renderWorkoutCard(card);
    return canvasToJpeg(canvas);
}

export {
    renderWorkoutCard,
    renderWorkoutCardJpeg,
};
