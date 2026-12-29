import { isBlack, type InputSource, type KeyColors } from '../../shared/types';

export interface KeyboardProps {
  range: [number, number];
  colors: KeyColors;
  /** pitch -> finger number (or 0 for none) for keys that should glow as the next target */
  lit: Map<number, number>;
  pressed: Set<number>;
  /** keys of the next chord that are down already, or count as down: they stop glowing */
  found?: number[];
  wrong: number | null;
  onDown: (pitch: number, source: InputSource) => void;
  onUp: (pitch: number, source: InputSource) => void;
  /** show the sticker dot on every white key (mirrors the real stickers; the one with the star is middle C) */
  stickers?: boolean;
}

/** Layout: white keys fill the width evenly; black keys sit across the gap, 60% as wide as a white key. */
export function layout(range: [number, number]) {
  const whites: number[] = [];
  for (let p = range[0]; p <= range[1]; p++) if (!isBlack(p)) whites.push(p);
  const w = 100 / whites.length;
  const blacks: { pitch: number; left: number }[] = [];
  for (let p = range[0]; p <= range[1]; p++) {
    if (!isBlack(p)) continue;
    const idx = whites.indexOf(p - 1);
    if (idx >= 0 && idx < whites.length - 1) blacks.push({ pitch: p, left: (idx + 1) * w - w * 0.3 });
  }
  return { whites, blacks, w };
}

/** Horizontal centre and width of a key as percentages of the keyboard width (used to line up falling notes). */
export function keyBox(range: [number, number], pitch: number): { cx: number; w: number } {
  const { whites, blacks, w } = layout(range);
  const wi = whites.indexOf(pitch);
  if (wi >= 0) return { cx: (wi + 0.5) * w, w };
  const b = blacks.find((x) => x.pitch === pitch);
  return b ? { cx: b.left + w * 0.3, w: w * 0.6 } : { cx: 0, w };
}

const sourceOf = (e: PointerEvent): InputSource => (e.pointerType === 'mouse' ? 'mouse' : 'touch');

export function Keyboard(props: KeyboardProps) {
  const { whites, blacks, w } = layout(props.range);
  const key = (pitch: number, black: boolean, left: number, width: number) => {
    const finger = props.lit.get(pitch);
    const color = props.colors[((pitch % 12) + 12) % 12];
    const found = props.found?.includes(pitch);
    const cls = ['key', black ? 'black' : 'white', finger !== undefined ? 'lit' : '', found || props.pressed.has(pitch) ? 'pressed' : '', found ? 'found' : '', props.wrong === pitch ? 'wrong' : '']
      .filter(Boolean)
      .join(' ');
    return (
      <div
        key={pitch}
        class={cls}
        data-pitch={pitch}
        style={{ left: `${left}%`, width: `${width}%`, '--k': width, '--c': color }}
        onPointerDown={(e) => {
          e.preventDefault();
          try {
            (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
          } catch {
            /* capture is only a nicety (keeps a sliding finger on its key); never block the key press */
          }
          props.onDown(pitch, sourceOf(e));
        }}
        onPointerUp={(e) => props.onUp(pitch, sourceOf(e))}
        onPointerCancel={(e) => props.onUp(pitch, sourceOf(e))}
        onContextMenu={(e) => e.preventDefault()}
      >
        {finger ? <span class="finger">{finger}</span> : null}
        {!black && props.stickers !== false ? <span class="sticker">{pitch === 60 ? '★' : null}</span> : null}
      </div>
    );
  };
  return (
    <div class="keyboard" role="group" aria-label="Piano keys">
      {whites.map((p, i) => key(p, false, i * w, w))}
      {blacks.map((b) => key(b.pitch, true, b.left, w * 0.6))}
    </div>
  );
}
