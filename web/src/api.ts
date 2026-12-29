import type { Climbs, CopyRound } from '../../shared/copycat';
import type { CardStates, NoteRound } from '../../shared/notes';
import type { PlanStep } from '../../shared/plan';
import type { AttemptResult, KeyColors, Lesson, LessonSummary, Profile, SongSummary, Summary } from '../../shared/types';

let parentToken = '';
export const setParentToken = (t: string) => (parentToken = t);
export const hasParentToken = () => parentToken !== '';

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = body === undefined ? {} : { 'content-type': 'application/json' };
  if (parentToken) headers['x-parent-token'] = parentToken;
  const r = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.error ?? `HTTP ${r.status}`), { status: r.status });
  return data as T;
}

/** Results that are still on their way to the server. What is worked out from them waits, or it would be out of date. */
let sending: Promise<unknown> = Promise.resolve();
const send = (path: string, body: unknown) => {
  const sent = call<{ ok: true }>('POST', path, body);
  sending = Promise.allSettled([sending, sent]);
  return sent;
};

export interface ParentOverview {
  summaries: Summary[];
  /** the note game, in the order of the summaries */
  notes: CardStates[];
  /** the copycat game, in the same order */
  copycat: Climbs[];
  recent: { profileId: number; lessonId: string; stars: number; accuracy: number; wrong: number; durationS: number; at: string }[];
  lessons: { id: string; title: string }[];
}

export const api = {
  health: () => call<{ ok: boolean; node: boolean }>('GET', '/api/health'),
  profiles: () => call<Profile[]>('GET', '/api/profiles'),
  createProfile: (b: Partial<Profile>) => call<Profile>('POST', '/api/profiles', b),
  patchProfile: (id: number, b: Record<string, unknown>) => call<Profile>('PATCH', `/api/profiles/${id}`, b),
  deleteProfile: (id: number) => call<{ ok: true }>('DELETE', `/api/profiles/${id}`),
  verifyPin: (id: number, pin: string) => call<{ ok: true }>('POST', `/api/profiles/${id}/verify-pin`, { pin }),
  lessons: (profileId: number) => call<LessonSummary[]>('GET', `/api/lessons?profileId=${profileId}`),
  lesson: (id: string) => call<Lesson>('GET', `/api/lessons/${id}`),
  best: (lessonId: string, profileId: number) => call<{ learn: number; beat: Record<string, number> }>('GET', `/api/lessons/${lessonId}/best?profileId=${profileId}`),
  songs: (profileId: number) => call<SongSummary[]>('GET', `/api/songs?profileId=${profileId}`),
  patchSong: (id: string, b: { title?: string; composer?: string; level?: number; license?: string }) => call<SongSummary>('PATCH', `/api/songs/${id}`, b),
  deleteSong: (id: string) => call<{ ok: true }>('DELETE', `/api/songs/${id}`),
  /** Send a MIDI or MusicXML file; the server reads it, estimates the level and saves it. */
  importSong: async (file: File): Promise<SongSummary> => {
    const r = await fetch(`/api/songs/import?name=${encodeURIComponent(file.name)}`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream', 'x-parent-token': parentToken },
      body: await file.arrayBuffer(),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error ?? `HTTP ${r.status}`);
    return data as SongSummary;
  },
  attempt: (profileId: number, r: AttemptResult) => send('/api/attempts', { profileId, ...r }),
  /** Time at the piano; `free` when it was free play. */
  practice: (profileId: number, seconds: number, free = false) => send('/api/practice', { profileId, seconds, free }),
  /** How well a child knows the cards of the note game. */
  notes: (id: number) => sending.then(() => call<CardStates>('GET', `/api/profiles/${id}/notes`)),
  noteRound: (profileId: number, answers: NoteRound['answers'], seconds: number) => send('/api/notes', { profileId, answers, seconds }),
  copycat: (id: number) => sending.then(() => call<Climbs>('GET', `/api/profiles/${id}/copycat`)),
  copyRound: (profileId: number, answers: CopyRound['answers'], seconds: number) => send('/api/copycat', { profileId, answers, seconds }),
  summary: (id: number) => sending.then(() => call<Summary>('GET', `/api/profiles/${id}/summary`)),
  plan: (id: number) => sending.then(() => call<PlanStep[]>('GET', `/api/profiles/${id}/plan`)),
  settings: () => call<{ keyColors: KeyColors; clips: string[] }>('GET', '/api/settings'),
  saveSettings: (keyColors: KeyColors) => call<{ ok: true }>('PUT', '/api/settings', { keyColors }),
  parentStatus: () => call<{ configured: boolean }>('GET', '/api/parent/status'),
  parentSetup: (pin: string) => call<{ token: string }>('POST', '/api/parent/setup', { pin }),
  parentLogin: (pin: string) => call<{ token: string }>('POST', '/api/parent/login', { pin }),
  overview: () => call<ParentOverview>('GET', '/api/parent/overview'),
};
