import { XMLParser } from 'fast-xml-parser';
import { unzipSync, strFromU8 } from 'fflate';
import { decodeText, handsFor, ImportError, layVoices, signIn, syllable, tidy, usual, type Bar, type Parsed, type Sung } from './common';
import type { Hand } from '../../shared/types';

interface El {
  name: string;
  attrs: Record<string, string>;
  kids: El[];
  text: string;
}

const STEP_PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** fast-xml-parser with preserveOrder returns nested arrays; turn that into a small tree. */
function toTree(nodes: any[]): El[] {
  const out: El[] = [];
  for (const node of nodes) {
    for (const key of Object.keys(node)) {
      if (key === ':@') continue;
      if (key === '#text') {
        out.push({ name: '#text', attrs: {}, kids: [], text: String(node[key]) });
        continue;
      }
      const attrs: Record<string, string> = {};
      for (const [k, v] of Object.entries(node[':@'] ?? {})) attrs[k.replace(/^@_/, '')] = String(v);
      const kids = toTree(Array.isArray(node[key]) ? node[key] : []);
      out.push({ name: key, attrs, kids: kids.filter((k) => k.name !== '#text'), text: kids.filter((k) => k.name === '#text').map((k) => k.text).join('') });
    }
  }
  return out;
}

const child = (e: El | undefined, name: string): El | undefined => e?.kids.find((k) => k.name === name);
const children = (e: El | undefined, name: string): El[] => e?.kids.filter((k) => k.name === name) ?? [];
const num = (e: El | undefined): number | undefined => {
  const v = e ? Number(e.text.trim()) : NaN;
  return Number.isFinite(v) ? v : undefined;
};
const walk = (e: El, fn: (x: El) => void) => {
  fn(e);
  e.kids.forEach((k) => walk(k, fn));
};

/** The syllables under a note, one for each verse; a hyphen shows that the word goes on. */
function versesOf(note: El): Sung['verses'] {
  const out: (string | undefined)[] = [];
  children(note, 'lyric').forEach((l, i) => {
    const text = syllable(children(l, 'text').map((t) => t.text.trim()).filter(Boolean).join(' '));
    const goesOn = /^(begin|middle)$/.test(children(l, 'syllabic').at(-1)?.text.trim() ?? '');
    if (text) out[(Number(l.attrs.number) || i + 1) - 1] ??= goesOn ? `${text}-` : text;
  });
  return out.length > 0 ? out : undefined;
}

function readXml(buf: Uint8Array): string {
  if (buf[0] === 0x50 && buf[1] === 0x4b) {
    let files: Record<string, Uint8Array>;
    try {
      files = unzipSync(buf, { filter: (f) => f.originalSize < 30_000_000 });
    } catch {
      throw new ImportError('That .mxl file could not be unzipped.');
    }
    let root: string | undefined;
    if (files['META-INF/container.xml']) {
      const m = /full-path="([^"]+)"/.exec(strFromU8(files['META-INF/container.xml']));
      if (m && files[m[1]]) root = m[1];
    }
    root ??= Object.keys(files).find((f) => /\.(xml|musicxml)$/i.test(f) && !f.startsWith('META-INF/'));
    if (!root) throw new ImportError('The .mxl file has no score inside.');
    return decodeText(files[root]);
  }
  return decodeText(buf);
}

export function parseMusicXml(buf: Uint8Array, fileName: string): Parsed {
  const xml = readXml(buf);
  const parser = new XMLParser({ preserveOrder: true, ignoreAttributes: false, attributeNamePrefix: '@_', trimValues: true, processEntities: true });
  let tree: El[];
  try {
    tree = toTree(parser.parse(xml));
  } catch {
    throw new ImportError('That file is not valid MusicXML.');
  }
  const score = tree.find((e) => e.name === 'score-partwise' || e.name === 'score-timewise');
  if (!score) throw new ImportError('That XML file is not a MusicXML score.');
  if (score.name === 'score-timewise') throw new ImportError('Time-wise MusicXML is not supported; export it as part-wise.');

  const warnings: string[] = [];
  const title = child(child(score, 'work'), 'work-title')?.text.trim() || child(score, 'movement-title')?.text.trim() || fileName.replace(/\.[^.]+$/, '');
  const composer = children(child(score, 'identification'), 'creator').find((c) => c.attrs.type === 'composer')?.text.trim();

  let bpm: number | undefined;
  let timeSig: [number, number] | undefined;
  let graces = 0;
  let timeChanges = 0;
  const parts = children(score, 'part');
  if (parts.length === 0) throw new ImportError('The score has no parts.');

  const perPart: { bars: Bar[]; staves: number }[] = [];
  for (const part of parts) {
    const bars: Bar[] = [];
    let divisions = 1;
    let staves = 1;
    let endings: number[] | undefined;
    const tieOpen = new Map<string, Sung>();
    for (const measure of children(part, 'measure')) {
      const bar: Bar = { notes: [], beats: 0 };
      let pos = 0; // divisions since measure start
      let furthest = 0;
      let lastOnset = 0;
      let sung: Sung['verses']; // a syllable belongs to the whole chord: it goes to the first note that is not only held on
      for (const el of measure.kids) {
        if (el.name === 'attributes') {
          divisions = num(child(el, 'divisions')) ?? divisions;
          staves = num(child(el, 'staves')) ?? staves;
          const t = child(el, 'time');
          const b = num(child(t, 'beats'));
          const bt = num(child(t, 'beat-type'));
          if (t && b && bt) {
            if (timeSig && (timeSig[0] !== b || timeSig[1] !== bt)) timeChanges++;
            timeSig ??= [b, bt];
          }
        } else if (el.name === 'direction' || el.name === 'sound') {
          const words: string[] = [];
          walk(el, ({ name, attrs, text }) => {
            if (name === 'words') words.push(text);
            if (name === 'segno') bar.segno ??= pos / divisions;
            if (name !== 'sound') return;
            if (attrs.tempo && bpm === undefined) bpm = Number(attrs.tempo);
            if (attrs.segno) bar.segno ??= pos / divisions;
            if (attrs.dacapo || attrs.dalsegno) bar.jump = attrs.dacapo ? 'capo' : 'segno';
            if (attrs.fine) bar.fine = true;
            if (attrs.tocoda) bar.toCoda = true;
            if (attrs.coda) bar.coda = true;
          });
          Object.assign(bar, signIn(words.join(' '))); // what is printed counts more than what the program played
        } else if (el.name === 'barline') {
          const sign = child(el, 'repeat');
          if (sign?.attrs.direction === 'forward') bar.open = true;
          if (sign?.attrs.direction === 'backward') Object.assign(bar, { close: true, times: Number(sign.attrs.times) || undefined });
          const ending = child(el, 'ending');
          if (ending?.attrs.type === 'start') endings = (ending.attrs.number ?? '1').split(/[^\d]+/).map(Number).filter(Boolean);
          if (endings) bar.endings = endings;
          if (ending && ending.attrs.type !== 'start') endings = undefined;
        } else if (el.name === 'backup') {
          pos -= num(child(el, 'duration')) ?? 0;
        } else if (el.name === 'forward') {
          pos += num(child(el, 'duration')) ?? 0;
          furthest = Math.max(furthest, pos);
        } else if (el.name === 'note') {
          if (child(el, 'grace')) {
            graces++;
            continue;
          }
          const dur = num(child(el, 'duration')) ?? 0;
          const isChord = !!child(el, 'chord');
          const onset = isChord ? lastOnset : pos;
          if (!isChord) [lastOnset, sung] = [pos, undefined];
          sung ??= versesOf(el);
          if (!child(el, 'cue') && child(el, 'pitch')) {
            const p = child(el, 'pitch')!;
            const alter = Math.round(num(child(p, 'alter')) ?? 0);
            const pitch = (num(child(p, 'octave')) ?? 4) * 12 + 12 + (STEP_PC[child(p, 'step')?.text.trim() ?? 'C'] ?? 0) + alter;
            const staff = num(child(el, 'staff')) ?? 1;
            const hand: Hand = staves >= 2 ? (staff === 1 ? 'R' : 'L') : 'R';
            const fingText = children(child(child(el, 'notations'), 'technical'), 'fingering')[0]?.text.trim();
            const finger = fingText && /^[1-5]$/.test(fingText) ? Number(fingText) : undefined;
            const tieKey = `${staff}|${pitch}`;
            const ties = children(el, 'tie').map((t) => t.attrs.type);
            const open = tieOpen.get(tieKey);
            if (ties.includes('stop') && open) {
              open.beats += dur / divisions;
              if (!ties.includes('start')) tieOpen.delete(tieKey);
            } else {
              const note: Sung = { pitch, at: onset / divisions, beats: dur / divisions, hand, finger, alter: usual(pitch, alter), verses: sung };
              sung = undefined;
              bar.notes.push(note);
              if (ties.includes('start')) tieOpen.set(tieKey, note);
            }
          }
          if (!isChord) pos += dur;
          furthest = Math.max(furthest, pos);
        }
      }
      bar.beats = furthest / divisions;
      if (endings) bar.endings = endings; // a bar in the middle of an ending has no bracket of its own
      bars.push(bar);
    }
    perPart.push({ bars, staves });
  }

  // Which hand does each part belong to?
  const played = layVoices(perPart.map((p) => p.bars), timeSig ?? [4, 4], warnings);
  let withNotes = perPart.map((p, i) => ({ staves: p.staves, notes: played[i] })).filter((p) => p.notes.length > 0);
  if (withNotes.length === 0) throw new ImportError('The score has no notes.');
  const piano = withNotes.find((p) => p.staves >= 2);
  if (piano && withNotes.length > 1) {
    warnings.push(`Only the piano part was imported; ${withNotes.length - 1} other ${withNotes.length === 2 ? 'part was' : 'parts were'} left out.`);
    withNotes = [piano];
  }
  if (withNotes.length > 2) warnings.push(`${withNotes.length} parts were merged; this looks like more than a piano piece.`);
  const hands = handsFor(withNotes.map((p) => ({ pitches: p.notes.map((n) => n.pitch) })));
  const all = withNotes.flatMap((p, i) => (p.staves >= 2 ? p.notes : p.notes.map((n) => ({ ...n, hand: hands[i](n.pitch) }))));

  if (bpm === undefined || !(bpm > 0)) {
    bpm = 100;
    warnings.push('The file gives no tempo, so 100 beats per minute is assumed. Change it if it sounds wrong.');
  }
  if (graces) warnings.push(`${graces} grace notes were skipped.`);
  if (timeChanges) warnings.push('The time signature changes during the piece; the first one is used for bar lines.');
  const notes = tidy(all, warnings);
  if (notes.length === 0) throw new ImportError('The score has no notes in the piano range.');
  return { title, composer, bpm: Math.min(240, Math.max(30, Math.round(bpm))), timeSig: timeSig ?? [4, 4], notes, warnings };
}
