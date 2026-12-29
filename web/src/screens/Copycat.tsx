import { useEffect, useReducer, useRef, useState } from 'preact/hooks';
import { api } from '../api';
import { chime, noteOff, noteOn, say, speaking, stopSpeaking } from '../audio';
import { bus } from '../bus';
import { Confetti, LoadFailed, PianoBadge } from '../common';
import { HandSign } from '../Hand';
import { Keyboard } from '../Keyboard';
import { BEAT_MS, COPY_ROUND, CopyRound, LADDERS, allClimbed, type Climbs, type CopyFeed, type Ladder } from '../../../shared/copycat';
import { pressHandlers, usePlayTime, usePressed, useWakeLock, type Cue } from './Lesson';
import { Choices, type Choice } from './Result';
import type { Hand, KeyColors, Profile } from '../../../shared/types';

/** How it goes, before the first rhythm and the first tune. */
const FIRST: Record<Ladder, Cue> = {
  tap: ['copy-tap', 'Be a copycat! Listen, then tap it on the glowing key.'],
  tune: ['copy-tune', 'Now a little tune, with your right hand. Listen, then start on the glowing key.'],
};
const HAND: Record<Hand, Cue> = { R: ['copy-right', 'Right hand!'], L: ['copy-left', 'Left hand!'] };
const TURN: Cue = ['copy-turn', 'Your turn!'];
const ALMOST: Cue = ['copy-again', 'Almost! Listen again, and watch.'];
const WATCH: Cue = ['copy-watch', 'Listen again, and watch the keys.'];
const ON: Cue = ['copy-on', 'Good try! Here is another one.'];
/** What the voice says at the end of a round. */
const END_SAY = {
  done: 'Good work, copycat!',
  new: 'Hooray! You climbed higher!',
  all: 'Hooray! You climbed to the top!',
};
const ICON: Record<Ladder, string> = { tap: '🥁', tune: '🎹' };

/** The computer voice needs about so long for a letter. */
const LETTER_MS = 80;
/** A family's own recording may be longer. The app waits for its end, but not forever. */
const PATIENCE_MS = 8000;
/** The pause before the app plays something without a word. */
const START_MS = 500;
/** A note ends so long before the next one begins: two on the same key are heard as two. */
const GAP_MS = 100;
/** A key pressed this soon after the last note has begun was only played along. */
const ALONG_MS = 250;
/** The pause after a right copy. */
const REST_MS = 1300;

/** The copycat game: rounds of a minute or two, and the stairs the child has climbed. `next` is the way on along today's path. */
export function Copycat({ profile, colors, next, onExit }: { profile: Profile; colors: KeyColors; next?: Choice; onExit: () => void }) {
  const [before, setBefore] = useState<Climbs | null>(null);
  const [after, setAfter] = useState<Climbs | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => { void api.copycat(profile.id).then(setBefore).catch(() => setFailed(true)); }, [profile.id]);

  if (failed) return <LoadFailed onBack={onExit} />;
  if (!before) return <div class="screen center grow"><h2>🐱</h2></div>;
  if (!after) return <Round profile={profile} colors={colors} climbed={before} onDone={setAfter} onExit={onExit} />;
  return <Stairs profile={profile} before={before} after={after} next={next} onAgain={() => { setBefore(after); setAfter(null); }} onHome={onExit} />;
}

/** One round: the app plays something, then it is the child's turn. */
function Round({ profile, colors, climbed, onDone, onExit }: { profile: Profile; colors: KeyColors; climbed: Climbs; onDone: (climbed: Climbs) => void; onExit: () => void }) {
  useWakeLock();
  const pressed = usePressed();
  const seconds = usePlayTime();
  const [round] = useState(() => new CopyRound(climbed));
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const [state, setState] = useState<'listen' | 'turn' | 'right' | 'on'>('listen');
  const [words, setWords] = useState('');
  /** So many notes the app has played. */
  const [heard, setHeard] = useState(0);
  const [wrong, setWrong] = useState<number | null>(null);
  /** Do the keys count now? */
  const open = useRef(false);
  /** The key the app is playing just now. */
  const sounding = useRef<number | undefined>(undefined);
  const timers = useRef<number[]>([]);
  const later = (ms: number, fn: () => void) => timers.current.push(window.setTimeout(fn, ms));

  const hush = () => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
    if (sounding.current !== undefined) noteOff(sounding.current);
    sounding.current = undefined;
    stopSpeaking();
  };
  /** Say the words, if there are any, and go on when they were heard or read. */
  const tell = (cue: Cue | undefined, then: () => void) => {
    setWords(cue?.[1] ?? 'Listen!');
    if (cue) say(...cue, profile.voice);
    const wait = (patience: number) => (patience > 0 && speaking() ? later(100, () => wait(patience - 100)) : then());
    later(cue ? cue[1].length * LETTER_MS : START_MS, () => wait(PATIENCE_MS));
  };
  /** The app plays it, after the words. Then it is the child's turn. */
  const show = (cue?: Cue) => {
    hush();
    round.restart();
    open.current = false;
    setState('listen');
    setHeard(0);
    tell(cue, () => {
      const { pitches, beats, step } = round.copy;
      let end = 0;
      beats.forEach((length, i) => {
        const start = end;
        end += length;
        later(start * BEAT_MS, () => {
          sounding.current = pitches[i];
          noteOn(pitches[i], start % 2 === 0 ? 110 : 60);
          setHeard(i + 1);
        });
        later(end * BEAT_MS - GAP_MS, () => {
          noteOff(pitches[i]);
          sounding.current = undefined;
          redraw(0);
        });
      });
      later((end - beats.at(-1)!) * BEAT_MS + ALONG_MS, () => { open.current = true; });
      later(end * BEAT_MS, () => {
        idle();
        if (cue === FIRST[step.ladder]) say(...TURN, profile.voice);
      });
    });
  };
  /** Wait for the next key. */
  const idle = () => {
    hush();
    setState('turn');
    later(round.wait(), () => react(round.pause()));
  };
  const react = (feed: CopyFeed, pitch?: number) => {
    if (feed === 'ignored') return;
    if (pitch !== undefined && (feed === 'wrong' || feed === 'again')) {
      setWrong(pitch);
      setTimeout(() => setWrong((w) => (w === pitch ? null : w)), 450);
    }
    if (feed === 'next' || feed === 'wrong') idle();
    else if (feed === 'again') show(!round.helped ? undefined : round.copy.step.ladder === 'tap' && round.played > 0 ? ALMOST : WATCH);
    else {
      hush();
      open.current = false;
      setState(feed === 'right' ? 'right' : 'on');
      if (feed === 'enough') tell(ON, goOn);
      else {
        chime('ok');
        later(REST_MS, goOn);
      }
    }
    redraw(0);
  };
  /** Before the first of a kind the voice says how it goes, before the other tunes which hand plays. */
  const begin = () => {
    const { step, hand } = round.copy;
    show(round.answers.length % (COPY_ROUND / 2) === 0 ? FIRST[step.ladder] : hand && HAND[hand]);
  };
  /** What was answered counts, also when the child stops in the middle. */
  const save = () => {
    const s = seconds();
    if (round.answers.length > 0 || s > 0) void api.copyRound(profile.id, round.answers, s).catch(() => undefined);
  };
  const goOn = () => {
    if (round.next()) return begin();
    save();
    onDone(round.climbs);
  };

  useEffect(() => {
    begin();
    return hush;
  }, []);
  useEffect(
    () =>
      bus.subscribe((e) => {
        if (e.type === 'on' && e.vel > 0 && open.current) react(round.press(e.pitch, e.t), e.pitch);
      }),
    [],
  );

  const { step, hand, pitches, beats, fingers } = round.copy;
  const listening = state === 'listen';
  // while the app plays the keys only light up as a help
  const glow = !listening ? round.glow() : round.helped && sounding.current !== undefined ? heard - 1 : undefined;
  return (
    <div class="screen">
      <div class="row">
        <button class="icon-btn" aria-label="Stop" onClick={() => { save(); onExit(); }}>✕</button>
        <div class="bar"><div style={{ width: `${(round.answers.length / COPY_ROUND) * 100}%` }} /></div>
        <PianoBadge />
      </div>
      <div class="coach">
        <span class="ic">{ICON[step.ladder]}</span>
        <div class="say grow">{profile.readingMode === 'pre' ? null : state === 'right' ? <span class="word">Yes!</span> : state === 'turn' ? TURN[1] : words}</div>
        {hand ? <HandSign hands={hand} /> : null}
        <button class="icon-btn" aria-label="Play it again" onClick={() => { if (!round.over) show(); }}>🔊</button>
      </div>
      <div class="question copy" data-state={state} data-step={step.id} data-pitches={pitches.join(' ')} data-beats={beats.join(' ')}>
        <span class={listening ? '' : 'faint'}>👂</span>
        <div class={`trail ${round.helped && !hand ? 'long' : ''}`}>
          {pitches.map((pitch, i) => {
            const played = i < (listening ? heard : round.played);
            const known = hand && (round.helped || (played && !listening));
            const color = known ? colors[pitch % 12] : !hand && state === 'right' ? 'var(--good)' : undefined;
            return <i class={played ? 'on' : ''} style={{ '--beats': beats[i], '--c': color, '--up': known ? (hand === 'R' ? fingers[i] - 3 : 3 - fingers[i]) : 0 }} />;
          })}
        </div>
        <span class={listening ? 'faint' : state === 'turn' ? 'ready' : ''}>{state === 'right' ? '😺' : '🐱'}</span>
      </div>
      <div class="grow">
        <Keyboard range={[48, 72]} colors={colors} lit={new Map(glow === undefined ? [] : [[pitches[glow], fingers[glow]]])} pressed={pressed} wrong={wrong} {...pressHandlers()} />
      </div>
    </div>
  );
}

/** The end of a round: the stairs of rhythms and of tunes. The cat sits on the step that comes next. */
function Stairs({ profile, before, after, next, onAgain, onHome }: { profile: Profile; before: Climbs; after: Climbs; next?: Choice; onAgain: () => void; onHome: () => void }) {
  const kinds: Ladder[] = ['tap', 'tune'];
  const how = !kinds.some((k) => after[k].done > before[k].done) ? 'done' : allClimbed(after) ? 'all' : 'new';
  useEffect(() => {
    chime('done');
    say(`copycat-${how}`, END_SAY[how], profile.voice);
  }, []);
  return (
    <div class="screen">
      <Confetti />
      <div class="center grow">
        {profile.readingMode !== 'pre' ? <h1>{END_SAY[how]}</h1> : null}
        <div class="row" style={{ gap: '56px', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'flex-end' }}>
          {kinds.map((k) => (
            <div class="stairs">
              <span>{ICON[k]}</span>
              {LADDERS[k].map((step, i) => (
                <i class={i >= after[k].done ? '' : i >= before[k].done ? 'known new' : 'known'} data-step={step.id} style={{ '--i': i }}>
                  {i === Math.min(after[k].done, LADDERS[k].length - 1) ? '🐱' : null}
                </i>
              ))}
            </div>
          ))}
        </div>
        <Choices list={[{ label: '↻ Again', go: onAgain }, next]} main={next} onHome={onHome} />
      </div>
    </div>
  );
}
