import { useEffect, useMemo, useState } from 'preact/hooks';
import { api } from '../api';
import { noteOff, noteOn } from '../audio';
import { LoadFailed } from '../common';
import { Keyboard } from '../Keyboard';
import { Staff } from '../Staff';
import type { BlackNotes } from '../../../shared/notes';
import { schedule } from '../../../shared/rhythm';
import { keyWindows } from '../../../shared/songs';
import { pressHandlers } from './Lesson';
import type { KeyColors, Lesson, Profile } from '../../../shared/types';

/** Hear a piece before playing it: the app plays, the keys go down and the music scrolls along. */
export function Listen({ lessonId, title, profile, colors, black, onBack }: { lessonId: string; title: string; profile: Profile; colors: KeyColors; black: BlackNotes; onBack: () => void }) {
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [failed, setFailed] = useState(false);
  const [idx, setIdx] = useState(0);
  const [down, setDown] = useState(new Set<number>());

  useEffect(() => { void api.lesson(lessonId).then(setLesson).catch(() => setFailed(true)); }, [lessonId]);

  useEffect(() => {
    if (!lesson) return;
    const { notes, totalMs, beatMs } = schedule(lesson.steps, lesson.bpm ?? 60);
    const events = notes
      .flatMap((n) => [{ at: n.at, pitch: n.pitch, on: true }, { at: n.at + n.beats * beatMs * 0.95, pitch: n.pitch, on: false }])
      .sort((a, b) => a.at - b.at);
    let clock = 0;
    const starts = lesson.steps.map((s) => {
      const at = s.at ?? clock;
      if (s.kind !== 'position') clock = at + (s.beats ?? 1);
      return at * beatMs;
    });
    const held = new Set<number>();
    const startAt = performance.now() + 700;
    let next = 0;
    const timer = setInterval(() => {
      const now = performance.now() - startAt;
      if (now > totalMs + 800) return onBack();
      if (!(events[next]?.at <= now)) return;
      for (; events[next]?.at <= now; next++) {
        const e = events[next];
        if (e.on) { noteOn(e.pitch); held.add(e.pitch); }
        else { noteOff(e.pitch); held.delete(e.pitch); }
      }
      setDown(new Set(held));
      setIdx(Math.max(0, starts.findLastIndex((at) => at <= now)));
    }, 15);
    return () => { clearInterval(timer); held.forEach(noteOff); };
  }, [lesson]);

  const windows = useMemo(() => (lesson ? keyWindows(lesson.steps, lesson.range) : []), [lesson]);
  if (failed) return <LoadFailed onBack={onBack} />;
  if (!lesson) return <div class="screen center grow"><h2>👂</h2></div>;
  const step = lesson.steps[idx];
  const lit = new Map(step.pitches.map((p, i) => [p, step.finger?.[i] ?? 0] as const).filter(([p]) => down.has(p)));
  return (
    <div class="screen">
      <div class="row"><button class="icon-btn" aria-label="Stop" onClick={onBack}>✕</button><h2>👂 {title}</h2></div>
      {profile.readingMode !== 'pre' ? <Staff steps={lesson.steps} idx={idx} colors={colors} black={black} timeSig={lesson.timeSig} /> : null}
      <div class="grow">
        <Keyboard range={windows[idx]} colors={colors} lit={lit} pressed={down} wrong={null} {...pressHandlers()} />
      </div>
    </div>
  );
}
