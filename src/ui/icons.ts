/**
 * AEON icon system: one consistent line-icon family (24 grid, 1.6 stroke,
 * round joins) for navigation, actions and every resource. Inline SVG, so
 * icons inherit colour, scale crisply and look identical on every platform
 * (no emoji fallbacks).
 */
const P: Record<string, string> = {
  // navigation
  relic: 'M7.5 3.5h9l4 5.5-8.5 11.5L3.5 9zM3.5 9h17M9.5 3.5 12 9l2.5-5.5M12 9v11.5M7.5 3.5 9 9M16.5 3.5 15 9',
  build: 'M12 2.8 20 7.4v9.2L12 21.2 4 16.6V7.4zM12 12v9.2M12 12 4 7.4M12 12l8-4.6',
  research: 'M12 12m-1.6 0a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0-3.2 0M12 3c-2.8 0-5 4-5 9s2.2 9 5 9 5-4 5-9-2.2-9-5-9zM3.6 7.5c-1.4 2.4 1.8 6.6 7 9.5s10 3.4 11.4 1M20.4 7.5c1.4 2.4-1.8 6.6-7 9.5',
  automation: 'M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM12 2.5v3M12 18.5v3M21.5 12h-3M5.5 12h-3M18.7 5.3l-2.1 2.1M7.4 16.6l-2.1 2.1M18.7 18.7l-2.1-2.1M7.4 7.4 5.3 5.3',
  expansion: 'M12 21c4.2-3.6 6-7.6 6-11.2A6 6 0 0 0 12 3.8a6 6 0 0 0-6 6C6 13.4 7.8 17.4 12 21zM12 7.5a2.3 2.3 0 1 0 0 4.6 2.3 2.3 0 0 0 0-4.6zM3 14.5c-1 1.6 3.6 3.6 9 3.6s10-2 9-3.6',
  prestige: 'M12 3v4M12 17v4M3 12h4M17 12h4M12 8a4 4 0 1 1-4 4M5.6 5.6l2.2 2.2M16.2 16.2l2.2 2.2M18.4 5.6l-2.2 2.2',
  more: 'M5 5h5v5H5zM14 5h5v5h-5zM5 14h5v5H5zM14 14h5v5h-5z',
  settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4',
  dev: 'm8.5 7-5 5 5 5M15.5 7l5 5-5 5M13.5 4.5l-3 15',
  achievements: 'M7 4h10v4a5 5 0 0 1-10 0zM7 6H4.5a2.5 2.5 0 0 0 3 3.6M17 6h2.5a2.5 2.5 0 0 1-3 3.6M12 13v4M8.5 20.5h7M9.5 17h5',
  stats: 'M4 20h16M7 16v-4M11 16V8M15 16v-6M19 16V5',
  archive: 'M5 4.5h10.5L19 8v11.5H5zM15 4.5V8h4M8.5 12h7M8.5 15.5h7',
  challenges: 'M12 3l2.6 5.3 5.9.9-4.3 4.1 1 5.9L12 16.4l-5.2 2.8 1-5.9-4.3-4.1 5.9-.9z',
  close: 'M6 6l12 12M18 6 6 18',
  // actions
  pulse: 'M13.5 2.5 5 13.5h6l-1.5 8 8.5-11h-6z',
  overdrive: 'M12 21.5c3.8 0 6.5-2.6 6.5-6.3 0-4-3.4-6.4-4.4-10.7-2 1.6-3 3.6-3 5.6-1.2-.7-2-2-2.2-3.4C6.8 8.8 5.5 11.6 5.5 15.2c0 3.7 2.7 6.3 6.5 6.3zM12 21.5c-1.7 0-2.8-1.2-2.8-2.8 0-1.8 1.6-2.8 2.8-4.7 1.2 1.9 2.8 2.9 2.8 4.7 0 1.6-1.1 2.8-2.8 2.8z',
  surge: 'M12 2.5v3M4.4 5.4l2.1 2.1M19.6 5.4l-2.1 2.1M2.5 13h3M18.5 13h3M8 17.5a5 5 0 1 1 8 0c-.8 1-1.2 1.8-1.2 3h-5.6c0-1.2-.4-2-1.2-3zM9.5 22h5',
  timewarp: 'M6.5 3h11M6.5 21h11M7.5 3c0 4.5 4.5 6 4.5 9s-4.5 4.5-4.5 9M16.5 3c0 4.5-4.5 6-4.5 9s4.5 4.5 4.5 9M9.5 18.5h5',
  camera: 'M3.5 7.5h4l1.6-2.5h5.8l1.6 2.5h4v11h-17zM12 10a3.3 3.3 0 1 0 0 6.6A3.3 3.3 0 0 0 12 10z',
  cinema: 'M3 6h18v12H3zM3 9h18M3 15h18M7 6v3M12 6v3M17 6v3M7 15v3M12 15v3M17 15v3',
  focus: 'M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM12 2.5v4M12 17.5v4M2.5 12h4M17.5 12h4',
  fullscreen: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  follow: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7.5v4.5l3 2',
  world: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3.5 9.5h17M3.5 14.5h17M12 3c-2.6 2.6-3.6 5.6-3.6 9s1 6.4 3.6 9M12 3c2.6 2.6 3.6 5.6 3.6 9s-1 6.4-3.6 9',
  advisor: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM15.8 8.2l-2.2 5.4-5.4 2.2 2.2-5.4z',
  chevron: 'm9 6 6 6-6 6',
  home: 'M3.5 11.5 12 4l8.5 7.5M6 9.5V20h4.5v-5.5h3V20H18V9.5',
  star: 'M12 3.5l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z',
  search: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.3 15.3 20.5 20.5',
  up: 'm6 15 6-6 6 6',
  map: 'M3.5 6.5 9 4l6 2.5L20.5 4v13.5L15 20l-6-2.5L3.5 20zM9 4v13.5M15 6.5V20',
  recent: 'M4 12a8 8 0 1 0 2.4-5.7M4 4v4h4M12 8v4.5l3 1.8',
  spark: 'M12 3v5M12 16v5M3 12h5M16 12h5M6 6l3 3M15 15l3 3M18 6l-3 3M9 15l-3 3',
  info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v6M12 7.5v.5',
  check: 'm5 12.5 4.5 4.5L19 7.5',
  lock: 'M6 11h12v9.5H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  play: 'M7 4.5v15l12-7.5z',
  pause: 'M7 5h3.5v14H7zM13.5 5H17v14h-3.5z',
  fleet: 'M3 13.5 9 9l2 2.5-6 4zM10 7.5l6-4.5 2 2.5-6 4.5zM13 16l6-4.5 2 2.5-6 4.5zM8.5 14.5l4 3.5',
  shield: 'M12 3 19.5 6v5.5c0 4.6-3.2 8-7.5 9.5-4.3-1.5-7.5-4.9-7.5-9.5V6z',
  skip: 'M5 5v14l9-7zM16 5v14M19 5v14',
  eye: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  hide: 'M3 3l18 18M10.6 6c.5-.1.9-.1 1.4-.1C18 5.9 21.5 12 21.5 12a17 17 0 0 1-3 3.6M6.3 7.4C3.9 9.1 2.5 12 2.5 12S6 18.5 12 18.5c1.6 0 3-.4 4.2-1',
  chart: 'M4 4v16h16M7.5 14.5l3.5-4 3 2.5 5-6',
  target: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9zM12 11.2a.8.8 0 1 0 0 1.6.8.8 0 0 0 0-1.6z',
  chronicle: 'M6 3.5h12v17l-6-3.5-6 3.5z',
  sound: 'M4 9.5h3.5L12 5.5v13l-4.5-4H4zM15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11',
  mute: 'M4 9.5h3.5L12 5.5v13l-4.5-4H4zM16 9.5l5 5M21 9.5l-5 5',
};

/** resource glyphs: small, distinct silhouettes (drawn in the resource colour) */
const R: Record<string, string> = {
  energy: 'M13.5 2.5 5 13.5h6l-1.5 8 8.5-11h-6z',
  matter: 'M12 3 20 12 12 21 4 12zM12 3v18M4 12h16',
  data: 'M4 6.5h16v11H4zM7.5 10h2M7.5 14h5M14 10h2.5',
  metal: 'M3.5 15.5 8 8h8l4.5 7.5zM8 8l4 7.5L16 8',
  silicon: 'M12 3l7.8 4.5v9L12 21l-7.8-4.5v-9zM12 8.2l3.3 1.9v3.8L12 15.8l-3.3-1.9v-3.8z',
  crystal: 'M12 2.5 17 9l-5 12.5L7 9zM7 9h10M12 2.5 10 9l2 12.5L14 9z',
  compute: 'M7 7h10v10H7zM10 10h4v4h-4zM9.5 3v4M14.5 3v4M9.5 17v4M14.5 17v4M3 9.5h4M3 14.5h4M17 9.5h4M17 14.5h4',
  nano: 'M6 6a2 2 0 1 0 0 .1M18 6a2 2 0 1 0 0 .1M12 18a2 2 0 1 0 0 .1M7.5 7.5l3.4 8.6M16.5 7.5l-3.4 8.6M8 6h8',
  rare: 'M12 3l2.3 6.7H21l-5.4 4 2 6.8L12 16.4l-5.6 4.1 2-6.8-5.4-4h6.7z',
  plasma: 'M12 3c1 3 4.5 4.5 4.5 9a4.5 4.5 0 0 1-9 0c0-2.2 1.2-3.3 2-4.6.3 1.6 1.2 2.4 2 2.6C11 7.8 11.4 5.2 12 3z',
  fusion: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M18.7 5.3l-1.8 1.8M7.1 16.9l-1.8 1.8',
  population: 'M12 4a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM5.5 20c0-3.6 2.9-6.5 6.5-6.5s6.5 2.9 6.5 6.5M4.5 11.5a2.2 2.2 0 1 0 0-.1M19.5 11.5a2.2 2.2 0 1 0 0-.1',
  orbital: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM2.5 15c-.8 1.8 3.5 3 9.5 1.5S22.3 10.8 21.5 9',
  helium3: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM9 9v6M9 12h4M13 9v6M15.5 9.5h1.8l-1.2 1.6c1.2 0 1.6.7 1.6 1.4s-.6 1.4-1.6 1.4h-.8',
  ships: 'M12 2.5c2.5 3 3.5 6.5 3.5 10.5l2.5 3v3l-3.5-1.5h-5L6 19v-3l2.5-3c0-4 1-7.5 3.5-10.5zM12 8.5v3',
  exotic: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 3c-3 3-3 15 0 18M12 3c3 3 3 15 0 18M3 12c3-3 15-3 18 0',
  trade: 'M7 8h12l-3-3M17 16H5l3 3',
  colonies: 'M3.5 20h17M5.5 20v-6l3.5-3 3.5 3v6M12.5 20v-9.5l3.5-3 3.5 3V20M9 4v3.5',
  stellar: 'M12 6.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM12 1.5v2.5M12 20v2.5M1.5 12H4M20 12h2.5M4.6 4.6l1.8 1.8M17.6 17.6l1.8 1.8M19.4 4.6l-1.8 1.8M6.4 17.6l-1.8 1.8',
  dark: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM16.5 8.5a6 6 0 0 1-8 8',
  antimatter: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM7.5 12h9',
  qubits: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 3v18M12 12l5-3.5M3 12c3 2 15 2 18 0',
  gravity: 'M12 10.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zM12 7a5 5 0 1 0 5 5M12 3a9 9 0 1 0 9 9',
  temporal: 'M6.5 3h11M6.5 21h11M7.5 3c0 4.5 4.5 6 4.5 9s-4.5 4.5-4.5 9M16.5 3c0 4.5-4.5 6-4.5 9s4.5 4.5 4.5 9',
  fragments: 'M4 9 9.5 3.5 14 6l-2.5 6zM13 14.5l7.5-3.5-1.5 7.5zM5 14.5l5 2.5-3 4.5z',
  void: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9z',
  essence: 'M12 2.5v19M2.5 12h19M5.3 5.3l13.4 13.4M18.7 5.3 5.3 18.7M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  seeds: 'M12 21c-4.5-3-6.5-6.5-6.5-10A6.5 6.5 0 0 1 12 4.5 6.5 6.5 0 0 1 18.5 11c0 3.5-2 7-6.5 10zM12 9a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  reality: 'M12 2.5 21.5 12 12 21.5 2.5 12zM12 7l5 5-5 5-5-5z',
  existence: 'M6.5 8.5C3.5 8.5 3 12 3 12s.5 3.5 3.5 3.5S12 12 12 12s2.5-3.5 5.5-3.5S21 12 21 12s-.5 3.5-3.5 3.5S12 12 12 12 9.5 8.5 6.5 8.5z',
  echoes: 'M4 12a8 8 0 1 0 2.3-5.7M4 4v4h4M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z',
  sparks: 'M12 2.5 13.8 10 21.5 12l-7.7 2L12 21.5 10.2 14 2.5 12l7.7-2z',
  cores: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 3v5M12 16v5',
  shards: 'M12 2.5 18 9.5 12 21.5 6 9.5zM6 9.5h12',
  ip: 'M6.5 8.5C3.5 8.5 3 12 3 12s.5 3.5 3.5 3.5S12 12 12 12s2.5-3.5 5.5-3.5S21 12 21 12s-.5 3.5-3.5 3.5S12 12 12 12 9.5 8.5 6.5 8.5zM12 3v2M12 19v2',
};

const NS = 'http://www.w3.org/2000/svg';

function svg(d: string, size: number, cls: string): SVGSVGElement {
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('width', String(size));
  s.setAttribute('height', String(size));
  s.setAttribute('fill', 'none');
  s.setAttribute('stroke', 'currentColor');
  s.setAttribute('stroke-width', '1.6');
  s.setAttribute('stroke-linecap', 'round');
  s.setAttribute('stroke-linejoin', 'round');
  s.setAttribute('aria-hidden', 'true');
  s.setAttribute('class', `ico ${cls}`);
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', d);
  s.append(p);
  return s;
}

/** UI icon by name (falls back to the generic "info" glyph) */
export function ico(name: string, size = 20): SVGSVGElement {
  return svg(P[name] ?? P.info!, size, `i-${name}`);
}

/** resource glyph in the resource's colour */
export function resGlyph(id: string, size = 16, color?: string): SVGSVGElement {
  const s = svg(R[id] ?? P.info!, size, `r-${id}`);
  if (color) s.style.color = color;
  return s;
}

export function hasIcon(name: string): boolean { return !!P[name]; }
export const ICON_NAMES = Object.keys(P);
export const RES_GLYPHS = Object.keys(R);
