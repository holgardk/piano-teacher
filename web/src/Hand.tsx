import type { HandChoice } from '../../shared/songs';
import type { Hand as Side, KeyColors, Lesson } from '../../shared/types';

// Right hand seen from above, thumb on the left like the keys C D E F G under it. The left hand is its mirror image.
const XS = [66, 104, 138, 172, 204]; // finger centres
const TOPS = [64, 30, 14, 28, 50]; // fingertip tops
const BOTTOM = [122, 114, 114, 114, 114];
const TILT = [-30, 0, 0, 0, 0];
const WIDTH = 260;
const SKIN = '#f1c9a5';
const NAME: Record<HandChoice, string> = { R: 'Right hand', L: 'Left hand', RL: 'Both hands' };

/** Each fingertip wears the color of its key's sticker and shows its number, so "red finger, red key" teaches the match. */
function Hand({ side, keys, colors, active, dim, wiggle }: { side: Side; keys: number[]; colors: KeyColors; active: number[]; dim: boolean; wiggle?: boolean }) {
  const right = side === 'R';
  return (
    <svg class="hand" viewBox={`0 0 ${WIDTH} 160`} role="img" aria-label={`${NAME[side]}: thumb is 1, little finger is 5`}>
      <rect x={right ? 46 : 38} y="92" width="176" height="62" rx="30" fill={SKIN} stroke="#d9ab84" stroke-width="2" />
      {XS.map((centre, i) => {
        const on = active.includes(i + 1);
        const c = colors[((keys[right ? i : 4 - i] % 12) + 12) % 12];
        const x = right ? centre : WIDTH - centre;
        const top = TOPS[i];
        return (
          <g class={`finger-g ${on ? 'on' : ''} ${on && wiggle ? 'wiggle' : ''}`} style={{ opacity: dim && !on ? 0.4 : 1 }}>
            <g transform={`rotate(${right ? TILT[i] : -TILT[i]} ${x} ${BOTTOM[i]})`}>
              <rect x={x - 17} y={top} width="34" height={BOTTOM[i] - top} rx="17" fill={SKIN} stroke={on ? c : '#d9ab84'} stroke-width={on ? 5 : 2} />
              <circle cx={x} cy={top + 20} r="16" fill={c} stroke="rgba(0,0,0,.3)" stroke-width="2" />
              <text x={x} y={top + 27} text-anchor="middle" font-size="21" font-weight="900" fill="#fff" stroke="rgba(0,0,0,.5)" stroke-width=".9">{i + 1}</text>
            </g>
          </g>
        );
      })}
    </svg>
  );
}

/**
 * The hands that lie on the keys in this lesson. The fingers in `active` glow and bob while all others dim;
 * `wiggle` draws the eye to them after a wrong key. A finger that is not certain (0 or missing) is not shown.
 */
export function Hands({ lesson, colors, active, wiggle }: { lesson: Lesson; colors: KeyColors; active: { hand: Side; finger?: number }[]; wiggle?: boolean }) {
  const sure = active.filter((a) => a.finger);
  const hand = (side: Side, keys?: number[]) =>
    keys ? <Hand side={side} keys={keys} colors={colors} active={sure.filter((a) => a.hand === side).map((a) => a.finger!)} dim={sure.length > 0} wiggle={wiggle} /> : null;
  if (!lesson.hand && !lesson.leftHand) return null;
  return <div class="hands">{hand('L', lesson.leftHand)}{hand('R', lesson.hand)}</div>;
}

/** A small sign for the hand a piece is played with, also for children who cannot read "left" and "right" yet. */
export const HandSign = ({ hands }: { hands: HandChoice }) => (
  <span class="hand-sign" role="img" aria-label={NAME[hands]}>
    {(hands === 'RL' ? ['L', 'R'] : [hands]).map((side) => (
      <svg viewBox="20 8 220 150">
        <g transform={side === 'R' ? undefined : `matrix(-1 0 0 1 ${WIDTH} 0)`} fill="currentColor">
          <rect x="82" y="92" width="136" height="62" rx="28" />
          {XS.map((x, i) => <rect x={x - 12} y={TOPS[i]} width="24" height={BOTTOM[i] + 10 - TOPS[i]} rx="12" transform={`rotate(${TILT[i]} ${x} ${BOTTOM[i]})`} />)}
        </g>
      </svg>
    ))}
  </span>
);
