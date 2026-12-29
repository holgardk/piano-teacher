// Fake Piano Node: connects like the real bridge and "plays" a lesson, so the app can be tested without a piano.
//   npm run emulate -- --lesson u1-04-hot-cross-buns --tempo 500 --mistakes 2         (wait-mode pace, ignores rhythm)
//   npm run emulate -- --lesson u1-01-middle-c --rhythm --lead 1000                   (plays on the beat after a line on stdin)
//   npm run emulate -- --lesson s.twinkle-twinkle.R.0                                 (a song from the library: s.<song>.<R|L|RL>.<part>)
import { createInterface } from 'node:readline';
import { WebSocket } from 'ws';
import { schedule } from '../shared/rhythm';
import type { Lesson, NodeMessage } from '../shared/types';

const arg = (name: string, def: string): string => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : def;
};
const flag = (name: string) => process.argv.includes(`--${name}`);

const server = arg('server', process.env.PIANO_SERVER ?? 'ws://localhost:8080');
const token = arg('token', process.env.NODE_TOKEN ?? '');
const lessonId = arg('lesson', 'u1-01-middle-c');
const tempo = Number(arg('tempo', '600'));
const mistakes = Number(arg('mistakes', '0'));
const startDelay = Number(arg('delay', '1500'));
const lead = Number(arg('lead', '1000'));
const jitter = Number(arg('jitter', '60'));

const answer = await fetch(`${server.replace(/^ws/, 'http')}/api/lessons/${lessonId}`).catch(() => undefined);
if (!answer?.ok) {
  console.error(answer ? `the server has no lesson ${lessonId}` : `no server at ${server}`);
  process.exit(1);
}
const lesson = (await answer.json()) as Lesson;
const ws = new WebSocket(`${server}/ws?role=node&token=${encodeURIComponent(token)}`);
const send = (m: NodeMessage) => ws.send(JSON.stringify(m));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

ws.on('error', (e) => {
  console.error('cannot connect:', e.message);
  process.exit(1);
});

ws.on('close', (code) => {
  if (code !== 4401) return;
  console.error('the server refused the token: start the server with NODE_TOKEN, and set the same here or pass --token');
  process.exit(1);
});

async function playWaitStyle() {
  console.log(`playing "${lesson.title}" (${lesson.steps.length} steps) with ${mistakes} mistake(s) at ${tempo} ms/note`);
  await sleep(startDelay);
  const scoredIdx = lesson.steps.map((s, i) => (s.kind === 'position' ? -1 : i)).filter((i) => i >= 0);
  const wrongAt = new Set<number>();
  while (wrongAt.size < Math.min(mistakes, scoredIdx.length)) wrongAt.add(scoredIdx[Math.floor(Math.random() * scoredIdx.length)]);
  const press = async (pitch: number) => {
    send({ type: 'on', pitch, vel: 70 + Math.floor(Math.random() * 30), t: performance.now() });
    await sleep(120);
    send({ type: 'off', pitch, t: performance.now() });
  };
  for (let i = 0; i < lesson.steps.length; i++) {
    const step = lesson.steps[i];
    if (wrongAt.has(i)) {
      await press(step.pitches[0] + 1); // a black key next to the right one
      await sleep(tempo / 2);
    }
    for (const p of step.pitches) send({ type: 'on', pitch: p, vel: 80, t: performance.now() });
    await sleep(120);
    for (const p of step.pitches) send({ type: 'off', pitch: p, t: performance.now() });
    await sleep(tempo);
  }
}

async function playOnBeat() {
  const { notes, totalMs } = schedule(lesson.steps, (lesson.bpm ?? 60) * Number(arg('speed', '1')));
  console.log(`ready: will play "${lesson.title}" on the beat (${notes.length} notes) when a line arrives on stdin`);
  await new Promise<void>((res) => createInterface({ input: process.stdin }).once('line', () => res()));
  await sleep(lead);
  const t0 = performance.now();
  for (const n of notes) {
    const due = t0 + n.at + (Math.random() * 2 - 1) * jitter;
    await sleep(Math.max(0, due - performance.now()));
    send({ type: 'on', pitch: n.pitch, vel: 80, t: performance.now() });
    setTimeout(() => send({ type: 'off', pitch: n.pitch, t: performance.now() }), 120);
  }
  await sleep(Math.min(300, totalMs));
}

ws.on('open', async () => {
  send({ type: 'hello', name: 'emulator', port: 'Emulated Yamaha P-145' });
  if (flag('rhythm')) await playOnBeat();
  else await playWaitStyle();
  console.log('done');
  ws.close();
  process.exit(0); // the stdin reader would otherwise keep the process alive
});
