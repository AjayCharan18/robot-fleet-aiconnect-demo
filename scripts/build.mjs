// Builds the static site into dist/: copies the page, styles and modules, copies the prebuilt
// aiconnect-elements.js (the Web Components bundle of @tensorpass/aiconnect-elements 0.1.26), bundles the
// guard and approval functions of @tensorpass/aiconnect 0.1.26 into vendor/aiconnect-guards.js, and writes
// the guards attribute of both elements from js/policy.js.
//
//   AICONNECT_REPO=/workspace/tensorpass-ai-connect node scripts/build.mjs

import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repo = process.env.AICONNECT_REPO ?? '/workspace/tensorpass-ai-connect';
const out = path.join(root, 'dist');
const require = createRequire(path.join(repo, 'package.json'));
const { build } = require('esbuild');
const { guardsAttribute } = await import(pathToFileURL(path.join(root, 'js/policy.js')));

rmSync(out, { recursive: true, force: true });
mkdirSync(path.join(out, 'vendor'), { recursive: true });
for (const item of ['index.html', 'css', 'js']) {
  cpSync(path.join(root, item), path.join(out, item), { recursive: true });
}
cpSync(path.join(root, 'vendor/AICONNECT-LICENSE'), path.join(out, 'vendor/AICONNECT-LICENSE'));
cpSync(path.join(repo, 'packages/elements/dist/aiconnect-elements.js'), path.join(out, 'vendor/aiconnect-elements.js'));

const entry = path.join(root, 'scripts/guards-entry.js');
writeFileSync(entry, [
  "import * as guards from '@tensorpass/aiconnect/guards';",
  "import { decideApproval, approvalPolicyOf } from '@tensorpass/aiconnect/approval';",
  'globalThis.AiConnectGuards = { ...guards, decideApproval, approvalPolicyOf };',
  '',
].join('\n'));
await build({
  entryPoints: [entry],
  bundle: true,
  minify: true,
  format: 'iife',
  platform: 'browser',
  target: 'es2022',
  outfile: path.join(out, 'vendor/aiconnect-guards.js'),
  nodePaths: [path.join(repo, 'node_modules')],
  absWorkingDir: repo,
  logLevel: 'warning',
});
cpSync(path.join(out, 'vendor/aiconnect-guards.js'), path.join(root, 'vendor/aiconnect-guards.js'));

const escape = (text) => text.replace(/&/g, '&amp;').replace(/'/g, '&#39;').replace(/</g, '&lt;');
const guards = escape(JSON.stringify(guardsAttribute()));
for (const file of [path.join(root, 'index.html'), path.join(out, 'index.html')]) {
  const html = readFileSync(file, 'utf8').replace(/guards='[^']*'/g, "guards='" + guards + "'");
  writeFileSync(file, html);
}
writeFileSync(path.join(out, '.nojekyll'), '');
console.log('Built', out);
