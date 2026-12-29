// End-to-end smoke test against a running server: drives the real web app in headless Chromium at iPad size
// while the emulator plays through the real Piano Node connection. Usage: node tools/e2e-smoke.mjs <baseUrl> <shotsDir>
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { browserOptions } from './browser.mjs';

const exited = (proc) => (proc.exitCode !== null ? Promise.resolve() : new Promise((r) => proc.on('exit', r)));
const [base, shots] = [process.argv[2] ?? 'http://localhost:8090', process.argv[3] ?? '.'];
const browser = await chromium.launch(browserOptions);
const page = await browser.newPage({ viewport: { width: 1180, height: 820 } });
// A wrong-note flash lasts under half a second, so record it instead of polling for it. The same for what the voice says.
await page.addInitScript(() => {
  window.__sawWrong = false;
  window.__said = [];
  const speak = speechSynthesis.speak.bind(speechSynthesis);
  speechSynthesis.speak = (words) => { window.__said.push(words.text); speak(words); };
  new MutationObserver(() => { if (document.querySelector('.key.wrong')) window.__sawWrong = true; }).observe(document, { subtree: true, attributes: true, childList: true });
});
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
const post = (path, body, token) => fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { 'x-parent-token': token } : {}) }, body: JSON.stringify(body) }).then((r) => r.json());
const check = (cond, msg) => { if (!cond) { console.error('FAIL:', msg); process.exitCode = 1; } else console.log('ok  :', msg); };

const { token } = await post('/api/parent/setup', { pin: '2468' });
await post('/api/profiles', { name: 'Lion', avatar: '🦁', readingMode: 'pre', dailyGoalMin: 10 }, token);
await post('/api/profiles', { name: 'Unicorn', avatar: '🦄', readingMode: 'early', dailyGoalMin: 15 }, token);

await page.goto(base);
await page.waitForSelector('.profile-card');
await page.screenshot({ path: `${shots}/1-picker.png` });
check((await page.locator('.profile-card').count()) === 2, 'picker shows both children');

await page.locator('.profile-card', { hasText: 'Lion' }).click();
await page.waitForSelector('.stop');
await page.waitForTimeout(400);
await page.screenshot({ path: `${shots}/2-home.png` });
check((await page.locator('.stop').count()) === 4, "today's path has three new lessons and a free choice");
check((await page.locator('.stop:disabled').count()) === 2, 'the second and third lesson wait for the one before');
check((await page.locator('.stop b, .stop .title').count()) === 0, 'the pre-reader path has pictures only');

await page.locator('.big-btn:not(.alt)').click();
await page.waitForSelector('.posture');
check((await page.locator('.posture .point').count()) === 4, 'a posture check comes before the first song of the day');
await page.locator('.big-btn', { hasText: 'ready' }).click();
await page.waitForSelector('.keyboard .key.lit');
await page.screenshot({ path: `${shots}/3-lesson-first-key.png` });
check((await page.locator('.key.lit').count()) === 5, 'hand-position step: the five finger keys glow');
check((await page.locator('.hand').count()) === 1, 'a hand picture shows which finger goes where');
check((await page.locator('.coach .say').innerText()) === '', 'pre-reader sees no written instructions');
check((await page.locator('.staff').count()) === 0, 'the pre-reader lesson hides the written score');

// The emulator is the real piano path: node -> server hub -> this browser.
const emu = spawn('npx', ['tsx', 'tools/emulator.ts', '--server', base.replace('http', 'ws'), '--token', process.env.NODE_TOKEN ?? '', '--lesson', 'u1-01-middle-c', '--tempo', '350', '--mistakes', '1', '--delay', '500'], { stdio: 'inherit' });
await page.waitForSelector('.celebrate', { timeout: 15000 });
await page.waitForTimeout(500);
await page.screenshot({ path: `${shots}/5-result.png` });
check(await page.evaluate(() => window.__sawWrong), 'wrong key flashed, and the lesson still finished');
const stars = await page.locator('.stars').innerText();
check(stars.includes('★'), 'result screen shows stars');
await exited(emu);

// the hand-position step comes first: the glowing keys are all five fingers' keys
// (checked at the start, see below), then keep-the-beat follows the learn lesson.
await page.locator('button', { hasText: 'Beat' }).click();
await page.waitForSelector('.speed');
check((await page.locator('.speed .big-btn').count()) === 3, 'keep-the-beat offers slow, medium and normal speed');
check((await page.locator('.speed .big-btn:disabled').count()) === 2, 'faster speeds are locked until the slower one has two stars');
const back = await page.getByLabel('Back').boundingBox();
check(back.x < 40 && back.y < 40, `the way back is in the corner, not on top of a speed (at ${Math.round(back.x)}, ${Math.round(back.y)})`);

// One round of keep-the-beat at a tempo step (button index 0 slow, 1 medium, 2 normal), played on the beat by the emulator.
const playBeat = async (speed, nth, shot) => {
  const lead = Math.round(1000 / speed + 100); // one beat after the last count-in number appears, plus a little slack
  const em = spawn('npx', ['tsx', 'tools/emulator.ts', '--rhythm', '--lesson', 'u1-01-middle-c', '--server', base.replace('http', 'ws'), '--token', process.env.NODE_TOKEN ?? '', '--lead', String(lead), '--speed', String(speed)], { stdio: ['pipe', 'pipe', 'inherit'] });
  await new Promise((ready) => em.stdout.once('data', ready)); // it is connected and waits for the count-in
  await page.locator('.speed .big-btn').nth(nth).click();
  await page.waitForSelector('.lane .bubble');
  if (shot) {
    check((await page.locator('.lane .bubble').count()) === 4, 'keep-the-beat shows one falling note per note');
    check(await page.locator('.hand').count() === 1, 'hand picture is shown while keeping the beat');
    await page.screenshot({ path: `${shots}/5b-beat-countin.png` });
  }
  await page.waitForFunction(() => document.querySelector('.countin')?.textContent === '4', null, { timeout: 20000 });
  em.stdin.write('go\n');
  if (shot) { await page.waitForTimeout(1800); await page.screenshot({ path: `${shots}/5c-beat-playing.png` }); }
  await page.waitForSelector('.celebrate', { timeout: 40000 });
  await exited(em);
};
await playBeat(0.6, 0, true);
check((await page.locator('.stars').innerText()).includes('★'), 'keep-the-beat finishes with stars');
check(await page.evaluate(() => window.__said.at(-1)) === 'You kept the beat!', 'and the voice says how it went');
const best1 = await (await fetch(`${base}/api/lessons/u1-01-middle-c/best?profileId=1`)).json();
check(best1.beat[60] === 2, `slow play earns at most two stars (got ${best1.beat[60]})`);
await page.locator('.big-btn', { hasText: 'Again' }).click();
await page.waitForSelector('.speed');
check((await page.locator('.speed .big-btn:disabled').count()) === 1, 'two stars at slow opens medium');
await playBeat(0.8, 1);
await page.locator('.big-btn', { hasText: 'Again' }).click();
await page.waitForSelector('.speed');
check((await page.locator('.speed .big-btn:disabled').count()) === 0, 'two stars at medium opens normal');
await playBeat(1, 2);
const sumBeat = await (await fetch(`${base}/api/lessons?profileId=1`)).json();
check(sumBeat[0].beatStars >= 2, `played on the beat at normal speed earns beat stars (beatStars=${sumBeat[0].beatStars})`);

await Promise.all([page.waitForRequest((r) => r.url().endsWith('/api/lessons/u1-02-c-and-d')), page.locator('.big-btn', { hasText: 'Next' }).click()]);
await page.waitForSelector('.keyboard .key.lit');
check(true, "Next opens the second stop on today's path");

// without a piano: a mouse cannot hold five keys, so they may come one after the other
for (const pitch of [60, 62, 64, 65]) await page.locator(`.key[data-pitch="${pitch}"]`).click({ force: true }); // a glowing key moves a little
await page.waitForTimeout(200);
await page.screenshot({ path: `${shots}/5d-four-keys-found.png` });
check((await page.locator('.key.pressed.found').count()) === 4, 'keys that were clicked one after the other stay down');
await page.keyboard.press('g');
await page.waitForFunction(() => document.querySelectorAll('.key.lit').length === 1);
check((await page.locator('.key.pressed').count()) === 0, 'the last one, from the computer keyboard, starts the song');

// touch input on the on-screen keyboard (no piano needed)
await page.locator('.icon-btn[aria-label="Stop"]').click();
await page.waitForSelector('.stop.done');
await page.waitForTimeout(400);
await page.screenshot({ path: `${shots}/6-home-one-done.png` });
check((await page.locator('.stop.done').count()) === 1 && (await page.locator('.stop').nth(1).isEnabled()), 'the first stop is ticked and the second is open');
await page.locator('.big-btn', { hasText: 'Free play' }).click();
await page.waitForSelector('.keyboard');
await page.waitForTimeout(1200);
await page.locator('.keyboard .key').first().click();
await page.screenshot({ path: `${shots}/6-free-play.png` });
await page.locator('.icon-btn[aria-label="Back"]').click();
await page.waitForSelector('.stop.done');
check((await page.locator('.stop').last().getAttribute('class')).includes('done'), 'free play ticks the free choice');

const sum = await (await fetch(`${base}/api/profiles/1/summary`)).json();
check(sum.totalStars >= 1, `progress saved (stars=${sum.totalStars})`);
check(sum.todaySeconds >= 0, `practice time tracked (${sum.todaySeconds}s)`);

// a child who reads gets words on the path as well
await page.goto(base);
await page.locator('.profile-card', { hasText: 'Unicorn' }).click();
await page.waitForSelector('.stop');
await page.waitForTimeout(400);
await page.screenshot({ path: `${shots}/6b-home-reader.png` });
check((await page.locator('.stop').first().innerText()).includes('Find Middle C'), 'the reader sees the names of the songs');

// parent area
await page.goto(base);
await page.locator('.icon-btn', { hasText: '⚙️' }).click();
for (const d of '2468') await page.locator('.pad button', { hasText: d }).first().click();
await page.waitForSelector('.cards');
await page.screenshot({ path: `${shots}/7-parent.png` });
check(true, 'parent PIN opens the dashboard');
check(errors.length === 0, `no browser errors ${errors.slice(0, 3).join(' | ')}`);
await browser.close();
