const source = {
  layers: '<path d="m12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5"/>',
  eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  hidden: '<path d="M3 3l18 18M10 5q7-1 12 7l-3 4M6 6l-4 6q6 10 15 6M10 10a3 3 0 0 0 4 4"/>',
  palette:
    '<circle cx="12" cy="8" r="5.6"/><circle cx="7.5" cy="15.5" r="5.6"/><circle cx="16.5" cy="15.5" r="5.6"/>',
  search: '<circle cx="10" cy="10" r="6.8"/><path d="m15 15 6 6"/>',
  arrow: '<path d="M20 12H4m7-7-7 7 7 7"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  previous: '<path d="M5 5v14"/><path d="m18 5-9 7 9 7z" fill="currentColor" stroke-width="1"/>',
  next: '<path d="M19 5v14"/><path d="m6 5 9 7-9 7z" fill="currentColor" stroke-width="1"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  drive:
    '<g transform="rotate(32 12 12)"><path d="M5 3h14v9h-5l-2-2-2 2H5ZM5 6h14m-9 7-1 5m5-5 1 5"/><circle cx="12" cy="18.5" r="3"/></g>',
  list: '<path d="M8 5h13M8 12h13M8 19h13M3 5h.3M3 12h.3M3 19h.3"/>',
  save: '<path d="M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>',
  full: '<path d="M3 9V4a1 1 0 0 1 1-1h5m6 0h5a1 1 0 0 1 1 1v5m0 6v5a1 1 0 0 1-1 1h-5m-6 0H4a1 1 0 0 1-1-1v-5"/>',
  exit: '<path d="M9 3v6H3m12-6v6h6M3 15h6v6m6 0v-6h6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  fit: '<path d="M3 8V5a2 2 0 0 1 2-2h3M16 3h3a2 2 0 0 1 2 2v3M3 16v3a2 2 0 0 0 2 2h3m8 0h3a2 2 0 0 0 2-2v-3"/><circle cx="12" cy="12" r="4"/>',
  tag: '<path d="M3 4a1 1 0 0 1 1-1h8l9 9a1.8 1.8 0 0 1 0 2.5L14.5 21a1.8 1.8 0 0 1-2.5 0l-9-9Z"/><circle cx="8" cy="8" r="1.5"/>',
  info: '<circle cx="12" cy="12" r="9.5"/><path d="M12 11v5m0-9v.3"/>',
  play: '<path d="M6.5 4.5q0-2 2-1l12 7.3q1.6 1.2 0 2.4l-12 7.3q-2 1-2-1Z" stroke="none" fill="currentColor"/>',
  pause: '<path d="M8 5v14M16 5v14" stroke-width="4"/>',
  reset: '<path d="M3 11a9 9 0 1 1 2.1 7M3 5v6h6"/>',
  x: '<path d="M6 6l12 12M6 18 18 6"/>',
  cube: '<path d="m12 2 9 5v10l-9 5-9-5V7Zm9 5-9 5-9-5m9 5v10"/>',
  wiring:
    '<path d="M5 3v6m4-6v6M3 9h8v2a4 4 0 0 1-8 0zM7 15v2a4 4 0 0 0 8 0V7a3 3 0 0 1 6 0v5m-2 0h4v5h-4z"/>',
};

const icons = {
  ...source,
  controls:
    '<path d="M3 6h5m4 0h9M3 12h10m4 0h4M3 18h3m4 0h11"/><circle cx="10" cy="6" r="2"/><circle cx="15" cy="12" r="2"/><circle cx="8" cy="18" r="2"/>',
  globe:
    '<circle cx="12" cy="12" r="9.5"/><ellipse cx="12" cy="12" rx="4" ry="9.5"/><path d="M2.5 12h19M4.6 6.2q7.4 3.2 14.8 0M4.6 17.8q7.4-3.2 14.8 0"/>',
  links:
    '<circle cx="5" cy="16.5" r="2.6"/><circle cx="11" cy="5" r="2.6"/><circle cx="19" cy="14" r="2.6"/><path d="m6.2 14.2 3.6-6.9m3-0.3 4.4 5m-.8 2.5-8.8 1.6"/>',
  route:
    '<circle cx="5" cy="18.5" r="2.4"/><path d="M7.5 18.5H18a3.3 3.3 0 0 0 0-6.6H6a3.3 3.3 0 0 1 0-6.6h14m-3.2-3.1L20 5.3l-3.2 3.1"/>',
  orbit:
    '<circle cx="12" cy="12" r="4"/><ellipse cx="12" cy="12" rx="12" ry="5.6" transform="rotate(-38 12 12)"/><circle cx="17.5" cy="4.3" r="1.8" fill="currentColor"/>',
  satellite:
    '<g transform="rotate(-42 12 12)"><rect x="8" y="7" width="8" height="10" rx="1"/><path d="M8 12H6m12 0h-2M1 8h5v8H1zM18 8h5v8h-5zM10 19q2 2 4 0M12 17v2"/></g>',
  signal:
    '<path d="M8 5a8 8 0 0 0 0 14m8-14a8 8 0 0 1 0 14M5.5 2a11 11 0 0 0 0 20m13-20a11 11 0 0 1 0 20"/><circle cx="12" cy="12" r="2"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
  left: '<path d="m14 6-6 6 6 6"/>',
  right: '<path d="m10 6 6 6-6 6"/>',
  follow:
    '<circle cx="12" cy="12" r="7"/><path d="M12 2v5m0 10v5M2 12h5m10 0h5"/><circle cx="12" cy="12" r="1"/>',
  swap: '<path d="m4 8 4-4 4 4m-4-4v15m4-3 4 4 4-4m-4 4V5"/>',
  question: '<circle cx="12" cy="12" r="9.5"/><path d="M9 9a3 3 0 1 1 4 2.8c-1 .4-1 1.4-1 1.7M12 16.8v.1"/>',
} as const;
export type Icon = keyof typeof icons;
export function icon(name: Icon, size = 18) {
  return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">${icons[name]}</svg>`;
}
