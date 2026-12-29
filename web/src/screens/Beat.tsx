import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { api } from '../api';
import { bus } from '../bus';
import { chime, say, stopSpeaking, tick } from '../audio';
import { Keyboard, keyBox } from '../Keyboard';
import { Hands } from '../Hand';
import { LoadFailed, PianoBadge, coachText } from '../common';
import { BeatSession, pulse, schedule, windowFor, type BeatNote } from '../../../shared/rhythm';
import { pressHandlers, useWakeLock, usePressed, type LessonOutcome } from './Lesson';
import type { KeyColors, Lesson, Profile } from '../../../shared/types';

const LOOKAHEAD_BEATS = 3;
/** Tempo steps as a fraction of the written tempo; a faster step opens after two stars at the one before it. */
const SPEEDS = [
  { pct: 60, icon: '🐢', label: 'Slow' },
  { pct: 80, icon: '🐕', label: 'Medium' },
  { pct: 100, icon: '🐇', label: 'Normal' },
];
const UNLOCK_STARS = 2;
/** What the voice says at the end: praise, or the one thing to do differently. */
const END_SAY = {
  kept: 'You kept the beat!',
  keys: 'You played to the end! Next time, press only the glowing keys.',
  time: 'You played to the end! Next time, press when the note touches the green line.',
};
const BEAT_TEXT = { pre: '', early: 'Press the key when the note touches the green line.', standard: 'Keep the beat! Press the key when the note touches the green line.' };

/** Keep-the-beat: notes fall toward the keys on a steady click; press when a note reaches the green line. */
export function BeatScreen({ profile, lessonId, colors, onExit, onFinish }: { profile: Profile; lessonId: string; colors: KeyColors; onExit: () => void; onFinish: (o: LessonOutcome) => void }) {
  useWakeLock();
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [failed, setFailed] = useState(false);
  const [speed, setSpeed] = useState<number | null>(null);
  const [best, setBest] = useState<{ learn: number; beat: Record<string, number> } | null>(null);
  const [count, setCount] = useState(0);
  const [beatInBar, setBeatInBar] = useState(-1);
  const [nextNote, setNextNote] = useState<BeatNote | null>(null);
  const [wrong, setWrong] = useState<number | null>(null);
  const pressed = usePressed();
  const laneRef = useRef<HTMLDivElement>(null);
  const chosenAt = useRef(0);
  const startedAt = useRef(0);
  const sess = useRef<BeatSession | null>(null);
  const sched = useRef<ReturnType<typeof schedule> | null>(null);
  const finished = useRef(false);
  const missedMarked = useRef(new Set<number>());

  useEffect(() => {
    void api.lesson(lessonId).then(setLesson).catch(() => setFailed(true));
    void api.best(lessonId, profile.id).then(setBest).catch(() => setBest({ learn: 0, beat: {} }));
    return () => { if (!finished.current) stopSpeaking(); }; // the last words may be heard to the end
  }, [lessonId]);

  const choose = (sp: number) => {
    if (!lesson) return;
    const sc = schedule(lesson.steps, (lesson.bpm ?? 60) * sp);
    sched.current = sc;
    sess.current = new BeatSession(sc.notes, windowFor(profile.readingMode));
    const { click, countIn } = pulse(lesson.timeSig);
    chosenAt.current = performance.now();
    startedAt.current = chosenAt.current + countIn * click * sc.beatMs;
    say('beat-intro', 'Listen to the clicks. Press when the note touches the green line!', profile.voice);
    setSpeed(sp);
  };

  /** Tells the server how long the child played and returns the seconds. */
  const postTime = (): number => {
    const seconds = Math.max(1, Math.round((performance.now() - chosenAt.current) / 1000));
    void api.practice(profile.id, seconds).catch(() => undefined);
    return seconds;
  };

  // Presses are judged against the piece clock, which starts after the count-in.
  useEffect(
    () =>
      bus.subscribe((e) => {
        const s = sess.current;
        if (!s || finished.current || e.type !== 'on' || e.vel === 0) return;
        const r = s.feed(e.pitch, performance.now() - startedAt.current);
        if (r.kind === 'hit') {
          laneRef.current?.querySelector(`[data-i="${r.index}"]`)?.classList.add('hit');
          chime('ok');
        } else if (r.kind === 'extra' && !r.due) {
          setWrong(e.pitch);
          setTimeout(() => setWrong((w) => (w === e.pitch ? null : w)), 450);
        }
      }),
    [lesson, speed],
  );

  // One animation loop moves every bubble, ticks the metronome and ends the song.
  useEffect(() => {
    if (!lesson || speed === null || !sched.current || !sess.current) return;
    const sc = sched.current;
    const s = sess.current;
    const { click, perBar } = pulse(lesson.timeSig);
    const clickMs = click * sc.beatMs;
    let raf = 0;
    let lastBeat = -99;
    let lastNext = -2;
    const frame = () => {
      const lane = laneRef.current;
      const now = performance.now() - startedAt.current;
      if (lane) {
        const h = lane.clientHeight;
        const pxPerBeat = h / LOOKAHEAD_BEATS;
        const kids = lane.children;
        for (let i = 0; i < sc.notes.length; i++) {
          const el = kids[i] as HTMLElement | undefined;
          if (!el) continue;
          const n = sc.notes[i];
          const height = Math.max(n.beats * pxPerBeat - 10, 24);
          const top = h - ((n.at - now) / sc.beatMs) * pxPerBeat - height;
          const seen = top < h && top + height > 0;
          if ((el.style.visibility === 'visible') !== seen) el.style.visibility = seen ? 'visible' : 'hidden';
          if (!seen) continue;
          el.style.height = `${height}px`;
          el.style.transform = `translateY(${top}px)`;
        }
      }
      for (const i of s.missedBy(now)) {
        if (!missedMarked.current.has(i)) {
          missedMarked.current.add(i);
          laneRef.current?.querySelector(`[data-i="${i}"]`)?.classList.add('missed');
        }
      }
      const beat = Math.floor(now / clickMs);
      if (beat !== lastBeat) {
        lastBeat = beat;
        const inBar = ((beat % perBar) + perBar) % perBar;
        if (beat < sc.totalMs / clickMs) tick(inBar === 0);
        setBeatInBar(inBar);
        setCount(beat < 0 ? inBar + 1 : 0);
      }
      const upcoming = sc.notes.findIndex((n, i) => !s.isMatched(i) && !missedMarked.current.has(i) && n.at + s.windowMs >= now);
      if (upcoming !== lastNext) {
        lastNext = upcoming;
        setNextNote(upcoming >= 0 ? sc.notes[upcoming] : null);
      }
      if (now > sc.totalMs + s.windowMs + 900 && !finished.current) {
        finished.current = true;
        const st = s.stats();
        if (speed < 1) st.stars = Math.min(st.stars, UNLOCK_STARS);
        const durationS = postTime();
        void api.attempt(profile.id, { lessonId: lesson.id, mode: 'beat', speed, stars: st.stars, accuracy: st.accuracy, steps: st.total, wrong: st.extra, durationS }).catch(() => undefined);
        chime('done');
        const end = st.weak ?? 'kept';
        say(`beat-${end}`, END_SAY[end], profile.voice);
        onFinish({ lesson, mode: 'beat', stars: st.stars, accuracy: st.accuracy, wrong: st.extra, durationS, praise: END_SAY[end] });
        return;
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [lesson, speed]);

  const nextNotes = useMemo(() => (nextNote && sched.current?.notes.filter((n) => n.at === nextNote.at)) || [], [nextNote]);
  const lit = useMemo(() => new Map(nextNotes.map((n) => [n.pitch, n.finger ?? 0])), [nextNotes]);

  const bubbles = useMemo(
    () =>
      lesson && speed !== null && sched.current
        ? sched.current.notes.map((n, i) => {
            const box = keyBox(lesson.range, n.pitch);
            return (
              <div class="bubble" data-i={i} style={{ left: `${box.cx - box.w * 0.42}%`, width: `${box.w * 0.84}%`, '--c': colors[((n.pitch % 12) + 12) % 12] }}>
                {box.w > 3.5 ? n.word ?? n.finger ?? '' : ''}
              </div>
            );
          })
        : null,
    [lesson, speed, colors],
  );

  const leave = () => {
    finished.current = true;
    stopSpeaking();
    postTime();
    onExit();
  };

  if (failed) return <LoadFailed onBack={onExit} />;
  if (!lesson) return <div class="screen center grow"><h2>🥁</h2></div>;
  if (speed === null) {
    return (
      <div class="screen center grow">
        <div class="row" style={{ position: 'absolute', top: '16px', left: '24px' }}>
          <button class="icon-btn" aria-label="Back" onClick={onExit}>←</button>
        </div>
        <h1>{lesson.icon} {lesson.title}</h1>
        <div class="speed">
          {SPEEDS.map((sp, i) => {
            const open = i === 0 || (best?.beat[SPEEDS[i - 1].pct] ?? 0) >= UNLOCK_STARS || (best?.beat[sp.pct] ?? 0) > 0;
            return (
              <button class={`big-btn ${sp.pct < 100 ? 'alt' : ''}`} disabled={!open} aria-label={sp.label} onClick={() => choose(sp.pct / 100)}>
                {open ? sp.icon : '🔒'}<small>{sp.label}</small>
              </button>
            );
          })}
        </div>
        {profile.readingMode !== 'pre' && (best?.beat[60] ?? 0) < UNLOCK_STARS ? <p class="muted">Start slow. Two stars opens the next speed.</p> : null}
      </div>
    );
  }
  return (
    <div class="screen">
      <div class="row">
        <button class="icon-btn" aria-label="Stop" onClick={leave}>✕</button>
        <div class="beatdots" aria-label="Beat">{Array.from({ length: pulse(lesson.timeSig).perBar }, (_, i) => <i class={i === beatInBar ? 'on' : ''} />)}</div>
        <div class="grow" />
        <PianoBadge />
      </div>
      <div class="coach">
        <span class="ic">🥁</span>
        <div class="say grow">{coachText(profile.readingMode, { intro: BEAT_TEXT[profile.readingMode] })}</div>
        <Hands lesson={lesson} colors={colors} active={nextNotes} />
      </div>
      <div class="lane" ref={laneRef}>
        {bubbles}
        {count > 0 ? <div class="countin">{count}</div> : null}
      </div>
      <div style={{ height: '30vh', flex: 'none' }}>
        <Keyboard range={lesson.range} colors={colors} lit={lit} pressed={pressed} wrong={wrong} {...pressHandlers()} />
      </div>
    </div>
  );
}
