// Turns library/ (tunes.abc and the pieces in catalog.ts) into content/songs, one small file for each song, and into the list CREDITS.md.
// Run it after changing something there: npm run songs
import { readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pieces, type Piece } from '../library/catalog';
import { parseTune, splitTunes } from '../server/import/abc';
import { tidy, usual } from '../server/import/common';
import { importSong } from '../server/import/index';
import { estimateLevel, levelOfHenle } from '../shared/difficulty';
import type { Song, SongNote } from '../shared/types';
import { readLilypond } from './lilypond';

const LIBRARY = fileURLToPath(new URL('../library/', import.meta.url));
const SONGS = fileURLToPath(new URL('../content/songs/', import.meta.url));
const CREDITS = fileURLToPath(new URL('../CREDITS.md', import.meta.url));

const finish = (song: Omit<Song, 'level' | 'autoLevel' | 'source'>, grade?: number): Song => {
  const autoLevel = estimateLevel(song);
  const { notes, warnings, ...head } = song;
  return { ...head, source: 'builtin', level: grade ? levelOfHenle(grade) : autoLevel, autoLevel, ...(warnings?.length ? { warnings } : {}), notes };
};

/** Sings other words: "mam- my" becomes "moth- er", wherever these syllables follow one another. */
function reword(notes: SongNote[], words: Piece['words'] = {}): SongNote[] {
  const out = notes.map((n) => ({ ...n }));
  const sung = out.filter((n) => n.word).sort((a, b) => a.at - b.at);
  for (const [from, to] of Object.entries(words)) {
    const [old, now] = [from.split(' '), to.split(' ')];
    if (old.length !== now.length) throw new Error(`"${from}" and "${to}" do not have the same number of syllables`);
    const starts = sung.map((_, i) => i).filter((i) => old.every((w, k) => sung[i + k]?.word === w));
    if (starts.length === 0) throw new Error(`"${from}" is not in the words`);
    for (const i of starts) now.forEach((w, k) => (sung[i + k].word = w));
  }
  return out;
}

function fromTune(text: string): Song {
  const { fields: f, notes, bpm, timeSig, title, composer, warnings } = parseTune(text);
  if (!f.id || !title || !f.S) throw new Error(`a tune needs an id, a title and a source: ${text.slice(0, 80)}`);
  const license = `Public domain. The melody follows ${f.S}${f.N ? ` ${f.N}` : ''}`;
  return finish({ id: f.id, title, composer, license, icon: f.icon, bpm, timeSig, warnings, notes });
}

export function fromFile(piece: Piece): Song {
  if (piece.file.endsWith('.ly')) return fromLilypond(piece);
  const { id, file, title, composer, icon, words, license, grade } = piece;
  const { bpm, timeSig, warnings, notes } = importSong(readFileSync(LIBRARY + file), file);
  return finish({ id, title, composer, license, icon, bpm: piece.bpm ?? bpm, timeSig, warnings, notes: reword(notes, words) }, grade);
}

/** Classical pieces: their source also tells the hands, how a note is spelled and the fingering that was printed. */
function fromLilypond({ id, file, pick, title, composer, icon, license, grade, bpm, again }: Piece): Song {
  const folder = dirname(LIBRARY + file);
  // a source in several files has a folder of its own
  const others = dirname(file) === 'classical' ? {} : Object.fromEntries(readdirSync(folder).map((f) => [f, readFileSync(`${folder}/${f}`, 'utf8')]));
  const score = readLilypond(readFileSync(LIBRARY + file, 'utf8'), 'none', others, pick);
  const beats = bpm ?? score.bpm;
  if (!beats) throw new Error(`${id} does not say how fast it goes`);

  const timeSig: [number, number] = score.timeSig.join() === '8,8' ? [4, 4] : score.timeSig;
  const bar = (timeSig[0] * 4) / timeSig[1];
  const lead = (bar - (score.pickup % bar)) % bar;
  const even = (at: number) => Math.abs((at + lead) / bar - Math.round((at + lead) / bar)) < 1e-3;
  if (score.timeChanges.length > 0 || !score.bars.every(even)) throw new Error(`${id} has bars of different lengths`);

  const written = score.notes.map((n): SongNote => ({
    pitch: n.pitch,
    at: n.at + lead,
    beats: n.beats,
    hand: score.staves.indexOf(n.staff) < score.staves.length / 2 ? 'R' : 'L',
    finger: n.finger,
    alter: usual(n.pitch, n.alter),
  }));
  if (again) {
    // da capo: from the beginning to the Fine, which is `again` beats from there
    const from = Math.floor(score.beats / bar + 1e-6) * bar;
    if (written.some((n) => n.at + n.beats > from + lead + 1e-3)) throw new Error(`${id}: notes go on into the da capo`);
    written.push(...written.filter((n) => n.at - lead < again - 1e-3).map((n) => ({ ...n, at: n.at + from })));
  }
  const warnings: string[] = [];
  const notes = tidy(written, warnings, true);
  const about = [license, ...(score.repeats ? ['Repeats are played once.'] : []), ...(score.graces ? ['Small ornament notes are left out.'] : [])];
  return finish({ id, title, composer, license: about.join(' '), icon, bpm: beats, timeSig, warnings, notes }, grade);
}

export const librarySongs = (): Song[] => [
  ...splitTunes(readFileSync(`${LIBRARY}tunes.abc`, 'utf8')).map(fromTune),
  ...pieces.map(fromFile),
];

/** One line, and thirds of a beat do not need sixteen digits. */
export const songFile = (s: Song): string => `${JSON.stringify(s, (_, v) => (typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v))}\n`;

/** CREDITS.md: everything in the app that somebody else made. */
export function credits(songs: Song[]): string {
  // links in a table cell are easier to read when they are short
  const cell = (text = '') => text.replaceAll('|', '\\|').replace(/https?:\/\/[^\s)]+/g, (url) => `[${new URL(url).hostname.replace(/^www\./, '')}](${url})`);
  const table = (from: Song[]) => ['| Song | By | Source and terms |', '|---|---|---|', ...from.map((s) => `| ${cell(s.title)} | ${cell(s.composer)} | ${cell(s.license)} |`)];
  const byTitle = [...songs].sort((a, b) => a.title.localeCompare(b.title, 'en'));
  const from = (what: string) => byTitle.filter((s) => s.license!.includes(what));
  const [classical, books] = [from('Mutopia'), from('Alfred Moffat')];
  const tunes = byTitle.filter((s) => !classical.includes(s) && !books.includes(s));
  return `${[
    '# Credits',
    '',
    'Written by `npm run songs` from the files in `library/`; change those, not this list. The app itself has its own [licence](LICENSE).',
    'The songs are separate works with the terms given here.',
    '',
    '## Classical pieces',
    '',
    `${classical.length} pieces from the [Mutopia Project](https://www.mutopiaproject.org/), where volunteers typeset old editions. Their files are unchanged in`,
    '`library/classical`. The song files made from them for this app keep the licence of their source. What was changed: the notes were converted to another',
    'format, and, where it says so, repeats are played once and small ornament notes are left out.',
    '',
    ...table(classical),
    '',
    '## Nursery rhymes',
    '',
    `${books.length} songs from two old song books, converted from MusicXML.`,
    '',
    ...table(books),
    '',
    '## Beginner tunes',
    '',
    `${tunes.length} melodies in \`library/tunes.abc\`, each checked against the source named here and moved to an easy key. What was written for this app (some`,
    'words, and the left hands) has the [licence](LICENSE) of the app.',
    '',
    ...table(tunes),
    '',
    '## Not music',
    '',
    '- The music symbols in `web/src/glyphs.ts` are outlines from [Bravura](https://github.com/steinbergmedia/bravura), © Steinberg Media Technologies GmbH,',
    '  under the [SIL Open Font License 1.1](licenses/OFL-1.1.txt).',
    '- The levels of difficulty (`shared/difficulty.ts`) were fitted with the measurements and grades of the',
    '  [RubricNet](https://github.com/PRamoneda/rubricnet) dataset by Pedro Ramoneda and others',
    '  ([paper](https://arxiv.org/pdf/2408.00473)).',
  ].join('\n')}\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const songs = librarySongs();
  for (const f of readdirSync(SONGS)) if (!songs.some((s) => `${s.id}.json` === f)) unlinkSync(SONGS + f);
  for (const s of songs) writeFileSync(`${SONGS}${s.id}.json`, songFile(s));
  writeFileSync(CREDITS, credits(songs));
  for (const s of songs.sort((a, b) => a.level - b.level)) console.log(String(s.level).padStart(2), s.id, `(${s.notes.length} notes)`, s.warnings?.join(' ') ?? '');
}
