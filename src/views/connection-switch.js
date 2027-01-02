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
const powerType = 11;
const trainerMetrics = [
    ['power', 'Power'],
    ['cadence', 'Cadence'],
    ['speed', 'Speed'],
    ['heartRate', 'Heart Rate'],
];
const powerMetrics = [
    ['power', 'Power'],
    ['cadence', 'Cadence'],
];
const memoryKey = 'ant:remembered';

function emptyMemory() {
    return { trainer: null, heartRate: null, powerMeter: null };
}

function validSlot(slot, type) {
    if(!slot || !exists(slot.deviceNumber) || equals(slot.deviceNumber, 0)) return null;
    const deviceType = exists(slot.deviceType) ? (slot.deviceType & 0x7F) : 0;
    if(!equals(deviceType, type)) return null;
    return {
        deviceNumber: slot.deviceNumber,
        deviceType: type,
        transmissionType: exists(slot.transmissionType) ? slot.transmissionType : 0,
        name: exists(slot.name) ? String(slot.name) : '',
    };
}

function readMemory() {
    try {
        const raw = window.localStorage.getItem(memoryKey);
        if(!exists(raw)) return emptyMemory();
        const parsed = JSON.parse(raw);
        return {
            trainer: validSlot(parsed && parsed.trainer, trainerType),
            heartRate: validSlot(parsed && parsed.heartRate, heartType),
            powerMeter: validSlot(parsed && parsed.powerMeter, powerType),
        };
    } catch(error) {
        return emptyMemory();
    }
}

function writeMemory(memory) {
    try {
        window.localStorage.setItem(memoryKey, JSON.stringify({
            trainer: validSlot(memory.trainer, trainerType),
            heartRate: validSlot(memory.heartRate, heartType),
            powerMeter: validSlot(memory.powerMeter, powerType),
        }));
    } catch(error) {
        console.error(error);
    }
}

function slotKey(slot) {
    if(!slot) return '';
    return slot.deviceType + ':' + slot.deviceNumber;
}

function kindOf(deviceType) {
    if(equals(deviceType, trainerType)) {
        return { role: 'trainer', label: 'Trainer', use: 'ant:controllable' };
    }
    if(equals(deviceType, heartType)) {
        return { role: 'heartRate', label: 'HRM', use: 'ant:hrm' };
    }
    if(equals(deviceType, powerType)) {
        return { role: 'powerMeter', label: 'Power Meter', use: 'ant:powerMeter' };
    }
}

class ANTDeviceRequest extends HTMLElement {
    constructor() {
        super();
        this.devices = new Map();
        this.pending = {};
        this.skip = {};
        this.quiet = {};
        this.opening = {};
        this.listening = {};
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
        xf.sub('ant:controllable:lost', this.onTrainerLost.bind(this), this.signal);
        xf.sub('ant:controllable:name', this.onTrainerName.bind(this), this.signal);
        xf.sub('ant:controllable:reading', this.onTrainerReading.bind(this), this.signal);
        xf.sub('ant:hrm:connected', this.onHeartConnected.bind(this), this.signal);
        xf.sub('ant:hrm:disconnected', this.onHeartDisconnected.bind(this), this.signal);
        xf.sub('ant:hrm:lost', this.onHeartLost.bind(this), this.signal);
        xf.sub('ant:hrm:name', this.onHeartName.bind(this), this.signal);
        xf.sub('ant:hrm:reading', this.onHeartReading.bind(this), this.signal);
        xf.sub('ant:powerMeter:connected', this.onPowerConnected.bind(this), this.signal);
        xf.sub('ant:powerMeter:disconnected', this.onPowerDisconnected.bind(this), this.signal);
        xf.sub('ant:powerMeter:lost', this.onPowerLost.bind(this), this.signal);
        xf.sub('ant:powerMeter:name', this.onPowerName.bind(this), this.signal);
        xf.sub('ant:powerMeter:reading', this.onPowerReading.bind(this), this.signal);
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
        // The trainer, the strap, and the power meter are created by the same ready event.
        // The scan has to start after that listener has built them.
        setTimeout(function () {
            if(self.closed || self.blocked()) return;
            if(!self.$search || self.$search.hidden) return;
            self.showRemembered();
            self.openRemembered();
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
        // The next open is a new session, so a saved device is tried again.
        this.skip = {};
        this.quiet = {};
        this.opening = {};
        this.listening = {};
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
            existing.heard = true;
            this.rememberChannel(existing);
            if(!existing.connected && existing.idEl) {
                existing.idEl.textContent = String(existing.deviceNumber);
            }
            return;
        }
        const row = this.makeRow(key, channelId, kind);
        row.heard = true;
        this.devices.set(key, row);
        this.render(row);
        this.$list.appendChild(row.card);
    }
    onListPointer(e) {
        const card = e.target.closest('.ant-device-card');
        if(!card) return;
        const row = this.devices.get(card.dataset.key);
        if(!row) return;
        if(e.target.closest('switch-toggle')) {
            this.onAutoToggle(row);
            return;
        }
        if(e.target.closest('.ant-device-card--connect')) {
            this.quiet[row.role] = false;
            this.listening[row.role] = false;
            this.opening[row.role] = false;
            this.pending[row.role] = row.key;
            xf.dispatch('ui:ant:device:pair', {
                role: row.role,
                channelId: row.channelId,
            });
            return;
        }
        if(e.target.closest('.ant-device-card--disconnect')) {
            // The saved choice stays on. This stick session does not open it again.
            this.skip[row.role] = true;
            this.quiet[row.role] = false;
            this.listening[row.role] = false;
            this.opening[row.role] = false;
            xf.dispatch('ui:ant:device:disconnect', row.role);
        }
    }
    onTrainerConnected() { this.onRoleConnected('trainer'); }
    onHeartConnected() { this.onRoleConnected('heartRate'); }
    onTrainerDisconnected() { this.onRoleDisconnected('trainer'); }
    onHeartDisconnected() { this.onRoleDisconnected('heartRate'); }
    onTrainerLost() { this.onRoleLost('trainer'); }
    onHeartLost() { this.onRoleLost('heartRate'); }
    onTrainerName(value) { this.onName('trainer', value); }
    onHeartName(value) { this.onName('heartRate', value); }
    onTrainerReading(data) { this.onReading('trainer', data); }
    onHeartReading(data) { this.onReading('heartRate', data); }
    onPowerConnected() { this.onRoleConnected('powerMeter'); }
    onPowerDisconnected() { this.onRoleDisconnected('powerMeter'); }
    onPowerLost() { this.onRoleLost('powerMeter'); }
    onPowerName(value) { this.onName('powerMeter', value); }
    onPowerReading(data) { this.onReading('powerMeter', data); }
    onRoleConnected(role) {
        if(this.quiet[role]) {
            this.opening[role] = false;
            this.listening[role] = true;
            return;
        }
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
        this.opening[role] = false;
        this.quiet[role] = false;
        this.listening[role] = false;
        const loose = [];
        this.devices.forEach(function (row) {
            if(equals(row.role, role) && row.connected) loose.push(row);
        });
        for(let i = 0; i < loose.length; i++) {
            loose[i].connected = false;
            // render() paints whatever is still in the bag. An empty bag
            // keeps the old heart rate from coming back on the next connect.
            loose[i].readings = {};
            this.render(loose[i]);
        }
    }
    onRoleLost(role) {
        const row = this.connectedRow(role);
        if(!row) return;
        row.readings = {};
        this.paint(row);
    }
    onName(role, value) {
        if(!exists(value) || equals(value, '--')) return;
        let row = this.pending[role] && this.devices.get(this.pending[role]);
        if(!row || !row.connected) row = this.connectedRow(role);
        if(!row) return;
        row.displayName = value;
        if(row.connected && row.idEl) row.idEl.textContent = value;
        this.rememberName(row);
    }
    onReading(role, data) {
        if(!data) return;
        this.hear(role);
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
        const self = this;
        this.devices.forEach(function (row, key) {
            // A remembered device stays through a new search, heard or not.
            if(!row.connected && !self.isRemembered(row)) gone.push(key);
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
    makeRow(key, channelId, kind) {
        const card = document.createElement('div');
        card.className = 'ant-device-card';
        card.dataset.key = key;
        return {
            key: key,
            card: card,
            channelId: channelId,
            deviceNumber: channelId.deviceNumber,
            role: kind.role,
            label: kind.label,
            use: kind.use,
            connected: false,
            heard: false,
            readings: {},
        };
    }
    showRemembered() {
        const memory = readMemory();
        this.addRemembered(memory.trainer);
        this.addRemembered(memory.heartRate);
        this.addRemembered(memory.powerMeter);
    }
    addRemembered(slot) {
        if(!slot) return;
        const key = slotKey(slot);
        if(this.devices.has(key)) return;
        const kind = kindOf(slot.deviceType);
        if(!kind) return;
        const row = this.makeRow(key, {
            deviceNumber: slot.deviceNumber,
            deviceType: slot.deviceType,
            transmissionType: slot.transmissionType,
        }, kind);
        if(slot.name) row.displayName = slot.name;
        this.devices.set(key, row);
        this.render(row);
        this.placeRemembered(row);
    }
    placeRemembered(row) {
        const list = this.$list;
        let anchor = null;
        const cards = list.children;
        for(let i = 0; i < cards.length; i++) {
            const other = this.devices.get(cards[i].dataset.key);
            if(!other || equals(other.key, row.key)) continue;
            if(other.connected || this.isRemembered(other)) anchor = cards[i];
            else break;
        }
        if(anchor) anchor.after(row.card);
        else list.insertBefore(row.card, list.firstChild);
    }
    openRemembered() {
        this.openSlot('trainer');
        this.openSlot('heartRate');
        this.openSlot('powerMeter');
    }
    openSlot(role) {
        // This channel is already opening or already listening.
        // Pairing again would close it and start over on the same channel.
        if(this.skip[role] || this.opening[role] || this.listening[role]) return;
        const slot = readMemory()[role];
        if(!slot) return;
        const row = this.devices.get(slotKey(slot));
        if(!row || row.connected) return;
        this.opening[role] = true;
        this.quiet[role] = true;
        this.pending[role] = row.key;
        xf.dispatch('ui:ant:device:pair', {
            role: role,
            channelId: row.channelId,
            quiet: true,
        });
    }
    onAutoToggle(row) {
        const memory = readMemory();
        const currentKey = slotKey(memory[row.role]);
        if(equals(currentKey, row.key)) {
            memory[row.role] = null;
            writeMemory(memory);
            this.render(row);
            return;
        }
        const previous = currentKey && this.devices.get(currentKey);
        memory[row.role] = {
            deviceNumber: row.deviceNumber,
            deviceType: row.channelId.deviceType & 0x7F,
            transmissionType: exists(row.channelId.transmissionType) ? row.channelId.transmissionType : 0,
            name: row.displayName || '',
        };
        writeMemory(memory);
        if(previous && !equals(previous.key, row.key)) {
            if(!previous.connected && !previous.heard) this.removeRow(previous);
            else this.render(previous);
        }
        this.render(row);
        if(row.connected) return;
        this.skip[row.role] = false;
        this.quiet[row.role] = false;
        this.listening[row.role] = false;
        this.opening[row.role] = false;
        this.pending[row.role] = row.key;
        xf.dispatch('ui:ant:device:pair', {
            role: row.role,
            channelId: {
                deviceNumber: row.deviceNumber,
                deviceType: row.channelId.deviceType & 0x7F,
                transmissionType: exists(row.channelId.transmissionType) ? row.channelId.transmissionType : 0,
            },
        });
    }
    isRemembered(row) {
        return equals(slotKey(readMemory()[row.role]), row.key);
    }
    rememberChannel(row) {
        if(!this.isRemembered(row)) return;
        const memory = readMemory();
        const slot = memory[row.role];
        if(!slot) return;
        const transmissionType = exists(row.channelId.transmissionType) ? row.channelId.transmissionType : 0;
        if(equals(slot.transmissionType, transmissionType)) return;
        slot.transmissionType = transmissionType;
        memory[row.role] = slot;
        writeMemory(memory);
    }
    rememberName(row) {
        if(!this.isRemembered(row) || !row.displayName) return;
        const memory = readMemory();
        const slot = memory[row.role];
        if(!slot || equals(slot.name, row.displayName)) return;
        slot.name = row.displayName;
        memory[row.role] = slot;
        writeMemory(memory);
    }
    hear(role) {
        if(!this.quiet[role] && !this.listening[role]) return;
        this.quiet[role] = false;
        this.listening[role] = false;
        this.opening[role] = false;
        this.onRoleConnected(role);
    }
    removeRow(row) {
        if(row.card && row.card.parentNode) row.card.parentNode.removeChild(row.card);
        this.devices.delete(row.key);
    }
    autoControl(row) {
        const line = document.createElement('div');
        line.className = 'ant-device-card--auto';
        const label = document.createElement('span');
        label.className = 'ant-device-card--auto--label';
        label.textContent = 'Auto connect';
        const toggle = document.createElement('switch-toggle');
        toggle.className = 'switch-toggle';
        if(this.isRemembered(row)) toggle.classList.add('active');
        const knob = document.createElement('div');
        knob.className = 'toggle';
        toggle.append(knob);
        line.append(label, toggle);
        return line;
    }
    metricsFor(row) {
        if(equals(row.role, 'trainer')) return trainerMetrics;
        if(equals(row.role, 'powerMeter')) return powerMetrics;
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
        const showName = row.displayName && (row.connected || (this.isRemembered(row) && !row.heard));
        id.textContent = showName ? row.displayName : String(row.deviceNumber);
        info.append(kind, id);
        card.append(info);
        row.idEl = id;

        if(!row.connected) {
            card.append(this.autoControl(row));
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
        card.append(this.autoControl(row));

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
