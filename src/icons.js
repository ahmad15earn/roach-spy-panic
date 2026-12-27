// ROACH SPY: PANIC! — hand-built icon set (no external icon library).
// Every entry is a complete, self-contained 24x24 SVG string using currentColor.
// Usage:  el.innerHTML = `<span class="ico">${icon('roach')}</span>`  or  `${icon('gear', 'ico-lg')}`
//         ICONS.gear is also a ready-to-inline SVG markup string.

const ROOT_ATTRS =
  'viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" ' +
  'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"';

// Inner markup for each icon. Filled details use fill="currentColor"; everything else
// inherits stroke styling from the root <svg>.
const PATHS = {
  // Charming top-down roach mark: 2 antennae, 6 legs, split-wing oval body.
  roach: `
    <g fill="none">
      <path d="M9.9 5.1C8.4 3.6 6.9 2.9 5.2 2.7"/>
      <path d="M14.1 5.1c1.5-1.5 3-2.2 4.7-2.4"/>
      <path d="M8.5 9.2 5 6.7M7.9 12.6H4M9.3 16.1l-3.2 2.7"/>
      <path d="M15.5 9.2l3.5-2.5M16.1 12.6H20M14.7 16.1l3.2 2.7"/>
    </g>
    <path d="M12 6.6c2.8 0 4.8 2.2 4.8 5.2 0 3.5-1.9 6.6-4.8 8-2.9-1.4-4.8-4.5-4.8-8 0-3 2-5.2 4.8-5.2Z" fill="currentColor" fill-opacity=".22"/>
    <path d="M12 7.4v12M12 11.3c1.4-.5 2.7-1.8 3.4-3.2M12 11.3c-1.4-.5-2.7-1.8-3.4-3.2" stroke-width="1.8"/>`,

  crumb: `
    <path d="M14.3 4.2A8.6 8.6 0 1 0 19.8 9.7c-1.4-.9-2.2-2.1-1.9-3.5-1.5.4-3-.3-3.6-2Z" fill="currentColor" fill-opacity=".2"/>
    <circle cx="8.2" cy="9.2" r="1.1" fill="currentColor" stroke="none"/>
    <circle cx="11.8" cy="13.2" r="1.2" fill="currentColor" stroke="none"/>
    <circle cx="7.5" cy="14.8" r="1" fill="currentColor" stroke="none"/>
    <circle cx="19.6" cy="15.6" r="1.1" fill="currentColor" stroke="none"/>
    <circle cx="21.3" cy="18.9" r=".85" fill="currentColor" stroke="none"/>
    <circle cx="17.2" cy="20.6" r="1" fill="currentColor" stroke="none"/>`,

  eye: `
    <path d="M2.5 12S6 5.6 12 5.6 21.5 12 21.5 12 18 18.4 12 18.4 2.5 12 2.5 12Z" fill="currentColor" fill-opacity=".14"/>
    <circle cx="12" cy="12" r="3.1" fill="currentColor" fill-opacity=".25"/>
    <circle cx="12" cy="12" r="1.1" fill="currentColor" stroke="none"/>`,

  eyeOff: `
    <path d="M4.3 8.1C3.1 9.5 2.5 12 2.5 12s3.5 6.4 9.5 6.4c1.5 0 2.9-.4 4.1-1M9 6.1c.9-.3 1.9-.5 3-.5 6 0 9.5 6.4 9.5 6.4s-.8 1.4-2.2 2.9" fill="currentColor" fill-opacity=".1"/>
    <path d="M9.8 9.8a3.1 3.1 0 0 0 4.4 4.4"/>
    <path d="m4 4 16 16"/>`,

  bolt: `
    <path d="M13.4 2.4 4.6 13.6h6l-1 8 9-11.4h-6.1l.9-7.8Z" fill="currentColor" fill-opacity=".28"/>`,

  ghost: `
    <path d="M5 20.4V11a7 7 0 0 1 14 0v9.4l-2.4-2-2.3 2-2.3-2-2.3 2-2.3-2-2.4 2Z" fill="currentColor" fill-opacity=".18"/>
    <circle cx="9.4" cy="11.2" r="1.25" fill="currentColor" stroke="none"/>
    <circle cx="14.6" cy="11.2" r="1.25" fill="currentColor" stroke="none"/>
    <path d="M10 15.2c1.2.9 2.8.9 4 0"/>`,

  // Decoy: a solid little roach with a dashed copy trailing behind it.
  decoy: `
    <path d="M16.2 3.6c2 0 3.5 1.5 3.5 3.9 0 2.2-1.4 4.2-3.5 4.8-2.1-.6-3.5-2.6-3.5-4.8 0-2.4 1.5-3.9 3.5-3.9Z" stroke-dasharray="2.3 2.5"/>
    <path d="M15.2 3 14.2 1.5M17.2 3l1-1.5"/>
    <path d="M9.4 10.4c2.2 0 3.8 1.7 3.8 4.4 0 2.4-1.5 4.6-3.8 5.3-2.3-.7-3.8-2.9-3.8-5.3 0-2.7 1.6-4.4 3.8-4.4Z" fill="currentColor" fill-opacity=".24"/>
    <path d="M8.3 9.6 7.1 7.7M10.5 9.6l1.2-1.9"/>
    <path d="M6 13.6 3.4 12.7M6 16.6l-2.4 1M12.8 13.6l2.4-.8M12.8 16.6l2.2 1"/>`,

  stink: `
    <path d="M4 20.6c2.4-1.2 13.6-1.2 16 0"/>
    <path d="M7.2 17c1.2-1.5-.6-2.5.4-4.1.8-1.3 1.7-2 .8-3.9M12 17c1.2-1.7-.7-2.9.4-4.7.9-1.4 1.9-2.2.9-4.4M16.8 17c1.2-1.5-.6-2.5.4-4.1.8-1.3 1.7-2 .8-3.9"/>
    <circle cx="19.9" cy="5.2" r="1.1" fill="currentColor" stroke="none"/>
    <circle cx="4.8" cy="9.4" r=".9" fill="currentColor" stroke="none"/>`,

  speaker: `
    <path d="M4 9.4h3.4L12.6 5v14l-5.2-4.4H4a1 1 0 0 1-1-1V10.4a1 1 0 0 1 1-1Z" fill="currentColor" fill-opacity=".2"/>
    <path d="M16 8.6a4.8 4.8 0 0 1 0 6.8M18.8 5.8a8.8 8.8 0 0 1 0 12.4"/>`,

  speakerOff: `
    <path d="M4 9.4h3.4L12.6 5v14l-5.2-4.4H4a1 1 0 0 1-1-1V10.4a1 1 0 0 1 1-1Z" fill="currentColor" fill-opacity=".16"/>
    <path d="m16.2 9.6 4.8 4.8M21 9.6l-4.8 4.8"/>`,

  gear: `
    <g stroke-width="3" stroke-linecap="butt">
      <path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.64 5.64l2.12 2.12M16.24 16.24l2.12 2.12M18.36 5.64l-2.12 2.12M7.76 16.24l-2.12 2.12"/>
    </g>
    <circle cx="12" cy="12" r="5.1" fill="currentColor" fill-opacity=".2" stroke-width="2.4"/>
    <circle cx="12" cy="12" r="1.9" fill="currentColor" stroke="none"/>`,

  trophy: `
    <path d="M8 4.2h8v5.2a4 4 0 0 1-8 0V4.2Z" fill="currentColor" fill-opacity=".22"/>
    <path d="M8 5.6H5.2v1.6A3.2 3.2 0 0 0 8.4 10.4M16 5.6h2.8v1.6a3.2 3.2 0 0 1-3.2 3.2"/>
    <path d="M12 13.4v3.4"/>
    <path d="M9.4 16.8h5.2a1 1 0 0 1 1 1v1.2a1 1 0 0 1-1 1H9.4a1 1 0 0 1-1-1v-1.2a1 1 0 0 1 1-1Z" fill="currentColor" fill-opacity=".22"/>`,

  play: `
    <path d="M7.6 4.9a1 1 0 0 1 1.5-.86l10.8 7.1a1 1 0 0 1 0 1.72L9.1 20a1 1 0 0 1-1.5-.86V4.9Z" fill="currentColor" fill-opacity=".28"/>`,

  users: `
    <circle cx="9" cy="8.2" r="3.3" fill="currentColor" fill-opacity=".2"/>
    <path d="M2.8 19.6c.4-3.4 2.8-5.4 6.2-5.4s5.8 2 6.2 5.4"/>
    <path d="M15.4 5.3a3.1 3.1 0 0 1 0 5.9M17.6 14.6c2 .7 3.3 2.4 3.6 5"/>`,

  crown: `
    <path d="M3.4 7.6 7.8 11l4.2-6 4.2 6 4.4-3.4-1.7 10.2a1 1 0 0 1-1 .8H6.1a1 1 0 0 1-1-.8L3.4 7.6Z" fill="currentColor" fill-opacity=".26"/>
    <path d="M6.8 15.2h10.4" stroke-width="1.8"/>`,

  sad: `
    <circle cx="12" cy="12" r="9" fill="currentColor" fill-opacity=".14"/>
    <path d="M8.2 15.9c1-1.7 2.3-2.5 3.8-2.5s2.8.8 3.8 2.5"/>
    <circle cx="8.8" cy="10" r="1.15" fill="currentColor" stroke="none"/>
    <circle cx="15.2" cy="10" r="1.15" fill="currentColor" stroke="none"/>
    <path d="M6.3 12.4c-.6 1-.9 1.8-.9 2.4a.9.9 0 0 0 1.8 0c0-.6-.3-1.4-.9-2.4Z" fill="currentColor" stroke="none"/>`,

  // Giant slipper, top-down sole with flip-flop strap and incoming smack ticks.
  slipper: `
    <path d="M12 2.6c3.1 0 5.2 2.3 5.2 5.6 0 2.3-1.9 3.4-2.5 5.6-.3 1.1-.1 1.9.6 3.1.5.9.8 1.7.8 2.6 0 1.9-1.8 3-4.1 3s-4.1-1.1-4.1-3c0-.9.3-1.7.8-2.6.7-1.2.9-2 .6-3.1-.6-2.2-2.5-3.3-2.5-5.6 0-3.3 2.1-5.6 5.2-5.6Z" fill="currentColor" fill-opacity=".2"/>
    <path d="M8.4 7.4 12 10.2l3.6-2.8"/>
    <path d="M3.2 6.6 2 5.8M3.6 10.2H2.1M20.8 6.6 22 5.8M20.4 10.2h1.5"/>`,

  spray: `
    <rect x="5.8" y="8" width="7.6" height="13" rx="1.8" fill="currentColor" fill-opacity=".2"/>
    <path d="M7.8 8V5.6a1 1 0 0 1 1-1h1.6a1 1 0 0 1 1 1V8M10.6 4.6V3h1.8v1.6"/>
    <path d="M7.6 12.2h4M7.6 15.2h2.6"/>
    <circle cx="16.6" cy="6.6" r="1" fill="currentColor" stroke="none"/>
    <circle cx="19.2" cy="5" r=".8" fill="currentColor" stroke="none"/>
    <circle cx="21.2" cy="7.2" r=".7" fill="currentColor" stroke="none"/>
    <circle cx="17.6" cy="9.6" r=".8" fill="currentColor" stroke="none"/>
    <circle cx="20.2" cy="9.6" r=".6" fill="currentColor" stroke="none"/>`,

  clock: `
    <circle cx="12" cy="12" r="8.8" fill="currentColor" fill-opacity=".14"/>
    <path d="M12 7.2V12l3.2 2"/>`,

  check: `<path d="m4.6 12.6 4.8 4.8L19.6 6.8" stroke-width="2.6"/>`,

  x: `<path d="M6 6l12 12M18 6 6 18" stroke-width="2.5"/>`,

  copy: `
    <rect x="8.2" y="8.2" width="11.8" height="11.8" rx="2.6" fill="currentColor" fill-opacity=".16"/>
    <path d="M4.6 15.8A2.4 2.4 0 0 1 2.2 13.4V4.6a2.4 2.4 0 0 1 2.4-2.4h8.8a2.4 2.4 0 0 1 2.4 2.4"/>`,

  link: `
    <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/>
    <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>`,

  arrowLeft: `<path d="M19.5 12h-15M10.5 5.6 4 12l6.5 6.4"/>`,

  arrowRight: `<path d="M4.5 12h15M13.5 5.6 20 12l-6.5 6.4"/>`,

  info: `
    <circle cx="12" cy="12" r="8.8" fill="currentColor" fill-opacity=".14"/>
    <path d="M12 11v5.2"/>
    <circle cx="12" cy="7.7" r="1.2" fill="currentColor" stroke="none"/>`,

  target: `
    <circle cx="12" cy="12" r="7.4"/>
    <circle cx="12" cy="12" r="2.8" fill="currentColor" fill-opacity=".2"/>
    <path d="M12 2.4v3.4M12 18.2v3.4M2.4 12h3.4M18.2 12h3.4"/>
    <circle cx="12" cy="12" r="1.35" fill="currentColor" stroke="none"/>`,

  refresh: `
    <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/>
    <path d="M21 3v5h-5"/>
    <path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/>
    <path d="M8 16H3v5"/>`,

  home: `
    <path d="M3.6 10.6 12 3.4l8.4 7.2"/>
    <path d="M5.8 9.4v9.4a1.6 1.6 0 0 0 1.6 1.6h3V15a1.6 1.6 0 0 1 1.6-1.6 1.6 1.6 0 0 1 1.6 1.6v5.4h3a1.6 1.6 0 0 0 1.6-1.6V9.4" fill="currentColor" fill-opacity=".14"/>`,

  logout: `
    <path d="M9.6 20.4H6a2 2 0 0 1-2-2V5.6a2 2 0 0 1 2-2h3.6"/>
    <path d="M15 16.4 19.4 12 15 7.6M19.4 12H9.2"/>`,

  map: `
    <path d="M9 4.6 3.4 6.8v12.6L9 17.2l6 2.2 5.6-2.2V4.6L15 6.8 9 4.6Z" fill="currentColor" fill-opacity=".14"/>
    <path d="M9 4.6v12.6M15 6.8v12.6"/>`,

  book: `
    <path d="M12 6.6C10.2 5 7.8 4.4 4.4 4.6a1 1 0 0 0-1 1v11.8a1 1 0 0 0 1.1 1c3.1-.2 5.6.3 7.5 1.9 1.9-1.6 4.4-2.1 7.5-1.9a1 1 0 0 0 1.1-1V5.6a1 1 0 0 0-1-1c-3.4-.2-5.8.4-7.6 2Z" fill="currentColor" fill-opacity=".14"/>
    <path d="M12 6.6v13.7"/>`,

  sparkle: `
    <path d="M10.8 3.2c.5 4.3 2.4 6.2 6.7 6.7-4.3.5-6.2 2.4-6.7 6.7-.5-4.3-2.4-6.2-6.7-6.7 4.3-.5 6.2-2.4 6.7-6.7Z" fill="currentColor" fill-opacity=".3"/>
    <path d="M18.4 14.2c.3 2.4 1.3 3.4 3.7 3.7-2.4.3-3.4 1.3-3.7 3.7-.3-2.4-1.3-3.4-3.7-3.7 2.4-.3 3.4-1.3 3.7-3.7Z" fill="currentColor" stroke="none"/>
    <path d="M18.6 2.4c.2 1.5.9 2.2 2.4 2.4-1.5.2-2.2.9-2.4 2.4-.2-1.5-.9-2.2-2.4-2.4 1.5-.2 2.2-.9 2.4-2.4Z" fill="currentColor" stroke="none"/>`,

  shield: `
    <path d="M12 2.8 4.4 5.8v6c0 4.4 3.2 7.6 7.6 9.4 4.4-1.8 7.6-5 7.6-9.4v-6L12 2.8Z" fill="currentColor" fill-opacity=".18"/>
    <path d="m8.8 11.8 2.3 2.3 4.2-4.6"/>`,

  skull: `
    <path d="M12 3.2c-4.6 0-8 3.2-8 7.6 0 2.6 1.2 4.6 3.2 5.8v2.4a1.8 1.8 0 0 0 1.8 1.8h6a1.8 1.8 0 0 0 1.8-1.8v-2.4c2-1.2 3.2-3.2 3.2-5.8 0-4.4-3.4-7.6-8-7.6Z" fill="currentColor" fill-opacity=".18"/>
    <circle cx="9" cy="11.2" r="1.6" fill="currentColor" stroke="none"/>
    <circle cx="15" cy="11.2" r="1.6" fill="currentColor" stroke="none"/>
    <path d="M10.6 16.4v3.4M13.4 16.4v3.4"/>`,

  camera: `
    <path d="M13 5.6h-2L9.6 7.8H4.2a1.8 1.8 0 0 0-1.8 1.8v8.2a1.8 1.8 0 0 0 1.8 1.8h15.6a1.8 1.8 0 0 0 1.8-1.8V9.6a1.8 1.8 0 0 0-1.8-1.8H15L13 5.6Z" fill="currentColor" fill-opacity=".16"/>
    <circle cx="12" cy="13.4" r="3.4"/>
    <circle cx="17.7" cy="10.2" r=".7" fill="currentColor" stroke="none"/>`,

  gamepad: `
    <path d="M7.2 7.8h9.6a4.6 4.6 0 0 1 4.5 5.5l-.7 3.4a2.5 2.5 0 0 1-4.4 1.1l-1.5-1.9H9.3l-1.5 1.9a2.5 2.5 0 0 1-4.4-1.1l-.7-3.4a4.6 4.6 0 0 1 4.5-5.5Z" fill="currentColor" fill-opacity=".16"/>
    <path d="M7.8 10.8v3M6.3 12.3h3"/>
    <circle cx="15.6" cy="11.4" r=".9" fill="currentColor" stroke="none"/>
    <circle cx="17.6" cy="13.2" r=".9" fill="currentColor" stroke="none"/>`,

  star: `
    <path d="M12 2.8 14.9 8.7l6.5.95-4.7 4.6 1.1 6.5L12 17.7l-5.8 3.05 1.1-6.5-4.7-4.6 6.5-.95L12 2.8Z" fill="currentColor" fill-opacity=".3"/>`,

  plus: `<path d="M12 5v14M5 12h14"/>`,

  minus: `<path d="M5 12h14"/>`,

  pause: `
    <rect x="6.2" y="4.8" width="4" height="14.4" rx="1.4" fill="currentColor" fill-opacity=".3"/>
    <rect x="13.8" y="4.8" width="4" height="14.4" rx="1.4" fill="currentColor" fill-opacity=".3"/>`,

  wifi: `
    <path d="M2.8 9.2a13.2 13.2 0 0 1 18.4 0M6 12.6a8.6 8.6 0 0 1 12 0M9.2 16a4.1 4.1 0 0 1 5.6 0"/>
    <circle cx="12" cy="19.2" r="1.2" fill="currentColor" stroke="none"/>`,
};

function build(name, className) {
  const key = Object.prototype.hasOwnProperty.call(PATHS, name) ? name : 'info';
  const extra = String(className == null ? '' : className)
    .replace(/[^\w\s-]/g, ' ')
    .trim();
  const cls = extra ? `ico ${extra}` : 'ico';
  return `<svg class="${cls}" ${ROOT_ATTRS}>${PATHS[key]}</svg>`;
}

/** Plain map: name -> complete SVG markup string. */
export const ICONS = {};
for (const name of Object.keys(PATHS)) ICONS[name] = build(name, '');

/** List of available icon names. */
export const ICON_NAMES = Object.freeze(Object.keys(PATHS));

/**
 * Return an SVG string for the requested icon.
 * @param {string} name one of ICON_NAMES (unknown names fall back to `info`)
 * @param {string} [className] extra classes appended after the base `ico` class
 */
export function icon(name, className = '') {
  return build(name, className);
}

export default { ICONS, ICON_NAMES, icon };
