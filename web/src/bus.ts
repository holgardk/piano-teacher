// One input bus for every way a key can be pressed: the Piano Node (real piano), Web MIDI (laptop Chrome),
// the on-screen keyboard and the computer keyboard. Screens subscribe here and never care about the source.
import { useEffect, useLayoutEffect, useState } from 'preact/hooks';
import type { HubMessage, InputEvent } from '../../shared/types';

type Listener = (e: InputEvent) => void;

class Bus {
  private listeners = new Set<Listener>();
  held = new Map<number, string>();

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit(e: InputEvent): void {
    if (e.type === 'on' && e.vel > 0) this.held.set(e.pitch, e.source);
    else if (e.type === 'off' || (e.type === 'on' && e.vel === 0)) this.held.delete(e.pitch);
    for (const l of this.listeners) l(e);
  }
}

export const bus = new Bus();

/** How a screen hears the keys: from the moment it is drawn. With useEffect it would start a little later, and a quick press would get lost. */
export function useKeys(fn: Listener, deps: unknown[] = []): void {
  useLayoutEffect(() => bus.subscribe(fn), deps);
}

export interface HubStatus {
  hub: boolean;
  node: boolean;
  nodeName?: string;
  /** the piano plugged into this device ('off' = not asked for) */
  midi: 'off' | 'waiting' | 'on' | 'denied' | 'unsupported';
  midiName?: string;
  lastEventAt: number;
}

let status: HubStatus = { hub: false, node: false, midi: 'off', lastEventAt: 0 };
const statusListeners = new Set<(s: HubStatus) => void>();
const setStatus = (p: Partial<HubStatus>) => {
  status = { ...status, ...p };
  statusListeners.forEach((l) => l(status));
};

export function useHubStatus(): HubStatus {
  const [s, setS] = useState(status);
  useEffect(() => {
    statusListeners.add(setS);
    setS(status);
    return () => {
      statusListeners.delete(setS);
    };
  }, []);
  return s;
}

/** Connects to the server hub and keeps reconnecting. Call once at startup. */
export function connectHub(): void {
  const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?role=app`;
  let delay = 500;
  const open = () => {
    const ws = new WebSocket(url);
    ws.onopen = () => {
      delay = 500;
      setStatus({ hub: true });
    };
    ws.onmessage = (ev) => {
      let m: HubMessage;
      try {
        m = JSON.parse(String(ev.data));
      } catch {
        return;
      }
      if (m.type === 'event') {
        setStatus({ lastEventAt: Date.now() });
        bus.emit(m.event);
      } else if (m.type === 'node') {
        setStatus({ node: m.connected, nodeName: m.port ?? m.name });
      }
    };
    ws.onclose = () => {
      setStatus({ hub: false, node: false });
      setTimeout(open, delay);
      delay = Math.min(delay * 2, 8000);
    };
    ws.onerror = () => ws.close();
  };
  open();
}

const OWN_PIANO = 'own-piano';

/** Is the piano plugged into this device? Asked for with ?midi=web in the address, or switched on by a grown-up. */
export function ownPiano(): boolean {
  if (new URLSearchParams(location.search).get('midi') === 'web') return true;
  try {
    return localStorage.getItem(OWN_PIANO) === 'yes';
  } catch {
    return false;
  }
}

/** Remember that the piano is plugged into this device, and listen to it from now on. */
export function rememberOwnPiano(): void {
  try {
    localStorage.setItem(OWN_PIANO, 'yes');
  } catch {
    /* private window: only until the page is closed */
  }
  void connectWebMidi();
}

/** Web MIDI works in Chrome and Edge on a computer or Android; iPad browsers do not have it. */
export async function connectWebMidi(): Promise<void> {
  if (!('requestMIDIAccess' in navigator)) return setStatus({ midi: 'unsupported' });
  setStatus({ midi: 'waiting' });
  let access: MIDIAccess;
  try {
    access = await navigator.requestMIDIAccess();
  } catch {
    return setStatus({ midi: 'denied' });
  }
  const attach = () => {
    const pianos = [...access.inputs.values()].filter((i) => i.state === 'connected' && !/through/i.test(i.name ?? ''));
    for (const input of pianos)
      input.onmidimessage = (m) => {
        const [st, a, b] = m.data ?? [];
        const t = performance.now();
        const kind = st & 0xf0;
        if (kind === 0x90 && b > 0) bus.emit({ type: 'on', pitch: a, vel: b, t, source: 'webmidi' });
        else if (kind === 0x80 || (kind === 0x90 && b === 0)) bus.emit({ type: 'off', pitch: a, t, source: 'webmidi' });
        else if (kind === 0xb0 && a === 64) bus.emit({ type: 'cc', cc: a, value: b, t, source: 'webmidi' });
      };
    setStatus({ midi: pianos.length > 0 ? 'on' : 'waiting', midiName: pianos[0]?.name ?? undefined });
  };
  attach();
  access.onstatechange = (e) => {
    // a key held while the cable comes out would stay down for ever
    if (e.port?.state === 'disconnected')
      for (const [pitch, source] of [...bus.held]) if (source === 'webmidi') bus.emit({ type: 'off', pitch, t: performance.now(), source: 'webmidi' });
    attach();
  };
}

// Computer keyboard as a piano (dev and parents): A W S E D F T G Y H U J K = C4..C5.
const KEY_OFFSETS: Record<string, number> = { KeyA: 0, KeyW: 1, KeyS: 2, KeyE: 3, KeyD: 4, KeyF: 5, KeyT: 6, KeyG: 7, KeyY: 8, KeyH: 9, KeyU: 10, KeyJ: 11, KeyK: 12 };
export function connectComputerKeyboard(): void {
  const down = new Set<string>();
  addEventListener('keydown', (e) => {
    const off = KEY_OFFSETS[e.code];
    if (off === undefined || e.repeat || e.ctrlKey || e.metaKey || e.altKey || down.has(e.code)) return;
    if ((e.target as HTMLElement | null)?.tagName === 'INPUT') return;
    down.add(e.code);
    bus.emit({ type: 'on', pitch: 60 + off, vel: 80, t: performance.now(), source: 'keyboard' });
  });
  addEventListener('keyup', (e) => {
    const off = KEY_OFFSETS[e.code];
    if (off === undefined || !down.delete(e.code)) return;
    bus.emit({ type: 'off', pitch: 60 + off, t: performance.now(), source: 'keyboard' });
  });
}
