import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import tonejs from '@tonejs/midi';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../server/app';

const { Midi } = tonejs;
let app: FastifyInstance;
let base = '';
let parent = '';
let kid = 0;
let dataDir = '';
let songsDir = '';

const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
  const isBin = body instanceof Uint8Array;
  const r = await fetch(base + path, {
    method,
    headers: { ...(isBin ? { 'content-type': 'application/octet-stream' } : { 'content-type': 'application/json' }), ...headers },
    body: body === undefined ? undefined : isBin ? Buffer.from(body) : JSON.stringify(body),
  });
  return { status: r.status, json: (await r.json().catch(() => null)) as any };
};
const asParent = () => ({ 'x-parent-token': parent });

const midiFile = (): Uint8Array => {
  const m = new Midi();
  m.header.setTempo(100);
  m.name = 'My Tune';
  const t = m.addTrack();
  [60, 62, 64, 65, 67].forEach((p, i) => t.addNote({ midi: p, ticks: i * m.header.ppq, durationTicks: m.header.ppq }));
  return m.toArray();
};

beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'songs-test-'));
  songsDir = join(dataDir, 'songs');
  ({ app } = await buildApp({ dbPath: ':memory:', contentDir: 'content', dataDir }));
  await app.listen({ port: 0, host: '127.0.0.1' });
  base = `http://127.0.0.1:${(app.server.address() as { port: number }).port}`;
  parent = (await call('POST', '/api/parent/setup', { pin: '1234' })).json.token;
  kid = (await call('POST', '/api/profiles', { name: 'Kid', readingMode: 'early' }, asParent())).json.id;
});
afterAll(async () => {
  await app.close();
});

describe('music library', () => {
  it('lists the built-in songs from easy to hard with the first level band', async () => {
    const r = await call('GET', `/api/songs?profileId=${kid}`);
    expect(r.status).toBe(200);
    const ids = r.json.map((s: any) => s.id);
    expect(ids).toEqual(expect.arrayContaining(['twinkle-twinkle', 'happy-birthday', 'fur-elise-opening']));
    const levels = r.json.map((s: any) => s.level);
    expect(levels).toEqual([...levels].sort((a: number, b: number) => a - b));
    const tw = r.json.find((s: any) => s.id === 'twinkle-twinkle');
    expect(tw).toMatchObject({ hands: 'R', stars: { R: 0, L: 0, RL: 0 }, source: 'builtin' });
  });

  it('plays a song through the same lesson endpoint, with hands, parts and finger numbers only when certain', async () => {
    const whole = await call('GET', '/api/lessons/s.twinkle-twinkle.R.0');
    expect(whole.status).toBe(200);
    expect(whole.json.steps).toHaveLength(42);
    expect(whole.json.steps[0].finger).toBeUndefined(); // C to A needs a hand move, so no guessed numbers
    expect(whole.json.songId).toBe('twinkle-twinkle');
    const part = await call('GET', '/api/lessons/s.twinkle-twinkle.R.2');
    expect(part.json.title).toContain('part 2');
    expect(part.json.steps[0].at).toBe(0);
    const left = await call('GET', '/api/lessons/s.twinkle-twinkle.L.0'); // written for the right hand, but either hand can play it
    expect(left.json.steps.map((s: any) => s.pitches[0] + 12)).toEqual(whole.json.steps.map((s: any) => s.pitches[0]));
    expect(left.json.steps.every((s: any) => s.hands[0] === 'L')).toBe(true);
    expect((await call('GET', '/api/lessons/s.nope.R.0')).status).toBe(404);
    expect((await call('GET', '/api/lessons/s..%2F..%2Fetc.R.0')).status).toBe(404);
  });

  it('records learn and tempo-ladder attempts for a song and shows them on the song', async () => {
    const id = 's.twinkle-twinkle.R.0';
    const ok = await call('POST', '/api/attempts', { profileId: kid, lessonId: id, mode: 'learn', stars: 3, accuracy: 1, steps: 42, wrong: 0, durationS: 60 });
    expect(ok.status).toBe(200);
    await call('POST', '/api/attempts', { profileId: kid, lessonId: id, mode: 'beat', speed: 0.6, stars: 3, accuracy: 0.95, steps: 42, wrong: 0, durationS: 60 });
    const best = await call('GET', `/api/lessons/${id}/best?profileId=${kid}`);
    expect(best.json.learn).toBe(3);
    expect(best.json.beat).toEqual({ 60: 2, 80: 0, 100: 0 }); // slow play is capped at two stars
    await call('POST', '/api/attempts', { profileId: kid, lessonId: id, mode: 'beat', speed: 1, stars: 3, accuracy: 0.95, steps: 42, wrong: 0, durationS: 60 });
    const list = await call('GET', `/api/songs?profileId=${kid}`);
    const tw = list.json.find((s: any) => s.id === 'twinkle-twinkle');
    expect(tw.stars.R).toBe(3);
    expect(tw.beatStars.R).toBe(3);
    const ov = await call('GET', '/api/parent/overview', undefined, asParent());
    expect(ov.json.lessons.map((l: any) => l.title).join('|')).toMatch(/Twinkle.*keep the beat, 60%/);
  });

  it('rejects an unknown speed by treating it as full speed', async () => {
    const id = 's.happy-birthday.R.0';
    await call('POST', '/api/attempts', { profileId: kid, lessonId: id, mode: 'beat', speed: 0.37, stars: 3, accuracy: 1, steps: 1, wrong: 0, durationS: 1 });
    const best = await call('GET', `/api/lessons/${id}/best?profileId=${kid}`);
    expect(best.json.beat[100]).toBe(3);
  });
});

describe('importing songs', () => {
  it('needs a parent', async () => {
    expect((await call('POST', '/api/songs/import?name=a.mid', midiFile())).status).toBe(401);
  });

  it('imports a MIDI file, estimates its level, saves it to disk and lists it', async () => {
    const r = await call('POST', '/api/songs/import?name=my-tune.mid', midiFile(), asParent());
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ id: 'my-tune', title: 'My Tune', level: 1, hands: 'R', source: 'midi' });
    expect(readdirSync(songsDir)).toContain('my-tune.json');
    const again = await call('POST', '/api/songs/import?name=my-tune.mid', midiFile(), asParent());
    expect(again.json.id).toBe('my-tune-2'); // same title, new id
    const lesson = await call('GET', '/api/lessons/s.my-tune.R.0');
    expect(lesson.json.steps.map((s: any) => s.finger?.[0])).toEqual([1, 2, 3, 4, 5]); // one five-finger position
    expect(lesson.json.hand).toEqual([60, 62, 64, 65, 67]);
  });

  it('explains bad files instead of crashing', async () => {
    const junk = new TextEncoder().encode('not music at all');
    const r = await call('POST', '/api/songs/import?name=x.txt', junk, asParent());
    expect(r.status).toBe(422);
    expect(r.json.error).toMatch(/Unknown file type/);
    expect((await call('POST', '/api/songs/import?name=x.mid', { json: 'body' }, asParent())).status).toBe(415);
  });

  it('lets a parent fix the level and title, and delete an import, but never touch built-in songs', async () => {
    const p = await call('PATCH', '/api/songs/my-tune', { level: 4, title: 'My Better Tune' }, asParent());
    expect(p.json).toMatchObject({ level: 4, title: 'My Better Tune', autoLevel: 1 });
    expect((await call('PATCH', '/api/songs/my-tune', { level: 11 }, asParent())).status).toBe(400);
    expect((await call('PATCH', '/api/songs/twinkle-twinkle', { level: 9 }, asParent())).status).toBe(404);
    expect((await call('DELETE', '/api/songs/twinkle-twinkle', undefined, asParent())).status).toBe(404);
    expect((await call('DELETE', '/api/songs/my-tune', undefined, {})).status).toBe(401);
    expect((await call('DELETE', '/api/songs/my-tune', undefined, asParent())).status).toBe(200);
    expect(readdirSync(songsDir)).not.toContain('my-tune.json');
    expect((await call('GET', '/api/lessons/s.my-tune.R.0')).status).toBe(404);
  });

  it('keeps imported songs across a restart', async () => {
    await call('POST', '/api/songs/import?name=keep.mid', midiFile(), asParent());
    // an older version of the app gave both songs level 5; a grown-up then set one of them to 7
    const old = (id: string, level: number) => {
      const file = join(songsDir, `${id}.json`);
      writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), autoLevel: 5, level }));
    };
    old('my-tune-2', 5);
    old('my-tune', 7);
    const { app: again } = await buildApp({ dbPath: ':memory:', contentDir: 'content', dataDir });
    await again.listen({ port: 0, host: '127.0.0.1' });
    const port = (again.server.address() as { port: number }).port;
    const list = (await (await fetch(`http://127.0.0.1:${port}/api/songs`)).json()) as { id: string }[];
    expect(list.find((s) => s.id === 'my-tune-2')).toMatchObject({ level: 1, autoLevel: 1 }); // a better estimate reaches old imports
    expect(list.find((s) => s.id === 'my-tune')).toMatchObject({ level: 7, autoLevel: 1 }); // but never overrules a person
    await again.close();
  });
});

describe('requests without a body', () => {
  it('accepts a DELETE that carries a JSON content type but no body (what browsers send)', async () => {
    const id = (await call('POST', '/api/profiles', { name: 'Temp' }, asParent())).json.id;
    const r = await call('DELETE', `/api/profiles/${id}`, undefined, asParent());
    expect(r.status).toBe(200);
  });

  it('still rejects malformed JSON with a 400', async () => {
    const r = await fetch(`${base}/api/profiles`, { method: 'POST', headers: { 'content-type': 'application/json', ...asParent() }, body: '{oops' });
    expect(r.status).toBe(400);
  });
});

describe('parts of a song', () => {
  it('tells which parts each hand has, and counts the song as learned when every part is', async () => {
    const child = (await call('POST', '/api/profiles', { name: 'Parts' }, asParent())).json.id;
    const song = async () => (await call('GET', `/api/songs?profileId=${child}`)).json.find((s: any) => s.id === 'twinkle-twinkle');
    const play = (part: number, stars: number) =>
      call('POST', '/api/attempts', { profileId: child, lessonId: `s.twinkle-twinkle.R.${part}`, mode: 'learn', stars, accuracy: 1, steps: 14, wrong: 0, durationS: 20 });
    expect(await song()).toMatchObject({ parts: { R: [1, 2, 3], L: [1, 2, 3] }, partStars: { R: [0, 0, 0], L: [0, 0, 0] }, stars: { R: 0, L: 0 } });
    await play(1, 3);
    await play(2, 2);
    expect(await song()).toMatchObject({ partStars: { R: [3, 2, 0] }, stars: { R: 0 } });
    await play(3, 1);
    expect((await song()).stars).toEqual({ R: 1, L: 0, RL: 0 }); // the weakest part counts, and each hand has its own stars
  });
});
