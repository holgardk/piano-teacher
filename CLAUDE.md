# CLAUDE.md — piano-teacher

Piano teacher for young children: a server at home and a web app on the device
at the piano. No cloud, no accounts with anyone else. README.md says what it does
and how to start it, docs/ has the rest, CONTRIBUTING.md the ways to help.

## Purpose

Good habits from the first day. A child who cannot read yet opens the app,
follows today's path and learns a piece with the right fingers, both hands and a
steady beat. The library goes on up to Master level, and grown-ups add their
own music. Read docs/teaching.md before changing how something is taught.

## Architecture

```
server/            — Fastify + node:sqlite, run by tsx (no build step)
  app.ts           — every route: /ws, /api/{health,parent,profiles,lessons,attempts,notes,copycat,songs,practice,settings}
  hub.ts           — passes key events from the Piano Node on to every open app
  auth.ts          — PINs (scrypt), parent sessions in memory (30 min), lock after 5 wrong tries
  db.ts            — tables profile, progress, attempt, note_answer, practice_day, setting
  lessons.ts       — loads content/lessons, and a family's own ones from the data folder
  songs.ts         — built-in songs (read-only) and imported ones (JSON files in the data folder)
  import/          — MIDI, MusicXML and ABC into one Song; common.ts finishes what they have in common
shared/            — pure functions, used by the server, the web app, the tools and the tests
  types.ts         — start here
  scoring.ts       — WaitSession ("it waits for you"), stars, the tricky bit
  rhythm.ts        — keep-the-beat: schedule, BeatSession, how exact is good enough
  songs.ts         — song → lesson: hands, parts of four bars, fingering, which keys are on the screen
  plan.ts          — today's path
  notes.ts         — the note game: the cards, which one comes next, when one is known, which notes are black
  copycat.ts       — the copycat game: rhythms and tunes from easy to hard, when a copy is right, how far a child has climbed
  difficulty.ts    — level 1 to 10 from the notes
  staff.ts         — where a note sits on the staff
web/src/           — Preact + Vite
  main.tsx         — which screen is open
  bus.ts           — one stream of key events: Piano Node, Web MIDI, touch, computer keyboard. Screens listen with useKeys
  audio.ts         — sounds, metronome, voice (a family's own clips or the computer voice)
  score.ts         — lays out the notation; Staff.tsx draws it
  screens/         — Basic (home), Lesson, Beat, Listen, Library, NoteGame, Copycat, Result, Posture, Parent, ParentMusic
content/           — what ships: lessons (written by hand) and songs (generated)
library/           — where the songs come from: tunes.abc, catalog.ts and the source files
data/              — not in git: the database, and what a family adds (docs/content.md)
tools/             — make-songs, LilyPond reader, piano emulator, virtual MIDI piano, browser tests, deploy
bridge/            — the Piano Node (Python), for devices that cannot hear the piano themselves
docs/              — running it, own content, how it teaches, other apps
```

## Teaching rules (hard rules, most of them tested)

- Show a finger number only when it is certain: printed in the source, or the
  whole hand fits on five neighbouring keys. Otherwise 0. A wrong fingering
  teaches a wrong habit.
- A wrong key never moves the piece on and counts once per step. Nothing is
  taken away: no lives, stars never go down.
- Slow and right first, then with the beat, then faster. The third star with the
  beat needs full speed and few wrong keys.
- One hand before both. Both hands are used from the first week.
- A child in reading mode `pre` must get along without reading: picture, color, voice.
- docs/teaching.md keeps apart what a source says and what is our own choice.
  Do the same for anything new, and do not claim research we have not read.

## Ids

- Never change the id of a lesson or a song. The children's stars are stored under it.
  The same goes for the cards of the note game (`shared/notes.ts`), the steps of the copycat game (`shared/copycat.ts`) and their answers.
- A lesson made from a song is `s.<song>.<R|L|RL>.<part>`; part 0 is the whole
  piece. A keep-the-beat try has `#beat` behind the id, or `#beat@60` when slower.

## Commands

- `npm test` and `npm run typecheck` after every change, `npm run e2e` (about
  four minutes) after a change to a screen or the server
- `tools/midi-test.mjs` after a change to `web/src/bus.ts`: the app with the piano
  plugged into the same computer, through a real MIDI port (how: top of the file)
- `npm run songs` after a change in `library/`, `tools/make-songs.ts`, or
  the importers; never edit `content/songs` by hand
- Without a piano: `NODE_TOKEN=dev npm start`, then
  `NODE_TOKEN=dev npm run emulate -- --lesson u1-01-middle-c --mistakes 2`
- `npm run deploy` puts it on a TrueNAS server (docs/running.md)

## Good to know

- The screen at the piano is small and wide (about 1080×720 CSS pixels). Look at
  a screenshot at that size after a change to a layout.
- Browsers only allow Web MIDI on a secure address or one listed in
  `chrome://flags/#unsafely-treat-insecure-origin-as-secure`. iPads never do.
- `@tonejs/midi` is CommonJS: use the default import, and name scratch scripts
  that import project code `.mts`.
- `overrides` in package.json gives `@fastify/static` the newer glob 15, because
  its version 11.0.0 asks for 14, which has known security problems. Take it out
  when a newer 11 asks for 15 itself.
- `attempt.at` is UTC; a day of practice ends at midnight in the time zone `TZ`.
- In the browser tests `count()` does not wait. Call `waitFor()` first.

## Rules

- Never commit `.env`, a token or a PIN, and nothing about real children: no
  names, results or recorded voices. Tests use invented ones
- Every song has to be free for everybody, and names its source and its terms:
  library/README.md says what that means. No pictures or texts from elsewhere
  without the same check
- The licence lets nobody but the owner earn money with the app. So whatever
  comes from elsewhere has to allow being sold: packages under MIT, ISC, BSD or
  Apache, never the GPL, and nothing "for non-commercial use only"
- A melody goes into `library/tunes.abc` only when it was checked against a
  published score, named next to it
- Downloaded music is untrusted: never run LilyPond on it (`.ly` files can
  contain programs), only read it with our own readers
- The app loads nothing from the internet. Keep it that way
- No link to a Claude session in a commit message or a pull request;
  `.claude/settings.json` turns it off
