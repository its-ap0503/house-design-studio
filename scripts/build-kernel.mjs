// Compiles the path tracer in native/ to WebAssembly. The result is checked in, so only people who change it need clang.
import { execFileSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const out = `${root}src/render/kernel.wasm`;
execFileSync('clang', [
  '--target=wasm32', '-nostdlib', '-O3', '-msimd128', '-matomics', '-mbulk-memory', '-mmutable-globals', '-mnontrapping-fptoint', '-ffp-contract=fast', '-fno-math-errno',
  '-Wall', '-Wextra', '-Wno-unused-function',
  '-Wl,--no-entry', '-Wl,--import-memory', '-Wl,--shared-memory', '-Wl,--max-memory=4294967296', '-Wl,--export=__stack_pointer', '-Wl,--export=__heap_base', '-Wl,-z,stack-size=1048576', '-Wl,--stack-first', '-Wl,--strip-all',
  '-o', out, `${root}native/wasm.c`,
], { stdio: 'inherit' });
console.log(`kernel.wasm ${(statSync(out).size / 1024).toFixed(0)} kB`);
