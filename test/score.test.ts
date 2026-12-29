import { describe, expect, it } from 'vitest';
import type { LessonStep } from '../shared/types';
import { layoutScore, noteValue, PLAYHEAD, Q, restsFor, yOf } from '../web/src/score';

type Note = [pitch: number | number[], beats: number, more?: Partial<LessonStep>];
/** Steps one after the other. */
const line = (...notes: Note[]): LessonStep[] => {
  let at = 0;
  return notes.map(([p, beats, more]) => {
    const s: LessonStep = { pitches: [p].flat(), beats, at, ...more };
    at = s.at! + beats;
    return s;
  });
};
const marksOf = (s: ReturnType<typeof layoutScore>) => s.columns.map((c) => c.marks.map((m) => m.glyph));
const count = (path: string, what: string) => path.split(what).length - 1;
/** where the stem of the first chord in a column ends */
const tip = (path: string) => Number(/V(-?[\d.]+)/.exec(path)![1]);

describe('note values', () => {
  const value = (beats: number) => {
    const v = noteValue(Math.round(beats * Q));
    return [v.base / Q, ...(v.dot ? ['dot'] : []), ...(v.tuplet ? [v.tuplet] : [])];
  };

  it('writes lengths as plain or dotted notes', () => {
    expect(value(1)).toEqual([1]);
    expect(value(1.5)).toEqual([1, 'dot']);
    expect(value(3)).toEqual([2, 'dot']);
    expect(value(0.0625)).toEqual([0.0625]);
    expect(value(1.4)).toEqual([1]); // played a little short
  });

  it('writes other lengths as part of a triplet or another uneven group', () => {
    expect(value(1 / 3)).toEqual([0.5, 3]);
    expect(value(2 / 3)).toEqual([1, 3]);
    expect(value(1 / 6)).toEqual([0.25, 3]);
    expect(value(1 / 5)).toEqual([0.25, 5]); // five in the time of four sixteenths
    expect(value(3 / 7)).toEqual([0.5, 7]); // seven in the time of six eighths
    expect(value(3 / 11)).toEqual([0.5, 11]);
    expect(value(1 / 13)).toEqual([0.125, 13]);
    expect(value(0.333333)).toEqual([0.5, 3]); // that is how song files write it
  });

  it('fills silence with rests that start on the beat', () => {
    const bases = (from: number, to: number, bar?: number) => restsFor(from * Q, to * Q, bar && bar * Q).map((r) => [r.tick / Q, r.base / Q]);
    expect(restsFor(0, 4 * Q, 4 * Q)).toEqual([{ tick: 0, base: 4 * Q, wholeBar: true }]);
    expect(bases(1, 4, 4)).toEqual([[1, 1], [2, 2]]);
    expect(bases(1.5, 2, 4)).toEqual([[1.5, 0.5]]);
    expect(bases(0, 3, 3)).toEqual([[0, 4]]); // an empty 3/4 bar also has a whole rest
    expect(bases(2, 8, 4)).toEqual([[2, 2], [4, 4]]);
    expect(bases(1.875, 2, 4)).toEqual([]); // the note before was just let go a little early
  });
});

describe('score layout', () => {
  it('starts at the playhead and puts bar lines between the bars', () => {
    const s = layoutScore(line([60, 1], [62, 1], [64, 1], [65, 1], [67, 4], [60, 4]), [4, 4]);
    expect(s.columns[0].x).toBe(PLAYHEAD);
    expect(s.bars).toHaveLength(2);
    expect(s.bars[0]).toBeGreaterThan(s.columns[3].x);
    expect(s.bars[0]).toBeLessThan(s.columns[4].x);
    expect(s.end).toBeGreaterThan(s.columns.at(-1)!.x);
    expect(layoutScore(line([60, 4], [60, 4])).bars).toEqual([]); // the first lessons have no bars
  });

  it('turns stems down from the middle line upwards', () => {
    const s = layoutScore(line([69, 1], [71, 1]));
    expect(tip(s.columns[0].stemPath)).toBeLessThan(yOf(33, 'treble'));
    expect(tip(s.columns[1].stemPath)).toBeGreaterThan(yOf(34, 'treble'));
  });

  it('puts the neighbour in a chord on the other side of the stem', () => {
    const [low, high] = layoutScore(line([[60, 62], 1], [[76, 77], 1])).columns.map((c) => c.heads.map((h) => [h.pitch, h.x - c.x]));
    expect(new Map(low as [number, number][])).toEqual(new Map([[60, 0], [62, 15]]));
    expect(new Map(high as [number, number][])).toEqual(new Map([[76, -15], [77, 0]]));
  });

  it('gives a held note and a moving note in one hand their own stems', () => {
    const [col] = layoutScore(line([[60, 72], 1, { lens: [2, 1] }], [74, 1])).columns;
    expect(count(col.stemPath, 'M')).toBe(2);
    expect(col.heads.map((h) => [h.pitch, h.hollow]).sort()).toEqual([[60, true], [72, false]]);
  });

  it('writes a natural after a sharp in the same bar, and starts afresh after the bar line', () => {
    const s = layoutScore(line([66, 1], [65, 1], [66, 1], [67, 1], [65, 4]), [4, 4]);
    expect(marksOf(s).map((m) => m[0])).toEqual(['sharp', 'natural', 'sharp', undefined, undefined]);
  });

  it('draws flats when the piece is in a flat key', () => {
    const s = layoutScore(line([70, 1, { alters: [-1] }], [70, 1]));
    expect(marksOf(s).map((m) => m[0])).toEqual(['flat', 'sharp']);
    expect(s.columns[0].heads[0].y).toBe(yOf(34, 'treble')); // on B, not on A
    expect(s.columns[1].heads[0].y).toBe(yOf(33, 'treble'));
  });

  it('ties a note over the bar line; the second half is nothing to play', () => {
    const s = layoutScore(line([60, 2], [64, 4]), [4, 4]);
    expect(s.columns.map((c) => c.step)).toEqual([0, 1, undefined]);
    expect(s.columns[2].heads[0]).toMatchObject({ pitch: 64, hollow: true });
    expect(s.columns[2].tiePath).not.toBe('');
    expect(s.columns[1].tiePath).toBe('');
  });

  it('cuts a note that no single sign stands for at the next beat', () => {
    /** the lengths of the tied notes that make up the last one, without their dots */
    const parts = (sig: [number, number], ...notes: Note[]) => layoutScore(line(...notes), sig).columns.slice(notes.length - 1).map((c) => c.tick / Q);
    expect(parts([4, 4], [60, 0.25], [64, 1.75])).toEqual([0.25, 1]); // the second note of Bach's prelude in C
    expect(parts([4, 4], [60, 1 / 3], [64, 5 / 3]).map((t) => Math.round(t * 3))).toEqual([1, 3]);
    expect(parts([6, 8], [60, 1], [64, 2])).toEqual([1]); // a half note needs no tie
    expect(parts([4, 4], [60, 1], [64, 2.5])).toEqual([1, 3]); // on the beat: the longest sign first
  });

  it('dots a dotted note beside the line it sits on', () => {
    const s = layoutScore(line([64, 1.5], [65, 0.5]));
    expect(s.columns[0].dots).toHaveLength(1);
    expect(s.columns[0].dots[0].y).toBe(yOf(30, 'treble') - 5); // E sits on a line: the dot goes into the space above
    expect(marksOf(s)[1]).toEqual(['flag8Up']);
  });

  it('beams eighth notes by the beat: in twos, and in threes in 6/8', () => {
    const eighths = line(...Array.from({ length: 6 }, (_, i): Note => [60 + (i % 3) * 2, 0.5]));
    const beams = (sig: [number, number]) => layoutScore(eighths, sig).columns.map((c) => (c.beamPath ? 1 : 0));
    expect(beams([3, 4])).toEqual([0, 1, 0, 1, 0, 1]);
    expect(beams([6, 8])).toEqual([0, 0, 1, 0, 0, 1]);
    expect(marksOf(layoutScore(eighths, [3, 4])).flat()).toEqual([]); // beamed notes have no flags
  });

  it('gives faster notes more beams', () => {
    const beams = (beats: number) => count(layoutScore(line(...Array.from({ length: 4 }, (): Note => [60, beats])), [4, 4]).columns[3].beamPath, 'Z');
    expect([0.25, 0.125, 0.0625].map(beams)).toEqual([2, 3, 4]);
  });

  describe('uneven groups', () => {
    const run = (n: number, beats: number) => Array.from({ length: n }, (_, i): Note => [60 + (i % 5), beats]);
    /** which numbers there are, and the index of the note they end at */
    const numbers = (steps: LessonStep[], sig: [number, number] = [4, 4]) => layoutScore(steps, sig).columns.flatMap((c, i) => c.tuplets.map((t) => [t.n, i]));

    it('have their number', () => {
      expect(numbers(line(...run(3, 1 / 3), [65, 1]))).toEqual([[3, 2]]);
      expect(numbers(line(...run(6, 1 / 6)))).toEqual([[3, 2], [3, 5]]);
      expect(numbers(line(...run(5, 1 / 5), ...run(7, 1 / 7)))).toEqual([[5, 4], [7, 11]]);
      expect(numbers(line(...run(4, 0.25)))).toEqual([]);
    });

    it('have it when they mix note values or have no beam', () => {
      expect(numbers(line([60, 2 / 3], [62, 1 / 3], [60, 2 / 3], [62, 1 / 3]))).toEqual([[3, 1], [3, 3]]);
      expect(numbers(line(...run(3, 2 / 3)))).toEqual([[3, 2]]);
    });

    it('stay under one beam, also when they last longer than a beat', () => {
      const s = layoutScore(line(...run(11, 3 / 11), [60, 3]), [6, 4]);
      expect(s.columns.map((c, i) => (c.beamPath ? i : -1)).filter((i) => i >= 0)).toEqual([10]);
      expect(s.columns[10].tuplets).toMatchObject([{ n: 11 }]);
    });

    it('end on the beat, also when the first note is missing', () => {
      const third = 1 / 3;
      const steps = [third, 2 * third, 1, 4 * third, 5 * third].map((at): LessonStep => ({ pitches: [60], beats: third, at }));
      expect(numbers(steps)).toEqual([[3, 1], [3, 4]]);
    });
  });

  it('beams a moving voice below a held note, stems down', () => {
    const third = 1 / 3;
    const s = layoutScore(line([[60, 72], third, { lens: [third, 2] }], [64, third], [67, third], [60, third], [64, third], [67, third]), [4, 4]);
    expect(s.columns.map((c) => (c.beamPath ? 1 : 0))).toEqual([0, 0, 1, 0, 0, 1]);
    expect(marksOf(s).flat()).toEqual([]); // no flags
    expect(s.columns.map((c) => c.tuplets.length)).toEqual([0, 0, 1, 0, 0, 1]);
    for (const c of s.columns.slice(1, 3)) expect(tip(c.stemPath)).toBeGreaterThan(yOf(30, 'treble'));
  });

  it('knows where the beams and ties begin that end at a note', () => {
    const run = layoutScore(line(...Array.from({ length: 11 }, (): Note => [60, 3 / 11])), [6, 4]).columns;
    expect(run[10].from).toBeLessThan(run[1].x);
    expect(run[9].from).toBe(run[9].x);
    const held = layoutScore(line([[48, 60], 1, { lens: [8, 1] }], ...Array.from({ length: 7 }, (): Note => [60, 1])), [4, 4]).columns;
    expect(held[4].from).toBeLessThan(held[1].x);
  });

  it('keeps notes apart that come very shortly after one another', () => {
    const steps = [0, 1 / 12, 1 / 11, 2 / 12, 2 / 11].map((at): LessonStep => ({ pitches: [60], beats: 0.1, at }));
    expect(layoutScore(steps).columns.map((c) => c.step)).toEqual([0, 1, 2, 3, 4]);
  });

  it('shows both staves for two hands and rests while one of them waits', () => {
    const steps: LessonStep[] = [
      { pitches: [60], hands: ['R'], at: 0, beats: 4, lens: [4] },
      { pitches: [48, 64], hands: ['L', 'R'], at: 4, beats: 4, lens: [4, 4] },
    ];
    const s = layoutScore(steps, [4, 4]);
    expect(s.clefs).toEqual(['treble', 'bass']);
    const rest = s.columns.flatMap((c) => c.marks).find((m) => m.glyph === 'restWhole')!;
    expect(rest.y).toBeGreaterThan(yOf(26, 'bass') - 1); // the left hand's empty bar, on the bass staff
  });

  it('writes a left-hand part on the bass staff', () => {
    const s = layoutScore(line([48, 1, { hands: ['L'] }], [55, 1, { hands: ['L'] }]));
    expect(s.clefs).toEqual(['bass']);
  });

  it('moves notes far off their own staff to the other one', () => {
    const s = layoutScore(line([60, 1], [40, 1]));
    expect(s.clefs).toEqual(['treble', 'bass']);
    expect(s.columns[1].heads[0].y).toBe(yOf(16, 'bass'));
  });

  it('makes room for the lowest and the highest key and for the words', () => {
    const s = layoutScore(line([21, 1], [108, 1]));
    for (const h of s.columns.flatMap((c) => c.heads)) { expect(h.y).toBeGreaterThan(s.top); expect(h.y).toBeLessThan(s.bottom); }
    const plain = layoutScore(line([60, 1]));
    const sung = layoutScore(line([60, 1, { word: 'Twin-' }]));
    expect(sung.bottom).toBeGreaterThan(plain.bottom);
    expect(sung.lyricY).toBeLessThan(sung.bottom);
  });

  it('makes room for the sign before a very high note', () => {
    const top = (pitch: number, alter?: number) => layoutScore(line([pitch, 1, alter ? { alters: [alter] } : {}])).top;
    expect(top(106, -1)).toBeLessThan(top(107)); // B flat and B are written at the same height
  });

  it('leaves the hand-position step out', () => {
    const s = layoutScore([{ pitches: [60, 62, 64, 65, 67], kind: 'position' }, ...line([60, 1])]);
    expect(s.columns.map((c) => c.step)).toEqual([1]);
  });
});
