import { describe, expect, it } from 'vitest';
import { strToU8 } from 'fflate';
import { splitTunes } from '../server/import/abc';
import { importSong, sniff } from '../server/import/index';

const abc = (body: string, head = 'M:4/4\nL:1/4\nQ:1/4=100\nK:C') => importSong(strToU8(`X:1\nT:Test\n${head}\n${body}\n`), 'x.abc');
const pitches = (body: string, head?: string) => abc(body, head).notes.map((n) => n.pitch);
const times = (body: string, head?: string) => abc(body, head).notes.map((n) => [n.at, n.beats]);
const words = (body: string) => abc(body).notes.map((n) => n.word);

describe('ABC import', () => {
  it('reads the header', () => {
    const s = importSong(strToU8('X:1\nT:Mulberry Bush, The\nC:Traditional\nM:6/8\nQ:3/8=60\nK:G\nG3 B2 d|'), 'x.abc');
    expect(s).toMatchObject({ title: 'The Mulberry Bush', composer: 'Traditional', timeSig: [6, 8], bpm: 90, source: 'abc', warnings: undefined });
    expect(s.notes.map((n) => [n.pitch, n.at, n.beats])).toEqual([[67, 0, 1.5], [71, 1.5, 1], [74, 2.5, 0.5]]); // the length unit is 1/8 when the file does not say
  });

  it('reads octaves, lengths, rests, dotted pairs and triplets', () => {
    expect(pitches("C, C c c' | z4")).toEqual([48, 60, 72, 84]);
    expect(times('C2 D/ E/ F | G3/2 A/ z B')).toEqual([[0, 2], [2, 0.5], [2.5, 0.5], [3, 1], [4, 1.5], [5.5, 0.5], [7, 1]]);
    expect(times('C>D E<F | (3CDE (3:2:3F/G/A/ B')).toEqual([[0, 1.5], [1.5, 0.5], [2, 0.5], [2.5, 1.5], [4, 2 / 3], [4 + 2 / 3, 2 / 3], [4 + 4 / 3, 2 / 3], [6, 1 / 3], [6 + 1 / 3, 1 / 3], [6 + 2 / 3, 1 / 3], [7, 1]].map((x) => x.map((v) => expect.closeTo(v, 5))));
  });

  it('knows the sharps and flats of the key, and accidentals last until the bar line', () => {
    expect(pitches('F C B, E', 'L:1/4\nK:D')).toEqual([66, 61, 59, 64]);
    expect(pitches('B, E A, D', 'L:1/4\nK:Gm')).toEqual([58, 63, 57, 62]);
    expect(pitches('F C G D', 'L:1/4\nK:Ador')).toEqual([66, 60, 67, 62]);
    expect(pitches('F =F F | F ^G ^^C _D')).toEqual([65, 65, 65, 65, 68, 62, 61]);
    expect(pitches('F =F F | F', 'L:1/4\nK:G')).toEqual([66, 65, 65, 66]);
    expect(abc('_B, ^E').notes.map((n) => n.alter)).toEqual([-1, 1]);
  });

  it('joins ties, also in chords and over the bar line', () => {
    expect(times('C2 ^F2-|F2 G2')).toEqual([[0, 2], [2, 4], [6, 2]]);
    expect(pitches('C2 ^F2-|F2 G2')).toEqual([60, 66, 67]);
    expect(abc('[CE]4-|[CE]2 [C-G]2|C4').notes.map((n) => [n.pitch, n.at, n.beats])).toEqual([[60, 0, 6], [64, 0, 6], [60, 6, 6], [67, 6, 2]]);
    expect(times('A4-|A>B')).toEqual([[0, 5.5], [5.5, 0.5]]);
  });

  it('starts a pickup late in its bar', () => {
    expect(times('G | c4 | d4')).toEqual([[3, 1], [4, 4], [8, 4]]);
  });

  it('writes out repeats and endings', () => {
    expect(pitches('|: C4 :| D4 |')).toEqual([60, 60, 62]);
    expect(pitches('C4 |1 D4 :|2 E4 || F4 |')).toEqual([60, 62, 60, 64, 65]);
    expect(pitches('C4 | [1 D4 | E4 :| [2 F4 | G4 |]')).toEqual([60, 62, 64, 60, 65, 67]);
    expect(pitches('|: C4 :: D4 :|')).toEqual([60, 60, 62, 62]);
    expect(pitches('|: C4 |1,2 D4 :|3 E4 |]')).toEqual([60, 62, 60, 62, 60, 64]);
    expect(pitches('|:: C4 ::|')).toEqual([60, 60, 60]);
  });

  it('goes back for "da capo" and "dal segno"', () => {
    expect(pitches('G | c2 e !fine!G | d2 f "^D.C. al Fine"|')).toEqual([67, 72, 76, 67, 74, 77, 67, 72, 76]); // the last G is the pickup of the second part
    expect(pitches('|: C4 |1 D4 :|2 E4 "Fine"|| F4 |!D.C.!')).toEqual([60, 62, 60, 64, 65, 60, 64]); // no repeats the last time
    expect(pitches('C4 | !segno!D4 | E4 "^To Coda"| F4 !D.S.alcoda!| !coda!G4 |]')).toEqual([60, 62, 64, 65, 62, 64, 67]);
    expect(pitches('C4 | D4 !coda!| E4 !D.C.!| !coda!F4 |]')).toEqual([60, 62, 64, 60, 62, 65]);
    expect(times('C3 !segno!G | c4 !fine!| D4 !D.S.!|')).toEqual([[0, 3], [3, 1], [4, 4], [8, 4], [12, 1], [13, 4]]);
    const s = abc('C4 | D4 !D.C.!|');
    expect(s.notes).toHaveLength(2);
    expect(s.warnings!.join()).toMatch(/not where to end/);
  });

  it('puts one syllable under each note', () => {
    expect(words('C C G G | A A G2 |\nw: Twin-kle, twin-kle lit-tle star,')).toEqual(['Twin-', 'kle,', 'twin-', 'kle', 'lit-', 'tle', 'star,']);
    expect(words('C D E F | G4\nw: Oh_ my * me\nw: second verse here')).toEqual(['Oh', undefined, 'my', undefined, 'me']);
    expect(words('C D z E | F G A B |\nw: one | two~three four')).toEqual(['one', undefined, undefined, 'two three', 'four', undefined, undefined]);
    expect(words('C2-C D |\nE4 |\nw: end')).toEqual([undefined, undefined, 'end']);
    expect(words('|: C D E F |1 G4 :|2 A4 |\nw: 1. one two three four five six\nw: 2.~a b c_ | d')).toEqual(['one', 'two', 'three', 'four', 'five', 'a', 'b', 'c', undefined, 'six']);
  });

  it('keeps finger numbers and leaves out names of chords, ornaments and grace notes', () => {
    const s = abc('"C"!1!C "Am7"!trill!D {fg}E +fermata+F | !3!!accent!~E .(D C2)');
    expect(s.notes.map((n) => [n.pitch, n.finger])).toEqual([[60, 1], [62, undefined], [64, undefined], [65, undefined], [64, 3], [62, undefined], [60, undefined]]);
    expect(s.warnings!.join()).toMatch(/1 grace notes/);
  });

  it('gives two voices to two hands, whatever they are called', () => {
    const named = abc('[V:RH] E4 | F4 |\nw: high notes\n[V:LH] C,4 | [F,A,]4 |');
    expect(named.notes.map((n) => [n.pitch, n.at, n.hand, n.word])).toEqual([[48, 0, 'L', undefined], [64, 0, 'R', 'high'], [53, 4, 'L', undefined], [57, 4, 'L', undefined], [65, 4, 'R', 'notes']]);
    const listed = abc('V:1\n|: c4 :|\nV:2\n|: C4 :|', 'L:1/4\nK:C\nV:1 clef=treble\nV:2 clef=bass');
    expect(listed.notes.map((n) => [n.pitch, n.at, n.hand])).toEqual([[60, 0, 'L'], [72, 0, 'R'], [60, 4, 'L'], [72, 4, 'R']]);
  });

  it('takes the first tune of a tune book and says so', () => {
    const book = 'some text\n\nX:1\nT:One\nK:C\nC2|\n\nX:2\nT:Two\nK:C\nD2|\n';
    expect(splitTunes(book)).toHaveLength(2);
    const s = importSong(strToU8(book), 'book.abc');
    expect(s.title).toBe('One');
    expect(s.warnings!.join()).toMatch(/2 tunes/);
  });

  it('refuses what is not music', () => {
    expect(sniff(strToU8('X:1\nT:x\nK:C\nC'))).toBe('abc');
    expect(() => importSong(strToU8('X:1\nT:x\nK:C\n| z4 |'), 'x.abc')).toThrow(/no notes/);
  });
});
