import type { Hand, LessonStep } from './types';

export interface BeatNote {
  pitch: number;
  /** onset in ms after the first beat of the piece */
  at: number;
  beats: number;
  /** finger number if the lesson gives one */
  finger?: number;
  hand: Hand;
  word?: string;
}

/** Turn lesson steps into timed notes. Position steps are skipped; chord steps become simultaneous notes. */
export function schedule(steps: LessonStep[], bpm: number): { notes: BeatNote[]; totalMs: number; beatMs: number } {
  const beatMs = 60000 / bpm;
  const notes: BeatNote[] = [];
  let beat = 0;
  let end = 0;
  for (const s of steps) {
    if (s.kind === 'position') continue;
    const start = s.at ?? beat;
    const len = s.beats ?? 1;
    const tune = s.hands ? Math.max(0, s.hands.lastIndexOf('R')) : s.pitches.length - 1; // the word belongs to the tune, not to the chord under it
    s.pitches.forEach((pitch, i) => {
      const l = s.lens?.[i] ?? len;
      notes.push({ pitch, at: start * beatMs, beats: l, finger: s.finger?.[i] || undefined, hand: s.hands?.[i] ?? 'R', word: i === tune ? s.word : undefined });
      end = Math.max(end, start + l);
    });
    beat = start + len;
    end = Math.max(end, beat);
  }
  return { notes, totalMs: end * beatMs, beatMs };
}

/** The metronome for a time signature: one click in quarter notes, clicks in a bar, and clicks to count in. */
export function pulse([top, bottom]: [number, number] = [4, 4]): { click: number; perBar: number; countIn: number } {
  const compound = bottom >= 8 && top > 3 && top % 3 === 0; // 6/8 is felt in two, not in six
  const perBar = compound ? top / 3 : top;
  return { click: (4 / bottom) * (compound ? 3 : 1), perBar, countIn: perBar < 3 ? perBar * Math.ceil(4 / perBar) : perBar };
}

export type Judge = 'early' | 'good' | 'late';

export type BeatFeed =
  | { kind: 'hit'; index: number; deltaMs: number; judge: Judge }
  | { kind: 'extra'; pitch: number; /** the right key, but at the wrong moment or twice */ due: boolean }
  | { kind: 'outside' };

export interface BeatStats {
  total: number;
  hits: number;
  missed: number;
  extra: number;
  /** mean absolute timing error of the hits, ms */
  meanErrorMs: number;
  accuracy: number;
  stars: number;
  /** what to work on next, when it cost stars: only the right keys, or the right moment */
  weak?: 'keys' | 'time';
}

/**
 * Keep-the-beat scoring. Each played note is matched to the closest unplayed note of the same pitch
 * inside +-windowMs of its time; a hit within goodMs is "good", otherwise early or late.
 * Missing notes and extra notes never stop the song, and finishing always earns a star.
 * Pressing every key hits every note too, so extra presses close the way to the upper stars.
 * Presses before the first note and after the last one do not count.
 */
export class BeatSession {
  private matched: (null | { deltaMs: number })[];
  private readonly times: number[];
  extra = 0;
  private wrongKeys = 0;

  constructor(
    readonly notes: BeatNote[],
    readonly windowMs: number,
    readonly goodMs = windowMs / 2,
  ) {
    this.matched = notes.map(() => null);
    this.times = [...new Set(notes.map((n) => n.at))].sort((a, b) => a - b);
  }

  /** Is this the key of the note that is due, or of the one before or after it that is still open? */
  private isDue(pitch: number, tMs: number): boolean {
    const now = this.times.reduce((best, t, i) => (Math.abs(t - tMs) < Math.abs(this.times[best] - tMs) ? i : best), 0);
    const near = [this.times[now - 1], this.times[now + 1]];
    return this.notes.some((n, i) => n.pitch === pitch && (n.at === this.times[now] || (!this.matched[i] && near.includes(n.at))));
  }

  /** `tMs` is the time of the key press measured from the first beat of the piece. */
  feed(pitch: number, tMs: number): BeatFeed {
    let best = -1;
    let bestAbs = Infinity;
    this.notes.forEach((n, i) => {
      if (this.matched[i] || n.pitch !== pitch) return;
      const d = Math.abs(tMs - n.at);
      if (d <= this.windowMs && d < bestAbs) {
        best = i;
        bestAbs = d;
      }
    });
    if (best < 0) {
      if (!this.notes.length || tMs < this.notes[0].at - this.windowMs || tMs > this.notes.at(-1)!.at + this.windowMs) return { kind: 'outside' };
      const due = this.isDue(pitch, tMs);
      this.extra++;
      if (!due) this.wrongKeys++;
      return { kind: 'extra', pitch, due };
    }
    const deltaMs = tMs - this.notes[best].at;
    this.matched[best] = { deltaMs };
    const judge: Judge = Math.abs(deltaMs) <= this.goodMs ? 'good' : deltaMs < 0 ? 'early' : 'late';
    return { kind: 'hit', index: best, deltaMs, judge };
  }

  isMatched(i: number): boolean {
    return this.matched[i] !== null;
  }

  /** Indices of notes whose window has passed without a hit. */
  missedBy(tMs: number): number[] {
    const out: number[] = [];
    this.notes.forEach((n, i) => {
      if (!this.matched[i] && tMs > n.at + this.windowMs) out.push(i);
    });
    return out;
  }

  stats(): BeatStats {
    const total = this.notes.length;
    const hits = this.matched.filter(Boolean).length;
    const errs = this.matched.filter((m): m is { deltaMs: number } => m !== null).map((m) => Math.abs(m.deltaMs));
    const accuracy = total === 0 ? 1 : hits / total;
    const inTime = accuracy >= 0.85 ? 3 : accuracy >= 0.6 ? 2 : 1;
    const clean = this.extra <= total / 4 ? 3 : this.extra <= total ? 2 : 1;
    const missed = total - hits;
    return {
      total,
      hits,
      missed,
      extra: this.extra,
      meanErrorMs: errs.length ? errs.reduce((a, b) => a + b, 0) / errs.length : 0,
      accuracy,
      stars: Math.min(inTime, clean),
      weak: clean === 3 && inTime > 1 ? undefined : this.wrongKeys >= Math.max(1, missed, this.extra - this.wrongKeys) ? 'keys' : 'time',
    };
  }
}

/** Timing window by reading level: younger children get a wider window. */
export const windowFor = (mode: 'pre' | 'early' | 'standard'): number => (mode === 'pre' ? 400 : mode === 'early' ? 300 : 220);
