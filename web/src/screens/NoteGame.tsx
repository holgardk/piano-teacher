import { useEffect, useReducer, useRef, useState } from 'preact/hooks';
import { api } from '../api';
import { chime, noteOff, noteOn, say, stopSpeaking } from '../audio';
import { bus } from '../bus';
import { Confetti, LoadFailed, PianoBadge, localDay } from '../common';
import { Keyboard } from '../Keyboard';
import { OneNote } from '../Staff';
import { NoteRound, ROUND, deckFor, type Card, type CardStates } from '../../../shared/notes';
import { pressHandlers, usePlayTime, usePressed, useWakeLock, type Cue } from './Lesson';
import { Choices, type Choice } from './Result';
import type { KeyColors, Profile } from '../../../shared/types';

const WHICH: Cue = ['note-game', 'Which note is this? Play it!'];
/** What the voice says at the end of a round. */
const END_SAY = {
  done: 'Good work! Every day you know a little more.',
  new: 'Hooray! You know a new one by heart.',
  black: 'Hooray! You know a new note. In your songs it is black now.',
  all: 'Hooray! Now you know them all.',
};
/** How long a child may think before the keys glow. A question the voice asks takes a while to hear. */
const THINK_MS = 8000;
const LISTEN_MS = 5000;
/** How long each note of a question sounds. */
const NOTE_MS = 500;
/** How long the name of the note may be heard before the next question. */
const REST_MS = 1300;

/** The note game: rounds of a minute or two, and the cards the child knows by now. `next` is the way on along today's path. */
export function NoteGame({ profile, colors, next, onExit }: { profile: Profile; colors: KeyColors; next?: Choice; onExit: () => void }) {
  const [before, setBefore] = useState<CardStates | null>(null);
  const [after, setAfter] = useState<CardStates | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => { void api.notes(profile.id).then(setBefore).catch(() => setFailed(true)); }, [profile.id]);

  if (failed) return <LoadFailed onBack={onExit} />;
  if (!before) return <div class="screen center grow"><h2>🔎</h2></div>;
  if (!after) return <Round profile={profile} colors={colors} states={before} onDone={setAfter} onExit={onExit} />;
  return <Album profile={profile} before={before} after={after} next={next} onAgain={() => { setBefore(after); setAfter(null); }} onHome={onExit} />;
}

/** The picture of a card: a note, or for children who do not read yet a letter or two pictures to choose from. */
function Picture({ card, answered }: { card: Card; answered: boolean }) {
  if (card.note) return <OneNote {...card.note} />;
  if (!card.sides) return <>{card.icon}</>;
  const side = (icon: string) => <span class={answered && icon !== card.icon ? 'faint' : ''}>{icon}</span>;
  return <>{side(card.sides[0])}<span class="ear">👂</span>{side(card.sides[1])}</>;
}

/** One round. The right keys glow for a new card, after a wrong key and after a long pause. */
function Round({ profile, colors, states, onDone, onExit }: { profile: Profile; colors: KeyColors; states: CardStates; onDone: (states: CardStates) => void; onExit: () => void }) {
  useWakeLock();
  const pressed = usePressed();
  const seconds = usePlayTime();
  const [round] = useState(() => new NoteRound(deckFor(profile.readingMode), states, localDay()));
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const [wrong, setWrong] = useState<number | null>(null);
  const timers = useRef<number[]>([]);
  const later = (ms: number, fn: () => void) => timers.current.push(window.setTimeout(fn, ms));

  const words = (): Cue => {
    const { card } = round.question;
    return round.helped ? [`note-${card.id}`, card.hint] : card.ask ? [`ask-${card.id}`, card.ask] : WHICH;
  };
  const hush = () => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
    round.question.heard.forEach(noteOff);
    stopSpeaking();
  };
  /** Play what there is to hear, then say the words. */
  const cue = (aloud: boolean) => {
    if (round.found) return; // the next question is on its way
    hush();
    const { heard } = round.question;
    heard.forEach((pitch, i) => {
      later(i * NOTE_MS, () => noteOn(pitch));
      later((i + 1) * NOTE_MS - 30, () => noteOff(pitch));
    });
    later(heard.length * NOTE_MS, () => say(...words(), aloud));
  };
  useEffect(() => hush, []);

  const { card, heard } = round.question;
  useEffect(() => {
    // "Which note is this?" is said once; from then on a note on the screen asks for itself
    cue(profile.voice && (round.helped || !!card.ask || round.answers.length === 0));
    const t = setTimeout(() => {
      if (round.helped || round.found) return;
      round.help();
      cue(profile.voice);
      redraw(0);
    }, THINK_MS + (card.ask ? LISTEN_MS : 0) + heard.length * NOTE_MS);
    return () => clearTimeout(t);
  }, [round.question]);

  /** What was answered counts, also when the child stops in the middle. */
  const save = () => {
    const s = seconds();
    if (round.answers.length > 0 || s > 0) void api.noteRound(profile.id, round.answers, s).catch(() => undefined);
  };
  const goOn = () => {
    if (round.next()) return redraw(0);
    save();
    onDone(round.states);
  };

  useEffect(
    () =>
      bus.subscribe((e) => {
        if (e.type !== 'on' || e.vel === 0) return;
        const { helped, question } = round;
        const r = round.press(e.pitch);
        if (r === 'wrong') {
          setWrong(e.pitch);
          setTimeout(() => setWrong((w) => (w === e.pitch ? null : w)), 450);
          if (!helped) cue(profile.voice);
        } else if (r === 'right') {
          hush();
          chime('ok');
          say(`name-${question.card.id}`, question.card.name, profile.voice);
          later(REST_MS, goOn);
        }
        redraw(0);
      }),
    [],
  );

  const reads = profile.readingMode !== 'pre';
  const answered = round.helped || round.found;
  return (
    <div class="screen">
      <div class="row">
        <button class="icon-btn" aria-label="Stop" onClick={() => { save(); onExit(); }}>✕</button>
        <div class="bar"><div style={{ width: `${(round.answers.length / ROUND) * 100}%` }} /></div>
        <PianoBadge />
      </div>
      <div class="coach">
        <span class="ic">🔎</span>
        <div class="say grow">{!reads ? null : round.found ? <span class="word">{card.name}</span> : words()[1]}</div>
        <button class="icon-btn" aria-label="Say it again" onClick={() => cue(true)}>🔊</button>
      </div>
      <div class="question" data-card={card.id} data-state={round.found ? 'found' : round.question.intro ? 'new' : round.helped ? 'help' : 'ask'}>
        <Picture card={card} answered={answered} />
      </div>
      <div class="grow">
        <Keyboard range={round.range} colors={colors} lit={new Map(round.glow().map((p) => [p, 0]))} pressed={pressed} wrong={wrong} {...pressHandlers()} />
      </div>
    </div>
  );
}

/** The end of a round: everything there is to learn, and how much of it the child knows. */
function Album({ profile, before, after, next, onAgain, onHome }: { profile: Profile; before: CardStates; after: CardStates; next?: Choice; onAgain: () => void; onHome: () => void }) {
  const deck = deckFor(profile.readingMode);
  const known = deck.filter((c) => after[c.id]?.known);
  const isNew = (c: Card) => known.includes(c) && !before[c.id]?.known;
  const how = !known.some(isNew) ? 'done' : known.length === deck.length ? 'all' : deck[0].note && profile.noteColors === 'fade' ? 'black' : 'new';
  useEffect(() => {
    chime('done');
    say(`note-game-${how}`, END_SAY[how], profile.voice);
  }, []);
  return (
    <div class="screen">
      <Confetti />
      <div class="center grow">
        {profile.readingMode !== 'pre' ? <h1>{END_SAY[how]}</h1> : null}
        <span class="pill">🔎 {known.length}/{deck.length}</span>
        <div class="album" style={{ '--n': deck.length / 3 }}>
          {deck.map((c) => (
            <div class={isNew(c) ? 'known new' : known.includes(c) ? 'known' : after[c.id] ? 'begun' : ''} data-card={c.id}>
              {c.note ? <OneNote {...c.note} /> : c.icon}
            </div>
          ))}
        </div>
        <Choices list={[{ label: '↻ Again', go: onAgain }, next]} main={next} onHome={onHome} />
      </div>
    </div>
  );
}
