import { build } from 'esbuild';
const common = {
  bundle: true, platform: 'node', target: 'node24', format: 'esm', sourcemap: false, minify: false,
  banner: { js: "import { createRequire as __cr } from 'module'; const require = __cr(import.meta.url);" },
  external: ['node:*'],
  logLevel: 'info',
};
await build({ ...common, entryPoints: ['src/index.ts'], outfile: 'dist/server.mjs' });
await build({ ...common, entryPoints: ['src/agent/index.ts'], outfile: 'dist/agent.mjs' });
