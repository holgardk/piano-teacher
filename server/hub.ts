import type { WebSocket } from 'ws';
import type { HubMessage, InputEvent, NodeMessage } from '../shared/types';

const int = (v: unknown, lo: number, hi: number): v is number => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;

/** Parse and validate one frame from the Piano Node. Returns null for anything unexpected. */
export function parseNodeMessage(raw: string): NodeMessage | null {
  let m: any;
  try {
    m = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!m || typeof m !== 'object') return null;
  switch (m.type) {
    case 'on':
      return int(m.pitch, 0, 127) && int(m.vel, 0, 127) ? { type: 'on', pitch: m.pitch, vel: m.vel, t: Number(m.t) || 0 } : null;
    case 'off':
      return int(m.pitch, 0, 127) ? { type: 'off', pitch: m.pitch, t: Number(m.t) || 0 } : null;
    case 'cc':
      return int(m.cc, 0, 127) && int(m.value, 0, 127) ? { type: 'cc', cc: m.cc, value: m.value, t: Number(m.t) || 0 } : null;
    case 'hello':
      return { type: 'hello', name: String(m.name ?? 'piano-node').slice(0, 60), port: m.port ? String(m.port).slice(0, 80) : undefined };
    case 'ping':
      return { type: 'ping', t: Number(m.t) || 0 };
    default:
      return null;
  }
}

/**
 * One piano, one room: events from the node go to every app client.
 * Event time `t` is rewritten to the server's clock at receipt so every client sees one timeline.
 */
export class Hub {
  private apps = new Set<WebSocket>();
  private nodes = new Set<WebSocket>();
  private nodeInfo: { name?: string; port?: string } = {};
  eventsRelayed = 0;

  get nodeConnected(): boolean {
    return this.nodes.size > 0;
  }

  addApp(ws: WebSocket): void {
    this.apps.add(ws);
    ws.on('close', () => this.apps.delete(ws));
    ws.on('error', () => this.apps.delete(ws));
    this.send(ws, { type: 'node', connected: this.nodeConnected, ...this.nodeInfo });
    ws.on('message', (data) => {
      try {
        const m = JSON.parse(String(data));
        if (m?.type === 'ping') this.send(ws, { type: 'pong', t: Number(m.t) || 0, now: Date.now() });
      } catch {
        /* ignore malformed frames from apps */
      }
    });
  }

  addNode(ws: WebSocket): void {
    this.nodes.add(ws);
    this.broadcastNode();
    ws.on('message', (data) => this.fromNode(ws, String(data)));
    const gone = () => {
      if (this.nodes.delete(ws)) this.broadcastNode();
    };
    ws.on('close', gone);
    ws.on('error', gone);
  }

  private fromNode(ws: WebSocket, raw: string): void {
    const m = parseNodeMessage(raw);
    if (!m) return;
    if (m.type === 'hello') {
      this.nodeInfo = { name: m.name, port: m.port };
      this.broadcastNode();
    } else if (m.type === 'ping') {
      ws.send(JSON.stringify({ type: 'pong', t: m.t, now: Date.now() }));
    } else {
      const t = Date.now();
      const event: InputEvent =
        m.type === 'on'
          ? { type: 'on', pitch: m.pitch, vel: m.vel, t, source: 'node' }
          : m.type === 'off'
            ? { type: 'off', pitch: m.pitch, t, source: 'node' }
            : { type: 'cc', cc: m.cc, value: m.value, t, source: 'node' };
      this.eventsRelayed++;
      this.broadcast({ type: 'event', event });
    }
  }

  private broadcastNode(): void {
    this.broadcast({ type: 'node', connected: this.nodeConnected, ...this.nodeInfo });
  }

  private send(ws: WebSocket, m: HubMessage): void {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m));
  }

  private broadcast(m: HubMessage): void {
    const s = JSON.stringify(m);
    for (const ws of this.apps) if (ws.readyState === ws.OPEN) ws.send(s);
  }
}
