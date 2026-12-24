import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vitest/config';
import { offline } from './tools/offline.ts';

/** Rapier's compatibility build inlines its 3.1 MB WebAssembly as a base64 string (4.1 MB of text that gzips poorly and has to be
 *  decoded on the main thread). For production builds, point its loader at the .wasm file the same package ships, which the browser
 *  streams and compiles while it downloads. Dev and the unit tests keep the inlined copy. Fails the build if the package changes shape. */
function rapierWasmFile(): Plugin {
  const wasm = fileURLToPath(new URL('./node_modules/@dimforge/rapier3d-compat/dist/rapier_wasm3d_bg.wasm', import.meta.url)).replace(/\\/g, '/');
  return {
    name: 'rapier-wasm-file', apply: 'build', enforce: 'pre',
    transform(code, id) {
      if (!/rapier3d-compat[\\/]dist[\\/]rapier\.mjs$/.test(id)) return null;
      const re = /module_or_path:[\w$]+\.toByteArray\("[A-Za-z0-9+/=]+"\)(\.buffer)?/g, n = code.match(re)?.length ?? 0;
      if (n !== 1) this.error(`rapier-wasm-file: expected one inlined WebAssembly module in ${id}, found ${n}`);
      return { code: `import __rapierWasm from ${JSON.stringify(wasm + '?url')};\n` + code.replace(re, 'module_or_path:__rapierWasm'), map: null };
    },
  };
}

export default defineConfig({
  base: './',
  server: { port: 5173 },
  plugins: [rapierWasmFile(), offline()],
  build: { target: 'es2022', rolldownOptions: { output: { codeSplitting: { groups: [{ name: 'three', test: /node_modules[\\/]three[\\/]build[\\/]/ }] } } } },
  test: { include: ['tests/*.test.ts'] },
});
