# Security

## Keep it at home

The app is made for a home network, and it trusts everybody in there. Whoever can open its address can

- see the names of the children as they were entered, their stars and how long they practised
- see which keys are being pressed. Even a web page that somebody opens at home could do that, if it knew the address
- send results, and so give a child stars
- choose the PIN of the grown-ups, as long as nobody has done so. Do that first.

So do not open a port of your router for it. If you want to use it away from home, use a VPN such as WireGuard.

These need the PIN of the grown-ups: adding, changing and deleting children, importing, changing and removing music, and the settings. After five wrong tries it is
locked for a few minutes. PINs are stored as hashes only. A Piano Node needs a [token](bridge/README.md#the-token).

Imported files are only read, never run. The app loads nothing from the internet and sends nothing there. One thing is up to the browser: when the device has no
English voice of its own, the browser may have a sentence such as "Let's warm up!" read by a server of its maker. No names of children are in there.

## Telling us about a hole

If you find something that goes further than this, please [tell us in private](../../security/advisories/new) and not in an issue. This is a hobby project, so an
answer can take a few days. Fixes are made for the newest version only.
