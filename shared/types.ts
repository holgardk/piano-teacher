// Shared between server, web app and tools.

/** One key event from any input source. `t` is milliseconds on the sender's clock. */
export type InputEvent =
  | { type: 'on'; pitch: number; vel: number; t: number; source: InputSource }
  | { type: 'off'; pitch: number; t: number; source: InputSource }
  | { type: 'cc'; cc: number; value: number; t: number; source: InputSource };

export type InputSource = 'node' | 'webmidi' | 'touch' | 'mouse' | 'keyboard';

/** Wire format used by the Piano Node bridge: JSON text frames. */
export type NodeMessage =
  | { type: 'on'; pitch: number; vel: number; t: number }
  | { type: 'off'; pitch: number; t: number }
  | { type: 'cc'; cc: number; value: number; t: number }
  | { type: 'hello'; name: string; port?: string }
  | { type: 'ping'; t: number };

/** Pushed from the hub to every app client. */
export type HubMessage =
  | { type: 'event'; event: InputEvent }
  | { type: 'node'; connected: boolean; name?: string; port?: string }
  | { type: 'pong'; t: number; now: number };

export type ReadingMode = 'pre' | 'early' | 'standard';
/** The written notes in the songs: black once the child knows them, always in the colors of the keys, or always black. */
export const NOTE_COLORS = ['fade', 'color', 'black'] as const;
export type NoteColors = (typeof NOTE_COLORS)[number];

export interface Profile {
  id: number;
  name: string;
  avatar: string;
  readingMode: ReadingMode;
  dailyGoalMin: number;
  hasPin: boolean;
  voice: boolean;
  noteColors: NoteColors;
}

export interface LessonStep {
  /** MIDI pitches that must sound together for this step (one pitch for single notes). */
  pitches: number[];
  /** Finger numbers 1 (thumb) to 5 (same order as `pitches`), shown on the key. 0 where the right finger is not certain. */
  finger?: number[];
  /** Length in beats (quarter note = 1). Used by the keep-the-beat mode. Default 1. */
  beats?: number;
  /** 'position' = "put your hand on the keys": all five pitches held at once, never scored. */
  kind?: 'position';
  /** Syllable or word sung on this note (songs with lyrics). */
  word?: string;
  /** Onset in beats from the start of the piece. When absent, steps follow one another by `beats`. */
  at?: number;
  /** Length in beats per pitch (same order as `pitches`); `beats` is the shortest. */
  lens?: number[];
  /** Which hand plays each pitch (same order as `pitches`). Default: the right hand. */
  hands?: Hand[];
  /** Written accidental per pitch (-1 flat, 0 none, 1 sharp). Only present when a note is not simply "black keys are sharps". */
  alters?: number[];
}

export type Hand = 'R' | 'L';

export type PlayMode = 'learn' | 'beat';

/** Which keys light up while learning: always, after a pause or a mistake, or never. */
export type Help = 'full' | 'some' | 'none';

export interface Lesson {
  id: string;
  unit: number;
  order: number;
  title: string;
  icon: string;
  /** Spoken or shown per reading mode. */
  say: { intro: string; success: string; tip?: string };
  /** Visible key range (MIDI numbers), inclusive. */
  range: [number, number];
  /** Tempo for keep-the-beat mode. Slow by default for young beginners. */
  bpm?: number;
  /** The five keys under the right hand, for its picture: from the thumb up. Without it that picture is not shown. */
  hand?: number[];
  /** The five keys under the left hand: from the little finger up. */
  leftHand?: number[];
  steps: LessonStep[];
  /** Set on lessons made from the music library. */
  songId?: string;
  /** For the bar lines and the metronome. Without it: 4/4 and no bar lines. */
  timeSig?: [number, number];
  /** The lesson for the next part of the same piece, if there is one. */
  nextId?: string;
}

/** A piece from the library: notes with absolute timing, both hands. */
export interface SongNote {
  pitch: number;
  /** onset in beats (quarter note = 1) */
  at: number;
  beats: number;
  hand: Hand;
  /** fingering written in the source file (MusicXML), if any */
  finger?: number;
  /** written accidental (-1 flat, 1 sharp, ...), only stored when it is not simply "black keys are sharps" */
  alter?: number;
  /** syllable or word sung on this note (first verse) */
  word?: string;
}

export interface Song {
  id: string;
  title: string;
  composer?: string;
  /** where it came from and under which terms it may be used */
  license?: string;
  source: 'builtin' | 'midi' | 'musicxml' | 'abc';
  /** an emoji that tells the song to children who cannot read its title yet */
  icon?: string;
  bpm: number;
  timeSig: [number, number];
  notes: SongNote[];
  /** 1 (first songs) to 10 (master) */
  level: number;
  /** what the analyzer said, kept so a parent override can be undone */
  autoLevel: number;
  addedAt?: string;
  /** things the importer could not represent (repeats, tuplets, ...) */
  warnings?: string[];
}

export const TIERS: { name: string; from: number; to: number; icon: string }[] = [
  { name: 'Beginner', from: 1, to: 2, icon: '🌱' },
  { name: 'Elementary', from: 3, to: 4, icon: '🌿' },
  { name: 'Intermediate', from: 5, to: 6, icon: '🌳' },
  { name: 'Advanced', from: 7, to: 8, icon: '🏔️' },
  { name: 'Expert', from: 9, to: 9, icon: '🚀' },
  { name: 'Master', from: 10, to: 10, icon: '👑' },
];
export const tierOf = (level: number) => TIERS.find((t) => level >= t.from && level <= t.to) ?? TIERS[0];

export interface SongSummary {
  id: string;
  title: string;
  composer?: string;
  level: number;
  autoLevel: number;
  source: Song['source'];
  icon?: string;
  /** the family's own picture for it: /pics/<pic> */
  pic?: string;
  license?: string;
  hands: 'R' | 'L' | 'RL';
  bars: number;
  /** the parts that have something to play, per hand choice; empty when the piece is played whole */
  parts: { R: number[]; L: number[]; RL: number[] };
  /** best learn stars of those parts, in the same order */
  partStars: { R: number[]; L: number[]; RL: number[] };
  /** pitch range in semitones for each way of playing */
  span: { R: number; L: number; RL: number };
  /** best learn stars per hand choice */
  stars: { R: number; L: number; RL: number };
  beatStars: { R: number; L: number; RL: number };
  warnings?: string[];
}

export interface LessonSummary {
  id: string;
  unit: number;
  order: number;
  title: string;
  icon: string;
  hands: 'R' | 'L' | 'RL';
  stars: number;
  beatStars: number;
  locked: boolean;
}

export interface AttemptResult {
  lessonId: string;
  mode?: PlayMode;
  /** keep-the-beat tempo as a fraction of the written tempo (0.6, 0.8 or 1) */
  speed?: number;
  stars: number;
  accuracy: number;
  steps: number;
  wrong: number;
  durationS: number;
}

export interface Summary {
  profile: Profile;
  todaySeconds: number;
  goalSeconds: number;
  streakDays: number;
  weekSeconds: number[];
  totalStars: number;
}

/** Colors per pitch class (0 = C). Matches the helper stickers on the real keys. */
export type KeyColors = string[];
export const DEFAULT_KEY_COLORS: KeyColors = [
  '#e63946', // C red
  '#9b9b9b', // C#
  '#f4a261', // D orange
  '#9b9b9b', // D#
  '#f6d743', // E yellow
  '#4caf50', // F green
  '#9b9b9b', // F#
  '#2a7de1', // G blue
  '#9b9b9b', // G#
  '#8e5bd4', // A purple
  '#9b9b9b', // A#
  '#ec6aa8', // B pink
];

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const isBlack = (pitch: number): boolean => [1, 3, 6, 8, 10].includes(((pitch % 12) + 12) % 12);
