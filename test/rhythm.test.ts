import { describe, expect, it } from 'vitest';
import { BeatSession, pulse, schedule, windowFor } from '../shared/rhythm';
import { WaitSession } from '../shared/scoring';
import type { InputEvent, LessonStep } from '../shared/types';

const on = (pitch: number): InputEvent => ({ type: 'on', pitch, vel: 80, t: 0, source: 'node' });

describe('schedule', () => {
  it('places notes by beat length and skips the hand-position step', () => {
    const steps: LessonStep[] = [
      { pitches: [60, 62, 64, 65, 67], kind: 'position' },
      { pitches: [64], beats: 1, finger: [3] },
      { pitches: [62], beats: 2, finger: [2] },
      { pitches: [60, 64], beats: 0.5 },
    ];
    const s = schedule(steps, 60);
    expect(s.beatMs).toBe(1000);
    expect(s.notes.map((n) => [n.pitch, n.at])).toEqual([[64, 0], [62, 1000], [60, 3000], [64, 3000]]);
    expect(s.notes[0].finger).toBe(3);
    expect(s.totalMs).toBe(3500);
  });

  it('puts the word on the tune, not on the chord under it', () => {
    const sung = (step: LessonStep) => schedule([{ ...step, word: 'Row' }], 60).notes.flatMap((n) => (n.word ? n.pitch : []));
    expect(sung({ pitches: [48, 52, 55, 67], hands: ['L', 'L', 'L', 'R'] })).toEqual([67]);
    expect(sung({ pitches: [60, 64] })).toEqual([64]);
    expect(sung({ pitches: [48, 52, 55], hands: ['L', 'L', 'L'] })).toEqual([48]);
  });
});

describe('BeatSession', () => {
  const notes = schedule([{ pitches: [60] }, { pitches: [62] }, { pitches: [64] }, { pitches: [65] }], 60).notes;

  it('judges early, good and late and never matches the wrong pitch', () => {
    const b = new BeatSession(notes, 400, 200);
    expect(b.feed(60, 50)).toMatchObject({ kind: 'hit', judge: 'good' });
    expect(b.feed(62, 1000 - 300)).toMatchObject({ kind: 'hit', judge: 'early' });
    expect(b.feed(64, 2000 + 350)).toMatchObject({ kind: 'hit', judge: 'late' });
    expect(b.feed(67, 3000)).toEqual({ kind: 'extra', pitch: 67, due: false });
  });

  it('rejects presses outside the window and lets a note be matched only once', () => {
    const b = new BeatSession(notes, 400, 200);
    expect(b.feed(60, 600).kind).toBe('extra');
    expect(b.feed(60, 100).kind).toBe('hit');
    expect(b.feed(60, 120).kind).toBe('extra');
  });

  it('tells a wrong key from the right key at the wrong moment', () => {
    const b = new BeatSession(notes, 200);
    expect(b.feed(62, 1450)).toMatchObject({ kind: 'extra', due: true }); // too late
    expect(b.feed(64, 1550)).toMatchObject({ kind: 'extra', due: true }); // too early
    expect(b.feed(62, 1900)).toMatchObject({ kind: 'extra', due: true }); // so late that the next note is there already
    expect(b.feed(60, 2000)).toMatchObject({ kind: 'extra', due: false });
    b.feed(62, 1000);
    expect(b.feed(62, 2000)).toMatchObject({ kind: 'extra', due: false }); // the last key again instead of the next one
    const chord = new BeatSession(schedule([{ pitches: [60, 64] }], 60).notes, 200);
    chord.feed(64, 0);
    expect(chord.feed(64, 50)).toMatchObject({ kind: 'extra', due: true }); // twice
  });

  it('reports missed notes and gives stars by accuracy, with one star for finishing', () => {
    const b = new BeatSession(notes, 400, 200);
    b.feed(60, 0);
    b.feed(62, 1000);
    b.feed(64, 2000);
    expect(b.missedBy(3200)).toEqual([]);
    expect(b.missedBy(3500)).toEqual([3]);
    expect(b.stats()).toMatchObject({ total: 4, hits: 3, missed: 1, accuracy: 0.75, stars: 2 });
    expect(new BeatSession(notes, 400).stats()).toMatchObject({ hits: 0, stars: 1 });
    const all = new BeatSession(notes, 400);
    [60, 62, 64, 65].forEach((p, i) => all.feed(p, i * 1000));
    expect(all.stats().stars).toBe(3);
  });

  it('needs clean playing for the upper stars, and says what to work on', () => {
    const play = (extra: number, played = 4) => {
      const b = new BeatSession(notes, 400);
      notes.slice(0, played).forEach((n) => b.feed(n.pitch, n.at));
      for (let i = 0; i < extra; i++) expect(b.feed(72, 1500).kind).toBe('extra');
      const { stars, weak } = b.stats();
      return [stars, weak];
    };
    expect(play(0)).toEqual([3, undefined]);
    expect(play(1)).toEqual([3, undefined]); // one slip in four notes is fine
    expect(play(2)).toEqual([2, 'keys']);
    expect(play(4)).toEqual([2, 'keys']);
    expect(play(5)).toEqual([1, 'keys']); // more wrong keys than notes
    expect(play(0, 3)).toEqual([2, undefined]);
    expect(play(0, 1)).toEqual([1, 'time']);
    expect(play(2, 1)).toEqual([1, 'time']);
  });

  it('advises on the keys only when wrong keys were the main trouble', () => {
    const advice = (...played: [pitch: number, t: number][]) => {
      const b = new BeatSession(notes, 200);
      for (const [p, t] of played) b.feed(p, t);
      return b.stats().weak;
    };
    expect(advice([60, 0], [62, 1400], [64, 2400], [65, 3000])).toBe('time'); // two keys too late
    expect(advice([60, 0], [61, 1000], [66, 2000], [65, 3000])).toBe('keys'); // two wrong keys instead
    expect(advice([60, 0], [60, 100], [60, 200], [62, 1000], [62, 1100], [64, 2000], [65, 3000])).toBe('time'); // the right keys, but hammered
  });

  it('does not count keys tried before the first note or after the last', () => {
    const b = new BeatSession(notes, 400);
    expect(b.feed(60, -900).kind).toBe('outside');
    expect(b.feed(72, 3500).kind).toBe('outside');
    expect(b.stats().extra).toBe(0);
    expect(b.feed(72, -300).kind).toBe('extra');
  });

  it('uses wider timing windows for younger readers', () => {
    expect(windowFor('pre')).toBeGreaterThan(windowFor('early'));
    expect(windowFor('early')).toBeGreaterThan(windowFor('standard'));
  });
});

describe('hand-position step in WaitSession', () => {
  const steps: LessonStep[] = [
    { pitches: [60, 62, 64, 65, 67], kind: 'position' },
    { pitches: [60] },
  ];
  it('needs all five keys, never counts a stray key, and is not scored', () => {
    const s = new WaitSession(steps);
    expect(s.feed(on(61)).kind).toBe('ignored');
    for (const p of [60, 62, 64, 65]) expect(s.feed(on(p)).kind).toBe('partial');
    expect(s.feed(on(67)).kind).toBe('correct');
    expect(s.current).toBe(1);
    s.feed(on(60));
    expect(s.stats()).toMatchObject({ steps: 1, wrong: 0, stars: 3 });
  });
  it('can be skipped', () => {
    const s = new WaitSession(steps);
    s.skip();
    expect(s.current).toBe(1);
  });
});

describe('metronome', () => {
  it('clicks the beat of the time signature and counts in at least three clicks', () => {
    const of = (top: number, bottom: number) => Object.values(pulse([top, bottom]));
    expect(of(4, 4)).toEqual([1, 4, 4]);
    expect(of(3, 4)).toEqual([1, 3, 3]);
    expect(of(2, 4)).toEqual([1, 2, 4]);
    expect(of(6, 8)).toEqual([1.5, 2, 4]); // two dotted quarter notes in a bar
    expect(of(3, 8)).toEqual([0.5, 3, 3]);
    expect(of(2, 2)).toEqual([2, 2, 4]);
    expect(pulse()).toEqual(pulse([4, 4]));
  });
});
