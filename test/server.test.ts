import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WebSocket } from 'ws';
import { DatabaseSync } from 'node:sqlite';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../server/app';
import { openDb, toProfile, type ProfileRow } from '../server/db';
import { loadLessons } from '../server/lessons';
import { COPY_ROUND, STEPS } from '../shared/copycat';
import { deckFor, ROUND } from '../shared/notes';
import type { HubMessage } from '../shared/types';

let app: FastifyInstance;
let db: DatabaseSync;
let base = '';
let wsBase = '';
let parent = '';

const api = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
  const r = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: r.status, json: (await r.json().catch(() => null)) as any };
};

/** Moves everything a child did so far one day back. */
const nextDayFor = (id: number) => {
  for (const table of ['attempt', 'note_answer']) db.prepare(`UPDATE ${table} SET at = datetime(at, '-1 days') WHERE profile_id = ?`).run(id);
};
const right = (card: string, times: number) => Array.from({ length: times }, () => ({ card, ok: true }));

beforeAll(async () => {
  ({ app, db } = await buildApp({ dbPath: ':memory:', contentDir: 'content', nodeToken: 'secret' }));
  await app.listen({ port: 0, host: '127.0.0.1' });
  const port = (app.server.address() as { port: number }).port;
  base = `http://127.0.0.1:${port}`;
  wsBase = `ws://127.0.0.1:${port}`;
});
afterAll(async () => {
  await app.close();
});

/** Connect and record every message from the first frame on (listener is attached before the socket opens). */
const connect = (url: string) => {
  const ws = new WebSocket(url);
  const got: HubMessage[] = [];
  ws.on('message', (d) => got.push(JSON.parse(String(d))));
  const opened = new Promise<void>((res, rej) => {
    ws.once('open', () => res());
    ws.once('error', rej);
  });
  const closed = new Promise<number>((res) => ws.once('close', (code) => res(code)));
  return { ws, got, opened, closed };
};
const until = async (fn: () => boolean) => {
  for (let i = 0; i < 100 && !fn(); i++) await new Promise((r) => setTimeout(r, 10));
  expect(fn()).toBe(true);
};

describe('parent and profiles', () => {
  it('requires a parent session to create profiles', async () => {
    expect((await api('POST', '/api/profiles', { name: 'Kid' })).status).toBe(401);
    expect((await api('GET', '/api/parent/status')).json).toEqual({ configured: false });
    const setup = await api('POST', '/api/parent/setup', { pin: '1234' });
    expect(setup.status).toBe(200);
    parent = setup.json.token;
    expect((await api('POST', '/api/parent/setup', { pin: '9999' })).status).toBe(409);
    expect((await api('POST', '/api/parent/login', { pin: '0000' })).status).toBe(401);
    expect((await api('POST', '/api/parent/login', { pin: '1234' })).status).toBe(200);
  });

  it('creates profiles with a reading mode and optional PIN', async () => {
    const h = { 'x-parent-token': parent };
    const k = await api('POST', '/api/profiles', { name: 'Lion', avatar: '🦁', readingMode: 'pre', dailyGoalMin: 10 }, h);
    expect(k.json).toMatchObject({ name: 'Lion', readingMode: 'pre', dailyGoalMin: 10, hasPin: false });
    const p = await api('PATCH', `/api/profiles/${k.json.id}`, { pin: '4321' }, h);
    expect(p.json.hasPin).toBe(true);
    expect((await api('POST', `/api/profiles/${k.json.id}/verify-pin`, { pin: '1111' })).status).toBe(401);
    expect((await api('POST', `/api/profiles/${k.json.id}/verify-pin`, { pin: '4321' })).status).toBe(200);
    await api('POST', '/api/profiles', { name: 'Unicorn', readingMode: 'early', dailyGoalMin: 15 }, h);
    expect(((await api('GET', '/api/profiles')).json as unknown[]).length).toBe(2);
  });

  it('lets a grown-up choose the colors of the written notes', async () => {
    const [{ id, noteColors }] = (await api('GET', '/api/profiles')).json;
    const choose = async (value: string, token = parent) => await api('PATCH', `/api/profiles/${id}`, { noteColors: value }, { 'x-parent-token': token });
    expect(noteColors).toBe('fade');
    expect((await choose('black')).json.noteColors).toBe('black');
    expect((await choose('pink')).json.noteColors).toBe('black');
    expect((await choose('color', 'nobody')).status).toBe(401);
    expect((await choose('fade')).json).toMatchObject({ noteColors: 'fade', name: 'Lion', hasPin: true });
  });

  it('opens a database from an older version and keeps what is in it', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'old-database-')), 'piano.sqlite');
    const old = new DatabaseSync(file);
    old.exec(`CREATE TABLE profile (
      id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, avatar TEXT NOT NULL DEFAULT '🐻', reading_mode TEXT NOT NULL DEFAULT 'pre',
      daily_goal_min INTEGER NOT NULL DEFAULT 10, pin_hash TEXT, voice INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`);
    old.exec("INSERT INTO profile(name, reading_mode, daily_goal_min, voice) VALUES('Otter', 'early', 15, 0)");
    old.close();
    for (let i = 0; i < 2; i++) {
      const opened = openDb(file);
      const rows = opened.prepare('SELECT * FROM profile').all() as unknown as ProfileRow[];
      opened.close();
      expect(rows.map(toProfile)).toEqual([{ id: 1, name: 'Otter', avatar: '🐻', readingMode: 'early', dailyGoalMin: 15, hasPin: false, voice: false, noteColors: 'fade' }]);
    }
  });
});

describe('lessons and progress', () => {
  it('unlocks the next lesson only after a star and tracks practice time', async () => {
    const id = (await api('GET', '/api/profiles')).json[0].id;
    let list = (await api('GET', `/api/lessons?profileId=${id}`)).json as any[];
    expect(list[0].locked).toBe(false);
    expect(list[1].locked).toBe(true);
    const bad = await api('POST', '/api/attempts', { profileId: id, lessonId: 'nope', stars: 3 });
    expect(bad.status).toBe(400);
    await api('POST', '/api/attempts', { profileId: id, lessonId: list[0].id, stars: 2, accuracy: 0.8, wrong: 1, durationS: 40 });
    await api('POST', '/api/attempts', { profileId: id, lessonId: list[0].id, stars: 1, accuracy: 0.5, wrong: 5, durationS: 30 });
    await api('POST', '/api/practice', { profileId: id, seconds: 120 });
    list = (await api('GET', `/api/lessons?profileId=${id}`)).json as any[];
    expect(list[0].stars).toBe(2); // best score is kept
    expect(list[1].locked).toBe(false);
    await api('POST', '/api/attempts', { profileId: id, lessonId: list[0].id, mode: 'beat', stars: 3, accuracy: 0.9, wrong: 0, durationS: 20 });
    list = (await api('GET', `/api/lessons?profileId=${id}`)).json as any[];
    expect(list[0]).toMatchObject({ stars: 2, beatStars: 3 }); // beat stars are tracked separately
    expect(list[1].locked).toBe(false);
    const sum = (await api('GET', `/api/profiles/${id}/summary`)).json;
    expect(sum.todaySeconds).toBe(120);
    expect(sum.totalStars).toBe(5);
    expect(sum.streakDays).toBe(1);
    expect(sum.goalSeconds).toBe(600);
  });

  it('says which hand plays, and keeps a learned lesson open when a newer one comes before it', async () => {
    const id = (await api('POST', '/api/profiles', { name: 'Both hands' }, { 'x-parent-token': parent })).json.id;
    await api('POST', '/api/attempts', { profileId: id, lessonId: 'u1-05-mary-had-a-little-lamb', stars: 2, accuracy: 0.8, wrong: 1, durationS: 40 });
    const list = (await api('GET', `/api/lessons?profileId=${id}`)).json as any[];
    expect(list.map((l) => l.hands)).toEqual(['R', 'R', 'R', 'R', 'L', 'L', 'RL', 'R', 'R', 'L', 'L', 'L', 'RL', 'L', 'RL']);
    expect(list.flatMap((l) => (l.locked ? [] : l.id))).toEqual(['u1-01-middle-c', 'u1-05-mary-had-a-little-lamb', 'u1-06-ode-to-joy']);
  });

  it('serves a full lesson with steps', async () => {
    const l = (await api('GET', '/api/lessons/u1-04-hot-cross-buns')).json;
    expect(l.steps.length).toBe(18); // 17 notes + the hand-position step
    expect(l.steps[0].kind).toBe('position');
    expect(l.bpm).toBe(60);
    expect((await api('GET', '/api/lessons/missing')).status).toBe(404);
  });

  it('stores sticker colors for parents only', async () => {
    const colors = Array.from({ length: 12 }, () => '#112233');
    expect((await api('PUT', '/api/settings', { keyColors: colors })).status).toBe(401);
    expect((await api('PUT', '/api/settings', { keyColors: colors }, { 'x-parent-token': parent })).status).toBe(200);
    expect((await api('GET', '/api/settings')).json.keyColors[0]).toBe('#112233');
    expect((await api('PUT', '/api/settings', { keyColors: ['red'] }, { 'x-parent-token': parent })).status).toBe(400);
  });
});

describe('the plan of the day', () => {
  let id = 0;
  const plan = async () => (await api('GET', `/api/profiles/${id}/plan`)).json as any[];
  const play = (lessonId: string, stars = 3, mode = 'learn') => api('POST', '/api/attempts', { profileId: id, lessonId, mode, stars, accuracy: 1, steps: 5, wrong: 0, durationS: 20 });
  /** Moves everything this child did so far some days back. */
  const daysLater = (n: number) => db.prepare(`UPDATE attempt SET at = datetime(at, '-${n} days') WHERE profile_id = ?`).run(id);

  it('starts with the first three lessons and a free choice', async () => {
    id = (await api('POST', '/api/profiles', { name: 'Planner', readingMode: 'pre' }, { 'x-parent-token': parent })).json.id;
    const first = await plan();
    expect(first.map((s) => s.kind)).toEqual(['new', 'new', 'new', 'fun']);
    expect(first.map((s) => s.done)).toEqual([false, false, false, false]);
    expect((await api('GET', '/api/profiles/999/plan')).status).toBe(404);
  });

  it('ticks off what is played today and stays the same otherwise', async () => {
    const before = await plan();
    await play('u1-01-middle-c');
    await play('u1-02-c-and-d');
    await play('u1-03-five-finger-walk');
    const after = await plan();
    expect(after.map((s) => s.id)).toEqual(before.map((s) => s.id));
    expect(after.map((s) => s.done)).toEqual([true, true, true, false]);
  });

  it('counts free play as the free choice, but not a visit without a note', async () => {
    await api('POST', '/api/practice', { profileId: id, seconds: 0, free: true });
    await api('POST', '/api/practice', { profileId: id, seconds: 30 });
    expect((await plan()).at(-1)).toEqual({ kind: 'fun', done: false });
    await api('POST', '/api/practice', { profileId: id, seconds: 90, free: true });
    expect((await plan()).at(-1)).toEqual({ kind: 'fun', done: true });
    expect((await api('GET', `/api/profiles/${id}/summary`)).json).toMatchObject({ todaySeconds: 120, totalStars: 9 });
    const { recent, lessons } = (await api('GET', '/api/parent/overview', undefined, { 'x-parent-token': parent })).json;
    expect(recent[0]).toMatchObject({ profileId: id, lessonId: 'free.play', durationS: 90 });
    expect(lessons.some((l: any) => l.id === 'free.play')).toBe(false); // it is not a lesson
  });

  it('has a warm-up, something to play again and something new from the second day on', async () => {
    daysLater(1);
    const next = await plan();
    expect(next.map((s) => s.kind)).toEqual(['warmup', 'copycat', 'review', 'new', 'fun']);
    expect(next.every((s) => !s.done)).toBe(true);
    expect(next[0].id).toBe('u1-03-five-finger-walk');
    expect(next[3].id).toBe('u1-04-hot-cross-buns');
  });
});

describe('the note game', () => {
  let id = 0;
  const states = async () => (await api('GET', `/api/profiles/${id}/notes`)).json;
  const path = async () => (await api('GET', `/api/profiles/${id}/plan`)).json as any[];
  const send = (answers: unknown, seconds = 60, profileId = id) => api('POST', '/api/notes', { profileId, answers, seconds });
  const copy = (answers: unknown, seconds = 0) => api('POST', '/api/copycat', { profileId: id, answers, seconds });
  const nextDay = () => nextDayFor(id);

  it('comes after the first warm-up, and a whole round ticks it off', async () => {
    id = (await api('POST', '/api/profiles', { name: 'Reader', readingMode: 'early' }, { 'x-parent-token': parent })).json.id;
    await api('POST', '/api/attempts', { profileId: id, lessonId: 'u1-03-five-finger-walk', mode: 'learn', stars: 3, accuracy: 1, steps: 5, wrong: 0, durationS: 20 });
    expect((await path()).map((s) => s.kind)).toEqual(['new', 'new', 'new', 'fun']);
    await copy(right('tap.1', COPY_ROUND)); // so that it is the note game's turn
    nextDay();
    expect((await path())[1]).toEqual({ kind: 'game', done: false });
    expect((await send(right('treble.60', 5))).status).toBe(200);
    expect((await path())[1].done).toBe(false); // stopped early: the answers are kept, but it was not a round
    expect(await states()).toMatchObject({ 'treble.60': { run: 5, days: 1, known: false } });
    await send([...right('treble.67', ROUND - 3), { card: 'bass.53', ok: false }, { card: 'treble.60', ok: false }, { card: 'treble.60' }], 80);
    expect((await path()).filter((s) => s.done)).toEqual([{ kind: 'game', done: true }]);
    expect(await states()).toMatchObject({ 'treble.60': { run: 0, known: false }, 'treble.67': { run: ROUND - 3 }, 'bass.53': { run: 0 } });
    expect((await api('GET', `/api/profiles/${id}/summary`)).json).toMatchObject({ todaySeconds: 140, totalStars: 3 });
  });

  it('shows a grown-up how it went', async () => {
    const { recent, summaries, notes } = (await api('GET', '/api/parent/overview', undefined, { 'x-parent-token': parent })).json;
    expect(recent[0]).toMatchObject({ profileId: id, lessonId: 'note.game', stars: 0, wrong: 3, accuracy: 0.75, durationS: 80 });
    expect(notes).toHaveLength(summaries.length);
    expect(notes[summaries.findIndex((s: any) => s.profile.id === id)]).toEqual(await states());
  });

  it('stays on the path until every note is known on two days, and leaves it only on the day after', async () => {
    const deck = deckFor('early');
    for (const c of deck) await send(right(c.id, 2), 1);
    for (const step of STEPS.keys()) await copy(right(step, 3)); // the copycat game is done
    nextDay();
    for (const c of deck) await send(right(c.id, 2), 1);
    expect(Object.values(await states()).every((s: any) => s.known)).toBe(true);
    expect((await path())[1].kind).toBe('game');
    nextDay();
    expect((await path()).map((s) => s.kind)).toEqual(['warmup', 'new', 'new', 'fun']);
  });

  it('refuses what is not an answer', async () => {
    const before = await states();
    for (const bad of [undefined, 'treble.60', [null], [{ card: 'treble.61', ok: true }], [{ ok: true }], right('treble.60', 101)]) expect((await send(bad)).status).toBe(400);
    expect((await send([], 60, 999)).status).toBe(400);
    expect((await api('GET', '/api/profiles/999/notes')).status).toBe(404);
    expect(await states()).toEqual(before);
  });

  it('forgets the answers of a child whose profile is removed', async () => {
    const count = () => (db.prepare('SELECT COUNT(*) AS n FROM note_answer WHERE profile_id = ?').get(id) as { n: number }).n;
    expect(count()).toBeGreaterThan(0);
    await api('DELETE', `/api/profiles/${id}`, undefined, { 'x-parent-token': parent });
    expect(count()).toBe(0);
  });
});

describe('the copycat game', () => {
  let id = 0;
  const states = async () => (await api('GET', `/api/profiles/${id}/copycat`)).json;
  const stop = async () => ((await api('GET', `/api/profiles/${id}/plan`)).json as any[])[1];
  const send = (answers: unknown, seconds = 60, profileId = id) => api('POST', '/api/copycat', { profileId, answers, seconds });

  it('comes after the warm-up in turn with the note game, and a whole round ticks it off', async () => {
    id = (await api('POST', '/api/profiles', { name: 'Echo', readingMode: 'pre' }, { 'x-parent-token': parent })).json.id;
    await api('POST', '/api/attempts', { profileId: id, lessonId: 'u1-03-five-finger-walk', mode: 'learn', stars: 3, accuracy: 1, steps: 5, wrong: 0, durationS: 20 });
    nextDayFor(id);
    expect(await stop()).toEqual({ kind: 'copycat', done: false });
    expect(await states()).toEqual({ tap: { done: 0, run: 0 }, tune: { done: 0, run: 0 } });
    await send(right('tap.1', 2));
    expect(await stop()).toEqual({ kind: 'copycat', done: false }); // stopped early: the answers are kept, but it was not a round
    await send([...right('tap.1', 1), ...right('tap.2', COPY_ROUND - 2), { card: 'tune.1', ok: false }]);
    expect(await stop()).toEqual({ kind: 'copycat', done: true });
    expect(await states()).toEqual({ tap: { done: 2, run: 0 }, tune: { done: 0, run: 0 } });
    nextDayFor(id);
    expect(await stop()).toEqual({ kind: 'game', done: false });
  });

  it('shows a grown-up how it went', async () => {
    const { recent, summaries, copycat, notes } = (await api('GET', '/api/parent/overview', undefined, { 'x-parent-token': parent })).json;
    const i = summaries.findIndex((s: any) => s.profile.id === id);
    expect(recent[0]).toMatchObject({ profileId: id, lessonId: 'copycat.game', stars: 0, wrong: 1, accuracy: 1 - 1 / COPY_ROUND, durationS: 60 });
    expect(copycat[i]).toEqual(await states());
    expect(notes[i]).toEqual({}); // they are not mixed up with the cards of the note game
  });

  it('refuses what is not an answer', async () => {
    const before = await states();
    for (const bad of [undefined, 'tap.1', [null], [{ card: 'tap.9', ok: true }], [{ card: 'treble.60', ok: true }], right('tap.1', 101)]) expect((await send(bad)).status).toBe(400);
    expect((await api('POST', '/api/notes', { profileId: id, answers: right('tap.1', 1) })).status).toBe(400);
    expect((await send([], 60, 999)).status).toBe(400);
    expect((await api('GET', '/api/profiles/999/copycat')).status).toBe(404);
    expect(await states()).toEqual(before);
  });
});

describe('piano node hub', () => {
  it('rejects a node without the token', async () => {
    const c = connect(`${wsBase}/ws?role=node&token=wrong`);
    expect(await c.closed).toBe(4401);
  });

  it('relays valid node events to apps and drops garbage', async () => {
    const a = connect(`${wsBase}/ws?role=app`);
    const appWs = a.ws;
    const got = a.got;
    await a.opened;
    await until(() => got.some((m) => m.type === 'node' && !m.connected));
    const n = connect(`${wsBase}/ws?role=node&token=secret`);
    const node = n.ws;
    await n.opened;
    await until(() => got.some((m) => m.type === 'node' && m.connected));
    node.send(JSON.stringify({ type: 'hello', name: 'test-node', port: 'Yamaha P-145' }));
    node.send(JSON.stringify({ type: 'on', pitch: 60, vel: 90, t: 1 }));
    node.send(JSON.stringify({ type: 'on', pitch: 300, vel: 90, t: 1 })); // out of range
    node.send('not json');
    node.send(JSON.stringify({ type: 'off', pitch: 60, t: 2 }));
    node.send(JSON.stringify({ type: 'cc', cc: 64, value: 127, t: 3 }));
    await until(() => got.filter((m) => m.type === 'event').length === 3);
    const ev = got.filter((m) => m.type === 'event').map((m) => (m as any).event);
    expect(ev.map((e) => e.type)).toEqual(['on', 'off', 'cc']);
    expect(ev[0]).toMatchObject({ pitch: 60, vel: 90, source: 'node' });
    expect(got.find((m) => m.type === 'node' && (m as any).name === 'test-node')).toBeTruthy();
    node.close();
    await until(() => got.some((m, i) => i > 0 && m.type === 'node' && !m.connected));
    appWs.close();
  });
});

describe('what a family adds', () => {
  const own = mkdtempSync(join(tmpdir(), 'family-test-'));
  const lesson = { id: 'our-song', unit: 1, order: 7, title: 'Our song', icon: '🎈', say: { intro: 'Our own song!', success: 'Hooray!' }, range: [60, 72], steps: [{ pitches: [60] }] };
  const put = (file: string, content: object | string) => writeFileSync(join(own, file), typeof content === 'string' ? content : JSON.stringify(content));
  const said: string[] = [];
  let family: FastifyInstance;
  const get = (path: string) => family.inject(path);

  beforeAll(async () => {
    for (const dir of ['lessons', 'pics', 'voice']) mkdirSync(join(own, dir));
    put('lessons/our-song.json', lesson);
    put('lessons/no-key-there.json', { ...lesson, id: 'no-key-there', steps: [{ pitches: [60] }, { pitches: [90] }] });
    put('lessons/not-json.json', '{');
    put('lessons/taken.json', { ...lesson, id: 'u1-01-middle-c' });
    put('pics/twinkle-twinkle.jpg', 'a picture');
    put('voice/our-song.intro.mp3', 'a voice');
    const warn = vi.spyOn(console, 'warn').mockImplementation((line) => { said.push(line); });
    ({ app: family } = await buildApp({ dbPath: ':memory:', contentDir: 'content', dataDir: own }));
    warn.mockRestore();
  });
  afterAll(async () => {
    await family.close();
  });

  it('puts their own lesson in its place on the path', async () => {
    expect((await get('/api/lessons')).json().map((l: any) => l.id)).toEqual([
      'u1-01-middle-c', 'u1-02-c-and-d', 'u1-03-five-finger-walk', 'u1-04-hot-cross-buns', 'u1-08-left-hand-walk', 'u1-09-hot-cross-buns-left',
      'our-song', 'u1-10-butterfly', 'u1-05-mary-had-a-little-lamb', 'u1-06-ode-to-joy',
      'u2-01-two-together', 'u2-02-c-chord', 'u2-03-rocking-boat', 'u2-04-hot-cross-buns-chords', 'u2-05-sing-little-lamb', 'u2-06-little-lamb-chords',
    ]);
  });

  it('leaves out an own lesson with a mistake and says why, but never starts with a broken one of ours', () => {
    expect(said).toHaveLength(3);
    expect(said[0]).toMatch(/no-key-there\.json: step 2 needs pitches inside the range/);
    expect(said[1]).toMatch(/not-json\.json/);
    expect(said[2]).toMatch(/taken\.json: there is already a lesson u1-01-middle-c/);
    expect(() => loadLessons(join(own, 'lessons'))).toThrow(/no-key-there/);
  });

  it('shows their picture with a song', async () => {
    const songs = (await get('/api/songs')).json();
    expect(songs.filter((s: any) => s.pic).map((s: any) => [s.id, s.pic])).toEqual([['twinkle-twinkle', 'twinkle-twinkle.jpg']]);
    expect((await get('/pics/twinkle-twinkle.jpg')).body).toBe('a picture');
    expect((await get('/pics/nothing.jpg')).statusCode).toBe(404);
  });

  it('plays their voice', async () => {
    expect((await get('/api/settings')).json().clips).toEqual(['our-song.intro.mp3']);
    expect((await get('/voice/our-song.intro.mp3')).body).toBe('a voice');
    expect((await get('/voice/nothing.mp3')).statusCode).toBe(404);
  });

  it('lets no Piano Node in while there is no token for it', async () => {
    await family.listen({ port: 0, host: '127.0.0.1' });
    const at = `ws://127.0.0.1:${(family.server.address() as { port: number }).port}/ws?role=node`;
    expect(await connect(at).closed).toBe(4401);
    expect(await connect(`${at}&token=`).closed).toBe(4401);
  });
});
