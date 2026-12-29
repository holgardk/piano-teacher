import { estimateLevel } from '../../shared/difficulty';
import type { Song } from '../../shared/types';
import { parseAbc } from './abc';
import { cleanTitle, decodeText, ImportError, type Parsed } from './common';
import { parseMidi } from './midi';
import { parseMusicXml } from './musicxml';

export { ImportError } from './common';

export const MAX_FILE_BYTES = 8 * 1024 * 1024;

export type SongKind = Exclude<Song['source'], 'builtin'>;

export function sniff(buf: Uint8Array): SongKind {
  const head = String.fromCharCode(...buf.slice(0, 4));
  if (head === 'MThd') return 'midi';
  if (head.startsWith('PK') || /^\s*(<\?xml|<score-|<!DOCTYPE|<!--)/.test(decodeText(buf.slice(0, 64)))) return 'musicxml';
  if (/^K:/m.test(decodeText(buf))) return 'abc';
  throw new ImportError('Unknown file type. Use a MIDI (.mid), MusicXML (.musicxml, .xml, .mxl) or ABC (.abc) file.');
}

export const slug = (s: string): string =>
  s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'song';

/** Read an uploaded file into a library song (without an id; the store picks one). */
export function importSong(buf: Uint8Array, fileName: string): Omit<Song, 'id'> & { slugBase: string } {
  if (buf.length > MAX_FILE_BYTES) throw new ImportError('That file is too big (8 MB limit).');
  const kind = sniff(buf);
  const parsed: Parsed = kind === 'midi' ? parseMidi(buf, fileName) : kind === 'abc' ? parseAbc(decodeText(buf), fileName) : parseMusicXml(buf, fileName);
  const level = estimateLevel(parsed);
  const title = cleanTitle(parsed.title ?? fileName).slice(0, 80);
  return {
    slugBase: slug(title),
    title,
    composer: parsed.composer?.slice(0, 80),
    source: kind,
    bpm: parsed.bpm,
    timeSig: parsed.timeSig,
    notes: parsed.notes,
    level,
    autoLevel: level,
    addedAt: new Date().toISOString(),
    warnings: parsed.warnings.length ? parsed.warnings : undefined,
  };
}
