import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import fastifyStatic from '@fastify/static';
import fastifyWebsocket from '@fastify/websocket';
import { existsSync, mkdirSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, parse, resolve } from 'node:path';
import { timingSafeEqual } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { DEFAULT_KEY_COLORS, NOTE_COLORS, type Lesson, type LessonSummary, type Song, type SongSummary, type Summary } from '../shared/types';
import { allClimbed, climbs, COPY_ROUND, STEPS } from '../shared/copycat';
import { CARDS, cardStates, deckFor, ROUND, type Answer } from '../shared/notes';
import { COPYCAT, FREE_PLAY, makePlan, NOTE_GAME, type Game } from '../shared/plan';
import { barCount, handsIn, handsOfLesson, lessonIdFor, notesOf, parseLessonId, partsFor, songToLesson, starsFor, type HandChoice } from '../shared/songs';
import { ImportError, MAX_FILE_BYTES, importSong } from './import';
import { SongStore } from './songs';
import { checkPin, FailureLimiter, hashPin, ParentSessions, validPin } from './auth';
import { dayOf, localDay, openDb, toProfile, type ProfileRow } from './db';
import { Hub } from './hub';
import { loadLessons } from './lessons';

export interface AppOptions {
  dbPath: string;
  /** What ships with the app, read-only: lessons and songs. */
  contentDir: string;
  /** What a family adds: lessons, songs, pics and voice, one folder each. Default: next to the database. */
  dataDir?: string;
  webRoot?: string;
  /** What a Piano Node must know to connect. Without it none can. */
  nodeToken?: string;
}

const READING = ['pre', 'early', 'standard'];
/** Tempo steps for keep-the-beat, as a percent of the written tempo. */
const SPEEDS = [60, 80, 100];
/** The app sends the answers of one round of a game at a time, so more than this is a mistake. */
const MAX_ANSWERS = 100;
/** The two games: what can be answered, how many answers make a round, and what the child has learned from them. */
const GAMES = {
  notes: { ids: CARDS, round: ROUND, key: NOTE_GAME, learned: cardStates },
  copycat: { ids: STEPS, round: COPY_ROUND, key: COPYCAT, learned: climbs },
};

export async function buildApp(opts: AppOptions): Promise<{ app: FastifyInstance; db: DatabaseSync; hub: Hub }> {
  const app = Fastify({ logger: false });
  const db = openDb(opts.dbPath);
  const hub = new Hub();
  const dataDir = resolve(opts.dataDir ?? (opts.dbPath === ':memory:' ? mkdtempSync(join(tmpdir(), 'piano-data-')) : dirname(opts.dbPath)));
  const [ownLessons, ownSongs, picsDir, voiceDir] = ['lessons', 'songs', 'pics', 'voice'].map((name) => {
    const dir = join(dataDir, name);
    mkdirSync(dir, { recursive: true }); // so that everybody sees where their own files go
    return dir;
  });
  const lessons = loadLessons(join(opts.contentDir, 'lessons'), ownLessons);
  const songs = new SongStore(join(opts.contentDir, 'songs'), ownSongs);
  /** Pictures by the id of their song. */
  const pics = new Map(readdirSync(picsDir).filter((f) => /^[a-z0-9-]+\.(jpe?g|png|webp)$/i.test(f)).map((f) => [parse(f).name, f]));
  const clips = readdirSync(voiceDir).filter((f) => /^[a-z0-9.-]+\.(mp3|m4a)$/i.test(f));
  const parents = new ParentSessions();
  const limiter = new FailureLimiter();

  await app.register(fastifyWebsocket);
  // Browsers send a JSON content type on DELETE with no body; treat an empty body as "no body" instead of a 400.
  app.removeContentTypeParser('application/json');
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => {
    if (body === '') return done(null, undefined);
    try {
      done(null, JSON.parse(body as string));
    } catch (e) {
      done(Object.assign(e as Error, { statusCode: 400 }), undefined);
    }
  });
  app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer', bodyLimit: MAX_FILE_BYTES + 1024 }, (_req, body, done) => done(null, body));

  /** A built-in lesson, or a library song turned into a lesson. */
  const findLesson = (id: string): Lesson | undefined => {
    const built = lessons.find((l) => l.id === id);
    if (built) return built;
    const ref = parseLessonId(id);
    const song = ref && songs.get(ref.songId);
    if (!ref || !song) return undefined;
    try {
      return songToLesson(song, ref.hand, ref.section);
    } catch {
      return undefined;
    }
  };

  const setting = (key: string): string | undefined =>
    (db.prepare('SELECT value FROM setting WHERE key = ?').get(key) as { value: string } | undefined)?.value;
  const putSetting = (key: string, value: string) =>
    db.prepare('INSERT INTO setting(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);

  const profileRow = (id: unknown) =>
    db.prepare('SELECT * FROM profile WHERE id = ?').get(Number(id)) as ProfileRow | undefined;

  const requireParent = (req: FastifyRequest): boolean => parents.valid(req.headers['x-parent-token']);

  // ---- realtime ----
  app.get('/ws', { websocket: true }, (socket, req) => {
    const q = req.query as { role?: string; token?: string };
    if (q.role === 'node') {
      const given = Buffer.from(q.token ?? '');
      const want = Buffer.from(opts.nodeToken ?? '');
      const ok = want.length > 0 && given.length === want.length && timingSafeEqual(given, want);
      if (!ok) return socket.close(4401, 'bad token');
      hub.addNode(socket);
    } else {
      hub.addApp(socket);
    }
  });

  app.get('/api/health', async () => ({ ok: true, node: hub.nodeConnected, relayed: hub.eventsRelayed }));

  // ---- parent session ----
  app.get('/api/parent/status', async () => ({ configured: setting('parent_pin') !== undefined }));

  app.post('/api/parent/setup', async (req, reply) => {
    const { pin } = (req.body ?? {}) as { pin?: unknown };
    if (setting('parent_pin') !== undefined) return reply.code(409).send({ error: 'already set up' });
    if (!validPin(pin)) return reply.code(400).send({ error: 'PIN must be 4 digits' });
    putSetting('parent_pin', hashPin(pin));
    return { token: parents.create() };
  });

  app.post('/api/parent/login', async (req, reply) => {
    const { pin } = (req.body ?? {}) as { pin?: unknown };
    const stored = setting('parent_pin');
    if (!stored) return reply.code(409).send({ error: 'not set up' });
    if (limiter.blocked('parent')) return reply.code(429).send({ error: 'too many tries, wait a few minutes' });
    if (!validPin(pin) || !checkPin(pin, stored)) {
      limiter.fail('parent');
      return reply.code(401).send({ error: 'wrong PIN' });
    }
    limiter.ok('parent');
    return { token: parents.create() };
  });

  // ---- profiles ----
  app.get('/api/profiles', async () =>
    (db.prepare('SELECT * FROM profile ORDER BY id').all() as unknown as ProfileRow[]).map(toProfile));

  app.post('/api/profiles', async (req, reply) => {
    if (!requireParent(req)) return reply.code(401).send({ error: 'parent only' });
    const b = (req.body ?? {}) as Record<string, unknown>;
    const name = String(b.name ?? '').trim().slice(0, 30);
    if (!name) return reply.code(400).send({ error: 'name required' });
    const reading = READING.includes(String(b.readingMode)) ? String(b.readingMode) : 'pre';
    const goal = Math.min(60, Math.max(5, Number(b.dailyGoalMin) || 10));
    const r = db
      .prepare('INSERT INTO profile(name, avatar, reading_mode, daily_goal_min) VALUES(?, ?, ?, ?)')
      .run(name, String(b.avatar ?? '🐻').slice(0, 8), reading, goal);
    return toProfile(profileRow(r.lastInsertRowid)!);
  });

  app.patch('/api/profiles/:id', async (req, reply) => {
    if (!requireParent(req)) return reply.code(401).send({ error: 'parent only' });
    const row = profileRow((req.params as { id: string }).id);
    if (!row) return reply.code(404).send({ error: 'no such profile' });
    const b = (req.body ?? {}) as Record<string, unknown>;
    const name = b.name === undefined ? row.name : String(b.name).trim().slice(0, 30) || row.name;
    const avatar = b.avatar === undefined ? row.avatar : String(b.avatar).slice(0, 8);
    const reading = b.readingMode === undefined ? row.reading_mode : READING.includes(String(b.readingMode)) ? String(b.readingMode) : row.reading_mode;
    const goal = b.dailyGoalMin === undefined ? row.daily_goal_min : Math.min(60, Math.max(5, Number(b.dailyGoalMin) || row.daily_goal_min));
    const voice = b.voice === undefined ? row.voice : b.voice ? 1 : 0;
    const noteColors = NOTE_COLORS.find((c) => c === b.noteColors) ?? row.note_colors;
    let pin = row.pin_hash;
    if (b.pin === null) pin = null;
    else if (b.pin !== undefined) {
      if (!validPin(b.pin)) return reply.code(400).send({ error: 'PIN must be 4 digits' });
      pin = hashPin(b.pin);
    }
    db.prepare('UPDATE profile SET name=?, avatar=?, reading_mode=?, daily_goal_min=?, voice=?, note_colors=?, pin_hash=? WHERE id=?').run(
      name, avatar, reading, goal, voice, noteColors, pin, row.id,
    );
    return toProfile(profileRow(row.id)!);
  });

  app.delete('/api/profiles/:id', async (req, reply) => {
    if (!requireParent(req)) return reply.code(401).send({ error: 'parent only' });
    db.prepare('DELETE FROM profile WHERE id = ?').run(Number((req.params as { id: string }).id));
    return { ok: true };
  });

  app.post('/api/profiles/:id/verify-pin', async (req, reply) => {
    const row = profileRow((req.params as { id: string }).id);
    if (!row) return reply.code(404).send({ error: 'no such profile' });
    if (!row.pin_hash) return { ok: true };
    const key = `p${row.id}`;
    if (limiter.blocked(key)) return reply.code(429).send({ error: 'too many tries' });
    const { pin } = (req.body ?? {}) as { pin?: unknown };
    if (!validPin(pin) || !checkPin(pin, row.pin_hash)) {
      limiter.fail(key);
      return reply.code(401).send({ error: 'wrong PIN' });
    }
    limiter.ok(key);
    return { ok: true };
  });

  // ---- lessons and progress ----
  app.get('/api/lessons', async (req) => {
    const profileId = Number((req.query as { profileId?: string }).profileId);
    const stars = new Map<string, number>(); // key "id" = learn stars, "id#beat" = keep-the-beat stars
    if (profileId) {
      for (const r of db.prepare('SELECT lesson_id, stars FROM progress WHERE profile_id = ?').all(profileId) as unknown as { lesson_id: string; stars: number }[])
        stars.set(r.lesson_id, r.stars);
    }
    return lessons.map<LessonSummary>((l, i) => ({
      id: l.id,
      unit: l.unit,
      order: l.order,
      title: l.title,
      icon: l.icon,
      hands: handsOfLesson(l),
      stars: stars.get(l.id) ?? 0,
      beatStars: stars.get(`${l.id}#beat`) ?? 0,
      locked: i > 0 && !stars.get(l.id) && !stars.get(lessons[i - 1].id),
    }));
  });

  app.get('/api/lessons/:id', async (req, reply) => {
    const l = findLesson((req.params as { id: string }).id);
    return l ?? reply.code(404).send({ error: 'no such lesson' });
  });

  const keyFor = (lessonId: string, mode: unknown, pct: number) =>
    mode === 'beat' ? (pct >= 100 ? `${lessonId}#beat` : `${lessonId}#beat@${pct}`) : lessonId;

  /** Best stars per way of playing one lesson: learn, and keep-the-beat at each tempo step. */
  app.get('/api/lessons/:id/best', async (req) => {
    const id = (req.params as { id: string }).id;
    const profileId = Number((req.query as { profileId?: string }).profileId);
    const get = (key: string) =>
      profileId ? ((db.prepare('SELECT stars FROM progress WHERE profile_id = ? AND lesson_id = ?').get(profileId, key) as { stars: number } | undefined)?.stars ?? 0) : 0;
    const beat: Record<string, number> = {};
    for (const pct of SPEEDS) beat[pct] = get(keyFor(id, 'beat', pct));
    return { learn: get(id), beat };
  });

  app.post('/api/attempts', async (req, reply) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const row = profileRow(b.profileId);
    const lesson = typeof b.lessonId === 'string' ? findLesson(b.lessonId) : undefined;
    if (!row || !lesson) return reply.code(400).send({ error: 'bad profile or lesson' });
    const pct = SPEEDS.includes(Math.round(Number(b.speed) * 100)) ? Math.round(Number(b.speed) * 100) : 100;
    // playing slower can earn at most two stars, so the third needs the written tempo
    const stars = Math.min(b.mode === 'beat' && pct < 100 ? 2 : 3, Math.max(0, Math.round(Number(b.stars) || 0)));
    const accuracy = Math.min(1, Math.max(0, Number(b.accuracy) || 0));
    const durationS = Math.min(3600, Math.max(0, Math.round(Number(b.durationS) || 0)));
    const wrong = Math.max(0, Math.round(Number(b.wrong) || 0));
    const key = keyFor(lesson.id, b.mode, pct);
    db.prepare('INSERT INTO attempt(profile_id, lesson_id, stars, accuracy, steps, wrong, duration_s) VALUES(?,?,?,?,?,?,?)').run(
      row.id, key, stars, accuracy, lesson.steps.filter((x) => x.kind !== 'position').length, wrong, durationS,
    );
    db.prepare(
      `INSERT INTO progress(profile_id, lesson_id, stars, best_accuracy, attempts) VALUES(?,?,?,?,1)
       ON CONFLICT(profile_id, lesson_id) DO UPDATE SET stars = MAX(stars, excluded.stars),
         best_accuracy = MAX(best_accuracy, excluded.best_accuracy), attempts = attempts + 1, updated_at = CURRENT_TIMESTAMP`,
    ).run(row.id, key, stars, accuracy);
    return { ok: true };
  });

  // ---- music library ----
  const spanOf = (s: Song, hand: HandChoice): number => {
    const ps = notesOf(s, hand).map((n) => n.pitch);
    return ps.length ? Math.max(...ps) - Math.min(...ps) : 0;
  };

  type Facts = Omit<SongSummary, 'partStars' | 'stars' | 'beatStars'>;
  const facts = new WeakMap<Song, Facts>();
  /** What is the same for every child: worked out once, because the library asks for all songs every time. */
  const factsOf = (s: Song): Facts => {
    const known = facts.get(s);
    if (known) return known;
    const f: Facts = {
      id: s.id,
      title: s.title,
      composer: s.composer,
      level: s.level,
      autoLevel: s.autoLevel,
      source: s.source,
      icon: s.icon,
      pic: pics.get(s.id),
      license: s.license,
      hands: handsIn(s),
      bars: barCount(s),
      parts: { R: partsFor(s, 'R'), L: partsFor(s, 'L'), RL: partsFor(s, 'RL') },
      span: { R: spanOf(s, 'R'), L: spanOf(s, 'L'), RL: spanOf(s, 'RL') },
      warnings: s.warnings,
    };
    facts.set(s, f);
    return f;
  };

  const songSummary = (s: Song, prog: Map<string, number>): SongSummary => {
    const { parts } = factsOf(s);
    const partStars = (hand: HandChoice) => parts[hand].map((section) => prog.get(lessonIdFor(s.id, hand, section)) ?? 0);
    const star = (hand: HandChoice, suffix: string) => starsFor(prog, s.id, hand, parts[hand], suffix);
    return {
      ...factsOf(s),
      partStars: { R: partStars('R'), L: partStars('L'), RL: partStars('RL') },
      stars: { R: star('R', ''), L: star('L', ''), RL: star('RL', '') },
      beatStars: { R: star('R', '#beat'), L: star('L', '#beat'), RL: star('RL', '#beat') },
    };
  };

  const progressFor = (profileId: number): Map<string, number> => {
    const prog = new Map<string, number>();
    if (profileId)
      for (const r of db.prepare("SELECT lesson_id, stars FROM progress WHERE profile_id = ? AND lesson_id LIKE 's.%'").all(profileId) as unknown as { lesson_id: string; stars: number }[])
        prog.set(r.lesson_id, r.stars);
    return prog;
  };

  app.get('/api/songs', async (req) => {
    const prog = progressFor(Number((req.query as { profileId?: string }).profileId));
    return songs.list().map((s) => songSummary(s, prog));
  });

  app.post('/api/songs/import', async (req, reply) => {
    if (!requireParent(req)) return reply.code(401).send({ error: 'parent only' });
    if (!Buffer.isBuffer(req.body)) return reply.code(415).send({ error: 'send the file as application/octet-stream' });
    const name = String((req.query as { name?: string }).name ?? 'song').slice(0, 120);
    try {
      const parsed = importSong(req.body, name);
      const saved = songs.add({ ...parsed, license: 'Imported by a grown-up; check you may use it.' });
      return songSummary(saved, new Map());
    } catch (e) {
      if (e instanceof ImportError) return reply.code(422).send({ error: e.message });
      throw e;
    }
  });

  app.patch('/api/songs/:id', async (req, reply) => {
    if (!requireParent(req)) return reply.code(401).send({ error: 'parent only' });
    const b = (req.body ?? {}) as Record<string, unknown>;
    const patch: Partial<Pick<Song, 'title' | 'composer' | 'level' | 'license'>> = {};
    if (typeof b.title === 'string' && b.title.trim()) patch.title = b.title.trim().slice(0, 80);
    if (typeof b.composer === 'string') patch.composer = b.composer.trim().slice(0, 80) || undefined;
    if (typeof b.license === 'string') patch.license = b.license.trim().slice(0, 200) || undefined;
    if (b.level !== undefined) {
      const lv = Math.round(Number(b.level));
      if (!(lv >= 1 && lv <= 10)) return reply.code(400).send({ error: 'level must be 1 to 10' });
      patch.level = lv;
    }
    const saved = songs.update((req.params as { id: string }).id, patch);
    return saved ? songSummary(saved, new Map()) : reply.code(404).send({ error: 'no such imported song (built-in songs cannot be edited)' });
  });

  app.delete('/api/songs/:id', async (req, reply) => {
    if (!requireParent(req)) return reply.code(401).send({ error: 'parent only' });
    return songs.remove((req.params as { id: string }).id) ? { ok: true } : reply.code(404).send({ error: 'no such imported song (built-in songs cannot be removed)' });
  });

  const addPractice = (profileId: number, given: unknown): number => {
    const seconds = Math.min(1800, Math.max(0, Math.round(Number(given) || 0)));
    db.prepare(
      `INSERT INTO practice_day(profile_id, day, seconds) VALUES(?,?,?)
       ON CONFLICT(profile_id, day) DO UPDATE SET seconds = seconds + excluded.seconds`,
    ).run(profileId, localDay(), seconds);
    return seconds;
  };

  /** Time at the piano. `free` marks free play, which has no lesson and no stars but counts as something the child chose. */
  app.post('/api/practice', async (req, reply) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const row = profileRow(b.profileId);
    if (!row) return reply.code(400).send({ error: 'bad profile' });
    const seconds = addPractice(row.id, b.seconds);
    if (b.free === true && seconds > 0)
      db.prepare('INSERT INTO attempt(profile_id, lesson_id, stars, accuracy, steps, wrong, duration_s) VALUES(?,?,0,0,0,0,?)').run(row.id, FREE_PLAY, seconds);
    return { ok: true };
  });

  // ---- the note game and the copycat game ----
  /** Everything a child answered, oldest first. */
  const answersOf = (row: ProfileRow): Answer[] =>
    (db.prepare('SELECT card, ok, at FROM note_answer WHERE profile_id = ? ORDER BY id').all(row.id) as unknown as { card: string; ok: number; at: string }[])
      .map(({ card, ok, at }) => ({ card, ok: ok === 1, day: dayOf(at) }));

  for (const [name, { ids, round, key, learned }] of Object.entries(GAMES)) {
    app.get(`/api/profiles/:id/${name}`, async (req, reply) => {
      const row = profileRow((req.params as { id: string }).id);
      return row ? learned(answersOf(row)) : reply.code(404).send({ error: 'no such profile' });
    });

    /** One round, or the beginning of one: that keeps its answers, but only a whole round counts on the path. */
    app.post(`/api/${name}`, async (req, reply) => {
      const b = (req.body ?? {}) as Record<string, unknown>;
      const row = profileRow(b.profileId);
      const given = Array.isArray(b.answers) ? (b.answers as (Partial<Answer> | null)[]) : [null];
      const answers = given.map((a) => ({ card: String(a?.card), ok: a?.ok === true }));
      if (!row || answers.length > MAX_ANSWERS || !answers.every((a) => ids.has(a.card))) return reply.code(400).send({ error: 'bad profile or answers' });
      const seconds = addPractice(row.id, b.seconds);
      db.prepare("INSERT INTO note_answer(profile_id, card, ok) SELECT ?, value ->> 'card', value ->> 'ok' FROM json_each(?)").run(row.id, JSON.stringify(answers));
      const missed = answers.filter((a) => !a.ok).length;
      if (answers.length >= round)
        db.prepare('INSERT INTO attempt(profile_id, lesson_id, stars, accuracy, steps, wrong, duration_s) VALUES(?,?,0,?,?,?,?)').run(
          row.id, key, 1 - missed / answers.length, answers.length, missed, seconds,
        );
      return { ok: true };
    });
  }

  const summaryFor = (row: ProfileRow): Summary => {
    const days = new Map<string, number>();
    for (const r of db.prepare('SELECT day, seconds FROM practice_day WHERE profile_id = ?').all(row.id) as unknown as { day: string; seconds: number }[])
      days.set(r.day, r.seconds);
    const weekSeconds: number[] = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      weekSeconds.push(days.get(localDay(d)) ?? 0);
    }
    let streak = 0;
    for (let i = 0; i < 400; i++) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      if ((days.get(localDay(d)) ?? 0) >= 60) streak++;
      else if (i > 0) break; // today may still be empty without breaking the streak
    }
    const totalStars = (db.prepare('SELECT COALESCE(SUM(stars),0) AS s FROM progress WHERE profile_id = ?').get(row.id) as { s: number }).s;
    return {
      profile: toProfile(row),
      todaySeconds: weekSeconds[6],
      goalSeconds: row.daily_goal_min * 60,
      streakDays: streak,
      weekSeconds,
      totalStars,
    };
  };

  app.get('/api/profiles/:id/summary', async (req, reply) => {
    const row = profileRow((req.params as { id: string }).id);
    return row ? summaryFor(row) : reply.code(404).send({ error: 'no such profile' });
  });

  /** Today's path for one child, worked out from everything played so far. */
  app.get('/api/profiles/:id/plan', async (req, reply) => {
    const row = profileRow((req.params as { id: string }).id);
    if (!row) return reply.code(404).send({ error: 'no such profile' });
    const rows = db.prepare('SELECT lesson_id AS key, stars, at FROM attempt WHERE profile_id = ? ORDER BY id').all(row.id) as unknown as { key: string; stars: number; at: string }[];
    const tries = rows.map(({ key, stars, at }) => ({ key, stars, day: dayOf(at) }));
    const today = localDay();
    const answers = answersOf(row).filter((a) => a.day < today);
    const cards = cardStates(answers);
    const games: Game[] = [];
    if (!allClimbed(climbs(answers))) games.push('copycat');
    if (deckFor(row.reading_mode).some((c) => !cards[c.id]?.known)) games.push('game');
    return makePlan({ today, tries, lessons, songs: songs.list().map(factsOf), reads: row.reading_mode !== 'pre', games });
  });

  app.get('/api/parent/overview', async (req, reply) => {
    if (!requireParent(req)) return reply.code(401).send({ error: 'parent only' });
    const rows = db.prepare('SELECT * FROM profile ORDER BY id').all() as unknown as ProfileRow[];
    const recent = db
      .prepare(
        `SELECT a.profile_id AS profileId, a.lesson_id AS lessonId, a.stars, a.accuracy, a.wrong, a.duration_s AS durationS, a.at
         FROM attempt a ORDER BY a.id DESC LIMIT 30`,
      )
      .all();
    return {
      summaries: rows.map(summaryFor),
      notes: rows.map((r) => cardStates(answersOf(r))),
      copycat: rows.map((r) => climbs(answersOf(r))),
      recent,
      lessons: [
        ...lessons.flatMap((l) => [
          { id: l.id, title: l.title },
          { id: `${l.id}#beat`, title: `${l.title} (keep the beat)` },
        ]),
        ...[...new Set((recent as { lessonId: string }[]).map((r) => r.lessonId))].flatMap((key) => {
          const [base, tail] = key.split('#');
          const l = findLesson(base);
          const known = !tail?.startsWith('beat@') && (key === base || key === `${base}#beat`) && lessons.some((x) => x.id === base);
          if (!l || known) return [];
          return [{ id: key, title: tail ? `${l.title} (keep the beat${tail.startsWith('beat@') ? `, ${tail.slice(5)}%` : ''})` : l.title }];
        }),
      ],
    };
  });

  // ---- settings ----
  app.get('/api/settings', async () => ({ keyColors: JSON.parse(setting('key_colors') ?? 'null') ?? DEFAULT_KEY_COLORS, clips }));

  app.put('/api/settings', async (req, reply) => {
    if (!requireParent(req)) return reply.code(401).send({ error: 'parent only' });
    const { keyColors } = (req.body ?? {}) as { keyColors?: unknown };
    if (!Array.isArray(keyColors) || keyColors.length !== 12 || !keyColors.every((c) => typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c)))
      return reply.code(400).send({ error: 'keyColors must be 12 hex colors' });
    putSetting('key_colors', JSON.stringify(keyColors));
    return { ok: true };
  });

  // ---- pictures, voice clips and the web app ----
  await app.register(fastifyStatic, { root: picsDir, prefix: '/pics/', maxAge: '1h', decorateReply: false });
  await app.register(fastifyStatic, { root: voiceDir, prefix: '/voice/', maxAge: '1h', decorateReply: false });
  const webRoot = opts.webRoot && existsSync(opts.webRoot) ? resolve(opts.webRoot) : undefined;
  if (webRoot) {
    await app.register(fastifyStatic, { root: webRoot });
    app.setNotFoundHandler((req, reply) => {
      if (['/api/', '/ws', '/pics/', '/voice/'].some((p) => req.url.startsWith(p))) return reply.code(404).send({ error: 'not found' });
      return reply.sendFile('index.html');
    });
  }

  return { app, db, hub };
}
