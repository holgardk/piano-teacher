import { useEffect } from 'preact/hooks';
import { say } from '../audio';
import { localDay } from '../common';
import type { Profile } from '../../../shared/types';

const TEXT = 'Sit up tall. Feet flat. Soft shoulders. Hands like you are holding a soft bubble.';
const POINTS = [
  { icon: '🪑', text: 'Sit up tall' },
  { icon: '🦶', text: 'Feet flat' },
  { icon: '😌', text: 'Soft shoulders' },
  { icon: '🫧', text: 'Hands round, holding a soft bubble' },
];

const keyOf = (profileId: number) => `posture-${profileId}`;

/** True when this child has already done the posture check today. */
export function postureDone(profileId: number): boolean {
  try {
    return localStorage.getItem(keyOf(profileId)) === localDay();
  } catch {
    return false;
  }
}

/** Shown once a day before the first song: a quick "sit like a pianist" check. */
export function Posture({ profile, onReady, onSkip }: { profile: Profile; onReady: () => void; onSkip: () => void }) {
  useEffect(() => { say('posture', TEXT, profile.voice); }, []);
  const done = () => {
    try { localStorage.setItem(keyOf(profile.id), localDay()); } catch { /* private window: it will just ask again */ }
    onReady();
  };
  return (
    <div class="screen">
      <div class="row"><div class="grow" /><button class="icon-btn" aria-label="Skip" onClick={onSkip}>✕</button></div>
      <div class="center grow">
        <h1>Sit like a pianist</h1>
        <div class="posture">
          {POINTS.map((p) => (
            <div class="point"><span class="ic">{p.icon}</span>{profile.readingMode === 'pre' ? null : <span>{p.text}</span>}</div>
          ))}
        </div>
        <button class="big-btn" onClick={done}>✔ I'm ready!</button>
      </div>
    </div>
  );
}
