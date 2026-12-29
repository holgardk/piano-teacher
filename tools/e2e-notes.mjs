// End-to-end test of the note game and the colors of the notes against a running server (fresh database), in headless
// Chromium at the size of a small laptop. Usage: node tools/e2e-notes.mjs <baseUrl> <shotsDir>
import { chromium } from 'playwright-core';
import { browserOptions } from './browser.mjs';

const [base, shots] = [process.argv[2] ?? 'http://localhost:8090', process.argv[3] ?? '.'];
const browser = await chromium.launch(browserOptions);
const page = await browser.newPage({ viewport: { width: 1080, height: 720 } });
await page.addInitScript(() => {
  window.__said = [];
  const speak = speechSynthesis.speak.bind(speechSynthesis);
  speechSynthesis.speak = (words) => { window.__said.push(words.text); speak(words); };
});
await page.clock.install(); // the pauses of the game are skipped with runFor()
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
const call = (method, path, body, token) => fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(token ? { 'x-parent-token': token } : {}) }, body: body && JSON.stringify(body) }).then((r) => r.json());
const check = (cond, msg) => { if (!cond) { console.error('FAIL:', msg); process.exitCode = 1; } else console.log('ok  :', msg); };

const { token } = await call('POST', '/api/parent/setup', { pin: '2468' });
const reader = await call('POST', '/api/profiles', { name: 'Reader', avatar: '🦄', readingMode: 'early' }, token);
const lion = await call('POST', '/api/profiles', { name: 'Lion', avatar: '🦁', readingMode: 'pre' }, token);

const tap = async (pitch) => {
  const k = page.locator(`.key[data-pitch="${pitch}"]`);
  await k.dispatchEvent('pointerdown');
  await k.dispatchEvent('pointerup');
  await page.waitForTimeout(60);
};
const lit = () => page.locator('.key.lit').evaluateAll((keys) => keys.map((k) => Number(k.dataset.pitch)));
const said = () => page.evaluate(() => window.__said.at(-1));
const goHomeAs = async (name) => {
  await page.goto(base);
  await page.locator('.profile-card', { hasText: name }).click();
  await page.waitForSelector('.stop');
};
const sitDown = async () => {
  await page.locator('.posture').waitFor();
  await page.locator('.big-btn', { hasText: 'ready' }).click();
};

/** The question on the screen: which card, and is it new, asked, or are the right keys glowing after a mistake? */
const question = async () => {
  const q = page.locator('.question');
  return { card: await q.getAttribute('data-card'), state: await q.getAttribute('data-state') };
};
/** A right key for a card. */
const EAR = { 'ear.high': 72, 'ear.low': 48, 'key.star': 60, 'ear.up': 72, 'ear.down': 48 };
const keyOf = (card) => EAR[card] ?? (card.startsWith('key.') ? 60 : 0) + Number(card.split('.')[1]);
const answer = async () => {
  await tap(keyOf((await question()).card));
  await page.clock.runFor(1400); // the name of the note is heard, then the next question comes
  await page.waitForTimeout(60);
};
/** Is every picture at the end of a round inside the window? */
const fits = () => page.locator('.album > div').evaluateAll((all) => all.every((d) => { const r = d.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; }));
const playToTheEnd = async () => {
  for (let i = 0; i < 40 && (await page.locator('.question').count()); i++) await answer();
  await page.locator('.album').waitFor();
};

// ---- a child who reads: written notes ----
await goHomeAs('Reader');
await page.locator('.big-btn', { hasText: 'Note game' }).click();
await sitDown();
await page.locator('.question').waitFor();
let q = await question();
check(q.card === 'treble.60' && q.state === 'new' && String(await lit()) === '60', 'the first card is new: the key of middle C glows at once');
check((await page.locator('.question .head').getAttribute('style')) === null, 'the note of the question is black');
await page.clock.runFor(100);
check((await said()).startsWith('This is Middle C.'), 'the voice names a new note and says where it sits');
await page.screenshot({ path: `${shots}/N1-new-note.png` });
await answer();
check((await question()).card === 'treble.67', 'a second new note follows, so that there is something to tell apart');
await answer();
q = await question();
check(q.state === 'ask' && (await lit()).length === 0, 'then the first question: no key glows');
check((await page.locator('.coach .say').innerText()) === 'Which note is this? Play it!', 'a child who reads sees the question in writing');
await page.screenshot({ path: `${shots}/N2-question.png` });
await tap(48);
check((await question()).state === 'help' && String(await lit()) === String(keyOf(q.card)), 'after a wrong key the right one glows');
check((await page.locator('.bar > div').getAttribute('style')) === 'width: 0%;', 'the game waits for the right key');
await tap(keyOf(q.card));
check((await question()).state === 'found' && (await page.locator('.word').count()) === 1, 'the right key shows the name of the note');
await page.getByLabel('Say it again').click();
await page.clock.runFor(1400);
await page.waitForTimeout(60);
check((await question()).state !== 'found', 'the next question comes, also after a tap on the speaker in the pause');
await page.clock.runFor(8100);
await page.waitForTimeout(60);
check((await question()).state === 'help' && (await lit()).length === 1, 'after a long pause the key glows by itself');
await playToTheEnd();
check((await page.locator('.album > div').count()) === 24 && (await page.locator('.album .begun').count()) >= 3, 'the end shows all 24 notes, and those the child has begun');
check((await page.locator('.album .known').count()) === 0, 'nothing counts as known on the first day');
check(await fits(), 'all of them fit on the screen');
await page.waitForTimeout(700);
await page.screenshot({ path: `${shots}/N3-end.png` });
let states = await call('GET', `/api/profiles/${reader.id}/notes`);
check(states['treble.60'] && Object.keys(states).length === (await page.locator('.album .begun').count()), 'the answers are saved');
await page.locator('.big-btn', { hasText: 'Again' }).click();
await page.locator('.question').waitFor();
check((await question()).card in states || (await question()).state === 'new', 'another round goes on with the same notes');
await answer();
await page.getByLabel('Stop').click();
await page.waitForSelector('.ring');

// ---- the colors of the notes in the songs ----
const known = Object.fromEntries(['treble.60', 'treble.64', 'treble.67'].map((id) => [id, { run: 4, days: 2, day: '2026-01-02', known: true }]));
await page.route(`**/api/profiles/${reader.id}/notes`, (r) => r.fulfill({ json: known }));
/** The heads of a song: how many have the color of their key, and how many are black? */
const heads = async (shot) => {
  await goHomeAs('Reader');
  await page.locator('.big-btn', { hasText: 'Library' }).click();
  await page.locator('.song-card').filter({ has: page.locator('.title', { hasText: /^Lightly Row$/ }) }).click();
  await page.locator('.big-btn', { hasText: 'Learn it' }).click();
  await page.locator('.staff .head').first().waitFor();
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${shots}/${shot}.png` });
  const fills = await page.locator('.staff .head').evaluateAll((all) => all.map((h) => (h.style.getPropertyValue('--c') ? 'color' : 'black')));
  return { color: fills.filter((f) => f === 'color').length, black: fills.filter((f) => f === 'black').length };
};
let n = await heads('N4-fading');
check(n.color > 0 && n.black > 0, `known notes are black in the songs, the others still have their color (${n.black} black, ${n.color} in color)`);

const setColors = async (choice) => {
  await page.goto(base);
  await page.getByLabel('Grown-ups').click();
  for (const d of '2468') await page.locator('.pad button', { hasText: d }).click();
  await page.locator('.link-btn', { hasText: 'Children' }).click();
  const select = page.locator('label', { hasText: 'Notes in the songs' }).locator('select');
  await select.first().waitFor();
  check((await select.count()) === 2 && (await select.nth(1).isDisabled()), 'the setting is there for each child, and rests while a child does not read');
  await select.first().selectOption(choice);
  await page.waitForTimeout(300);
};
await setColors('black');
await page.screenshot({ path: `${shots}/N5-setting.png` });
n = await heads('N6-black');
check(n.color === 0 && n.black > 0, '"always black" turns every note black');
await setColors('color');
n = await heads('N7-color');
check(n.black === 0 && n.color > 0, '"always in color" keeps every color');
check((await call('GET', '/api/profiles'))[0].noteColors === 'color', 'the setting is saved');

// ---- a child who does not read yet, along the path of the day ----
const lesson = (kind, id, done = false) => ({ kind, id, done, mode: 'learn', help: 'full', title: id, icon: '🚶', hands: 'R' });
const path = [lesson('warmup', 'u1-03-five-finger-walk', true), { kind: 'game', done: false }, lesson('review', 'u1-01-middle-c'), lesson('new', 'u1-04-hot-cross-buns'), { kind: 'fun', done: false }];
await page.route(`**/api/profiles/${lion.id}/plan`, (r) => r.fulfill({ json: path }));
await goHomeAs('Lion');
await page.waitForTimeout(400);
await page.clock.runFor(100);
check((await page.locator('.stop').count()) === 5 && (await page.locator('.stop b').count()) === 0, "the game is a stop on today's path, with a picture only");
check((await said()) === "Let's play the note game!", 'the voice says that the game is next');
await page.screenshot({ path: `${shots}/N8-path.png` });
await page.locator('.big-btn', { hasText: 'Play' }).first().click();
await sitDown();
await page.locator('.question').waitFor();
await page.clock.runFor(1700);
q = await question();
check(q.card === 'ear.high' && (await said()).startsWith('That is high'), 'the first card is a sound: high, like a little bird');
check((await page.locator('.question').innerText()).replace(/\s/g, '') === '🐻👂🐦' && (await page.locator('.question .faint').innerText()) === '🐻', 'the two answers are pictures: low on the left, high on the right');
await page.screenshot({ path: `${shots}/N9-high.png` });
const words = [];
for (let i = 0; i < 40 && (await page.locator('.question').count()); i++) {
  await page.clock.runFor(1700); // hear the sounds and the question first
  words.push(await page.locator('.coach .say').innerText(), ...(await page.locator('.staff').count() ? ['staff'] : []));
  if (i === 6) await page.screenshot({ path: `${shots}/N10-by-ear.png` });
  await answer();
}
await page.locator('.album').waitFor();
check(words.length > 12 && words.every((w) => w === ''), 'a child who does not read gets no text and no written notes');
check((await page.evaluate(() => window.__said)).includes('Was that high or low? Play one like it.'), 'the voice asks the questions');
check((await page.locator('.album > div').count()) === 12 && (await page.locator('h1').count()) === 0, 'the end shows twelve pictures and no heading');
await page.waitForTimeout(700);
await page.screenshot({ path: `${shots}/N11-end-by-ear.png` });
await page.locator('.big-btn', { hasText: 'Next' }).click();
await page.locator('.keyboard .key.lit').first().waitFor();
check((await page.locator('.coach').count()) === 1 && (await page.locator('.question').count()) === 0, "the way on is the next stop on today's path");

// ---- what grown-ups see ----
await page.goto(base);
await page.getByLabel('Grown-ups').click();
for (const d of '2468') await page.locator('.pad button', { hasText: d }).click();
await page.locator('.card').first().waitFor();
await page.screenshot({ path: `${shots}/N12-progress.png` });
const [one, two] = await page.locator('.card').allInnerTexts();
check(/Knows 0 of 24 written notes/.test(one) && /Note game · \d+% right at once/.test(one), 'the progress of a reader counts written notes');
check(/Knows 0 of 12 sounds and keys/.test(two) && /Note game · 100% right at once/.test(two), 'the progress of a pre-reader counts sounds and keys');

check(errors.length === 0, `no errors in the browser${errors.length ? `: ${errors.join(' | ')}` : ''}`);
await browser.close();
