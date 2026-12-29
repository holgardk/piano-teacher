// What the browser tests have in common: which Chromium they use, and that none of them runs forever.
import { existsSync, readdirSync } from 'node:fs';
import { chromium } from 'playwright-core';

setTimeout(() => { console.error('FAIL: gave up after 4 minutes'); process.exit(1); }, 240_000).unref();

/** The Chromium that belongs to this version of Playwright, or else the newest one it has installed. */
function findChromium() {
  const expected = chromium.executablePath();
  if (existsSync(expected)) return expected;
  const [cache] = expected.split(/chromium-\d+/);
  const others = (existsSync(cache) ? readdirSync(cache) : []).filter((d) => /^chromium-\d+$/.test(d)).sort((a, b) => b.slice(9) - a.slice(9));
  const found = others.map((d) => expected.replace(/chromium-\d+/, d)).find((path) => existsSync(path));
  if (found) return found;
  console.error('There is no Chromium for the browser tests yet. Run this once: npx playwright-core install chromium');
  process.exit(1);
}

export const browserOptions = { executablePath: findChromium(), args: ['--no-sandbox'] };
