import { useMemo } from 'preact/hooks';
import type { BlackNotes } from '../../shared/notes';
import { LINES, ledgerSteps, staffPos, type Clef } from '../../shared/staff';
import type { KeyColors, LessonStep } from '../../shared/types';
import { GLYPHS, type GlyphName } from './glyphs';
import { PLAYHEAD, layoutScore, yOf } from './score';

const LEFT = 80; // the music disappears here, before it reaches the clef

const Glyph = ({ glyph, x, y }: { glyph: GlyphName; x: number; y: number }) => <path class="ink" d={GLYPHS[glyph]} transform={`translate(${x} ${y})`} />;
const ClefSign = ({ clef }: { clef: Clef }) => (clef === 'treble' ? <Glyph glyph="gClef" x={12} y={yOf(32, clef)} /> : <Glyph glyph="fClef" x={12} y={yOf(24, clef)} />);

/**
 * Scrolling score: the current note sits on the playhead, played notes fade out to the left. Notes from step `to` on are not played and faint too.
 * The heads have the colors of their keys, except those in `black`.
 */
export function Staff({ steps, idx, to, colors, black, timeSig }: { steps: LessonStep[]; idx: number; to?: number; colors: KeyColors; black: BlackNotes; timeSig?: [number, number] }) {
  const { clefs, columns, bars, end, width, top, bottom, lyricY } = useMemo(() => layoutScore(steps, timeSig), [steps, timeSig]);
  const columnOf = (step: number) => {
    const i = columns.findIndex((c) => c.step !== undefined && c.step >= step);
    return i < 0 ? columns.length : i;
  };
  const cur = columnOf(idx);
  const stop = to === undefined ? columns.length : columnOf(to);
  const x = columns[cur]?.x ?? end + 40;
  // a long piece has thousands of notes: only draw what can be seen, or scrolls into view with the next note
  const near = (at: number, from = at) => at > x - 320 && from < x + width;
  const [staffTop, staffBottom] = [yOf(LINES[clefs[0]][4], clefs[0]), yOf(LINES[clefs.at(-1)!][0], clefs.at(-1)!)];
  const barLine = (at: number, cls = 'barline') => <line class={cls} x1={at} x2={at} y1={staffTop} y2={staffBottom} />;

  return (
    <svg class={`staff ${clefs.length === 2 ? 'grand' : clefs[0]}`} viewBox={`0 ${top} ${width} ${bottom - top}`} role="img" aria-label="The notes to play">
      <defs><clipPath id="staff-clip"><rect x={LEFT} y={top} width={width - LEFT} height={bottom - top} /></clipPath></defs>
      <rect class="hl" x={PLAYHEAD - 30} y={top + 3} width="60" height={bottom - top - 6} rx="14" />
      {clefs.map((clef) => (
        <g>
          {LINES[clef].map((s) => <line class="ln" x1="0" x2={width} y1={yOf(s, clef)} y2={yOf(s, clef)} />)}
          <ClefSign clef={clef} />
          {timeSig?.map((n, row) => [...String(n)].map((d, i, all) => <Glyph glyph={`digit${d}` as GlyphName} x={58 + (i - all.length / 2) * 17} y={yOf(LINES[clef][row === 0 ? 3 : 1], clef)} />))}
        </g>
      ))}
      {clefs.length === 2 ? barLine(1) : null}
      <g clip-path="url(#staff-clip)">
        <g class="notes" style={{ transform: `translateX(${PLAYHEAD - x}px)` }}>
          {bars.filter((b) => near(b)).map((b) => <g key={b}>{barLine(b)}</g>)}
          {near(end) ? <g key="end">{barLine(end)}{barLine(end + 6, 'barline thick')}</g> : null}
          {columns.map((c, i) => near(c.x, c.from) ? (
            <g key={c.tick} class={i < cur || i >= stop ? 'played' : i === cur ? 'now' : ''}>
              {c.linePath ? <path class="ln" d={c.linePath} /> : null}
              {c.stemPath ? <path class="stem" d={c.stemPath} /> : null}
              {c.beamPath ? <path class="ink" d={c.beamPath} /> : null}
              {c.tiePath ? <path class="tie" d={c.tiePath} /> : null}
              {c.marks.map((m) => <Glyph {...m} />)}
              {c.heads.map((h) => <ellipse cx={h.x} cy={h.y} rx="8.4" ry="5.8" transform={`rotate(-20 ${h.x} ${h.y})`} class={h.hollow ? 'head hollow' : 'head'} style={black.has(h.note) ? undefined : { '--c': colors[((h.pitch % 12) + 12) % 12] }} />)}
              {c.dots.map((d) => <circle class="ink" cx={d.x} cy={d.y} r="2.2" />)}
              {c.tuplets.map((t) => <text class="tuplet" x={t.x} y={t.y}>{t.n}</text>)}
              {c.word ? <text class="lyric" x={c.x} y={lyricY}>{c.word}</text> : null}
            </g>
          ) : null)}
        </g>
      </g>
    </svg>
  );
}

/** One note on its staff, black as in printed music. */
export function OneNote({ clef, pitch }: { clef: Clef; pitch: number }) {
  const { step } = staffPos(pitch);
  const [x, y] = [104, yOf(step, clef)];
  const up = step < LINES[clef][2];
  return (
    <svg class="staff one" viewBox={`0 ${yOf(LINES[clef][4], clef) - 26} 150 92`} role="img" aria-label="A note">
      {LINES[clef].map((s) => <line class="ln" x1="0" x2="150" y1={yOf(s, clef)} y2={yOf(s, clef)} />)}
      <ClefSign clef={clef} />
      {ledgerSteps(step, clef).map((s) => <line class="ln" x1={x - 14} x2={x + 14} y1={yOf(s, clef)} y2={yOf(s, clef)} />)}
      <path class="stem" d={`M${x + (up ? 7.5 : -7.5)} ${y}v${up ? -35 : 35}`} />
      <ellipse class="head" cx={x} cy={y} rx="8.4" ry="5.8" transform={`rotate(-20 ${x} ${y})`} />
    </svg>
  );
}
