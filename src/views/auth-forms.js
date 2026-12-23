import { equals, exists, xf, empty, } from '../functions.js';
import { models } from '../models/models.js';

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

        this.turnstileId = undefined;

        this.subForm('password', '$login', 'login');
        this.subForm('password', '$register', 'register');
        this.subForm('password', '$forgot', 'forgot');
        this.subForm('password', '$reset', 'reset');

        // this.listenForDialogClose(this.el.password.$loginDialog);
        // this.listenForDialogClose(this.el.password.$registerDialog);
        // this.listenForDialogClose(this.el.password.$forgotDialog);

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
        if(equals(action, ':form:dismiss')) {
            for (const value of Object.values(this.el.password.dialog)) {
                value.close();
            }
        }
    }

    openDialog(name) {
        const $dialog = this.el.password.dialog[`$${name}`];
        for (const value of Object.values(this.el.password.dialog)) {
            value.close();
        }
        if(!$dialog.open) {
            $dialog.showModal();
        }
        // if(!exists(models.api.auth.turnstileWidgetId())) {
        //     this.turnstileId = models.api.auth.renderTurnstile($container, action);
        // }
    }

    subForm(group, form, method) {
        const $form = this.el[group][form];

        $form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const formData = new FormData($form);
            if(!exists(models.api.auth.turnstileWidgetId())) {
                this.turnstileId = undefined;
            } else if(!exists(this.turnstileId)) {
                this.turnstileId = models.api.auth.turnstileWidgetId();
            }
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
                models.api.auth.resetTurnstile();
            }

        }, this.signal);
    }
    listenForDialogClose($dialog) {
        $dialog.addEventListener('close', () => {
            this.turnstileId = undefined;
            models.api.auth.removeTurnstile();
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
