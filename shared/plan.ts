import { handsOfLesson, lessonIdFor, parseLessonId, starsFor, type HandChoice } from './songs';
import { TIERS, type Help, type Lesson, type PlayMode, type SongSummary } from './types';

/** One piece on the path of the day. */
export interface PlanPiece {
  kind: 'warmup' | 'review' | 'new';
  done: boolean;
  id: string;
  mode: PlayMode;
  help: Help;
  title: string;
  icon?: string;
  pic?: string;
  hands: HandChoice;
}

/** The note game and the copycat game. */
export type Game = 'game' | 'copycat';
/** Between the pieces there is a round of a game, and the path ends with something the child chooses. */
export type PlanStep = PlanPiece | { kind: Game | 'fun'; done: boolean };

/** One finished try. `key` is the lesson id, with "#beat..." behind it for keep-the-beat; `day` is YYYY-MM-DD. */
export interface Try {
  key: string;
  stars: number;
  day: string;
}

/** The key of a try that was free play (no lesson or song can have this name). */
export const FREE_PLAY = 'free.play';
/** The keys of a finished round of the note game and of the copycat game. */
export const NOTE_GAME = 'note.game';
export const COPYCAT = 'copycat.game';
const GAME_KEYS: Record<Game, string> = { copycat: COPYCAT, game: NOTE_GAME };

type PlanLesson = Pick<Lesson, 'id' | 'unit' | 'title' | 'icon' | 'steps' | 'hand' | 'leftHand'>;
type PlanSong = Pick<SongSummary, 'id' | 'title' | 'icon' | 'pic' | 'level' | 'hands' | 'parts'>;

export interface PlanInput {
  today: string;
  /** oldest first */
  tries: Try[];
  /** in the order they are learned */
  lessons: PlanLesson[];
  /** from easy to hard */
  songs: PlanSong[];
  /** false for children who only get pictures and a voice */
  reads: boolean;
  /** the games that have something left to learn */
  games?: Game[];
}

/** A walk over five keys for the right hand, the left hand and both, and a change of chords: they take turns as the warm-up. */
const WARMUPS = ['u1-03-five-finger-walk', 'u1-08-left-hand-walk', 'u1-10-butterfly', 'u2-03-rocking-boat'];
/** Steps before the child's own choice. As long as there is no warm-up or review, new lessons fill the gap. */
const STEPS = 3;
/** Days until a piece should come back, by the stars of its last try (0 to 3): the weakest return first. */
const GAP = [1, 1, 3, 7];
/** Each further day on which a piece goes really well doubles that gap, at most this many times. */
const MAX_DOUBLINGS = 4;
/** Lessons with fewer notes than this are finger exercises; they are reviewed only while there are no songs yet. */
const SONG_NOTES = 10;
/** Stars that say a song goes well. */
const GOOD = 2;
/** After this many songs that go well at the highest level reached, new songs are one level harder. */
const SONGS_PER_LEVEL = 10;
/** A song further above that level was started for fun; the plan does not insist on finishing it. */
const REACH = 2;
/** The lessons of this unit come before all songs. */
const FIRST_UNIT = 1;
const INTERMEDIATE = TIERS[2].from;
/** Longer pieces are reviewed one part at a time. */
const MAX_PARTS_AT_ONCE = 4;

const DAY_MS = 86_400_000;
const max = Math.max;

/**
 * What comes next in a song: part by part, and at last the whole piece in one go. Both hands together (`goal` is 'RL')
 * come after each hand alone.
 */
function nextInSong(s: PlanSong, goal: HandChoice, learned: Map<string, number>): string | null {
  const knows = (hand: HandChoice, part: number) => learned.has(lessonIdFor(s.id, hand, part));
  if (knows(goal, 0)) return null;
  const part = s.parts[goal].find((p) => !knows(goal, p)) ?? 0;
  if (part === 0 && s.parts[goal].length > 0) return lessonIdFor(s.id, goal, 0); // every part is known
  const alone = goal === 'RL' ? (['R', 'L'] as const).find((h) => (part === 0 || s.parts[h].includes(part)) && !knows(h, part) && !knows(h, 0)) : undefined;
  return lessonIdFor(s.id, alone ?? goal, part);
}

/**
 * Today's practice: something easy to warm up, a round of a game, an older piece, something new, and then the child's own choice.
 * It is worked out from the tries before today, so it stays the same all day; today's tries only tick it off.
 */
export function makePlan({ today, tries, lessons, songs, reads, games = [] }: PlanInput): PlanStep[] {
  const learned = new Map<string, number>(); // best stars note by note
  const kept = new Map<string, number>(); // best stars to the beat, at any tempo
  const last = new Map<string, number>(); // which try was the latest, per lesson and per song
  const solid = new Map<string, number>(); // on how many days in a row a lesson went really well
  const playedToday = new Set<string>();
  tries.forEach((t, i) => {
    const [id, beat] = t.key.split('#');
    if (t.day >= today) return void playedToday.add(id);
    const best = beat ? kept : learned;
    if (t.stars > 0) best.set(id, max(best.get(id) ?? 0, t.stars));
    const sameDay = last.has(id) && tries[last.get(id)!].day === t.day;
    solid.set(id, t.stars < 3 ? 0 : max(1, (solid.get(id) ?? 0) + (sameDay ? 0 : 1)));
    last.set(id, i);
    const songId = parseLessonId(id)?.songId;
    if (songId) last.set(songId, i);
  });
  const lastTry = (id: string) => tries[last.get(id)!];

  const plan: PlanStep[] = [];
  const add = (kind: PlanPiece['kind'], id: string, mode: PlayMode, help: Help, of: PlanLesson | PlanSong) =>
    plan.push({
      kind, id, mode, help, title: of.title, icon: of.icon, pic: 'pic' in of ? of.pic : undefined,
      hands: 'steps' in of ? handsOfLesson(of) : parseLessonId(id)!.hand, done: playedToday.has(id),
    });
  /** A piece to play again: until every note is right, then to the beat. Readers get hints instead of lit keys. */
  const again = (kind: PlanPiece['kind'], id: string, of: PlanLesson | PlanSong) =>
    add(kind, id, (learned.get(id) ?? 0) >= 3 ? 'beat' : 'learn', reads && lastTry(of.id).stars >= GOOD ? 'some' : 'full', of);

  const known = lessons.filter((l) => learned.has(l.id));
  const unknown = lessons.filter((l) => !learned.has(l.id));
  const played = songs.filter((s) => last.has(s.id));

  // A song written for one hand can be played by either. The hands take turns, so that the left one does not fall
  // behind, and a song stays with the hand that played it last.
  const lastHand = (s: PlanSong) => parseLessonId(lastTry(s.id).key.split('#')[0])!.hand;
  const single = played.filter((s) => s.hands !== 'RL').map(lastHand);
  const turn = single.filter((h) => h === 'L').length > single.length / 2 ? 'R' : 'L';
  const goalOf = (s: PlanSong): HandChoice => (s.hands === 'RL' ? 'RL' : last.has(s.id) ? lastHand(s) : turn);
  const goals = (s: PlanSong): HandChoice[] => (s.hands === 'RL' ? ['RL'] : ['R', 'L']);
  const finished = (s: PlanSong) => goals(s).some((h) => nextInSong(s, h, learned) === null);

  /** Plays harder things already and never opened a lesson: a grown-up, say. */
  const noBeginner = known.length === 0 && played.some((s) => s.level >= INTERMEDIATE);
  // New songs are as hard as the hardest ones that go well. For a child that means to the beat:
  // finding the lit keys one by one is not playing yet.
  const good = played.filter((s) => finished(s) && (noBeginner || goals(s).some((h) => starsFor(kept, s.id, h, s.parts[h]) >= GOOD)));
  let level = max(1, ...good.map((s) => s.level));
  if (good.filter((s) => s.level === level).length >= SONGS_PER_LEVEL) level++;
  // Unit 2 is for a child whose songs have reached level 2 or 3, and so on. Whoever plays harder ones can do without it.
  const lessonsDue = noBeginner ? [] : unknown.filter((l) => level >= l.unit && level <= l.unit + 1);
  const started = played
    .filter((s) => !finished(s) && (noBeginner || s.level <= level + REACH))
    .sort((a, b) => last.get(b.id)! - last.get(a.id)!)[0];
  const untouched = songs.filter((s) => !last.has(s.id));
  const easiest = untouched.find((s) => s.level >= level) ?? untouched.at(-1);
  const length = (s: PlanSong) => s.parts[s.hands].length;
  const shortest = untouched.filter((s) => s.level === easiest!.level).sort((a, b) => length(a) - length(b))[0];
  const song = lessonsDue.some((l) => l.unit <= FIRST_UNIT) ? undefined : started ?? (lessonsDue.length === 0 ? shortest : undefined);

  const walks = known.filter((l) => WARMUPS.includes(l.id)).sort((a, b) => last.get(a.id)! - last.get(b.id)!);
  if (walks[0]) again('warmup', walks[0].id, walks[0]);

  const pieces = [
    ...known.filter((l) => !walks.includes(l)).map((l) => ({ id: l.id, of: l, exercise: l.steps.filter((x) => x.kind !== 'position').length < SONG_NOTES })),
    ...played.filter((s) => s !== song).flatMap((s) => {
      const hands = ['R', 'L', goalOf(s)] as HandChoice[]; // the best way to play it is the last one
      const hand = hands.findLast((h) => starsFor(learned, s.id, h, s.parts[h]) > 0);
      if (!hand) return [];
      const when = (part: number) => last.get(lessonIdFor(s.id, hand, part)) ?? -1;
      const part = s.parts[hand].length > MAX_PARTS_AT_ONCE ? [...s.parts[hand]].sort((a, b) => when(a) - when(b))[0] : 0;
      return [{ id: lessonIdFor(s.id, hand, part), of: s, exercise: false }];
    }),
  ];
  /** 1 on the day a piece should come back, more when it is overdue. */
  const due = ({ id, of }: { id: string; of: { id: string } }) => {
    const { day, stars } = lastTry(of.id);
    const gap = GAP[stars] * 2 ** Math.min(MAX_DOUBLINGS, max(0, (solid.get(id) ?? 0) - 1));
    return (Date.parse(today) - Date.parse(day)) / DAY_MS / gap;
  };
  const review = pieces.sort((a, b) => Number(a.exercise) - Number(b.exercise) || due(b) - due(a))[0];
  if (review) again('review', review.id, review.of);

  if (song) add('new', nextInSong(song, goalOf(song), learned)!, 'learn', 'full', song);
  else for (const l of lessonsDue.slice(0, STEPS - plan.length)) add('new', l.id, 'learn', 'full', l);

  // One game a day, and they take turns: the one that was played longest ago. It waits until there is a warm-up, because
  // the first days are for the first lessons.
  const game = [...games].sort((a, b) => (last.get(GAME_KEYS[a]) ?? -1) - (last.get(GAME_KEYS[b]) ?? -1))[0];
  if (game && walks[0]) plan.splice(1, 0, { kind: game, done: playedToday.has(GAME_KEYS[game]) });

  const planned = new Set(plan.map((s) => ('id' in s ? s.id : GAME_KEYS[game])));
  plan.push({ kind: 'fun', done: [...playedToday].some((id) => !planned.has(id)) });
  return plan;
}
