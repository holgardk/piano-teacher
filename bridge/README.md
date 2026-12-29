# Piano Node

A small Python program for a computer next to the piano. It reads the keys through the USB cable and passes them on to the server, which shows them to every
device that has the app open.

You need it when the app is shown on an iPad, or on anything else that cannot hear the piano itself. A computer with Chrome or Edge does not need it: plug the
piano in there and tap ⚙️ → 🎹 Piano → "Use a piano plugged into this device".

## The token

A Piano Node has to know the server's token, so that nobody else can play into a lesson. Make one with `openssl rand -hex 16`, put it into `.env` next to
`docker-compose.yml` as `NODE_TOKEN=…`, and run `docker compose up -d`. Without Docker, start the server with `NODE_TOKEN=… npm start`.

## On a Raspberry Pi

Any model with Raspberry Pi OS will do, also a Zero 2 W with a USB adapter. Plug in the piano, then:

    sudo apt install git python3-mido python3-rtmidi python3-websockets
    git clone https://github.com/holgardk/piano-teacher.git
    cd piano-teacher/bridge
    python3 piano_node.py --list           # the piano should be here

Try it with the address of your server and the token:

    PIANO_SERVER=ws://192.168.1.20:8080 NODE_TOKEN=… python3 piano_node.py

It says "connected" and "listening on MIDI port", and the app says "Piano connected". To start it together with the Raspberry Pi, put the same two settings into
`/etc/piano-node.env`, one per line, and install the service:

    sudo install -m 600 /dev/null /etc/piano-node.env && sudo nano /etc/piano-node.env
    sudo install -D piano_node.py /opt/piano-node/piano_node.py
    sudo install -m 644 piano-node.service /etc/systemd/system/
    sudo systemctl enable --now piano-node
    journalctl -u piano-node -f            # what it is doing

It finds the piano again after it was switched off, and the server after a restart.

## On another computer

    cd bridge
    python3 -m venv .venv
    .venv/bin/pip install -r requirements.txt          # Windows: .venv\Scripts\pip
    .venv/bin/python piano_node.py --list

## Settings

| Setting | Without it | Meaning |
|---|---|---|
| `PIANO_SERVER` | `ws://localhost:8080` | the address of the server, with `ws://` in front, or `wss://` when it has HTTPS |
| `NODE_TOKEN` | none | the same as on the server |
| `MIDI_MATCH` | the first MIDI input | when several are plugged in: a part of the piano's name, as a regular expression |
| `MIDI_PORT` | | its exact name instead |
| `NODE_NAME` | `piano-node` | what the server calls it |

## How far this is tested

With the packages of Debian 12 and 13, on which Raspberry Pi OS is based, and with a simulated piano; not yet on a real Raspberry Pi. If you have one,
[tell us how it went](../../../issues/new/choose).
