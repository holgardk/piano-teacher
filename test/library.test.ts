import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { handsIn, lessonIdFor, parseLessonId, partsFor, songToLesson, type HandChoice } from '../shared/songs';
import { credits, librarySongs, songFile } from '../tools/make-songs';
import { layoutScore } from '../web/src/score';

const songs = librarySongs();
const all = (what: (s: (typeof songs)[number]) => unknown) => songs.filter(what).map((s) => s.id);

describe('the library that ships with the app', () => {
  it('is written out in content/songs and CREDITS.md (run npm run songs after a change)', () => {
    expect(readdirSync('content/songs').sort()).toEqual(songs.map((s) => `${s.id}.json`).sort());
    for (const s of songs) expect(readFileSync(`content/songs/${s.id}.json`, 'utf8'), s.id).toBe(songFile(s));
    expect(readFileSync('CREDITS.md', 'utf8')).toBe(credits(songs));
  });

  it('has a name, a sign, a source and a level for every song, and nothing the importer worries about', () => {
    expect(new Set(songs.map((s) => s.id)).size).toBe(songs.length);
    expect(all((s) => parseLessonId(lessonIdFor(s.id, 'R', 0))?.songId !== s.id)).toEqual([]);
    expect(all((s) => !s.title || !s.composer || !s.icon || !/https?:/.test(s.license ?? ''))).toEqual([]);
    expect(all((s) => !(s.level >= 1 && s.level <= 10))).toEqual([]);
    expect(all((s) => s.warnings)).toEqual([]);
  });

  it('can be played: every hand and every part makes a lesson', () => {
    for (const s of songs) {
      const hands: HandChoice[] = handsIn(s) === 'RL' ? ['R', 'L', 'RL'] : ['R', 'L'];
      for (const hand of hands)
        for (const part of [0, ...partsFor(s, hand)]) {
          const { steps } = songToLesson(s, hand, part);
          expect(steps.length, `${s.id} ${hand} ${part}`).toBeGreaterThan(0);
          expect(steps.every((x) => x.pitches.every((p) => p >= 21 && p <= 108)), `${s.id} ${hand} ${part}`).toBe(true);
        }
    }
  });

  it('can be written down: every step has its notes on the staff, in order', () => {
    for (const s of songs)
      for (const hand of (handsIn(s) === 'RL' ? ['R', 'L', 'RL'] : ['R', 'L']) as HandChoice[]) {
        const { steps, timeSig } = songToLesson(s, hand, 0);
        const { columns, top, bottom } = layoutScore(steps, timeSig);
        const drawn = columns.filter((c) => c.step !== undefined);
        const faults = [
          new Set(drawn.map((c) => c.step)).size !== steps.length && 'a step is missing',
          drawn.some((c) => c.heads.length < steps[c.step!].pitches.length) && 'a note is missing',
          columns.some((c, i) => i > 0 && !(c.x > columns[i - 1].x)) && 'columns out of order',
          columns.some((c) => c.heads.some((h) => !(h.y >= top && h.y <= bottom))) && 'a note off the picture',
          /NaN|undefined|Infinity/.test(columns.map((c) => c.linePath + c.stemPath + c.beamPath + c.tiePath).join()) && 'a broken line',
        ].filter(Boolean);
        expect(faults, `${s.id} ${hand}`).toEqual([]);
      }
  });

  it('goes all the way from Beginner to Master', () => {
    expect([...new Set(songs.map((s) => s.level))].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it('has the same tune in a song with chords as in the one with single notes, and both hands stay in place where the tune does', () => {
    const tune = (id: string) => songs.find((s) => s.id === id)!.notes.filter((n) => n.hand === 'R');
    const withChords = all((s) => s.id.endsWith('-chords'));
    expect(withChords).toEqual(['aunt-rhody-chords', 'lightly-row-chords', 'london-bridge-chords']);
    for (const id of withChords) expect(tune(id), id).toEqual(tune(id.replace('chords', 'two-hands')));
    const fingers = (id: string) => new Set(songToLesson(songs.find((s) => s.id === id)!, 'RL', 0).steps.flatMap((s) => (s.finger ?? [0]).map((f, i) => `${s.hands?.[i]}${s.pitches[i]}:${f}`)));
    expect([...fingers('lightly-row-chords')].sort()).toEqual(['L48:5', 'L52:3', 'L53:2', 'L55:1', 'R60:1', 'R62:2', 'R64:3', 'R65:4', 'R67:5']);
  });

  it('starts with songs for one hand that stays in place', () => {
    const first = songs.filter((s) => s.level === 1);
    expect(first.length).toBeGreaterThanOrEqual(6);
    for (const s of first) {
      expect(songToLesson(s, 'R', 0).hand, s.id).toHaveLength(5);
      expect(songToLesson(s, 'L', 0).leftHand, s.id).toHaveLength(5); // so the other hand can play them as well
    }
  });
});
