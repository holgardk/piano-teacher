import { describe, expect, it } from 'vitest';
import { blackNotes, type Card, CARDS, cardStates, type CardStates, deckFor, noteId, NoteRound, ROUND } from '../shared/notes';
import { LINES, staffPos } from '../shared/staff';
import { isBlack } from '../shared/types';

const WRITTEN = deckFor('early');
const BY_EAR = deckFor('pre');
const day = (n: number) => `2026-03-${String(n).padStart(2, '0')}`;
/** Random numbers that are the same every time. */
const dice = (seed = 1) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const newRound = (deck = WRITTEN, states: CardStates = {}, today = 1, seed = 1) => new NoteRound(deck, states, day(today), dice(seed));
const keysOf = ([from, to]: [number, number]) => Array.from({ length: to - from + 1 }, (_, i) => from + i).filter((p) => !isBlack(p));
const rightKey = ({ question: { card, heard }, range }: NoteRound) => keysOf(range).find((p) => card.fits(p, heard) && !(card.relative && p === heard[0]))!;
const wrongKey = ({ question: { card, heard }, range }: NoteRound) => keysOf(range).find((p) => !card.fits(p, heard) && p !== heard[0])!;

/** Plays a round to the end; `knows` says which cards the child gets right at once. Returns what came, in order. */
function play(round: NoteRound, knows: (card: Card) => boolean = () => true): string[] {
  const came: string[] = [];
  do {
    const { card, intro } = round.question;
    came.push(intro ? `new ${card.id}` : card.id);
    if (!intro && !knows(card)) expect(round.press(wrongKey(round))).toBe('wrong');
    expect(round.press(rightKey(round))).toBe('right');
  } while (round.next());
  return came;
}
const known = (states: CardStates) => Object.keys(states).filter((id) => states[id].known);
const answers = (card: string, ...days: (number | [day: number, ok: boolean])[]) =>
  days.map((d) => (typeof d === 'number' ? { card, ok: true, day: day(d) } : { card, ok: d[1], day: day(d[0]) }));

describe('the cards of the note game', () => {
  it('have an id of their own, and none of them ever gets lost', () => {
    expect(CARDS.size).toBe(WRITTEN.length + BY_EAR.length);
    // The children's answers are stored under these: new ones may be added, none may change or go away.
    expect(WRITTEN.map((c) => c.id)).toEqual(
      expect.arrayContaining([60, 62, 64, 65, 67, 69, 71, 72, 74, 76, 77, 79].map((p) => `treble.${p}`).concat([43, 45, 47, 48, 50, 52, 53, 55, 57, 59, 60, 62].map((p) => `bass.${p}`))),
    );
    expect(BY_EAR.map((c) => c.id)).toEqual(
      expect.arrayContaining(['ear.high', 'ear.low', 'key.star', 'ear.up', 'ear.down', 'key.0', 'key.2', 'key.4', 'key.5', 'key.7', 'key.9', 'key.11']),
    );
  });

  it('say where the note is on the staff, and call it by its name', () => {
    // from the little line below the staff up to the note above the little line on top
    const where = [
      'its own little line', 'just below the lines', 'lowest line', 'lowest space', /second line|clef curls around its line/, 'second space', 'middle line',
      'third space', /fourth line|line runs between the two dots/, 'highest space', 'highest line', 'on top of the lines', 'its own little line', 'on top of the little line',
    ];
    for (const { id, name, hint, note } of WRITTEN) {
      const { clef, pitch } = note!;
      expect(id).toBe(noteId(clef, pitch));
      expect(hint).toMatch(where[staffPos(pitch).step - LINES[clef][0] + 2]);
      expect(name).toBe(pitch === 60 ? 'Middle C' : 'C D EF G A B'[pitch % 12]);
    }
  });

  it('can all be answered on the keys that are on the screen, those by ear too', () => {
    for (const card of BY_EAR)
      for (let seed = 1; seed < 40; seed++) {
        const round = new NoteRound([card], {}, day(1), dice(seed));
        expect(round.range).toEqual([48, 72]);
        expect(card.fits(rightKey(round), round.question.heard)).toBe(true);
        expect(round.glow().length).toBeGreaterThan(0);
      }
  });
});

describe('knowing a card', () => {
  it('takes four right answers in a row on two days', () => {
    expect(cardStates(answers('treble.60', 1, 1, 1, 1, 1))['treble.60']).toEqual({ run: 5, days: 1, day: day(1), known: false });
    expect(known(cardStates(answers('treble.60', 1, 1, 2)))).toEqual([]);
    expect(known(cardStates(answers('treble.60', 1, 1, 1, 2)))).toEqual(['treble.60']);
    expect(known(cardStates(answers('treble.60', 1, 1, 1, [1, false], 2, 2, 2)))).toEqual([]);
  });

  it('is never taken away, but a missed card has to be learned again before it counts as sure', () => {
    const states = cardStates(answers('treble.60', 1, 1, 2, 2, [5, false]));
    expect(states['treble.60']).toEqual({ run: 0, days: 0, day: day(5), known: true });
  });
});

describe('the colors of the written notes', () => {
  const some = cardStates([...answers('treble.60', 1, 1, 2, 2), ...answers('bass.53', 1, 1), ...answers('key.star', 1, 1, 2, 2)]);

  it('fade out one note after the other', () => {
    const black = blackNotes('fade', some);
    expect([noteId('treble', 60), noteId('bass', 60), noteId('bass', 53), 'key.star'].map((id) => black.has(id))).toEqual([true, false, false, false]);
  });

  it('are gone from the rare notes too once every card is known', () => {
    const all = cardStates(WRITTEN.flatMap((c) => answers(c.id, 1, 1, 2, 2)));
    expect(blackNotes('fade', all).has(noteId('treble', 96))).toBe(true);
    delete all['bass.43'];
    expect(blackNotes('fade', all).has(noteId('treble', 96))).toBe(false);
  });

  it('can stay or be off from the start', () => {
    expect(blackNotes('color', some).has('treble.60')).toBe(false);
    expect(blackNotes('black', {}).has('treble.60')).toBe(true);
  });
});

describe('NoteRound', () => {
  it('starts with two new notes, asks them, and only then brings the third', () => {
    const round = newRound();
    expect(round.range).toEqual([48, 72]);
    expect(play(round).slice(0, 5)).toEqual(['new treble.60', 'new treble.67', 'treble.60', 'treble.67', 'new bass.53']);
    expect(round.answers).toHaveLength(ROUND);
  });

  it('shows the key of a new card and counts it only when it is asked', () => {
    const round = newRound();
    expect([round.question.intro, round.glow()]).toEqual([true, [60]]);
    expect(round.press(62)).toBe('wrong');
    expect(round.press(60)).toBe('right');
    expect(round.press(60)).toBe('ignored');
    expect(round.glow()).toEqual([]);
    expect(round.answers).toEqual([]);
  });

  it('does not show the key of a question, but helps after a wrong key or a long pause, and then it does not count as known', () => {
    const round = newRound();
    for (const p of [60, 67]) {
      round.press(p);
      round.next();
    }
    expect([round.question.card.id, round.question.intro, round.glow()]).toEqual(['treble.60', false, []]);
    round.press(59);
    expect(round.glow()).toEqual([60]);
    round.press(60);
    round.next();
    expect(round.question.card.id).toBe('treble.67');
    round.help();
    expect(round.glow()).toEqual([67]);
    round.press(67);
    expect(round.answers).toEqual([{ card: 'treble.60', ok: false }, { card: 'treble.67', ok: false }]);
    expect(round.states['treble.60']).toEqual({ run: 0, days: 0, day: day(1), known: false });
  });

  it('asks a missed card again after two others', () => {
    for (let seed = 1; seed < 40; seed++) {
      const came = play(newRound(WRITTEN, {}, 1, seed), (c) => c.id !== 'treble.67');
      const at = came.flatMap((id, i) => (id === 'treble.67' ? [i] : []));
      expect(at.length).toBeGreaterThan(2);
      for (let i = 1; i < at.length; i++) expect(at[i] - at[i - 1]).toBeGreaterThanOrEqual(3);
      expect(at[1] - at[0]).toBe(3);
    }
  });

  it('never asks the same card twice in a row and never has more than three unknown ones going', () => {
    for (const deck of [WRITTEN, BY_EAR])
      for (let seed = 1; seed < 40; seed++) {
        let states: CardStates = {};
        for (let d = 1; d < 12; d++) {
          const round = newRound(deck, states, d, seed * 100 + d);
          const came = play(round, (c) => (c.id.length * 7 + seed + d) % 3 !== 0).map((id) => id.replace('new ', ''));
          for (let i = 1; i < came.length; i++) expect(came[i]).not.toBe(came[i - 1]);
          states = round.states;
          expect(Object.values(states).filter((s) => !s.known).length).toBeLessThanOrEqual(3);
        }
      }
  });

  it('goes on to the next cards while the older ones keep coming back', () => {
    for (const [deck, most] of [[WRITTEN, 18], [BY_EAR, 10]] as const) {
      let states: CardStates = {};
      let days = 0;
      const lastDay: Record<string, number> = {};
      while (known(states).length < deck.length && days < 28) {
        days++;
        const round = newRound(deck, states, days, days);
        for (const id of play(round)) lastDay[id.replace('new ', '')] = days;
        states = round.states;
      }
      expect(known(states)).toHaveLength(deck.length);
      expect(days).toBeLessThanOrEqual(most);
      expect(Math.min(...Object.values(lastDay))).toBeGreaterThan(days - 8); // a week without a card is the most
      expect(newRound(deck, states, days).question.intro).toBe(false); // it can still be played
    }
  });

  it('lets a child start on the glowing key when a tune goes up or down', () => {
    const up = BY_EAR.find((c) => c.id === 'ear.up')!;
    const old = { run: 1, days: 1, day: day(1), known: false };
    const round = new NoteRound([up], { [up.id]: old }, day(2), dice(3));
    const [from] = round.question.heard;
    expect(round.glow()).toEqual([from]);
    expect(round.press(from)).toBe('start');
    expect(round.glow()).toEqual([]);
    expect(round.press(from + 2)).toBe('right');
    expect(round.answers).toEqual([{ card: 'ear.up', ok: true }]);
  });

  it('has all keys on the screen that can come up', () => {
    const states = cardStates(WRITTEN.slice(0, 20).flatMap((c) => answers(c.id, 1, 1, 2, 2)));
    expect(newRound(WRITTEN, states).range).toEqual([36, 83]);
  });
});
