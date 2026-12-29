"""A fake piano for testing: shows up as a MIDI input (ALSA virtual port) that browsers and apps can open.

Run it with the audio group active, keep it running, and write commands to its pipe:

    sg audio -c 'python tools/virtual_piano.py /tmp/piano.cmd' &
    echo "note 60" > /tmp/piano.cmd            # press and release middle C
    echo "play 60 62 64 400" > /tmp/piano.cmd  # notes in order, 400 ms apart
    echo "chord 60 64 67" > /tmp/piano.cmd     # several keys together
    echo "on 60" > /tmp/piano.cmd              # hold a key; "off 60" releases it
    echo "quit" > /tmp/piano.cmd

Needs: pip install mido python-rtmidi
"""
import os
import sys
import time

import mido

NAME = os.environ.get('VIRTUAL_PIANO_NAME', 'Yamaha P-145')
HOLD_S = 0.12


def main(path: str) -> None:
    if not os.path.exists(path):
        os.mkfifo(path)
    out = mido.open_output(NAME, virtual=True)
    print(f'virtual MIDI port "{NAME}" is open; commands via {path}', flush=True)

    def on(n: int, vel: int = 80) -> None:
        out.send(mido.Message('note_on', note=n, velocity=vel))

    def off(n: int) -> None:
        out.send(mido.Message('note_off', note=n, velocity=0))

    while True:
        with open(path) as fifo:  # blocks until a writer connects, then reads until it closes
            for line in fifo:
                parts = line.split()
                if not parts:
                    continue
                cmd, args = parts[0], [int(x) for x in parts[1:] if x.lstrip('-').isdigit()]
                if cmd == 'quit':
                    out.close()
                    return
                if cmd == 'on' and args:
                    on(*args[:2])
                elif cmd == 'off' and args:
                    off(args[0])
                elif cmd == 'note' and args:
                    on(args[0])
                    time.sleep(HOLD_S)
                    off(args[0])
                elif cmd == 'chord' and args:
                    for n in args:
                        on(n)
                    time.sleep(HOLD_S)
                    for n in args:
                        off(n)
                elif cmd == 'play' and len(args) > 1:
                    *notes, gap = args
                    for n in notes:
                        on(n)
                        time.sleep(HOLD_S)
                        off(n)
                        time.sleep(max(0, gap / 1000 - HOLD_S))
                print('ok', line.strip(), flush=True)


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else '/tmp/piano.cmd')
