import { xf, equals, exists, existance, } from '../functions.js';
import { models } from '../models/models.js';

class ConnectionSwitch extends HTMLElement {
    constructor() {
        super();
        this.status = 'off';
    }
    getDefaults() {
        return {
            class: {
                on: 'on',
                off: 'off',
                loading: 'loading',
                indicator: 'connection-switch--indicator',
            },
        };
    }
    connectedCallback() {
        const self = this;
        this.abortController = new AbortController();
        this.signal = { signal: self.abortController.signal };

        this.for            = this.getAttribute('for');
        this.onClass        = existance(this.getAttribute('onClass'), this.getDefaults().class.on);
        this.offClass       = existance(this.getAttribute('offClass'), this.getDefaults().class.off);
        this.loadingClass   = existance(this.getAttribute('loadingClass'), this.getDefaults().class.loading);
        this.indicatorClass = existance(this.getAttribute('indicatorClass'), this.getDefaults().class.indicator);

        this.$indicator = this.querySelector(`.${this.indicatorClass}`) ?? this;

        this.addEventListener('pointerup', this.onEffect.bind(this), this.signal);
        xf.sub(`${this.for}:connected`,    this.on.bind(this), this.signal);
        xf.sub(`${this.for}:disconnected`, this.off.bind(this), this.signal);
        xf.sub(`${this.for}:connecting`,   this.loading.bind(this), this.signal);
    }
    disconnectedCallback() {
        this.abortController.abort();
    }
    defaultOnClass() {
        return ;
    }
    defaultOffClass() {
        return ;
    }
    defaultLoadingClass() {
        return ;
    }
    defaultIndicatorClass() {
        return ;
    }
    onEffect(e) {
        xf.dispatch(`ui:${this.for}:switch`);
    }
    on(e) {
        this.$indicator.classList.remove(this.loadingClass);
        this.$indicator.classList.remove(this.offClass);
        this.$indicator.classList.add(this.onClass);
        this.status = 'on';
    }
    off(e) {
        this.$indicator.classList.remove(this.loadingClass);
        this.$indicator.classList.remove(this.onClass);
        this.$indicator.classList.add(this.offClass);
        this.status = 'off';
    }
    loading(e) {
        this.$indicator.classList.remove(this.offClass);
        this.$indicator.classList.remove(this.onClass);
        this.$indicator.classList.add(this.loadingClass);
        this.status = 'loading';
    }
}

customElements.define('connection-switch', ConnectionSwitch);

class ProtocolSwitch extends ConnectionSwitch {
    constructor() {
        super();
        this.confirmMsg = "Proceeding will stop the ANT+ driver! Are you sure?";
    }
    getDefaults() {
        return {
            class: {
                on: 'on',
                off: 'off',
                loading: 'loading',
                indicator: 'this',
            },
        };
    }
    onEffect(e) {
        console.log(this.status);
        if(equals(this.status, 'on') || equals(this.status, 'loading')) {
            const proceed = confirm(this.confirmMsg);
            if(proceed) {
                xf.dispatch(`ui:${this.for}:switch`);
            }
        } else {
            xf.dispatch(`ui:${this.for}:switch`);
        }
    }
}

customElements.define('protocol-switch', ProtocolSwitch);

class SourceSwitch extends HTMLElement {
    constructor() {
        super();
        this.prop   = 'db:sources';
        this.effect = 'sources';
    }
    connectedCallback() {
        const self = this;
        this.abortController = new AbortController();
        this.signal = { signal: self.abortController.signal };

        this.path      = this.getAttribute('for');
        this.value     = this.getAttribute('use');
        this.$dataView = this.querySelector('.data-view');
        this.$toggle   = this.querySelector('.toggle--button');

        xf.sub(`${this.prop}`, this.onUpdate.bind(this), this.signal);
        this.addEventListener('pointerup', this.onEffect.bind(this), this.signal);
        this.render();
    }
    disconnectedCallback() {
        this.abortController.abort();
    }
    onUpdate(sources) {
        this.render();
    }
    onEffect(e) {
        const update = {};

        update[this.path] = this.value;

        xf.dispatch(`${this.effect}`, update);
    }
    disable() {
        this.classList.add('active');
        this.$dataView.removeAttribute('disabled');

        if(this.$toggle) {
            this.$toggle.classList.add('active');
        }
    };
    enable() {
        this.classList.remove('active');
        this.$dataView.setAttribute('disabled', '');

        if(this.$toggle) {
            this.$toggle.classList.remove('active');
        }
    }
    render() {
        if(models.sources.isSource(this.path, this.value)) {
            this.disable();
        } else {
            this.enable();
        };
    }
}

customElements.define('source-switch', SourceSwitch);

// The stick's own search timeout is 0, so this clock is what ends a scan.
const searchWindowMs = 60000;
const trainerType = 17;
const heartType = 120;
const trainerMetrics = [
    ['power', 'Power'],
    ['cadence', 'Cadence'],
    ['speed', 'Speed'],
    ['heartRate', 'Heart Rate'],
];

function kindOf(deviceType) {
    if(equals(deviceType, trainerType)) {
        return { role: 'trainer', label: 'Trainer', use: 'ant:controllable' };
    }
    if(equals(deviceType, heartType)) {
        return { role: 'heartRate', label: 'HRM', use: 'ant:hrm' };
    }
}

class ANTDeviceRequest extends HTMLElement {
    constructor() {
        super();
        this.devices = new Map();
        this.pending = {};
        this.searching = false;
        this.expectClose = false;
        this.closed = false;
    }
    connectedCallback() {
        const self = this;
        this.abortController = new AbortController();
        this.signal = { signal: self.abortController.signal };
        this.closed = false;

        this.$unsupported = this.querySelector('#ant-unsupported');
        this.$discover = this.querySelector('#ant-discover');
        this.$search = this.querySelector('#ant-search');
        this.$list = this.querySelector('#ant-search--list');
        this.$toggle = this.querySelector('#ant-search--toggle');
        this.$disconnect = this.querySelector('#ant-disconnect--button');
        this.$forget = this.querySelector('#ant-forget--button');
        this.$discoverBtn = this.querySelector('#ant-discover--button');
        this.$error = this.querySelector('#ant-error');
        this.$dismiss = this.querySelector('#ant-error--dismiss');
        if(!this.$list) return;

        this.renderSearchButton();
        this.onPointer(this.$discoverBtn, this.onDiscover.bind(this));
        this.onPointer(this.$toggle, this.onToggle.bind(this));
        this.onPointer(this.$disconnect, this.onDisconnectDongle.bind(this));
        this.onPointer(this.$forget, this.onForget.bind(this));
        this.onPointer(this.$dismiss, this.onDismiss.bind(this));
        this.$list.addEventListener('pointerup', this.onListPointer.bind(this), this.signal);

        xf.sub('ant:driver:ready', this.onReady.bind(this), this.signal);
        xf.sub('ant:driver:cancelled', this.onCancelled.bind(this), this.signal);
        xf.sub('ant:driver:error', this.onDriverError.bind(this), this.signal);
        xf.sub('ant:driver:disconnected', this.onDriverDown.bind(this), this.signal);
        xf.sub('ant:search:found', this.onFound.bind(this), this.signal);
        xf.sub('ant:controllable:connected', this.onTrainerConnected.bind(this), this.signal);
        xf.sub('ant:controllable:disconnected', this.onTrainerDisconnected.bind(this), this.signal);
        xf.sub('ant:controllable:name', this.onTrainerName.bind(this), this.signal);
        xf.sub('ant:controllable:reading', this.onTrainerReading.bind(this), this.signal);
        xf.sub('ant:hrm:connected', this.onHeartConnected.bind(this), this.signal);
        xf.sub('ant:hrm:disconnected', this.onHeartDisconnected.bind(this), this.signal);
        xf.sub('ant:hrm:name', this.onHeartName.bind(this), this.signal);
        xf.sub('ant:hrm:reading', this.onHeartReading.bind(this), this.signal);
        xf.sub('db:measurement', this.onMeasurement.bind(this), this.signal);
    }
    disconnectedCallback() {
        this.closed = true;
        this.clearTimer();
        this.abortController.abort();
    }
    onPointer(el, fn) {
        if(!el) return;
        el.addEventListener('pointerup', fn, this.signal);
    }
    blocked() {
        return this.$unsupported && !this.$unsupported.hidden;
    }
    showDiscover() {
        if(this.blocked()) {
            if(this.$discover) this.$discover.hidden = true;
            if(this.$search) this.$search.hidden = true;
            return;
        }
        if(this.$discover) this.$discover.hidden = false;
        if(this.$search) this.$search.hidden = true;
    }
    showSearch() {
        if(this.blocked()) return;
        if(this.$discover) this.$discover.hidden = true;
        if(this.$search) this.$search.hidden = false;
    }
    showError() {
        if(!this.$error) return;
        const dialog = this.closest('dialog');
        if(dialog && !equals(this.$error.parentNode, dialog)) dialog.appendChild(this.$error);
        this.$error.hidden = false;
    }
    hideError() {
        if(this.$error) this.$error.hidden = true;
    }
    renderSearchButton() {
        if(!this.$toggle) return;
        this.$toggle.textContent = this.searching ? 'Cancel search' : 'Start search';
    }
    onDiscover() {
        this.hideError();
        xf.dispatch('ui:ant:driver:switch');
    }
    onDismiss() {
        this.hideError();
    }
    onDisconnectDongle() {
        this.releaseStick('ui:ant:dongle:disconnect');
    }
    onForget() {
        this.releaseStick('ui:ant:forget');
    }
    releaseStick(event) {
        this.expectClose = true;
        this.clearTimer();
        this.searching = false;
        this.renderSearchButton();
        xf.dispatch(event);
    }
    onReady() {
        if(this.blocked()) return;
        this.hideError();
        this.showSearch();
        const self = this;
        // The trainer and the strap are created by the same ready event.
        // The scan has to start after that listener has built them.
        setTimeout(function () {
            if(self.closed || self.blocked()) return;
            if(!self.$search || self.$search.hidden) return;
            self.beginSearch();
        }, 0);
    }
    onCancelled() {
        this.hideError();
        this.showDiscover();
    }
    onDriverError() {
        this.clearTimer();
        this.searching = false;
        this.renderSearchButton();
        this.showDiscover();
        this.showError();
    }
    onDriverDown() {
        this.clearTimer();
        this.searching = false;
        this.renderSearchButton();
        this.clearDevices();
        this.showDiscover();
        if(this.expectClose) {
            this.expectClose = false;
            this.hideError();
        }
    }
    onToggle() {
        if(this.searching) {
            this.finishSearch();
            return;
        }
        this.beginSearch();
    }
    beginSearch() {
        if(this.closed) return;
        this.dropDisconnected();
        this.searching = true;
        this.renderSearchButton();
        xf.dispatch('ui:ant:search');
        this.armTimer();
    }
    finishSearch() {
        this.clearTimer();
        this.searching = false;
        this.renderSearchButton();
        xf.dispatch('ant:search:cancel');
    }
    armTimer() {
        this.clearTimer();
        const self = this;
        this.timer = setTimeout(function () {
            self.timer = undefined;
            if(!self.searching) return;
            self.finishSearch();
        }, searchWindowMs);
    }
    clearTimer() {
        if(!this.timer) return;
        clearTimeout(this.timer);
        this.timer = undefined;
    }
    onFound(channelId) {
        if(!channelId || !exists(channelId.deviceType) || !exists(channelId.deviceNumber)) return;
        const type = channelId.deviceType & 0x7F;
        const kind = kindOf(type);
        if(!kind) return;
        const key = type + ':' + channelId.deviceNumber;
        const existing = this.devices.get(key);
        if(existing) {
            existing.channelId = channelId;
            return;
        }
        const card = document.createElement('div');
        card.className = 'ant-device-card';
        card.dataset.key = key;
        const row = {
            key: key,
            card: card,
            channelId: channelId,
            deviceNumber: channelId.deviceNumber,
            role: kind.role,
            label: kind.label,
            use: kind.use,
            connected: false,
            readings: {},
        };
        this.devices.set(key, row);
        this.render(row);
        this.$list.appendChild(card);
    }
    onListPointer(e) {
        const card = e.target.closest('.ant-device-card');
        if(!card) return;
        const row = this.devices.get(card.dataset.key);
        if(!row) return;
        if(e.target.closest('.ant-device-card--connect')) {
            this.pending[row.role] = row.key;
            xf.dispatch('ui:ant:device:pair', {
                role: row.role,
                channelId: row.channelId,
            });
            return;
        }
        if(e.target.closest('.ant-device-card--disconnect')) {
            xf.dispatch('ui:ant:device:disconnect', row.role);
        }
    }
    onTrainerConnected() { this.onRoleConnected('trainer'); }
    onHeartConnected() { this.onRoleConnected('heartRate'); }
    onTrainerDisconnected() { this.onRoleDisconnected('trainer'); }
    onHeartDisconnected() { this.onRoleDisconnected('heartRate'); }
    onTrainerName(value) { this.onName('trainer', value); }
    onHeartName(value) { this.onName('heartRate', value); }
    onTrainerReading(data) { this.onReading('trainer', data); }
    onHeartReading(data) { this.onReading('heartRate', data); }
    onRoleConnected(role) {
        const row = this.pending[role] && this.devices.get(this.pending[role]);
        if(!row) return;
        const demoted = [];
        this.devices.forEach(function (other) {
            if(equals(other.role, role) && other.connected && !equals(other.key, row.key)) {
                demoted.push(other);
            }
        });
        for(let i = 0; i < demoted.length; i++) {
            demoted[i].connected = false;
            this.render(demoted[i]);
        }
        row.connected = true;
        this.render(row);
        this.placeConnected(row);
    }
    onRoleDisconnected(role) {
        const loose = [];
        this.devices.forEach(function (row) {
            if(equals(row.role, role) && row.connected) loose.push(row);
        });
        for(let i = 0; i < loose.length; i++) {
            loose[i].connected = false;
            this.render(loose[i]);
        }
    }
    onName(role, value) {
        if(!exists(value) || equals(value, '--')) return;
        let row = this.pending[role] && this.devices.get(this.pending[role]);
        if(!row || !row.connected) row = this.connectedRow(role);
        if(!row) return;
        row.displayName = value;
        if(row.connected && row.idEl) row.idEl.textContent = value;
    }
    onReading(role, data) {
        if(!data) return;
        const row = this.connectedRow(role);
        if(!row) return;
        row.readings = Object.assign(row.readings || {}, data);
        // ANT+ heart-rate pages do not carry cadence. Show that switch only
        // after a strap actually sends a cadence value.
        if(equals(role, 'heartRate') && exists(data.cadence) && !row.cadence) {
            row.cadence = true;
            this.render(row);
            return;
        }
        this.paint(row);
    }
    onMeasurement() {
        const self = this;
        this.devices.forEach(function (row) {
            if(row.connected) self.paint(row);
        });
    }
    connectedRow(role) {
        let found;
        this.devices.forEach(function (row) {
            if(equals(row.role, role) && row.connected) found = row;
        });
        return found;
    }
    placeConnected(row) {
        const list = this.$list;
        let lastConnected = null;
        const cards = list.children;
        for(let i = 0; i < cards.length; i++) {
            const other = this.devices.get(cards[i].dataset.key);
            if(!other || equals(other.key, row.key)) continue;
            if(other.connected) lastConnected = cards[i];
            else break;
        }
        if(lastConnected) lastConnected.after(row.card);
        else list.insertBefore(row.card, list.firstChild);
    }
    dropDisconnected() {
        const gone = [];
        this.devices.forEach(function (row, key) {
            if(!row.connected) gone.push(key);
        });
        for(let i = 0; i < gone.length; i++) {
            const row = this.devices.get(gone[i]);
            if(row.card && row.card.parentNode) row.card.parentNode.removeChild(row.card);
            this.devices.delete(gone[i]);
        }
    }
    clearDevices() {
        this.devices.forEach(function (row) {
            if(row.card && row.card.parentNode) row.card.parentNode.removeChild(row.card);
        });
        this.devices.clear();
        this.pending = {};
    }
    metricsFor(row) {
        if(equals(row.role, 'trainer')) return trainerMetrics;
        if(row.cadence) return [['cadence', 'Cadence'], ['heartRate', 'Heart Rate']];
        return [['heartRate', 'Heart Rate']];
    }
    render(row) {
        const card = row.card;
        while(card.firstChild) card.removeChild(card.firstChild);

        const info = document.createElement('div');
        info.className = 'ant-device-card--info';
        const kind = document.createElement('span');
        kind.className = 'ant-device-card--kind';
        kind.textContent = row.label;
        const id = document.createElement('span');
        id.className = 'ant-device-card--id';
        id.textContent = row.connected && row.displayName
            ? row.displayName
            : String(row.deviceNumber);
        info.append(kind, id);
        card.append(info);
        row.idEl = id;

        if(!row.connected) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'capsule-button primary ant-device-card--connect';
            button.textContent = 'Connect';
            card.append(button);
            return;
        }

        const sources = document.createElement('div');
        sources.className = 'ant-device-card--sources';
        const metrics = this.metricsFor(row);
        for(let i = 0; i < metrics.length; i++) {
            sources.append(this.sourceControl(metrics[i][0], metrics[i][1], row.use));
        }
        card.append(sources);

        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'capsule-button delete ant-device-card--disconnect';
        button.textContent = 'Disconnect';
        card.append(button);
        this.paint(row);
    }
    sourceControl(metric, label, use) {
        const el = document.createElement('source-switch');
        el.className = 'source-switch ant-device-card--source';
        el.setAttribute('for', metric);
        el.setAttribute('use', use);

        const name = document.createElement('span');
        name.className = 'ant-device-card--source--label';
        name.textContent = label;

        const value = document.createElement('span');
        value.className = 'data-view ant-device-card--source--value';
        value.dataset.metric = metric;
        value.textContent = '--';

        el.append(name, value, toggleIcon());
        return el;
    }
    paint(row) {
        if(!row.card) return;
        const nodes = row.card.querySelectorAll('[data-metric]');
        for(let i = 0; i < nodes.length; i++) {
            const metric = nodes[i].dataset.metric;
            const reading = row.readings && row.readings[metric];
            nodes[i].textContent = this.formatMetric(metric, reading);
        }
    }
    formatMetric(metric, value) {
        if(!exists(value)) return '--';
        if(equals(metric, 'speed')) return this.formatSpeed(value);
        const rounded = Math.round(value);
        if(Number.isNaN(rounded)) return '--';
        return String(rounded);
    }
    formatSpeed(mps) {
        const system = models.measurement && models.measurement.state;
        const shown = equals(system, 'imperial')
            ? models.speed.mpsToMph(mps)
            : models.speed.mpsToKmh(mps);
        return shown.toFixed(1);
    }
}

function toggleIcon() {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'toggle--button');
    svg.append(toggleUse('on', '#icon--toggle--on'));
    svg.append(toggleUse('off', '#icon--toggle--off'));
    return svg;
}

function toggleUse(className, href) {
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('class', className);
    use.setAttribute('href', href);
    return use;
}

customElements.define('ant-device-request', ANTDeviceRequest);

export {
    ConnectionSwitch,
    SourceSwitch,
}
