// Light, dark or automatic interface theme. Separate from the 3D settings so it applies before the map loads, in the 2D map too,
// and to the loading screen. Only interface panels change; the map, its labels and the aerial imagery keep their own colours.
export type Theme = 'auto' | 'light' | 'dark';
const KEY = 'deanza.theme.v1', DARK = '(prefers-color-scheme: dark)';

export function storedTheme(): Theme { try { const v = localStorage.getItem(KEY); return v === 'light' || v === 'dark' ? v : 'auto'; } catch { return 'auto'; } }
/** the theme actually shown: Automatic follows the system */
export const resolved = (t: Theme): 'light' | 'dark' => (t === 'auto' ? (matchMedia(DARK).matches ? 'dark' : 'light') : t);

export function applyTheme(t: Theme = storedTheme()) {
  const r = resolved(t), root = document.documentElement; root.dataset.theme = r;
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', r === 'dark' ? '#1b2127' : '#ffffff');
  return r;
}

/** applies the stored theme now, follows system changes while on Automatic, and binds every select named "theme" */
export function initTheme() {
  let t = storedTheme(); applyTheme(t);
  matchMedia(DARK).addEventListener?.('change', () => { if (t === 'auto') applyTheme(t); });
  for (const sel of document.querySelectorAll<HTMLSelectElement>('select[name=theme]')) {
    sel.value = t;
    sel.addEventListener('change', () => { t = (['auto', 'light', 'dark'] as const).find((x) => x === sel.value) ?? 'auto'; try { localStorage.setItem(KEY, t); } catch { /* storage unavailable: the choice lasts until the page closes */ } applyTheme(t); });
  }
}
