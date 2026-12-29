import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { api } from '../api';
import { bus } from '../bus';
import { chime, say, stopSpeaking } from '../audio';
import { Keyboard } from '../Keyboard';
import { Hands } from '../Hand';
import { Staff } from '../Staff';
import { LoadFailed, PianoBadge, coachText } from '../common';
import type { BlackNotes } from '../../../shared/notes';
import { CLEAN_ROUNDS, Drill, WaitSession, type Stretch } from '../../../shared/scoring';
import { keyWindows } from '../../../shared/songs';
import type { Hand, Help, InputEvent, InputSource, KeyColors, Lesson, PlayMode, Profile } from '../../../shared/types';

export interface LessonOutcome {
  lesson: Lesson;
  mode: PlayMode;
  stars: number;
  accuracy: number;
  wrong: number;
  durationS: number;
  /** what the voice says about it, if that is not the lesson's own praise */
  praise?: string;
  /** a short stretch that is worth practising on its own */
  tricky?: Stretch;
  /** Only such a stretch was practised, so there are no stars. Did it go well in the end? */
  drill?: { stretch: Stretch; cleared: boolean };
}

/** The name of a voice clip and the words for it. */
export type Cue = [id: string, text: string];
const POSITION_CUE: Record<Hand, Cue> = {
  R: ['hand-position-right', 'Right hand! Put one finger on each glowing key. Thumb on the red one!'],
  L: ['hand-position-left', 'Left hand! Put one finger on each glowing key. Thumb on the blue one!'],
};
const TOGETHER_CUE: Cue = ['together', 'All together! Press the keys at the same time and hold them down.'];
const DRILL_TEXT = "Let's practice the tricky bit! Play it three times in a row without a mistake.";
/** What the voice says after each round of a tricky bit. */
const ROUND_SAY = {
  1: 'Good! Two more times.',
  2: 'Great! Just one more.',
  cleared: 'You fixed it! Now play it all.',
  mistake: 'Almost! Nice and slow. Try again.',
  enough: 'Good work! It gets easier every time. Now play it all.',
};
/** How long the last note and the praise may ring before the next round or the result. */
const REST_MS = 900;

/** How long a child may hesitate before the "some help" level lights the key. */
export const HINT_AFTER_MS = 4000;

/** Keeps the iPad awake while the lesson is on screen (needs HTTPS on iPad; harmless without). */
export function useWakeLock() {
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null;
    (navigator as any).wakeLock?.request('screen').then((l: typeof lock) => (lock = l)).catch(() => undefined);
    return () => { void lock?.release(); };
  }, []);
}

/** Presses on the screen go onto the bus like any other source. */
export function pressHandlers() {
  return {
    onDown: (pitch: number, source: InputSource) => bus.emit({ type: 'on', pitch, vel: 80, t: performance.now(), source }),
    onUp: (pitch: number, source: InputSource) => bus.emit({ type: 'off', pitch, t: performance.now(), source }),
  };
}

export function usePressed(): Set<number> {
  const [pressed, setPressed] = useState<Set<number>>(new Set());
  useEffect(
    () =>
      bus.subscribe((e) => {
        if (e.type === 'cc') return;
        setPressed((prev) => {
          const next = new Set(prev);
          if (e.type === 'on' && e.vel > 0) next.add(e.pitch);
          else next.delete(e.pitch);
          return next;
        });
      }),
    [],
  );
  return pressed;
}

/** The time at the piano so far, in seconds: the pauses between presses, up to 20 seconds each. */
export function usePlayTime(): () => number {
  const time = useRef({ ms: 0, last: Date.now() });
  useEffect(
    () =>
      bus.subscribe(() => {
        const now = Date.now();
        time.current.ms += Math.min(now - time.current.last, 20000);
        time.current.last = now;
      }),
    [],
  );
  return () => Math.round(time.current.ms / 1000);
}

/** Learn mode. With `only` just that stretch is practised, round after round. */
export function LessonScreen({ profile, lessonId, colors, black, help = 'full', only, onExit, onFinish }: { profile: Profile; lessonId: string; colors: KeyColors; black: BlackNotes; help?: Help; only?: Stretch; onExit: () => void; onFinish: (o: LessonOutcome) => void }) {
  useWakeLock();
  const [hint, setHint] = useState(false);
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [failed, setFailed] = useState(false);
  const [idx, setIdx] = useState(0);
  const [wrong, setWrong] = useState<number | null>(null);
  const [wrongOnStep, setWrongOnStep] = useState(0);
  const [apart, setApart] = useState(false);
  const [canSkip, setCanSkip] = useState(false);
  const session = useRef<WaitSession | null>(null);
  const active = useRef({ ms: 0, last: Date.now(), posted: false });
  const pressed = usePressed();
  const finished = useRef(false);
  const timer = useRef(0);
  const first = only?.[0] ?? 0;
  const drill = useRef(new Drill());
  const [clean, setClean] = useState(0);
  const [resting, setResting] = useState(false);

  /** What there is to say at a step. */
  const cueAt = (l: Lesson, i: number): Cue => {
    const s = l.steps[i];
    return only ? ['drill', DRILL_TEXT] : s?.kind === 'position' ? POSITION_CUE[s.hands?.[0] ?? 'R'] : [`${l.id}.intro`, l.say.intro];
  };

  const restart = (l: Lesson) => {
    session.current = new WaitSession(l.steps.slice(first, only?.[1]));
    setIdx(first);
    setResting(false);
  };

  useEffect(() => {
    void api.lesson(lessonId).then((l) => {
      restart(l);
      active.current = { ms: 0, last: Date.now(), posted: false };
      setLesson(l);
      say(...cueAt(l, first), profile.voice);
    }).catch(() => setFailed(true));
    return () => {
      clearTimeout(timer.current);
      if (!finished.current) stopSpeaking(); // the praise may be heard to the end
    };
  }, [lessonId]);

  // After a while on the hand-position step, let a child who cannot hold all five keys move on.
  useEffect(() => {
    setWrongOnStep(0);
    setApart(false);
    setCanSkip(false);
    if (lesson?.steps[idx]?.kind !== 'position') return;
    const t = setTimeout(() => setCanSkip(true), 12000);
    return () => clearTimeout(t);
  }, [idx, lesson]);

  // "Some help": the key lights up only after a pause or a wrong key.
  useEffect(() => {
    setHint(false);
    if (help !== 'some') return;
    const t = setTimeout(() => setHint(true), HINT_AFTER_MS);
    return () => clearTimeout(t);
  }, [idx, help, lesson]);
  useEffect(() => { if (help === 'some' && (wrongOnStep > 0 || apart)) setHint(true); }, [wrongOnStep, apart]);

  const postTime = () => {
    const a = active.current;
    const s = Math.round(a.ms / 1000);
    if (!a.posted && s > 0) {
      a.posted = true;
      void api.practice(profile.id, s).catch(() => undefined);
    }
    return s;
  };

  const advanced = (s: WaitSession, from: number) => {
    setIdx(first + s.current);
    if (lesson && lesson.steps[first + from]?.kind === 'position' && s.current > from) say(...cueAt(lesson, first + s.current), profile.voice);
  };

  const finish = (o: LessonOutcome) => {
    finished.current = true;
    timer.current = window.setTimeout(() => onFinish(o), REST_MS);
  };

  const pieceDone = (l: Lesson, s: WaitSession) => {
    const { stars, accuracy, steps, wrong } = s.stats();
    const durationS = postTime();
    const tricky = s.trickyBit();
    void api.attempt(profile.id, { lessonId: l.id, mode: 'learn', stars, accuracy, steps, wrong, durationS }).catch(() => undefined);
    if (tricky && stars < 3) say('tricky', "You played it all! Now let's practice the tricky bit.", profile.voice);
    else say(`${l.id}.success`, l.say.success, profile.voice);
    finish({ lesson: l, mode: 'learn', stars, accuracy, wrong, durationS, tricky });
  };

  const roundDone = (l: Lesson, stretch: Stretch, wrong: number) => {
    const d = drill.current;
    const over = d.round(wrong === 0);
    const how = d.cleared ? 'cleared' : over ? 'enough' : wrong > 0 ? 'mistake' : (d.clean as 1 | 2);
    say(`drill-${how}`, ROUND_SAY[how], profile.voice);
    setClean(d.clean);
    setResting(true);
    if (over) finish({ lesson: l, mode: 'learn', stars: 0, accuracy: 1, wrong, durationS: postTime(), drill: { stretch, cleared: d.cleared } });
    else timer.current = window.setTimeout(() => restart(l), REST_MS);
  };

  useEffect(
    () =>
      bus.subscribe((e: InputEvent) => {
        const s = session.current;
        if (!s || !lesson || finished.current) return;
        const now = Date.now();
        active.current.ms += Math.min(now - active.current.last, 20000);
        active.current.last = now;
        const before = s.current;
        const r = s.feed(e);
        if (r.kind === 'wrong') {
          setWrong(r.pitch);
          setWrongOnStep((n) => n + 1);
          setTimeout(() => setWrong((w) => (w === r.pitch ? null : w)), 450);
        } else if (r.kind === 'apart') {
          setApart(true);
          say(...TOGETHER_CUE, profile.voice);
        } else if (r.kind === 'correct') {
          advanced(s, before);
          if (lesson.steps[first + before].kind !== 'position') chime(r.done ? 'done' : 'ok');
          if (r.done && only) roundDone(lesson, only, s.stats().wrong);
          else if (r.done) pieceDone(lesson, s);
        }
      }),
    [lesson],
  );

  const leave = () => {
    postTime();
    onExit();
  };

  const step = resting ? undefined : lesson?.steps[idx];
  const showHelp = help === 'full' || (help === 'some' && hint) || step?.kind === 'position';
  const lit = useMemo(() => {
    const m = new Map<number, number>();
    if (showHelp) step?.pitches.forEach((p, i) => m.set(p, step.finger?.[i] ?? 0));
    return m;
  }, [step, showHelp]);
  const windows = useMemo(() => (lesson ? keyWindows(lesson.steps, lesson.range) : []), [lesson]);

  if (failed) return <LoadFailed onBack={onExit} />;
  if (!lesson) return <div class="screen center grow"><h2>🎹</h2></div>;
  const scored = lesson.steps.filter((x) => x.kind !== 'position').length;
  const done = lesson.steps.slice(0, idx).filter((x) => x.kind !== 'position').length;
  const isPosition = step?.kind === 'position';
  const cue = apart ? TOGETHER_CUE : cueAt(lesson, idx);
  const text = coachText(profile.readingMode, isPosition || only || apart ? { intro: cue[1] } : lesson.say);
  const fingers = (showHelp && step?.pitches.map((_, i) => ({ hand: step.hands?.[i] ?? 'R', finger: step.finger?.[i] }))) || [];
  return (
    <div class="screen">
      <div class="row">
        <button class="icon-btn" aria-label="Stop" onClick={leave}>✕</button>
        {only
          ? <div class="dots rounds" aria-label="Rounds without a mistake">{Array.from({ length: CLEAN_ROUNDS }, (_, i) => <i class={i < clean ? 'on' : ''} />)}</div>
          : <div class="bar"><div style={{ width: `${(done / scored) * 100}%` }} /></div>}
        <PianoBadge />
      </div>
      <div class="coach">
        <span class="ic">{only ? '🎯' : lesson.icon}</span>
        <div class="say grow">{!isPosition && !apart && step?.word ? <span class="word">{step.word}</span> : text}</div>
        {canSkip ? <button class="icon-btn skip" aria-label="Skip" onClick={() => { const s = session.current!; const b = s.current; s.skip(); advanced(s, b); }}>⏭</button> : null}
        <Hands lesson={lesson} colors={colors} active={fingers} wiggle={wrongOnStep >= 2 || apart} />
        <button class="icon-btn" aria-label="Say it again" onClick={() => say(...cue, true)}>🔊</button>
      </div>
      {profile.readingMode !== 'pre' ? <Staff steps={lesson.steps} idx={idx} to={only?.[1]} colors={colors} black={black} timeSig={lesson.timeSig} /> : null}
      <div class="grow">
        <Keyboard range={windows[Math.min(idx, (only?.[1] ?? windows.length) - 1)]} colors={colors} lit={lit} pressed={pressed} found={session.current?.found} wrong={wrong} {...pressHandlers()} />
      </div>
    </div>
  );
}

export function FreePlay({ profile, colors, onBack }: { profile: Profile; colors: KeyColors; onBack: () => void }) {
  const pressed = usePressed();
  const seconds = usePlayTime();
  useEffect(() => () => {
    const s = seconds();
    if (s > 0) void api.practice(profile.id, s, true).catch(() => undefined);
  }, []);
  return (
    <div class="screen">
      <div class="row"><button class="icon-btn" aria-label="Back" onClick={onBack}>←</button><h2>🎹 Free play</h2><div class="grow" /><PianoBadge /></div>
      <div class="grow">
        <Keyboard range={[48, 83]} colors={colors} lit={new Map()} pressed={pressed} wrong={null} {...pressHandlers()} />
      </div>
    </div>
  );
}
