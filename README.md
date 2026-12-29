# Piano Teacher

A piano teacher for young children that runs at home. The next key lights up, and the song waits until it is played. A child who cannot read
yet gets along with pictures, colors and a voice. Everything stays on your own computer: no cloud, no accounts, no advertising.

![A lesson: the next key glows, a wrong key flashes, and the song waits for the right one](docs/images/lesson.gif)

## What it does

- **It waits.** A new piece goes as slowly as the child needs. A wrong key flashes, and nothing is taken away: no lives, and stars never go down.
- **Then with the beat.** The same piece again at 60, 80 and 100 % of its tempo. The next speed opens when the last one went well.
- **It repairs the hard spot.** After a piece with mistakes it offers just the few notes where most of them were.
- **It teaches the notes.** A game of a minute or two: one note, one key. Notes the child knows turn from color to black in the songs. Children who do not read
  yet play it by ear.
- **It trains the ear.** In the copycat game it plays a short rhythm or a little tune, and the child plays it back. No reading needed.
- **It teaches the first chords.** Two keys at once, then three, and then C and G7 under songs the child knows.
- **A path for every day.** A warm-up, a game, an older piece, something new, and then whatever the child likes.
- **More than 200 songs**, from the first five notes to concert pieces, sorted by difficulty. Add your own as MIDI, MusicXML or ABC files.
- **Good habits first.** Both hands from the first week, one hand before both, and finger numbers only where they are certain.
- **Several children**, each with their own stars and path, and an area for grown-ups behind a PIN.

| Today's path | With the beat |
|---|---|
| ![Five pictures in a row: the first is ticked, the second is next](docs/images/todays-path.png) | ![Notes fall towards the keys and are played when they touch the green line](docs/images/keep-the-beat.png) |
| **The library** | **Both hands** |
| ![Songs with a picture, a level and stars](docs/images/library.png) | ![Für Elise in real notation, with the next key lit](docs/images/both-hands.png) |
| **The note game** | **From color to black** |
| ![One black note, and the question which one it is](docs/images/note-game.png) | ![A song: the notes the child knows are black, the others have the color of their key](docs/images/black-notes.png) |
| **The copycat game** | **One step higher** |
| ![A cat, and a mark for every note that was played back](docs/images/copycat.png) | ![Two flights of stairs, for rhythms and for tunes, with a cat on each](docs/images/copycat-stairs.png) |

Why it teaches the way it does: [Good habits](docs/teaching.md), with sources, and with our own guesses marked as such.

## How far it is

It works from end to end and is tested automatically, but so far only with simulated pianos. It has not been tried at a real piano yet, nor with many
children. If you try it, please [tell us how it went](../../issues/new/choose), also when everything worked.

## What you need

- **A digital piano with USB.** The socket is often labelled "USB to Host". To look around first, the screen or the computer keyboard will do.
- **A computer at the piano** with Chrome or Edge. It shows the app, hears the piano through the cable, and can run the server as well.
- **Or an iPad.** Browsers there cannot hear a piano, so a small computer next to it, such as a Raspberry Pi, [passes the keys on](bridge/README.md).

## Start

With [Docker](https://docs.docker.com/get-started/get-docker/):

    git clone https://github.com/holgardk/piano-teacher.git
    cd piano-teacher
    docker compose up -d --build

Or, in the same folder, with [Node.js](https://nodejs.org/) 22.13 or newer:

    npm ci
    npm run build
    npm start

Then open <http://localhost:8080>:

1. Tap ⚙️ and choose a PIN for the grown-ups. Under 👧 Children, add a child and choose how well they read.
2. Plug in the piano. Under 🎹 Piano, tap "Use a piano plugged into this device" and let the browser use it.
3. If you like, put colored stickers on the keys. The colors in the app can be changed to match them, and Middle C has a star.

No piano at hand? Click on the keys, or use the computer keyboard: A W S E D F T G Y H U J K are the keys from Middle C up. Keys that a piano wants down
together may then come one after the other.

**Keep it at home.** The app trusts everybody in your home network, so do not open it to the internet ([why](SECURITY.md)).

## More to read

| | |
|---|---|
| [Running it](docs/running.md) | settings, other devices, updates, backups, a TrueNAS server |
| [Your own content](docs/content.md) | your own music, lessons, pictures and recorded voices |
| [The Piano Node](bridge/README.md) | for iPads and other devices that cannot hear the piano |
| [Good habits](docs/teaching.md) | what teachers and studies say about practising, and what the app does about it |
| [Other piano apps](docs/other-apps.md) | what they do well, and what we took from them |
| [The song library](library/README.md) | where the songs come from, and how to add one for everybody |

## How it works

    piano ──USB──> computer with Chrome or Edge, showing the app <──> server
    piano ──USB──> Piano Node (a small Python program) ──> server <──> iPad or any other browser

The server is Node.js with Fastify and SQLite, the app is Preact, and what both need to know is TypeScript in `shared/`.
[CLAUDE.md](CLAUDE.md) is a short tour of the code, written for coding assistants and just as useful for people.

## Helping

Reports from real pianos, songs, better ways to teach something, translations and code are all welcome: see [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence

The app is free for families and schools: use it, change it and share it. Nobody may earn money with it without permission. If you would like to, by selling it
or by using it in paid lessons for example, [please ask](../../issues/new/choose). The exact terms are in the [PolyForm Noncommercial License](LICENSE), which
also covers the lessons and everything else that was written for the app.

All of the source is here, but because of that limit the app is not open source in the usual sense.

The songs from elsewhere are free for everybody, each with its source and its own terms in [CREDITS.md](CREDITS.md).
