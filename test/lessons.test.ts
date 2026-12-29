import { describe, expect, it } from 'vitest';
import { loadLessons } from '../server/lessons';

const lessons = loadLessons('content/lessons');

describe('the lessons that ship with the app', () => {
  it('shows every finger number on the hand picture above it', () => {
    for (const l of lessons)
      for (const s of l.steps)
        s.pitches.forEach((p, i) => {
          const finger = s.finger![i];
          const key = (s.hands?.[i] ?? 'R') === 'R' ? l.hand?.[finger - 1] : l.leftHand?.[5 - finger];
          expect(key, `${l.id}: finger ${finger}`).toBe(p);
        });
  });

  it('starts every lesson that needs more than one finger with the hand in place', () => {
    for (const l of lessons) {
      const placed = l.steps.filter((s) => s.kind === 'position').map((s) => s.pitches);
      const hands = [l.leftHand, l.hand].filter(Boolean);
      expect(l.steps.slice(0, placed.length).every((s) => s.kind === 'position'), l.id).toBe(true); // and never moves it later
      if (new Set(l.steps.flatMap((s) => s.pitches)).size > 2) expect(placed, l.id).toEqual(hands);
    }
  });

  it('has all its keys on the screen and something to say', () => {
    for (const l of lessons) {
      expect(l.steps.flatMap((s) => s.pitches).every((p) => p >= l.range[0] && p <= l.range[1]), l.id).toBe(true);
      expect(l.say.intro && l.say.success, l.id).toBeTruthy();
    }
  });

  it('uses the left hand early, and both hands together before the first longer songs', () => {
    const first = (test: (l: (typeof lessons)[number]) => unknown) => lessons.findIndex(test);
    expect(first((l) => l.leftHand)).toBeLessThan(5);
    expect(first((l) => l.leftHand && l.hand)).toBeLessThan(first((l) => l.id.includes('mary')));
  });

  const played = (l: (typeof lessons)[number]) => l.steps.filter((s) => s.kind !== 'position');

  it('says for every key of a step which finger and hand play it and how long, or for none', () => {
    for (const l of lessons)
      for (const s of l.steps)
        for (const list of [s.finger, s.hands, s.lens]) if (list) expect(list.length, l.id).toBe(s.pitches.length);
  });

  it('goes from two keys to a chord of three, and changes chords with one hand before both', () => {
    const chords = lessons.filter((l) => l.unit === 2);
    expect(chords.map((l) => Math.max(...played(l).map((s) => s.hands?.filter((h) => h === 'L').length ?? 0)))).toEqual([2, 3, 3, 3, 3, 3]);
    expect(chords.map((l) => Boolean(l.hand))).toEqual([false, false, false, true, false, true]);
  });

  it('keeps the tune of a song when chords join in, and fills every bar', () => {
    const tune = (id: string) => played(lessons.find((l) => l.id === id)!).map((s) => [s.pitches.at(-1), s.beats]);
    expect(tune('u2-04-hot-cross-buns-chords')).toEqual(tune('u1-04-hot-cross-buns'));
    expect(tune('u2-06-little-lamb-chords')).toEqual(tune('u1-05-mary-had-a-little-lamb'));
    for (const l of lessons.filter((x) => x.timeSig)) expect(played(l).reduce((sum, s) => sum + s.beats!, 0) % l.timeSig![0], l.id).toBe(0);
  });
});
