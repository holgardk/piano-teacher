import { cleanTitle, handsFor, ImportError, layVoices, signIn, tidy, usual, type Bar, type BarSigns, type Parsed, type Sung } from './common';

// ABC notation (abcnotation.com): the plain-text format most folk tune collections use.

const LETTERS = 'FCGDAEB'; // in the order in which sharps are added
const PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const MODES: Record<string, number> = { maj: 0, ion: 0, mix: -1, dor: -2, min: -3, m: -3, aeo: -3, phr: -4, loc: -5, lyd: 1 };

type Alters = Record<string, number>;

const accidental = (signs: string): number | undefined => (signs === '' ? undefined : [...signs].reduce((a, c) => a + (c === '^' ? 1 : c === '_' ? -1 : 0), 0));

/** The sharps and flats of a key like "G", "Bb", "F#m", "Ador" or "D exp _b ^f". */
function keyAlters(field: string): Alters {
  const m = /^([A-G])([#b]?)\s*([a-zA-Z]*)/.exec(field.replace(/^H[Pp]\b.*/, 'D')); // HP is the bagpipe key
  const out: Alters = {};
  if (m && m[3].toLowerCase() !== 'exp') {
    const mode = /^m(?!aj|ix|in)/i.test(m[3]) ? 'm' : m[3].slice(0, 3).toLowerCase();
    const sharps = LETTERS.indexOf(m[1]) - 1 + (m[2] === '#' ? 7 : m[2] === 'b' ? -7 : 0) + (MODES[mode] ?? 0);
    for (let i = 0; i < Math.min(7, Math.abs(sharps)); i++) out[sharps > 0 ? LETTERS[i] : LETTERS[6 - i]] = Math.sign(sharps);
  }
  for (const [, signs, letter] of field.matchAll(/(?<=\s)([_=^]+)([a-gA-G])(?![a-z])/g)) out[letter.toUpperCase()] = accidental(signs)!;
  return out;
}

const fraction = (text: string): [number, number] | undefined => {
  const m = /(\d+)\s*\/\s*(\d+)/.exec(text);
  return m && Number(m[1]) > 0 && Number(m[2]) > 0 ? [Number(m[1]), Number(m[2])] : undefined;
};
const metre = (text: string) => (text.startsWith('C|') ? ([2, 2] as [number, number]) : text.startsWith('C') ? ([4, 4] as [number, number]) : fraction(text));

/** Note lengths: 2, /2, /, //, 3/2 */
const lengthOf = (n: string, slashes: string, d: string): number => (Number(n) || 1) / (d ? Number(d) || 1 : 2 ** slashes.length);

interface Symbol {
  letter: string;
  octave: number;
  alter?: number;
  beats: number;
  finger?: number;
  tie?: boolean;
}
const place = (s: Symbol): string => `${s.letter}${s.octave}`;
const natural = (s: Symbol): number => (s.octave + 1) * 12 + PC[s.letter];

class Voice {
  bars: Bar[] = [];
  private cur: Bar = { notes: [], beats: 0 };
  private pos = 0;
  private endings: number[] | undefined;
  private inBar: Alters = {}; // accidentals written in this bar, per letter and octave
  private ties = new Map<string, Sung>();
  private last: { notes: Sung[]; beats: number } | undefined;
  private broken = 1; // what > or < leaves for the next note
  private tuplet = { left: 0, factor: 1 };
  /** The notes and chords of the last line of music: they get one syllable each. A note that only goes on (a tie) has none to show. */
  private sung: { note?: Sung; bar: number }[] = [];

  constructor(
    public name: string,
    public key: Alters,
    public unit: number,
  ) {}

  /** A note, a chord, or a rest (no symbols). */
  play(symbols: Symbol[], beats: number): void {
    let scale = this.broken;
    this.broken = 1;
    if (this.tuplet.left > 0) {
      scale *= this.tuplet.factor;
      this.tuplet.left--;
    }
    const open = this.ties;
    this.ties = new Map();
    let fresh: Sung | undefined;
    const notes = symbols.map((s) => {
      let note = open.get(place(s));
      if (s.alter !== undefined) this.inBar[place(s)] = s.alter;
      const alter = this.inBar[place(s)] ?? (note ? note.pitch - natural(s) : this.key[s.letter] ?? 0);
      const pitch = natural(s) + alter;
      if (note?.pitch === pitch) note.beats += s.beats * scale;
      else {
        note = { pitch, at: this.pos, beats: s.beats * scale, hand: 'R', finger: s.finger, alter: usual(pitch, alter) };
        this.cur.notes.push(note);
        fresh ??= note;
      }
      if (s.tie) this.ties.set(place(s), note);
      return note;
    });
    if (symbols.length > 0) this.sung.push({ note: fresh, bar: this.bars.length });
    this.last = { notes, beats: beats * scale };
    this.move(beats * scale);
  }

  /** a>b: the first note is dotted and the second takes what is left */
  dotted(signs: string): void {
    if (!this.last) return;
    const less = 0.5 ** signs.length;
    const first = signs[0] === '>' ? 2 - less : less;
    const change = this.last.beats * (first - 1);
    for (const n of this.last.notes) n.beats += change;
    this.last = undefined;
    this.broken = 2 - first;
    this.move(change);
  }

  tupletOf(p: number, q: number, r: number): void {
    this.tuplet = { left: r, factor: q / p };
  }

  /** & starts a second line of notes in the same bar */
  overlay(): void {
    this.pos = 0;
    this.last = undefined;
  }

  barLine(sign: string, ending?: string): void {
    const [, close, open] = /^:+$/.test(sign) ? [sign, ':', ':'] : /^(:*)[^:]*(:*)$/.exec(sign)!;
    this.end();
    if (close) Object.assign(this.bars.at(-1) ?? {}, { close: true, times: close.length + 1 });
    if (sign !== '|') this.endings = undefined; // a plain bar line does not end a first or second ending
    if (ending) {
      this.endings = ending.split(',').flatMap((part) => {
        const [a, b] = part.split('-').map(Number);
        return Array.from({ length: Math.min(8, Math.max(1, (b || a) - a + 1)) }, (_, i) => a + i);
      });
    }
    this.cur.endings = this.endings;
    if (open) this.cur.open = true;
    this.pos = 0;
    this.inBar = {};
    this.last = undefined;
  }

  end(): void {
    if (this.cur.beats === 0) return;
    this.bars.push(this.cur);
    this.cur = { notes: [], beats: 0 };
  }

  /** "Fine", "D.C." and so on. They are written before the note they stand above, or after the last one. */
  mark(signs: BarSigns): void {
    Object.assign(this.cur, signs, signs.segno === undefined ? {} : { segno: this.pos });
  }

  /** The last bar, also when there is no bar line after it; a sign behind the last bar line belongs to the bar before. */
  finish(): void {
    const { notes: _notes, beats, endings: _endings, open: _open, ...signs } = this.cur;
    if (beats === 0) Object.assign(this.bars.at(-1) ?? {}, signs);
    this.end();
  }

  newLine(): void {
    this.sung = [];
  }

  /** Put the syllables of a w: line under the last line of music. */
  words(line: string, verse: number): void {
    let i = 0;
    let previous: (string | undefined)[] | undefined;
    // a verse often starts with its number, which is not sung
    for (const [token] of line.replace(/^\s*\d+[.)][\s~]*/, '').replace(/\\-/g, '\u2011').matchAll(/[|_*-]|[^\s|_*-]+/g)) {
      if (token === '|') {
        const bar = this.sung[Math.max(0, i - 1)]?.bar;
        while (i < this.sung.length && this.sung[i].bar === bar) i++;
      } else if (token === '-') {
        if (previous?.[verse] && !previous[verse].endsWith('-')) previous[verse] += '-';
      } else {
        const note = this.sung[i++]?.note;
        if (token === '_' || token === '*') continue;
        if (note) (note.verses ??= [])[verse] = token.replace(/~/g, ' ').replace(/\u2011/g, '-');
        previous = note?.verses;
      }
    }
  }

  private move(by: number): void {
    this.pos += by;
    this.cur.beats = Math.max(this.cur.beats, this.pos);
  }
}

const NOTE = String.raw`([_=^]*)([A-Ga-g])([,']*)(\d*)(\/*)(\d*)`;
const TOKENS = new RegExp(
  [
    String.raw`"[^"]*"`, // chord names and remarks
    String.raw`\{[^}]*\}`, // grace notes
    String.raw`\+[^+\s|]+\+`, // decorations in old files: +trill+
    String.raw`!([^!\s|]+)!`, // decorations: !1! to !5! are finger numbers
    String.raw`\[([A-Za-z]):([^\]]*)\]`, // a field in the line
    String.raw`(\[\||:*\|[|\]]*:*|:{2,})(?:\s*\[?(\d[\d,-]*))?`, // bar lines, with the number of an ending
    String.raw`\[(\d[\d,-]*)`, // an ending without a bar line of its own
    String.raw`\((\d)(?::(\d?))?(?::(\d?))?`, // tuplets
    String.raw`\[((?:![^!\s|]+!|"[^"]*"|[^\]"!])+)\](\d*)(\/*)(\d*)(-?)`, // chords
    `${NOTE}(-?)`,
    String.raw`([zxZX])(\d*)(\/*)(\d*)`, // rests
    String.raw`[<>]+`,
    '&',
  ].join('|'),
  'g',
);

const IN_CHORD = new RegExp(`(?:!([1-5])!)?${NOTE}(-?)`, 'g');

const symbol = ([signs, letter, octave, n, slashes, d]: string[], unit: number, finger?: string, tie?: string): Symbol => ({
  letter: letter.toUpperCase(),
  octave: (letter >= 'a' ? 5 : 4) + [...octave].reduce((a, c) => a + (c === "'" ? 1 : -1), 0),
  alter: accidental(signs),
  beats: lengthOf(n, slashes, d) * unit,
  finger: finger ? Number(finger) : undefined,
  tie: !!tie,
});

type Match = (string | undefined)[];

/** Every tune in a file starts with an X: field. */
export const splitTunes = (text: string): string[] => text.split(/^(?=X:)/m).filter((t) => /^K:/m.test(t));

/** One tune; `fields` has the header fields and the %%name directives, for whoever wants more than the notes. */
export function parseTune(text: string): Parsed & { fields: Record<string, string> } {
  const fields: Record<string, string> = {};
  const warnings: string[] = [];
  const voices = new Map<string, Voice>();
  const voiceNames = new Map<string, string>();
  let [timeSig, unit, bpm]: [[number, number] | undefined, number | undefined, number | undefined] = [undefined, undefined, undefined];
  let key: Alters | undefined;
  let voice: Voice | undefined;
  let graces = 0;
  let metreChanges = false;
  let open = false; // the last line of music goes on in the next one
  let verse = 0; // w: lines since the last line of music
  const useVoice = (field: string): Voice => {
    const id = /^\S+/.exec(field)?.[0] ?? '1';
    if (/\s/.test(field.trim())) voiceNames.set(id, field);
    const v = voices.get(id) ?? new Voice(voiceNames.get(id) ?? id, key ?? {}, (unit ?? 1 / 8) * 4);
    v.name = voiceNames.get(id) ?? id;
    voices.set(id, v);
    return v;
  };
  const field = (name: string, value: string): void => {
    if (name === 'V') {
      if (key) voice = useVoice(value);
      else voiceNames.set(/^\S+/.exec(value)?.[0] ?? '1', value);
    } else if (name === 'M') {
      const sig = metre(value);
      if (key && timeSig && sig && sig.join() !== timeSig.join()) metreChanges = true;
      timeSig ??= sig;
    } else if (name === 'L') {
      const [a, b] = fraction(value) ?? [1, value === '1' ? 1 : 8];
      if (voice) voice.unit = (a / b) * 4;
      else unit = a / b;
    } else if (name === 'Q') {
      const [a, b] = fraction(value) ?? [unit ?? 1 / 8, 1];
      const perMinute = Number(/(?:=\s*|^)(\d+)\s*(?:"[^"]*")?\s*$/.exec(value)?.[1]);
      if (perMinute) bpm ??= perMinute * (a / b) * 4;
    } else if (name === 'K') {
      if (!key) {
        key = keyAlters(value);
        unit ??= timeSig && timeSig[0] / timeSig[1] < 0.75 ? 1 / 16 : 1 / 8;
      } else if (voice && /^([A-H]|none)/.test(value)) voice.key = keyAlters(value);
    } else if (!key) fields[name] ??= value;
  };

  for (const raw of text.split(/\r\n?|\n/)) {
    const directive = /^%%\s*(\S+)\s+(.*)$/.exec(raw);
    if (directive) {
      fields[directive[1]] ??= directive[2].trim();
      continue;
    }
    const line = raw.replace(/(^|[^\\])%.*$/, '$1');
    const f = /^([A-Za-z]):\s*(.*)$/.exec(line);
    if (f && f[1] === 'w') {
      voice?.words(f[2], verse++);
      open = false;
      continue;
    }
    if (f && !/^\|/.test(f[2])) {
      field(f[1], f[2].trim());
      continue;
    }
    if (!key || line.trim() === '') continue;
    voice ??= useVoice('1');
    if (!open) voices.forEach((v) => v.newLine());
    open = /\\\s*$/.test(line);
    verse = 0;
    let finger: string | undefined;
    for (const t of line.matchAll(TOKENS) as Iterable<Match>) {
      const all = t[0]!;
      const [deco, inField, inValue, sign, ending, bareEnding, p, q, r] = t.slice(1, 10);
      const [chord, cn, cs, cd, cTie, signs, letter, octave, n, slashes, d, tie, rest, rn, rs, rd] = t.slice(10);
      if (deco) {
        if (/^[1-5]$/.test(deco)) finger = deco;
        voice.mark(deco === 'segno' ? { segno: 0 } : signIn(deco));
      } else if (all[0] === '"') voice.mark(signIn(all.slice(1, -1)));
      else if (all[0] === '{') graces++;
      else if (inField) field(inField, inValue!.trim());
      else if (sign) voice.barLine(sign, ending);
      else if (bareEnding) voice.barLine('|', bareEnding);
      else if (p) {
        const count = Number(p);
        const compound = timeSig !== undefined && timeSig[1] === 8 && timeSig[0] % 3 === 0;
        const into = q ? Number(q) : ({ 2: 3, 3: 2, 4: 3, 6: 2, 8: 3 } as Record<number, number>)[count] ?? (compound ? 3 : 2);
        if (count > 1) voice.tupletOf(count, into, r ? Number(r) : count);
      } else if (chord) {
        const long = lengthOf(cn!, cs!, cd!) * voice.unit;
        const symbols = [...chord.matchAll(IN_CHORD)].map(([, f1, ...m]) => symbol(m, long, f1, cTie || m[6]));
        if (symbols.length > 0) voice.play(symbols, symbols[0].beats);
      } else if (letter) {
        const s = symbol([signs!, letter, octave!, n!, slashes!, d!], voice.unit, finger, tie);
        voice.play([s], s.beats);
        finger = undefined;
      } else if (rest === 'Z' || rest === 'X') {
        const [a, b] = timeSig ?? [4, 4];
        for (let i = 0; i < Math.min(200, Number(rn) || 1); i++) {
          if (i > 0) voice.barLine('|');
          voice.play([], (a * 4) / b);
        }
      } else if (rest) voice.play([], lengthOf(rn!, rs!, rd!) * voice.unit);
      else if (all[0] === '>' || all[0] === '<') voice.dotted(all);
      else if (all === '&') voice.overlay();
    }
  }
  if (!key) throw new ImportError('That ABC file has no K: line, so the tune never starts.');

  const lines = [...voices.values()];
  lines.forEach((v) => v.finish());
  const played = layVoices(lines.map((v) => v.bars), timeSig ?? [4, 4], warnings);
  const scored = lines.map((v, i) => ({ name: v.name, notes: played[i] })).filter((v) => v.notes.length > 0);
  if (scored.length === 0) throw new ImportError('The ABC file has no notes in it.');
  const hands = handsFor(scored.map((v) => ({ name: v.name, pitches: v.notes.map((n) => n.pitch) })));
  const all = scored.flatMap((v, i) => v.notes.map((n) => ({ ...n, hand: hands[i](n.pitch) })));

  if (bpm === undefined) warnings.push('The file gives no tempo, so 100 beats per minute is assumed. Change it if it sounds wrong.');
  if (graces) warnings.push(`${graces} grace notes were skipped.`);
  if (metreChanges) warnings.push('The time signature changes during the piece; the first one is used for bar lines.');
  const notes = tidy(all, warnings);
  if (notes.length === 0) throw new ImportError('The tune has no notes in the piano range.');
  return {
    title: fields.T ? cleanTitle(fields.T) : undefined,
    composer: fields.C || undefined,
    bpm: Math.min(240, Math.max(30, Math.round(bpm ?? 100))),
    timeSig: timeSig ?? [4, 4],
    notes,
    warnings,
    fields,
  };
}

export function parseAbc(text: string, fileName: string): Parsed {
  const tunes = splitTunes(text);
  const { fields: _, ...first } = parseTune(tunes[0] ?? text);
  if (tunes.length > 1) first.warnings.push(`The file has ${tunes.length} tunes; only the first one was imported.`);
  return { ...first, title: first.title ?? fileName.replace(/\.[^.]+$/, '') };
}
