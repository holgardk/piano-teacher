// The note game: which key belongs to a written note. Children who do not read yet learn high and low, up and down, and the names of the keys.
import type { Clef } from './staff';
import { isBlack, type NoteColors, type ReadingMode } from './types';

/** One thing to learn. */
export interface Card {
  /** Never change one: the children's answers are stored under it. */
  id: string;
  /** What the voice calls it when it was found. */
  name: string;
  /** How to find it: said when the card is new or was missed. */
  hint: string;
  /** The written note: its staff and its key. Cards without one are for children who do not read yet. */
  note?: { clef: Clef; pitch: number };
  /** What the voice asks on those cards, and their picture or letter. */
  ask?: string;
  icon?: string;
  /** By ear there are two answers: the pictures for the low and the high side of the keyboard. */
  sides?: [low: string, high: string];
  /** What the app plays first. */
  hear?: (random: () => number) => number[];
  /** The answer is higher or lower than the first note it plays: that key glows and may be played first. */
  relative?: boolean;
  /** Is this a right key? `heard` is what the app played. */
  fits: (pitch: number, heard: number[]) => boolean;
}

/** The id of a written note: its staff and the white key of its line or space. A sharp or a flat does not change it. */
export const noteId = (clef: Clef, pitch: number): string => `${clef}.${pitch}`;

const written = (clef: Clef, pitch: number, name: string, where: string): Card => ({
  id: noteId(clef, pitch),
  name,
  hint: `This is ${name}. ${where}`,
  note: { clef, pitch },
  fits: (p) => p === pitch,
});

/** First three landmarks: middle C and the notes the two clefs point at. Then their neighbours, then further out. Nearly all notes of levels 1 to 3. */
const WRITTEN: Card[] = [
  written('treble', 60, 'Middle C', 'It has its own little line.'),
  written('treble', 67, 'G', 'The clef curls around its line.'),
  written('bass', 53, 'F', 'Its line runs between the two dots.'),
  written('treble', 62, 'D', 'It hangs just below the lines.'),
  written('treble', 65, 'F', 'It sits in the lowest space.'),
  written('treble', 64, 'E', 'The lowest line goes through it.'),
  written('bass', 55, 'G', 'It sits in the highest space.'),
  written('bass', 52, 'E', 'It sits in the third space.'),
  written('bass', 48, 'C', 'It sits in the second space.'),
  written('bass', 50, 'D', 'The middle line goes through it.'),
  written('treble', 69, 'A', 'It sits in the second space.'),
  written('treble', 71, 'B', 'The middle line goes through it.'),
  written('treble', 72, 'C', 'It sits in the third space.'),
  written('bass', 57, 'A', 'The highest line goes through it.'),
  written('bass', 59, 'B', 'It sits on top of the lines.'),
  written('bass', 60, 'Middle C', 'It has its own little line.'),
  written('treble', 74, 'D', 'The fourth line goes through it.'),
  written('bass', 62, 'D', 'It sits on top of the little line.'),
  written('treble', 76, 'E', 'It sits in the highest space.'),
  written('treble', 77, 'F', 'The highest line goes through it.'),
  written('treble', 79, 'G', 'It sits on top of the lines.'),
  written('bass', 47, 'B', 'The second line goes through it.'),
  written('bass', 45, 'A', 'It sits in the lowest space.'),
  written('bass', 43, 'G', 'The lowest line goes through it.'),
];

const STAR = 60; // middle C has the sticker with the star
const HIGH_OR_LOW = 'Was that high or low? Play one like it.';
const UP_OR_DOWN = 'Did that go up or down? Start on the glowing key and go the same way.';
const any = (pitches: number[], random: () => number): number => pitches[Math.floor(random() * pitches.length)];
const thrice = (pitch: number): number[] => [pitch, pitch, pitch];
/** From a key near the middle some way up (1) or down (-1). */
const slide = (way: 1 | -1) => (random: () => number): number[] => {
  const from = any([60, 62, 64, 65, 67], random);
  return [from, from + way * any([5, 7, 9, 12], random)];
};
const letter = (pitchClass: number, name: string, where: string): Card => ({
  id: `key.${pitchClass}`,
  name,
  icon: name,
  ask: `Can you find ${name}?`,
  hint: `${name} ${where}`,
  fits: (p) => p % 12 === pitchClass,
});

// Nothing lower than G2 is played: the small speakers of a tablet can hardly do it.
const BY_EAR: Card[] = [
  { id: 'ear.high', name: 'High!', icon: '🐦', sides: ['🐻', '🐦'], ask: HIGH_OR_LOW, hint: 'That is high, like a little bird. Play a glowing key.', hear: (r) => thrice(any([79, 81, 83, 84], r)), fits: (p) => p > STAR },
  { id: 'ear.low', name: 'Low!', icon: '🐻', sides: ['🐻', '🐦'], ask: HIGH_OR_LOW, hint: 'That is low, like a big bear. Play a glowing key.', hear: (r) => thrice(any([43, 45, 47, 48], r)), fits: (p) => p < STAR },
  { id: 'key.star', name: 'Middle C!', icon: '★', ask: 'Where is the star?', hint: 'This is Middle C. It has a star.', fits: (p) => p === STAR },
  { id: 'ear.up', name: 'Up!', icon: '⬆️', sides: ['⬇️', '⬆️'], relative: true, ask: UP_OR_DOWN, hint: 'That goes up. Play a glowing key.', hear: slide(1), fits: (p, [from]) => p > from },
  { id: 'ear.down', name: 'Down!', icon: '⬇️', sides: ['⬇️', '⬆️'], relative: true, ask: UP_OR_DOWN, hint: 'That goes down. Play a glowing key.', hear: slide(-1), fits: (p, [from]) => p < from },
  letter(0, 'C', 'sits just before the two black keys.'),
  letter(2, 'D', 'sits between the two black keys.'),
  letter(4, 'E', 'sits just after the two black keys.'),
  letter(5, 'F', 'sits just before the three black keys.'),
  letter(7, 'G', 'comes right after F.'),
  letter(9, 'A', 'comes right after G.'),
  letter(11, 'B', 'sits just after the three black keys.'),
];

/** What there is to learn, in this order. */
export const deckFor = (mode: ReadingMode): Card[] => (mode === 'pre' ? BY_EAR : WRITTEN);
export const CARDS = new Map([...WRITTEN, ...BY_EAR].map((c) => [c.id, c] as const));

/** `ok`: the first key was right, and it came without help. `day` is YYYY-MM-DD. */
export interface Answer {
  card: string;
  ok: boolean;
  day: string;
}
/** How well a card is known, worked out from all its answers. */
export interface CardState {
  /** right answers in a row */
  run: number;
  /** on how many days they were given */
  days: number;
  /** the day of the last answer */
  day: string;
  known: boolean;
}
export type CardStates = Record<string, CardState>;

/** A card is known after so many right answers in a row ... */
const RUN = 4;
/** ... on so many days: what is still there tomorrow was learned. It stays known, even when it is missed later. */
const DAYS = 2;

function after(s: CardState | undefined, { ok, day }: Omit<Answer, 'card'>): CardState {
  if (!ok) return { run: 0, days: 0, day, known: s?.known ?? false };
  const [run, days] = s && s.run > 0 ? [s.run + 1, s.days + (s.day === day ? 0 : 1)] : [1, 1];
  return { run, days, day, known: s?.known || (run >= RUN && days >= DAYS) };
}

/** From all answers of a child, oldest first. */
export function cardStates(answers: Answer[]): CardStates {
  const states: CardStates = {};
  for (const a of answers) if (CARDS.has(a.card)) states[a.card] = after(states[a.card], a);
  return states;
}

export type BlackNotes = Pick<ReadonlySet<string>, 'has'>;

/** The written notes that are drawn black: those the child knows, and once nothing is left to learn, all of them. */
export function blackNotes(colors: NoteColors, states: CardStates): BlackNotes {
  const known = WRITTEN.filter((c) => states[c.id]?.known).map((c) => c.id);
  if (colors === 'black' || (colors === 'fade' && known.length === WRITTEN.length)) return { has: () => true };
  return new Set(colors === 'fade' ? known : []);
}

/** Questions in one round: a minute or two. */
export const ROUND = 12;
/** So many cards are learned at the same time; when one is known, the next one joins. */
const AT_ONCE = 3;
/** A new card comes after so many questions about older ones, and not right before the end. */
const BEFORE_NEW = 2;
/** So many others come before a missed card is asked again. */
const BEFORE_AGAIN = 2;
/** This share of the questions is about cards that are known already. */
const KNOWN_SHARE = 1 / 3;

export interface Question {
  card: Card;
  /** The card is new: its key glows at once, and the answer does not count. */
  intro: boolean;
  /** What the app plays first. */
  heard: number[];
}

/** One round of the note game. */
export class NoteRound {
  readonly answers: Omit<Answer, 'day'>[] = [];
  /** How well the cards are known now, with the answers of this round. */
  readonly states: CardStates;
  /** The part of the keyboard with all keys of this round: at least an octave on both sides of middle C. */
  readonly range: [number, number];
  question: Question;
  /** The right keys glow: on a new card, after a wrong key or after a long pause. */
  helped = false;
  /** The right key was played; next() goes on. */
  found = false;
  /** The key to start on was played. */
  private started = false;
  /** The cards of this round so far, new ones too. */
  private readonly shown: string[] = [];
  private sinceNew = 0;

  constructor(
    private readonly deck: Card[],
    states: CardStates,
    private readonly today: string,
    private readonly random: () => number = Math.random,
  ) {
    this.states = { ...states };
    // A card needs two days, so no more than these can come up today.
    const coming = [...deck.filter((c) => states[c.id]?.known), ...deck.filter((c) => !states[c.id]?.known).slice(0, 2 * AT_ONCE)].flatMap((c) => c.note?.pitch ?? []);
    const [lo, hi] = [Math.min(STAR - 12, ...coming), Math.max(STAR + 12, ...coming)];
    this.range = [lo - (lo % 12), hi % 12 === 0 ? hi : hi + 11 - (hi % 12)];
    this.question = this.choose();
    this.helped = this.question.intro;
  }

  press(pitch: number): 'right' | 'wrong' | 'start' | 'ignored' {
    const { card, intro, heard } = this.question;
    if (this.found) return 'ignored';
    if (card.relative && pitch === heard[0]) {
      this.started = true;
      return 'start';
    }
    if (!card.fits(pitch, heard)) {
      this.helped = true;
      return 'wrong';
    }
    if (!intro) {
      const ok = !this.helped;
      this.answers.push({ card: card.id, ok });
      this.states[card.id] = after(this.states[card.id], { ok, day: this.today });
    }
    this.found = true;
    return 'right';
  }

  /** The child thinks for a long time. */
  help(): void {
    this.helped = true;
  }

  /** On to the next question; false when the round is over. */
  next(): boolean {
    if (this.answers.length >= ROUND) return false;
    this.question = this.choose();
    this.helped = this.question.intro;
    this.found = this.started = false;
    return true;
  }

  /** The keys that glow: the one to start on, or with help every right one. */
  glow(): number[] {
    const { card, heard } = this.question;
    if (this.found) return [];
    if (!this.helped) return card.relative && !this.started ? [heard[0]] : [];
    const [from, to] = this.range;
    return Array.from({ length: to - from + 1 }, (_, i) => from + i).filter((p) => !isBlack(p) && card.fits(p, heard));
  }

  private choose(): Question {
    const { deck, states, shown } = this;
    const last = (c: Card) => shown.lastIndexOf(c.id); // -1: not in this round yet
    const known = deck.filter((c) => states[c.id]?.known);
    const learning = deck.filter((c) => !states[c.id]?.known).slice(0, AT_ONCE);
    const begun = learning.filter((c) => c.id in states || last(c) >= 0);
    const fresh = learning.find((c) => !begun.includes(c));
    const missed = (c: Card) => last(c) >= 0 && states[c.id]?.run === 0;
    const again = [...begun, ...known].filter((c) => missed(c) && shown.length - 1 - last(c) >= BEFORE_AGAIN).sort((a, b) => last(a) - last(b))[0];
    if (again) return this.show(again);
    const calm = this.sinceNew >= BEFORE_NEW && this.answers.length + BEFORE_NEW < ROUND;
    if (fresh && (calm || begun.length + known.length < 2)) return this.show(fresh, true);

    const other = (c: Card) => c.id !== shown.at(-1); // never the same card twice in a row
    const ready = (cards: Card[]) => cards.filter((c) => other(c) && !missed(c));
    // Known cards: first those missed lately, then those that were not asked for the longest time.
    const sure = (c: Card) => Math.min(states[c.id].run, RUN);
    const old = ready(known).sort((a, b) => sure(a) - sure(b) || states[a.id].day.localeCompare(states[b.id].day) || last(a) - last(b))[0];
    const open = ready(begun);
    if (old && (open.length === 0 || this.random() < KNOWN_SHARE)) return this.show(old);
    // The less sure a card is, the more often it comes.
    const weight = (c: Card) => 1 / (1 + (states[c.id]?.run ?? 0));
    let at = this.random() * open.reduce((sum, c) => sum + weight(c), 0);
    return this.show(open.find((c) => (at -= weight(c)) <= 0) ?? begun.find(other) ?? deck[0]);
  }

  private show(card: Card, intro = false): Question {
    this.shown.push(card.id);
    this.sinceNew = intro ? 0 : this.sinceNew + 1;
    return { card, intro, heard: card.hear?.(this.random) ?? [] };
  }
}
