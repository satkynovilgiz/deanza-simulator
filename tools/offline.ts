// Vite plugin: after a production build, lists every file in dist with its size and SHA-256, splits them into the automatic core
// and the optional 3D download (src/offline/plan.ts), and compiles src/offline/sw.ts into dist/sw.js with that list in front of it.
// sw.js therefore changes whenever any served file changes, which is how browsers notice a new deployment.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'rolldown';
import type { Plugin, ResolvedConfig } from 'vite';
import { tierOf, total, type OfflineFile, type OfflineManifest } from '../src/offline/plan.ts';

/** the automatic part must stay small: a build that would cache more than this on a first visit fails instead */
export const CORE_LIMIT = 700_000;
const walk = (d: string): string[] => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p]; });

export function manifestOf(dir: string): OfflineManifest {
  const core: OfflineFile[] = [], pack: OfflineFile[] = [];
  for (const p of walk(dir).sort()) {
    const u = relative(dir, p).replace(/\\/g, '/'), t = tierOf(u); if (!t) continue;
    const buf = readFileSync(p); (t === 'core' ? core : pack).push({ u, b: buf.length, h: createHash('sha256').update(buf).digest('hex').slice(0, 16) });
  }
  const v = createHash('sha256').update([...core, ...pack].map((f) => `${f.u}:${f.h}`).join('\n')).digest('hex').slice(0, 12);
  return { v, core, pack };
}

export function offline(): Plugin {
  let cfg: ResolvedConfig;
  return {
    // the site build only: the SSR builds behind npm run models and models:check bundle Node tools, not the site
    name: 'offline-sw', apply: (_c, env) => env.command === 'build' && !env.isSsrBuild,
    configResolved(c) { cfg = c; },
    async closeBundle() {
      const out = cfg.build.outDir, m = manifestOf(out);
      if (!m.core.some((f) => f.u === 'index.html')) this.error('offline-sw: dist/index.html is missing');
      if (!m.pack.some((f) => f.u.startsWith('assets/main-'))) this.error('offline-sw: the 3D app chunk (assets/main-*.js) was not found; check the chunk names in src/offline/plan.ts');
      if (total(m.core) > CORE_LIMIT) this.error(`offline-sw: the automatic offline core is ${total(m.core)} bytes, over ${CORE_LIMIT}. Largest: ${[...m.core].sort((a, b) => b.b - a.b).slice(0, 4).map((f) => `${f.u} ${f.b}`).join(', ')}`);
      const r = await build({ input: fileURLToPath(new URL('../src/offline/sw.ts', import.meta.url)), write: false, output: { format: 'iife', minify: true }, logLevel: 'silent' });
      const code = r.output[0].code; if (/\bimport\s*[({"']|\bexport\s/.test(code)) this.error('offline-sw: sw.js must be a classic script without imports');
      writeFileSync(join(out, 'sw.js'), `/* De Anza campus map service worker, version ${m.v}. Built by tools/offline.ts; do not edit. */\nconst __OFFLINE__=${JSON.stringify(m)};\n${code}`);
      cfg.logger.info(`offline: version ${m.v}, core ${m.core.length} files ${total(m.core)} B, 3D download ${m.pack.length} files ${total(m.pack)} B`);
    },
  };
}
