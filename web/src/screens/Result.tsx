import { Confetti, Stars } from '../common';
import type { LessonOutcome } from './Lesson';
import type { Profile } from '../../../shared/types';

export interface Choice {
  label: string;
  go: () => void;
}

/** The buttons at the end of a piece or a game; `main` is the way on and stands out. */
export const Choices = ({ list, main, onHome }: { list: (Choice | undefined)[]; main?: Choice; onHome: () => void }) => (
  <div class="row" style={{ flexWrap: 'wrap', justifyContent: 'center' }}>
    {list.map((c) => c && (
      <button class={`big-btn ${c === main ? '' : 'alt'}`} style={c === main ? undefined : { fontSize: '28px', minHeight: '72px' }} onClick={c.go}>{c.label}</button>
    ))}
    <button class="icon-btn" aria-label="Home" onClick={onHome}>🏠</button>
  </div>
);

/** `next` is the way on; `tricky` leads to the hardest bit of the piece and comes first when it cost a star. */
export function Result({ profile, outcome, next, tricky, onAgain, onHome }: { profile: Profile; outcome: LessonOutcome; next?: Choice; tricky?: Choice; onAgain: () => void; onHome: () => void }) {
  const { stars, drill, lesson } = outcome;
  const main = tricky && stars < 3 ? tricky : next;
  const praise = drill ? (drill.cleared ? 'You fixed it!' : 'Good work! It gets easier every time.') : outcome.praise ?? lesson.say.success;
  return (
    <div class="screen">
      <Confetti />
      <div class="center grow">
        <div class="celebrate">{drill ? '🎯' : stars >= 3 ? '🏆' : stars === 2 ? '🌟' : '🎉'}</div>
        {drill ? null : <Stars n={stars} />}
        {profile.readingMode !== 'pre' ? <h1>{praise}</h1> : null}
        <Choices list={[{ label: '↻ Again', go: onAgain }, tricky, next]} main={main} onHome={onHome} />
      </div>
    </div>
  );
}
