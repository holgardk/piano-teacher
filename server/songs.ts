import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { estimateLevel, features, henleGrade } from '../shared/difficulty';
import type { Song } from '../shared/types';

const ID = /^[a-z0-9-]{1,60}$/;

/** The estimate improves between versions: an imported song follows it, unless a grown-up chose the level. */
const relevel = (s: Song): Song => {
  const autoLevel = estimateLevel(s);
  return { ...s, autoLevel, level: s.level === s.autoLevel ? autoLevel : s.level };
};

/** Built-in songs ship with the app (read-only); imported songs live as one JSON file each in the data folder. */
export class SongStore {
  private songs = new Map<string, Song>();
  private grades = new WeakMap<Song, number>();

  constructor(
    private readonly builtinDir: string,
    private readonly userDir: string,
  ) {
    mkdirSync(userDir, { recursive: true });
    for (const dir of [builtinDir, userDir]) {
      if (!existsSync(dir)) continue;
      for (const f of readdirSync(dir).filter((x) => x.endsWith('.json'))) {
        try {
          const s = JSON.parse(readFileSync(join(dir, f), 'utf8')) as Song;
          if (!ID.test(s.id) || !Array.isArray(s.notes) || s.notes.length === 0) throw new Error('bad song');
          if (dir === userDir && this.songs.get(s.id)?.source === 'builtin') continue; // a built-in id cannot be shadowed
          this.songs.set(s.id, dir === userDir ? relevel(s) : s);
        } catch (e) {
          console.warn(`skipping song file ${f}: ${(e as Error).message}`);
        }
      }
    }
  }

  /** From easy to hard, also within a level. */
  list(): Song[] {
    const grade = (s: Song) => this.grades.get(s) ?? this.grades.set(s, henleGrade(features(s))).get(s)!;
    return [...this.songs.values()].sort((a, b) => a.level - b.level || grade(a) - grade(b));
  }

  get(id: string): Song | undefined {
    return this.songs.get(id);
  }

  /** Pick a free id from the slug, save the song, return it. */
  add(song: Omit<Song, 'id'> & { slugBase?: string }): Song {
    const base = (song.slugBase ?? 'song').slice(0, 48) || 'song';
    let id = base;
    for (let n = 2; this.songs.has(id); n++) id = `${base}-${n}`;
    const { slugBase: _drop, ...rest } = song;
    const full: Song = { ...rest, id };
    this.write(full);
    this.songs.set(id, full);
    return full;
  }

  update(id: string, patch: Partial<Pick<Song, 'title' | 'composer' | 'level' | 'license'>>): Song | undefined {
    const s = this.songs.get(id);
    if (!s || s.source === 'builtin') return undefined;
    const next: Song = { ...s, ...patch };
    this.write(next);
    this.songs.set(id, next);
    return next;
  }

  remove(id: string): boolean {
    const s = this.songs.get(id);
    if (!s || s.source === 'builtin') return false;
    unlinkSync(join(this.userDir, `${id}.json`));
    this.songs.delete(id);
    return true;
  }

  private write(s: Song): void {
    const tmp = join(this.userDir, `${s.id}.json.tmp`);
    writeFileSync(tmp, JSON.stringify(s));
    renameSync(tmp, join(this.userDir, `${s.id}.json`));
  }
}
