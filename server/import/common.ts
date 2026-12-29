import { isBlack, type Hand, type SongNote } from '../../shared/types';

export interface Parsed {
  title?: string;
  composer?: string;
  bpm: number;
  timeSig: [number, number];
  notes: SongNote[];
  warnings: string[];
}

export class ImportError extends Error {}

export const LOWEST = 21; // A0
export const HIGHEST = 108; // C8
export const MAX_NOTES = 20000;

/** Text files are UTF-8, unless they start with a UTF-16 mark, say they use an older one-byte encoding, or are simply not UTF-8. */
export function decodeText(buf: Uint8Array): string {
  const head = String.fromCharCode(...buf.subarray(0, 120));
  const encoding = head.startsWith('\xff\xfe') ? 'utf-16le' : head.startsWith('\xfe\xff') ? 'utf-16be' : /encoding=["'](iso-8859-\d+|windows-\d+)["']/i.exec(head)?.[1];
  if (encoding) return new TextDecoder(encoding).decode(buf);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder('windows-1252').decode(buf);
  }
}

/** A syllable without the number of its verse: "1. Twin" stands under the first note of a line. */
export const syllable = (text: string): string => text.replace(/^\d+[.)]?[\s{]+(?=\D)|^\{\s*/, '').trim();

const SMALL_WORDS = /^(a|an|and|at|by|de|for|in|la|le|of|on|or|the|to|with)$/;

/** Titles in files come in capitals, over two lines, with a full stop, or sorted under their second word ("Mulberry Bush, The"). */
export function cleanTitle(raw: string): string {
  let t = raw.replace(/\s+/g, ' ').trim().replace(/([^.])\.$/, '$1');
  t = t.replace(/^(.+), (The|A|An)$/i, '$2 $1');
  if (/[A-Z].*[A-Z].*[A-Z]/.test(t) && t === t.toUpperCase()) {
    t = t.replace(/[\p{L}']+/gu, (w, at: number) => {
      if (/^[IVX]+$/.test(w) && w.length > 1) return w; // II, IV
      if (w.length > 1 && !/[AEIOUYÀ-Þ]/.test(w)) return w; // BWV, KV
      const low = w.toLowerCase();
      return at > 0 && SMALL_WORDS.test(low) ? low : low.replace(/^'?\p{L}/u, (c) => c.toUpperCase());
    });
  }
  return t;
}

/**
 * Round a time in beats. Eighth-beat steps (sixteenth notes) are preferred; the twelfth-beat grid
 * (triplets) is used only when the value sits right on it, so loose playing does not turn into triplets.
 */
export function quantize(x: number): number {
  const a = Math.round(x * 8) / 8;
  if (Math.abs(x - a) <= 0.04) return a;
  const b = Math.round(x * 12) / 12;
  return Math.abs(x - b) <= 0.03 ? b : a;
}

/**
 * One line of notes with no hand information (a single MIDI track or a single-staff part):
 * low notes go to the left hand, unless there are hardly any.
 */
export function splitHands(pitches: number[]): (n: number) => Hand {
  const low = pitches.filter((p) => p < 60).length;
  if (pitches.length === 0 || low / pitches.length < 0.05 || pitches.every((p) => p >= 55)) return () => 'R';
  return (p) => (p < 60 ? 'L' : 'R');
}

/** Many files name their tracks or voices after the hand that plays them. */
const namedHand = (name: string): Hand | undefined => (/\b(rh|right|upper|treble)\b/i.test(name) ? 'R' : /\b(lh|left|lower|bass)\b/i.test(name) ? 'L' : undefined);

/** Which hand plays the notes of each voice (track, part): the higher of two voices is the right hand, otherwise its name or its pitch decides. */
export function handsFor(voices: { name?: string; pitches: number[] }[]): ((pitch: number) => Hand)[] {
  if (voices.length === 1) return [splitHands(voices[0].pitches)];
  const mean = voices.map((v) => v.pitches.reduce((a, p) => a + p, 0) / v.pitches.length);
  const twoHands = voices.length === 2 && Math.abs(mean[0] - mean[1]) > 2;
  return voices.map((v, i) => {
    const hand = twoHands ? (mean[i] > mean[1 - i] ? 'R' : 'L') : namedHand(v.name ?? '') ?? (mean[i] >= 60 ? 'R' : 'L');
    return () => hand;
  });
}

/** What is written at the bar lines of one bar, or above it, about the order in which the bars are played. */
export interface BarSigns {
  /** |: a repeat starts here */
  open?: boolean;
  /** :| a repeat ends here */
  close?: boolean;
  /** how often the repeat is played, when that is more than twice */
  times?: number;
  /** the bar belongs to a first, second, ... ending: it is only played on these passes */
  endings?: number[];
  /** after this bar go back once: to the beginning (D.C.) or to the sign (D.S.) */
  jump?: 'capo' | 'segno';
  /** the sign, in beats from the start of the bar */
  segno?: number;
  /** after the jump, the piece ends with this bar ... */
  fine?: boolean;
  /** ... or it goes from the end of this bar ... */
  toCoda?: boolean;
  /** ... to the start of this one */
  coda?: boolean;
}

/** What words above the music say about the order of the bars: "Fine", "D.C. al Fine", "To Coda", ... */
export function signIn(words: string): BarSigns {
  if (/\bd\. ?c\b|\bdc al\b|da ?capo/i.test(words)) return { jump: 'capo' };
  if (/\bd\. ?s\b|\bds al\b|dal ?segno/i.test(words)) return { jump: 'segno' };
  if (/^\W*fine\W*$/i.test(words)) return { fine: true };
  if (/\bto coda\b|^dacoda$/i.test(words)) return { toCoda: true };
  if (/^\W*coda\W*$/i.test(words)) return { coda: true };
  return {};
}

/** One bar as it is played. */
interface Step {
  bar: number;
  /** how often the repeat around it has come round, this time included */
  pass: number;
  /** where in the bar to start, in beats */
  from: number;
  /** the piece ends in this bar (Fine) */
  last?: boolean;
}

/** Repeats and endings written out. */
function repeated(bars: BarSigns[]): Step[] {
  const passes = (from: number, close: number): number => {
    let n = Math.max(2, bars[close].times ?? 2);
    for (let i = from; i < bars.length && (i <= close || bars[i].endings); i++) n = Math.max(n, ...(bars[i].endings ?? []));
    return Math.min(n, 8);
  };
  const order: Step[] = [];
  let [start, pass] = [0, 1];
  for (let i = 0; i < bars.length; i++) {
    const { open, close, endings } = bars[i];
    if (i !== start && (open || (!endings && bars[i - 1].endings))) [start, pass] = [i, 1];
    if (endings && !endings.includes(pass)) continue;
    order.push({ bar: i, pass, from: 0 });
    if (!close) continue;
    if (pass < passes(start, i)) {
      pass++;
      i = start - 1;
    } else [start, pass] = [i + 1, 1];
  }
  return order;
}

/** The order in which the bars are played: repeats, endings and jumps written out. After a jump nothing is repeated. */
export function playOrder(bars: BarSigns[], warnings: string[]): Step[] {
  const order = repeated(bars);
  const end = bars.findLastIndex((b) => b.jump);
  if (end < 0) return order;
  const toSign = bars[end].jump === 'segno';
  const start = toSign ? Math.max(0, bars.findIndex((b) => b.segno !== undefined)) : 0;
  const before = order.slice(0, order.findLastIndex((s) => s.bar === end) + 1);
  if (start > end) return [...before, ...order.slice(order.findIndex((s) => s.bar === start))]; // the sign is further on: the last time, skip the bars between
  const codas = bars.flatMap((b, i) => (b.coda ? [i] : []));
  const leave = bars.findIndex((b) => b.toCoda);
  const [from, to] = leave < 0 && codas.length > 1 ? codas : [leave, codas.at(-1) ?? -1]; // the same sign can stand at both ends
  const again: Step[] = [];
  for (let i = start; i < bars.length; i++) {
    const { endings, segno, fine } = bars[i];
    if (endings) {
      let [a, b] = [i, i];
      while (bars[a - 1]?.endings) a--;
      while (bars[b + 1]?.endings) b++;
      if (!endings.includes(Math.max(...bars.slice(a, b + 1).flatMap((x) => x.endings!)))) continue;
    }
    again.push({ bar: i, pass: 1, from: toSign && i === start ? segno ?? 0 : 0, last: fine });
    if (fine) return [...before, ...again];
    if (i === from && to > i) i = to - 1;
    else if (i === end) break;
    if (i === bars.length - 1) return [...before, ...again];
  }
  warnings.push('The piece says to go back ("D.C." or "D.S.") but not where to end, so that is left out.');
  return order;
}

/** A note with the syllables of all verses under it. */
export interface Sung extends SongNote {
  verses?: (string | undefined)[];
}

/** One bar of music. Its notes count from the start of the bar. */
export interface Bar extends BarSigns {
  notes: Sung[];
  beats: number;
}

const SIGNS = ['open', 'close', 'times', 'endings', 'jump', 'segno', 'fine', 'toCoda', 'coda'] as const;

/**
 * The notes of every voice (or part) in the order in which they are played, counted from the start of the piece.
 * The longest voice decides how long a bar is; a first bar that is too short is a pickup: it ends on the bar line.
 * A sign can be written in one voice only. A repeat has the words of the next verse, when there is one.
 */
export function layVoices(voices: Bar[][], timeSig: [number, number], warnings: string[]): SongNote[][] {
  const full = (timeSig[0] * 4) / timeSig[1];
  const bars = Array.from({ length: Math.max(0, ...voices.map((v) => v.length)) }, (_, i) => {
    const signs: BarSigns = Object.fromEntries(SIGNS.map((s) => [s, voices.find((v) => v[i]?.[s] !== undefined)?.[i][s]]));
    return { ...signs, beats: Math.max(...voices.map((v) => v[i]?.beats ?? 0)) };
  });
  const order = playOrder(bars, warnings);
  const lead = bars.length > 1 && bars[0].beats > 0 && bars[0].beats < full ? full - bars[0].beats : 0;
  // what follows the last note in the bar with the Fine is the pickup of the next part
  const stop = order.find((s) => s.from > 0)?.from ?? (lead || Infinity);
  return voices.map((v) => {
    let at = lead;
    const out: SongNote[] = [];
    for (const { bar, pass, from, last } of order) {
      const notes = v[bar]?.notes ?? [];
      const verse = notes.some((n) => n.verses?.[pass - 1]) ? pass - 1 : 0;
      for (const { verses, ...n } of notes) {
        if (n.at > from - 1e-6 && !(last && n.at > stop - 1e-6)) out.push({ ...n, at: at + n.at - from, word: verses?.[verse] });
      }
      at += (bars[bar].beats || full) - from;
      if (out.length > MAX_NOTES * 2) throw new ImportError(`That piece has too many notes (the limit is ${MAX_NOTES}).`);
    }
    return out;
  });
}

/** Key signatures as a number of sharps (+) or flats (-), simplest first. */
const KEYS = [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6];

/** The key signature that fits the notes best; the simpler one on a tie. For files that do not say. */
export function bestKey(notes: SongNote[]): number {
  const weight = new Array<number>(12).fill(0);
  for (const n of notes) weight[n.pitch % 12] += n.beats;
  const fit = (key: number) => [0, 2, 4, 5, 7, 9, 11].reduce((sum, pc) => sum + weight[(pc + key * 7 + 84) % 12], 0);
  return KEYS.reduce((best, key) => (fit(key) > fit(best) + 1e-6 ? key : best), 0);
}

/**
 * How a pitch is written in a key: -1 flat, 0 natural, 1 sharp. Along the circle of fifths (F = -1, C = 0, G = 1, ...)
 * a key uses its own seven notes, one more on the flat side and four on the sharp side: in C that is B flat, and
 * F, C, G and D sharp. This keeps the raised notes of minor keys sharp.
 */
export function alterIn(key: number, pitch: number): number {
  const lowest = key - 2;
  const fifth = lowest + ((((pitch * 7 - lowest) % 12) + 12) % 12);
  return Math.floor((fifth + 1) / 7);
}

/** Only keep what is not obvious: without `alter` a white key is a natural and a black key a sharp. */
export const usual = (pitch: number, alter: number): number | undefined => (alter === (isBlack(pitch) ? 1 : 0) ? undefined : alter);

/**
 * Drop notes outside the piano, round times, merge notes that two voices share, and sort.
 * `exact`: the times are what the composer wrote, so they do not have to fit a grid.
 */
export function tidy(notes: SongNote[], warnings: string[], exact = false): SongNote[] {
  const round = (x: number) => (exact ? Math.round(x * 1e6) / 1e6 : quantize(x));
  const out = new Map<string, SongNote>();
  let dropped = 0;
  for (const n of notes) {
    if (n.pitch < LOWEST || n.pitch > HIGHEST || !(n.beats > 0)) {
      dropped++;
      continue;
    }
    const mine = { ...n, at: Math.max(0, round(n.at)), beats: Math.max(exact ? 0 : 0.125, round(n.beats)) };
    const key = `${n.hand}|${n.pitch}|${mine.at}`;
    const twin = out.get(key);
    // the longer one counts, but its word or finger number may be written at the other one
    const [long, short] = twin && twin.beats >= mine.beats ? [twin, mine] : [mine, twin];
    out.set(key, { ...long, word: long.word ?? short?.word, finger: long.finger ?? short?.finger });
  }
  if (dropped) warnings.push(`${dropped} notes were outside the piano's range or empty and were skipped.`);
  const sorted = [...out.values()].sort((a, b) => a.at - b.at || a.pitch - b.pitch);
  if (sorted.length > MAX_NOTES) throw new ImportError(`That piece has ${sorted.length} notes; the limit is ${MAX_NOTES}.`);
  return sorted;
}

/**
 * Players let go a little before the next note, so recorded lengths come out short and would be written with tiny rests.
 * A note that sounds for most of the time until the next one in its hand is meant to last until then; a staccato note is left alone.
 */
export function fillGaps(notes: SongNote[]): void {
  for (const hand of ['R', 'L'] as const) {
    const mine = notes.filter((n) => n.hand === hand);
    const onsets = [...new Set(mine.map((n) => n.at))];
    let i = 0;
    for (const n of mine) {
      while (onsets[i] <= n.at) i++;
      const room = onsets[i] - n.at; // NaN after the last onset: nothing to fill
      if (n.beats >= room * 0.6 && room - n.beats < 0.5 && n.beats < room) n.beats = room;
    }
  }
}
