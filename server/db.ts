import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import type { NoteColors, Profile, ReadingMode } from '../shared/types';

export interface ProfileRow {
  id: number;
  name: string;
  avatar: string;
  reading_mode: ReadingMode;
  daily_goal_min: number;
  pin_hash: string | null;
  voice: number;
  note_colors: NoteColors;
}

export function openDb(path: string): DatabaseSync {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  // note_answer has the answers of both games: `card` is a card of the note game or a step of the copycat game.
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS profile (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      avatar TEXT NOT NULL DEFAULT '🐻',
      reading_mode TEXT NOT NULL DEFAULT 'pre',
      daily_goal_min INTEGER NOT NULL DEFAULT 10,
      pin_hash TEXT,
      voice INTEGER NOT NULL DEFAULT 1,
      note_colors TEXT NOT NULL DEFAULT 'fade',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS progress (
      profile_id INTEGER NOT NULL REFERENCES profile(id) ON DELETE CASCADE,
      lesson_id TEXT NOT NULL,
      stars INTEGER NOT NULL DEFAULT 0,
      best_accuracy REAL NOT NULL DEFAULT 0,
      attempts INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (profile_id, lesson_id)
    );
    CREATE TABLE IF NOT EXISTS attempt (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      profile_id INTEGER NOT NULL REFERENCES profile(id) ON DELETE CASCADE,
      lesson_id TEXT NOT NULL,
      stars INTEGER NOT NULL,
      accuracy REAL NOT NULL,
      steps INTEGER NOT NULL,
      wrong INTEGER NOT NULL,
      duration_s INTEGER NOT NULL,
      at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS practice_day (
      profile_id INTEGER NOT NULL REFERENCES profile(id) ON DELETE CASCADE,
      day TEXT NOT NULL,
      seconds INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (profile_id, day)
    );
    CREATE TABLE IF NOT EXISTS note_answer (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      profile_id INTEGER NOT NULL REFERENCES profile(id) ON DELETE CASCADE,
      card TEXT NOT NULL,
      ok INTEGER NOT NULL,
      at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS setting (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  `);
  // A database from before 0.9 has no such column yet.
  const columns = db.prepare('PRAGMA table_info(profile)').all() as { name: string }[];
  if (!columns.some((c) => c.name === 'note_colors')) db.exec("ALTER TABLE profile ADD COLUMN note_colors TEXT NOT NULL DEFAULT 'fade'");
  return db;
}

export const toProfile = (r: ProfileRow): Profile => ({
  id: r.id,
  name: r.name,
  avatar: r.avatar,
  readingMode: r.reading_mode,
  dailyGoalMin: r.daily_goal_min,
  hasPin: r.pin_hash !== null,
  voice: r.voice === 1,
  noteColors: r.note_colors,
});

export const localDay = (d = new Date()): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** The local day of a time stamp from the database, which is in UTC. */
export const dayOf = (at: string): string => localDay(new Date(`${at.replace(' ', 'T')}Z`));
