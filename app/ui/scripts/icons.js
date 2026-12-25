const symbols = {
  hoje: '<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',
  agenda:
    '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18m-13 5h2"/>',
  progresso: '<path d="M4 19v-6m5 6V5m6 14V9m5 10V3" stroke-width="2.4"/>',
  ajustes:
    '<path d="m10 3 .6-1h2.8l.8 2.3 2.2.9 2.2-1 2 2-1 2.3.9 2.1 2.3.8v2.8l-2.3.8-.9 2.1 1 2.2-2 2-2.2-1-2.2.9-.8 2.3h-2.8l-.8-2.3-2.2-.9-2.2 1-2-2 1-2.2-.9-2.1-2.3-.8v-2.8l2.3-.8.9-2.1-1-2.3 2-2 2.2 1 2.2-.9Z" transform="translate(1 .2) scale(.92)"/><circle cx="12" cy="12" r="3.5"/>',
  later:
    '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M8 14h8m-3-3 3 3-3 3"/>',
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
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
};

function icon(name, size = 20) {
  return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"
    stroke-linejoin="round">${symbols[name]}</svg>`;
}
