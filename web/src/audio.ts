// Sound: a soft synth for touch/keyboard input (a real piano makes its own sound), small chimes, and spoken prompts.
let ctx: AudioContext | null = null;
const audio = (): AudioContext | null => {
  try {
    ctx ??= new (window.AudioContext || (window as any).webkitAudioContext)();
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
};

const freq = (pitch: number) => 440 * 2 ** ((pitch - 69) / 12);

const voices = new Map<number, { stop: () => void }>();

/** Start a piano-ish note; returns nothing, release with noteOff(pitch). */
export function noteOn(pitch: number, vel = 80): void {
  const c = audio();
  if (!c) return;
  noteOff(pitch);
  const now = c.currentTime;
  const gain = c.createGain();
  const level = 0.08 + (vel / 127) * 0.22;
  gain.gain.setValueAtTime(0, now);
  gain.gain.linearRampToValueAtTime(level, now + 0.01);
  gain.gain.exponentialRampToValueAtTime(level * 0.35, now + 0.4);
  gain.connect(c.destination);
  const oscs = [1, 2, 3].map((h, i) => {
    const o = c.createOscillator();
    o.type = i === 0 ? 'triangle' : 'sine';
    o.frequency.value = freq(pitch) * h;
    const g = c.createGain();
    g.gain.value = [1, 0.3, 0.1][i];
    o.connect(g).connect(gain);
    o.start(now);
    return o;
  });
  voices.set(pitch, {
    stop: () => {
      const t = c.currentTime;
      gain.gain.cancelScheduledValues(t);
      gain.gain.setValueAtTime(Math.min(gain.gain.value, level), t); // a note let go at once still says 1 here, much too loud
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
      oscs.forEach((o) => o.stop(t + 0.3));
    },
  });
}

export function noteOff(pitch: number): void {
  voices.get(pitch)?.stop();
  voices.delete(pitch);
}

export function chime(kind: 'ok' | 'done'): void {
  const c = audio();
  if (!c) return;
  const notes = kind === 'ok' ? [88] : [84, 88, 91, 96];
  notes.forEach((n, i) => {
    const t = c.currentTime + i * 0.11;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = 'sine';
    o.frequency.value = freq(n);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(kind === 'ok' ? 0.05 : 0.12, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + (kind === 'ok' ? 0.25 : 0.6));
    o.connect(g).connect(c.destination);
    o.start(t);
    o.stop(t + 0.7);
  });
}

/** Clips recorded by the family, by what they say: "posture" is "posture.mp3". */
let clips = new Map<string, string>();
let playing: HTMLAudioElement | undefined;
export const setClips = (files: string[]): void => { clips = new Map(files.map((f) => [f.slice(0, f.lastIndexOf('.')), f])); };

/** Plays the family's own voice clip if there is one for `key`, otherwise speaks the text. */
export function say(key: string, text: string, enabled = true): void {
  if (!enabled) return;
  stopSpeaking();
  const clip = clips.get(key);
  if (clip) {
    playing = new Audio(`/voice/${clip}`);
    void playing.play().catch(() => undefined);
    return;
  }
  if (!('speechSynthesis' in window) || !text) return;
  const u = new SpeechSynthesisUtterance(text);
  u.rate = 0.9;
  u.pitch = 1.1;
  // voices on this device first: the others need the internet and send every sentence there
  const english = speechSynthesis.getVoices().filter((x) => x.lang.startsWith('en'));
  const here = english.filter((x) => x.localService);
  const choice = here.length > 0 ? here : english;
  const v = choice.find((x) => /samantha|ava|allison|zira|female/i.test(x.name)) ?? choice[0];
  if (v) u.voice = v;
  speechSynthesis.speak(u);
}

export const speaking = (): boolean => playing?.paused === false || ('speechSynthesis' in window && speechSynthesis.speaking);

export function stopSpeaking(): void {
  playing?.pause();
  if ('speechSynthesis' in window) speechSynthesis.cancel();
}

/** Metronome tick; the first beat of a bar is higher. */
export function tick(accent: boolean): void {
  const c = audio();
  if (!c) return;
  const t = c.currentTime;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = 'square';
  o.frequency.value = accent ? 1500 : 1000;
  g.gain.setValueAtTime(0.06, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
  o.connect(g).connect(c.destination);
  o.start(t);
  o.stop(t + 0.06);
}
