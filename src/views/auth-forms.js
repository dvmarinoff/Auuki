import { equals, exists, xf, empty, } from '../functions.js';
import { models } from '../models/models.js';
import auth from '../models/auth.js';

let turnstileScriptStarted = false;

function loadTurnstileScript() {
    if(turnstileScriptStarted || ('turnstile' in window)) {
        return;
    }
    turnstileScriptStarted = true;
    console.log(`:turnstile :load`);

    const script = document.createElement('script');
    script.src = `https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit`;
    script.async = true;
    script.defer = true;
    script.onload = function() {
        console.log(`:turnstile :onload`);
    };
    document.head.appendChild(script);
}

class AuthForms extends HTMLElement {
    constructor() {
        super();
    }
    connectedCallback() {
        const self = this;
        this.abortController = new AbortController();
        this.signal = { signal: self.abortController.signal };

        this.el = {
            password: {
                $register: self.querySelector('#form--register'),
                $login: self.querySelector('#form--login'),
                $forgot: self.querySelector('#form--forgot'),
                $reset: self.querySelector('#form--reset'),
                $delete: self.querySelector('#form--delete'),

                dialog: {
                    $register: self.querySelector('#dialog--form--register'),
                    $login: self.querySelector('#dialog--form--login'),
                    $forgot: self.querySelector('#dialog--form--forgot'),
                    $reset: self.querySelector('#dialog--form--reset'),
                    $delete: self.querySelector('#dialog--form--delete'),
                },
                turnstile: {
                    $login: self.querySelector('#cf-turnstile--login'),
                    $register: self.querySelector('#cf-turnstile--register'),
                    $forgot: self.querySelector('#cf-turnstile--forgot'),
                },
                $registerMsg: self.querySelector('#register--msg'),
                $loginMsg: self.querySelector('#login--msg'),
                $forgotMsg: self.querySelector('#forgot--msg'),
                $resetMsg: self.querySelector('#reset--msg'),
                $deleteMsg: self.querySelector('#delete--msg'),
            },
            $pwds: document.querySelectorAll('input[type="password"]'),
        };

        this.model = auth;
        this.turnstileId = undefined;
        loadTurnstileScript();

        this.subForm('password', '$login', 'login');
        this.subForm('password', '$register', 'register');
        this.subForm('password', '$forgot', 'forgot');
        this.subForm('password', '$reset', 'reset');
        this.subForm('password', '$delete', 'deleteAccount');

        for (const value of Object.values(this.el.password.dialog)) {
            value.addEventListener('close', () => {
                this.removeTurnstile();
                if(equals(value.id, 'dialog--form--delete')) {
                    this.el.password.$delete.reset();
                    this.clearDeleteNote();
                }
            }, this.signal);
        }

        xf.sub('action:auth', self.onAction.bind(this), this.signal);
    }
    disconnectedCallback() {
        this.abortController.abort();
    }

    onAction(action) {
        console.log(action);

        if(equals(action, ':password:login')) {
            this.openDialog('login');
            return;
        }
        if(equals(action, ':password:register')) {
            this.openDialog('register');
            return;
        }
        if(equals(action, ':password:forgot')) {
            this.openDialog('forgot');
            return;
        }
        if(equals(action, ':password:reset')) {
            return;
        }
        if(equals(action, ':account:delete')) {
            this.clearDeleteNote();
            this.openDialog('delete');
            return;
        }
        if(equals(action, ':password:delete-mismatch')) {
            this.showDeleteNote('That password does not match.');
            return;
        }
        if(equals(action, ':password:delete-limited')) {
            this.showDeleteNote('Too many attempts. Wait a few minutes and try again.');
            return;
        }
        if(equals(action, ':password:deleted')) {
            this.closeDialogs();
            return;
        }
        if(equals(action, ':error')) {
            const $dialog = this.el.password.dialog.$delete;
            if(exists($dialog) && $dialog.open) {
                this.showDeleteNote('Could not delete the profile. Try again.');
            }
            return;
        }
        if(equals(action, ':password:profile') || equals(action, ':form:dismiss')) {
            this.closeDialogs();
        }

        if(equals(action, ':account:logout')) {
            this.model.logout();
        }
    }

    closeDialogs() {
        for (const value of Object.values(this.el.password.dialog)) {
            value.close();
        }
    }

    openDialog(name) {
        const $dialog = this.el.password.dialog[`$${name}`];
        this.closeDialogs();
        if(!$dialog.open) {
            $dialog.showModal();
        }

        this.removeTurnstile();
        // Delete confirms the current password. It does not use a Turnstile check.
        if(equals(name, 'delete')) {
            return;
        }
        if('turnstile' in window) {
            this.turnstileId = window.turnstile.render(`#cf-turnstile--${name}`, {
                sitekey: this.model.turnstileSiteKey(),
            });
        } else {
            console.warn(`:auth-forms :turnstile not in window`);
        }
    }

    removeTurnstile() {
        if(('turnstile' in window) && exists(this.turnstileId)) {
            console.log(`:turnstile :remove ${this.turnstileId}`);
            window.turnstile.remove(this.turnstileId);
        }
        this.turnstileId = undefined;
    }

    resetTurnstile() {
        if(('turnstile' in window) && exists(this.turnstileId)) {
            console.log(`:turnstile :reset ${this.turnstileId}`);
            window.turnstile.reset(this.turnstileId);
        }
    }

    subForm(group, form, method) {
        const $form = this.el[group][form];

        $form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const formData = new FormData($form);
            if(!equals(method, 'deleteAccount')) {
                let cfTurnstileResponse;
                if(('turnstile' in window) && exists(this.turnstileId)) {
                    cfTurnstileResponse = window.turnstile.getResponse(this.turnstileId);
                }
                if(!exists(cfTurnstileResponse) || empty(cfTurnstileResponse)) {
                    this.showTurnstileWait(method);
                    return;
                }
                this.clearTurnstileWait(method);
                formData.append('cf-turnstile-response', cfTurnstileResponse);
            }
            const data = Object.fromEntries(formData);

            await models.api.auth[method]({data,});
            $form.reset();

            const $dialog = $form.closest('dialog');
            if(exists($dialog) && $dialog.open) {
                this.resetTurnstile();
            }

        }, this.signal);
    }
    messageFor(method) {
        if(equals(method, 'login')) {
            return this.el.password.$loginMsg;
        }
        if(equals(method, 'register')) {
            return this.el.password.$registerMsg;
        }
        if(equals(method, 'forgot')) {
            return this.el.password.$forgotMsg;
        }
        if(equals(method, 'deleteAccount')) {
            return this.el.password.$deleteMsg;
        }
    }
    showDeleteNote(text) {
        const $msg = this.el.password.$deleteMsg;
        if(!exists($msg)) {
            return;
        }
        $msg.textContent = text;
        $msg.classList.remove('success');
        $msg.classList.remove('loading');
        $msg.classList.add('fail');
    }
    clearDeleteNote() {
        const $msg = this.el.password.$deleteMsg;
        if(!exists($msg)) {
            return;
        }
        $msg.textContent = '';
        $msg.classList.remove('fail');
        $msg.classList.remove('success');
        $msg.classList.remove('loading');
    }
    showTurnstileWait(method) {
        const $msg = this.messageFor(method);
        if(!exists($msg)) {
            return;
        }
        $msg.textContent = 'Wait for the check to finish, then try again.';
        $msg.classList.remove('success');
        $msg.classList.remove('loading');
        $msg.classList.add('fail');
    }
    clearTurnstileWait(method) {
        const $msg = this.messageFor(method);
        if(!exists($msg)) {
            return;
        }
        $msg.textContent = '';
        $msg.classList.remove('fail');
    }
}

customElements.define('auth-forms', AuthForms);
