#!/usr/bin/env python3
"""Piano Node: forwards USB-MIDI key events from a digital piano to the Piano Teacher server.

Runs on a Raspberry Pi (or any computer) plugged into the piano's USB-B port.
  pip install mido python-rtmidi websockets      (Raspberry Pi OS: apt install python3-mido python3-rtmidi python3-websockets)
  PIANO_SERVER=ws://piano-server:8080 NODE_TOKEN=... python3 piano_node.py

It reconnects on its own when the piano is switched off and on, or the server restarts.
Messages are JSON text frames; see shared/types.ts (NodeMessage).
"""
import argparse
import asyncio
import json
import os
import re
import time
from urllib.parse import quote

import mido
import websockets


def now_ms() -> float:
    return time.monotonic() * 1000.0


def input_names() -> list[str]:
    """MIDI port names, or [] when the MIDI backend is unavailable (no ALSA access, USB unplugged...)."""
    try:
        return mido.get_input_names()
    except Exception as e:  # noqa: BLE001  rtmidi raises SystemError/RuntimeError depending on platform
        global _last_backend_error
        if str(e) != _last_backend_error:
            print(f"MIDI backend unavailable: {e}", flush=True)
            _last_backend_error = str(e)
        return []


_last_backend_error = ""


def pick_port(pattern: str, explicit: str | None) -> str | None:
    names = input_names()
    if explicit:
        return explicit if explicit in names else None
    # "Midi Through" is a virtual loopback port on Linux, never the piano.
    return next((n for n in names if "through" not in n.lower() and re.search(pattern, n, re.I)), None)


def to_message(msg: mido.Message) -> dict | None:
    t = round(now_ms(), 3)
    if msg.type == "note_on" and msg.velocity > 0:
        return {"type": "on", "pitch": msg.note, "vel": msg.velocity, "t": t}
    if msg.type == "note_off" or (msg.type == "note_on" and msg.velocity == 0):
        return {"type": "off", "pitch": msg.note, "t": t}
    if msg.type == "control_change" and msg.control in (64, 66, 67):  # sustain, sostenuto, soft
        return {"type": "cc", "cc": msg.control, "value": msg.value, "t": t}
    return None


async def midi_reader(args, queue: asyncio.Queue) -> None:
    """Opens the piano's MIDI port; when it disappears (piano off), waits and retries."""
    loop = asyncio.get_running_loop()
    last_missing = 0.0
    while True:
        name = pick_port(args.match, args.port)
        if not name:
            if time.time() - last_missing > 30:
                print(f"no piano yet; MIDI inputs: {input_names()}", flush=True)
                last_missing = time.time()
            await asyncio.sleep(2)
            continue
        try:
            with mido.open_input(name) as port:
                print(f"listening on MIDI port: {name}", flush=True)
                await queue.put({"type": "hello", "name": args.name, "port": name})
                while True:
                    # Poll the port; port.iter_pending() is non-blocking and also raises when the device vanishes.
                    for msg in port.iter_pending():
                        m = to_message(msg)
                        if m:
                            await queue.put(m)
                    if name not in input_names():
                        raise OSError("port disappeared")
                    await asyncio.sleep(0.001)
        except Exception as e:  # noqa: BLE001  keep the node alive whatever the MIDI backend throws
            print(f"MIDI port lost ({e}); retrying", flush=True)
            await asyncio.sleep(2)


async def sender(args, queue: asyncio.Queue) -> None:
    url = f"{args.server.rstrip('/')}/ws?role=node&token={quote(args.token)}"
    backoff = 1.0
    last_hello = {"type": "hello", "name": args.name}

    async def forward(ws) -> None:
        nonlocal last_hello
        await ws.send(json.dumps(last_hello))
        while True:
            m = await queue.get()
            if m["type"] == "hello":
                last_hello = m
            await ws.send(json.dumps(m))

    while True:
        try:
            async with websockets.connect(url, ping_interval=15, ping_timeout=10, max_queue=None) as ws:
                print(f"connected to {args.server}", flush=True)
                backoff = 1.0
                forwarding = asyncio.create_task(forward(ws))
                try:
                    await ws.recv()  # the server sends nothing, so this ends when the connection does
                finally:
                    forwarding.cancel()
        except Exception as e:  # noqa: BLE001
            if getattr(getattr(e, "rcvd", None), "code", None) == 4401:
                e, backoff = "it refused the token: NODE_TOKEN must be the same here and there", 15.0
            print(f"server connection lost ({e}); retrying in {backoff:.0f}s", flush=True)
            # Drop note events that piled up while offline: replaying old key presses would confuse a lesson.
            while not queue.empty():
                m = queue.get_nowait()
                if m["type"] == "hello":
                    last_hello = m
            await asyncio.sleep(backoff)
            backoff = min(backoff * 2, 15)


async def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--server", default=os.environ.get("PIANO_SERVER", "ws://localhost:8080"))
    ap.add_argument("--token", default=os.environ.get("NODE_TOKEN", ""))
    ap.add_argument("--port", default=os.environ.get("MIDI_PORT"), help="exact MIDI input name (see --list)")
    ap.add_argument("--match", default=os.environ.get("MIDI_MATCH", ""), help="regex for the piano's MIDI input, when there are several (default: the first one)")
    ap.add_argument("--name", default=os.environ.get("NODE_NAME", "piano-node"))
    ap.add_argument("--list", action="store_true", help="print MIDI input ports and exit")
    args = ap.parse_args()
    if args.list:
        for n in input_names():
            print(n)
        return
    queue: asyncio.Queue = asyncio.Queue()
    await asyncio.gather(midi_reader(args, queue), sender(args, queue))


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        pass
