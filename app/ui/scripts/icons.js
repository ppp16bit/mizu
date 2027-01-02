const symbols = {
  hoje: '<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',
  agenda:
    '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18"/><path class="mark" d="M8 15h2"/>',
  progresso:
    '<g stroke-width="2.4"><path d="M4 19v-6"/><path d="M9 19V5"/><path d="M15 19V9"/><path d="M20 19V3"/></g>',
  ajustes:
    '<path d="m10 3 .6-1h2.8l.8 2.3 2.2.9 2.2-1 2 2-1 2.3.9 2.1 2.3.8v2.8l-2.3.8-.9 2.1 1 2.2-2 2-2.2-1-2.2.9-.8 2.3h-2.8l-.8-2.3-2.2-.9-2.2 1-2-2 1-2.2-.9-2.1-2.3-.8v-2.8l2.3-.8.9-2.1-1-2.3 2-2 2.2 1 2.2-.9Z" transform="translate(1 .2) scale(.92)"/><circle cx="12" cy="12" r="3.5"/>',
  later:
    '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M8 14h8m-3-3 3 3-3 3"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/>',
  plus: '<path d="M5 12h14M12 5v14"/>',
  pencil:
    '<path d="M4 20l1-4.5L16.5 4a2.1 2.1 0 0 1 3 0l.5.5a2.1 2.1 0 0 1 0 3L8.5 19Zm10.5-13.5 3.5 3.5"/>',
  picture:
    '<path d="M20 11.5V18a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3h6.5M18.5 2.5v6m-3-3h6M3.5 18l4.8-4.8a2 2 0 0 1 2.8 0L18.5 20.5"/><circle cx="14.5" cy="12" r="1.2"/>',
  page: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Zm0 0v5h5M9 13h6m-6 4h4"/>',
  expand: '<path d="M14 4h6v6M20 4l-7 7M10 20H4v-6m0 6 7-7"/>',
  minus: '<path d="M5 12h14"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  check: '<path d="m4 12 5 5L20 6" stroke-width="2.5"/>',
  right: '<path d="m9 6 6 6-6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  system: '<rect x="3" y="4" width="18" height="13" rx="2.5"/><path d="M9 21h6"/>',
  left: '<path d="m15 6-6 6 6 6"/>',
  arrow: '<path d="M5 19 19 5m-12 0h12v12"/>',
  drop: '<path d="M12 2c-2 4-8 9-8 12a8 8 0 1 0 16 0c0-3-6-8-8-12Z"/><path d="M8 15q0 2 2 3"/>',
  tasks: '<rect x="3" y="3" width="18" height="18" rx="5"/><path d="m7 12 3 3 7-7"/>',
  crop: '<path d="M7 2v12a3 3 0 0 0 3 3h12M2 7h12a3 3 0 0 1 3 3v12"/>',
  focus:
    '<circle cx="12" cy="12" r="3"/><path d="M3 8V6a3 3 0 0 1 3-3h2m8 0h2a3 3 0 0 1 3 3v2m0 8v2a3 3 0 0 1-3 3h-2m-8 0H6a3 3 0 0 1-3-3v-2"/>',
  light:
    '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19m0-14-1.4 1.4M6.4 17.6 5 19"/>',
  texture:
    '<path d="M5 5h.01M12 5h.01M19 5h.01M5 12h.01M12 12h.01M19 12h.01M5 19h.01M12 19h.01M19 19h.01" stroke-width="3.4"/>',
  spark:
    '<path d="M10 4c.8 4.6 2.4 6.2 7 7-4.6.8-6.2 2.4-7 7-.8-4.6-2.4-6.2-7-7 4.6-.8 6.2-2.4 7-7Zm9 11v5m-2.5-2.5h5"/>',
  discs: '<circle cx="9" cy="9" r="6"/><circle cx="15" cy="15" r="6"/>',
  whole: '<rect x="8" y="5" width="8" height="14" rx="1.5"/><path d="M4 5v14M20 5v14"/>',
  fill: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M7 12h10M9 10l-2 2 2 2m6-4 2 2-2 2"/>',
  reset: '<path d="M4 4v5h5M4.6 9A8 8 0 1 1 4 13"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3m3 0-1 14H7L6 7m4 4v6m4-6v6"/>',
  drift:
    '<path d="M4 9V6a2 2 0 0 1 2-2h3M20 15v3a2 2 0 0 1-2 2h-3M4 15v3a2 2 0 0 0 2 2h3M20 9V6a2 2 0 0 0-2-2h-3M9 15l6-6m-4.500 0H15v4.500"/>',
  waves:
    '<path d="M3 8q2.250-3 4.500 0t4.500 0 4.500 0 4.500 0M3 13q2.250-3 4.500 0t4.500 0 4.500 0 4.500 0M3 18q2.250-3 4.500 0t4.500 0 4.500 0 4.500 0"/>',
  loop: '<path d="M17 2.500 20.500 6 17 9.500M3.500 11V9.500A3.500 3.500 0 0 1 7 6h13.500M7 21.500 3.500 18 7 14.500M20.500 13v1.500A3.500 3.500 0 0 1 17 18H3.500"/>',
  shine: '<path d="M14 3 5 21M19 6l-7.500 15M9 3 4 13"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
};

function icon(name, size = 20) {
  return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"
    stroke-linejoin="round">${symbols[name]}</svg>`;
}
