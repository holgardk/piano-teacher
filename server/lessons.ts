import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Lesson } from '../shared/types';

/** What is wrong with a lesson, in words that help the person who wrote it. */
function problem(l: Lesson): string | undefined {
  const isKey = (p: unknown) => Number.isInteger(p) && (p as number) >= 21 && (p as number) <= 108;
  if (!/^[a-z0-9-]{1,60}$/.test(l.id)) return 'the id may only have small letters, digits and hyphens';
  if (typeof l.unit !== 'number' || typeof l.order !== 'number') return 'unit and order must be numbers';
  if (!l.title || !l.icon) return 'title or icon is missing';
  if (!l.say?.intro || !l.say.success) return 'say.intro or say.success is missing';
  if (l.range?.length !== 2 || !l.range.every(isKey) || l.range[0] >= l.range[1]) return 'range must be the first and the last key, from 21 to 108';
  if (!Array.isArray(l.steps) || l.steps.length === 0) return 'there are no steps';
  const [low, high] = l.range;
  const bad = l.steps.findIndex((s) => !s.pitches?.length || !s.pitches.every((p) => isKey(p) && p >= low && p <= high));
  return bad >= 0 ? `step ${bad + 1} needs pitches inside the range` : undefined;
}

/** The lessons that ship with the app and the family's own, in the order they are learned. A mistake in an own lesson only costs that lesson. */
export function loadLessons(dir: string, ownDir?: string): Lesson[] {
  const lessons: Lesson[] = [];
  for (const from of ownDir ? [dir, ownDir] : [dir])
    for (const f of readdirSync(from).filter((x) => x.endsWith('.json')).sort())
      try {
        const l = JSON.parse(readFileSync(join(from, f), 'utf8')) as Lesson;
        const why = lessons.some((x) => x.id === l.id) ? `there is already a lesson ${l.id}` : problem(l);
        if (why) throw new Error(why);
        lessons.push(l);
      } catch (e) {
        const what = `lesson file ${join(from, f)}: ${(e as Error).message}`;
        if (from === dir) throw new Error(what);
        console.warn(`skipping ${what}`);
      }
  return lessons.sort((a, b) => a.unit - b.unit || a.order - b.order);
}
