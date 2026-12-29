import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { COPYCAT, FREE_PLAY, makePlan, NOTE_GAME, type PlanInput, type PlanPiece, type PlanStep, type Try } from '../shared/plan';
import { handsIn, lessonIdFor, partsFor } from '../shared/songs';
import { loadLessons } from '../server/lessons';
import { SongStore } from '../server/songs';

const lessons = loadLessons('content/lessons');
const [C, CD, WALK, HOT, LEFT_WALK, , BUTTERFLY, MARY, ODE] = lessons.map((l) => l.id);
const chords = lessons.filter((l) => l.unit === 2).map((l) => l.id);
const [TWO_KEYS, C_CHORD, CHANGE] = chords;

const song = (id: string, level: number, hands: 'R' | 'L' | 'RL' = 'R', count = 2): PlanInput['songs'][number] => {
  const parts = Array.from({ length: count }, (_, i) => i + 1);
  return { id, title: id, level, hands, parts: { R: parts, L: parts, RL: parts } };
};
const songs = [song('a1', 1), song('b1', 1), song('c1', 1), song('d1', 1), song('a2', 2), song('a3', 3, 'RL'), song('a9', 9, 'RL', 12)];

const day = (n: number) => `2027-01-${String(n).padStart(2, '0')}`;
const TODAY = 20;
const on = (d: number, key: string, stars = 3): Try => ({ key, stars, day: day(d) });
const plan = (tries: Try[], over: Partial<PlanInput> = {}) => makePlan({ today: day(TODAY), tries, lessons, songs, reads: false, ...over });
const names = (steps: PlanStep[]) => steps.map((s) => ('id' in s ? `${s.kind} ${s.id}` : s.kind));
const piece = (steps: PlanStep[], kind: PlanPiece['kind']) => steps.find((s): s is PlanPiece => s.kind === kind)!;
const allLessons = (d = 10) => lessons.map((l) => on(d, l.id));
/** Every part of a one-hand song and then the whole piece. */
const finished = (id: string, d: number, hand: 'R' | 'L' = 'R') => [1, 2, 0].map((part) => on(d, lessonIdFor(id, hand, part)));

describe('the plan of the day', () => {
  it('starts a new child on the first three lessons, then lets them choose', () => {
    const p = plan([]);
    expect(names(p)).toEqual([`new ${C}`, `new ${CD}`, `new ${WALK}`, 'fun']);
    expect(p.map((s) => s.done)).toEqual([false, false, false, false]);
    expect(p[0]).toMatchObject({ mode: 'learn', help: 'full', title: 'Find Middle C', icon: '⭐' });
  });

  it('stays the same all day and only ticks off what was played', () => {
    const before = [on(18, C), on(18, CD), on(18, WALK)];
    const morning = plan(before);
    const evening = plan([...before, on(TODAY, WALK, 1), on(TODAY, HOT), on(TODAY, `${HOT}#beat@60`, 2)]);
    expect(names(evening)).toEqual(names(morning));
    expect(morning.map((s) => s.done)).toEqual([false, false, false, false]);
    expect(evening.map((s) => s.done)).toEqual([true, false, true, false]);
  });

  it('is a warm-up, an old piece and a new one as soon as the finger walk is known', () => {
    expect(names(plan([on(19, C)]))).toEqual([`review ${C}`, `new ${CD}`, `new ${WALK}`, 'fun']);
    expect(names(plan([on(19, C), on(19, CD), on(19, WALK)]))).toEqual([`warmup ${WALK}`, `review ${C}`, `new ${HOT}`, 'fun']);
  });

  it('takes turns with the finger walks for the right hand, the left hand and both', () => {
    const warmup = (...tries: Try[]) => piece(plan([on(10, WALK), ...tries]), 'warmup');
    expect(warmup()).toMatchObject({ id: WALK, hands: 'R' });
    expect(warmup(on(11, LEFT_WALK), on(12, WALK))).toMatchObject({ id: LEFT_WALK, hands: 'L' });
    expect(warmup(on(11, LEFT_WALK), on(12, BUTTERFLY))).toMatchObject({ id: WALK });
    expect(warmup(on(11, LEFT_WALK), on(12, BUTTERFLY), on(13, WALK), on(14, LEFT_WALK))).toMatchObject({ id: BUTTERFLY, hands: 'RL' });
    expect(warmup(on(11, CHANGE), on(12, LEFT_WALK), on(13, BUTTERFLY), on(14, WALK))).toMatchObject({ id: CHANGE, hands: 'L' }); // later a change of chords too
  });

  it('reviews songs rather than finger exercises', () => {
    expect(piece(plan([on(1, C), on(1, CD), on(19, WALK), on(19, HOT)]), 'review').id).toBe(HOT);
  });

  const reviewOf = (...tries: Try[]) => piece(plan([on(1, C), on(1, CD), on(1, WALK), ...tries]), 'review').id;

  it('brings weak pieces back the next day and strong ones after a week', () => {
    expect(reviewOf(on(14, MARY), on(19, HOT, 1))).toBe(HOT); // 6 days of 7, 1 day of 1
    expect(reviewOf(on(12, MARY), on(19, HOT, 1))).toBe(MARY); // 8 days of 7
    expect(reviewOf(on(11, MARY, 1), on(18, MARY, 3), on(19, HOT, 2))).toBe(HOT); // the last try counts, not the worst
  });

  it('waits longer for a piece after each day it goes well', () => {
    expect(reviewOf(on(10, MARY), on(13, HOT))).toBe(MARY); // 10 days of 7, 7 days of 7
    expect(reviewOf(on(3, MARY), on(10, MARY), on(13, HOT))).toBe(HOT); // now 10 days of 14
    expect(reviewOf(on(10, MARY), on(10, `${MARY}#beat`), on(13, HOT))).toBe(MARY); // twice on one day counts once
    expect(reviewOf(on(3, MARY), on(10, MARY, 1), on(11, MARY), on(13, HOT))).toBe(MARY); // a weak day starts over
  });

  it('plays a piece with three stars to the beat, and others note by note again', () => {
    expect(piece(plan([on(19, WALK, 3)]), 'warmup').mode).toBe('beat');
    expect(piece(plan([on(19, WALK, 2)]), 'warmup').mode).toBe('learn');
  });

  it('gives readers hints on pieces that went well, and always shows small children the keys', () => {
    const help = (tries: Try[], reads: boolean) => piece(plan(tries, { reads }), 'review').help;
    expect(help([on(19, HOT, 2)], true)).toBe('some');
    expect(help([on(18, HOT, 3), on(19, HOT, 1)], true)).toBe('full');
    expect(help([on(19, HOT, 3)], false)).toBe('full');
    expect(piece(plan([on(19, HOT)], { reads: true }), 'new').help).toBe('full');
  });

  it('ticks the last step for anything the child chose, free play included', () => {
    const fun = (...today: Try[]) => plan(today).at(-1)!.done;
    expect(fun(on(TODAY, C), on(TODAY, `${C}#beat`))).toBe(false);
    expect(fun(on(TODAY, ODE))).toBe(true);
    expect(fun(on(TODAY, 's.a9.R.1', 1))).toBe(true);
    expect(fun(on(TODAY, FREE_PLAY, 0))).toBe(true);
    expect(plan([on(19, FREE_PLAY, 0)]).at(-1)!.done).toBe(false);
  });

  it('has a game after the warm-up as long as it has something to teach', () => {
    const tries = [on(19, C), on(19, CD), on(19, WALK)];
    expect(names(plan(tries, { games: ['game'] }))).toEqual([`warmup ${WALK}`, 'game', `review ${C}`, `new ${HOT}`, 'fun']);
    expect(names(plan(tries, { games: ['copycat'] }))).toEqual([`warmup ${WALK}`, 'copycat', `review ${C}`, `new ${HOT}`, 'fun']);
    expect(names(plan(tries, { games: [] }))).toEqual([`warmup ${WALK}`, `review ${C}`, `new ${HOT}`, 'fun']);
    expect(names(plan([on(19, C)], { games: ['game'] }))).toEqual([`review ${C}`, `new ${CD}`, `new ${WALK}`, 'fun']); // first a walk over five keys
  });

  it('has one game a day, and they take turns', () => {
    const tries = [on(10, WALK)];
    const came = [11, 12, 13, 14, 15].map((d) => {
      const { kind } = makePlan({ today: day(d), tries, lessons, songs, reads: false, games: ['copycat', 'game'] })[1];
      if (d !== 13) tries.push(on(d, kind === 'game' ? NOTE_GAME : COPYCAT, 0));
      return kind;
    });
    expect(came).toEqual(['copycat', 'game', 'copycat', 'copycat', 'game']); // on day 13 it was not played, so it comes back
  });

  it('ticks off the game, or takes it for the free choice when it was not on the path', () => {
    const done = (key: string, games: PlanInput['games']) => plan([on(19, WALK), on(TODAY, key, 0)], { games }).filter((s) => s.done).map((s) => s.kind);
    expect(done(NOTE_GAME, ['game'])).toEqual(['game']);
    expect(done(COPYCAT, ['copycat', 'game'])).toEqual(['copycat']);
    expect(done(NOTE_GAME, ['copycat', 'game'])).toEqual(['fun']);
    expect(done(COPYCAT, [])).toEqual(['fun']);
    expect(plan([on(19, WALK), on(19, NOTE_GAME, 0)], { games: ['game'] })[1].done).toBe(false);
  });
});

describe('the plan after the lessons', () => {
  it('goes through the easy songs part by part, then the whole piece', () => {
    const next = (...tries: Try[]) => piece(plan([...allLessons(), ...tries]), 'new').id;
    expect(next()).toBe('s.a1.L.1');
    expect(next(on(18, 's.a1.R.1', 1))).toBe('s.a1.R.2');
    expect(next(on(18, 's.a1.R.1'), on(19, 's.a1.R.2'))).toBe('s.a1.R.0');
    expect(next(...finished('a1', 19))).toBe('s.b1.L.1');
    expect(next(on(19, 's.a1.R.0'))).toBe('s.b1.L.1'); // the whole piece in one go is fine too
    expect(next(on(18, 's.c1.R.1'))).toBe('s.c1.R.2'); // what the child started comes first
  });

  it('lets the hands take turns with the songs for one hand', () => {
    const tries = allLessons();
    const seen: PlanPiece[] = [];
    for (let i = 0; i < 9; i++) {
      const p = piece(plan(tries), 'new');
      seen.push(p);
      tries.push(on(13, p.id));
    }
    expect(seen.map((p) => p.id)).toEqual(['s.a1.L.1', 's.a1.L.2', 's.a1.L.0', 's.b1.R.1', 's.b1.R.2', 's.b1.R.0', 's.c1.L.1', 's.c1.L.2', 's.c1.L.0']);
    expect(seen.map((p) => p.hands).join('')).toBe('LLLRRRLLL');
  });

  it('goes on with the hand the child chose, and is content when one hand knows a song', () => {
    const next = (...tries: Try[]) => piece(plan([...allLessons(), ...tries]), 'new').id;
    expect(next(on(18, 's.a1.R.1'), on(19, 's.a1.L.1'))).toBe('s.a1.L.2');
    expect(next(...finished('a1', 18, 'L'))).toBe('s.b1.R.1');
    expect(next(...finished('a1', 18, 'L'), on(19, 's.a1.R.1'))).toBe('s.b1.L.1'); // no duty to learn it twice
  });

  it('reviews a song with the hand that played it last', () => {
    const review = (...tries: Try[]) => piece(plan([...allLessons(19), ...tries]), 'review');
    expect(review(on(1, 's.a1.R.0'), on(2, 's.a1.L.0'))).toMatchObject({ id: 's.a1.L.0', hands: 'L' });
    expect(review(on(1, 's.a1.L.0'), on(2, 's.a1.R.0'))).toMatchObject({ id: 's.a1.R.0', hands: 'R' });
    expect(review(on(1, 's.a1.R.0'), on(2, 's.a1.L.1'))).toMatchObject({ id: 's.a1.R.0' }); // the left one cannot play it yet
  });

  it('starts with the shorter songs of a level', () => {
    const p = plan(allLessons(), { songs: [song('long', 1, 'R', 5), song('short', 1, 'R', 2), song('tiny', 2, 'R', 0)] });
    expect(piece(p, 'new').id).toBe('s.short.L.1');
  });

  it('teaches two-handed songs part by part: each hand alone, then together', () => {
    const tries = [...allLessons(), on(12, 's.a3.R.1')];
    const seen: string[] = [];
    for (let i = 0; i < 7; i++) {
      const { id } = piece(plan(tries), 'new');
      seen.push(id);
      tries.push(on(13, id));
    }
    expect(seen).toEqual(['s.a3.L.1', 's.a3.RL.1', 's.a3.R.2', 's.a3.L.2', 's.a3.RL.2', 's.a3.RL.0', 's.a1.L.1']);
  });

  it('does not ask for one hand again when that hand knows the whole piece', () => {
    expect(piece(plan([...allLessons(), on(12, 's.a3.R.0')]), 'new').id).toBe('s.a3.L.1');
    expect(piece(plan([...allLessons(), on(12, 's.short.R.0')], { songs: [song('short', 3, 'RL', 0)] }), 'new').id).toBe('s.short.L.0');
  });

  it('moves up a level after ten songs that go well to the beat', () => {
    const many = [...Array.from({ length: 12 }, (_, i) => song(`e${i}`, 1)), song('a2', 2), song('a3', 3, 'RL')];
    const next = (count: number, tail: string, stars = 2) => {
      const tries = Array.from({ length: count }, (_, i) => [...finished(`e${i}`, 11), on(12, `s.e${i}.R.0${tail}`, stars)]).flat();
      return piece(plan([...allLessons(), ...tries], { songs: many }), 'new').id;
    };
    expect(next(9, '#beat')).toBe('s.e9.L.1');
    expect(next(10, '#beat')).toBe('s.a2.L.1');
    expect(next(10, '#beat@60')).toBe('s.a2.L.1'); // slowly is fine
    expect(next(10, '#beat', 1)).toBe('s.e10.L.1');
    expect(next(10, '')).toBe('s.e10.L.1'); // finding the lit keys is not enough
    expect(next(12, '')).toBe('s.a2.L.1'); // but nobody gets stuck
  });

  it('follows a child who plays something harder well', () => {
    const p = plan([...allLessons(), on(12, 's.a2.R.0'), on(12, 's.a2.R.0#beat', 2)]);
    expect(piece(p, 'new').id).toBe('s.a3.R.1');
  });

  it('has the chords as soon as a song of level 2 goes well, one lesson a day', () => {
    const first = lessons.filter((l) => l.unit === 1).map((l) => on(10, l.id));
    const next = (...tries: Try[]) => names(plan([...first, ...tries])).filter((n) => n.startsWith('new'));
    const reached = [...finished('a2', 11), on(12, 's.a2.R.0#beat', 2)];
    expect(next(...finished('a2', 11))).toEqual(['new s.a1.L.1']);
    expect(next(...reached)).toEqual([`new ${TWO_KEYS}`]);
    expect(next(...reached, on(13, TWO_KEYS))).toEqual([`new ${C_CHORD}`]);
    expect(next(...reached, on(13, 's.b1.R.1'))).toEqual(['new s.b1.R.2']); // what the child started comes first
    expect(next(...reached, ...chords.map((id) => on(13, id)))).toEqual(['new s.a3.R.1']);
  });

  it('leaves the chords out for a child who plays harder songs already', () => {
    const next = (level: number) => {
      const tries = [...lessons.filter((l) => l.unit === 1).map((l) => on(10, l.id)), ...finished('own', 11), on(12, 's.own.R.0#beat')];
      return piece(plan(tries, { songs: [song('own', level), song('next', level)] }), 'new').id;
    };
    expect([1, 2, 3, 4].map(next)).toEqual(['s.next.L.1', TWO_KEYS, TWO_KEYS, 's.next.L.1']);
  });

  it('does not make a beginner finish a hard piece that was started for fun', () => {
    expect(piece(plan([...allLessons(), on(19, 's.a9.R.1', 1)]), 'new').id).toBe('s.a1.L.1');
    expect(piece(plan([on(18, C), on(19, 's.a9.R.1', 1)]), 'new').id).toBe(CD);
  });

  it('skips the lessons for somebody who already plays harder pieces', () => {
    const p = plan([on(19, 's.a9.R.1')]);
    expect(names(p)).toEqual(['new s.a9.L.1', 'fun']);
  });

  it('reviews one part of a long piece, the one that was played longest ago', () => {
    const long = Array.from({ length: 12 }, (_, i) => on(2 + i, `s.a9.R.${((i + 3) % 12) + 1}`));
    const p = plan([...long, on(17, 's.a3.RL.0'), ...finished('a1', 19)], { songs: songs.filter((s) => s.id !== 'a3') });
    expect(piece(p, 'new').id).toBe('s.a9.L.1');
    const other = plan([...allLessons(19), ...long]);
    expect(piece(other, 'review').id).toBe('s.a9.R.4');
  });

  it('forgets songs that a grown-up removed', () => {
    const p = plan([...allLessons(1), on(3, 's.gone.R.1', 1), on(3, 's.gone.R.0', 1)]);
    expect(names(p).join()).not.toContain('gone');
  });
});

describe('a year of daily practice', () => {
  const store = new SongStore('content/songs', mkdtempSync(join(tmpdir(), 'plan-')));
  const library = store.list().map((s) => ({ ...s, hands: handsIn(s), parts: { R: partsFor(s, 'R'), L: partsFor(s, 'L'), RL: partsFor(s, 'RL') } }));
  const tries: Try[] = [];
  const days = Array.from({ length: 365 }, (_, i) => {
    const today = new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10);
    const p = makePlan({ today, tries, lessons, songs: library, reads: true });
    const known = new Set(tries.map((t) => t.key));
    const weak = i % 5 === 0; // most days go well
    for (const s of p) {
      if (!('id' in s)) continue;
      if (s.mode === 'learn') tries.push({ key: s.id, stars: weak ? 1 : 3, day: today });
      if (s.mode === 'beat' || s.kind === 'new') tries.push({ key: `${s.id}#beat`, stars: weak ? 1 : 3, day: today });
    }
    return { steps: p, known, weak };
  });

  it('always has something new that was not played before', () => {
    for (const { steps, known } of days) {
      const fresh = steps.filter((s): s is PlanPiece => s.kind === 'new');
      expect(fresh.length).toBeGreaterThan(0);
      for (const s of fresh) expect(known.has(s.id)).toBe(false);
    }
  });

  it('has at most three pieces a day, and never the same one twice', () => {
    for (const { steps } of days) {
      const ids = steps.flatMap((s) => ('id' in s ? [s.id] : []));
      expect(ids.length).toBeLessThanOrEqual(3);
      expect(new Set(ids).size).toBe(ids.length);
      expect(steps.at(-1)!.kind).toBe('fun');
    }
  });

  const reviewed = days.map(({ steps }) => steps.find((s): s is PlanPiece => s.kind === 'review')?.title);

  it('does not review the same piece two days in a row, unless it went badly', () => {
    for (let i = 10; i < days.length; i++) if (!days[i - 1].weak) expect(reviewed[i]).not.toBe(reviewed[i - 1]);
  });

  it('brings every new song back within three weeks', () => {
    days.slice(0, 340).forEach(({ steps }, i) => {
      const s = piece(steps, 'new');
      if (s.id.endsWith('.0')) expect(reviewed.slice(i + 1, i + 22)).toContain(s.title);
    });
  });

  it('gives the left hand as many of the songs for one hand as the right', () => {
    const single = new Set(library.filter((s) => s.hands !== 'RL').map((s) => s.title));
    const hands = days.map(({ steps }) => piece(steps, 'new')).flatMap((s) => (single.has(s.title) && s.id.endsWith('.0') ? s.hands : []));
    expect(hands.length).toBeGreaterThan(10);
    expect(Math.abs(hands.filter((h) => h === 'L').length - hands.length / 2)).toBeLessThanOrEqual(1);
  });

  it('gets harder little by little', () => {
    const levelOf = new Map(library.map((s) => [s.title, s.level]));
    const levels = days.flatMap(({ steps }) => levelOf.get(piece(steps, 'new').title) ?? []);
    levels.forEach((l, i) => { if (i > 0) expect(l - levels[i - 1]).toBeLessThanOrEqual(1); });
    expect(levels[0]).toBe(1);
    expect(levels.at(-1)!).toBeGreaterThanOrEqual(3);
    expect(levels.at(-1)!).toBeLessThanOrEqual(5); // nobody plays Chopin after a year
  });
});
