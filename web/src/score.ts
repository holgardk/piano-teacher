// Where every note, stem, beam, rest, tie and bar line of the scrolling score goes. Pure geometry; Staff.tsx draws it.
// A staff space is 10 units and y grows downwards: the treble staff runs from 40 to 80, the bass staff from 140 to 180.
import { noteId } from '../../shared/notes';
import { LINES, ledgerSteps, spell, type Clef } from '../../shared/staff';
import type { Hand, LessonStep } from '../../shared/types';
import type { GlyphName } from './glyphs';

/** Time is counted in whole ticks, so many to a quarter note that sixty-fourths and groups of 3, 5, 7, 9, 11 and 13 come out even. */
export const Q = 720720;
const ticks = (beats: number) => Math.round(beats * Q);

/** The note to play now is always drawn at this x. */
export const PLAYHEAD = 200;
const GAP = 78; // from one quarter note to the next
const BAR_GAP = 40; // from a bar line to the note after it
const HEAD = 7.5; // from the middle of a note head to its stem
const SECOND = 15; // the neighbour in a chord goes on the other side of the stem
const STEM = 35;
const SHORT_STEM = 28;
const SIGN_WIDTH: Partial<Record<GlyphName, number>> = { sharp: 10, flat: 9, natural: 6.7, doubleSharp: 9.9, doubleFlat: 16.4 };

export const yOf = (step: number, clef: Clef): number => (clef === 'treble' ? 80 - (step - 30) * 5 : 140 - (step - 26) * 5);

export interface Mark {
  glyph: GlyphName;
  x: number;
  y: number;
}
export interface Head {
  pitch: number;
  /** which written note it is, see noteId() */
  note: string;
  x: number;
  y: number;
  hollow: boolean;
}
/** Everything that starts at one moment. Fields ending in "Path" are SVG path data. */
export interface Column {
  tick: number;
  x: number;
  /** the lesson step to play here; undefined where there is only a rest or a note held over a bar line */
  step?: number;
  word?: string;
  heads: Head[];
  marks: Mark[];
  dots: { x: number; y: number }[];
  linePath: string;
  stemPath: string;
  beamPath: string;
  tiePath: string;
  /** the 3 of a triplet, or the number of another uneven group, at its last note */
  tuplets: { x: number; y: number; n: number }[];
  /** x where the beams and ties begin that end here */
  from: number;
}
export interface Score {
  clefs: Clef[];
  columns: Column[];
  /** x of every bar line but the last */
  bars: number[];
  /** x of the double bar line that closes the piece */
  end: number;
  width: number;
  top: number;
  bottom: number;
  lyricY: number;
}

const VALUES = [4, 2, 1, 1 / 2, 1 / 4, 1 / 8, 1 / 16].map(ticks); // whole note to sixty-fourth
const [WHOLE, HALF, QUARTER, , SIXTEENTH, , SHORTEST] = VALUES;
const isPlain = (len: number): boolean => VALUES.some((v) => len === v || len === v * 1.5);

/**
 * How a length is written: the plain value it is based on, with or without a dot. In an uneven group `tuplet` notes
 * take the time of fewer: 3 of 2, 5 of 4, 11 of 6 or 8. It is 0 for all other notes.
 */
export function noteValue(len: number): { base: number; dot: boolean; tuplet: number } {
  if (!isPlain(len))
    for (const n of [3, 5, 7, 9, 11, 13]) {
      const base = VALUES.findLast((v) => [2, 3, 4, 6, 8, 12].some((fewer) => fewer < n && fewer * v === len * n));
      if (base) return { base, dot: false, tuplet: n };
    }
  const base = VALUES.find((v) => len >= v) ?? SHORTEST;
  return { base, dot: len >= base * 1.5 && len < base * 2, tuplet: 0 };
}
const written = (len: number): number => {
  const v = noteValue(len);
  return v.tuplet ? len : v.dot ? v.base * 1.5 : v.base;
};
const beamsOf = (base: number): number => Math.max(0, Math.log2(QUARTER / base));

/** 3/8 and 6/8 are felt in threes. */
const beatOf = ([beats, unit]: [number, number] = [4, 4]): number => (unit >= 8 && beats % 3 === 0 ? 1.5 * Q : Q);

/** Anything shorter than this left over is just a note held a little long or short. */
const CRUMB = Q / 6;

/** How much of a note one sign stands for: all of it if there is such a sign, else what is left of the beat, else as much as possible. */
function signFor(at: number, len: number, beat: number): number {
  const exact = (l: number) => written(l) === l;
  if (exact(len)) return len;
  const long = len - written(len) > CRUMB;
  const rest = beat - (at % beat);
  if (rest < beat && rest < len && exact(rest) && (long || exact(len - rest))) return rest;
  return long ? written(len) : len;
}

/** The rests that fill a silence: a whole rest for an empty bar, else values that start on a multiple of their own length. */
export function restsFor(from: number, to: number, bar = Infinity): { tick: number; base: number; wholeBar: boolean }[] {
  const out: { tick: number; base: number; wholeBar: boolean }[] = [];
  let t = from;
  while (to - t > CRUMB) {
    const barStart = bar === Infinity ? 0 : Math.floor(t / bar) * bar;
    const room = Math.min(to, barStart + bar) - t;
    if (room === bar) {
      out.push({ tick: t, base: WHOLE, wholeBar: true });
      t += bar;
      continue;
    }
    if (room <= CRUMB) {
      t += room;
      continue;
    }
    const fits = VALUES.slice(1, -1).filter((v) => v <= room);
    const base = fits.find((v) => (t - barStart) % v === 0);
    out.push({ tick: t, base: base ?? fits[0], wholeBar: false });
    t += base ?? room; // off the beat (triplets): one rest stands for all of it
  }
  return out;
}

/** One written note; a long one is cut at the bar line and tied. */
interface Written {
  tick: number;
  len: number;
  pitch: number;
  step: number;
  alter: number;
  /** where the note it is tied to starts */
  tiedFrom?: number;
}
/** Notes on one stem. */
interface Chord {
  tick: number;
  len: number;
  clef: Clef;
  notes: Written[]; // low to high
  up: boolean;
  /** another voice starts at the same moment, so the side of the stem is fixed */
  split: boolean;
  tip: number;
  beamed: boolean;
}

export function layoutScore(steps: LessonStep[], timeSig?: [number, number]): Score {
  const bar = timeSig ? (timeSig[0] * 4 * Q) / timeSig[1] : Infinity;
  const barOf = (t: number) => (bar === Infinity ? 0 : Math.floor(t / bar));
  const slots: { s: LessonStep; i: number; tick: number }[] = [];
  let next = 0;
  steps.forEach((s, i) => {
    if (s.kind === 'position') return;
    const at = s.at ?? next;
    next = at + (s.beats ?? 1);
    slots.push({ s, i, tick: ticks(at) });
  });

  // ---- what is written: notes per hand (cut at bar lines) and the rests between them ----
  const byHand = new Map<Hand, Written[]>();
  let end = 0;
  for (const { s, tick } of slots)
    s.pitches.forEach((pitch, j) => {
      const hand = s.hands?.[j] ?? 'R';
      const list = byHand.get(hand) ?? byHand.set(hand, []).get(hand)!;
      let left = Math.max(1, ticks(s.lens?.[j] ?? s.beats ?? 1));
      end = Math.max(end, tick + left);
      let at = tick;
      let tiedFrom: number | undefined;
      do {
        const room = bar === Infinity ? left : Math.min(left, (barOf(at) + 1) * bar - at);
        const len = signFor(at - (bar === Infinity ? 0 : barOf(at) * bar), room, beatOf(timeSig));
        list.push({ tick: at, len, pitch, ...spell(pitch, s.alters?.[j]), tiedFrom });
        tiedFrom = at;
        at += len;
        left -= len;
      } while (left > CRUMB);
    });

  const first = slots[0]?.tick ?? 0;
  const rests: { tick: number; base: number; wholeBar: boolean; clef: Clef }[] = [];
  for (const [hand, list] of byHand) {
    let quietFrom = first;
    for (const n of [...list, { tick: byHand.size > 1 ? end : 0, len: 0 }]) {
      rests.push(...restsFor(quietFrom, n.tick, bar).map((r) => ({ ...r, clef: (hand === 'R' ? 'treble' : 'bass') as Clef })));
      quietFrom = Math.max(quietFrom, n.tick + n.len);
    }
  }

  // ---- columns: one for every moment something is written, further apart when more time passes ----
  const stepAt = new Map(slots.map(({ s, i, tick }) => [tick, { s, i }]));
  const moments = [...new Set([...stepAt.keys(), ...[...byHand.values()].flat().map((n) => n.tick), ...rests.map((r) => r.tick)])].sort((a, b) => a - b);
  const columns: Column[] = [];
  const at = new Map<number, Column>();
  const bars: number[] = [];
  for (const tick of moments) {
    const prev = columns.at(-1);
    let x = PLAYHEAD;
    if (prev) {
      const newBar = barOf(tick) > barOf(prev.tick);
      x = prev.x + GAP * Math.min(1.5, Math.max(0.75, 1 + 0.2 * Math.log2((tick - prev.tick) / Q))) + (newBar ? 14 : 0);
      if (newBar) bars.push(x - BAR_GAP);
    }
    const here = stepAt.get(tick);
    const col: Column = { tick, x, step: here?.i, word: here?.s.word, heads: [], marks: [], dots: [], linePath: '', stemPath: '', beamPath: '', tiePath: '', tuplets: [], from: x };
    columns.push(col);
    at.set(tick, col);
  }

  let [top, bottom] = [Infinity, -Infinity];
  const reach = (...ys: number[]) => ys.forEach((y) => { top = Math.min(top, y); bottom = Math.max(bottom, y); });

  // ---- the staves ----
  /** A note far off its own staff is easier to read on the other one. */
  const clefOf = (hand: Hand, n: Written): Clef => (hand === 'R' ? (n.step < 22 ? 'bass' : 'treble') : n.step > 34 ? 'treble' : 'bass');
  const used = new Set([...byHand].flatMap(([hand, list]) => list.map((n) => clefOf(hand, n))));
  const drawn: Clef[] = byHand.size > 1 || used.size > 1 ? ['treble', 'bass'] : used.has('bass') ? ['bass'] : ['treble'];

  for (const r of rests) {
    if (!drawn.includes(r.clef)) r.clef = drawn[0];
    const col = at.get(r.tick)!;
    const glyph: GlyphName = r.base === WHOLE ? 'restWhole' : r.base === HALF ? 'restHalf' : r.base === QUARTER ? 'restQuarter' : r.base > SIXTEENTH ? 'rest8' : r.base === SIXTEENTH ? 'rest16' : 'rest32';
    // the rest of an empty bar stands in the middle of it
    const after = r.wholeBar ? at.get(r.tick + bar) : undefined;
    const x = after ? (col.x + after.x) / 2 - BAR_GAP : col.x;
    col.marks.push({ glyph, x: x - 5.5, y: yOf(LINES[r.clef][r.base === WHOLE ? 3 : 2], r.clef) });
  }

  // ---- chords: the notes one hand starts together, on one stem (two voices when their lengths differ) ----
  const chords: Chord[] = [];
  const voices: Chord[][] = [];
  const signs = new Map<string, number>(); // the accidental last written on a staff step in this bar
  const signOf = new Map<Written, GlyphName>();
  for (const [hand, list] of byHand) {
    const together = new Map<string, Written[]>();
    for (const n of list) {
      const key = `${n.tick}|${clefOf(hand, n)}`;
      (together.get(key) ?? together.set(key, []).get(key)!).push(n);
    }
    const moments: Record<Clef, Chord[][]> = { treble: [], bass: [] };
    for (const [key, notes] of together) {
      const clef = key.split('|')[1] as Clef;
      notes.sort((a, b) => a.step - b.step || a.pitch - b.pitch);
      const longest = notes.at(-1)!.len;
      const upper = notes.filter((n) => n.len === longest);
      const lower = notes.filter((n) => n.len !== longest);
      const split = lower.length > 0;
      const middle = LINES[clef][2];
      const here = [upper, lower].filter((voice) => voice.length > 0).map((voice, k): Chord => {
        const up = split ? k === 0 : voice[0].step + voice.at(-1)!.step < 2 * middle;
        return { tick: voice[0].tick, len: Math.max(...voice.map((n) => n.len)), clef, notes: voice, up, split, tip: 0, beamed: false };
      });
      chords.push(...here);
      moments[clef].push(here);
    }
    for (const list of Object.values(moments)) {
      list.sort((a, b) => a[0].tick - b[0].tick);
      // where two voices start together, the line goes on with the one that ends when the next note starts
      const line = list.flatMap((here, i) => (here.length === 1 ? here : here.filter((c) => c.tick + c.len === list[i + 1]?.[0].tick)));
      beam(line, at, timeSig);
      voices.push(line);
    }
  }

  for (const n of [...byHand.values()].flat().sort((a, b) => a.tick - b.tick)) {
    if (n.tiedFrom !== undefined) continue;
    const key = `${barOf(n.tick)}|${n.step}`;
    if (n.alter === 0) {
      if (signs.get(key)) signOf.set(n, 'natural');
    } else signOf.set(n, n.alter === 1 ? 'sharp' : n.alter === -1 ? 'flat' : n.alter > 1 ? 'doubleSharp' : 'doubleFlat');
    signs.set(key, n.alter);
  }

  for (const c of chords) {
    const col = at.get(c.tick)!;
    const value = noteValue(c.len);
    const ys = c.notes.map((n) => yOf(n.step, c.clef));
    const [low, high] = [ys[0], ys.at(-1)!];
    const middle = yOf(LINES[c.clef][2], c.clef);
    if (!c.beamed) c.tip = c.up ? Math.min(high - STEM, middle) : Math.max(low + STEM, middle);

    // heads; two notes next to each other cannot share a side of the stem
    const order = c.up ? c.notes : [...c.notes].reverse();
    const aside = new Set<Written>();
    order.forEach((n, k) => { if (k > 0 && Math.abs(n.step - order[k - 1].step) < 2 && !aside.has(order[k - 1])) aside.add(n); });
    const signColumns: number[] = [];
    for (const n of [...c.notes].reverse()) {
      const y = yOf(n.step, c.clef);
      const x = col.x + (aside.has(n) ? (c.up ? SECOND : -SECOND) : 0);
      col.heads.push({ pitch: n.pitch, note: noteId(c.clef, n.pitch - n.alter), x, y, hollow: value.base >= HALF });
      const ledgers = ledgerSteps(n.step, c.clef);
      for (const s of ledgers) col.linePath += `M${x - 14} ${yOf(s, c.clef)}h28`;
      if (value.dot) col.dots.push({ x: col.x + (c.up && aside.size ? SECOND : 0) + 14, y: n.step % 2 === 0 ? y - 5 : y });
      const sign = signOf.get(n);
      if (sign) {
        let k = 0;
        while (signColumns[k] !== undefined && y - signColumns[k] < 26) k++;
        signColumns[k] = y;
        const left = col.x - 12 - (!c.up && aside.size ? SECOND : 0) - (ledgers.length ? 3 : 0) - k * 11;
        col.marks.push({ glyph: sign, x: left - SIGN_WIDTH[sign]!, y });
      }
      if (n.tiedFrom !== undefined) {
        const below = c.split ? !c.up : c.notes.length > 1 ? n.step < (c.notes[0].step + c.notes.at(-1)!.step) / 2 : c.up;
        const dir = below ? 1 : -1;
        const [x1, x2] = [at.get(n.tiedFrom)!.x + 9, col.x - 9];
        col.from = Math.min(col.from, x1);
        col.tiePath += `M${x1} ${y + dir * 7}Q${(x1 + x2) / 2} ${y + dir * 16} ${x2} ${y + dir * 7}`;
      }
      if (signOf.has(n)) reach(y - 18, y + 15); // a flat is taller than the note it belongs to
      else reach(y - 8, y + 8);
    }
    if (value.base < WHOLE) {
      const sx = col.x + (c.up ? HEAD : -HEAD);
      col.stemPath += `M${sx} ${c.up ? low : high}V${c.tip}`;
      reach(c.tip);
      const flags = c.beamed ? 0 : beamsOf(value.base);
      if (flags) col.marks.push({ glyph: `flag${flags === 1 ? 8 : flags === 2 ? 16 : 32}${c.up ? 'Up' : 'Down'}` as GlyphName, x: sx - 1, y: c.tip });
    }
  }

  // ---- the number of every uneven group: over its beam, or over the notes when they have none ----
  for (const line of voices)
    for (let i = 0; i < line.length; i++) {
      const n = noteValue(line[i].len).tuplet;
      if (!n) continue;
      const group = [line[i]];
      // the group is complete when it ends where a plain note could start
      while ((line[i].tick + line[i].len) % SHORTEST !== 0) {
        const c = line[i + 1];
        if (!c || c.tick !== line[i].tick + line[i].len || noteValue(c.len).tuplet !== n) break;
        group.push(c);
        i++;
      }
      const [from, to] = [group[0], group.at(-1)!];
      const x = (at.get(from.tick)!.x + at.get(to.tick)!.x) / 2;
      const under = group.every((c) => c.beamed && !c.up);
      const top = Math.min(...group.map((c) => (c.up ? c.tip : yOf(c.notes.at(-1)!.step, c.clef) - 8)));
      const y = under ? (from.tip + to.tip) / 2 + 18 : group.every((c) => c.beamed && c.up) ? (from.tip + to.tip) / 2 - 6 : top - 6;
      at.get(to.tick)!.tuplets.push({ x: x + (under ? -HEAD : HEAD), y, n });
      reach(under ? y + 2 : y - 11);
    }

  // ---- the frame around it all, with room for the clefs ----
  reach(yOf(LINES[drawn[0]][4], drawn[0]) - 10, yOf(LINES[drawn.at(-1)!][0], drawn.at(-1)!) + 12);
  top -= 7;
  bottom += 7;
  const lyricY = bottom + 13;
  if (slots.some(({ s }) => s.word)) bottom = lyricY + 9;
  // as wide as the place it has on the screen, so that the lines reach from side to side
  const width = Math.max(640, Math.round((bottom - top) * (drawn.length === 2 ? 4.8 : 6)));
  return { clefs: drawn, columns, bars, end: (columns.at(-1)?.x ?? PLAYHEAD) + 60, width, top, bottom, lyricY };
}

/** Join the short notes of one beat with beams and give their stems a common end. */
function beam(line: Chord[], at: Map<number, Column>, timeSig: [number, number] = [4, 4]): void {
  const beat = timeSig[1] === 2 ? 2 * Q : beatOf(timeSig);
  let group: Chord[] = [];
  const flush = () => {
    if (group.length > 1) join(group, at);
    group = [];
  };
  for (const c of line) {
    const last = group.at(-1);
    const { base, tuplet } = noteValue(c.len);
    // five or more notes in an uneven group stay together, whatever the beat
    const uneven = Math.max(tuplet, last ? noteValue(last.len).tuplet : 0);
    const other = c.split && group.some((g) => g.split && g.up !== c.up); // the other voice takes over
    const full = uneven > 3 ? noteValue(group[0]?.len ?? 0).tuplet !== tuplet || group.length === uneven : last && Math.floor(last.tick / beat) !== Math.floor(c.tick / beat);
    if (last && (last.tick + last.len !== c.tick || full || other)) flush();
    if (beamsOf(base) > 0) group.push(c);
    else flush();
  }
  flush();
}

function join(group: Chord[], at: Map<number, Column>): void {
  const clef = group[0].clef;
  const all = group.flatMap((c) => c.notes.map((n) => n.step));
  const up = group.find((c) => c.split)?.up ?? Math.min(...all) + Math.max(...all) < 2 * LINES[clef][2];
  const dir = up ? -1 : 1; // from the heads to the beam
  const xs = group.map((c) => at.get(c.tick)!.x + (up ? HEAD : -HEAD));
  const near = group.map((c) => yOf((up ? c.notes.at(-1)! : c.notes[0]).step, clef)); // the head closest to the beam
  const [x0, x1] = [xs[0], xs.at(-1)!];
  const slant = Math.min(10, Math.max(-10, near.at(-1)! - near[0]));
  const straight = (x: number) => near[0] + dir * STEM + (slant * (x - x0)) / (x1 - x0);
  const push = Math.max(0, ...near.map((y, i) => dir * (y - straight(xs[i])) + SHORT_STEM));
  const y = (x: number) => straight(x) + dir * push;
  group.forEach((c, i) => {
    c.up = up;
    c.beamed = true;
    c.tip = y(xs[i]);
  });
  const counts = group.map((c) => beamsOf(noteValue(c.len).base));
  let path = '';
  const stroke = (a: number, b: number, level: number) => {
    const o = -dir * level * 7.5;
    path += `M${a} ${y(a) + o}L${b} ${y(b) + o}v${-dir * 5}L${a} ${y(a) + o - dir * 5}Z`;
  };
  stroke(x0 - 1.2, x1 + 1.2, 0);
  for (let level = 1; level < Math.max(...counts); level++)
    for (let i = 0; i < counts.length; i++) {
      if (counts[i] <= level) continue;
      const from = i;
      while (counts[i + 1] > level) i++;
      if (i > from) stroke(xs[from] - 1.2, xs[i] + 1.2, level);
      else if (i > 0) stroke(xs[i] - 11, xs[i], level); // alone: a short beam towards the note it belongs to
      else stroke(xs[i], xs[i] + 11, level);
    }
  // the beam fades with the last of its notes
  const last = at.get(group.at(-1)!.tick)!;
  last.beamPath += path;
  last.from = Math.min(last.from, x0);
}
