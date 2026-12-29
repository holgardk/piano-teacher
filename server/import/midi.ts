import tonejs from '@tonejs/midi';
import { alterIn, bestKey, fillGaps, handsFor, ImportError, MAX_NOTES, tidy, usual, type Parsed } from './common';
import type { SongNote } from '../../shared/types';

// @tonejs/midi is CommonJS: a named import works under some loaders and crashes under plain Node ESM.
const { Midi } = tonejs;
type Midi = InstanceType<typeof Midi>;

/** The library names a key signature by its major key, whatever the mode. In order: 7 flats to 7 sharps. */
const KEY_NAMES = ['Cb', 'Gb', 'Db', 'Ab', 'Eb', 'Bb', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#'];

export function parseMidi(buf: Uint8Array, fileName: string): Parsed {
  let midi: Midi;
  try {
    midi = new Midi(buf);
  } catch {
    throw new ImportError('That file could not be read as a MIDI file.');
  }
  const warnings: string[] = [];
  let tracks = midi.tracks.filter((t) => t.notes.length > 0 && !t.instrument.percussion && t.channel !== 9);
  if (tracks.length === 0) throw new ImportError('The MIDI file has no piano notes in it.');
  const piano = tracks.filter((t) => t.instrument.family === 'piano');
  if (tracks.length > 2 && piano.length > 0 && piano.length < tracks.length) {
    const others = [...new Set(tracks.filter((t) => !piano.includes(t)).map((t) => t.instrument.name))];
    warnings.push(`Only the piano was imported. Left out: ${others.slice(0, 5).join(', ')}${others.length > 5 ? ', ...' : ''}.`);
    tracks = piano;
  }
  if (tracks.reduce((sum, t) => sum + t.notes.length, 0) > MAX_NOTES * 2) throw new ImportError(`That piece has too many notes (the limit is ${MAX_NOTES}).`);
  const ppq = midi.header.ppq || 480;
  const bpm = Math.round(midi.header.tempos[0]?.bpm ?? 120);
  if (midi.header.tempos.some((t) => Math.abs(t.bpm - bpm) > bpm * 0.15)) warnings.push('The tempo changes during the piece; the first tempo is used throughout.');
  const sigs = midi.header.timeSignatures.filter((s) => s.timeSignature.length === 2 && s.timeSignature[0] > 0 && s.timeSignature[1] > 0);
  const barOf = (s: (typeof sigs)[number]) => (s.timeSignature[0] * 4) / s.timeSignature[1];
  // a pickup is often written as one short bar with its own time signature: 1/4, then 3/4
  let lead = 0;
  if (sigs.length > 1 && barOf(sigs[0]) < barOf(sigs[1]) && Math.abs(sigs[1].ticks / ppq - barOf(sigs[0])) < 0.01) {
    lead = barOf(sigs[1]) - barOf(sigs[0]);
    sigs.shift();
  }
  const timeSig: [number, number] = sigs[0] ? [sigs[0].timeSignature[0], sigs[0].timeSignature[1]] : [4, 4];
  if (sigs.some((s) => s.timeSignature.join() !== timeSig.join())) warnings.push('The time signature changes during the piece; the first one is used.');
  if (tracks.length > 6) warnings.push(`${tracks.length} tracks were merged; this looks like more than a piano piece.`);

  const hands = handsFor(tracks.map((t) => ({ name: t.name, pitches: t.notes.map((n) => n.midi) })));
  const raw: SongNote[] = tracks.flatMap((t, i) => t.notes.map((n) => ({ pitch: n.midi, at: lead + n.ticks / ppq, beats: n.durationTicks / ppq, hand: hands[i](n.midi) })));
  const notes = tidy(raw, warnings);
  if (notes.length === 0) throw new ImportError('The MIDI file has no notes in the piano range.');
  fillGaps(notes);
  // MIDI has no sharps and flats, only keys; many files leave the key signature at C, which says nothing
  const keys = midi.header.keySignatures.map((k) => ({ at: lead + k.ticks / ppq, key: KEY_NAMES.indexOf(k.key) - 7 })).filter((k) => k.key >= -7);
  const guess = keys.some((k) => k.key !== 0) ? undefined : bestKey(notes);
  for (const n of notes) {
    const key = guess ?? keys.findLast((k) => k.at <= n.at + 1e-6)?.key ?? 0;
    const alter = usual(n.pitch, alterIn(key, n.pitch));
    if (alter !== undefined) n.alter = alter;
  }
  return { title: midi.name?.trim() || fileName.replace(/\.[^.]+$/, ''), bpm: Math.min(240, Math.max(30, bpm)), timeSig, notes, warnings };
}
