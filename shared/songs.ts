import { spell, staffPos } from './staff';
import type { Hand, Lesson, LessonStep, Song, SongNote } from './types';

export type HandChoice = 'R' | 'L' | 'RL';

/** Pieces are practised in parts of this many bars. */
export const PART_BARS = 4;

// not Math.min(...list): a long piece has more notes than a function call can take arguments
const min = (list: number[]): number => list.reduce((m, x) => Math.min(m, x), Infinity);
const max = (list: number[]): number => list.reduce((m, x) => Math.max(m, x), -Infinity);

export const beatsPerBar = (song: Pick<Song, 'timeSig'>): number => (song.timeSig[0] * 4) / song.timeSig[1];

export const totalBeats = (song: Pick<Song, 'notes'>): number => song.notes.reduce((m, n) => Math.max(m, n.at + n.beats), 0);

type Timed = Pick<Song, 'notes' | 'timeSig'>;

/**
 * Where the first phrase starts, in beats. A piece that begins with a pickup (upbeat) is cut into parts at that
 * point of the bar, so that every part begins where a phrase does. Empty bars at the start are not counted.
 */
const origin = (song: Timed): number => {
  if (song.notes.length === 0) return 0;
  const first = min(song.notes.map((n) => n.at));
  const inBar = first % beatsPerBar(song);
  return inBar >= beatsPerBar(song) / 2 ? first : first - inBar;
};

export const barCount = (song: Timed): number => Math.max(1, Math.ceil((totalBeats(song) - origin(song)) / beatsPerBar(song) - 1e-6));

/** One part per PART_BARS bars; a tail of one or two bars joins the part before it. Section 0 always means the whole piece. */
export const partCount = (song: Timed): number => Math.max(1, Math.ceil(barCount(song) / PART_BARS - 0.5));

/** Which part a note belongs to, from 1. */
const partOf = (song: Timed): ((n: SongNote) => number) => {
  const [from, len, count] = [origin(song), PART_BARS * beatsPerBar(song), partCount(song)];
  return (n) => Math.min(count, Math.floor((n.at - from) / len + 1e-6) + 1);
};

/** The parts (1, 2, ...) that have something to play for this hand; empty when the piece is played whole. */
export const partsFor = (song: Timed, hand: HandChoice): number[] => {
  if (partCount(song) === 1) return [];
  const used = new Set(notesOf(song, hand).map(partOf(song)));
  return [...used].sort((a, b) => a - b);
};

export const handsIn = (song: Pick<Song, 'notes'>): HandChoice => {
  const r = song.notes.some((n) => n.hand === 'R');
  const l = song.notes.some((n) => n.hand === 'L');
  return r && l ? 'RL' : l ? 'L' : 'R';
};

/** The same for a lesson that is not made from a song. */
export const handsOfLesson = (l: Pick<Lesson, 'hand' | 'leftHand'>): HandChoice => (l.leftHand ? (l.hand ? 'RL' : 'L') : 'R');

export const lessonIdFor = (songId: string, hand: HandChoice, section: number): string => `s.${songId}.${hand}.${section}`;

export function parseLessonId(id: string): { songId: string; hand: HandChoice; section: number } | null {
  const m = /^s\.([a-z0-9-]+)\.(R|L|RL)\.(\d{1,3})$/.exec(id);
  return m ? { songId: m[1], hand: m[2] as HandChoice, section: Number(m[3]) } : null;
}

/**
 * Best stars for one way of playing a song, from the best stars per lesson: the whole piece in one go,
 * or every part on its own (then the weakest part counts). `suffix` is '#beat' for keep-the-beat.
 */
export const starsFor = (best: Map<string, number>, songId: string, hand: HandChoice, parts: number[], suffix = ''): number => {
  const of = (section: number) => best.get(`${lessonIdFor(songId, hand, section)}${suffix}`) ?? 0;
  return Math.max(of(0), parts.length ? Math.min(...parts.map(of)) : 0);
};

const WHITE_PC = [0, 2, 4, 5, 7, 9, 11];
const whitePitch = (step: number): number => (Math.floor(step / 7) + 1) * 12 + WHITE_PC[((step % 7) + 7) % 7];
const isWhite = (pitch: number): boolean => WHITE_PC.includes(((pitch % 12) + 12) % 12);

/** The five white keys the hand rests on, if there can be no doubt about it (no hand moves, no black keys). */
function fivePosition(mine: SongNote[], hand: Hand): number[] | undefined {
  if (mine.length === 0 || !mine.every((n) => isWhite(n.pitch))) return undefined;
  const steps = mine.map((n) => staffPos(n.pitch).step);
  const [lo, hi] = [min(steps), max(steps)];
  const home = hand === 'R' ? 28 : 21; // C position: thumb on middle C, or little finger on the C below it
  const pin = mine.find((n) => n.finger !== undefined);
  let base: number;
  if (pin) base = staffPos(pin.pitch).step - (hand === 'R' ? pin.finger! - 1 : 5 - pin.finger!);
  else if (lo >= home && hi <= home + 4) base = home;
  else if (hi - lo === 4) base = lo;
  else return undefined; // D E F alone could be 1 2 3 or 2 3 4
  return lo >= base && hi <= base + 4 ? [0, 1, 2, 3, 4].map((i) => whitePitch(base + i)) : undefined;
}

/**
 * Finger numbers are only given when they are certain: the source file wrote them, or every note of that
 * hand fits one five-key position. Anything else gets no number: a wrong fingering teaches a bad habit.
 */
export function fingering(notes: SongNote[], hand: Hand): { fingerOf: (n: SongNote) => number | undefined; position?: number[] } {
  const mine = notes.filter((n) => n.hand === hand);
  const position = fivePosition(mine, hand);
  const placed = (n: SongNote) => (hand === 'R' ? position!.indexOf(n.pitch) + 1 : 5 - position!.indexOf(n.pitch));
  if (position && mine.every((n) => n.finger === undefined || n.finger === placed(n))) return { fingerOf: placed, position };
  return { fingerOf: (n) => n.finger };
}

/**
 * What a hand plays. The other hand can learn a one-hand song too: the same tune an octave away, and in a
 * five-key position the mirrored fingers (what the right thumb plays, the left little finger plays).
 */
export function notesOf(song: Pick<Song, 'notes'>, hand: HandChoice): SongNote[] {
  if (hand === 'RL') return song.notes;
  const mine = song.notes.filter((n) => n.hand === hand);
  if (mine.length > 0) return mine;
  const octave = hand === 'L' ? -12 : 12;
  const shift = song.notes.every((n) => n.pitch + octave >= 21 && n.pitch + octave <= 108) ? octave : 0;
  const { position } = fingering(song.notes, hand === 'L' ? 'R' : 'L');
  return song.notes.map((n) => ({ ...n, hand, pitch: n.pitch + shift, finger: position && n.finger ? 6 - n.finger : undefined }));
}

/** Pitch range for the on-screen keyboard: whole octaves around the notes, at least one octave wide. */
export function keyRange(notes: SongNote[]): [number, number] {
  const lo = min(notes.map((n) => n.pitch));
  const hi = max(notes.map((n) => n.pitch));
  let a = lo - (lo % 12);
  let b = hi + (11 - (hi % 12));
  if (b - a < 12) b = a + 12;
  return [Math.max(21, a), Math.min(108, b)];
}

/** Widest on-screen keyboard: four octaves and the next C. Wider pieces show a part of the keys at a time. */
export const MAX_KEYS = 48;

/**
 * The part of the keyboard to draw at every step. In a wide piece it moves as seldom as possible: each position
 * is kept until a note falls outside it, because keys that jump about are hard to find.
 */
export function keyWindows(steps: Pick<LessonStep, 'pitches'>[], range: [number, number]): [number, number][] {
  if (range[1] - range[0] <= MAX_KEYS) return steps.map(() => range);
  const octave = (p: number) => p - (p % 12);
  const out: [number, number][] = [];
  while (out.length < steps.length) {
    let [lo, hi] = [Infinity, -Infinity];
    let n = out.length;
    // as many steps as fit together
    for (; n < steps.length; n++) {
      const [a, b] = [Math.min(lo, ...steps[n].pitches), Math.max(hi, ...steps[n].pitches)];
      if (n > out.length && b - octave(a) > MAX_KEYS) break;
      [lo, hi] = [a, b];
    }
    // the notes in the middle, the left end on a C, no keys beyond the range of the piece
    const first = Math.ceil((hi - MAX_KEYS) / 12) * 12;
    const last = Math.min(octave(lo), octave(range[1] + 1) - MAX_KEYS);
    const from = Math.max(Math.min(Math.max(Math.round(((lo + hi) / 2 - MAX_KEYS / 2) / 12) * 12, first), last), octave(range[0]));
    const to = hi <= from + MAX_KEYS ? from + MAX_KEYS : octave(hi) + 11; // hands further apart than that need more keys
    while (out.length < n) out.push([Math.max(21, from), Math.min(108, to)]);
  }
  return out;
}

/** Turn part of a library song into a lesson the learn and keep-the-beat screens can play. */
export function songToLesson(song: Song, hand: HandChoice, section: number): Lesson {
  const sec = partCount(song) === 1 ? 0 : Math.min(Math.max(0, section), partCount(song));
  const bpb = beatsPerBar(song);
  const part = partOf(song);
  const notes = notesOf(song, hand);
  const fing = { R: fingering(notes, 'R'), L: fingering(notes, 'L') };
  const chosen = notes.filter((n) => sec === 0 || part(n) === sec);
  if (chosen.length === 0) throw new Error('no notes for this hand and part');
  // time counts from the bar the first note is in, so nobody sits through empty bars
  const start = Math.floor(min(chosen.map((n) => n.at)) / bpb + 1e-6) * bpb;

  const groups = new Map<number, SongNote[]>();
  for (const n of chosen) {
    const k = Math.round(n.at * 1000);
    const together = groups.get(k) ?? groups.set(k, []).get(k)!;
    if (!together.some((x) => x.pitch === n.pitch)) together.push(n); // one key can only be pressed once, even if both hands have it
  }
  const steps: LessonStep[] = [...groups.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, ns]) => {
      ns.sort((a, b) => a.pitch - b.pitch);
      const fingers = ns.map((n) => fing[n.hand].fingerOf(n));
      const word = ns.find((n) => n.word)?.word;
      return {
        pitches: ns.map((n) => n.pitch),
        beats: Math.min(...ns.map((n) => n.beats)),
        at: ns[0].at - start,
        lens: ns.map((n) => n.beats),
        hands: ns.map((n) => n.hand),
        ...(fingers.some((f) => f) ? { finger: fingers.map((f) => f ?? 0) } : {}),
        ...(word ? { word } : {}),
        ...(ns.some((n) => n.alter !== undefined) ? { alters: ns.map((n) => spell(n.pitch, n.alter).alter) } : {}),
      };
    });

  const label = sec > 0 ? ` (part ${sec})` : '';
  const handName = hand === 'R' ? 'right hand' : hand === 'L' ? 'left hand' : '';
  const pictures = hand !== 'RL' || (fing.R.position && fing.L.position); // never one hand alone when both play
  // after the last part comes the whole piece
  const parts = partsFor(song, hand);
  const next = sec > 0 ? parts[parts.indexOf(sec) + 1] ?? 0 : undefined;
  return {
    id: lessonIdFor(song.id, hand, sec),
    unit: 0,
    order: 0,
    title: `${song.title}${label}${handName && `, ${handName}`}`,
    icon: song.icon ?? '🎶',
    say: { intro: `Let's play ${song.title}${handName && ` with your ${handName}`}!`, success: `You played ${song.title}!` },
    range: keyRange(chosen),
    bpm: song.bpm,
    timeSig: song.timeSig,
    ...(pictures ? { hand: fing.R.position, leftHand: fing.L.position } : {}),
    songId: song.id,
    ...(next !== undefined ? { nextId: lessonIdFor(song.id, hand, next) } : {}),
    steps,
  };
}
