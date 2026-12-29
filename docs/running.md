# Running it

## Which device does what

The server runs on one computer that is on when somebody wants to play. Every other device in the house opens the app in a browser at the address of that
computer, for example `http://192.168.1.20:8080`.

| The app is shown on | How it hears the piano |
|---|---|
| the computer that runs the server, with Chrome or Edge | plugged in: ⚙️ → 🎹 Piano → "Use a piano plugged into this device" |
| another computer, with Chrome or Edge | the same, but the browser wants [a secure address](#a-secure-address) for it |
| an iPad, or any other browser | through a [Piano Node](../bridge/README.md) next to the piano |

The app expects one piano: every device that shows the app hears the same Piano Node.

## Settings

With Docker, copy `.env.example` to `.env` and change it there. Without Docker they are ordinary environment variables, for example
`PORT=9000 npm start`, or in the PowerShell of Windows `$env:PORT=9000; npm start`.

| Setting | Without it | Meaning |
|---|---|---|
| `PORT` | 8080 | the port on your computer |
| `TZ` | UTC with Docker, otherwise the computer's own | the time zone in which a day of practice ends, for example `Europe/Berlin` |
| `NODE_TOKEN` | none | what a Piano Node must know to connect; without it none can |
| `DB_PATH` | `data/piano.db` | the database; leave it alone with Docker |

## Your data, and a backup of it

Everything lies in one folder, `data/`, or with Docker in the volume `data`:

| | |
|---|---|
| `piano.db` | children, stars and settings |
| `songs/` | songs you imported |
| `lessons/`, `pics/`, `voice/` | [your own lessons, pictures and voices](content.md) |

Stop the app while you copy it, so that nothing is half written:

    docker compose stop
    docker compose cp piano-teacher:/data ./backup
    docker compose start

To bring it back, also on another computer:

    docker compose up -d --build && docker compose stop
    docker compose cp ./backup/. piano-teacher:/data/
    docker compose run --rm --user root piano-teacher chown -R node /data
    docker compose start

Without Docker, copy the folder `data/` while the app is not running.

## Updating

Make a backup, then:

    git pull
    docker compose up -d --build        # or: npm ci && npm run build && npm start

## A secure address

The app works over plain HTTP, but browsers keep two things for pages at `localhost` or with HTTPS: hearing a piano that is plugged in, and keeping the
screen awake. Without HTTPS:

- Chrome and Edge make an exception for addresses you list under `chrome://flags/#unsafely-treat-insecure-origin-as-secure`. Do that only on your own devices
  and only for this address.
- On an iPad, set Settings → Display & Brightness → Auto-Lock to "Never" while playing.

With HTTPS, a server such as [Caddy](https://caddyserver.com/) stands in front and passes everything on, including WebSockets (`/ws`):

    caddy reverse-proxy --from piano.example.com --to localhost:8080

## On a TrueNAS server

`npm run deploy` puts the app on a TrueNAS server with Docker apps (tested with version 25.10) and updates it there. It needs this once:

1. In TrueNAS, create a dataset for the data with the preset **Apps**, for example `tank/piano`.
2. Choose the user that logs in with SSH. It needs your public key and "Allow all sudo commands with no password", and the SSH service has to run.
3. On your computer: `npm ci`, then copy `deploy.env.example` to `deploy.env` and fill it in.

Then, every time:

    npm version patch --no-git-tag-version
    npm run deploy

This runs the tests, builds the image on the server, takes a snapshot of the dataset (`before-v…`) and switches the app over. The older images stay there: to
go back, edit the app in TrueNAS and change the version behind `image:`.
