// Fails when app source has an eslint-disable or oxlint-disable comment: fix the code it would silence.
// A read error fails too, so a check that couldn't look never passes.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';

const DIRECTIVE = /\/\/[^\n]*\b(?:eslint|oxlint)-disable|\/\*[\s\S]*?\b(?:eslint|oxlint)-disable[\s\S]*?\*\//g;
const GENERATED = join('shared', 'appkit-types');

const found = [];
function scan(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== 'node_modules' && path !== GENERATED) scan(path);
    } else if (/\.[cm]?[jt]sx?$/.test(entry.name)) {
      const text = readFileSync(path, 'utf8');
      for (const match of text.matchAll(DIRECTIVE)) found.push(`${path}:${text.slice(0, match.index).split('\n').length}`);
    }
  }
}
for (const root of ['client/src', 'server', 'shared', 'config']) if (existsSync(root)) scan(root);

if (found.length > 0) {
  process.stderr.write(`Lint-disable comments are not allowed: fix the code they silence.\n  ${found.join('\n  ')}\n`);
  process.exitCode = 1;
}
