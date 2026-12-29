// Reads the LilyPond sources of the classical pieces in library/: only as much of the language as they use.
// Unlike a MIDI file, a source also says which finger to use, which notes are ornaments and where an ending starts.
// Everything about looks (slurs, stems, page layout) is skipped.

/** One note of the score, in beats from its beginning. */
export interface LyNote {
  pitch: number;
  /** written accidental: -1 flat, 1 sharp */
  alter: number;
  at: number;
  beats: number;
  /** name of the staff; `LyScore.staves` has them from top to bottom */
  staff: string;
  finger?: number;
}

export interface LyScore {
  notes: LyNote[];
  /** how long it is, in beats, with the rests at the end */
  beats: number;
  staves: string[];
  timeSig: [number, number];
  /** where the time signature is another one than before */
  timeChanges: number[];
  /** beats before the first whole bar, when the piece starts with a pickup */
  pickup: number;
  /** quarter notes per minute, if the file says it as a number */
  bpm?: number;
  /** ornaments, which are left out */
  graces: number;
  /** repeat signs */
  repeats: number;
  /** where the source has a bar line, to check that nothing was misread */
  bars: number[];
  /** does the score of the MIDI file write out its repeats? */
  unfolds: boolean;
}

/**
 * What to do with repeats: play them, do without them (only the last ending counts), or what LilyPond does in a
 * MIDI file when nobody asks for more: one ending after the other.
 */
export type Repeats = 'all' | 'none' | 'midi';

interface Tone {
  /** counted in steps of the scale: 28 is the C below middle C */
  step: number;
  alter: number;
  /** marks (' and ,) that count from the note before inside \relative */
  octave: number;
  finger?: number;
  tie?: boolean;
}

type Music =
  | { t: 'tones'; tones: Tone[]; beats: number; tie?: boolean; again?: boolean; rest?: boolean }
  | { t: 'seq' | 'sim'; of: Music[] }
  | { t: 'repeat'; times: number; volta: boolean; body: Music; endings: Music[] }
  | { t: 'scale'; by: number; body: Music }
  | { t: 'grace' | 'own' | 'unfold'; body: Music }
  | { t: 'staff'; name?: string; body?: Music }
  | { t: 'tag'; tags: string[]; body: Music }
  | { t: 'time'; sig: [number, number] }
  | { t: 'partial'; beats: number }
  | { t: 'tempo'; bpm: number }
  | { t: 'bar' };

type Kind = 'str' | 'scm' | 'cmd' | 'word' | 'num' | 'sym' | 'end';
interface Tok {
  k: Kind;
  v: string;
}

const LETTERS = 'cdefgab';
const SCALE = [0, 2, 4, 5, 7, 9, 11];
const MIDDLE = 28; // the note c without marks is the C below middle C, MIDI 48
const END: Tok = { k: 'end', v: '' };

const pitchOf = (step: number, alter: number): number => Math.floor(step / 7) * 12 + SCALE[((step % 7) + 7) % 7] + alter;

/** The end of the Scheme expression that starts at `i`. */
function schemeEnd(s: string, i: number): number {
  while (/['`,@\s]/.test(s[i])) i++;
  if (s[i] === '"') return i + /^"(?:\\[\s\S]|[^"\\])*"/.exec(s.slice(i))![0].length;
  if (s.startsWith('#{', i)) return s.indexOf('#}', i) + 2;
  if (s[i] === '#' && s[i + 1] !== '(') return i + /^#\\?[^\s(){}"\\]*/.exec(s.slice(i))![0].length;
  if (s[i] === '#') i++;
  if (s[i] !== '(') return i + (/^[^\s(){}"\\;<>]+/.exec(s.slice(i))?.[0].length ?? 0);
  for (i++; i < s.length && s[i] !== ')'; ) {
    if (/\s/.test(s[i])) i++;
    else if (s[i] === ';') i = s.indexOf('\n', i);
    else i = Math.max(i + 1, schemeEnd(s, i));
  }
  return i + 1;
}

function lex(src: string): Tok[] {
  const re = /\s+|%\{[\s\S]*?%\}|%.*|("(?:\\[\s\S]|[^"\\])*")|(\\[a-zA-Z]+(?:[-_][a-zA-Z]+)*|\\[\s\S])|([a-zA-Z]+(?:[-_][a-zA-Z]+)*)|(\d+(?:\.\d+)?)|(<<|>>|[\s\S])/y;
  const out: Tok[] = [];
  for (let i = 0; i < src.length; ) {
    if (src[i] === '#' || src[i] === '$') {
      const end = schemeEnd(src, i + 1);
      out.push({ k: 'scm', v: src.slice(i + 1, end) });
      i = end;
      continue;
    }
    re.lastIndex = i;
    const [all, str, cmd, word, num, sym] = re.exec(src)!;
    if (str) out.push({ k: 'str', v: str.slice(1, -1) });
    else if (cmd) out.push({ k: 'cmd', v: cmd.slice(1) });
    else if (word) out.push({ k: 'word', v: word });
    else if (num) out.push({ k: 'num', v: num });
    else if (sym) out.push({ k: 'sym', v: sym });
    i += all.length;
  }
  return out;
}

const ITALIAN = ['do', 're', 'mi', 'fa', 'sol', 'la', 'si'];

/** "cis" (Dutch), "cs" (English), "h" (German) or "dod" (Italian) as a letter and an accidental. */
function noteName(word: string, lang: string): { letter: number; alter: number } | undefined {
  if (lang === 'italiano') {
    const letter = ITALIAN.findIndex((n) => word.startsWith(n));
    const rest = /^(d*|b*)$/.exec(word.slice(ITALIAN[letter]?.length ?? 0));
    return letter >= 0 && rest ? { letter, alter: rest[0].startsWith('b') ? -rest[0].length : rest[0].length } : undefined;
  }
  if (lang === 'english') {
    const m = /^([a-g])(s{0,2}|f{0,2}|x|sharp|flat)$/.exec(word);
    const sign = m?.[2] ?? '';
    return m ? { letter: LETTERS.indexOf(m[1]), alter: sign === 'x' ? 2 : sign[0] === 's' ? (sign === 'ss' ? 2 : 1) : sign[0] === 'f' ? (sign === 'ff' ? -2 : -1) : 0 } : undefined;
  }
  const german = lang === 'deutsch';
  if (german && word === 'b') return { letter: 6, alter: -1 };
  const m = /^([a-h])((?:is)*|(?:es)*|s|ses)$/.exec(word);
  if (!m || (m[1] === 'h') !== (german && (m[1] === 'h' || m[1] === 'b'))) return undefined;
  if (m[2].startsWith('s') && !'ae'.includes(m[1])) return undefined; // only as, es, ases and eses are short
  const letter = m[1] === 'h' ? 6 : LETTERS.indexOf(m[1]);
  return { letter, alter: m[2].startsWith('is') ? m[2].length / 2 : m[2] === 'ses' ? -2 : m[2] === 's' ? -1 : 0 - m[2].length / 2 };
}

const COMMANDS_WITH = {
  /** one word, string or Scheme expression follows */
  value: new Set(['clef', 'bar', 'barNumberCheck', 'octaveCheck', 'ottava', 'accidentalStyle', 'omit', 'hide', 'mark', 'tupletSpan', 'pointAndClick']),
  /** a block in braces follows that has nothing to play */
  block: new Set(['header', 'paper', 'layout', 'with']),
};

class Reader {
  private i = 0;
  private toks: Tok[] = [];
  private lang = 'nederlands';
  private version = 2;
  private beats = 1; // a note without a length is as long as the one before
  private last: Extract<Music, { t: 'tones' }> | undefined;
  private vars = new Map<string, Music | { takes: string[] }>();
  readonly scores: { music: Music; midi: boolean; bpm?: number }[] = [];

  /** `files`: what \include may ask for */
  constructor(private files: Record<string, string>) {}

  read(src: string): void {
    const [toks, i] = [this.toks, this.i];
    this.toks = lex(src);
    this.i = 0;
    while (this.peek().k !== 'end') this.topLevel();
    [this.toks, this.i] = [toks, i];
  }

  private peek(ahead = 0): Tok {
    return this.toks[this.i + ahead] ?? END;
  }
  private next(): Tok {
    return this.toks[this.i++] ?? END;
  }
  private is(v: string, k: Kind = 'sym', ahead = 0): boolean {
    const t = this.peek(ahead);
    return t.k === k && t.v === v;
  }
  private take(v: string, k: Kind = 'sym'): boolean {
    const yes = this.is(v, k);
    if (yes) this.i++;
    return yes;
  }
  private number(): number {
    const t = this.next();
    const v = Number(t.v);
    if (!Number.isFinite(v) || t.v === '') throw new Error(`expected a number, not "${t.v}" (${this.context()})`);
    return v;
  }
  private context(): string {
    return this.toks.slice(Math.max(0, this.i - 8), this.i + 6).map((t) => (t.k === 'cmd' ? `\\${t.v}` : t.v)).join(' ');
  }

  /** Steps over { ... }; returns what was inside. */
  private braces(): Tok[] {
    const from = this.i + 1;
    let depth = 0;
    do {
      const t = this.next();
      if (t.k === 'end') throw new Error('a brace is not closed');
      if (t.k === 'sym') depth += t.v === '{' ? 1 : t.v === '}' ? -1 : 0;
    } while (depth > 0);
    return this.toks.slice(from, this.i - 1);
  }

  private topLevel(): void {
    const t = this.peek();
    if (t.k === 'cmd' && t.v === 'score') {
      this.i++;
      this.score();
    } else if (t.k === 'cmd' && (t.v === 'book' || t.v === 'bookpart')) {
      this.i += 2;
    } else if (t.k === 'cmd' && t.v === 'include') {
      this.i++;
      const name = this.next().v;
      const lang = /^(nederlands|english|deutsch|italiano)\.ly$/.exec(name);
      const file = Object.keys(this.files).find((f) => f.toLowerCase() === name.toLowerCase());
      if (lang) this.lang = lang[1];
      else if (file) this.read(this.files[file]);
      else if (!/^(articulate|event-listener|gregorian|predefined-.*)\.ly$/.test(name)) throw new Error(`the file ${name} is not here`);
    } else if (t.k === 'cmd' && t.v === 'version') {
      this.i++;
      this.version = parseFloat(this.next().v);
    } else if (t.k === 'cmd' && t.v === 'language') {
      this.i++;
      this.lang = this.next().v;
    } else if ((t.k === 'word' || t.k === 'str') && this.is('=', 'sym', 1)) {
      this.i += 2;
      this.define(t.v);
    } else if ((t.k === 'cmd' && !COMMANDS_WITH.block.has(t.v)) || this.is('{') || this.is('<<')) {
      const music = this.item();
      if (music && this.sounds(music)) this.scores.push({ music, midi: false });
    } else if (t.k === 'cmd') {
      this.i++;
      if (this.is('{')) this.braces();
    } else this.i++;
  }

  private sounds(m: Music): boolean {
    if (m.t === 'tones') return m.tones.length > 0 && !m.rest;
    if (m.t === 'seq' || m.t === 'sim') return m.of.some((x) => this.sounds(x));
    return 'body' in m && !!m.body && this.sounds(m.body);
  }

  private define(name: string): void {
    const t = this.peek();
    if (t.k === 'scm') {
      this.i++;
      const fn = /define-(?:music|event|void|scheme)-function\s*(?:\(parser location[^)]*\)|\([^)]*\))\s*\(((?:[^()]|\([^()]*\))*)\)/.exec(t.v);
      this.vars.set(name, fn ? { takes: fn[1].match(/\([^()]*\)|[^\s()]+/g) ?? [] } : { t: 'seq', of: [] });
      return;
    }
    if (t.k === 'str' || t.k === 'num') {
      this.i++;
      this.vars.set(name, { t: 'seq', of: [] });
      return;
    }
    // a definition ends where the next one starts, so a few commands without braces are one, too
    const of: Music[] = [];
    do {
      const m = this.item();
      if (m) of.push(m);
    } while (!this.is('{', 'sym', -1) && !this.atTopLevel());
    this.vars.set(name, { t: 'seq', of });
  }

  /** Is this where something new starts, seen from the outermost level? */
  private atTopLevel(): boolean {
    const t = this.peek();
    if (t.k === 'end' || (t.k === 'scm' && t.v.startsWith('(')) || ((t.k === 'word' || t.k === 'str') && this.is('=', 'sym', 1))) return true;
    return (t.k === 'cmd' && ['score', 'book', 'bookpart', 'header', 'paper', 'layout', 'include', 'version', 'language', 'markup'].includes(t.v)) || t.v === '}';
  }

  private score(): void {
    if (!this.take('{')) throw new Error('\\score without a brace');
    let music: Music | undefined;
    let midi = false;
    let bpm: number | undefined;
    while (!this.take('}')) {
      const t = this.peek();
      if (t.k === 'end') throw new Error('\\score is not closed');
      if (t.k === 'cmd' && t.v === 'midi') {
        this.i++;
        midi = true;
        const inside = this.braces();
        const from = inside.findIndex((x) => x.k === 'cmd' && x.v === 'tempo');
        if (from >= 0) {
          const [toks, i] = [this.toks, this.i];
          [this.toks, this.i] = [inside, from + 1];
          bpm = this.tempo();
          [this.toks, this.i] = [toks, i];
        }
      } else if (t.k === 'cmd' && COMMANDS_WITH.block.has(t.v)) {
        this.i++;
        this.braces();
      } else {
        const m = this.item();
        if (m) music ??= m;
      }
    }
    if (music) this.scores.push({ music, midi, bpm });
  }

  /** The length after a note: 4. or 2*3/4. Without one, it is the length of the note before. */
  private length(): number {
    const t = this.peek();
    if (t.k === 'num' || (t.k === 'cmd' && (t.v === 'breve' || t.v === 'longa'))) {
      this.i++;
      let beats = t.k === 'num' ? 4 / Number(t.v) : t.v === 'breve' ? 8 : 16;
      for (let dot = beats / 2; this.take('.'); dot /= 2) beats += dot;
      this.beats = beats;
      while (this.take('*')) {
        this.beats *= this.number();
        if (this.take('/')) this.beats /= this.number();
      }
    }
    return this.beats;
  }

  /** What hangs on a note: its finger, a tie, and signs that do not matter here. */
  private signs(note: { finger?: number[]; tie?: boolean; rest?: boolean }): void {
    for (;;) {
      const t = this.peek();
      if (t.k === 'sym' && '-^_'.includes(t.v)) {
        this.i++;
        const s = this.peek();
        if (s.k === 'num') {
          this.i++;
          (note.finger ??= []).push(Number(s.v));
        } else if (s.k === 'str') this.i++;
        else if (s.k === 'cmd') this.sign(note);
        else if (s.k === 'sym' && '.->^+|_!'.includes(s.v)) this.i++;
      } else if (t.k === 'sym' && '()[]~'.includes(t.v)) {
        this.i++;
        if (t.v === '~') note.tie = true;
      } else if (t.k === 'cmd' && /^([()!<>]|rest)$/.test(t.v)) {
        this.i++;
        if (t.v === 'rest') note.rest = true;
      } else if (this.is(':')) {
        this.i++;
        if (this.peek().k === 'num') this.i++;
      } else return;
    }
  }

  /** A command after "-", "^" or "_". */
  private sign(note: { finger?: number[] }): void {
    const { v } = this.next();
    if (v === 'markup') {
      const finger = this.markup();
      if (finger) (note.finger ??= []).push(finger);
    } else if (v === 'finger') (note.finger ??= []).push(Number(this.next().v[0]));
    else if (v === 'tweak') {
      this.setting();
      if (this.peek().k === 'num') (note.finger ??= []).push(this.number());
    } else if (v === 'tag') this.i++;
  }

  /** Steps over a text; returns the finger number if that is what it is. */
  private markup(): number | undefined {
    const from = this.i;
    for (;;) {
      const t = this.next();
      if (t.k === 'sym' && t.v === '{') {
        this.i--;
        this.braces();
        break;
      }
      if (t.k === 'str' || t.k === 'word' || t.k === 'num' || t.k === 'end') break;
      if (t.k === 'cmd' && /^(null|strut|natural|sharp|flat|double(sharp|flat))$/.test(t.v)) break;
      if (t.k === 'cmd' && /^(musicglyph|char|hspace|vspace|draw-line)$/.test(t.v)) {
        this.i++;
        break;
      }
    }
    const text = this.toks.slice(from, this.i);
    const at = text.findIndex((x) => x.k === 'cmd' && x.v === 'finger');
    const finger = at < 0 ? undefined : text.slice(at + 1).find((x) => /^\D*\d/.test(x.v));
    return finger && Number(/\d/.exec(finger.v)![0]);
  }

  /** Steps over the name and the value of a setting: Staff.instrumentName = "x" or, with \tweak, color #red. */
  private setting(): void {
    if (this.peek().k !== 'scm') {
      this.i++;
      while (this.take('.')) this.i++;
      while (this.peek().k === 'scm' && !this.is('=', 'sym', 1) && (this.is('=', 'sym', 2) || this.peek(1).k === 'scm' || this.peek().v.startsWith("'"))) this.i++;
      if (this.is('=', 'sym', 1)) this.i++;
    } else this.i++;
    this.take('=');
    if (this.take('-')) this.i++;
    else if (this.take('markup', 'cmd')) this.markup();
    else if (['scm', 'str', 'num', 'word'].includes(this.peek().k)) {
      if (this.next().k === 'word' && this.is('.')) this.i += 2; // Staff.Slur
    } else if (this.peek().k === 'cmd') this.i++;
  }

  private tempo(): number | undefined {
    if (this.peek().k === 'str' || this.peek().k === 'scm') this.i++;
    else if (this.take('markup', 'cmd')) this.markup();
    if (this.peek().k !== 'num') return undefined;
    const before = this.beats;
    const beats = this.length();
    this.beats = before;
    if (!this.take('=')) return undefined;
    const from = this.number();
    if (this.is('-') && this.peek(1).k === 'num') this.i += 2;
    return from * beats;
  }

  private fraction(): number {
    const t = this.peek();
    if (t.k === 'scm') {
      this.i++;
      const [, a, b] = /(\d+)\s*\.\s*(\d+)/.exec(t.v)!;
      return Number(a) / Number(b);
    }
    const a = this.number();
    return this.take('/') ? a / this.number() : a;
  }

  private tone(word: string): Tone | undefined {
    const name = noteName(word, this.lang);
    if (!name) return undefined;
    let octave = 0;
    for (; this.is("'") || this.is(','); this.i++) octave += this.is("'") ? 1 : -1;
    while (this.take('!') || this.take('?'));
    return { step: MIDDLE + name.letter + 7 * octave, alter: name.alter, octave };
  }

  private chord(): Music {
    const tones: Tone[] = [];
    while (!this.take('>')) {
      const t = this.next();
      if (t.k === 'end') throw new Error('a chord is not closed');
      if (t.k === 'cmd' && t.v === 'tweak') this.setting();
      const tone = t.k === 'word' ? this.tone(t.v) : undefined;
      if (!tone) continue;
      const signs: { finger?: number[]; tie?: boolean } = {};
      this.signs(signs);
      tones.push({ ...tone, finger: signs.finger?.[0], tie: signs.tie });
    }
    return this.sounding(tones);
  }

  private sounding(tones: Tone[], again = false): Music {
    const beats = this.length();
    const signs: { finger?: number[]; tie?: boolean; rest?: boolean } = {};
    this.signs(signs);
    // a rest can be written as a note, to say how high it stands; the note after it counts from there
    const music: Extract<Music, { t: 'tones' }> = { t: 'tones', tones, beats, tie: signs.tie, rest: signs.rest, ...(again ? { again } : {}) };
    if (tones.length === 1) tones[0].finger ??= signs.finger?.[0];
    else if (signs.finger?.length === tones.length) music.tones = this.inOrder(tones, signs.finger);
    this.last = music;
    return music;
  }

  /** Finger numbers written above or below a chord: they stand in the order of its notes, and nobody crosses fingers in a chord. */
  private inOrder(tones: Tone[], finger: number[]): Tone[] {
    const up = [...finger].sort((a, b) => a - b);
    return tones.map((t, i) => ({ ...t, finger: t.finger ?? (finger[0] > finger[finger.length - 1] ? up.reverse() : up)[i] }));
  }

  /** The music that a command like \grace or \times applies to. */
  private argument(): Music {
    for (let tries = 0; tries < 40; tries++) {
      const m = this.item();
      if (m) return m;
      if (this.is('}') || this.is('>>') || this.peek().k === 'end') break;
    }
    return { t: 'seq', of: [] };
  }

  private group(close: string): Music[] {
    const of: Music[] = [];
    while (!this.take(close)) {
      if (this.peek().k === 'end') throw new Error(`"${close}" is missing`);
      if (this.is(close === '}' ? '>>' : '}')) throw new Error(`"${close}" expected: ${this.context()}`);
      const m = this.item();
      if (m) of.push(m);
    }
    return of;
  }

  /** The next thing in the music, or undefined if it is nothing to play. */
  private item(): Music | undefined {
    const t = this.next();
    switch (t.k) {
      case 'word': {
        if (/^[rRs]$/.test(t.v)) return this.sounding([]);
        if (t.v === 'q') return this.sounding([], true);
        const tone = this.tone(t.v);
        return tone && this.sounding([tone]);
      }
      case 'num': // a length alone: the same notes again
        this.i--;
        return this.last && /^(1|2|4|8|16|32|64)$/.test(t.v) ? this.sounding([], true) : void this.i++;
      case 'sym':
        if (t.v === '{') return { t: 'seq', of: this.group('}') };
        if (t.v === '<<') return { t: 'sim', of: this.group('>>') };
        if (t.v === '<') return this.chord();
        if (t.v === '|') return { t: 'bar' };
        if (this.last && ('-^_'.includes(t.v) || t.v === '~')) {
          // after \p or the like
          this.i--;
          const signs: { finger?: number[]; tie?: boolean } = {};
          this.signs(signs);
          this.last.tie ||= signs.tie;
          if (this.last.tones.length === 1) this.last.tones[0].finger ??= signs.finger?.[0];
        }
        return undefined;
      case 'cmd':
        return this.command(t.v);
      default:
        return undefined;
    }
  }

  private command(v: string): Music | undefined {
    if (COMMANDS_WITH.value.has(v)) {
      if (this.take('markup', 'cmd')) this.markup();
      else for (this.i++; /^[.',]$/.test(this.peek().v); this.i++) if (this.peek().v === '.') this.i++; // Staff.TupletNumber, c''
      return undefined;
    }
    if (COMMANDS_WITH.block.has(v)) return void this.braces();
    switch (v) {
      case 'relative': {
        let from = this.version < 2.17 ? MIDDLE + 7 : MIDDLE + 3; // without a note: from middle C, later from the F below it
        if (this.peek().k === 'word') from = this.tone(this.next().v)!.step;
        const body = this.argument();
        this.relative(body, from);
        return { t: 'own', body };
      }
      case 'transpose': {
        const [from, to] = [this.tone(this.next().v)!, this.tone(this.next().v)!];
        const body = this.argument();
        this.transpose(body, to.step - from.step, pitchOf(to.step, to.alter) - pitchOf(from.step, from.alter));
        return { t: 'own', body };
      }
      case 'repeat': {
        const kind = this.next().v;
        const times = this.number();
        const body = this.argument();
        let endings: Music[] = [];
        if (this.take('alternative', 'cmd')) {
          if (this.take('<<')) endings = this.group('>>');
          else if (this.take('{')) endings = this.group('}').filter((m) => m.t !== 'bar');
        }
        return { t: 'repeat', times, volta: kind === 'volta', body, endings };
      }
      case 'times':
        return { t: 'scale', by: this.fraction(), body: this.argument() };
      case 'scaleDurations':
        return { t: 'scale', by: this.fraction(), body: this.argument() };
      case 'tuplet': {
        const by = 1 / this.fraction();
        if (this.peek().k === 'num') {
          const before = this.beats;
          this.length();
          this.beats = before;
        }
        return { t: 'scale', by, body: this.argument() };
      }
      case 'grace':
      case 'acciaccatura':
      case 'appoggiatura':
      case 'slashedGrace':
        return { t: 'grace', body: this.argument() };
      case 'afterGrace': {
        if (this.peek().k === 'num' || this.peek().k === 'scm') this.fraction();
        const main = this.argument();
        return { t: 'seq', of: [main, { t: 'grace', body: this.argument() }] };
      }
      case 'time': {
        while (this.peek().k === 'scm' || this.is(',') || (this.peek().k === 'num' && this.is(',', 'sym', 1))) this.i++;
        const num = this.number();
        this.take('/');
        return { t: 'time', sig: [num, this.number()] };
      }
      case 'partial': {
        const before = this.beats;
        const beats = this.length();
        this.beats = before;
        return { t: 'partial', beats };
      }
      case 'tempo': {
        const bpm = this.tempo();
        return bpm ? { t: 'tempo', bpm } : undefined;
      }
      case 'skip':
        return { t: 'tones', tones: [], beats: this.length() };
      case 'key':
        this.tone(this.next().v);
        return void this.i++;
      case 'new':
      case 'context': {
        const kind = this.next().v;
        const named = this.take('=');
        const name = named ? this.next().v : undefined;
        if (this.take('with', 'cmd')) this.braces();
        const body = this.argument();
        if (/^(Lyrics|ChordNames|FiguredBass|DrumStaff|Dynamics)$/.test(kind)) return this.sounds(body) && kind === 'Dynamics' ? body : undefined;
        return /^(Staff|RhythmicStaff|TabStaff)$/.test(kind) ? { t: 'staff', name: name ?? '', body } : body;
      }
      case 'change':
      case 'translator': {
        const kind = this.next().v;
        this.take('=');
        const name = this.next().v;
        return kind === 'Staff' ? { t: 'staff', name } : undefined;
      }
      case 'set':
      case 'override':
      case 'overrideProperty':
      case 'tweak':
        return void this.setting();
      case 'revert':
      case 'unset':
        this.i++;
        while (this.take('.')) this.i++;
        while (this.peek().k === 'scm' && this.peek().v.startsWith("'")) this.i++;
        return undefined;
      case 'shape':
        this.i++;
        this.i++;
        while (this.take('.')) this.i++;
        return undefined;
      case 'markup':
        return void this.markup();
      case 'partcombine':
      case 'partCombine':
        return { t: 'sim', of: [this.argument(), this.argument()] };
      case 'parallelMusic': {
        // bar by bar, in turns, for several variables
        const names = this.next().v.match(/[a-zA-Z]+/g) ?? [];
        const parts = names.map((): Music[] => []);
        const body = this.argument();
        let bar = 0;
        for (const m of body.t === 'seq' ? body.of : []) {
          parts[bar % names.length].push(m);
          if (m.t === 'bar') bar++;
        }
        names.forEach((name, i) => this.vars.set(name, { t: 'seq', of: parts[i] }));
        return undefined;
      }
      case 'unfoldRepeats':
        return { t: 'unfold', body: this.argument() };
      case 'applyMusic': {
        const how = this.next().v;
        const body = this.argument();
        return /unfold/.test(how) ? { t: 'unfold', body } : body;
      }
      case 'tag':
      case 'keepWithTag':
      case 'removeWithTag': {
        const tags: string[] = this.next().v.match(/[\w-]+/g) ?? [];
        const body = this.argument();
        return v === 'tag' ? { t: 'tag', tags, body } : this.filter(body, (x) => x.some((tag) => tags.includes(tag)) === (v === 'keepWithTag'));
      }
      case 'lyricmode':
      case 'addlyrics':
      case 'figuremode':
        return void this.braces();
      case 'rest':
        if (this.last) this.last.rest = true;
        return undefined;
      case 'finger':
        this.i--;
        if (this.last) {
          const signs: { finger?: number[] } = {};
          this.sign(signs);
          if (this.last.tones.length === 1) this.last.tones[0].finger ??= signs.finger?.[0];
        }
        return undefined;
    }
    const known = this.vars.get(v);
    if (!known) return undefined; // \f, \trill, \stemUp and the like
    if ('t' in known) {
      const copy = structuredClone(known);
      return this.empty(copy) ? undefined : copy;
    }
    const of: Music[] = [];
    for (const what of known.takes) {
      if (/ly:music\?/.test(what)) of.push(this.argument());
      else if (this.take('markup', 'cmd')) this.markup();
      else this.i += this.is('-') ? 2 : 1;
    }
    return of.length > 0 ? { t: 'seq', of } : undefined;
  }

  /** Leaves out what is written for another version of the piece. */
  private filter(m: Music, keep: (tags: string[]) => boolean): Music {
    const inside = (x: Music): Music => this.filter(x, keep);
    if (m.t === 'tag') return keep(m.tags) ? inside(m.body) : { t: 'seq', of: [] };
    if (m.t === 'seq' || m.t === 'sim') return { ...m, of: m.of.map(inside) };
    if (m.t === 'repeat') return { ...m, body: inside(m.body), endings: m.endings.map(inside) };
    return 'body' in m && m.body ? { ...m, body: inside(m.body) } : m;
  }

  private empty(m: Music): boolean {
    return (m.t === 'seq' || m.t === 'sim') && m.of.every((x) => this.empty(x));
  }

  /** \relative: each note is the nearest one to the note before (the first of a chord), its marks go on from there. */
  private relative(m: Music, from: number): number {
    switch (m.t) {
      case 'tones': {
        let at = from;
        for (const t of m.tones) {
          at += ((((t.step - at + 3) % 7) + 7) % 7) - 3 + 7 * t.octave;
          t.step = at;
        }
        return m.tones[0]?.step ?? from;
      }
      case 'seq':
      case 'sim':
        return m.of.reduce((at, x) => this.relative(x, at), from);
      case 'repeat': {
        const at = this.relative(m.body, from);
        return m.endings.reduce((now, e) => this.relative(e, now), at);
      }
      case 'own':
        return from;
      default:
        return 'body' in m && m.body ? this.relative(m.body, from) : from;
    }
  }

  private transpose(m: Music, steps: number, semitones: number): void {
    if (m.t === 'tones') {
      for (const t of m.tones) {
        const pitch = pitchOf(t.step, t.alter) + semitones;
        t.step += steps;
        t.alter = pitch - pitchOf(t.step, 0);
      }
    } else if (m.t === 'seq' || m.t === 'sim') m.of.forEach((x) => this.transpose(x, steps, semitones));
    else if ('body' in m && m.body) this.transpose(m.body, steps, semitones);
    if (m.t === 'repeat') m.endings.forEach((x) => this.transpose(x, steps, semitones));
  }
}

const NEAR = 1e-4;

/** Reads a source; `files` are the other files it includes, `pick` says which of its scores with a MIDI block to take. */
export function readLilypond(src: string, repeats: Repeats, files: Record<string, string> = {}, pick = 0): LyScore {
  const reader = new Reader(files);
  reader.read(src);
  const played = reader.scores.filter((s) => s.midi);
  const chosen = (played.length > 0 ? played : reader.scores)[pick];
  if (!chosen) throw new Error('there is no score in it');
  // a score that is only there for the MIDI file may not say which hand plays what; the printed one does
  if (!hasStaves(chosen.music)) chosen.music = reader.scores.find((s) => hasStaves(s.music))?.music ?? chosen.music;

  const out: LyScore = { notes: [], beats: 0, staves: [], timeSig: [4, 4], timeChanges: [], pickup: 0, bpm: chosen.bpm, graces: 0, repeats: 0, bars: [], unfolds: false };
  const open = new Map<string, LyNote>(); // tied to what follows
  let times = 0;
  let chord: Tone[] = [];

  const play = (m: Music, at: number, voice: { staff: string; scale: number; unfold: boolean }): number => {
    switch (m.t) {
      case 'tones': {
        const beats = m.beats * voice.scale;
        if (m.rest) return at + beats;
        if (m.again) m.tones = chord.map((t) => ({ ...t, finger: undefined }));
        if (m.tones.length > 0) chord = m.tones;
        for (const { step, alter, finger, tie } of m.tones) {
          const pitch = pitchOf(step, alter);
          const key = `${voice.staff}|${pitch}`;
          let note = open.get(key);
          open.delete(key);
          if (note && Math.abs(note.at + note.beats - at) < NEAR) note.beats += beats;
          else out.notes.push((note = { pitch, alter, at, beats, staff: voice.staff, ...(finger && finger <= 5 ? { finger } : {}) }));
          if (tie || m.tie) open.set(key, note);
        }
        return at + beats;
      }
      case 'seq':
        return m.of.reduce((now, x) => play(x, now, voice), at);
      case 'sim':
        return Math.max(at, ...m.of.map((x) => play(x, at, { ...voice })));
      case 'scale': {
        const { scale } = voice;
        voice.scale *= m.by;
        const end = play(m.body, at, voice);
        voice.scale = scale;
        return end;
      }
      case 'grace': {
        if (m.body.t !== 'seq' || m.body.of.some((x) => x.t !== 'tones' || x.tones.length > 0)) out.graces++;
        return at;
      }
      case 'own':
      case 'tag':
        return play(m.body, at, voice);
      case 'unfold':
        out.unfolds = true;
        return play(m.body, at, { ...voice, unfold: true });
      case 'staff':
        if (m.name !== undefined && m.body) {
          const name = m.name || voice.staff || `staff ${out.staves.length + 1}`; // one without a name inside another is the same
          if (!out.staves.includes(name)) out.staves.push(name);
          return play(m.body, at, { ...voice, staff: name });
        }
        voice.staff = m.name ?? voice.staff;
        return at;
      case 'repeat': {
        const { endings, body } = m;
        if (m.volta) out.repeats++;
        const again = (n: number, now: number) => {
          const ending = endings[Math.max(0, n - (m.times - endings.length))];
          const end = play(structuredClone(body), now, voice);
          return ending ? play(structuredClone(ending), end, voice) : end;
        };
        if (!m.volta || repeats === 'all' || (repeats === 'midi' && voice.unfold)) {
          let now = at;
          for (let n = 0; n < m.times; n++) now = again(n, now);
          return now;
        }
        if (repeats === 'none') return again(m.times - 1, at);
        return endings.reduce((now, e) => play(e, now, voice), play(body, at, voice));
      }
      case 'time':
        if (times++ === 0 || at < NEAR) out.timeSig = m.sig;
        else if (m.sig.join() !== out.timeSig.join() && !out.timeChanges.includes(at)) out.timeChanges.push(at);
        return at;
      case 'partial':
        // some MIDI scores begin with a few empty bars, so that the sound does not start all of a sudden
        if (at < NEAR || out.notes.length === 0) out.pickup = at + m.beats;
        return at;
      case 'tempo':
        out.bpm ??= m.bpm;
        return at;
      case 'bar':
        out.bars.push(at);
        return at;
    }
  };
  out.beats = play(chosen.music, 0, { staff: '', scale: 1, unfold: false });
  out.notes.sort((a, b) => a.at - b.at || a.pitch - b.pitch);
  if (out.pickup === 0) out.pickup = unsaidPickup(out);
  return out;
}

const hasStaves = (m: Music): boolean =>
  (m.t === 'staff' && m.name !== undefined && m.body !== undefined) ||
  ('of' in m ? m.of.some(hasStaves) : 'body' in m && m.body !== undefined && hasStaves(m.body));

/** Some sources start with a pickup and do not say so; the bar lines after it do. */
function unsaidPickup({ bars, timeSig: [num, den] }: LyScore): number {
  const len = (num * 4) / den;
  const rests = bars.map((at) => Math.round((at % len) * 1000) / 1000 % len);
  const count = (r: number) => rests.filter((x) => x === r).length;
  const common = [...new Set(rests)].sort((a, b) => count(b) - count(a))[0] ?? 0;
  return count(common) > bars.length * 0.9 ? common : 0;
}
