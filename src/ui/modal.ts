import { h } from './dom';

export interface ModalButton {
  label: string;
  cls?: string;
  value: string;
}

/** Shows a modal and resolves with the chosen button value ('' on dismiss). */
export function modal(title: string, body: (Node | string)[], buttons: ModalButton[] = [{ label: 'OK', cls: 'primary', value: 'ok' }], opts: { dismissable?: boolean; ref?: (close: (v: string) => void) => void } = {}): Promise<string> {
  return new Promise((resolve) => {
    const back = h('div', { class: 'modal-back', role: 'dialog', 'aria-modal': 'true', 'aria-label': title });
    const close = (v: string) => {
      back.remove();
      document.removeEventListener('keydown', onKey);
      resolve(v);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && opts.dismissable !== false) close('');
    };
    document.addEventListener('keydown', onKey);
    opts.ref?.(close);
    const box = h('div', { class: 'modal' }, h('h2', null, title), ...body,
      h('div', { class: 'actions-row' }, ...buttons.map((b) => h('button', { class: `btn ${b.cls ?? ''}`, onclick: () => close(b.value) }, b.label))));
    back.append(box);
    back.addEventListener('click', (e) => {
      if (e.target === back && opts.dismissable !== false) close('');
    });
    document.body.append(back);
    (box.querySelector('.btn.primary, .btn.gold, .btn') as HTMLButtonElement | null)?.focus();
  });
}

export async function confirmModal(title: string, body: (Node | string)[], okLabel = 'Bestätigen', danger = false): Promise<boolean> {
  const v = await modal(title, body, [
    { label: 'Abbrechen', cls: 'ghost', value: '' },
    { label: okLabel, cls: danger ? 'danger' : 'gold', value: 'ok' },
  ]);
  return v === 'ok';
}
