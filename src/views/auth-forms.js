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
                    this.clearNote(this.el.password.$deleteMsg);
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
        if(equals(action, ':password:reset-ok')) {
            this.openDialog('login');
            this.showNote(
                this.el.password.$loginMsg,
                'Password updated. You can log in now.',
                'success',
            );
            return;
        }
        if(equals(action, ':account:delete')) {
            this.clearNote(this.el.password.$deleteMsg);
            this.openDialog('delete');
            return;
        }
        if(equals(action, ':password:delete-mismatch')) {
            this.showNote(this.el.password.$deleteMsg, 'That password does not match.', 'fail');
            return;
        }
        if(equals(action, ':password:delete-limited')) {
            this.showNote(
                this.el.password.$deleteMsg,
                'Too many attempts. Wait a few minutes and try again.',
                'fail',
            );
            return;
        }
        if(equals(action, ':password:deleted')) {
            this.closeDialogs();
            return;
        }
        if(equals(action, ':password:login-unverified')) {
            this.showNote(this.el.password.$loginMsg, 'Confirm your email, then log in.', 'fail');
            return;
        }
        if(equals(action, ':password:verify-ok')) {
            this.openDialog('login');
            this.showNote(
                this.el.password.$loginMsg,
                'Email confirmed. You can log in now.',
                'success',
            );
            return;
        }
        if(equals(action, ':password:verify-fail')) {
            this.openDialog('login');
            this.showNote(
                this.el.password.$loginMsg,
                'This confirmation link is invalid, expired, or already used.',
                'fail',
            );
            return;
        }
        if(equals(action, ':password:verify-sent')) {
            this.showNote(
                this.el.password.$registerMsg,
                'Check your inbox and open the link promptly, then log in.',
                'success',
            );
            return;
        }
        if(equals(action, ':forgot:loading')) {
            this.showNote(this.el.password.$forgotMsg, 'Sending reset request ...', 'loading');
            return;
        }
        if(equals(action, ':forgot:success')) {
            this.showNote(
                this.el.password.$forgotMsg,
                'An email with a password reset link has been sent to your email!',
                'success',
            );
            return;
        }
        if(equals(action, ':forgot:fail')) {
            this.showNote(
                this.el.password.$forgotMsg,
                'Something went wrong while sending a password reset email!',
                'fail',
            );
            return;
        }
        if(equals(action, ':password:policy')) {
            this.showNote(this.openNote(), 'Use 8 to 64 characters.', 'fail');
            return;
        }
        if(equals(action, ':email:invalid')) {
            this.showNote(this.openNote(), 'Enter a valid email address.', 'fail');
            return;
        }
        if(equals(action, ':too-many-attempts')) {
            this.showNote(
                this.openNote(),
                'Too many attempts. Wait a few minutes and try again.',
                'fail',
            );
            return;
        }
        if(equals(action, ':error')) {
            const $delete = this.el.password.dialog.$delete;
            if(exists($delete) && $delete.open) {
                this.showNote(
                    this.el.password.$deleteMsg,
                    'Could not delete the profile. Try again.',
                    'fail',
                );
                return;
            }
            this.showNote(this.openNote(), 'Wrong credentials or Authentication error.', 'fail');
            return;
        }
        if(equals(action, ':no-api')) {
            this.showNote(
                this.openNote(),
                'No internet connection or the API service is currently offline.',
                'fail',
            );
            return;
        }
        if(equals(action, ':password:profile')) {
            this.clearNote(this.el.password.$loginMsg);
            this.closeDialogs();
            return;
        }
        if(equals(action, ':password:logout')) {
            this.clearNote(this.el.password.$loginMsg);
            return;
        }
        if(equals(action, ':form:dismiss')) {
            this.closeDialogs();
            return;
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
    openNote() {
        const notes = [
            [this.el.password.dialog.$login, this.el.password.$loginMsg],
            [this.el.password.dialog.$register, this.el.password.$registerMsg],
            [this.el.password.dialog.$forgot, this.el.password.$forgotMsg],
            [this.el.password.dialog.$reset, this.el.password.$resetMsg],
            [this.el.password.dialog.$delete, this.el.password.$deleteMsg],
        ];
        for(const [$dialog, $msg] of notes) {
            if(exists($dialog) && $dialog.open) {
                return $msg;
            }
        }
    }
    showNote($msg, text, kind) {
        if(!exists($msg)) {
            return;
        }
        $msg.textContent = text;
        $msg.classList.remove('success');
        $msg.classList.remove('fail');
        $msg.classList.remove('loading');
        $msg.classList.add(kind);
    }
    clearNote($msg) {
        if(!exists($msg)) {
            return;
        }
        $msg.textContent = '';
        $msg.classList.remove('success');
        $msg.classList.remove('fail');
        $msg.classList.remove('loading');
    }
    showTurnstileWait(method) {
        this.showNote(
            this.messageFor(method),
            'Wait for the check to finish, then try again.',
            'fail',
        );
    }
    clearTurnstileWait(method) {
        this.clearNote(this.messageFor(method));
    }
}

customElements.define('auth-forms', AuthForms);
