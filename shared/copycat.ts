// The copycat game: the app plays something short and the child plays it back by ear, first rhythms on one key, then little tunes.
import type { Answer } from './notes';
import type { Hand } from './types';

/** There are two ladders to climb: rhythms and tunes. */
export type Ladder = 'tap' | 'tune';

export interface CopyStep {
  /** Never change one: the children's answers are stored under it. */
  id: string;
  ladder: Ladder;
  /** Rhythms: the lengths of the notes in beats. Tunes: which of the five keys under the hand, from 0 on the left to 4. */
  patterns: number[][];
}

/** A tune starts and ends on the first, third or fifth of the five keys: that sounds finished. */
const HOME = [0, 2, 4];

/** All tunes with so many notes that go to a neighbour or stay, with few repeats; with `skip` they also jump over one key. */
function tunes(notes: number, skip = false): number[][] {
  const grow = (tune: number[]): number[][] =>
    tune.length === notes ? [tune] : [0, 1, 2, 3, 4].filter((key) => Math.abs(key - tune.at(-1)!) <= (skip ? 2 : 1)).flatMap((key) => grow([...tune, key]));
  return HOME.flatMap((key) => grow([key])).filter((tune) => {
    const moves = tune.slice(1).map((key, i) => Math.abs(key - tune[i]));
    return HOME.includes(tune.at(-1)!) && moves.filter((m) => m === 0).length < notes / 2 && moves.includes(2) === skip;
  });
}

const ladder = (kind: Ladder, steps: number[][][]): CopyStep[] =>
  steps.map((patterns, i) => ({ id: `${kind}.${i + 1}`, ladder: kind, patterns }));

/** From easy to hard. A beat is only ever cut in half, and a rhythm falls into two halves of the same length. */
export const LADDERS: Record<Ladder, CopyStep[]> = {
  tap: ladder('tap', [
    [[1, 1, 2], [2, 1, 1], [1, 1, 1, 1]],
    [[0.5, 0.5, 1, 2], [1, 0.5, 0.5, 2], [0.5, 0.5, 1, 1, 1], [1, 0.5, 0.5, 1, 1], [1, 1, 0.5, 0.5, 1]],
    [[0.5, 0.5, 1, 0.5, 0.5, 1], [0.5, 0.5, 0.5, 0.5, 1, 1], [1, 0.5, 0.5, 0.5, 0.5, 1]],
    [[1, 1, 2, 1, 1, 2], [2, 1, 1, 2, 1, 1], [1, 0.5, 0.5, 2, 1, 0.5, 0.5, 2], [0.5, 0.5, 1, 2, 0.5, 0.5, 1, 2]],
  ]),
  tune: ladder('tune', [tunes(3), tunes(3, true), tunes(4), tunes(4, true), tunes(5), tunes(5, true)]),
};
export const STEPS = new Map([...LADDERS.tap, ...LADDERS.tune].map((s) => [s.id, s] as const));

/** How far a child has come on a ladder. */
export interface Climb {
  /** so many steps are done, and are never taken away */
  done: number;
  /** right copies in a row on the step after them */
  run: number;
}
export type Climbs = Record<Ladder, Climb>;

/** So many right copies in a row on the highest step open the next one. */
const RUN = 3;

function after(c: Climb, step: CopyStep, ok: boolean): Climb {
  if (LADDERS[step.ladder][c.done] !== step) return c; // an easier one in between
  const run = ok ? c.run + 1 : 0;
  return run < RUN ? { ...c, run } : { done: c.done + 1, run: 0 };
}

/** From all answers of a child, oldest first. */
export function climbs(answers: Pick<Answer, 'card' | 'ok'>[]): Climbs {
  const all: Climbs = { tap: { done: 0, run: 0 }, tune: { done: 0, run: 0 } };
  for (const { card, ok } of answers) {
    const step = STEPS.get(card);
    if (step) all[step.ladder] = after(all[step.ladder], step, ok);
  }
  return all;
}

/** Has the child climbed both ladders to the top? */
export const allClimbed = (c: Climbs): boolean => c.tap.done >= LADDERS.tap.length && c.tune.done >= LADDERS.tune.length;

/** The app plays a beat a little faster than a second hand. */
export const BEAT_MS = 600;
/** Presses closer together than this are one tap with two fingers. */
const ONE_TAP_MS = 80;

/**
 * Are these taps (times in ms) the rhythm? The child may play it at half to double the speed, but every gap has to be
 * closer to its own length than to half or double of it, seen against the other gaps. The last note has no gap: how
 * long it is held does not count.
 */
export function isCopy(taps: number[], beats: number[]): boolean {
  if (taps.length !== beats.length) return false;
  const off = taps.slice(1).map((t, i) => Math.log2((t - taps[i]) / (beats[i] * BEAT_MS)));
  const sum = off.reduce((a, b) => a + b, 0);
  return Math.abs(sum / off.length) <= 1 && off.every((o) => Math.abs(o - (sum - o) / (off.length - 1)) < 0.5);
}

/** Copies in one round: rhythms first, then as many tunes. A minute or two. */
export const COPY_ROUND = 8;
/** After so many tries at a rhythm it goes on with another one. */
const TRIES = 3;
/** So many wrong keys in a tune, and the app shows the right ones. */
const WRONG_KEYS = 3;
/** How long a child may think before the app plays it again. */
const THINK_MS = 8000;
/** A rhythm that stops for so long is over. The longest gap, played at half the speed, is just shorter. */
const SILENCE_MS = 2500;

const STAR = 60; // rhythms are tapped on middle C, the key with the star
/** The key under the little finger of the left hand and under the thumb of the right hand. */
const LEFTMOST: Record<Hand, number> = { L: 48, R: 60 };

/** What there is to copy. */
export interface Copy {
  step: CopyStep;
  /** Who plays a tune. A rhythm may be tapped with any finger. */
  hand?: Hand;
  pitches: number[];
  /** the length of each note in beats */
  beats: number[];
  /** The whole hand fits on the five keys of a tune, so its fingers are certain. A key to tap on has none (0). */
  fingers: number[];
}

/**
 * What the screen does next. 'next': one more note is there. 'wrong': not this key, but the child may go on searching.
 * 'again': the app plays it again. 'right': that was it. 'enough': tried often enough, on to another one.
 */
export type CopyFeed = 'next' | 'wrong' | 'again' | 'right' | 'enough' | 'ignored';

/** One round of the copycat game. */
export class CopyRound {
  readonly answers: Omit<Answer, 'day'>[] = [];
  /** How far the child has come, with the answers of this round. */
  readonly climbs: Climbs;
  copy: Copy;
  /** After a miss the app shows how it goes: long and short, high and low, and the keys of a tune. */
  helped = false;
  /** Copied, or tried often enough; next() goes on. */
  over = false;
  /** So many notes were played back. */
  played = 0;
  private taps: number[] = [];
  private tries = 0;
  private wrongKeys = 0;
  private pauses = 0;
  /** The patterns of this round so far. */
  private readonly used: number[][] = [];

  constructor(
    climbed: Climbs,
    private readonly random: () => number = Math.random,
  ) {
    this.climbs = { ...climbed };
    this.copy = this.choose();
  }

  /** The app plays it, once more perhaps, and the child begins at the beginning. */
  restart(): void {
    this.played = 0;
    this.taps = [];
  }

  /** `t` is the time of the press in ms, on whatever clock. For a rhythm every key will do. */
  press(pitch: number, t: number): CopyFeed {
    const { step, pitches } = this.copy;
    if (this.over) return 'ignored';
    if (step.ladder === 'tap') {
      if (t - this.taps.at(-1)! < ONE_TAP_MS) return 'ignored';
      this.taps.push(t);
      this.played = Math.min(this.taps.length, pitches.length);
      return 'next';
    }
    if (pitch !== pitches[this.played]) {
      if (++this.wrongKeys < WRONG_KEYS || this.helped) return 'wrong';
      this.helped = true;
      return 'again';
    }
    this.played++;
    return this.played < pitches.length ? 'next' : this.end('right');
  }

  /** So long the screen waits for the next key before it calls pause(). */
  wait(): number {
    const { step, beats } = this.copy;
    const { taps } = this;
    if (step.ladder === 'tune' || taps.length === 0) return THINK_MS;
    if (taps.length < beats.length) return SILENCE_MS;
    // The rhythm could be complete. One tap too many would come a beat later, at the child's own speed.
    const beat = (taps.at(-1)! - taps[0]) / beats.slice(0, -1).reduce((a, b) => a + b, 0);
    return Math.max(500, 1.3 * beat);
  }

  /** No key came for some time: a rhythm is over now, and a child who does not know how to go on hears it again. */
  pause(): CopyFeed {
    if (this.over) return 'ignored';
    if (this.taps.length > 0) {
      if (isCopy(this.taps, this.copy.beats)) return this.end('right');
      if (++this.tries >= TRIES) return this.end('enough');
      this.helped = true;
      return 'again';
    }
    if (++this.pauses > 2) return 'ignored'; // nobody there?
    if (this.pauses === 2) this.helped = true;
    return 'again';
  }

  /** On to the next one; false when the round is over. */
  next(): boolean {
    if (this.answers.length >= COPY_ROUND) return false;
    this.copy = this.choose();
    this.helped = this.over = false;
    this.tries = this.wrongKeys = this.pauses = 0;
    this.restart();
    return true;
  }

  /** Which of the notes has a glowing key: for a tune the first one, with help also those after it. */
  glow(): number | undefined {
    if (this.over) return undefined;
    return this.copy.step.ladder === 'tap' ? 0 : this.played === 0 || this.helped ? this.played : undefined;
  }

  /** Right at once: without a miss and without help. Hearing it again is fine. */
  private end(how: 'right' | 'enough'): CopyFeed {
    const { step } = this.copy;
    const ok = !this.helped && this.wrongKeys === 0;
    this.over = true;
    this.answers.push({ card: step.id, ok });
    this.climbs[step.ladder] = after(this.climbs[step.ladder], step, ok);
    return how;
  }

  private choose(): Copy {
    const { answers, used } = this;
    const kind: Ladder = answers.length < COPY_ROUND / 2 ? 'tap' : 'tune';
    const steps = LADDERS[kind];
    // An easier one comes first, and after a miss.
    const last = answers.at(-1);
    const easier = !last?.ok || STEPS.get(last.card)!.ladder !== kind;
    const step = steps[Math.max(0, Math.min(this.climbs[kind].done, steps.length - 1) - (easier ? 1 : 0))];
    const fresh = step.patterns.filter((p) => !used.includes(p));
    const pool = fresh.length > 0 ? fresh : step.patterns.filter((p) => p !== used.at(-1));
    const pattern = pool[Math.floor(this.random() * pool.length)];
    used.push(pattern);
    if (kind === 'tap') return { step, pitches: pattern.map(() => STAR), beats: pattern, fingers: pattern.map(() => 0) };
    // The hands take turns.
    const hand: Hand = answers.length % 2 === 0 ? 'R' : 'L';
    return {
      step,
      hand,
      pitches: pattern.map((key) => LEFTMOST[hand] + [0, 2, 4, 5, 7][key]),
      beats: pattern.map((_, i) => (i < pattern.length - 1 ? 1 : 2)),
      fingers: pattern.map((key) => (hand === 'R' ? key + 1 : 5 - key)),
    };
  }
}
