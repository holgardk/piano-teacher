import { describe, expect, it } from 'vitest';
import { allClimbed, BEAT_MS, climbs, type Climbs, COPY_ROUND, CopyRound, type CopyStep, isCopy, type Ladder, LADDERS, STEPS } from '../shared/copycat';
import { CARDS } from '../shared/notes';

/** Random numbers that are the same every time. */
const dice = (seed = 1) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const at = (tap: number, tune = 0): Climbs => ({ tap: { done: tap, run: 0 }, tune: { done: tune, run: 0 } });
const sum = (all: number[]) => all.reduce((a, b) => a + b, 0);

/** When a child would press for this rhythm: at another speed, and every gap a little too short or too long. */
function taps(beats: number[], speed = 1, uneven = 0, random = dice()): number[] {
  let t = 5000;
  return beats.map((_, i) => (i === 0 ? t : (t += (beats[i - 1] * BEAT_MS * (1 + uneven * (2 * random() - 1))) / speed)));
}
const TAPS = LADDERS.tap.flatMap((s) => s.patterns);
const longest = (s: CopyStep) => Math.max(...s.patterns.map((p) => p.length));

/** Copies what the app plays. */
function copyIt(round: CopyRound): void {
  const { step, pitches, beats } = round.copy;
  if (step.ladder === 'tap') {
    for (const t of taps(beats)) expect(round.press(60, t)).toBe('next');
    expect(round.pause()).toBe('right');
  } else for (const [i, p] of pitches.entries()) expect(round.press(p, 0)).toBe(i < pitches.length - 1 ? 'next' : 'right');
}
/** Gets it wrong first: a tap too few, or a wrong key. */
function missIt(round: CopyRound): void {
  const { step, pitches, beats } = round.copy;
  if (step.ladder === 'tap') {
    for (const t of taps(beats).slice(1)) round.press(60, t);
    expect(round.pause()).toBe('again');
    round.restart();
  } else expect(round.press(pitches[0] + 1, 0)).toBe('wrong');
  copyIt(round);
}
/** Plays a round to the end; `can` says what the child gets right at once. Returns which steps came, in order. */
function play(round: CopyRound, can: (step: CopyStep) => boolean = () => true): string[] {
  const came: string[] = [];
  do {
    came.push(round.copy.step.id);
    (can(round.copy.step) ? copyIt : missIt)(round);
  } while (round.next());
  return came;
}

describe('the ladders of the copycat game', () => {
  it('have steps with an id of their own, and none of them ever gets lost', () => {
    // The children's answers are stored under these: new ones may be added at the end, none may change or go away.
    expect([...STEPS.keys()]).toEqual(['tap.1', 'tap.2', 'tap.3', 'tap.4', 'tune.1', 'tune.2', 'tune.3', 'tune.4', 'tune.5', 'tune.6']);
    expect([...STEPS.keys()].filter((id) => CARDS.has(id))).toEqual([]);
  });

  it('have rhythms with nothing but half beats, beats and long notes, in two halves of the same length', () => {
    for (const beats of TAPS) {
      const length = sum(beats);
      expect([4, 8]).toContain(length);
      expect(beats.every((b) => [0.5, 1, 2].includes(b))).toBe(true);
      expect(beats.map((_, i) => sum(beats.slice(0, i)))).toContain(length / 2);
      expect(beats.at(-1)).toBeGreaterThanOrEqual(1); // a quick last note would sound as if something was missing
    }
    expect(new Set(TAPS.map(String)).size).toBe(TAPS.length);
  });

  it('get longer and quicker from step to step', () => {
    expect(LADDERS.tap.map(longest)).toEqual([4, 5, 6, 8]);
    expect(LADDERS.tap.map((s) => Math.max(...s.patterns.map((p) => p.filter((b) => b === 0.5).length)))).toEqual([0, 2, 4, 4]);
    expect(LADDERS.tune.map(longest)).toEqual([3, 3, 4, 4, 5, 5]);
    expect(LADDERS.tune.every((s) => s.patterns.length >= 8)).toBe(true);
  });

  it('have tunes that stay under the hand, move by one key and later jump over one, and come home', () => {
    LADDERS.tune.forEach((step, i) => {
      for (const tune of step.patterns) {
        const moves = tune.slice(1).map((key, j) => Math.abs(key - tune[j]));
        expect(tune).toHaveLength(longest(step));
        expect(tune.every((key) => key >= 0 && key <= 4)).toBe(true);
        expect(Math.max(...moves)).toBe(i % 2 === 0 ? 1 : 2);
        expect([tune[0] % 2, tune.at(-1)! % 2]).toEqual([0, 0]);
        expect(new Set(tune).size).toBeGreaterThan(1);
      }
    });
  });
});

describe('copying a rhythm', () => {
  it('may be slower or faster, and does not have to be exact', () => {
    for (const beats of TAPS)
      for (const speed of [0.6, 1, 1.7])
        for (let seed = 1; seed < 30; seed++) expect(isCopy(taps(beats, speed, 0.12, dice(seed)), beats)).toBe(true);
  });

  it('needs every tap, and not one more', () => {
    for (const beats of TAPS) {
      expect(isCopy(taps([...beats, 1]), beats)).toBe(false);
      expect(isCopy(taps(beats).slice(1), beats)).toBe(false);
      expect(isCopy(taps(beats).slice(0, -1), beats)).toBe(false);
    }
  });

  it('is not the same as so many even taps, and one rhythm is never taken for another', () => {
    // how long the last note is held does not count, and neither does the speed
    const shape = (beats: number[]) => String(beats.slice(0, -1).map((b) => b / beats[0]));
    for (const beats of TAPS)
      for (const other of [...TAPS, beats.map(() => 1)]) {
        const same = shape(other) === shape(beats);
        expect(isCopy(taps(other), beats), `${other} for ${beats}`).toBe(same);
        if (!same) for (let seed = 1; seed < 20; seed++) expect(isCopy(taps(other, 1.2, 0.08, dice(seed)), beats), `${other} for ${beats}`).toBe(false);
      }
  });

  it('is over when no tap comes any more, a little later than one too many would', () => {
    const round = new CopyRound(at(0), dice());
    const { beats } = round.copy;
    expect(round.wait()).toBe(8000); // thinking
    for (const [i, t] of taps(beats, 0.5).entries()) {
      round.press(60, t);
      expect(round.wait()).toBeCloseTo(i < beats.length - 1 ? 2500 : 1.3 * 2 * BEAT_MS);
    }
    round.press(60, 9e5);
    expect(round.pause()).toBe('again');
    expect(round.helped).toBe(true);
  });

  it('can be done on any key, and two keys together are one tap', () => {
    const round = new CopyRound(at(0), dice());
    for (const t of taps(round.copy.beats)) {
      expect(round.press(48, t)).toBe('next');
      expect(round.press(55, t + 30)).toBe('ignored');
    }
    expect(round.pause()).toBe('right');
    expect(round.answers).toEqual([{ card: 'tap.1', ok: true }]);
  });

  it('goes on with another one after three tries', () => {
    const round = new CopyRound(at(0), dice());
    const first = round.copy;
    for (const feed of ['again', 'again', 'enough']) {
      expect(round.over).toBe(false);
      round.press(60, 0);
      expect(round.pause()).toBe(feed);
      round.restart();
    }
    expect(round.press(60, 1)).toBe('ignored');
    expect(round.answers).toEqual([{ card: 'tap.1', ok: false }]);
    expect(round.next()).toBe(true);
    expect(round.copy).not.toBe(first);
    expect([round.helped, round.over, round.played, round.glow()]).toEqual([false, false, 0, 0]);
  });
});

describe('copying a tune', () => {
  /** A round that has come to its tunes. */
  const tunes = (tune = 0, seed = 1) => {
    const round = new CopyRound(at(0, tune), dice(seed));
    while (round.copy.step.ladder === 'tap') copyIt(round), round.next();
    return round;
  };

  it('shows the first key and the finger for it, then the child is on its own', () => {
    const round = tunes();
    const { pitches, fingers } = round.copy;
    expect(round.glow()).toBe(0);
    expect(round.press(pitches[0], 0)).toBe('next');
    expect([round.glow(), round.played]).toEqual([undefined, 1]);
    // right hand: thumb on middle C; the left hand's little finger is an octave lower
    expect(pitches.map((p) => 'C D EF G'[p - 60])).toEqual(fingers.map((f) => ' CDEFG'[f]));
    copyIt2(round);
    round.next();
    expect(round.copy.pitches.map((p) => 'C D EF G'[p - 48])).toEqual(round.copy.fingers.map((f) => ' GFEDC'[f]));
  });
  const copyIt2 = (round: CopyRound) => round.copy.pitches.slice(round.played).forEach((p) => round.press(p, 0));

  it('lets a child search, and shows the keys after the third wrong one', () => {
    const round = tunes();
    const [first, second] = round.copy.pitches;
    round.press(first, 0);
    const wrong = [48, 50, 52, 72].filter((p) => p !== second);
    expect(wrong.slice(0, 2).map((p) => round.press(p, 0))).toEqual(['wrong', 'wrong']);
    expect([round.played, round.glow()]).toEqual([1, undefined]); // a wrong key takes nothing away
    expect(round.press(wrong[2], 0)).toBe('again');
    round.restart();
    expect([round.played, round.glow()]).toEqual([0, 0]);
    round.press(first, 0);
    expect(round.glow()).toBe(1);
    expect(wrong.map((p) => round.press(p, 0))).toEqual(wrong.map(() => 'wrong'));
    copyIt2(round);
    expect(round.answers.at(-1)).toEqual({ card: 'tune.1', ok: false });
  });

  it('counts as right at once when the child only wanted to hear it again', () => {
    const round = tunes();
    expect(round.pause()).toBe('again');
    expect(round.helped).toBe(false);
    round.restart();
    copyIt(round);
    expect(round.answers.at(-1)).toEqual({ card: 'tune.1', ok: true });
  });

  it('shows the keys after a second long pause, and then waits', () => {
    const round = tunes();
    expect([round.pause(), round.pause()]).toEqual(['again', 'again']);
    expect(round.helped).toBe(true);
    expect(round.pause()).toBe('ignored');
    copyIt(round);
    expect(round.answers.at(-1)!.ok).toBe(false);
  });
});

describe('one round of the copycat game', () => {
  it('has four rhythms and then four tunes, the first of them easy', () => {
    expect(play(new CopyRound(at(0), dice()))).toEqual(['tap.1', 'tap.1', 'tap.1', 'tap.2', 'tune.1', 'tune.1', 'tune.1', 'tune.2']);
    expect(play(new CopyRound(at(2, 3), dice()))).toEqual(['tap.2', 'tap.3', 'tap.3', 'tap.3', 'tune.3', 'tune.4', 'tune.4', 'tune.4']);
    expect(COPY_ROUND).toBe(8);
  });

  it('goes one step down after a miss, and up again', () => {
    const missed = play(new CopyRound(at(2, 3), dice()), (step) => step.id !== 'tap.3' && step.id !== 'tune.4');
    expect(missed).toEqual(['tap.2', 'tap.3', 'tap.2', 'tap.3', 'tune.3', 'tune.4', 'tune.3', 'tune.4']);
  });

  it('goes on with the highest steps when the child has climbed everything', () => {
    const top = at(LADDERS.tap.length, LADDERS.tune.length);
    expect([allClimbed(top), allClimbed(at(4, 5)), allClimbed(at(3, 6))]).toEqual([true, false, false]);
    expect(play(new CopyRound(top, dice()))).toEqual(['tap.3', 'tap.4', 'tap.4', 'tap.4', 'tune.5', 'tune.6', 'tune.6', 'tune.6']);
  });

  it('never has the same one twice in a row, and the hands take turns in the tunes', () => {
    for (let seed = 1; seed < 60; seed++) {
      const round = new CopyRound(at(seed % 5, seed % 7), dice(seed));
      const copies = [round.copy];
      while ((copyIt(round), round.next())) copies.push(round.copy);
      copies.slice(1).forEach((c, i) => expect([c.pitches, c.beats]).not.toEqual([copies[i].pitches, copies[i].beats]));
      expect(copies.map((c) => (c.step.ladder === 'tap' ? 'any' : c.pitches[0] >= 60 ? 'R' : 'L'))).toEqual(['any', 'any', 'any', 'any', 'R', 'L', 'R', 'L']);
    }
  });
});

describe('climbing', () => {
  const given = (card: string, ...ok: number[]) => ok.map((n) => ({ card, ok: n === 1 }));

  it('takes three right at once in a row, and no step is ever taken away', () => {
    expect(climbs([])).toEqual(at(0));
    expect(climbs(given('tap.1', 1, 1, 0, 1, 1)).tap).toEqual({ done: 0, run: 2 });
    expect(climbs(given('tap.1', 0, 1, 1, 1)).tap).toEqual({ done: 1, run: 0 });
    expect(climbs([...given('tap.1', 1, 1, 1), ...given('tap.2', 0, 0, 0), ...given('tap.1', 0, 0)]).tap).toEqual({ done: 1, run: 0 });
  });

  it('does not count the easier ones in between, and each ladder is climbed on its own', () => {
    const answers = [...given('tune.1', 1, 1, 1), ...given('tune.2', 1, 1), ...given('tune.1', 0), ...given('tap.1', 0), ...given('tune.2', 1)];
    expect(climbs(answers)).toEqual(at(0, 2));
    expect(climbs(given('treble.60', 1, 1, 1))).toEqual(at(0));
  });

  it('comes out the same in the round and from the stored answers', () => {
    const all: { card: string; ok: boolean }[] = [];
    let state = climbs([]);
    const random = dice(7);
    for (let i = 0; i < 40; i++) {
      const round = new CopyRound(state, random);
      play(round, () => random() < 0.8);
      all.push(...round.answers);
      state = climbs(all);
      expect(round.climbs).toEqual(state);
    }
    expect(allClimbed(state)).toBe(true);
  });

  /** How many rounds until everything is climbed, for a child who gets so many right at once? */
  const rounds = (skill: number, kind: Ladder, random: () => number) => {
    let state = climbs([]);
    for (let n = 1; ; n++) {
      const round = new CopyRound(state, random);
      play(round, () => random() < skill);
      state = round.climbs;
      if (state[kind].done >= LADDERS[kind].length || n === 500) return n;
    }
  };

  it('takes several rounds even without a mistake, and nobody gets stuck who is right half the time', () => {
    expect(rounds(1, 'tap', dice())).toBeGreaterThanOrEqual(3);
    expect(rounds(1, 'tune', dice())).toBeGreaterThanOrEqual(4);
    for (let seed = 1; seed < 20; seed++) for (const kind of ['tap', 'tune'] as const) expect(rounds(0.5, kind, dice(seed))).toBeLessThan(200);
  });
});
