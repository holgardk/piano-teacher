# Your own music, lessons, pictures and voices

Music is added in the app. Lessons, pictures and voices are files in the [data folder](running.md#your-data-and-a-backup-of-it), next to the database. Nothing
there is part of this project, so a family's own things stay at home and survive an update. The app looks at these folders when it starts:

    docker compose cp my-pictures/. piano-teacher:/data/pics/
    docker compose restart

Without Docker, copy the files into `data/lessons`, `data/pics` or `data/voice` and start the app again.

## Music

⚙️ → 🎶 Music takes MIDI (`.mid`), MusicXML (`.musicxml`, `.xml`, `.mxl`) and ABC (`.abc`) files. MusicXML is the best choice, because it knows the hands, the
fingering and the words; [MuseScore](https://musescore.org/) and most other notation programs can write it. PDFs and photos do not work.

- Repeats, endings and "D.C. al Fine" are played out, and the next verse is sung the second time.
- The app estimates a level from 1 to 10. You can correct the level and the title.
- The app cannot follow a change of tempo or of the time signature inside a piece. It tells you after the import what it left out.
- Finger numbers are shown only where they are certain: written in the file, or the whole hand fits on five neighbouring keys.

[Where to find music](teaching.md#where-to-find-music-to-import)

## Lessons

A lesson is a JSON file in `lessons/`, like those in [`content/lessons`](../content/lessons). A file with a mistake is skipped, and the log says what is wrong
with it. Never change the `id` of a lesson that was played: the children's stars are stored under it.

| Field | Meaning |
|---|---|
| `id` | small letters, digits and hyphens |
| `unit` | when it comes: unit 1 before all songs, unit 2 while the child's songs are at level 2 or 3, unit 3 at level 3 or 4, and so on |
| `order` | its place in the unit; an own lesson can stand between two others, for example `"order": 4.5` |
| `title`, `icon` | what its button shows; the icon is an emoji |
| `say` | `intro` and `success` are spoken; `tip` is added to the text for readers |
| `range` | the first and the last key on the screen, as MIDI numbers (Middle C is 60) |
| `bpm` | the tempo of keep-the-beat at 100 % |
| `timeSig` | for the bar lines and the metronome, for example `[3, 4]`; 4/4 and no bar lines without it |
| `hand` | the five keys under the right hand, from the thumb up |
| `leftHand` | the five keys under the left hand, from the little finger up |
| `steps` | what to play, one step after the other |

A step has `pitches`, which are pressed together, and where needed:

| Field | Meaning |
|---|---|
| `finger` | 1 (thumb) to 5 for each pitch, 0 where the right finger is not certain |
| `beats` | how long it lasts; 1 without it |
| `lens` | how long each pitch is held, where they differ, as with a chord under a tune; `beats` is then the shortest of them |
| `hands` | `"R"` or `"L"` for each pitch; right without it |
| `word` | what is sung on this note, or the name of a chord |
| `kind` | `"position"` for a step that puts a hand on its five keys and is never scored |

## Pictures

The songs of the library have an emoji, imported ones only a 🎵. A picture in `pics/` replaces it: `<song id>.jpg`, `.png` or `.webp`, wider than it is high,
about 480 pixels wide. The id of a song is the name of its file without `.json`, in [`content/songs`](../content/songs) or in your own `songs/` folder.

## Voices

The browser reads everything aloud. A recording in `voice/` replaces it, and a voice the child knows is worth the effort. The files are `.mp3` or `.m4a` and
are named after what the app wants to say, for example `plan-done.mp3`:

| Name | What the computer voice says |
|---|---|
| `<lesson id>.intro`, `<lesson id>.success` | the lesson's own words, for example `u1-01-middle-c.intro.mp3` |
| `posture` | Sit up tall. Feet flat. Soft shoulders. Hands like you are holding a soft bubble. |
| `hand-position-right` | Right hand! Put one finger on each glowing key. Thumb on the red one! |
| `hand-position-left` | Left hand! Put one finger on each glowing key. Thumb on the blue one! |
| `together` | All together! Press the keys at the same time and hold them down. |
| `beat-intro` | Listen to the clicks. Press when the note touches the green line! |
| `beat-kept` | You kept the beat! |
| `beat-keys` | You played to the end! Next time, press only the glowing keys. |
| `beat-time` | You played to the end! Next time, press when the note touches the green line. |
| `plan-warmup` | Let's warm up! |
| `plan-game` | Let's play the note game! |
| `plan-copycat` | Let's play copycat! |
| `plan-review` | Do you remember this one? |
| `plan-new` | Time for something new! |
| `plan-fun` | Now you choose! |
| `plan-done` | You did everything today. Hooray! |
| `tricky` | You played it all! Now let's practice the tricky bit. |
| `drill` | Let's practice the tricky bit! Play it three times in a row without a mistake. |
| `drill-1` | Good! Two more times. |
| `drill-2` | Great! Just one more. |
| `drill-cleared` | You fixed it! Now play it all. |
| `drill-mistake` | Almost! Nice and slow. Try again. |
| `drill-enough` | Good work! It gets easier every time. Now play it all. |
| `note-game` | Which note is this? Play it! |
| `ask-<card>`, `note-<card>`, `name-<card>` | the question, the hint and the name of a card in the note game, for example `note-treble.60.mp3`: "This is Middle C. It has its own little line." All cards are in [shared/notes.ts](../shared/notes.ts) |
| `note-game-done` | Good work! Every day you know a little more. |
| `note-game-new` | Hooray! You know a new one by heart. |
| `note-game-black` | Hooray! You know a new note. In your songs it is black now. |
| `note-game-all` | Hooray! Now you know them all. |
| `copy-tap` | Be a copycat! Listen, then tap it on the glowing key. |
| `copy-tune` | Now a little tune, with your right hand. Listen, then start on the glowing key. |
| `copy-right`, `copy-left` | Right hand! / Left hand! (before the other tunes) |
| `copy-turn` | Your turn! |
| `copy-again` | Almost! Listen again, and watch. |
| `copy-watch` | Listen again, and watch the keys. |
| `copy-on` | Good try! Here is another one. |
| `copycat-done` | Good work, copycat! |
| `copycat-new` | Hooray! You climbed higher! |
| `copycat-all` | Hooray! You climbed to the top! |
