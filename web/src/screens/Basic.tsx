import { useEffect, useState } from 'preact/hooks';
import { api } from '../api';
import { say } from '../audio';
import { HandSign } from '../Hand';
import { PianoBadge, PinPad, Stars, minutes } from '../common';
import { Cover } from './Library';
import type { Game, PlanStep } from '../../../shared/plan';
import type { LessonSummary, PlayMode, Profile, Summary } from '../../../shared/types';

export function Picker({ profiles, onPick, onParent }: { profiles: Profile[]; onPick: (p: Profile) => void; onParent: () => void }) {
  const [asking, setAsking] = useState<Profile | null>(null);
  const [error, setError] = useState('');
  if (asking)
    return (
      <div class="screen">
        <PinPad
          title={`${asking.avatar} ${asking.name}`}
          error={error}
          onCancel={() => { setAsking(null); setError(''); }}
          onSubmit={async (pin) => {
            try { await api.verifyPin(asking.id, pin); setAsking(null); setError(''); onPick(asking); } catch { setError('Try again'); }
          }}
        />
      </div>
    );
  return (
    <div class="screen">
      <div class="row"><PianoBadge /><div class="grow" /><button class="icon-btn" aria-label="Grown-ups" onClick={onParent}>⚙️</button></div>
      <div class="center grow">
        <h1>Who is playing?</h1>
        {profiles.length === 0 ? (
          <p class="muted" style={{ fontSize: '26px' }}>Ask a grown-up to add you (tap ⚙️).</p>
        ) : (
          <div class="profiles">
            {profiles.map((p) => (
              <button class="profile-card" onClick={() => (p.hasPin ? setAsking(p) : onPick(p))}>
                <span class="avatar">{p.avatar}</span>
                {p.name}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** The stops on today's path: their name for children who read, and what the voice says when one is next. */
const STOPS: Record<PlanStep['kind'], { label: string; say: string }> = {
  warmup: { label: 'Warm up', say: "Let's warm up!" },
  game: { label: 'Note game', say: "Let's play the note game!" },
  copycat: { label: 'Copycat', say: "Let's play copycat!" },
  review: { label: 'Play again', say: 'Do you remember this one?' },
  new: { label: 'New', say: 'Time for something new!' },
  fun: { label: 'You choose', say: 'Now you choose!' },
};

const ICONS: Record<Game | 'fun', string> = { game: '🔎', copycat: '🐱', fun: '🎁' };

/** Today's practice as a path from left to right. New pieces open one after the other. */
function Path({ plan, reads, onOpen }: { plan: PlanStep[]; reads: boolean; onOpen: (s: PlanStep) => void }) {
  const next = plan.find((s) => !s.done);
  const firstNew = plan.find((s) => s.kind === 'new' && !s.done);
  return (
    <div class="path" aria-label="Today">
      {plan.map((s) => {
        const locked = s.kind === 'new' && !s.done && s !== firstNew;
        return (
          <button class={`stop ${s.done ? 'done' : s === next ? 'next' : ''}`} disabled={locked} aria-label={'id' in s ? `${STOPS[s.kind].label}: ${s.title}` : STOPS[s.kind].label} onClick={() => onOpen(s)}>
            {!('id' in s) ? <span class="cover">{ICONS[s.kind]}</span> : locked ? <span class="cover">🔒</span> : <><Cover song={s} /><HandSign hands={s.hands} /></>}
            {reads ? <b>{STOPS[s.kind].label}</b> : null}
            {reads && 'id' in s ? <span class="title">{s.title}</span> : null}
            {s.done ? <span class="tick">✔</span> : null}
          </button>
        );
      })}
    </div>
  );
}

export function Home({ profile, onStart, onSongs, onLibrary, onFree, onGame, onSwitch }: { profile: Profile; onStart: (stop: PlanStep, rest: PlanStep[]) => void; onSongs: () => void; onLibrary: () => void; onFree: () => void; onGame: (game: Game) => void; onSwitch: () => void }) {
  const [sum, setSum] = useState<Summary | null>(null);
  const [plan, setPlan] = useState<PlanStep[] | null>(null);
  useEffect(() => {
    void api.summary(profile.id).then(setSum);
    void api.plan(profile.id).then(setPlan);
  }, [profile.id]);
  const reads = profile.readingMode !== 'pre';
  const next = plan?.find((s) => !s.done);
  useEffect(() => {
    if (plan) say(`plan-${next?.kind ?? 'done'}`, next ? STOPS[next.kind].say : 'You did everything today. Hooray!', profile.voice);
  }, [plan]);
  const open = (s: PlanStep) => onStart(s, plan!.filter((x) => !x.done && x !== s));
  const pct = sum ? Math.min(100, Math.round((sum.todaySeconds / sum.goalSeconds) * 100)) : 0;
  return (
    <div class="screen">
      <div class="row">
        <button class="icon-btn" aria-label="Switch player" onClick={onSwitch}>🏠</button>
        <span class="pill">{profile.avatar} {profile.name}</span>
        <div class="grow" />
        <PianoBadge />
      </div>
      <div class="center grow">
        <div class="row" style={{ gap: '48px' }}>
          <div class="ring" style={{ '--p': pct }} aria-label="Today's practice">
            <div>{sum ? `${minutes(sum.todaySeconds)}/${profile.dailyGoalMin}` : ''}<br /><span class="small muted">min</span></div>
          </div>
          <div class="center" style={{ alignItems: 'flex-start' }}>
            <span class="pill">🔥 {sum?.streakDays ?? 0}</span>
            <span class="pill">⭐ {sum?.totalStars ?? 0}</span>
          </div>
        </div>
        <Path plan={plan ?? []} reads={reads} onOpen={open} />
        {plan && (!next || next.kind === 'fun')
          ? <button class="big-btn" onClick={onLibrary}>🎁{reads ? ` ${STOPS.fun.label}` : ''}</button>
          : <button class="big-btn" disabled={!next} onClick={() => next && open(next)}>▶ Play</button>}
        <div class="menu">
          <button class="big-btn alt" onClick={onSongs}>🎵 Songs</button>
          <button class="big-btn alt" onClick={onLibrary}>📚 Library</button>
          <button class="big-btn alt" onClick={onFree}>🎹 Free play</button>
          <button class="big-btn alt" onClick={() => onGame('game')}>🔎 Note game</button>
          <button class="big-btn alt" onClick={() => onGame('copycat')}>🐱 Copycat</button>
        </div>
      </div>
    </div>
  );
}

export function Songs({ profile, onPlay, onBack }: { profile: Profile; onPlay: (id: string, mode: PlayMode) => void; onBack: () => void }) {
  const [lessons, setLessons] = useState<LessonSummary[]>([]);
  useEffect(() => { void api.lessons(profile.id).then(setLessons); }, [profile.id]);
  return (
    <div class="screen">
      <div class="row"><button class="icon-btn" aria-label="Back" onClick={onBack}>←</button><h2>Songs</h2></div>
      <div class="lessons grow">
        {lessons.map((l) => (
          <div class={`lesson-tile ${l.locked ? 'locked' : ''}`}>
            <button class="tile-main" disabled={l.locked} onClick={() => onPlay(l.id, 'learn')}>
              {l.locked ? <span class="ic">🔒</span> : <><span class="ic">{l.icon}</span><HandSign hands={l.hands} /></>}
              {profile.readingMode === 'pre' ? null : <span>{l.title}</span>}
              <Stars n={l.stars} />
            </button>
            <button class="tile-beat" disabled={l.locked || l.stars === 0} aria-label="Keep the beat" onClick={() => onPlay(l.id, 'beat')}>
              🥁 <Stars n={l.beatStars} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
