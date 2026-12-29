import type { InputEvent, LessonStep } from './types';

export type FeedResult =
  | { kind: 'ignored' }
  | { kind: 'partial'; step: number }
  /** The keys of a chord were pressed one after the other and never together. Comes once per step. */
  | { kind: 'apart'; step: number }
  | { kind: 'correct'; step: number; done: boolean }
  | { kind: 'wrong'; step: number; pitch: number };

export interface Stats {
  steps: number;
  wrong: number;
  accuracy: number;
  stars: number;
}

/** Some steps of a piece: from the first index up to, but not including, the second. */
export type Stretch = [from: number, to: number];

/** Pieces with fewer notes than this are quicker to play again as a whole. */
const MIN_PIECE = 10;
/** A tricky bit has at least this many notes, so that the hard note is practised together with its neighbours. */
const MIN_STRETCH = 6;
/** More wrong keys than this on one note say nothing more about how hard it is. */
const MAX_TROUBLE = 3;

/**
 * Wait mode: the lesson waits on the current step until every pitch of that step is held.
 * A mouse or a computer keyboard cannot hold a chord, so there the keys may also come one after the other.
 * A wrong key never advances and never fails the lesson; it only counts once per step
 * for the star rating, so mashing keys cannot sink a score.
 */
export class WaitSession {
  private index = 0;
  private held = new Set<number>();
  /** wrong keys per step */
  private mistakes = new Map<number, number>();
  /** how many keys of the current step were let go before all of them were down */
  private dropped = 0;
  done = false;

  private readonly scored: number;

  constructor(private readonly steps: LessonStep[]) {
    this.scored = steps.filter((s) => s.kind !== 'position').length;
  }

  get current(): number {
    return this.index;
  }

  get currentPitches(): number[] {
    return this.steps[this.index]?.pitches ?? [];
  }

  /** The keys of the current step that count as held already. */
  get found(): number[] {
    return this.currentPitches.filter((p) => this.held.has(p));
  }

  feed(e: InputEvent): FeedResult {
    if (this.done) return { kind: 'ignored' };
    if (e.type === 'off') {
      const canHold = e.source !== 'mouse' && e.source !== 'keyboard';
      const { kind, pitches } = this.steps[this.index];
      if (!canHold || !this.held.delete(e.pitch) || kind === 'position' || !pitches.includes(e.pitch)) return { kind: 'ignored' };
      this.dropped++;
      return this.dropped === pitches.length ? { kind: 'apart', step: this.index } : { kind: 'ignored' };
    }
    if (e.type !== 'on' || e.vel === 0) return { kind: 'ignored' };
    const step = this.steps[this.index];
    if (!step.pitches.includes(e.pitch)) {
      if (step.kind === 'position') return { kind: 'ignored' }; // finding the keys is not a mistake
      this.held.add(e.pitch);
      this.mistakes.set(this.index, (this.mistakes.get(this.index) ?? 0) + 1);
      return { kind: 'wrong', step: this.index, pitch: e.pitch };
    }
    this.held.add(e.pitch);
    if (!step.pitches.every((p) => this.held.has(p))) return { kind: 'partial', step: this.index };
    const finished = this.index;
    this.advance();
    return { kind: 'correct', step: finished, done: this.done };
  }

  /** Skip the current step (used for the hand-position step if a child cannot hold all five keys). */
  skip(): void {
    if (!this.done) this.advance();
  }

  private advance(): void {
    this.index++;
    this.held.clear();
    this.dropped = 0;
    if (this.index >= this.steps.length) this.done = true;
  }

  stats(): Stats {
    const steps = this.scored;
    const wrong = [...this.mistakes.values()].reduce((a, b) => a + b, 0);
    const accuracy = steps === 0 ? 1 : (steps - this.mistakes.size) / steps;
    const stars = !this.done ? 0 : accuracy >= 0.9 ? 3 : accuracy >= 0.7 ? 2 : 1;
    return { steps, wrong, accuracy, stars };
  }

  /** The short stretch with the most mistakes: worth practising on its own before playing the whole piece again. */
  trickyBit(): Stretch | undefined {
    if (this.mistakes.size === 0 || this.scored < MIN_PIECE) return undefined;
    const trouble = ([from, to]: Stretch) => [...this.mistakes].reduce((sum, [i, n]) => (i >= from && i < to ? sum + Math.min(n, MAX_TROUBLE) : sum), 0);
    return [...this.mistakes.keys()].map((i) => this.around(i)).reduce((best, s) => (trouble(s) > trouble(best) ? s : best));
  }

  /** A run-up of two notes, the note itself and three more; in fast music at least one beat before and two after. */
  private around(at: number): Stretch {
    const { steps } = this;
    let beat = 0;
    const starts = steps.map((s) => {
      const start = s.at ?? beat;
      beat = start + (s.kind === 'position' ? 0 : s.beats ?? 1);
      return start;
    });
    const first = steps.length - this.scored; // after the hand position
    let from = Math.max(first, at - 2);
    while (from > first && starts[at] - starts[from] < 1) from--;
    let to = Math.min(steps.length, at + 4);
    while (to < steps.length && starts[to] - starts[at] < 2) to++;
    from = Math.max(first, Math.min(from, to - MIN_STRETCH));
    return [from, Math.min(steps.length, Math.max(to, from + MIN_STRETCH))];
  }
}

/** Rounds without a mistake, one after the other, that say a tricky bit is learned. */
export const CLEAN_ROUNDS = 3;
/** After this many rounds it is enough for one day, learned or not. */
const MAX_ROUNDS = 8;

/** Counts the rounds of a tricky bit that is played over and over. */
export class Drill {
  /** rounds without a mistake in a row */
  clean = 0;
  private rounds = 0;

  get cleared(): boolean {
    return this.clean >= CLEAN_ROUNDS;
  }

  /** Call after every round; true when the drill is over. */
  round(clean: boolean): boolean {
    this.rounds++;
    this.clean = clean ? this.clean + 1 : 0;
    return this.cleared || this.rounds >= MAX_ROUNDS;
  }
}
