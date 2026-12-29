/** Staff geometry. A "step" counts letter names upward: C4 = 28, E4 = 30 (bottom treble line), F5 = 38 (top treble line). */

const LETTER = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6]; // pitch class -> C D E F G A B; sharps sit on the letter below
const SHARP = [false, true, false, true, false, false, true, false, true, false, true, false];

export type Clef = 'treble' | 'bass';
/** The steps of the five lines, bottom to top. */
export const LINES: Record<Clef, number[]> = { treble: [30, 32, 34, 36, 38], bass: [18, 20, 22, 24, 26] };

export function staffPos(pitch: number): { step: number; sharp: boolean } {
  const pc = ((pitch % 12) + 12) % 12;
  return { step: (Math.floor(pitch / 12) - 1) * 7 + LETTER[pc], sharp: SHARP[pc] };
}

/** Where a note is written and with which accidental. Without `alter` a black key is written as a sharp. */
export function spell(pitch: number, alter?: number): { step: number; alter: number } {
  if (alter !== undefined) {
    const natural = staffPos(pitch - alter);
    if (!natural.sharp) return { step: natural.step, alter };
  }
  const p = staffPos(pitch);
  return { step: p.step, alter: p.sharp ? 1 : 0 };
}

/** Steps that need a short line through the note: below the staff, or above it. */
export function ledgerSteps(step: number, clef: Clef = 'treble'): number[] {
  const out: number[] = [];
  for (let s = LINES[clef][0] - 2; s >= step; s -= 2) out.push(s);
  for (let s = LINES[clef][4] + 2; s <= step; s += 2) out.push(s);
  return out;
}
