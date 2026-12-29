import { describe, expect, it } from 'vitest';
import { schedule } from '../shared/rhythm';
import { barCount, fingering, handsIn, keyRange, keyWindows, lessonIdFor, MAX_KEYS, parseLessonId, partCount, partsFor, songToLesson } from '../shared/songs';
import type { Song, SongNote } from '../shared/types';

const mk = (notes: SongNote[], extra: Partial<Song> = {}): Song => ({ id: 'demo', title: 'Demo', source: 'builtin', bpm: 100, timeSig: [4, 4], level: 1, autoLevel: 1, notes, ...extra });
const n = (pitch: number, at: number, beats = 1, hand: 'R' | 'L' = 'R', finger?: number): SongNote => ({ pitch, at, beats, hand, finger });

describe('song to lesson', () => {
  it('groups notes that start together into one step and keeps rests as gaps', () => {
    const song = mk([n(60, 0), n(48, 0, 2, 'L'), n(62, 2)]);
    const l = songToLesson(song, 'RL', 0);
    expect(l.steps.map((s) => s.pitches)).toEqual([[48, 60], [62]]);
    expect(l.steps[0].lens).toEqual([2, 1]);
    expect(l.steps[0].hands).toEqual(['L', 'R']);
    expect(l.steps[1].at).toBe(2); // a rest of one beat sits between the end of the first right-hand note and this one
    const sc = schedule(l.steps, 60);
    expect(sc.notes.map((x) => x.at)).toEqual([0, 0, 2000]);
    expect(sc.totalMs).toBe(3000);
  });

  it('plays one hand when asked and refuses a song without notes', () => {
    const song = mk([n(60, 0), n(48, 0, 1, 'L')]);
    expect(songToLesson(song, 'R', 0).steps[0].pitches).toEqual([60]);
    expect(songToLesson(song, 'L', 0).steps[0].pitches).toEqual([48]);
    expect(() => songToLesson(mk([]), 'R', 0)).toThrow();
  });

  it('names the hand and shows a picture of every hand that stays in one place', () => {
    const song = mk([n(60, 0), n(48, 0, 1, 'L')]);
    expect(songToLesson(song, 'R', 0)).toMatchObject({ title: 'Demo, right hand', hand: [60, 62, 64, 65, 67], leftHand: undefined, say: { intro: "Let's play Demo with your right hand!" } });
    expect(songToLesson(song, 'L', 0)).toMatchObject({ title: 'Demo, left hand', hand: undefined, leftHand: [48, 50, 52, 53, 55], say: { intro: "Let's play Demo with your left hand!" } });
    expect(songToLesson(song, 'RL', 0)).toMatchObject({ title: 'Demo', hand: [60, 62, 64, 65, 67], leftHand: [48, 50, 52, 53, 55], say: { intro: "Let's play Demo!" } });
    const half = songToLesson(mk([n(60, 0), n(49, 0, 1, 'L')]), 'RL', 0); // nobody knows which finger plays that black key
    expect([half.hand, half.leftHand]).toEqual([undefined, undefined]);
  });

  it('splits a long piece into parts of four bars with times counted from the part start', () => {
    const notes = Array.from({ length: 20 }, (_, i) => n(60 + (i % 5), i * 4, 4)); // 20 bars of 4/4
    const song = mk(notes);
    expect(barCount(song)).toBe(20);
    expect(partCount(song)).toBe(5);
    const p2 = songToLesson(song, 'R', 2);
    expect(p2.steps).toHaveLength(4);
    expect(p2.steps[0].at).toBe(0);
    expect(p2.title).toContain('part 2');
    expect(songToLesson(song, 'R', 0).steps).toHaveLength(20);
  });

  it('does not split a short piece', () => {
    const song = mk([n(60, 0), n(62, 4), n(64, 8)]);
    expect(partCount(song)).toBe(1);
    expect(songToLesson(song, 'R', 3).steps).toHaveLength(3);
  });

  it('round-trips lesson ids and rejects junk', () => {
    expect(parseLessonId(lessonIdFor('twinkle', 'RL', 2))).toEqual({ songId: 'twinkle', hand: 'RL', section: 2 });
    expect(parseLessonId('u1-01-middle-c')).toBeNull();
    expect(parseLessonId('s.../../etc.R.0')).toBeNull();
  });

  it('reports which hands a song uses', () => {
    expect(handsIn(mk([n(60, 0)]))).toBe('R');
    expect(handsIn(mk([n(48, 0, 1, 'L')]))).toBe('L');
    expect(handsIn(mk([n(60, 0), n(48, 0, 1, 'L')]))).toBe('RL');
  });

  it('gives a keyboard range of whole octaves and clamps it to the piano', () => {
    expect(keyRange([n(62, 0), n(67, 1)])).toEqual([60, 72]); // one octave plus the next C, like the built-in lessons
    expect(keyRange([n(21, 0), n(108, 1)])).toEqual([21, 108]);
  });
});

describe('fingering', () => {
  it('numbers a right-hand five-finger position from the lowest key', () => {
    const notes = [n(60, 0), n(62, 1), n(64, 2), n(65, 3), n(67, 4)];
    const f = fingering(notes, 'R');
    expect(notes.map((x) => f.fingerOf(x))).toEqual([1, 2, 3, 4, 5]);
    expect(f.position).toEqual([60, 62, 64, 65, 67]);
  });

  it('puts the left hand little finger on its lowest key', () => {
    const notes = [n(48, 0, 1, 'L'), n(55, 1, 1, 'L')];
    const f = fingering(notes, 'L');
    expect(notes.map((x) => f.fingerOf(x))).toEqual([5, 1]);
  });

  it('gives no numbers when the hand would have to move or a black key is used', () => {
    expect(fingering([n(60, 0), n(69, 1)], 'R').fingerOf(n(60, 0))).toBeUndefined();
    expect(fingering([n(60, 0), n(61, 1)], 'R').fingerOf(n(60, 0))).toBeUndefined();
  });

  it('uses fingering written in the file when every note has it', () => {
    const notes = [n(60, 0, 1, 'R', 3), n(72, 1, 1, 'R', 5)];
    expect(fingering(notes, 'R').fingerOf(notes[1])).toBe(5);
  });

  it('only numbers the notes it is sure about', () => {
    const song = mk([n(60, 0), n(48, 0, 1, 'L'), n(62, 1), n(49, 1, 1, 'L'), n(48, 2, 1, 'L')]);
    const l = songToLesson(song, 'RL', 0);
    expect(l.steps.map((s) => s.finger)).toEqual([[0, 1], [0, 2], undefined]); // the left hand uses a black key, so it gets no numbers
  });
});

describe('certain finger numbers', () => {
  const fingers = (pitches: number[], hand: 'R' | 'L' = 'R') => {
    const notes = pitches.map((p, i) => n(p, i, 1, hand));
    return notes.map(fingering(notes, hand).fingerOf);
  };

  it('puts the thumb on C when everything lies in C position, even if C itself is not played', () => {
    expect(fingers([62, 64, 67])).toEqual([2, 3, 5]);
    expect(fingers([50, 55], 'L')).toEqual([4, 1]);
  });

  it('needs all five keys of any other position', () => {
    expect(fingers([67, 69, 71, 72, 74])).toEqual([1, 2, 3, 4, 5]);
    expect(fingers([67, 69, 71])).toEqual([undefined, undefined, undefined]); // could be 1 2 3 or 3 4 5
  });

  it('lets one finger written in the file place the whole hand', () => {
    const notes = [n(67, 0, 1, 'R', 2), n(69, 1), n(72, 2)];
    expect(notes.map(fingering(notes, 'R').fingerOf)).toEqual([2, 3, 5]);
  });

  it('keeps to the written fingers when they do not fit one position', () => {
    const notes = [n(60, 0, 1, 'R', 1), n(62, 1, 1, 'R', 3), n(64, 2)];
    expect(notes.map(fingering(notes, 'R').fingerOf)).toEqual([1, 3, undefined]);
  });
});

describe('a song for one hand, played by the other one', () => {
  const fingers = (song: Song, hand: 'R' | 'L') => songToLesson(song, hand, 0).steps.map((s) => s.finger?.[0]);
  const keys = (song: Song, hand: 'R' | 'L') => songToLesson(song, hand, 0).steps.map((s) => s.pitches[0]);
  const tune = mk([60, 62, 64, 67].map((p, i) => n(p, i)));

  it('is the same tune an octave away', () => {
    expect(keys(tune, 'L')).toEqual([48, 50, 52, 55]);
    expect(keys(mk([n(48, 0, 1, 'L'), n(55, 1, 1, 'L')]), 'R')).toEqual([60, 67]);
    expect(songToLesson(tune, 'L', 0)).toMatchObject({ range: [48, 60], leftHand: [48, 50, 52, 53, 55] });
    expect(songToLesson(tune, 'L', 0).steps.every((s) => String(s.hands) === 'L')).toBe(true);
    expect(tune.notes[0]).toMatchObject({ pitch: 60, hand: 'R' }); // the song itself stays as it is
  });

  it('stays where it is when an octave lower would be off the piano', () => {
    expect(keys(mk([n(30, 0), n(42, 1)]), 'L')).toEqual([30, 42]);
  });

  it('has the mirrored fingers in a five-key position', () => {
    expect(fingers(tune, 'R')).toEqual([1, 2, 3, 5]);
    expect(fingers(tune, 'L')).toEqual([5, 4, 3, 1]);
    expect(fingers(mk([67, 69, 71, 72, 74].map((p, i) => n(p, i))), 'L')).toEqual([5, 4, 3, 2, 1]);
    expect(fingers(mk([n(67, 0, 1, 'R', 2), n(69, 1), n(72, 2)]), 'L')).toEqual([4, 3, 1]); // one written finger places the hand
  });

  it('has no fingers when the hand has to move, even if the right hand has them written down', () => {
    expect(fingers(mk([n(60, 0, 1, 'R', 1), n(72, 1, 1, 'R', 5)]), 'L')).toEqual([undefined, undefined]);
  });

  it('keeps the words, the flats and the parts', () => {
    const l = songToLesson(mk([{ ...n(70, 0), alter: -1, word: 'Hap-' }]), 'L', 0);
    expect(l.steps[0]).toMatchObject({ pitches: [58], alters: [-1], word: 'Hap-' });
    const long = mk(Array.from({ length: 48 }, (_, i) => n(60, i)));
    expect(partsFor(long, 'L')).toEqual(partsFor(long, 'R'));
    expect(songToLesson(long, 'L', 3)).toMatchObject({ nextId: 's.demo.L.0', title: 'Demo (part 3), left hand' });
  });
});

describe('parts of a piece', () => {
  it('only offers parts in which the chosen hand has something to play', () => {
    const song = mk([...Array.from({ length: 48 }, (_, i) => n(60, i)), n(48, 0, 1, 'L'), n(48, 33, 1, 'L')]); // 12 bars
    expect(partsFor(song, 'R')).toEqual([1, 2, 3]);
    expect(partsFor(song, 'L')).toEqual([1, 3]);
    expect(partsFor(song, 'RL')).toEqual([1, 2, 3]);
    for (const part of partsFor(song, 'L')) expect(songToLesson(song, 'L', part).steps.length).toBeGreaterThan(0);
  });

  it('adds a tail of one or two bars to the part before it', () => {
    const bars = (count: number) => mk(Array.from({ length: count }, (_, i) => n(60, i * 4, 4)));
    expect([5, 6, 7, 8, 10, 11].map((c) => partCount(bars(c)))).toEqual([1, 1, 2, 2, 2, 3]);
    expect(songToLesson(bars(10), 'R', 2).steps).toHaveLength(6);
  });

  it('cuts a piece with a pickup where its phrases start', () => {
    // the pickup is the last beat of an otherwise empty bar; 8 bars follow
    const song = mk(Array.from({ length: 33 }, (_, i) => n(60 + (i % 5), 3 + i)));
    expect(partCount(song)).toBe(2);
    const two = songToLesson(song, 'R', 2);
    expect(two.steps[0].at).toBe(3); // the same place in the bar as the start of the piece
    expect(songToLesson(song, 'R', 1).steps).toHaveLength(16);
  });

  it('leads from part to part and then to the whole piece', () => {
    const song = mk(Array.from({ length: 32 }, (_, i) => n(60, i)));
    expect(songToLesson(song, 'R', 1).nextId).toBe('s.demo.R.2');
    expect(songToLesson(song, 'R', 2).nextId).toBe('s.demo.R.0');
    expect(songToLesson(song, 'R', 0).nextId).toBeUndefined();
  });

  it('skips empty bars before the first note of the hand', () => {
    const song = mk([n(60, 0), n(48, 9, 1, 'L'), n(50, 10, 1, 'L')]);
    expect(songToLesson(song, 'L', 0).steps.map((s) => s.at)).toEqual([1, 2]);
  });
});

describe('what a lesson step carries along', () => {
  it('asks for a key only once when both hands have it', () => {
    const l = songToLesson(mk([n(60, 0), n(60, 0, 2, 'L'), n(48, 0, 1, 'L')]), 'RL', 0);
    expect(l.steps[0].pitches).toEqual([48, 60]);
  });

  it('keeps flats, words and the time signature for the score', () => {
    const l = songToLesson(mk([{ ...n(70, 0), alter: -1, word: 'Hap-' }, n(72, 1)], { timeSig: [3, 4] }), 'R', 0);
    expect(l.steps[0]).toMatchObject({ alters: [-1], word: 'Hap-' });
    expect(l.steps[1].alters).toBeUndefined();
    expect(l.timeSig).toEqual([3, 4]);
  });
});

describe('the keys on the screen', () => {
  const steps = (...chords: number[][]) => chords.map((pitches) => ({ pitches }));

  it('shows all keys of a piece that fits', () => {
    expect(keyWindows(steps([60], [84]), [60, 95])).toEqual([[60, 95], [60, 95]]);
  });

  it('moves as seldom as possible in a wide piece and always contains the notes', () => {
    const run = steps(...Array.from({ length: 50 }, (_, i) => [55 + i]));
    const w = keyWindows(run, [48, 107]);
    run.forEach((s, i) => { expect(s.pitches[0]).toBeGreaterThanOrEqual(w[i][0]); expect(s.pitches[0]).toBeLessThanOrEqual(w[i][1]); });
    expect([...new Set(w.map(String))]).toEqual(['48,96', '60,108']);
    expect(w.every(([a, b]) => b - a <= MAX_KEYS)).toBe(true);
  });

  it('shows more keys when the hands are further apart than the screen is wide', () => {
    const [[a, b]] = keyWindows(steps([30, 90]), [24, 95]);
    expect(a).toBeLessThanOrEqual(30);
    expect(b).toBeGreaterThanOrEqual(90);
  });

  it('never leaves a note outside, whatever the piece', () => {
    let seed = 7;
    const rnd = (max: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % max;
    for (let round = 0; round < 200; round++) {
      const piece = steps(...Array.from({ length: 30 }, () => Array.from({ length: 1 + rnd(4) }, () => 21 + rnd(88)).sort((x, y) => x - y)));
      const all = piece.flatMap((s) => s.pitches);
      const range = keyRange(all.map((p) => n(p, 0)));
      keyWindows(piece, range).forEach(([a, b], i) => {
        expect(Math.min(...piece[i].pitches)).toBeGreaterThanOrEqual(a);
        expect(Math.max(...piece[i].pitches)).toBeLessThanOrEqual(b);
        expect(a).toBeGreaterThanOrEqual(21);
        expect(b).toBeLessThanOrEqual(108);
      });
    }
  });
});
