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

                dialog: {
                    $register: self.querySelector('#dialog--form--register'),
                    $login: self.querySelector('#dialog--form--login'),
                    $forgot: self.querySelector('#dialog--form--forgot'),
                    $reset: self.querySelector('#dialog--form--reset'),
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

        for (const value of Object.values(this.el.password.dialog)) {
            value.addEventListener('close', () => {
                this.removeTurnstile();
            }, this.signal);
        }

        xf.sub('action:auth', self.onAction.bind(this));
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
        if(equals(action, ':password:profile') || equals(action, ':form:dismiss')) {
            this.closeDialogs();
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
