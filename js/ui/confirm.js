// @ts-check
/**
 * Shared delete-confirmation dialog (native <dialog id="confirm-dialog"> in index.html).
 * Resolves true when the user confirms. Focus returns to whatever was focused before.
 */

/**
 * @param {{ title: string, message: string, confirmLabel?: string }} opts
 * @returns {Promise<boolean>}
 */
export function confirmAction({ title, message, confirmLabel = 'Delete' }) {
  const dlg = /** @type {HTMLDialogElement} */ (document.getElementById('confirm-dialog'));
  const opener = deepActive();
  /** @type {HTMLElement} */ (dlg.querySelector('[data-title]')).textContent = title;
  /** @type {HTMLElement} */ (dlg.querySelector('[data-message]')).textContent = message;
  const ok = /** @type {HTMLButtonElement} */ (dlg.querySelector('[data-ok]'));
  ok.textContent = confirmLabel;
  dlg.returnValue = '';
  dlg.showModal();
  /** @type {HTMLButtonElement} */ (dlg.querySelector('[data-cancel]')).focus();
  return new Promise((resolve) => {
    dlg.addEventListener(
      'close',
      () => {
        resolve(dlg.returnValue === 'ok');
        if (opener && opener.isConnected) opener.focus();
      },
      { once: true },
    );
  });
}

/** The focused element, looking inside shadow roots. */
export function deepActive() {
  /** @type {Element | null} */
  let el = document.activeElement;
  while (el && el.shadowRoot && el.shadowRoot.activeElement) el = el.shadowRoot.activeElement;
  return /** @type {HTMLElement | null} */ (el);
}
