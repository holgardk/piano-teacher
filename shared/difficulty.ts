import { staffPos } from './staff';
import { isBlack, type Hand, type Song, type SongNote } from './types';

/** What makes a piece hard, measured per hand; `newness`, `variety` and `reach` are the two hands added up. */
export interface DifficultyFeatures {
  /** how much there is to learn: low for a tune that repeats itself, high for one that never does */
  newness: number;
  /** how many different keys are used, and how evenly (bits) */
  variety: number;
  /** how far the hands travel, in octaves */
  reach: number;
  /** note starts per second in the busier hand, at the written tempo */
  pace: number;
  /** the hands sound at the same time somewhere */
  together: boolean;
  /** no hand ever leaves five white keys in a row */
  stays: boolean;
}

/** In how many new pieces a sequence comes when everything heard before can be used again (Lempel-Ziv complexity). */
function newPieces(seq: string[]): number {
  if (seq.length === 0) return 1;
  const ids = new Map<string, number>();
  const q = seq.map((s) => ids.get(s) ?? ids.set(s, ids.size).get(s)!);
  let [count, done, from, len, longest] = [1, 1, 0, 1, 1];
  while (done + len < q.length) {
    if (q[from + len - 1] === q[done + len - 1]) {
      len++;
      continue;
    }
    longest = Math.max(longest, len);
    from++;
    len = 1;
    if (from === done) {
      count++;
      done += longest;
      from = 0;
      longest = 1;
    }
  }
  return len > 1 ? count + 1 : count;
}

function entropy(list: number[]): number {
  const seen = new Map<number, number>();
  for (const x of list) seen.set(x, (seen.get(x) ?? 0) + 1);
  return [...seen.values()].reduce((sum, c) => sum - (c / list.length) * Math.log2(c / list.length), 0);
}

function measure(notes: SongNote[], bpm: number) {
  if (notes.length === 0) return { newness: 0, variety: 0, reach: 0, pace: 0, stays: true };
  const chords = new Map<number, number[]>();
  for (const n of [...notes].sort((a, b) => a.at - b.at || a.pitch - b.pitch)) {
    const k = Math.round(n.at * 1000);
    (chords.get(k) ?? chords.set(k, []).get(k)!).push(n.pitch);
  }
  const starts = [...chords.keys()];
  const pitches = notes.map((n) => n.pitch);
  const [low, high] = pitches.reduce(([a, b], p) => [Math.min(a, p), Math.max(b, p)], [Infinity, -Infinity]);
  const seconds = ((starts.at(-1)! - starts[0]) / 1000) * (60 / bpm);
  return {
    newness: Math.log2(newPieces([...chords.values()].map(String))),
    variety: entropy(pitches),
    reach: (high - low) / 12,
    pace: seconds > 0 ? (starts.length - 1) / seconds : 0,
    stays: !pitches.some(isBlack) && staffPos(high).step - staffPos(low).step <= 4,
  };
}

function playTogether(notes: SongNote[]): boolean {
  const until: Record<Hand, number> = { R: 0, L: 0 };
  return [...notes].sort((a, b) => a.at - b.at).some((n) => {
    until[n.hand] = Math.max(until[n.hand], n.at + n.beats);
    return n.at < until[n.hand === 'R' ? 'L' : 'R'] - 1e-6;
  });
}

export function features({ notes, bpm }: Pick<Song, 'notes' | 'bpm'>): DifficultyFeatures {
  const [r, l] = (['R', 'L'] as const).map((hand) => measure(notes.filter((n) => n.hand === hand), bpm));
  return {
    newness: r.newness + l.newness,
    variety: r.variety + l.variety,
    reach: r.reach + l.reach,
    pace: Math.max(r.pace, l.pace),
    together: playTogether(notes),
    stays: r.stays && l.stays,
  };
}

/** A grade from the Henle catalogue (1 easy to 9 very difficult) on our scale, which has room for beginners below it. */
export const levelOfHenle = (grade: number): number => Math.min(10, Math.max(1, Math.round(2.8 + 0.8 * grade)));

/**
 * The Henle grade a piece would get. The weights are fitted to 660 piano pieces that have one (measurements from the
 * RubricNet dataset, Ramoneda et al. 2024). For pieces it has not seen, the estimate is within one grade five times
 * out of six. Goes below 1 for beginners' pieces, so it also tells which of two easy songs is the easier one.
 */
export const henleGrade = (f: DifficultyFeatures): number =>
  0.232 * f.newness + 0.655 * f.variety + 0.217 * f.reach + 0.37 * Math.log2(Math.min(16, Math.max(0.25, f.pace))) - 5.44;

/**
 * 1 (first songs) to 10 (master). Henle starts where a second-year pupil is, so the first levels follow the order
 * children learn in: one hand that stays in place, one hand that moves, both hands together.
 */
export function estimateLevel(song: Pick<Song, 'notes' | 'bpm'>): number {
  const f = features(song);
  return Math.max(f.together ? 3 : f.stays ? 1 : 2, levelOfHenle(henleGrade(f)));
}
