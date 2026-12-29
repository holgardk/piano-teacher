import { render } from 'preact';
import { useCallback, useEffect, useMemo, useState } from 'preact/hooks';
import './styles.css';
import { api } from './api';
import { bus, connectComputerKeyboard, connectHub, connectWebMidi, ownPiano } from './bus';
import { noteOff, noteOn, setClips } from './audio';
import { Home, Picker, Songs } from './screens/Basic';
import { FreePlay, LessonScreen, type LessonOutcome } from './screens/Lesson';
import { Library } from './screens/Library';
import { Posture, postureDone } from './screens/Posture';
import { BeatScreen } from './screens/Beat';
import { Copycat } from './screens/Copycat';
import { NoteGame } from './screens/NoteGame';
import { Result, type Choice } from './screens/Result';
import { Parent } from './screens/Parent';
import { blackNotes, type CardStates } from '../../shared/notes';
import type { Game, PlanStep } from '../../shared/plan';
import type { Stretch } from '../../shared/scoring';
import { DEFAULT_KEY_COLORS, type Help, type KeyColors, type LessonSummary, type PlayMode, type Profile } from '../../shared/types';

type Screen =
  | { name: 'picker' }
  | { name: 'home' }
  | { name: 'songs' }
  | { name: 'library'; from?: string }
  | { name: 'free' }
  | { name: Game; path?: PlanStep[] }
  | { name: 'parent' }
  | { name: 'posture'; next: Screen }
  | { name: 'lesson'; id: string; mode: PlayMode; help: Help; back: Back; path?: PlanStep[]; only?: Stretch }
  | { name: 'result'; outcome: LessonOutcome; help: Help; back: Back; path?: PlanStep[] };

/** Where a lesson was opened. `path` is what is left of today's plan after it, if it was opened from there (the same for the games). */
type Back = 'home' | 'library';

// A real piano makes its own sound; only presses on the screen and the computer keyboard get a synthesized note.
bus.subscribe((e) => {
  if (e.source === 'node' || e.source === 'webmidi') return;
  if (e.type === 'on' && e.vel > 0) noteOn(e.pitch, e.vel);
  else if (e.type === 'off') noteOff(e.pitch);
});

function App() {
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [screen, setScreen] = useState<Screen>({ name: 'picker' });
  const [colors, setColors] = useState<KeyColors>(DEFAULT_KEY_COLORS);
  const [lessons, setLessons] = useState<LessonSummary[]>([]);
  const [notes, setNotes] = useState<CardStates>({});

  const reload = useCallback(() => {
    void api.profiles().then((ps) => {
      setProfiles(ps);
      setProfile((cur) => (cur ? ps.find((p) => p.id === cur.id) ?? null : null));
    });
    void api.settings().then((s) => { setColors(s.keyColors); setClips(s.clips); });
  }, []);
  useEffect(reload, []);
  useEffect(() => {
    if (!profile) return;
    void api.lessons(profile.id).then(setLessons);
    void api.notes(profile.id).then(setNotes);
  }, [profile?.id, screen.name]);
  const black = useMemo(() => blackNotes(profile?.noteColors ?? 'fade', notes), [profile, notes]);

  /** Go to the piano, with the once-a-day posture check first. */
  const start = (to: Screen) => setScreen(profile && !postureDone(profile.id) ? { name: 'posture', next: to } : to);
  const startLesson = (id: string, mode: PlayMode, help: Help = 'full', back: Back = 'home') => start({ name: 'lesson', id, mode, help, back });

  /** The screen of a stop on today's path; `rest` is what is left after it. */
  const screenOf = (stop: PlanStep, rest: PlanStep[]): Screen =>
    'id' in stop ? { name: 'lesson', id: stop.id, mode: stop.mode, help: stop.help, back: 'home', path: rest }
    : stop.kind === 'fun' ? { name: 'library' }
    : { name: stop.kind, path: rest };
  /** The button that leads on along today's path. */
  const onward = ([stop, ...rest]: PlanStep[] = []): Choice | undefined =>
    stop && { label: stop.kind === 'fun' ? '🎁' : '▶ Next', go: () => setScreen(screenOf(stop, rest)) };

  const logout = () => { setProfile(null); setScreen({ name: 'picker' }); };

  /** Where ✕ and 🏠 lead: back to the song in the library, or home. */
  const backFrom = (lessonId: string, back: Back): Screen =>
    back === 'library' ? { name: 'library', from: lessonId } : { name: 'home' };

  if (screen.name === 'parent') return <Parent onBack={() => { reload(); setScreen(profile ? { name: 'home' } : { name: 'picker' }); }} onChanged={reload} colors={colors} onColors={setColors} />;
  if (!profile || screen.name === 'picker')
    return <Picker profiles={profiles} onPick={(p) => { setProfile(p); setScreen({ name: 'home' }); }} onParent={() => setScreen({ name: 'parent' })} />;

  switch (screen.name) {
    case 'home':
      return <Home profile={profile} onStart={(stop, rest) => (stop.kind === 'fun' ? setScreen : start)(screenOf(stop, rest))} onSongs={() => setScreen({ name: 'songs' })} onLibrary={() => setScreen({ name: 'library' })} onFree={() => setScreen({ name: 'free' })} onGame={(name) => start({ name })} onSwitch={logout} />;
    case 'songs':
      return <Songs profile={profile} onPlay={(id, mode) => startLesson(id, mode)} onBack={() => setScreen({ name: 'home' })} />;
    case 'library':
      return <Library profile={profile} colors={colors} black={black} from={screen.from} onPlay={(id, mode, help) => startLesson(id, mode, help, 'library')} onBack={() => setScreen({ name: 'home' })} />;
    case 'posture':
      return <Posture profile={profile} onReady={() => setScreen(screen.next)} onSkip={() => setScreen(screen.next)} />;
    case 'free':
      return <FreePlay profile={profile} colors={colors} onBack={() => setScreen({ name: 'home' })} />;
    case 'game':
    case 'copycat': {
      const Screen = screen.name === 'game' ? NoteGame : Copycat;
      return <Screen profile={profile} colors={colors} next={onward(screen.path)} onExit={() => setScreen({ name: 'home' })} />;
    }
    case 'lesson': {
      const Screen = screen.mode === 'beat' ? BeatScreen : LessonScreen;
      return <Screen key={`${screen.id}-${screen.mode}-${screen.help}`} profile={profile} lessonId={screen.id} colors={colors} black={black} help={screen.help} only={screen.only} onExit={() => setScreen(backFrom(screen.id, screen.back))} onFinish={(outcome) => setScreen({ name: 'result', outcome, help: screen.help, back: screen.back, path: screen.path })} />;
    }
    case 'result': {
      const { outcome, help, back, path } = screen;
      const { lesson, mode, tricky, drill } = outcome;
      const following = lessons[lessons.findIndex((l) => l.id === lesson.id) + 1];
      const nextId = lesson.songId ? lesson.nextId : following && !following.locked ? following.id : undefined;
      const open = (id: string, m: PlayMode, h: Help) => () => setScreen({ name: 'lesson', id, mode: m, help: h, back, path });
      const practice = (only: Stretch) => () => setScreen({ name: 'lesson', id: lesson.id, mode, help, back, path, only });
      // after learning comes keep-the-beat, then the next stop on today's path, the next part or the next lesson
      const next = () => {
        if (drill) return { label: '▶ Play it all', go: open(lesson.id, mode, help) };
        if (mode === 'learn') return { label: '🥁 Beat', go: open(lesson.id, 'beat', help) };
        if (path) return onward(path);
        return nextId ? { label: '▶ Next', go: open(nextId, 'learn', help) } : undefined;
      };
      return <Result profile={profile} outcome={outcome} next={next()} tricky={tricky && { label: '🎯 Tricky bit', go: practice(tricky) }} onAgain={drill ? practice(drill.stretch) : open(lesson.id, mode, help)} onHome={() => setScreen(backFrom(lesson.id, back))} />;
    }
  }
}

connectHub();
connectComputerKeyboard();
if (ownPiano()) void connectWebMidi();
render(<App />, document.getElementById('app')!);
