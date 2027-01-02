# Helping

Thank you for looking in here. You do not have to be a programmer to help:

- **Try it with your piano** and [tell us how it went](../../issues/new/choose), also when everything worked. The app has only been tested with simulated
  pianos, so this helps most of all.
- **Tell us what goes wrong**, and what a child did not understand.
- **Suggest a song**, or [add one](library/README.md).
- **Correct the teaching.** If you teach the piano, read [what the app does and why](docs/teaching.md). It says where we only guessed.
- **Write code or documentation.** A small fix can come straight as a pull request. For anything bigger open an issue first, so that nobody works for nothing.

Everything here is public. Please leave out names, photos, recordings and results of children, also in screenshots.

## Setting it up

You need [Node.js](https://nodejs.org/) 22.13 or newer.

    npm ci
    npm run dev:server        # the server, http://localhost:8080
    npm run dev:web           # in a second terminal: the app, http://localhost:5173. It follows your changes

To see it on a tablet as well, use `npm run dev:web -- --host`.

You do not need a piano. Start the server with a token, open the first lesson in the app, and let this one play it, with two mistakes:

    NODE_TOKEN=dev npm run dev:server
    NODE_TOKEN=dev npm run emulate -- --lesson u1-01-middle-c --mistakes 2

[CLAUDE.md](CLAUDE.md) is a tour of the code, with the rules that are easy to break.

## Before you send it

    npm test                  # a few seconds
    npm run typecheck
    npm run e2e               # about four minutes: the whole app in a real browser

The last one needs bash, and once `npx playwright-core install chromium`. It has only been tried on Linux; Windows has WSL for that. If you cannot run it, send
your change anyway: GitHub runs all of this for every pull request.

Write like the code around it. A coding assistant is fine, this project uses one too. Read and try what it wrote before you send it.

## What we hold on to

- **The app waits, and takes nothing away.** No lives, no lost stars, no hurry.
- **A child who cannot read yet gets along alone.** Everything new needs a picture, a color or a voice.
- **No wrong fingering.** A finger number is shown only when it is certain.
- **Sources and guesses stay apart.** [docs/teaching.md](docs/teaching.md) says which is which. Please do not claim research that you have not read.
- **Music is free for everybody**, and its source is named. [What that means](library/README.md#what-may-be-in-here)
- **Nothing leaves the house.** The app loads nothing from the internet and sends nothing there.
- **Ids never change.** The children's stars are stored under the ids of songs and lessons.

## Ideas

The issues marked [help wanted](../../labels/help%20wanted) are ideas that nobody is working on. Those marked [good first issue](../../labels/good%20first%20issue)
are a good start. If you would like to do one, say so there. Your own ideas are just as welcome.

## Licence

Good to know before you put work into it: the app is free for families and schools, but it is not open source. Only its owner may earn money with it.

- What you send is published under the [licence of the app](LICENSE). Songs from elsewhere keep the terms of their source.
- You keep your rights to what you made. **You also allow the owner, [holgardk](https://github.com/holgardk), to license it to anybody on other terms, for good
  and without paying you, for example in a version that is sold.**
- Send only what you made yourself or are allowed to pass on. It comes as it is: you give no warranty and are not liable for it.
- Packages, pictures and sounds from elsewhere have to fit in with that. MIT, ISC, BSD, Apache and CC0 do; the GPL and anything "for non-commercial use only" do
  not.
