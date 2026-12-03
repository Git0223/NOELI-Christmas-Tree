import { build, context } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';

const watch = process.argv.includes('--watch');

// 三个逻辑分片拼成最终入口：head（状态/交互/手势）+ engine（Three.js）+ boot
function assemble() {
  const parts = ['src/head.js', 'src/engine.js', 'src/boot.js'].map((p) => readFileSync(p, 'utf8'));
  writeFileSync('src/main.js', parts.join('\n'));
}

assemble();

const options = {
  entryPoints: ['src/main.js'],
  outfile: 'game.js',
  bundle: true,
  format: 'iife',
  target: 'es2017',
  platform: 'neutral',
  mainFields: ['module', 'main'],
  legalComments: 'none',
  logLevel: 'info',
};

if (watch) {
  const ctx = await context(options);
  await ctx.watch();
} else {
  await build(options);
}
