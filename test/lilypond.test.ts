import { describe, expect, it } from 'vitest';
import { readLilypond, type LyScore, type Repeats } from '../tools/lilypond';

const read = (music: string, repeats: Repeats = 'none') => readLilypond(`\\score { ${music} \\midi { } }`, repeats);
const pitches = (s: LyScore) => s.notes.map((n) => n.pitch);
const times = (s: LyScore) => s.notes.map((n) => [n.at, n.beats].map((x) => Math.round(x * 1000) / 1000));

describe('reading LilyPond sources', () => {
  it('follows relative octaves and keeps the length until another one comes', () => {
    const s = read("\\relative c' { c4 d8 e f4. g8 | c2 g }");
    expect(pitches(s)).toEqual([60, 62, 64, 65, 67, 72, 67]);
    expect(times(s)).toEqual([[0, 1], [1, 0.5], [1.5, 0.5], [2, 1.5], [3.5, 0.5], [4, 2], [6, 2]]);
    expect(pitches(read("{ c' g, <c e g> }"))).toEqual([60, 43, 48, 52, 55]);
  });

  it('knows how a note is spelled', () => {
    const s = read("{ \\key es \\major fis'4 ges' bes' b' cisis' }");
    expect(s.notes.map((n) => [n.pitch, n.alter])).toEqual([[66, 1], [66, -1], [70, -1], [71, 0], [62, 2]]);
  });

  it('counts rests, skips and rests of many bars', () => {
    expect(times(read("{ c'4 r s2 | R1*2 | c'1 }"))).toEqual([[0, 1], [12, 4]]);
  });

  it('plays triplets and other uneven groups', () => {
    expect(times(read("{ \\times 2/3 { c'8 d' e' } \\tuplet 5/4 { c'16 c' c' c' c' } }")).map(([at]) => at)).toEqual([0, 0.333, 0.667, 1, 1.2, 1.4, 1.6, 1.8]);
  });

  it('makes one note of tied notes, also inside a chord', () => {
    expect(times(read("{ c'2 ~ c'4 d' }"))).toEqual([[0, 3], [3, 1]]);
    const s = read("{ <c' e'>2 ~ <c' f'>2 }");
    expect(s.notes.map((n) => [n.pitch, n.at, n.beats])).toEqual([[60, 0, 4], [64, 0, 2], [65, 2, 2]]);
  });

  it('leaves ornaments out and counts them', () => {
    const s = read("{ \\grace d'16 c'4 \\acciaccatura b8 c'4 \\appoggiatura { d'16 e' } c'2 }");
    expect(times(s)).toEqual([[0, 1], [1, 1], [2, 2]]);
    expect(s.graces).toBe(3);
  });

  it('takes the last ending of a repeat, or plays them all', () => {
    const music = "{ \\repeat volta 2 { c'4 } \\alternative { { d'4 } { e'4 } } f'4 }";
    expect(pitches(read(music))).toEqual([60, 64, 65]);
    expect(pitches(read(music, 'all'))).toEqual([60, 62, 60, 64, 65]);
    expect(read(music).repeats).toBe(1);
    expect(pitches(read("{ \\repeat unfold 3 { c'8 } }"))).toEqual([60, 60, 60]);
  });

  it('reads the printed fingering, also of the notes in a chord', () => {
    expect(read("{ c'4-1 <e'-2 g'-4>-. d' }").notes.map((n) => n.finger)).toEqual([1, 2, 4, undefined]);
  });

  it('says which staff a note is on, also when the line moves to the other one', () => {
    const s = read('\\new PianoStaff << \\new Staff = "up" { c\'4 \\change Staff = "down" g4 } \\new Staff = "down" { \\clef bass c2 } >>');
    expect(s.staves).toEqual(['up', 'down']);
    expect(s.notes.map((n) => [n.pitch, n.staff])).toEqual([[48, 'down'], [60, 'up'], [55, 'down']]);
  });

  it('finds the first whole bar after a pickup', () => {
    expect(read("{ \\time 3/4 \\partial 4 g'4 | c''2. }").pickup).toBe(1);
    expect(read("{ \\time 3/4 R2. \\partial 4 g'4 | c''2. }").pickup).toBe(4); // after a bar of silence
    expect(read("{ \\time 3/4 g'4 | c''2. | c''2. | c''2. }").pickup).toBe(1); // it does not say so
  });

  it('understands tempo and time signatures', () => {
    expect(read("{ \\tempo 4 = 96 c'1 }").bpm).toBe(96);
    expect(read("{ \\tempo 4. = 60 \\time 6/8 c'2. }")).toMatchObject({ bpm: 90, timeSig: [6, 8], timeChanges: [] });
    expect(read("{ \\time 4/4 c'1 \\time 3/4 c'2. }").timeChanges).toEqual([4]);
  });

  it('uses definitions, other files and transposition', () => {
    const src = '\\include "notes.ily" right = \\relative c\' { c4 \\more } \\score { \\transpose c d \\right \\midi { } }';
    expect(pitches(readLilypond(src, 'none', { 'notes.ily': 'more = { e4 g }' }))).toEqual([62, 66, 69]);
  });

  it('can take another score of the file', () => {
    const src = "\\score { { c'4 } \\midi { } } \\score { { d'4 } \\midi { } }";
    expect(pitches(readLilypond(src, 'none', {}, 1))).toEqual([62]);
  });
});
