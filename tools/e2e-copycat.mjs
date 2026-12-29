// End-to-end test of the copycat game against a running server (fresh database), in headless Chromium at the size of a
// small laptop. Usage: node tools/e2e-copycat.mjs <baseUrl> <shotsDir>
import { chromium } from 'playwright-core';
import { browserOptions } from './browser.mjs';

const [base, shots] = [process.argv[2] ?? 'http://localhost:8090', process.argv[3] ?? '.'];
const browser = await chromium.launch(browserOptions);
const page = await browser.newPage({ viewport: { width: 1080, height: 720 } });
await page.addInitScript(() => {
  window.__said = [];
  const speak = speechSynthesis.speak.bind(speechSynthesis);
  speechSynthesis.speak = (words) => { window.__said.push(words.text); speak(words); };
  // the first of the three waves of a note has its pitch
  window.__played = [];
  const start = OscillatorNode.prototype.start;
  OscillatorNode.prototype.start = function (when) {
    if (this.type === 'triangle') window.__played.push({ pitch: Math.round(69 + 12 * Math.log2(this.frequency.value / 440)), at: performance.now() });
    return start.call(this, when);
  };
});
await page.clock.install();
await page.clock.pauseAt(Date.now() + 1000); // the clock of the app stands still and only goes on with pass(): every rhythm is exact
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
const call = (method, path, body, token) => fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(token ? { 'x-parent-token': token } : {}) }, body: body && JSON.stringify(body) }).then((r) => r.json());
const check = (cond, msg) => { if (!cond) { console.error('FAIL:', msg); process.exitCode = 1; } else console.log('ok  :', msg); };

const { token } = await call('POST', '/api/parent/setup', { pin: '2468' });
const reader = await call('POST', '/api/profiles', { name: 'Reader', avatar: '🦄', readingMode: 'early' }, token);
const lion = await call('POST', '/api/profiles', { name: 'Lion', avatar: '🦁', readingMode: 'pre' }, token);

const pass = async (ms) => {
  await page.clock.runFor(ms);
  await page.waitForTimeout(30);
};
/** Wait for something that the server sends or that is drawn a moment later. */
const come = async (selector) => {
  for (let i = 0; i < 100 && !(await page.locator(selector).count()); i++) await pass(20);
  await page.locator(selector).first().waitFor();
  await pass(40);
};
const tap = async (pitch) => {
  const k = page.locator(`.key[data-pitch="${pitch}"]`);
  await k.dispatchEvent('pointerdown');
  await k.dispatchEvent('pointerup');
};
const lit = () => page.locator('.key.lit').evaluateAll((keys) => keys.map((k) => Number(k.dataset.pitch)));
const said = () => page.evaluate(() => window.__said.at(-1));
const text = () => page.locator('.coach .say').innerText();
const bar = () => page.locator('.bar > div').getAttribute('style');
const goHomeAs = async (name) => {
  await page.goto(base);
  await come('.profile-card');
  await page.locator('.profile-card', { hasText: name }).click();
  await come('.stop');
};
const sitDown = async () => {
  await come('.posture');
  await page.locator('.big-btn', { hasText: 'ready' }).click();
};

/** What there is to copy, and how far it has come. */
const copy = async () => {
  const q = page.locator('.question');
  const numbers = async (name) => (await q.getAttribute(name)).split(' ').map(Number);
  return { state: await q.getAttribute('data-state'), step: await q.getAttribute('data-step'), pitches: await numbers('data-pitches'), beats: await numbers('data-beats'), marks: await page.locator('.trail .on').count() };
};
/** Let the app play until it is the child's turn. */
const hear = async () => {
  for (let i = 0; i < 200 && (await copy()).state === 'listen'; i++) await pass(100);
};
/** Tap a rhythm: one press, then the length of the note. */
const rhythm = async (beats, speed = 1) => {
  for (const [i, b] of beats.entries()) {
    await tap(60);
    if (i < beats.length - 1) await page.clock.runFor((b * 600) / speed);
  }
  await page.waitForTimeout(30);
};
/** Copy it the right way, and wait for what comes after it. */
const right = async () => {
  await hear();
  const { step, pitches, beats } = await copy();
  if (step.startsWith('tap')) {
    await rhythm(beats);
    await pass(900);
  } else for (const p of pitches) await tap(p);
  await pass(20);
  const { state } = await copy();
  await pass(1400);
  return state === 'right';
};
const finish = async () => {
  let fine = true;
  for (let i = 0; i < 12 && (await page.locator('.question').count()); i++) fine = (await right()) && fine;
  await come('.stairs');
  await page.waitForTimeout(700);
  return fine;
};
/** Is all of it inside the window, one beside the other? */
const inside = (selector) =>
  page.locator(selector).evaluateAll((all) => {
    const boxes = all.map((d) => d.getBoundingClientRect());
    return boxes.length > 0 && boxes.every((r, i) => r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight && (i === 0 || r.top >= boxes[i - 1].bottom || r.left >= boxes[i - 1].right - 1));
  });

// ---- a child who reads ----
await goHomeAs('Reader');
check((await inside('.menu .big-btn')) && (await page.locator('.menu .big-btn').count()) === 5, 'the five buttons on the first screen fit into the window');
await page.screenshot({ path: `${shots}/C1-home.png` });
await page.locator('.big-btn', { hasText: 'Copycat' }).click();
await sitDown();
await come('.question');
let c = await copy();
check(c.step === 'tap.1' && c.state === 'listen' && (await lit()).length === 0, 'the game starts with a rhythm of the first step: the app plays, and no key glows');
check((await said()).startsWith('Be a copycat!') && (await text()) === (await said()), 'the voice says how it goes, and a child who reads sees it in writing');
await page.evaluate(() => { window.__played = []; });
await pass(4400);
check((await copy()).marks === 1, 'the marks fill while the app plays');
await page.screenshot({ path: `${shots}/C2-listen.png` });
const played = async () => {
  const notes = await page.evaluate(() => window.__played);
  return { pitches: notes.map((n) => n.pitch), beats: notes.slice(1).map((n, i) => (n.at - notes[i].at) / 600) };
};
await hear();
let p = await played();
check(String(p.pitches) === String(c.pitches) && String(p.beats.map((b) => b.toFixed(2))) === String(c.beats.slice(0, -1).map((b) => b.toFixed(2))), 'the app has played the rhythm on middle C, exactly in time');
c = await copy();
check(c.state === 'turn' && c.marks === 0 && String(await lit()) === '60' && (await text()) === 'Your turn!' && (await said()) === 'Your turn!', "then it is the child's turn: middle C glows");
await page.screenshot({ path: `${shots}/C3-your-turn.png` });
await rhythm(c.beats);
check((await copy()).marks === c.beats.length, 'every tap fills a mark');
await pass(900);
check((await copy()).state === 'right' && (await text()) === 'Yes!' && (await page.locator('.question').innerText()).includes('😺'), 'the right rhythm makes the cat happy');
await page.screenshot({ path: `${shots}/C4-right.png` });
await page.getByLabel('Play it again').click();
await pass(1400);
check((await copy()).state === 'listen' && (await bar()) === 'width: 12.5%;', 'the next one comes, also after a tap on the speaker in the pause');

// a rhythm that goes wrong three times
c = await copy();
await tap(60);
await tap(60);
await hear();
check((await copy()).marks === 0 && (await copy()).state === 'turn', 'keys pressed while the app plays do not count');
await rhythm(c.beats.slice(1));
await pass(2600);
check((await copy()).state === 'listen' && (await said()).startsWith('Almost!') && (await bar()) === 'width: 12.5%;', 'a wrong rhythm: the app plays it again');
const widths = await page.locator('.trail i').evaluateAll((all) => all.map((i) => i.offsetWidth));
check(widths.every((w, i) => c.beats.every((b, j) => Math.sign(b - c.beats[i]) === Math.sign(widths[j] - w))), 'and now shows which notes are long and which are short');
await pass(2600);
await page.screenshot({ path: `${shots}/C5-long-and-short.png` });
for (let i = 0; i < 2; i++) {
  await hear();
  await rhythm(c.beats.slice(1));
  await pass(2600);
}
check((await copy()).state === 'on' && (await said()).startsWith('Good try!'), 'after three tries another one comes');
await pass(2700);
check((await copy()).state === 'listen' && (await page.locator('.trail.long').count()) === 0 && (await bar()) === 'width: 25%;', 'and it starts without help');

// a child who does not know how to go on
await hear();
await pass(8100);
check((await copy()).state === 'listen' && (await page.locator('.trail.long').count()) === 0, 'after a long pause the app plays it once more');
await hear();
c = await copy();
await rhythm(c.beats, 0.6);
await pass(1500);
check((await copy()).state === 'right', 'the right rhythm counts at a slower speed too');
await pass(1400);
check(await right(), 'a fourth rhythm');

// tunes
c = await copy();
check(c.step === 'tune.1' && c.state === 'listen' && (await said()).startsWith('Now a little tune') && (await bar()) === 'width: 50%;', 'half of the round is tunes');
await hear();
check(String(await lit()) === String(c.pitches[0]) && (await page.locator('.key.lit .finger').innerText()) === String({ 60: 1, 64: 3, 67: 5 }[c.pitches[0]]), 'the first key of a tune glows, with its finger');
check((await page.locator('.coach .hand-sign').getAttribute('aria-label')) === 'Right hand', 'a picture shows the hand');
await page.screenshot({ path: `${shots}/C6-tune.png` });
await tap(c.pitches[0]);
await pass(20);
check((await copy()).marks === 1 && (await lit()).length === 0, 'the others are found by ear');
await tap(c.pitches[1]);
await pass(20);
await page.screenshot({ path: `${shots}/C7-found.png` });
for (const pitch of c.pitches.slice(2)) await tap(pitch);
await pass(20);
check((await copy()).state === 'right', 'the last right key ends the tune');
await pass(1400);
c = await copy();
check((await said()) === 'Left hand!' && c.pitches.every((x) => x >= 48 && x <= 55), 'the left hand has the next tune');
await hear();
for (let i = 0; i < 3; i++) await tap(c.pitches[0] + 1);
await pass(20);
check((await copy()).state === 'listen' && (await said()) === 'Listen again, and watch the keys.', 'after three wrong keys the app plays it again');
await page.evaluate(() => { window.__played = []; });
const seen = [];
for (let i = 0; i < 100 && (await copy()).state === 'listen'; i++) {
  await pass(100);
  if ((await copy()).state === 'listen') seen.push(...(await lit()));
  if ((await copy()).marks === 2 && !seen.shot) { seen.shot = true; await page.screenshot({ path: `${shots}/C8-watch.png` }); }
}
p = await played();
check(String(p.pitches) === String(c.pitches) && String([...new Set(seen)].sort()) === String([...new Set(c.pitches)].sort()), 'and its keys light up');
const next = [];
for (const pitch of c.pitches) {
  next.push(...(await lit()));
  await tap(pitch);
  await pass(20);
}
check(String(next) === String(c.pitches) && (await copy()).state === 'right', 'then the next key glows each time');
await pass(1400);
check(await finish(), 'the last two tunes');
check((await page.locator('h1').innerText()) === 'Good work, copycat!' && (await page.locator('.stairs i').count()) === 10 && (await page.locator('.stairs .known').count()) === 0, 'the end shows the stairs of rhythms and tunes');
let climbs = await call('GET', `/api/profiles/${reader.id}/copycat`);
check(JSON.stringify(climbs) === '{"tap":{"done":0,"run":2},"tune":{"done":0,"run":2}}', 'the answers are saved: right at once is what counts');

await page.locator('.big-btn', { hasText: 'Again' }).click();
await come('.question');
check(await finish(), 'a round without a mistake');
check((await page.locator('h1').innerText()) === 'Hooray! You climbed higher!' && (await page.locator('.stairs .new').count()) === 4 && (await inside('.stairs i')), 'climbs the stairs, and all of them fit on the screen');
await page.screenshot({ path: `${shots}/C9-stairs.png` });

await page.locator('.big-btn', { hasText: 'Again' }).click();
await come('.question');
await hear();
await rhythm([1, 1, 1, 1, 1, 1, 1, 1, 1]);
await pass(900);
await right();
await page.getByLabel('Stop').click();
await come('.ring');
climbs = await call('GET', `/api/profiles/${reader.id}/copycat`);
check(climbs.tap.done === 2 && climbs.tune.done === 2, 'a miss and a stop in the middle take nothing away');

// ---- the top of the stairs, in the window of a laptop and of an upright tablet ----
await page.route(`**/api/profiles/${reader.id}/copycat`, (r) => r.fulfill({ json: { tap: { done: 4, run: 0 }, tune: { done: 5, run: 2 } } }));
await goHomeAs('Reader');
await page.locator('.big-btn', { hasText: 'Copycat' }).click();
await come('.question');
await right();
await hear();
c = await copy();
check(c.step === 'tap.4', 'the last step has long rhythms');
await rhythm(c.beats.slice(1));
await pass(2600);
await pass(3000);
for (const [name, width, height] of [['laptop', 1080, 720], ['tablet', 820, 1180]]) {
  await page.setViewportSize({ width, height });
  await page.waitForTimeout(100);
  check((await inside('.question > *')) && (await inside('.trail i')) && (await inside('.white')), `they fit on the screen of a ${name}, also with help`);
  await page.screenshot({ path: `${shots}/C10-long-${name}.png` });
}
check(await finish(), 'a round at the top');
check((await page.locator('h1').innerText()) === 'Hooray! You climbed to the top!' && (await page.locator('.stairs .known').count()) === 10 && (await inside('.stairs i')), 'the stairs are climbed, on the tablet too');
await page.screenshot({ path: `${shots}/C11-top-tablet.png` });
await goHomeAs('Reader');
check(await inside('.menu .big-btn'), 'the first screen fits on the tablet as well');
await page.setViewportSize({ width: 1080, height: 720 });

// ---- a child who does not read yet, along the path of the day ----
const lesson = (kind, id, done = false) => ({ kind, id, done, mode: 'learn', help: 'full', title: id, icon: '🚶', hands: 'R' });
const path = [lesson('warmup', 'u1-03-five-finger-walk', true), { kind: 'copycat', done: false }, lesson('review', 'u1-01-middle-c'), lesson('new', 'u1-04-hot-cross-buns'), { kind: 'fun', done: false }];
await page.route(`**/api/profiles/${lion.id}/plan`, (r) => r.fulfill({ json: path }));
await goHomeAs('Lion');
await pass(400);
check((await page.locator('.stop').nth(1).innerText()) === '🐱' && (await said()) === "Let's play copycat!", "the game is a stop on today's path, with a picture and a voice");
await page.screenshot({ path: `${shots}/C12-path.png` });
await page.locator('.big-btn', { hasText: 'Play' }).first().click();
await sitDown();
await come('.question');
const words = [];
for (let i = 0; i < 12 && (await page.locator('.question').count()); i++) {
  words.push(await text());
  await hear();
  words.push(await text());
  if (i === 0) await page.screenshot({ path: `${shots}/C13-no-words.png` });
  await right();
}
await come('.stairs');
check(words.length === 16 && words.every((w) => w === '') && (await page.locator('h1').count()) === 0, 'a child who does not read gets no text');
const heard = await page.evaluate(() => window.__said);
check(['Be a copycat!', 'Your turn!', 'Now a little tune', 'Left hand!', 'Right hand!', 'Hooray!'].every((w) => heard.some((s) => s.startsWith(w))), 'but hears how it goes, and which hand plays');
await page.locator('.big-btn', { hasText: 'Next' }).click();
await come('.keyboard .key.lit');
check((await page.locator('.coach').count()) === 1 && (await page.locator('.question').count()) === 0, "the way on is the next stop on today's path");

// ---- what grown-ups see ----
await page.goto(base);
await page.getByLabel('Grown-ups').click();
for (const d of '2468') await page.locator('.pad button', { hasText: d }).click();
await come('.card');
await page.screenshot({ path: `${shots}/C14-progress.png` });
const [one] = await page.locator('.card').allInnerTexts();
check(/Copies rhythms: step 2 of 4, tunes: step 2 of 6/.test(one) && /🐱 Copycat · \d+% right at once/.test(one), 'the progress shows how far a child has climbed');

check(errors.length === 0, `no errors in the browser${errors.length ? `: ${errors.join(' | ')}` : ''}`);
await browser.close();
