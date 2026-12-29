# The song library

The songs that ship with the app are made from the files in this folder:

| | |
|---|---|
| `tunes.abc` | beginner tunes, written down for this app: a melody for the right hand, and some of them again with a simple left hand or with two chords |
| `nursery/`, `longago/` | nursery rhymes from two song books of 1911 and 1912, as MusicXML |
| `classical/` | classical pieces from the [Mutopia Project](https://www.mutopiaproject.org/), as LilyPond files, unchanged |
| `catalog.ts` | everything the app has to know about the pieces that come from a file |

`npm run songs` turns them into `content/songs/`, one JSON file per song, and writes [CREDITS.md](../CREDITS.md). Do not change those by hand: a test compares
them with what is here.

## What may be in here

Everybody who downloads the app gets these songs, so each one has to be free for everybody:

- **The piece** is in the public domain in the United States (published more than 95 years ago) and where a copyright lasts for 70 years after the death of its
  authors. That includes whoever arranged it, and whoever wrote the words.
- **The edition or file** is in the public domain, or under CC0, CC BY or CC BY-SA.
- **The source is named**, so that others can check it.

What you add to a song yourself, such as a left hand or words, gets the [licence of the app](../CONTRIBUTING.md#licence). Say so under `N:`, like the tunes that
are here.

A song that only you may use belongs in your own library: import it in the app (⚙️ → 🎶 Music), and it stays at home.

## A beginner tune

Add it to `tunes.abc`, in [ABC notation](https://abcnotation.com/wiki/abc:standard:v2.1):

    X:1
    %%id lightly-row
    %%icon 🚣
    T:Lightly Row
    C:Traditional
    S:https://de.wikipedia.org/wiki/Hänschen_klein
    M:4/4
    L:1/4
    Q:1/4=100
    K:C
    G E E2 | F D D2 | C D E F | G G G2 |
    w: Light-ly row, light-ly row, o'er the glas-sy waves we go;

- Compare every note with a published score and name that score under `S:`. Do not write a tune down from memory.
- Choose a key in which small hands stay in one place, if the tune allows it.
- `%%icon` is an emoji that tells the song to a child who cannot read yet.
- `%%id` is the name under which the children's stars are stored. It never changes again.

## A piece from a file

Put the file into this folder and add it to `catalog.ts`; the comments there explain the fields. MusicXML, MIDI and ABC files are read like imported ones. For
LilyPond there is a small reader for the kind of file Mutopia has (`tools/lilypond.ts`).

Do not run LilyPond itself on a downloaded file. An `.ly` file can contain a program.

## Then

    npm run songs
    npm test

Listen to the song in the app ("👂 Listen") and play it once. If the level of a piece from a file is wrong, give it a `grade` in `catalog.ts`.
