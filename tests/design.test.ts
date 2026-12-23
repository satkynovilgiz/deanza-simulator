import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Reads the design tokens from the stylesheet itself, so these checks follow any change to the palette.
const css = readFileSync('src/ui/style.css', 'utf8');
const block = (sel: RegExp) => { const m = css.match(sel); if (!m) throw new Error(`no ${sel}`); const out: Record<string, string> = {}; for (const [, k, v] of m[1].matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)) out[k] = v.trim(); return out; };
const light = block(/^:root \{([\s\S]*?)\n\}/m), dark = { ...light, ...block(/^:root\[data-theme=dark\] \{([\s\S]*?)\n\}/m) };

const rgb = (hex: string): [number, number, number, number] => { const h = hex.replace('#', ''); const f = h.length <= 4 ? h.split('').map((c) => c + c).join('') : h; return [0, 2, 4].map((i) => parseInt(f.slice(i, i + 2), 16) / 255).concat(f.length === 8 ? parseInt(f.slice(6, 8), 16) / 255 : 1) as [number, number, number, number]; };
const over = (fg: string, bg: string) => { const a = rgb(fg), b = rgb(bg); return [0, 1, 2].map((i) => a[i] * a[3] + b[i] * (1 - a[3])); };
const lum = (c: number[]) => { const l = c.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2]; };
export const contrast = (fg: string, bg: string) => { const b = over(bg, '#ffffff'), f = over(fg, `#${b.map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('')}`), x = lum(f), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

// [text token, background token, minimum]: 4.5 for text, 3 for focus rings against the panel
const PAIRS: [string, string, number][] = [
  ['ink', 'surface', 4.5], ['ink', 'card', 4.5], ['mut', 'surface', 4.5], ['mut', 'surface-2', 4.5], ['ink', 'hover', 4.5], ['ink', 'selected', 4.5],
  ['on-strong', 'strong', 4.5], ['on-fill', 'acc', 4.5], ['on-fill', 'acc-d', 4.5], ['note-ink', 'note', 4.5], ['note-ink', 'note-2', 4.5], ['ink', 'note', 4.5],
  ['danger', 'danger-bg', 4.5], ['danger', 'surface', 4.5], ['ok', 'ok-bg', 4.5], ['blue', 'surface', 4.5], ['note-ink', 'surface', 4.5], ['focus', 'surface', 3], ['line-strong', 'surface', 3],
];
describe('design tokens', () => {
  for (const [name, t] of [['light', light], ['dark', dark]] as const) {
    for (const [f, b, min] of PAIRS) it(`${name}: ${f} on ${b} has at least ${min}:1 contrast`, () => { expect(t[f], f).toMatch(/^#/); expect(t[b], b).toMatch(/^#/); expect(contrast(t[f], t[b])).toBeGreaterThanOrEqual(min); });
  }
  // course colours are stripes and block edges (3:1, WCAG 1.4.11); course names are --ink on the block's 16 % tint (4.5:1)
  const mix = (c: string, bg: string, k: number) => { const a = over(c, '#ffffff'), b = over(bg, '#ffffff'); return '#' + a.map((v, i) => Math.round((v * k + b[i] * (1 - k)) * 255).toString(16).padStart(2, '0')).join(''); };
  for (const [name, t] of [['light', light], ['dark', dark]] as const) it(`${name}: course colours and the now line stand out, and course text is readable on its block`, () => {
    for (let i = 0; i < 8; i++) { const c = t[`course-${i}`]; expect(c, `course-${i}`).toMatch(/^#/); expect(contrast(c, t.surface), `course-${i}`).toBeGreaterThanOrEqual(3); expect(contrast(t.ink, mix(c, t.surface, 0.16)), `ink on course-${i}`).toBeGreaterThanOrEqual(4.5); expect(contrast(t.mut, mix(c, t.surface, 0.16)), `mut on course-${i}`).toBeGreaterThanOrEqual(4.5); }
    expect(contrast(t.now, t.surface)).toBeGreaterThanOrEqual(3); expect(contrast(t.now, t.selected)).toBeGreaterThanOrEqual(3);
  });
  it('the dark theme changes colours only, never sizes or spacing', () => {
    const d = block(/^:root\[data-theme=dark\] \{([\s\S]*?)\n\}/m); for (const k of Object.keys(d)) expect(k).not.toMatch(/^(r|sp|fs)-|^r$|^dur|^ease|^top|^side/);
  });
  it('category colours carry white text at 4.5:1', () => { for (const [, c] of css.matchAll(/\.k-[a-z]+ \{ --k: (#[0-9a-f]{6}); \}/g)) expect(contrast('#ffffff', c), c).toBeGreaterThanOrEqual(4.5); });
  it('no emoji or text symbol is used as an interface icon', () => {
    const html = readFileSync('index.html', 'utf8'), ex = readFileSync('src/ui/explorer.ts', 'utf8');
    for (const s of [html, ex]) expect(s).not.toMatch(/>\s*[×✕✖✓★☰▲▼▶◀]\s*</u);
    expect(ex).not.toMatch(/textContent = '×'/);
  });
});
