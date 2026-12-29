// The app on the computer the piano is plugged into: it hears a real MIDI port (Web MIDI), not a Piano Node.
// The piano is tools/virtual_piano.py, so this needs Linux with ALSA, the audio group and bridge/requirements.txt.
// That is why `npm run e2e` leaves it out. Usage, after `npm run build`:
//   sg audio -c 'PYTHON=bridge/.venv/bin/python tools/e2e.sh tools/midi-test.mjs'
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { createWriteStream, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { browserOptions } from './browser.mjs';

const [base, shots] = [process.argv[2] ?? 'http://localhost:8090', process.argv[3] ?? '.'];
const SONG = 'longago-jumping-joan'; // short, and for both hands
const own = mkdtempSync(join(tmpdir(), 'midi-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const get = (path) => fetch(base + path).then((r) => r.json());
const post = (path, body, token) => fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { 'x-parent-token': token } : {}) }, body: JSON.stringify(body) }).then((r) => r.json());
const check = (cond, msg) => { if (!cond) { console.error('FAIL:', msg); process.exitCode = 1; } else console.log('ok  :', msg); };

let piano, keys;
const switchOn = async () => {
  const fifo = join(own, `piano-${Date.now()}`);
  piano = spawn(process.env.PYTHON ?? 'python3', ['tools/virtual_piano.py', fifo], { env: { ...process.env, VIRTUAL_PIANO_NAME: 'Test piano' }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((ready, failed) => { piano.stdout.on('data', ready); piano.on('exit', () => failed(new Error('the fake piano did not start'))); });
  keys = createWriteStream(fifo); // stays open, so that a key goes out at once
};
const switchOff = () => new Promise((r) => { piano.on('exit', r); piano.kill(); });
process.on('exit', () => { piano?.kill(); rmSync(own, { recursive: true, force: true }); });
const on = (pitch) => keys.write(`on ${pitch}\n`);
const off = (pitch) => keys.write(`off ${pitch}\n`);
const press = async (pitches) => { pitches.forEach(on); await sleep(60); pitches.forEach(off); await sleep(60); };

// a private window may not use MIDI, so this one has a profile of its own
const context = await chromium.launchPersistentContext(join(own, 'profile'), { ...browserOptions, headless: false, viewport: { width: 1080, height: 680 }, args: [...browserOptions.args, '--headless=new'] });
const page = context.pages()[0];
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await page.goto(base); // permission is only given to an open page
const cdp = await context.newCDPSession(page);
for (const permission of [{ name: 'midi' }, { name: 'midi', sysex: false }, { name: 'midi', sysex: true }]) await cdp.send('Browser.setPermission', { origin: base, permission, setting: 'granted' });
await page.addInitScript(() => {
  window.__flashes = 0;
  new MutationObserver(() => { if (document.querySelector('.key.wrong')) window.__flashes++; }).observe(document, { subtree: true, attributes: true, attributeFilter: ['class'] });
});

const { token } = await post('/api/parent/setup', { pin: '2468' });
const kid = await post('/api/profiles', { name: 'Reader', avatar: '🦄', readingMode: 'early' }, token);
const song = (await get(`/api/songs?profileId=${kid.id}`)).find((s) => s.id === SONG);
const lessonId = (hand) => `s.${SONG}.${hand}.0`;
const best = (hand) => get(`/api/lessons/${lessonId(hand)}/best?profileId=${kid.id}`);
const goHome = async () => {
  await page.goto(`${base}/?midi=web`);
  await page.locator('.profile-card').click();
  await page.waitForSelector('.ring');
};
const open = async (hand, how) => {
  await goHome();
  await page.locator('.big-btn', { hasText: 'Library' }).click();
  await page.getByLabel('Search').fill(song.title);
  await page.locator('.song-card', { hasText: song.title }).click();
  await page.locator('.choice', { hasText: { R: 'Right', RL: 'Both' }[hand] }).click();
  const whole = page.locator('.choice', { hasText: /^(All|Whole)/ });
  if (await whole.count()) await whole.click();
  await page.locator('.big-btn', { hasText: how }).click();
  await page.locator('.posture, .key.lit, .speed').first().waitFor();
  if (await page.locator('.posture').count()) await page.locator('.big-btn', { hasText: 'ready' }).click();
  return get(`/api/lessons/${lessonId(hand)}`);
};

// ---- the piano is switched off and on again while the app is open (it does that by itself after a while) ----
await switchOn();
await goHome();
await page.locator('.big-btn', { hasText: 'Free play' }).click();
await page.waitForSelector('.keyboard');
on(60);
await page.waitForSelector('.key.pressed[data-pitch="60"]');
check(true, 'the app finds the piano: a key pressed there goes down on the screen');
await switchOff();
await page.locator('.key.pressed').waitFor({ state: 'detached' });
check(true, 'the piano is switched off: no key stays down');
await switchOn();
await sleep(1000);
on(62);
await page.waitForSelector('.key.pressed[data-pitch="62"]');
check(true, 'switched on again: the app hears it without a reload');
off(62);

// ---- learning ----
const right = await open('R', 'Learn it');
await page.waitForSelector('.key.lit');
await press([right.steps[0].pitches[0] + 1]);
for (const s of right.steps) await press(s.pitches);
await page.waitForSelector('.celebrate');
await sleep(300);
check((await page.evaluate(() => window.__flashes)) > 0 && (await best('R')).learn === 3, 'right hand learned, with one wrong key on the way');

await post('/api/attempts', { profileId: kid.id, lessonId: lessonId('L'), mode: 'learn', stars: 3, accuracy: 1, steps: 4, wrong: 0, durationS: 9 });
const both = await open('RL', 'Learn it');
await page.waitForSelector('.key.lit');
for (const s of both.steps) await press(s.pitches);
await page.waitForSelector('.celebrate');
await sleep(300);
check((await best('RL')).learn === 3, `both hands learned, up to ${Math.max(...both.steps.map((s) => s.pitches.length))} keys at once`);

// ---- keep the beat, at the slow speed ----
const beat = async (shot, { wrongKeys = false, lateMs = 0 } = {}) => {
  await open('RL', 'Play along');
  await page.locator('.speed .big-btn').first().click();
  const beatMs = 60000 / (both.bpm * 0.6);
  const countIn = await page.evaluate(() => new Promise((seen) => {
    const look = () => (document.querySelector('.countin') ? seen(performance.timeOrigin + performance.now()) : requestAnimationFrame(look));
    look();
  }));
  const start = countIn + 4 * beatMs; // two bars of 2/4
  for (const s of both.steps.filter((x) => x.kind !== 'position')) {
    await sleep(start + s.at * beatMs + lateMs - Date.now());
    await press(s.pitches);
    if (wrongKeys) await press([Math.max(...s.pitches) + 1]);
  }
  await page.waitForSelector('.celebrate');
  await sleep(300);
  await page.screenshot({ path: `${shots}/M-${shot}.png` });
  return { says: await page.locator('h1').innerText(), flashes: await page.evaluate(() => window.__flashes) };
};
const clean = await beat('clean');
check(clean.says === 'You kept the beat!' && clean.flashes === 0 && (await best('RL')).beat[60] === 2, `played on the beat: "${clean.says}"`);
const messy = await beat('wrong-keys', { wrongKeys: true });
check(/only the glowing keys/.test(messy.says) && messy.flashes > 0, `a wrong key after every step: "${messy.says}"`);
const late = await beat('late', { lateMs: 600 });
check(/touches the green line/.test(late.says), `always late: "${late.says}"`);

check(errors.length === 0, `no browser errors ${errors.slice(0, 3).join(' | ')}`);
await context.close();
piano.removeAllListeners('exit');
await switchOff();
