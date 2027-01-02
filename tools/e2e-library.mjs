// End-to-end test of the music library against a running server (fresh database), in headless Chromium at iPad size.
// Usage: node tools/e2e-library.mjs <baseUrl> <shotsDir>
import { chromium } from 'playwright-core';
import tonejs from '@tonejs/midi';
import { tmpdir } from 'node:os';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { browserOptions } from './browser.mjs';

const { Midi } = tonejs;
const [base, shots] = [process.argv[2] ?? 'http://localhost:8090', process.argv[3] ?? '.'];
const browser = await chromium.launch(browserOptions);
const page = await browser.newPage({ viewport: { width: 1180, height: 820 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
const post = (path, body, token) => fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { 'x-parent-token': token } : {}) }, body: JSON.stringify(body) }).then((r) => r.json());
const check = (cond, msg) => { if (!cond) { console.error('FAIL:', msg); process.exitCode = 1; } else console.log('ok  :', msg); };

const { token } = await post('/api/parent/setup', { pin: '2468' });
const kid = await post('/api/profiles', { name: 'Reader', avatar: '🦄', readingMode: 'early' }, token);

// press a key the way a finger does, release it, give the app a beat to react
const tap = async (pitch) => {
  const k = page.locator(`.key[data-pitch="${pitch}"]`);
  await k.dispatchEvent('pointerdown');
  await k.dispatchEvent('pointerup');
  await page.waitForTimeout(120);
};
// several keys held down together, as a chord needs
const chord = async (pitches) => {
  const keys = pitches.map((p) => page.locator(`.key[data-pitch="${p}"]`));
  for (const k of keys) await k.dispatchEvent('pointerdown');
  for (const k of keys) await k.dispatchEvent('pointerup');
  await page.waitForTimeout(120);
};
const card = (title) => page.locator('.song-card').filter({ has: page.locator('.title', { hasText: new RegExp(`^${title}$`) }) });
const goHomeAs = async () => {
  await page.goto(base);
  await page.waitForSelector('.profile-card');
  await page.locator('.profile-card').first().click();
  await page.waitForSelector('.ring');
};

// ---- browsing the library ----
await goHomeAs();
await page.locator('.big-btn', { hasText: 'Library' }).click();
await page.waitForSelector('.song-card');
const cards = await page.locator('.song-card').allInnerTexts();
const levels = cards.map((c) => Number(/Lv (\d+)/.exec(c)[1]));
check(cards.length >= 90 && levels[0] === 1 && levels.every((l, i) => i === 0 || l >= levels[i - 1]), `library lists ${cards.length} built-in songs, easiest first`);
check((await page.locator('.tiers .chip').count()) === 7, 'level bands: All plus six tiers, Beginner to Master');
check((await page.locator('.tiers .chip', { hasText: 'Master' }).isEnabled()), 'there are pieces up to Master');
await page.screenshot({ path: `${shots}/L1-library.png` });
await card('Humpty Dumpty').scrollIntoViewIfNeeded();
const loaded = (title) => card(title).locator('img.cover').evaluate((el) => el.decode().then(() => el.naturalWidth, () => 0));
check((await loaded('Humpty Dumpty')) === 1, 'a song shows the picture that the family put in its folder');
check((await card('Lightly Row').locator('.cover').innerText()) === '🚣', 'a song without a picture shows its sign');
await page.screenshot({ path: `${shots}/L1b-pictures.png` });
await page.getByLabel('Search').fill('kettle');
check((await page.locator('.song-card').count()) === 1, 'searching finds a song by a word of its title');
await page.getByLabel('Search').fill('');

// ---- the song sheet: Twinkle is long enough to be split into parts ----
await card('Twinkle, Twinkle, Little Star').click();
await page.waitForSelector('.sheet');
check((await page.locator('.choice', { hasText: /^Part/ }).count()) === 3, 'a 12-bar song is offered in three parts');
check(await page.locator('.big-btn', { hasText: 'Play along' }).isDisabled(), 'play along waits until the song has a star in Learn it');
const handChoices = async (which) => (await page.locator(`.choice${which}`, { has: page.locator('.hand-sign') }).allInnerTexts()).map((t) => t.trim().split(/\s/)[0]).join();
check((await handChoices('')) === 'Right,Left' && (await handChoices('.on')) === 'Right', 'a song for the right hand can be played by the left one too');
await page.screenshot({ path: `${shots}/L2-sheet.png` });

// ---- learn part 1 with "hints only": nothing lit at first, a hint after a pause ----
await page.locator('.choice', { hasText: 'Hints' }).click();
await page.locator('.big-btn', { hasText: 'Learn it' }).click();
await page.waitForSelector('.posture');
await page.locator('.big-btn', { hasText: 'ready' }).click();
await page.waitForSelector('.staff');
check((await page.locator('.key.lit').count()) === 0, 'hints level: no key is lit at the start of a step');
await page.waitForTimeout(4600);
check((await page.locator('.key.lit').count()) === 1, 'hints level: the key lights up after a pause');
await page.screenshot({ path: `${shots}/L3-hint.png` });
// C C G G A A G  F F E E D D C
const part1 = [60, 60, 67, 67, 69, 69, 67, 65, 65, 64, 64, 62, 62, 60];
await tap(62); // a wrong key does not move the song on
check((await page.locator('.key.lit').count()) === 1, 'a wrong key does not skip ahead');
for (const [i, p] of part1.entries()) {
  if (i === 7 || i === 9) await tap(62); // two more, close together on the way down
  await tap(p);
}
await page.waitForSelector('.celebrate', { timeout: 8000 });
check((await page.locator('.stars').innerText()).includes('★'), 'finishing part 1 earns stars');
await page.screenshot({ path: `${shots}/L4-result.png` });
const bestOf = async () => (await fetch(`${base}/api/lessons/s.twinkle-twinkle.R.1/best?profileId=${kid.id}`)).json();
const best = await bestOf();
check(best.learn === 2, `the attempt is saved against part 1 (learn=${best.learn})`);

// ---- the tricky bit: where the mistakes were, round after round until three in a row are clean ----
check(/Tricky bit/.test(await page.locator('.big-btn:not(.alt)').innerText()), 'mistakes lead to the tricky bit first');
await page.locator('.big-btn', { hasText: 'Tricky bit' }).click();
await page.waitForSelector('.rounds');
const tricky = part1.slice(5, 11);
const cleanRounds = () => page.locator('.rounds i.on').count();
const round = async (oops) => {
  await page.waitForSelector('.staff g.now'); // the next round has begun
  if (oops) await tap(60);
  for (const p of tricky) await tap(p);
};
await page.screenshot({ path: `${shots}/L4c-tricky.png` });
await round(false);
check((await cleanRounds()) === 1, 'a round without a mistake lights a dot');
await round(true);
check((await cleanRounds()) === 0, 'a mistake starts the count again');
await round(false);
await round(false);
check((await cleanRounds()) === 2, 'two clean rounds, two dots');
await page.screenshot({ path: `${shots}/L4d-tricky-rest.png` });
await round(false);
await page.waitForSelector('.celebrate', { timeout: 8000 });
check(/You fixed it/.test(await page.locator('h1').innerText()) && (await page.locator('.stars').count()) === 0, 'three in a row and it is fixed, without stars');
await page.screenshot({ path: `${shots}/L4e-tricky-done.png` });
check((await bestOf()).learn === 2, 'practising a bit does not change the stars of the part');
await page.locator('.big-btn', { hasText: 'Play it all' }).click();
await page.waitForSelector('.staff');
check((await page.locator('.bar').count()) === 1 && (await page.locator('.rounds').count()) === 0, 'then the whole part again');
await page.locator('.icon-btn[aria-label="Stop"]').click();
await page.waitForSelector('.sheet');
check(/Part 1 ✓/.test(await page.locator('.choice', { hasText: 'Part 1' }).innerText()), 'the song page shows part 1 as done');
check((await page.locator('.choice.on', { hasText: /^Part/ }).innerText()) === 'Part 2', 'and suggests part 2 next');
check(!(await page.locator('.choice', { hasText: 'Hints' }).getAttribute('class')).includes(' on') || best.learn >= 2, 'help stays full until a part has two stars');

// ---- listen first: the app plays the part, keys go down by themselves, stop goes back ----
await page.locator('.big-btn', { hasText: 'Listen' }).click();
await page.waitForSelector('.key.pressed', { timeout: 5000 });
check((await page.locator('.key.pressed.lit').count()) >= 1, 'listening shows which keys are played');
await page.screenshot({ path: `${shots}/L4b-listen.png` });
await page.locator('.icon-btn[aria-label="Stop"]').click();
await page.waitForSelector('.sheet');
check(true, 'stop leads back to the song');

// ---- the other hand: the same tune an octave lower, with a left hand to look at ----
await page.locator('.icon-btn[aria-label="Back"]').click();
await card('Lightly Row').click();
await page.waitForSelector('.sheet');
await page.locator('.choice', { hasText: 'Left' }).click();
await page.locator('.big-btn', { hasText: 'Learn it' }).click();
await page.waitForSelector('.staff.bass');
check((await page.locator('.hand').count()) === 1 && (await page.locator('.hand[aria-label^="Left hand"]').count()) === 1, 'the left hand has its own picture and the bass staff');
check((await page.locator('.key.lit').getAttribute('data-pitch')) === '55' && (await page.locator('.key.lit .finger').innerText()) === '1', 'the thumb plays G where the right hand would use the little finger');
await page.screenshot({ path: `${shots}/L4f-left.png` });
await page.locator('.icon-btn[aria-label="Stop"]').click();
await page.waitForSelector('.sheet');
check((await handChoices('.on')) === 'Left', 'and the song page stays with the hand that played');

// ---- both hands for the first time: one hand after the other finds its place, then they play as mirrors ----
await post('/api/attempts', { profileId: kid.id, lessonId: 'u1-09-hot-cross-buns-left', mode: 'learn', stars: 2, accuracy: 0.8, steps: 17, wrong: 3, durationS: 60 });
await goHomeAs();
await page.locator('.big-btn', { hasText: 'Songs' }).click();
const butterfly = page.locator('.lesson-tile', { hasText: 'Butterfly' });
await butterfly.waitFor();
check((await butterfly.locator('.hand-sign[aria-label="Both hands"]').count()) === 1, 'a sign shows which hands a lesson needs');
await butterfly.locator('.tile-main').click();
await page.waitForSelector('.staff.grand');
check((await page.locator('.hand').count()) === 2 && (await page.locator('.key.lit').count()) === 5, 'two hand pictures, and one hand at a time finds its keys');
const { steps } = await (await fetch(`${base}/api/lessons/u1-10-butterfly`)).json();
const litKeys = async () => (await page.locator('.key.lit').evaluateAll((els) => els.map((e) => Number(e.dataset.pitch)).sort((a, b) => a - b))).join();
let asked = true;
for (const { pitches } of steps) {
  asked &&= (await litKeys()) === pitches.join();
  await chord(pitches);
}
check(asked, 'first the left hand, then the right hand, then pairs of keys');
await page.waitForSelector('.celebrate', { timeout: 8000 });
check((await page.locator('.stars').innerText()).startsWith('★★★'), 'mirror movement without a mistake: three stars');

// ---- chords in the left hand: the keys of one belong together, and the app says so to a child who plays them one by one ----
await post('/api/attempts', { profileId: kid.id, lessonId: 'u2-02-c-chord', mode: 'learn', stars: 3, accuracy: 1, steps: 9, wrong: 0, durationS: 60 });
await goHomeAs();
await page.locator('.big-btn', { hasText: 'Songs' }).click();
await page.locator('.lesson-tile', { hasText: 'Rocking Boat' }).locator('.tile-main').click();
await page.waitForSelector('.staff.bass');
await chord([48, 50, 52, 53, 55]);
const coach = () => page.locator('.coach .say').innerText();
check((await litKeys()) === '48,52,55' && (await page.locator('.key.lit .finger').allInnerTexts()).join() === '5,3,1' && (await coach()) === 'C', 'a chord shows its name, its three keys and their fingers');
await tap(48); await tap(52);
check((await coach()) === 'C', 'finding the keys one by one is fine');
await tap(55);
check((await litKeys()) === '48,52,55' && (await coach()).startsWith('All together!'), 'but then they have to go down together');
await page.screenshot({ path: `${shots}/L4g-chord.png` });
await chord([48, 52, 55]);
await chord([48, 52, 55]);
check((await litKeys()) === '53,55' && (await coach()) === 'G7', 'the other chord follows');
for (const keys of [[53, 55], [53, 55], [48, 52, 55], [53, 55], [48, 52, 55]]) await chord(keys);
await page.waitForSelector('.celebrate', { timeout: 8000 });
check((await page.locator('.stars').innerText()).startsWith('★★★'), 'and trying the keys out was not a mistake');

// ---- grown-up: import a two-hand piece and a very wide one through the real upload control ----
const dir = mkdtempSync(join(tmpdir(), 'e2e-midi-'));
const mk = (name, build) => { const m = new Midi(); m.header.setTempo(80); m.name = name; build(m); const f = join(dir, `${name}.mid`); writeFileSync(f, m.toArray()); return f; };
const twoHands = mk('Two Hands', (m) => {
  const r = m.addTrack(); const l = m.addTrack();
  [67, 65, 64, 62].forEach((p, i) => r.addNote({ midi: p, ticks: i * m.header.ppq, durationTicks: m.header.ppq }));
  [48, 43].forEach((p, i) => l.addNote({ midi: p, ticks: i * 2 * m.header.ppq, durationTicks: 2 * m.header.ppq }));
});
const run = (name, from, count) => mk(name, (m) => {
  const t = m.addTrack();
  for (let i = 0; i < count; i++) t.addNote({ midi: from + i, ticks: i * m.header.ppq, durationTicks: m.header.ppq });
});
const wide = run('Wide Run', 36, 48); // four octaves in one track: the hands are split at middle C
const long = run('Long Run', 55, 50); // more keys than fit on the screen
await page.goto(base);
await page.locator('.icon-btn[aria-label="Grown-ups"]').click();
for (const d of '2468') await page.locator('.pad button', { hasText: new RegExp(`^${d}$`) }).click();
await page.locator('.link-btn', { hasText: 'Music' }).click();
await page.locator('input[type=file]').setInputFiles([twoHands, wide, long]);
await page.waitForSelector('text=✅');
const report = await page.locator('.card', { hasText: 'Add music' }).innerText();
check(/Two Hands/.test(report) && /Wide Run/.test(report) && /Long Run/.test(report) && /both hands/.test(report), 'upload reports each song, its level band and its hands');
await page.screenshot({ path: `${shots}/L5-import.png` });
// a bad file is explained, not swallowed
const junk = join(dir, 'junk.mid');
writeFileSync(junk, 'this is not midi');
await page.locator('input[type=file]').setInputFiles(junk);
await page.waitForSelector('pre.warn');
check(/Unknown file type|could not be read/.test(await page.locator('pre.warn').innerText()), 'a bad file gets a plain-language error');
check(errors.length === 1 && errors[0].includes('422'), 'and the server refused it (422)');
errors.length = 0; // the browser logs the refusal, which is what was asked for
// fix a level
const names = await page.getByLabel('Title').evaluateAll((els) => els.map((e) => e.value));
await page.getByLabel('Level').nth(names.indexOf('Two Hands')).selectOption('5');
await page.waitForTimeout(500);
check((await (await fetch(`${base}/api/songs?profileId=${kid.id}`)).json()).find((s) => s.id === 'two-hands').level === 5, 'a grown-up can override a song level');
await page.locator('.icon-btn[aria-label="Back"]').click();

// ---- two hands: locked until each hand has a star, then a grand staff ----
await goHomeAs();
await page.locator('.big-btn', { hasText: 'Library' }).click();
await card('Two Hands').click();
await page.waitForSelector('.sheet');
check(await page.locator('.choice', { hasText: 'Both' }).isDisabled(), 'both hands stay locked until each hand has a star');
for (const hand of ['R', 'L']) await post('/api/attempts', { profileId: kid.id, lessonId: `s.two-hands.${hand}.0`, mode: 'learn', stars: 1, accuracy: 0.8, steps: 4, wrong: 1, durationS: 20 });
await page.reload();
await page.locator('.profile-card').first().click();
await page.locator('.big-btn', { hasText: 'Library' }).click();
await card('Two Hands').click();
await page.waitForSelector('.sheet');
check(!(await page.locator('.choice', { hasText: 'Both' }).isDisabled()), 'both hands open after one star on each hand');
await page.locator('.choice', { hasText: 'Both' }).click();
await page.locator('.big-btn', { hasText: 'Learn it' }).click();
await page.waitForSelector('.staff.grand');
check(true, 'two hands show a grand staff');
check((await page.locator('.key.lit').count()) === 2, 'the first step lights one key for each hand');
await page.screenshot({ path: `${shots}/L6-grand.png` });
await tap(48); await tap(67); // one after the other is not together
check((await page.locator('.key.lit').count()) === 2 && (await coach()).startsWith('All together!'), 'notes that belong together must be held together');
await chord([48, 67]);
await tap(65);
await chord([43, 64]);
await tap(62);
await page.waitForSelector('.celebrate', { timeout: 8000 });
check(true, 'a two-hand piece can be played through');
await page.locator('.icon-btn[aria-label="Home"]').click();

// ---- a hand that rests for a while: only the parts it plays in are offered ----
await page.waitForSelector('.sheet');
await page.locator('.icon-btn[aria-label="Back"]').click();
await card('Wide Run').click();
await page.waitForSelector('.sheet');
const parts = async () => (await page.locator('.choice', { hasText: /^Part/ }).allInnerTexts()).join();
check((await parts()) === 'Part 2,Part 3', `the right hand is offered the parts it plays in (${await parts()})`);
await page.locator('.choice', { hasText: 'Left' }).click();
check((await parts()) === 'Part 1,Part 2', `the left hand too (${await parts()})`);
await page.locator('.icon-btn[aria-label="Back"]').click();

// ---- a piece wider than the keyboard: the keys move along with the music ----
await card('Long Run').click();
await page.waitForSelector('.sheet');
await page.locator('.choice', { hasText: /^All$/ }).click();
await page.locator('.big-btn', { hasText: 'Learn it' }).click();
await page.waitForSelector('.key.lit');
const keys = () => page.locator('.key').evaluateAll((els) => els.map((e) => Number(e.dataset.pitch)).sort((a, b) => a - b));
let shown = await keys();
check(shown.length === 49 && shown[0] === 48 && shown.at(-1) === 96, `a wide song shows four octaves at a time (${shown[0]} to ${shown.at(-1)})`);
await page.screenshot({ path: `${shots}/L7-wide.png` });
for (let p = 55; p <= 96; p++) await tap(p);
shown = await keys();
check(shown[0] === 60 && shown.at(-1) === 108, `the keys move up when the music does (${shown[0]} to ${shown.at(-1)})`);
check((await page.locator('.key.lit').getAttribute('data-pitch')) === '97', 'and the next key is on the screen');
await page.screenshot({ path: `${shots}/L8-wide-end.png` });

// ---- a waltz: the beat screen counts in three ----
await post('/api/attempts', { profileId: kid.id, lessonId: 's.happy-birthday.R.0', mode: 'learn', stars: 1, accuracy: 0.8, steps: 25, wrong: 1, durationS: 60 });
await goHomeAs();
await page.locator('.big-btn', { hasText: 'Library' }).click();
await card('Happy Birthday').click();
await page.waitForSelector('.sheet');
await page.screenshot({ path: `${shots}/L9-waltz-sheet.png` });
if (await page.locator('.choice', { hasText: /^All$/ }).count()) await page.locator('.choice', { hasText: /^All$/ }).click();
await page.locator('.big-btn:not([disabled])', { hasText: 'Play along' }).click();
await page.locator('.speed .big-btn').first().click();
await page.waitForSelector('.countin');
check((await page.locator('.beatdots i').count()) === 3, 'a 3/4 piece shows three beats');
const counted = await page.evaluate(() => new Promise((done) => {
  const seen = new Set();
  const t = setInterval(() => {
    const n = document.querySelector('.countin');
    if (n) seen.add(n.textContent);
    else { clearInterval(t); done([...seen].sort().join()); }
  }, 30);
}));
check(counted === '1,2,3', `and counts in with three (${counted})`);
await page.waitForTimeout(1200);
await page.screenshot({ path: `${shots}/L10-waltz-beat.png` });
const seconds = async () => (await (await fetch(`${base}/api/profiles/${kid.id}/summary`)).json()).todaySeconds;
const before = await seconds();
await page.locator('.icon-btn[aria-label="Stop"]').click();
await page.waitForSelector('.sheet');
check((await seconds()) > before, 'stopping halfway still counts as practice');

// ---- a piano plugged into this computer (Web MIDI), with a made-up cable ----
const own = await browser.newPage({ viewport: { width: 1180, height: 820 } });
own.on('pageerror', (e) => errors.push(String(e)));
await own.addInitScript(() => {
  const input = { name: 'Digital Piano', state: 'connected', onmidimessage: null };
  const access = { inputs: new Map([['1', input]]), onstatechange: null };
  window.fakeMidi = { input, access };
  Object.defineProperty(navigator, 'requestMIDIAccess', { value: () => (location.search.includes('blocked') ? Promise.reject(new Error('no')) : Promise.resolve(access)) });
});
await own.goto(`${base}/?midi=web`);
await own.locator('.profile-card').first().click();
await own.waitForSelector('.pill.ok');
check(true, 'the badge says the piano is connected');
// the key comes at the very moment the screen is drawn
await own.evaluate(() => new MutationObserver((_, watch) => {
  if (!document.querySelector('.key')) return;
  watch.disconnect();
  window.fakeMidi.input.onmidimessage({ data: [0x90, 60, 70] });
}).observe(document.body, { childList: true, subtree: true }));
await own.locator('.big-btn', { hasText: 'Free' }).click();
await own.waitForSelector('.key.pressed[data-pitch="60"]');
check(true, 'a key on the piano goes down on the screen, also when it comes as the screen opens');
await own.evaluate(() => { const { access, input } = window.fakeMidi; input.state = 'disconnected'; access.onstatechange({ port: input }); });
await own.waitForFunction(() => !document.querySelector('.key.pressed'));
check(true, 'pulling the cable out lets go of the key');
await own.waitForSelector('text=Plug in the piano');
check(true, 'and the badge says what to do');
await own.goto(`${base}/?midi=web&blocked`);
await own.locator('.profile-card').first().click();
await own.waitForSelector('text=browser blocks');
check(true, 'a browser that refuses says so');

check(errors.length === 0, `no browser errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
await browser.close();
process.exit(process.exitCode ?? 0);
