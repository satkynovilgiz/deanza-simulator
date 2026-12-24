// Interface icons: one stroke style (the stylesheet's svg rule), 20-unit grid, drawn here rather than taken from a font or emoji,
// so they look the same on every system and take the text colour.
const PATHS = {
  close: '<path d="M5 5l10 10M15 5 5 15"/>',
  back: '<path d="M12 4 6 10l6 6"/>',
  up: '<path d="M4 12l6-6 6 6"/>',
  down: '<path d="M4 8l6 6 6-6"/>',
  swap: '<path d="M6 3v14M3 6l3-3 3 3M14 17V3M11 14l3 3 3-3"/>',
  plus: '<path d="M10 4v12M4 10h12"/>',
  trash: '<path d="M4 6h12M8 6V4h4v2M6 6l1 10h6l1-10"/>',
  info: '<circle cx="10" cy="10" r="7"/><path d="M10 9v5M10 6.5v.01"/>',
} as const;
export type IconName = keyof typeof PATHS;
export const iconSvg = (n: IconName) => `<svg viewBox="0 0 20 20" aria-hidden="true">${PATHS[n]}</svg>`;
/** an <svg> element for `n`; decorative, so the button it sits in must carry the accessible name */
export function icon(n: IconName): SVGSVGElement { const t = document.createElement('template'); t.innerHTML = iconSvg(n); return t.content.firstElementChild as SVGSVGElement; }
