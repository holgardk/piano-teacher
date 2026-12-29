import { describe, expect, it } from 'vitest';
import { Drill, WaitSession } from '../shared/scoring';
import type { InputEvent, LessonStep } from '../shared/types';

const on = (pitch: number, vel = 80): InputEvent => ({ type: 'on', pitch, vel, t: 0, source: 'node' });
const off = (pitch: number): InputEvent => ({ type: 'off', pitch, t: 0, source: 'node' });

describe('WaitSession', () => {
  const steps = [{ pitches: [60] }, { pitches: [62] }, { pitches: [64, 67] }];

  it('advances on the right notes and finishes with three stars', () => {
    const s = new WaitSession(steps);
    expect(s.feed(on(60))).toEqual({ kind: 'correct', step: 0, done: false });
    s.feed(off(60));
    expect(s.feed(on(62)).kind).toBe('correct');
    expect(s.feed(on(64)).kind).toBe('partial');
    expect(s.feed(on(67))).toEqual({ kind: 'correct', step: 2, done: true });
    expect(s.stats()).toMatchObject({ steps: 3, wrong: 0, accuracy: 1, stars: 3 });
  });

  it('never advances on a wrong note and counts it once per step for stars', () => {
    const s = new WaitSession(steps);
    expect(s.feed(on(61)).kind).toBe('wrong');
    expect(s.feed(on(59)).kind).toBe('wrong');
    expect(s.current).toBe(0);
    s.feed(on(60));
    s.feed(on(62));
    s.feed(on(64));
    s.feed(on(67));
    const st = s.stats();
    expect(st.wrong).toBe(2);
    expect(st.accuracy).toBeCloseTo(2 / 3);
    expect(st.stars).toBe(1);
  });

  it('wants the keys of a step down together, but takes them one after the other from a mouse or a computer keyboard', () => {
    const tap = (s: WaitSession, pitch: number, source: InputEvent['source']) => {
      const r = s.feed({ ...on(pitch), source });
      s.feed({ ...off(pitch), source });
      return r.kind;
    };
    for (const source of ['node', 'webmidi', 'touch'] as const) {
      const s = new WaitSession([{ pitches: [64, 67] }]);
      expect([tap(s, 64, source), tap(s, 67, source)]).toEqual(['partial', 'partial']);
      expect(s.found).toEqual([]);
    }
    for (const source of ['mouse', 'keyboard'] as const) {
      const s = new WaitSession([{ pitches: [64, 67] }, { pitches: [64, 72] }]);
      expect(tap(s, 64, source)).toBe('partial');
      expect(tap(s, 60, source)).toBe('wrong');
      expect(s.found).toEqual([64]);
      expect(tap(s, 67, source)).toBe('correct');
      expect(s.found).toEqual([]); // the same key counts again for the next step
      expect([tap(s, 72, source), tap(s, 64, source)]).toEqual(['partial', 'correct']);
    }
  });

  it('notices once per step that the keys of a chord only come one after the other', () => {
    const s = new WaitSession([{ pitches: [48, 50, 52, 53, 55], kind: 'position' }, { pitches: [48, 52, 55] }, { pitches: [53, 55] }]);
    const tapped = (...pitches: number[]) => pitches.map((p) => (s.feed(on(p)), s.feed(off(p)).kind));
    expect(tapped(48, 50, 52, 53, 55)).not.toContain('apart'); // finding the keys takes its time
    s.skip();
    expect(tapped(48, 52, 55)).toEqual(['ignored', 'ignored', 'apart']);
    expect(tapped(48, 52, 55)).not.toContain('apart');
    for (const p of [48, 52, 55]) s.feed(on(p));
    expect(s.current).toBe(2);
    for (const p of [48, 52, 55]) expect(s.feed(off(p)).kind).toBe('ignored'); // letting go of a finished chord is fine
    expect(tapped(50, 53)).toEqual(['ignored', 'ignored']); // a wrong key is something else
    expect(tapped(53)).toEqual(['apart']);
    expect(s.stats().wrong).toBe(1);
  });

  it('ignores note-off, velocity-0 and pedal events and stays inert after finishing', () => {
    const s = new WaitSession([{ pitches: [60] }]);
    expect(s.feed(off(60)).kind).toBe('ignored');
    expect(s.feed(on(60, 0)).kind).toBe('ignored');
    expect(s.feed({ type: 'cc', cc: 64, value: 127, t: 0, source: 'node' }).kind).toBe('ignored');
    s.feed(on(60));
    expect(s.done).toBe(true);
    expect(s.feed(on(61)).kind).toBe('ignored');
  });
});

describe('the tricky bit', () => {
  const HAND: LessonStep = { pitches: [60, 62, 64, 65, 67], kind: 'position' };
  /** Plays all steps; `wrong` says how many wrong keys come before which step. */
  const played = (steps: LessonStep[], wrong: Record<number, number>) => {
    const s = new WaitSession(steps);
    steps.forEach((step, i) => {
      for (let n = 0; n < (wrong[i] ?? 0); n++) s.feed(on(100));
      for (const p of step.pitches) s.feed(on(p));
    });
    expect(s.done).toBe(true);
    return s.trickyBit();
  };
  const notes = (n: number, beats = 1): LessonStep[] => Array.from({ length: n }, (_, i) => ({ pitches: [60 + (i % 5)], beats }));

  it('has a run-up of two notes, the hard note and three more', () => {
    expect(played(notes(16), { 8: 1 })).toEqual([6, 12]);
  });

  it('is not offered after a clean run or for a very short piece', () => {
    expect(played(notes(16), {})).toBeUndefined();
    expect(played(notes(9), { 4: 2 })).toBeUndefined();
  });

  it('keeps its length at both ends and leaves out the hand position', () => {
    expect(played([HAND, ...notes(16)], { 1: 1 })).toEqual([1, 7]);
    expect(played([HAND, ...notes(16)], { 16: 1 })).toEqual([11, 17]);
  });

  it('is where most mistakes are close together', () => {
    expect(played(notes(24), { 3: 1, 14: 1, 16: 1 })).toEqual([12, 18]);
    expect(played(notes(24), { 3: 2, 14: 1 })).toEqual([1, 7]);
    // many keys tried on one note count no more than three
    expect(played(notes(24), { 3: 9, 14: 2, 15: 2 })).toEqual([12, 18]);
  });

  it('is longer in fast music, at least one beat before and two after', () => {
    expect(played(notes(64, 0.25), { 32: 1 })).toEqual([28, 40]);
    const timed = notes(64, 0.25).map((s, i) => ({ ...s, at: i * 0.25 }));
    expect(played(timed, { 32: 1 })).toEqual([28, 40]);
  });

  it('is learned after three rounds in a row without a mistake', () => {
    const d = new Drill();
    expect([true, true, false, true, true].map((clean) => d.round(clean))).toEqual([false, false, false, false, false]);
    expect(d.clean).toBe(2);
    expect(d.cleared).toBe(false);
    expect(d.round(true)).toBe(true);
    expect(d.cleared).toBe(true);
  });

  it('is enough after eight rounds, so nobody gets stuck in it', () => {
    const d = new Drill();
    const over = Array.from({ length: 8 }, (_, i) => d.round(i % 2 === 0));
    expect(over).toEqual([false, false, false, false, false, false, false, true]);
    expect(d.cleared).toBe(false);
  });
});
