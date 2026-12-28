import { ipcRenderer } from 'electron';

const NAMED = /\b(current-password|new-password|one-time-code|cc-(number|csc))\b/;

/** Fields that were a password field once. "Show password" turns them into ordinary ones. */
const secret = new WeakSet<HTMLInputElement>();
let trusted = false;
let asking = false;

function secretField(event: Event): HTMLInputElement | null {
  // The path starts at the real field, also when that is inside a shadow root.
  const [field] = event.composedPath();
  if (!(field instanceof HTMLInputElement)) return null;
  const dots = getComputedStyle(field).getPropertyValue('-webkit-text-security');
  if (field.type === 'password' || NAMED.test(field.autocomplete) || !/^(none)?$/.test(dots)) {
    secret.add(field);
  }
  return secret.has(field) ? field : null;
}

/** Keeps passwords and card numbers from being typed until the user has said that the site is right. */
export function guardPasswords(): void {
  // The app may know the site already. Nothing is asked, because a page can do this by itself.
  window.addEventListener(
    'focusin',
    (event) => {
      if (trusted || !secretField(event)) return;
      void ipcRenderer.invoke('tile:trusted').then((answer) => {
        trusted ||= answer === true;
      });
    },
    true,
  );
  const stop = (event: Event) => {
    // Whoever types on while the question appears must not hand the rest to the page.
    if (asking) {
      if (event.cancelable) event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    const field = trusted ? null : secretField(event);
    if (!field) return;
    // Lets the user leave the field.
    if (event instanceof KeyboardEvent && (event.key === 'Tab' || event.key === 'Escape')) return;
    if (event.cancelable) event.preventDefault();
    event.stopImmediatePropagation();
    // Only what the user does leads to a question, so that a page cannot nag.
    const asks = ['mousedown', 'keydown', 'beforeinput'].includes(event.type);
    if (!event.isTrusted || !asks) return;
    if (event instanceof KeyboardEvent && (event.metaKey || event.ctrlKey || event.altKey)) return;
    field.blur();
    asking = true;
    void ipcRenderer
      .invoke('tile:ask-password')
      .catch(() => false)
      .then((answer) => {
        asking = false;
        if (answer !== true) return;
        trusted = true;
        field.focus();
      });
  };
  for (const type of [
    'mousedown',
    'keydown',
    'keypress',
    'keyup',
    'beforeinput',
    'paste',
    'drop',
  ]) {
    window.addEventListener(type, stop, true);
  }
}
