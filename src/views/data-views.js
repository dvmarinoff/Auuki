import { xf, exists, existance, validate, equals, isNumber, last, empty, avg, toFixed, formatDate, clamp, parseBool, } from '../functions.js';
import { formatTime } from '../utils.js';
import { models } from '../models/models.js';
import { DialogMsg } from '../models/enums.js';


//
// DataView
//
// Usage:
// <data-view id="count-value" prop="db:count">--</data-view>
//
// Template Method:
// overwrite methods to augment the general logic
//
// getDefaults() -> setup default and fallback values
// config()      -> work with attributes and props here
// subs()        -> subscribe to events or db
// unsubs()      -> executes after abort signal
// getValue()    -> getter for the value for state from a complex prop say an object or array
// onUpdate()    -> determine the rules for state update that will trigger rendering
// transform()   -> apply transforming functions to state just before rendering
//
class DataView extends HTMLElement {
    constructor() {
        super();
        this.state = '';
        this.postInit();
    }
    postInit() { return; }
    static get observedAttributes() {
        return ['disabled'];
    }
    attributeChangedCallback(name, oldValue, newValue) {
        if(equals(name, 'disabled')) {
            this.disabled = exists(newValue) ? true : false;
        }
    }
    getDefaults() {
        return { prop: '', };
    }
    config() {
        return;
    }
    connectedCallback() {
        const self = this;
        this.abortController = new AbortController();
        this.signal = { signal: self.abortController.signal };

        this.prop     = existance(this.getAttribute('prop'), this.getDefaults().prop);
        this.disabled = this.hasAttribute('disabled');

        this.config();
        this.subs();
    }
    subs() {
        xf.sub(`${this.prop}`, this.onUpdate.bind(this), this.signal);
    }
    disconnectedCallback() {
        this.abortController.abort();
        this.unsubs();
    }
    unsubs() {}
    getValue(propValue) {
        return propValue;
    }
    shouldUpdate(value) {
        return !equals(value, this.state) && !this.disabled;
    }
    updateState(value) {
        this.state = value;
    }
    onUpdate(propValue) {
        const value = this.getValue(propValue);

        if(this.shouldUpdate(value)) {
            this.updateState(value);
            this.render();
        }
    }
    transform(state) {
        return state;
    }
    render() {
        this.textContent = this.transform(this.state);
    }
}

customElements.define('data-view', DataView);


class ConfigurationInput extends DataView {
    setDefaults() {
        let effectAttribute = this.getAttribute('effect');
        if(!exists(effectAttribute)) {
            console.error(`:error :ConfigurationInput :effect attrubute not set`);
        }

        this.selectors = {input: 'input',};
        this.effects = {set: effectAttribute,};
        this.parse = parseInt;
    }
    config() {
        this.setDefaults();
        this.$input = this.querySelector(this.selectors.input);

        this.addEventListener('change', this.onChange.bind(this), this.signal);
    }
    transform(state) {
        return Math.round(this.state);
    }
    weightPair() {
        const pair = this.querySelector('value-unit-pair');
        if(!exists(pair)) return undefined;
        const type = exists(pair.type) ? pair.type : pair.getAttribute('type');
        if(!equals(type, 'weight')) return undefined;
        return pair;
    }
    onChange(e) {
        const displayValue = this.parse(e.target.value);
        const pair = this.weightPair();
        this.state = exists(pair) ? pair.toKilograms(displayValue) : displayValue;
        xf.dispatch(`${this.effects.set}`, this.state);
    }
    render() {
        const pair = this.weightPair();
        if(exists(pair)) {
            pair.showKilograms(this.state);
            return;
        }
        this.$input.value = this.transform(this.state);
    }
}

customElements.define('configuration-input', ConfigurationInput);


// if default model state is NOT equal to active view state use the active attribute
class CapsuleOption extends DataView {
    setDefaults() {
        let effectAttribute = this.getAttribute('effect');
        if(!exists(effectAttribute)) {
            console.error(`:error :CapsuleOption :effect attrubute not set`);
        }

        let modelAttribute = this.getAttribute('model');
        if(!exists(effectAttribute)) {
            console.error(`:error :CapsuleOption :model attrubute not set`);
        }
        let model = models[modelAttribute];
        if(!exists(model)) {
            console.error(`:error :CapsuleOption :model not found`);
        }


        this.selectors = {icon: 'svg', header: 'h4', subheader: 'p',};
        this.effects = {set: effectAttribute,};
        this.model = model;
        this.parse = parseFloat;
        this.activeState = this.model.defaultValue();

        let activeAttribute = this.getAttribute('active');
        if(exists(activeAttribute) && !empty(activeAttribute)) {
            if(equals(activeAttribute, 'true') || equals(activeAttribute, 'false')) {
                this.activeState = parseBool(activeAttribute);
            } else {
                this.activeState = activeAttribute;
            }
        }
    }
    config() {
        this.setDefaults();
        this.$icon = this.querySelector(this.selectors.icon);
        this.$header = this.querySelector(this.selectors.header);
        this.$subheader = this.querySelector(this.selectors.subheader);

        this.addEventListener('pointerup', this.onPointerup.bind(this), this.signal);

    }
    onPointerup(e) {
        this.state = this.parse(e.target.value);
        xf.dispatch(`${this.effects.set}`, this.state);
    }
    render() {
        if(equals(this.state, this.activeState)) {
            this.classList.add('active');
        } else {
            this.classList.remove('active');
        }
    }
}

customElements.define('capsule-option', CapsuleOption);


class ValueUnitPair extends DataView {
    getDefaults() {
        return {
            types: ['weight', 'distance'],
            prop: 'db:measurement',
        };
    }
    setDefaults() {
        let typeAttribute = this.getAttribute('type');
        if(!exists(typeAttribute)) {
            console.error(`:error :ValueUnitPair :type attrubute not set`);
        }
        this.type = typeAttribute ?? 'weight';
        if(!this.getDefaults().types.includes(this.type)) {
            console.error(`:error :ValueUnitPair :type ${this.type} is not supported`);
            this.type = 'weight';
        }

        this.selectors = {value: '.value', unit: '.unit'};
        this.oneMile = 1609.34;
        this.oneKilometer = 1000;
        this.lbsPerKilogram = 2.20462;
        this.kilogramsPerLb = 0.453592;
    }
    // The label is the unit of the number in the box. The measurement state can still be the previous one.
    toKilograms(displayValue) {
        const unit = this.readUnit();
        if(equals(unit, 'lbs') || equals(unit, 'lb')) {
            return Math.round(this.kilogramsPerLb * displayValue);
        }
        return Math.round(displayValue);
    }
    showKilograms(kg) {
        if(equals(this.state, 'imperial')) {
            this.$value[this.valueAccess] = Math.round(this.lbsPerKilogram * kg);
            this.$unit.textContent = 'lbs';
            return;
        }
        this.$value[this.valueAccess] = Math.round(kg);
        this.$unit.textContent = 'kg';
    }
    config() {
        this.setDefaults();
        this.$value = this.querySelector(this.selectors.value);
        this.$unit = this.querySelector(this.selectors.unit);
        this.valueAccess = this.$value instanceof HTMLInputElement
            ? 'value'
            : 'textContent';
    }
    readValue() {
        return parseFloat(this.$value[this.valueAccess]);
    }
    readUnit() {
        return this.$unit.textContent.trim().toLowerCase();
    }
    formatWeight() {
        const weight = this.readValue();
        const currentUnit = this.readUnit();
        if(this.state === 'imperial') {
            if(currentUnit === 'lbs') {
                return {value: Math.round(weight), unit: 'lbs'};
            }
            return {value: Math.round(this.lbsPerKilogram * weight), unit: 'lbs'};
        }
        if(currentUnit === 'kg') {
            return {value: Math.round(weight), unit: 'kg'};
        }
        return {value: Math.round(this.kilogramsPerLb * weight), unit: 'kg'};
    }
    toMeters(value, unit) {
        if(unit === 'km') return value * 1000;
        if(unit === 'mi' || unit === 'mile' || unit === 'miles') return value * 1609.34;
        if(unit === 'yd' || unit === 'yard' || unit === 'yards') return value / 1.09361;
        return value;
    }
    formatDistance() {
        const meters = this.toMeters(this.readValue(), this.readUnit());
        if(this.state === 'imperial') {
            if(meters < this.oneMile) {
                return {value: (meters * 1.09361).toFixed(0), unit: 'yd'};
            }
            return {value: (meters / this.oneMile).toFixed(2), unit: 'mi'};
        }
        if(meters < this.oneKilometer) {
            return {value: meters.toFixed(0), unit: 'm'};
        }
        return {value: (meters / this.oneKilometer).toFixed(2), unit: 'km'};
    }
    formatUnit() {
        if(this.type === 'distance') return this.formatDistance();
        return this.formatWeight();
    }
    render() {
        const formatted = this.formatUnit();
        this.$value[this.valueAccess] = formatted.value;
        this.$unit.textContent = formatted.unit;
    }
}

customElements.define('value-unit-pair', ValueUnitPair);


class TrainingZonesBarChart extends DataView {
    setDefaults() {
        let variantAttribute = this.getAttribute('variant');
        if(!exists(variantAttribute)) {
            console.error(`:error :TrainingZonesBarChart :variant attrubute not set`);
        }
        this.variant = variantAttribute;

        this.variants = {
            powerZones: 'power-zones',
            heartRateZones: 'heart-rate-zones',
            smo2Zones: 'smo2-zones',
            metabolicPivot: 'metabolic-pivot'
        };

        this.selectors = {
            zonesCont: '.zones',
            zonesCollection: '.zone',
            upperBoundsCont: equals(this.variant, this.variants.powerZones) ?
                '.upper-bounds-cont.outer' :
                '.upper-bounds-cont.inner',
            upperBoundCollection: '.upper-bound',
        };
        this.model = models.trainingZones;
    }
    config() {
        this.setDefaults();
        this.$zonesCont = this.querySelector(this.selectors.zonesCont);
        this.$zonesCollection = this.querySelectorAll(this.selectors.zonesCollection);
        this.$upperBoundsCont = this.querySelector(this.selectors.upperBoundsCont);
        this.$upperBoundsCollection = this.querySelectorAll(this.selectors.upperBoundCollection);
        this.render();
    }
    transform(state) {
        return Math.round(this.state);
    }
    renderUpperBounds(zones, cuts) {
        for(let i = 0; i < cuts.length; i++) {
            const cut = cuts[i];
            const $bound = this.$upperBoundsCollection[i];
            if(exists($bound)) {
                $bound.textContent = Math.round(this.state * cut);
            }
        }

        for(let i = 0; i < zones.length; i++) {
            const $zone = this.$zonesCollection[i];
            const zone = zones[i];
            $zone.style.backgroundColor = zone.color;
        }
    }
    render() {
        if(equals(this.variant, this.variants.powerZones)) {
            const cuts = this.model.powerCuts;
            const zones = this.model.powerZones;

            this.renderUpperBounds(zones, cuts);
        }

        if(equals(this.variant, this.variants.heartRateZones)) {
            const cuts = this.model.heartRateCuts.slice(1);
            const zones = this.model.heartRateZones.slice(1);

            this.renderUpperBounds(zones, cuts);
        }

        if(equals(this.variant, this.variants.metabolicPivot)) {
            const cuts = this.model.metabolicPivotCuts;
            const zones = this.model.metabolicPivotZones;

            this.renderUpperBounds(zones, cuts);
        }

        if(equals(this.variant, this.variants.smo2Zones)) {
            const cuts = this.model.smo2Cuts;
            const zones = this.model.smo2Zones;

            this.renderUpperBounds(zones, cuts);
        }
    }
}

customElements.define('training-zones-bar-chart', TrainingZonesBarChart);


class MeasurementUnit extends DataView {
    getDefaults() {
        return {
            state: models.measurement.default,
            prop: 'db:measurement',
        };
    }
    formatUnit(measurement = models.measurement.default) {
        if(measurement === 'imperial') {
            return `lbs`;
        } else {
            return `kg`;
        }
    }
    transform(state) {
        return this.formatUnit(state);
    }
}

customElements.define('measurement-unit', MeasurementUnit);

class MeasurementValue extends DataView {
    getDefaults() {
        return {
            prop: 'db:measurement',
        };
    }
}

customElements.define('measurement-value', MeasurementValue);




class AutoStartCounter extends HTMLElement {
    constructor() {
        super();
        this.isVisible = false;
    }
    connectedCallback() {
        const self = this;
        this.abortController = new AbortController();
        this.signal = { signal: self.abortController.signal };

        xf.sub('ui:autoStartCounter', this.onUpdate.bind(this), this.signal);
    }
    disconnectedCallback() {
        this.abortController.abort();
    }
    onUpdate(value) {
        if(value === -1) {
            this.hide();
        } else {
            if(!this.isVisible) {
                this.show();
            }
            this.render(value);
        }
    }
    show() {
        this.classList.add('active');
    }
    hide() {
        this.classList.remove('active');
    }
    render(value) {
        this.textContent = value;
    }
}

customElements.define('auto-start-counter', AutoStartCounter);

class ModeLockToggle extends HTMLElement {
    constructor() {
        super();
        this.isOn = false;
    }
    connectedCallback() {
        const self = this;
        this.abortController = new AbortController();
        this.signal = { signal: self.abortController.signal };
        this.$icon = this.querySelector('.mode-lock--toggle--icon');
        this.$use = this.querySelector('use');

        this.addEventListener('pointerup', this.onPointerup.bind(this), this.signal);
        xf.sub('db:lock', this.onUpdate.bind(this), this.signal);
    }
    disconnectedCallback() {
        this.abortController.abort();
    }
    onUpdate(value) {
        this.isOn = value;
        this.render();
    }
    onPointerup() {
        xf.dispatch('ui:lock-set');
    }
    render() {
        if(this.isOn) {
            this.$use.setAttribute('href', '#icon--lock--close');
        } else {
            this.$use.setAttribute('href', '#icon--lock--open');
        }
    }
}

customElements.define('mode-lock-toggle', ModeLockToggle);


class TimerTime extends DataView {
    getDefaults() {
        return {
            format: 'hh:mm:ss',
            prop:   'db:elapsed',
        };
    }
    config() {
        this.format = existance(this.getAttribute('format'), this.getDefaults().format);
    }
    transform(state) {
        return formatTime({value: this.state, format: this.format, unit: 'seconds'});
    }
}

customElements.define('timer-time', TimerTime);


class IntervalTime extends DataView {
    getDefaults() {
        return {
            format: 'mm:ss',
            prop:   'db:lapTime',
        };
    }
    config() {
        this.format = existance(this.getAttribute('format'), this.getDefaults().format);
    }
    transform(state) {
        return formatTime({value: this.state, format: this.format, unit: 'seconds'});
    }
}

customElements.define('interval-time', IntervalTime);

class SpeedValue extends DataView {
    postInit() {
        this.measurement = this.getDefaults().measurement;
    }
    getDefaults() {
        return {
            prop: 'db:speed',
            measurement: 'metric',
        };
    }
    subs() {
        xf.sub(`${this.prop}`, this.onUpdate.bind(this), this.signal);
        xf.sub(`db:measurement`, this.onMeasurement.bind(this), this.signal);
    }
    onMeasurement(measurement) {
        this.measurement = measurement;
    }
    format(value, measurement = 'metric') {
        if(equals(measurement, 'imperial')) {
            value = `${models.speed.mpsToMph(value).toFixed(1)}`;
        } else {
            value = `${(models.speed.mpsToKmh(value)).toFixed(1)}`;
        }
        return value;
    }
    transform(state) {
        return this.format(state, this.measurement);
    }
}

customElements.define('speed-value', SpeedValue);

class SpeedVirtual extends SpeedValue {
    getDefaults() {
        return {
            prop: 'db:speedVirtual',
            measurement: 'metric',
        };
    }
}

customElements.define('speed-virtual', SpeedVirtual);

class SpeedSwitch extends SpeedValue {
    postInit() {
        this.measurement = this.getDefaults().measurement;
    }
    getDefaults() {
        return {
            prop: '',
            measurement: 'metric',
        };
    }
    subs() {
        xf.sub(`db:speed`,        this.onSpeed.bind(this), this.signal);
        xf.sub(`db:speedVirtual`, this.onSpeedVirtual.bind(this), this.signal);
        xf.sub(`db:measurement`,  this.onMeasurement.bind(this), this.signal);
        xf.sub(`db:sources`,      this.onSources.bind(this), this.signal);
    }
    onSpeed(value) {
        if(equals(this.source, 'speed')) this.onUpdate(value);
    }
    onSpeedVirtual(value) {
        if(equals(this.source, 'power')) this.onUpdate(value);
    }
    onSources(sources) {
        this.source = sources.virtualState;
    }
}

customElements.define('speed-switch', SpeedSwitch);


class DistanceValue extends DataView {
    postInit() {
        this.measurement = this.getDefaults().measurement;
    }
    getDefaults() {
        return {
            prop: 'db:distance',
            measurement: 'metric',
        };
    }
    subs() {
        xf.sub(`${this.prop}`, this.onUpdate.bind(this), this.signal);
        xf.sub(`db:measurement`, this.onMeasurement.bind(this), this.signal);
    }
    onMeasurement(measurement) {
        this.measurement = measurement;
    }
    metersToYards(meters) {
        return 1.09361 * meters;
    }
    format(meters, measurement = 'metric') {
        let value   = `0`;
        const km    = (meters / 1000);
        const miles = (meters / 1609.34);
        const yards = this.metersToYards(meters);

        if(equals(measurement, 'imperial')) {
            const yardsTemplate = `${(this.metersToYards(meters)).toFixed(0)}`;
            const milesTemplate = `${miles.toFixed(2)}`;
            return value = (yards < 1609.34) ? yardsTemplate : milesTemplate;
        } else {
            const metersTemplate = `${meters.toFixed(0)}`;
            const kmTemplate = `${km.toFixed(2)}`;
            return value = (meters < 1000) ? metersTemplate : kmTemplate;
        }
    }
    transform(state) {
        return this.format(state, this.measurement);
    }
}

customElements.define('distance-value', DistanceValue);


class AltitudeValue extends DataView {
    getDefaults() {
        return {
            prop: 'db:altitude',
        };
    }
    transform(state) {
        return (state).toFixed(1);
    }
}

customElements.define('altitude-value', AltitudeValue);


class AscentValue extends DataView {
    getDefaults() {
        return {
            prop: 'db:ascent',
        };
    }
    transform(state) {
        return (state).toFixed(1);
    }
}

customElements.define('ascent-value', AscentValue);


class CadenceValue extends DataView {
    getDefaults() {
        return {
            prop: 'db:cadence',
        };
    }
    transform(state) {
        return Math.round(state);
    }
}

customElements.define('cadence-value', CadenceValue);

class CadenceLapValue extends DataView {
    getDefaults() {
        return {
            prop: 'db:cadenceLap',
        };
    }
    transform(state) {
        return Math.round(state);
    }
}

customElements.define('cadence-lap-value', CadenceLapValue);

class CadenceAvgValue extends DataView {
    getDefaults() {
        return {
            prop: 'db:cadenceAvg',
        };
    }
    transform(state) {
        return Math.round(state);
    }
}

customElements.define('cadence-avg-value', CadenceAvgValue);


class CadenceTarget extends DataView {
    getDefaults() {
        return {
            prop: 'db:cadenceTarget',
        };
    }
    transform(state) {
        if(equals(state, 0)) {
            return '';
        }

        return state;
    }
}

customElements.define('cadence-target', CadenceTarget);


class CadenceGroup extends DataView {
    getDefaults() {
        return {
            prop: 'db:cadenceTarget',
        };
    }
    config() {
        this.$main = this.querySelector('cadence-value');
        this.$aux = this.querySelector('cadence-target');
    }
    render() {
        if(equals(this.state, 0)) {
            this.$main.classList.remove('active');
            this.$aux.classList.remove('active');
        } else {
            this.$main.classList.add('active');
            this.$aux.classList.add('active');
        }
    }
}

customElements.define('cadence-group', CadenceGroup);


class HeartRateValue extends DataView {
    getDefaults() {
        return {
            prop: 'db:heartRate',
        };
    }
    transform(state) {
        this.style = 'color: #FE340B';
        return Math.round(state);
    }
}

customElements.define('heart-rate-value', HeartRateValue);

class HeartRateLapValue extends DataView {
    getDefaults() {
        return {
            prop: 'db:heartRateLap',
        };
    }
    transform(state) {
        return Math.round(state);
    }
}

customElements.define('heart-rate-lap-value', HeartRateLapValue);

class HeartRateAvgValue extends DataView {
    getDefaults() {
        return {
            prop: 'db:heartRateAvg',
        };
    }
    transform(state) {
        return Math.round(state);
    }
}

customElements.define('heart-rate-avg-value', HeartRateAvgValue);

class HeartRateMaxValue extends DataView {
    getDefaults() {
        return {
            prop: 'db:heartRateMax',
        };
    }
    transform(state) {
        return Math.round(state);
    }
}

customElements.define('heart-rate-max-value', HeartRateMaxValue);


class SmO2Value extends DataView {
    getDefaults() {
        return {
            prop: 'db:smo2',
        };
    }
    subs() {
        xf.sub(`${this.prop}`, this.onUpdate.bind(this), this.signal);
    }

    // this.style = 'color: #2A5F97';
    // this.style = 'color: #278B65';
    // this.style = 'color: #D72A1C';
    transform(state) {
        // if(state < models.smo2.zones.one) {
        //     this.style = 'color: #328AFF';
        // } else if(state < models.smo2.zones.two) {
        //     this.style = 'color: #56C057';
        // } else {
        //     this.style = 'color: #FE340B';
        // }
        this.style = 'color: #56C057';
        return toFixed(state, 1);
    }
}

customElements.define('smo2-value', SmO2Value);


class THbValue extends DataView {
    getDefaults() {
        return {
            prop: 'db:thb',
        };
    }
    subs() {
        xf.sub(`${this.prop}`, this.onUpdate.bind(this), this.signal);
    }
    transform(state) {
        this.style = 'color: #FF663A';
        return toFixed(state, 2);
    }
}

customElements.define('thb-value', THbValue);


class CoreBodyTemperatureValue extends DataView {
    postInit() {
        this.measurement = this.getDefaults().measurement;
    }
    getDefaults() {
        return {
            prop: 'db:coreBodyTemperature',
            measurement: 'metric',
        };
    }
    subs() {
        xf.sub(`${this.prop}`, this.onUpdate.bind(this), this.signal);
        xf.sub(`db:measurement`, this.onMeasurement.bind(this), this.signal);
    }
    onMeasurement(measurement) {
        this.measurement = measurement;
    }
    celsiusToFahrenheit(celsius) {
        return Math.round(((celsius * 9/5) + 32) * 100) / 100;
    }
    format(temperature, measurement = 'metric') {
        if(equals(measurement, 'imperial')) {
            return this.celsiusToFahrenheit(temperature);
        }

        if(equals(measurement, 'metric')) {
            return toFixed(temperature);
        }

        return toFixed(temperature);
    }
    transform(state) {
        return this.format(state, this.measurement);
    }
}

customElements.define('core-body-temperature-value', CoreBodyTemperatureValue);


class SkinTemperatureValue extends DataView {
    getDefaults() {
        return {
            prop: 'db:skinTemperature',
        };
    }
    subs() {
        xf.sub(`${this.prop}`, this.onUpdate.bind(this), this.signal);
    }
    transform(state) {
        return toFixed(state, 2);
    }
}

customElements.define('skin-temperature-value', SkinTemperatureValue);


class WorkoutTextEvent extends DataView {
    getDefaults() {
        return {
            prop: 'db:workoutTextEvent',
        };
    }
    render() {
        const message = this.transform(this.state);

        this.textContent = message;

        if(empty(message)) {
            this.classList.remove('active');
        } else {
            this.classList.add('active');
        }
    }
}

customElements.define('workout-text-event', WorkoutTextEvent);



class WorkoutName extends DataView {
    getDefaults() {
        return {
            prop: 'db:workout',
        };
    }
    getValue(propValue) {
        return propValue.meta.name;
    }
}

customElements.define('workout-name', WorkoutName);


class PowerTarget extends DataView {
    getDefaults() {
        return {
            prop: 'db:powerTarget',
        };
    }
}

customElements.define('power-target', PowerTarget);

class PowerTargetFTP extends DataView {
    getDefaults() {
        return {
            prop: 'db:powerTarget',
        };
    }
    subs() {
        xf.sub(`${this.prop}`, this.onUpdate.bind(this), this.signal);
        xf.sub(`db:ftp`,       this.onFTP.bind(this), this.signal);
    }
    onFTP(ftp) {
        this.ftp = ftp;
    }
    toPercentage(state, ftp) {
        return Math.round((state * 100) / ftp);
    }
    transform(state) {
        return `${this.toPercentage(state, this.ftp)}%`;
    }
}

customElements.define('power-target-ftp', PowerTargetFTP);

class CompanionGroup extends DataView {
    getDefaults() {
        return {
            prop: '',
            active: false,
        };
    }
    config() {
        this.$main = this.querySelector('.companion-main');
        this.$aux = this.querySelector('.companion-aux');
    }
    subs() {
        this.addEventListener(`pointerup`, this.onPointerup.bind(this), this.signal);
    }
    onPointerup() {
        this.active = !this.active;
        this.render();
    }
    render() {
        if(this.active) {
            this.$main.classList.add('active');
            this.$aux.classList.add('active');
        } else {
            this.$main.classList.remove('active');
            this.$aux.classList.remove('active');
        }
    }
}

customElements.define('companion-group', CompanionGroup);

class ZStack extends HTMLElement {
    constructor() {
        super();
        this.items = [];
        this.activeIndex = 0;
    }
    connectedCallback() {
        const self = this;
        this.abortController = new AbortController();
        this.signal = { signal: self.abortController.signal };

        this.$items = this.querySelectorAll('z-stack-item');
        this.key = this.dataset.key;
        this.persistance = exists(this.key) ? true : false;
        this.hasSwitchSub = exists(this.dataset.sub);

        if(this.hasSwitchSub) {
            xf.sub(this.$sub, this.onSwitch.bind(this), this.signal);
        } else {
            this.addEventListener(`pointerup`, this.onSwitch.bind(this), this.signal);
        }

        if(this.persistance) {
            xf.sub(`db:sources`, this.onSources.bind(this), this.signal);
        }
    }
    disconnectedCallback() {
        this.abortController.abort();
    }
    onSources(value) {
        const index = parseInt(value[this.key] ?? this.activeIndex);
        // console.log(`:onSources ${index} === ${this.activeIndex}`);
        if(index === this.activeIndex) return;
        this.activeIndex = index;
        this.render();
    }
    onSwitch() {
        this.incrementActive();
        this.render();

        if(this.persistance) {
            this.backup();
        }
    }
    backup() {
        const update = {};
        update[this.key] = this.activeIndex;
        xf.dispatch(`sources`, update);
    }
    incrementActive() {
        this.activeIndex = (this.activeIndex + 1) % Math.max(this.$items.length, 1);
    }
    render() {
        this.$items.forEach(($item, i) => {
            if(equals(i, this.activeIndex)) {
                $item.classList.add('active');
            } else {
                $item.classList.remove('active');
            }
        });
    }
}

customElements.define('z-stack', ZStack);


class SlopeTarget extends DataView {
    getDefaults() {
        return {
            prop: 'db:slopeTarget',
        };
    }
    transform(state) {
        return state.toFixed(1);
    }
}

customElements.define('slope-target', SlopeTarget);


class PowerTargetControl extends DataView {
    postInit() {
        const self = this;
        this.state = 0;
    }
    setDefaults() {
        this.prop = 'db:powerTarget';
        this.selectors = {
            input: '#power-target-input',
            inc:   '#power-target-inc',
            dec:   '#power-target-dec',
        };
        this.effects = {
            inc: 'power-target-inc',
            dec: 'power-target-dec',
            set: 'power-target-set',
        };
        this.parse = parseInt;
    }
    config() {
        this.setDefaults();
        this.$input = document.querySelector(this.selectors.input);
        this.$inc   = document.querySelector(this.selectors.inc);
        this.$dec   = document.querySelector(this.selectors.dec);
    }
    subs() {
        this.$input.addEventListener('change', this.onChange.bind(this), this.signal);
        this.$inc.addEventListener('pointerup', this.onInc.bind(this), this.signal);
        this.$dec.addEventListener('pointerup', this.onDec.bind(this), this.signal);

        xf.sub(`${this.prop}`, this.onUpdate.bind(this), this.signal);
    }
    onInc(e) {
        xf.dispatch(`ui:${this.effects.inc}`);
    }
    onDec(e) {
        xf.dispatch(`ui:${this.effects.dec}`);
    }
    onChange(e) {
        this.state = this.parse(e.target.value);
        xf.dispatch(`ui:${this.effects.set}`, this.state);
    }
    render() {
        this.$input.value = this.transform(this.state);
    }
}

customElements.define('power-target-control', PowerTargetControl);


class ResistanceTargetControl extends PowerTargetControl {
    setDefaults() {
        this.prop = 'db:resistanceTarget';
        this.selectors = {
            input: '#resistance-target-input',
            inc:   '#resistance-target-inc',
            dec:   '#resistance-target-dec',
        };
        this.effects = {
            inc: 'resistance-target-inc',
            dec: 'resistance-target-dec',
            set: 'resistance-target-set',
        };
        this.parse = parseInt;
    }
}

customElements.define('resistance-target-control', ResistanceTargetControl);


class SlopeTargetControl extends PowerTargetControl {
    setDefaults() {
        this.prop = 'db:slopeTarget';
        this.selectors = {
            input: '#slope-target-input',
            inc:   '#slope-target-inc',
            dec:   '#slope-target-dec',
        };
        this.effects = {
            inc: 'slope-target-inc',
            dec: 'slope-target-dec',
            set: 'slope-target-set',
        };
        this.parse = parseFloat;
    }
    transform(state) {
        return (state).toFixed(1);
    }
}

customElements.define('slope-target-control', SlopeTargetControl);


class PowerValue extends DataView {
    getDefaults() {
        return {
            prop: 'db:power',
        };
    }
    subs() {
        xf.sub(`${this.prop}`, this.onUpdate.bind(this), this.signal);
    }
    transform(state) {
        this.style = 'color: #F8C73A';
        return Math.round(state);
    }
}

customElements.define('power-value', PowerValue);

class PowerAvg extends DataView {
    getDefaults() {
        return {
            prop: 'db:powerAvg',
        };
    }
    subs() {
        xf.sub(`${this.prop}`, this.onUpdate.bind(this), this.signal);
    }
    transform(state) {
        return Math.ceil(state);
    }
}

customElements.define('power-avg', PowerAvg);

class PowerLap extends DataView {
    getDefaults() {
        return {
            prop: 'db:powerLap',
        };
    }
    subs() {
        xf.sub(`${this.prop}`, this.onUpdate.bind(this), this.signal);
    }
    transform(state) {
        return Math.ceil(state);
    }
}

customElements.define('power-lap', PowerLap);

class KcalAvg extends DataView {
    getDefaults() {
        return {
            prop: 'db:kcal',
        };
    }
    subs() {
        xf.sub(`${this.prop}`, this.onUpdate.bind(this), this.signal);
    }
    transform(state) {
        return Math.round(state);
    }
}

customElements.define('kcal-avg', KcalAvg);

class VirtualGearValue extends DataView {
    getDefaults() {
        return {
            prop: 'db:virtualGear',
        };
    }
    subs() {
        xf.sub(`${this.prop}`, this.onUpdate.bind(this), this.signal);
    }
    transform(state) {
        if(equals(state, 0)) return '--';
        return state;
    }
}

customElements.define('virtual-gear', VirtualGearValue);

class PowerInZone extends HTMLElement {
    constructor() {
        super();
        this.state = [[0,0],[0,0],[0,0],[0,0], [0,0],[0,0],[0,0]];
        this.selectors = {
            values: '.power--zone-value',
            bars: '.power--zone-bar',
            btn: '.power--unit',
        };
        this.format = 'percentage';
        this.prop = 'db:powerInZone';
    }
    connectedCallback() {
        const self = this;
        this.abortController = new AbortController();
        this.signal = { signal: self.abortController.signal };

        this.$values = this.querySelectorAll(this.selectors.values);
        this.$bars = this.querySelectorAll(this.selectors.bars);
        this.$btn = this.querySelector(this.selectors.btn);

        this.$btn.addEventListener('pointerup', this.onSwitch.bind(this), this.signal);

        xf.sub(`${this.prop}`, this.onUpdate.bind(this), this.signal);
    }
    disconnectedCallback() {
        this.abortController.abort();
    }
    onUpdate(propValue) {
        this.state = propValue;
        this.render();
    }
    onSwitch() {
        if(equals(this.format, 'time')) {
            this.format = 'percentage';
            this.$btn.textContent = '%';
            this.render();
        } else {
            this.format = 'time';
            this.$btn.textContent = 'min';
            this.render();
        }
    }
    render() {
        for(let i=0; i < this.state.length; i++) {
            let text;
            if(equals(this.format, 'percentage')) {
                 text = Math.round(this.state[i][0]*100);
            } else {
                 text = formatTime({value:Math.round(this.state[i][1]), format: 'mm:ss'});
            }
            const height = `${this.state[i][0]*100}%`;

            this.$values[i].textContent = text;
            this.$bars[i].style.height = height;
        }
    }
}

customElements.define('power-in-zone', PowerInZone);


class LapsList extends DataView {
    postInit() {
        this.isEmpty = true;
    }
    getDefaults() {
        return { prop: 'db:lap', };
    }
    config() {
        this.$lapsCont = this.querySelector('.laps--cont');
    }
    subs() {
        xf.reg(`${this.prop}`, this.onUpdate.bind(this), this.signal);
    }
    toLap(lap, index) {
        const duration = lap.totalElapsedTime;
        const powerLap = validate(
            [exists, isNumber],
            toFixed(lap.avgPower, 0),
            0,
        );
        const cadenceLap = validate(
            [exists, isNumber],
            toFixed(lap.avgCadence, 0),
            0,
        );
        const heartRateLap = validate(
            [exists, isNumber],
            toFixed(lap.avgHeartRate, 0),
            0,
        );
        const zone = models.ftp.powerToZone(powerLap).name;

        const smo2Lap = validate([exists, isNumber], lap.saturated_hemoglobin_percent, 0);
        const thbLap  = validate([exists, isNumber], lap.total_hemoglobin_conc, 0);
        const coreTemperatureLap = validate(
            [exists, isNumber],
            lap.core_temperature,
            0,
        );
        const skinTemperatureLap = validate(
            [exists, isNumber],
            lap.skin_temperature,
            0,
        );

        return `<div class="lap--item">
                    <div class="lap--item--inner">
                        <div class="lap--value lap--index">${index}</div>
                        <div class="lap--value lap--duration">${formatTime({value: duration, format: 'mm:ss'})}</div>
                        <div class="lap--value lap--power zone-${zone}-color">${powerLap} W</div>
                        <div class="lap--value lap--cadence">${cadenceLap}</div>
                        <div class="lap--value lap--heart-rate">${heartRateLap}</div>
                        <div class="lap--value lap--smo2">${smo2Lap.toFixed(2)}</div>
                        <div class="lap--value lap--thb">${thbLap.toFixed(2)}</div>
                        <div class="lap--value lap--core-temperature">${coreTemperatureLap.toFixed(2)}</div>
                        <div class="lap--value lap--skin-temperature">${skinTemperatureLap.toFixed(2)}</div>
                    </div>
                </div>`;
    }
    restore(laps) {
        this.state = laps;
        laps.forEach((lap, index) => this.render(lap, index+1));
    }
    onUpdate(propValue, db) {
        if(empty(db.laps)) {
            return;
        } else if(this.isEmpty) {
            this.restore(db.laps);
            this.isEmpty = false;
        } else {
            this.updateState(db.laps);
            this.render(last(db.laps), this.state.length);
        }

    }
    render(lap, i) {
        this.$lapsCont.insertAdjacentHTML('afterbegin', this.toLap(lap, i));
    }
}

customElements.define('laps-list', LapsList);


function scale(value, max = 100) {
    return 100 * (value/max);
}

class InstantPowerGraph extends HTMLElement {
    constructor() {
        super();
        this.value       = this.defaults().value;
        this.metricValue = this.defaults().metricValue;
        this.scaleFactor = this.defaults().scaleFactor;
        this.barsCount   = this.defaults().barsCount;
        this.scaleMax    = this.setScaleMax();
        this.model       = {};
        this.postInit();
    }
    postInit() {
        this.model  = models.ftp;
        this.prop   = 'power';
        this.metric = 'ftp';
    }
    defaults () {
        return {
            value:       0,
            barsCount:   0,
            metricValue: 200,
            scaleFactor: 1.6,
        };
    }
    connectedCallback() {
        const self = this;
        this.abortController = new AbortController();
        this.signal = { signal: self.abortController.signal };

        this.graphWidth = this.calcGraphWidth();

        xf.sub(`db:${this.prop}`, this.onUpdate.bind(this), this.signal);
        xf.sub(`db:${this.metric}`, this.onMetric.bind(this), this.signal);
    }
    disconnectedCallback() {
        this.abortController.abort();
    }
    calcGraphWidth() {
        return this.getBoundingClientRect().width;
    }
    onUpdate(value) {
        this.value = value;
        this.render();
    }
    onMetric(value) {
        this.metricValue = value;
        this.setScaleMax();
    }
    setScaleMax() {
        this.scaleMax = this.metricValue * this.scaleFactor;
    }
    bar(zone = 'one', height = 80, width = 1) {
        return `<div class="graph-bar zone-${zone}" style="height: ${height}%; width: ${width}px;"></div>`;
    }
    shift() {
        this.removeChild(this.childNodes[0]);
    }
    render() {
        const zone = models.ftp.powerToZone(this.value, this.metricValue).name;
        const barHeight = scale(this.value, this.scaleMax);
        if(this.barsCount >= this.graphWidth) {
            this.shift();
        }
        this.insertAdjacentHTML('beforeend', this.bar(zone, barHeight, 1));
        this.barsCount += 1;
    }
}

customElements.define('instant-power-graph', InstantPowerGraph);


class SwitchGroup extends HTMLElement {
    constructor() {
        super();
        this.state = 0;
        this.postInit();
    }
    connectedCallback() {
        const self = this;
        this.abortController = new AbortController();
        this.signal = { signal: self.abortController.signal };

        this.$switchList = this.querySelectorAll('.switch-item');
        this.config();

        xf.sub(`db:${this.prop}`, this.onState.bind(this), this.signal);
        this.addEventListener('pointerup', this.onSwitch.bind(this), this.signal);
    }
    disconnectedCallback() {
        this.abortController.abort();
    }
    eventOwner(e) {
        const path = e.composedPath();
        const pathLength = path.length;

        for(let i = 0; i < pathLength; i++) {
            if(exists(path[i].hasAttribute) &&
               path[i].hasAttribute('index')) {
                return path[i];
            }
        }

        return e.path[0];
    }
    onSwitch(e) {
        const element = this.eventOwner(e);

        if(exists(element.attributes.index)) {

            const id = parseInt(element.attributes.index.value) || 0;

            if(equals(id, this.state)) {
                return;
            } else {
                xf.dispatch(`${this.effect}`, id);
            }
        }
    }
    onState(state) {
        this.state = state;
        this.setSwitch(this.state);
        this.renderEffect(this.state);
    }
    setSwitch(state) {
        this.$switchList.forEach(function(s, i) {
            if(equals(i, state)) {
                s.classList.add('active');
            } else {
                s.classList.remove('active');
            }
        });
    }
    // overwrite the rest to augment behavior
    postInit() {
        this.prop = '';
    }
    config() {
    }
    renderEffect(state) {
        return state;
    }
}

class DataTileSwitchGroup extends SwitchGroup {
    postInit() {
        this.prop = 'dataTileSwitch';
        this.effect = 'ui:data-tile-switch-set';
    }
    config() {
        this.$speed    = document.querySelector('#data-tile--speed');     // tab 0
        this.$distance = document.querySelector('#data-tile--distance');  // tab 0
        this.$powerAvg = document.querySelector('#data-tile--power-avg'); // tab 1
        this.$slope    = document.querySelector('#data-tile--slope');     // tab 1
        this.$smo2     = document.querySelector('#data-tile--smo2');      // tab 2
        this.$thb      = document.querySelector('#data-tile--thb');       // tab 2
        this.$coreBodyTemperature =
            document.querySelector('#data-tile--core-body-temperature');  // tab 3
        this.$skinTemperature =
            document.querySelector('#data-tile--skin-temperature');       // tab 3

        this.renderEffect(this.state);
    }
    renderEffect(state) {
        if(equals(state, 0)) {
            this.$speed.classList.add('active');
            this.$distance.classList.add('active');
            this.$slope.classList.add('active');
            this.$powerAvg.classList.add('active');

            this.$smo2.classList.remove('active');
            this.$thb.classList.remove('active');
            this.$coreBodyTemperature.classList.remove('active');
            this.$skinTemperature.classList.remove('active');
        }
        if(equals(state, 1)) {
            this.$smo2.classList.add('active');
            this.$thb.classList.add('active');
            this.$coreBodyTemperature.classList.add('active');
            this.$skinTemperature.classList.add('active');

            this.$speed.classList.remove('active');
            this.$distance.classList.remove('active');
            this.$powerAvg.classList.remove('active');
            this.$slope.classList.remove('active');
        }
        return;
    }
}

customElements.define('data-tile-switch-group', DataTileSwitchGroup);


class NavigationStack extends HTMLElement {
    constructor() {
        super();
    }
    connectedCallback() {
        const self = this;
        this.abortController = new AbortController();
        this.signal = { signal: self.abortController.signal };

        this.tabs = {
            settings: {
            },
            home: {
                $view: document.querySelector(`#view--home`),
                $link: document.querySelector(`#link--home`),

                children: {
                    devicesBluetooth: {
                        $view: document.querySelector(`#view--devices--bluetooth`),
                        $link: document.querySelector(`#link--devices--bluetooth`),
                    },
                    devicesANT: {
                        $view: document.querySelector(`#view--devices--ant`),
                        $link: document.querySelector(`#link--devices--ant`),
                    }
                }
            },
            workouts: {
                $view: document.querySelector(`#view--workouts`),
                $link: document.querySelector(`#view--workouts`),

                children: {
                    workouts: {
                        $view: document.querySelector(`#view--workouts-workouts`),
                        $link: document.querySelector(`#link--workouts-workouts`),
                    },
                    editor: {
                        $view: document.querySelector(`#view--workouts-editor`),
                        $link: document.querySelector(`#link--workouts-editor`),
                    },
                    report: {
                        $view: document.querySelector(`#view--workouts-report`),
                        $link: document.querySelector(`#link--workouts-report`),
                    }
                }
            },
        };
        xf.sub(`action:nav`, this.onAction.bind(this), this.signal);
    }
    disconnectedCallback() {
        this.abortController.abort();
    }
    onAction(action) {
        console.log(`:navigation-stack ${action}`);

        if(action === 'settings') {
            this.switch('settings', this.tabs);
            return;
        }
        if(action === 'home') {
            this.switch('home', this.tabs);
            return;
        }
        if(action === 'workouts') {
            this.switch('workouts', this.tabs);
            return;
        }


        if(action === 'home:devices:bluetooth') {
            this.switch('devicesBluetooth', this.tabs.home.children);
            return;
        }
        if(action === 'home:devices:ant') {
            this.switch('devicesANT', this.tabs.home.children);
            return;
        }

        if(action === 'workouts:workouts') {
            this.switch('workouts', this.tabs.workouts.children);
            return;
        }
        if(action === 'workouts:editor') {
            this.switch('editor', this.tabs.workouts.children);
            return;
        }
        if(action === 'workouts:report') {
            this.switch('report', this.tabs.workouts.children);
            return;
        }
    }
    switch(target, elements) {
        // prevent potential content flash
        // by first removing and only after that adding .active
        // if there is no target element this is not an error,
        // it means all content should be 'non-active'
        for(let prop in elements) {
            if(!(target === prop)) {
                elements[prop].$view.classList.remove('active');
                elements[prop].$link.classList.remove('active');
            }
        }
        if(target) {
            elements[target].$view.classList.add('active');
            elements[target].$link.classList.add('active');
        }
    }
}

customElements.define('navigation-stack', NavigationStack);


// TODO:
// - use data-<prop name> properties instead of attributes
// - get them with this.dataset.<data name>
class ViewAction extends HTMLElement {
    constructor() {
        super();
    }
    connectedCallback() {
        const self = this;
        this.abortController = new AbortController();
        this.signal = { signal: self.abortController.signal };

        const action = this.getAttribute('action');
        const topic = this.getAttribute('topic') ?? '';
        const on = this.getAttribute('on') ?? 'pointerup';
        const stopPropagation = this.hasAttribute('stoppropagation');

        if(action === undefined || action === '') {
            throw Error(`need to setup action attribute on view-action `, self);
        }

        this.addEventListener(on, (e) => {
            if(stopPropagation) {
                e.stopPropagation();
            }
            // console.log(`action${topic}`, action, stopPropagation);
            xf.dispatch(`action${topic}`, action);
            this.postAction();
        }, this.signal);
    }
    disconnectedCallback() {
        this.abortController.abort();
    }
    postAction() {
    }
}

customElements.define('view-action', ViewAction);



class BatteryLevel extends HTMLElement {
    constructor() {
        super();
    }
    connectedCallback() {
        const self = this;
        this.abortController = new AbortController();
        this.signal = { signal: self.abortController.signal };

        this.for = this.getAttribute('for');
        this.$level = this.querySelector('.battery--level');

        xf.sub(`${this.for}:batteryLevel`, this.onUpdate.bind(this), this.signal);
    }
    disconnectedCallback() {
        this.abortController.abort();
    }
    onUpdate(level) {
        this.$level.style.width = `${level}%`;

        this.classList.remove('ok');
        this.classList.remove('low');
        this.classList.remove('critical');

        if(level < 11) {
            this.classList.add('critical');
            return;
        }
        if(level < 21) {
            this.classList.add('low');
            return;
        }
        this.classList.add('ok');
    }
}

customElements.define('battery-level', BatteryLevel);


class NavigationAction extends ViewAction {
    constructor() {
        super();
    }
    connectedCallback() {
        super.connectedCallback();
    }
    disconnectedCallback() {
        super.disconnectedCallback();
    }
    postAction() {
        // this.siblings = this.parentElement.querySelectorAll('navigation-action');
        // for(let sibling of this.siblings) {
        //     sibling.classList.remove('active');
        // }
        // this.classList.add('active');
    }
}

customElements.define('navigation-action', NavigationAction);


class UserProfile extends HTMLElement {
    constructor() {
        super();
    }
    connectedCallback() {
        const self = this;
        this.abortController = new AbortController();
        this.signal = { signal: self.abortController.signal };
        this.account = {indentifier: ''};

        // sections
        this.$profileSectionGuest = self.querySelector('#profile--guest');
        this.$profileSectionUser = self.querySelector('#profile--user');

        xf.sub('action:oauth', self.onAction.bind(this), this.signal);
        xf.sub('db:account', self.onAccount.bind(this), this.signal);
    }
    disconnectedCallback() {
        this.abortController.abort();
    }
    onAccount(value) {
        this.account = value;
        this.render();
    }
    onAction(action) {
        const self = this;
        console.log(`:user-profile ${action}`);
    }
    render() {
        if(empty(this.account.identifier)) {
            this.$profileSectionUser.classList.add('hidden');
            this.$profileSectionGuest.classList.remove('hidden');
        } else {
            this.$profileSectionGuest.classList.add('hidden');
            this.$profileSectionUser.classList.remove('hidden');
        }
    }
}

customElements.define('user-profile', UserProfile);


class OAuth extends HTMLElement {
    constructor() {
        super();
    }
    connectedCallback() {
        const self = this;
        this.abortController = new AbortController();
        this.signal = { signal: self.abortController.signal };

        this.account = {indentifier: ''};
        this.connections =  {
            strava: {connected: false},
            intervals: {connected: false},
            trainingPeaks: {connected: false}
        };

        // sections
        this.$intervalsSectionGuest = self.querySelector('#connection--intervals--guest');
        this.$intervalsSectionUserDisconnected = self.querySelector('#connection--intervals--user--disconnected');
        this.$intervalsSectionUserConnected = self.querySelector('#connection--intervals--user--connected');

        this.$stravaSectionGuest = self.querySelector('#connection--strava--guest');
        this.$stravaSectionUserDisconnected = self.querySelector('#connection--strava--user--disconnected');
        this.$stravaSectionUserConnected = self.querySelector('#connection--strava--user--connected');

        // this.$trainingPeaksSectionGuest = self.querySelector('#connection--training-peaks--guest');
        // this.$trainingPeaksSectionUserDisconnected = self.querySelector('#connection--training-peaks--user--disconnected');
        // this.$trainingPeaksSectionUserConnected = self.querySelector('#connection--training-peaks--user--connected');

        xf.sub('action:oauth', self.onAction.bind(this), this.signal);
        xf.sub('db:connections', self.onConnections.bind(this), this.signal);
        xf.sub('db:account', self.onAccount.bind(this), this.signal);
    }
    disconnectedCallback() {
        this.abortController.abort();
    }
    onConnections(value) {
        this.connections = value;
        this.render();
    }
    onAccount(value) {
        this.account = value;
        this.render();
    }
    onAction(action) {
        const self = this;

        let connection = action.split(':')[1];

        if(connection === 'strava' ||
           connection === 'intervals' ||
           connection === 'trainingPeaks') {

            if(this.connections[connection]) {
                models.api[connection].disconnect();
            } else {
                models.api[connection].connect();
            }
            return;
        }
    }
    render() {
        if(empty(this.account.identifier)) {
            this.$intervalsSectionUserDisconnected.classList.add('hidden');
            this.$intervalsSectionUserConnected.classList.add('hidden');

            this.$stravaSectionUserDisconnected.classList.add('hidden');
            this.$stravaSectionUserConnected.classList.add('hidden');

            // this.$trainingPeaksSectionUserDisconnected.classList.add('hidden');
            // this.$trainingPeaksSectionUserConnected.classList.add('hidden');

            this.$intervalsSectionGuest.classList.remove('hidden');
            this.$stravaSectionGuest.classList.remove('hidden');
            // this.$trainingPeaksSectionGuest.classList.remove('hidden');
        } else {
            this.$intervalsSectionGuest.classList.add('hidden');
            this.$stravaSectionGuest.classList.add('hidden');
            // this.$trainingPeaksSectionGuest.classList.add('hidden');

            // if(this.connections.intervals.connected) {
            if(this.connections.intervals) {
                this.$intervalsSectionUserDisconnected.classList.add('hidden');
                this.$intervalsSectionUserConnected.classList.remove('hidden');
            } else {
                this.$intervalsSectionUserConnected.classList.add('hidden');
                this.$intervalsSectionUserDisconnected.classList.remove('hidden');
            }

            // if(this.connections.strava.connected) {
            if(this.connections.strava) {
                this.$stravaSectionUserDisconnected.classList.add('hidden');
                this.$stravaSectionUserConnected.classList.remove('hidden');
            } else {
                this.$stravaSectionUserConnected.classList.add('hidden');
                this.$stravaSectionUserDisconnected.classList.remove('hidden');
            }

            // if(this.connections.trainingPeaks.connected) {
            if(this.connections.trainingPeaks) {
                // this.$trainingPeaksSectionUserDisconnected.classList.add('hidden');
                // this.$trainingPeaksSectionUserConnected.classList.remove('hidden');
            } else {
                // this.$trainingPeaksSectionUserConnected.classList.add('hidden');
                // this.$trainingPeaksSectionUserDisconnected.classList.remove('hidden');
            }
        }
    }
}

customElements.define('o-auth', OAuth);


class SwitchToggle extends DataView {
    constructor() {
        super();
    }
    subs() {
        // No prop means the card owns the click and the saved choice.
        // A store subscription here would write one shared field and can post an OAuth feature.
        if(!this.prop) return;
        xf.sub(`db:${this.prop}`, this.onUpdate.bind(this), this.signal);
        this.addEventListener('pointerup', this.onPointerup.bind(this), this.signal);
    }
    onPointerup(e) {
        xf.dispatch(`${this.prop}`, !this.state);
    }
    render() {
        if(this.state === true) {
            this.classList.add('active');
        }
        if(this.state === false) {
            this.classList.remove('active');
        }
    }
}

customElements.define('switch-toggle', SwitchToggle);


class ModalError extends HTMLElement {
    constructor() {
        super();
    }
    connectedCallback() {
        const self = this;
        this.abortController = new AbortController();
        this.signal = { signal: self.abortController.signal };

        this.$dialog = this.querySelector(`dialog`);
        this.$dismissBtn = this.querySelector(`.dialog--dismiss--btn`);
        this.$message = this.querySelector(`.dialog--message`);

        xf.sub(`ui:modal:error:open`, this.onOpen.bind(this), this.signal);
        this.$dismissBtn.addEventListener('pointerup', this.onClose.bind(this), this.signal);
    }
    disconnectedCallback() {
        this.abortController.abort();
    }
    onOpen(msg) {
        this.$dialog.showModal();
        this.$message.innerHTML = this.message(msg);
    }
    onClose(result) {
        this.$dialog.close();
    }
    message(msg) {
        if(msg === DialogMsg.noAuth) {
            return `Your session is over. You need to login again.`;
        };
        return '';
    }
}

customElements.define('modal-error', ModalError);


class DialogSheet extends HTMLElement {
    constructor() {
        super();
    }
    connectedCallback() {
        const self = this;
        this.abortController = new AbortController();
        this.signal = { signal: self.abortController.signal };

        const buttonsAttribute = this.getAttribute('buttons');
        if(!exists(buttonsAttribute)) {
            console.error(`:DialogSheet needs buttons attribute defined`);
        }

        this.$openButtons = document.querySelectorAll(`.${buttonsAttribute}`);

        this.$dialog = this.querySelector('dialog');
        this.$cancelButton = this.querySelector('.cancel--button');
        this.$doneButton = this.querySelector('.done--button');
        this.$grabber = this.querySelector('.grabber');

        if(exists(this.$openButtons) && !empty(this.$openButtons)) {
            this.$openButtons.forEach(function($button) {
                $button.addEventListener('pointerup', self.onOpen.bind(self), self.signal);
            });
        }

        if(exists(this.$cancelButton)) {
            this.$cancelButton.addEventListener('pointerup', this.onClose.bind(this), this.signal);
        }
        if(exists(this.$doneButton)) {
            this.$doneButton.addEventListener('pointerup', this.onClose.bind(this), this.signal);
        }

        // Swipe down to Dismiss
        // let startY = 0;
        // let currentY = 0;
        // let isDragging = false;

        // this.$grabber.addEventListener('pointerdown', (e) => {
        //     isDragging = true;
        //     startY = e.clientY;
        //     self.$dialog.style.transition = 'none';
        //     self.$dialog.setPointerCapture(e.pointerId);
        // });

        // this.$grabber.addEventListener('pointermove', (e) => {
        //     if (!isDragging) return;
        //     // Only allow dragging downward
        //     currentY = Math.max(0, e.clientY - startY);
        //     self.$dialog.style.transform = `translateY(${currentY}px)`;
        // });

        // self.$grabber.addEventListener('pointerup', () => {
        //     if (!isDragging) return;
        //     isDragging = false;
        //     self.$dialog.style.transform = '';

        //     if (currentY > 120) {
        //         self.$dialog.close();
        //     }
        //     currentY = 0;
        // });
    }
    disconnectedCallback() {
        this.abortController.abort();
    }
    onOpen(msg) {
        this.$dialog.showModal();
    }
    onClose(result) {
        this.$dialog.close();
    }
    render() {
    }
}

customElements.define('dialog-sheet', DialogSheet);


class DialogSheetButton extends HTMLElement {
}

customElements.define('dialog-sheet-button', DialogSheetButton);


class VirtualStateSource extends DataView {
    postInit() {
        this.sources = ['power', 'speed'];
        this.source  = 'power';
        this.effect  = 'sources';
        this.state   = { virtualState: 'power' };
    }
    getDefaults() {
        return {
            prop: 'db:sources',
            effect: 'sources'
        };
    }
    subs() {
        xf.sub(`${this.prop}`, this.onUpdate.bind(this), this.signal);
        this.addEventListener('pointerup', this.onEffect.bind(this), this.signal);
    }
    onUpdate(value) {
        this.state = value.virtualState;
        this.render();
    }
    onEffect() {
        if(equals(this.state, 'power')) {
            xf.dispatch(`${this.effect}`, {virtualState: 'speed'});
        } else {
            xf.dispatch(`${this.effect}`, {virtualState: 'power'});
        }
    }
    render() {
        this.textContent = this.state;
    }
}

customElements.define('virtual-state-source', VirtualStateSource);


class Theme extends DataView {
    postInit() {
        this.effect = 'ui:theme-set';
        this.state = 'dark';
    }
    getDefaults() {
        return {
            prop: 'db:theme',
            effect: 'ui:theme-set'
        };
    }
    subs() {
        xf.sub(`${this.prop}`, this.onUpdate.bind(this), this.signal);
        this.addEventListener('pointerup', this.onEffect.bind(this), this.signal);
    }
    onUpdate(value) {
        this.state = equals(value, 'light') ? 'light' : 'dark';
        this.render();
    }
    onEffect() {
        xf.dispatch(`${this.effect}`);
    }
    render() {
        this.textContent = equals(this.state, 'light') ? 'WHITE' : 'DARK';
    }
}

customElements.define('theme-layout', Theme);

class DockModeDefault extends DataView {
    postInit() {
        this.effect  = 'dockMode';
        this.state   = false;
    }
    getDefaults() {
        return {
            prop: 'db:dockMode',
            effect: 'ui:dockMode-set'
        };
    }
    subs() {
        xf.sub(`${this.prop}`, this.onUpdate.bind(this), this.signal);
        this.addEventListener('pointerup', this.onEffect.bind(this), this.signal);
    }
    onUpdate(value) {
        this.state = value;
        this.render();
    }
    onEffect() {
        xf.dispatch(`${this.effect}`);
    }
    render() {
        this.textContent = equals(this.state, true) ? 'ON' : 'OFF';
    }
}

customElements.define('dock-mode-default', DockModeDefault);

class DockModeBtn extends DataView {
    subs() {
        this.addEventListener('pointerup', this.onSwitch.bind(this), this.signal);
    }
    onSwitch() {
        models.dockMode.open();
    }
}

customElements.define('dock-mode-btn', DockModeBtn);


class VolumeControl extends DataView {
    postInit() {
        this.effect = 'ui:volume-set';
        this.dragging = false;
    }
    getDefaults() {
        return {
            prop: 'db:volume',
            effect: 'ui:volume-set',
        };
    }
    config() {
        this.$level = this.querySelector('.level');
    }
    subs() {
        xf.sub(`${this.prop}`, this.onUpdate.bind(this), this.signal);
        this.addEventListener('pointerdown', this.onPointerDown.bind(this), this.signal);
        this.addEventListener('pointermove', this.onPointerMove.bind(this), this.signal);
        this.addEventListener('pointerup', this.onPointerUp.bind(this), this.signal);
        this.addEventListener('pointercancel', this.onPointerUp.bind(this), this.signal);
    }
    onPointerDown(e) {
        if(equals(e.pointerType, 'mouse') && !equals(e.button, 0)) return;
        this.dragging = true;
        if(e.isTrusted) this.setPointerCapture(e.pointerId);
        this.setFromPointer(e);
    }
    onPointerMove(e) {
        if(!this.dragging) return;
        this.setFromPointer(e);
    }
    onPointerUp() {
        this.dragging = false;
    }
    setFromPointer(e) {
        const rect = this.getBoundingClientRect();
        if(!(rect.width > 0)) return;
        const ratio = (e.clientX - rect.left) / rect.width;
        const next = clamp(0, 100, Math.round(ratio * 100));
        if(equals(next, this.state)) return;
        xf.dispatch(`${this.effect}`, next);
    }
    render() {
        this.$level.style.width = `${this.state}%`;
        if(models.volume.isMuted(this.state)) {
            this.classList.add('is-muted');
        } else {
            this.classList.remove('is-muted');
        }
    }
}

customElements.define('volume-control', VolumeControl);


class CompatibilityCheck extends HTMLElement {
    constructor() {
        super();
    }
    connectedCallback() {
        const self = this;
        this.abortController = new AbortController();
        this.signal = { signal: self.abortController.signal };

        if(!self.compatible()) {
            self.show();
        }
    }
    disconnectedCallback() {
        this.abortController.abort();
    }
    compatible() {
        return 'bluetooth' in navigator;
    }
    show() {
        const self = this;
        this.innerHTML =
        `<div id="compatibility--cont">
             <p>This browser is NOT supported. Please open the app with </p>
             <a href="https://www.google.com/chrome/" target="_blank">Chrome</a> or
             <a href="https://www.microsoft.com/edge" target="_blank">Edge</a>
             <p>Please note that <b>iOS</b> is NOT supported at all, regardless of browser.</p>
             <p>For more information visit the project <a href="https://github.com/dvmarinoff/Flux" target="_blank">Page.</a></p>
         </div>`;
    }
    hide() {
        const self = this;
        this.innerHTML = '';
    }
}


customElements.define('compatibility-check', CompatibilityCheck);

class AccountIdentifier extends HTMLElement {
    constructor() {
        super();
    }
    connectedCallback() {
        this.abortController = new AbortController();
        this.signal = { signal: this.abortController.signal };

        // this.$image = this.querySelector('#account--badge');
        // this.$identifier = this.querySelector('.account--identifier');

        xf.sub('db:account', this.onAccount.bind(this), this.signal);
    }
    disconnectedCallback() {
        this.abortController.abort();
    }
    onAccount(account) {
        const identifier = account?.identifier ?? '';
        this.render(identifier);
    }
    render(identifier) {
        const text = String(identifier).trim();
        const letter = equals(text, '') ? '' : text.slice(0, 1);

        this.textContent = text;
        // this.$identifier.textContent = text;
        // this.$image.textContent = letter;
    }
}

customElements.define('account-identifier', AccountIdentifier);

export {
    DataView,

    TimerTime,
    IntervalTime,
    CadenceValue,
    CadenceLapValue,
    CadenceAvgValue,
    CadenceTarget,
    CadenceGroup,
    SpeedValue,
    DistanceValue,
    HeartRateValue,
    HeartRateLapValue,
    HeartRateAvgValue,
    SmO2Value,
    THbValue,
    PowerAvg,
    PowerValue,
    MeasurementUnit,
    MeasurementValue,

    SlopeTarget,
    PowerTarget,

    WorkoutName,

    InstantPowerGraph,

    SwitchGroup,
    DataTileSwitchGroup,

    DockModeBtn,

    NavigationStack,
    ViewAction,
    BatteryLevel,

    AccountIdentifier,
}
