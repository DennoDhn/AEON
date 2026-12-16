import { Big, formatBig, type BigLike, type Notation } from '../core/bignum';
import { resGlyph } from './icons';
import { RES_BY_ID } from '../content/resources';

type Child = Node | string | number | null | undefined | false;
type Props = Record<string, unknown> & { class?: string; style?: string };

/** Tiny hyperscript helper. on* props become listeners. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props?: Props | null, ...children: (Child | Child[])[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
      else if (k === 'class') el.className = String(v);
      else if (k === 'style') el.setAttribute('style', String(v));
      else if (k === 'html') el.innerHTML = String(v);
      else if (k in el && typeof v !== 'string') (el as unknown as Record<string, unknown>)[k] = v;
      else el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export const settings = {
  notation: 'compact' as Notation,
};

export function fmt(v: BigLike, digits = 2): string {
  return formatBig(v, settings.notation, digits);
}

export function fmtRate(v: Big): string {
  const s = fmt(v.abs());
  return `${v.isNeg() ? '−' : '+'}${s}/s`;
}

export function fmtTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '∞';
  if (sec < 1) return '<1 s';
  if (sec < 60) return `${Math.floor(sec)} s`;
  if (sec < 3600) return `${Math.floor(sec / 60)} min ${Math.floor(sec % 60)} s`;
  if (sec < 86400) return `${Math.floor(sec / 3600)} h ${Math.floor((sec % 3600) / 60)} min`;
  if (sec < 86400 * 365) return `${Math.floor(sec / 86400)} d ${Math.floor((sec % 86400) / 3600)} h`;
  const years = sec / 86400 / 365;
  if (years > 1000) return '> 1000 Jahre';
  return `${years.toFixed(1)} Jahre`;
}

export function resIcon(id: string): string {
  return RES_BY_ID[id]?.icon ?? '?';
}
export function resName(id: string): string {
  return RES_BY_ID[id]?.name ?? id;
}
export function resColor(id: string): string {
  return RES_BY_ID[id]?.color ?? '#fff';
}

/** Cost chips; marks unaffordable entries and estimates time to afford. */
export function costChips(cost: Record<string, Big>, have: Record<string, Big>, rates?: Record<string, Big>): HTMLElement[] {
  return Object.entries(cost).map(([r, c]) => {
    const ok = (have[r] ?? Big.ZERO).gte(c);
    let tip = '';
    if (!ok && rates) {
      const rate = rates[r];
      if (rate && rate.gt(0)) tip = ` (${fmtTime(c.sub(have[r] ?? Big.ZERO).div(rate).toNumber())})`;
    }
    return h('span', { class: `cost ${ok ? 'ok' : 'no'}`, title: resName(r) }, h('span', { class: 'cg', style: `color:${resColor(r)}` }, resGlyph(r, 13)), fmt(c), tip ? h('span', { class: 'muted tiny' }, tip) : null);
  });
}

export function toggle(on: boolean, onChange: (v: boolean) => void, title = ''): HTMLButtonElement {
  const b = h('button', { class: `toggle${on ? ' on' : ''}`, title, 'aria-pressed': String(on) });
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    const v = !b.classList.contains('on');
    b.classList.toggle('on', v);
    b.setAttribute('aria-pressed', String(v));
    onChange(v);
  });
  return b;
}

export function seg<T extends string | number>(options: [T, string][], value: T, onChange: (v: T) => void): HTMLElement {
  const wrap = h('div', { class: 'seg' });
  for (const [v, label] of options) {
    const b = h('button', { class: v === value ? 'on' : '' }, label);
    b.addEventListener('click', () => {
      wrap.querySelectorAll('button').forEach((x) => x.classList.remove('on'));
      b.classList.add('on');
      onChange(v);
    });
    wrap.append(b);
  }
  return wrap;
}

export function progress(frac: number, cls = ''): HTMLElement {
  return h('div', { class: `progress ${cls}` }, h('i', { style: `width:${Math.max(0, Math.min(100, frac * 100)).toFixed(1)}%` }));
}

export function setProgress(el: HTMLElement, frac: number): void {
  const i = el.querySelector('i');
  if (i) i.style.width = `${Math.max(0, Math.min(100, frac * 100)).toFixed(1)}%`;
}

/** Set text only when it changed (avoids layout thrash). */
export function setText(el: Element, t: string): void {
  if (el.textContent !== t) el.textContent = t;
}
