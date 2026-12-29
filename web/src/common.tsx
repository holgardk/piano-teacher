import { useEffect, useState } from 'preact/hooks';
import { useHubStatus } from './bus';
import type { Profile, ReadingMode } from '../../shared/types';

export const AVATARS = ['🦁', '🐻', '🐼', '🦊', '🐯', '🐸', '🦄', '🐙', '🐱', '🐶', '🚀', '⚽'];

export function Stars({ n, of = 3 }: { n: number; of?: number }) {
  return (
    <span class="stars" aria-label={`${n} of ${of} stars`}>
      {Array.from({ length: of }, (_, i) => (i < n ? '★' : <span class="off">★</span>))}
    </span>
  );
}

export function PianoBadge() {
  const s = useHubStatus();
  if (!s.hub) return <span class="pill off">📡 Looking for server…</span>;
  if (s.node || s.midi === 'on') return <span class="pill ok">🎹 Piano connected</span>;
  const why = {
    off: 'Piano not found · touch keys work',
    waiting: 'Plug in the piano and switch it on',
    denied: 'Ask a grown-up: the browser blocks the piano',
    unsupported: 'Ask a grown-up: this browser cannot hear a piano',
  };
  return <span class="pill off">🎹 {why[s.midi]}</span>;
}

/** Shown when a song or a game cannot be loaded, instead of waiting for ever. */
export function LoadFailed({ onBack }: { onBack: () => void }) {
  return (
    <div class="screen center">
      <div class="celebrate">🙈</div>
      <h2>Oh no, this won't open.</h2>
      <button class="big-btn" onClick={onBack}>← Back</button>
    </div>
  );
}

/** "1 bar", "4 bars" */
export const count = (n: number, thing: string): string => `${n} ${thing}${n === 1 ? '' : 's'}`;

/** What the coach panel shows in writing, by reading level. Pre-readers get pictures and a voice only. */
export function coachText(mode: ReadingMode, say: { intro: string; tip?: string }): string {
  if (mode === 'pre') return '';
  if (mode === 'early') return say.intro;
  return say.tip ? `${say.intro} ${say.tip}` : say.intro;
}

export function PinPad({ title, onSubmit, onCancel, error }: { title: string; onSubmit: (pin: string) => void; onCancel?: () => void; error?: string }) {
  const [pin, setPin] = useState('');
  useEffect(() => {
    if (pin.length === 4) {
      onSubmit(pin);
      const t = setTimeout(() => setPin(''), 300);
      return () => clearTimeout(t);
    }
  }, [pin]);
  return (
    <div class="center grow">
      <h2>{title}</h2>
      <div class="dots">{[0, 1, 2, 3].map((i) => <i class={i < pin.length ? 'on' : ''} />)}</div>
      <div class="error">{error ?? ''}</div>
      <div class="pad">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
          <button onClick={() => pin.length < 4 && setPin(pin + d)}>{d}</button>
        ))}
        <button onClick={onCancel}>{onCancel ? '←' : ''}</button>
        <button onClick={() => pin.length < 4 && setPin(pin + '0')}>0</button>
        <button onClick={() => setPin(pin.slice(0, -1))}>⌫</button>
      </div>
    </div>
  );
}

export function Confetti() {
  const colors = ['#e63946', '#f4a261', '#f6d743', '#4caf50', '#2a7de1', '#8e5bd4', '#ec6aa8'];
  return (
    <div class="confetti" aria-hidden="true">
      {Array.from({ length: 60 }, (_, i) => (
        <i style={{ left: `${(i * 37) % 100}%`, background: colors[i % colors.length], animationDuration: `${2.5 + (i % 7) * 0.35}s`, animationDelay: `${(i % 10) * 0.12}s` }} />
      ))}
    </div>
  );
}

export const minutes = (s: number) => Math.floor(s / 60);

/** Today as YYYY-MM-DD in the device's own time zone. */
export const localDay = (d = new Date()): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export type ProfileProps = { profile: Profile };
