import { describe, expect, it } from 'vitest';
import { estimateLevel, features, levelOfHenle } from '../shared/difficulty';
import type { SongNote } from '../shared/types';

const line = (pitches: number[], hand: 'R' | 'L' = 'R', gap = 1, start = 0, len = gap): SongNote[] =>
  pitches.map((pitch, i) => ({ pitch, at: start + i * gap, beats: len, hand }));
const level = (notes: SongNote[], bpm = 60) => estimateLevel({ notes, bpm });

describe('the first levels follow the order children learn in', () => {
  const walk = [60, 62, 64, 65, 67, 65, 64, 62, 60];
  it('level 1: one hand that stays on five white keys', () => {
    expect(level(line([64, 64, 64, 64, 67, 64, 64, 64, 67, 64, 60, 64, 62, 62, 62, 62, 60]))).toBe(1);
    expect(level(line([48, 50, 52, 53, 55], 'L'))).toBe(1);
    expect(level(line([67, 69, 71, 72, 74]))).toBe(1); // any five in a row, not only from C
  });
  it('level 2: the hand has to move, or a black key', () => {
    expect(level(line([...walk, 69, 67]))).toBe(2);
    expect(level(line([60, 62, 64, 66, 67]))).toBe(2);
  });
  it('hands that take turns are no harder than one hand', () => {
    expect(level([...line(walk), ...line([48, 50, 52, 50, 48], 'L', 1, 9)])).toBe(1);
  });
  it('level 3: both hands at the same time', () => {
    expect(level([...line(walk), ...line([48, 52, 48], 'L', 4)])).toBe(3);
    expect(level([...line([72, 74], 'R', 4), ...line([48], 'L', 1, 5)])).toBe(3); // the left hand comes in under a held note
  });
});

describe('what makes a piece harder', () => {
  const tune = [60, 62, 64, 60, 60, 62, 64, 60];
  const two = (rh: number[], lh: number[], gap = 0.5) => [...line(rh, 'R', gap), ...line(lh, 'L', gap)];
  it('new material, not length: a tune played four times is hardly harder than once', () => {
    const once = features({ notes: line(tune), bpm: 60 });
    const often = features({ notes: line([...tune, ...tune, ...tune, ...tune]), bpm: 60 });
    const fresh = features({ notes: line([...tune, 65, 64, 62, 67, 60, 65, 67, 62, 64, 65, 60, 67, 64, 67, 65, 62, 62, 60, 67, 64, 65, 65, 60, 64]), bpm: 60 });
    expect(often.newness).toBeLessThan(once.newness + 0.6);
    expect(fresh.newness).toBeGreaterThan(often.newness + 0.6);
  });
  it('more different keys, a wider reach and a faster tempo', () => {
    const base = two([72, 71, 72, 69, 71, 67, 69, 72], [48, 55, 52, 55, 48, 55, 52, 55]);
    const wide = two([72, 83, 61, 90, 66, 75, 58, 80], [48, 31, 58, 37, 25, 51, 34, 44]);
    expect(level(wide)).toBeGreaterThan(level(base));
    expect(level(base, 240)).toBeGreaterThanOrEqual(level(base, 30));
    expect(features({ notes: base, bpm: 120 }).pace).toBeCloseTo(4);
    expect(features({ notes: wide, bpm: 60 }).reach).toBeCloseTo((32 + 33) / 12);
  });
  it('a long piece of fast chords all over the keyboard, never the same, is near the top', () => {
    const jump = (i: number) => Math.floor((Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1) * 36);
    const rh = Array.from({ length: 800 }, (_, i) => [0, 4, 7, 12].map((up) => ({ pitch: 55 + jump(i) + up, at: i / 4, beats: 0.25, hand: 'R' as const }))).flat();
    const lh = line(Array.from({ length: 800 }, (_, i) => 24 + jump(i + 999)), 'L', 0.25);
    expect(level([...rh, ...lh], 144)).toBeGreaterThanOrEqual(9);
  });
});

describe('the scale', () => {
  it('puts the nine Henle grades on levels 4 to 10', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9].map(levelOfHenle)).toEqual([4, 4, 5, 6, 7, 8, 8, 9, 10]);
  });
  it('stays between 1 and 10, also for next to nothing', () => {
    expect(level([])).toBe(1);
    expect(level(line([60]))).toBe(1);
  });
});
