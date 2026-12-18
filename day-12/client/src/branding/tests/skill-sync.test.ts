import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/** The reusable skill ships copies of these files; they must not drift from the app's own. */
const ROOT = path.resolve(__dirname, '../../../..');
const APP = path.join(ROOT, 'client/src/branding');
const SKILL = path.join(ROOT, 'skills/databricks-logo-overlay/template/branding');
const FILES = ['BrandWatermark.tsx', 'logo-geometry.ts', 'databricks-logo.json', 'tests/logo-geometry.test.ts'];

describe('databricks-logo-overlay skill', () => {
  it.each(FILES)('ships the same %s as the app', (file) => {
    expect(readFileSync(path.join(SKILL, file), 'utf8')).toBe(readFileSync(path.join(APP, file), 'utf8'));
  });
});
