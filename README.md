# Operating systems in a tab

Complete 64-bit operating systems with a desktop, mouse, keyboard and sound, running inside a
browser tab. The PC is QEMU compiled to WebAssembly, so no server does any of the work.

| | |
|---|---|
| **Haiku** R1/beta6 | the free successor of BeOS, from its official image |
| **NixOS** 27.05 | Linux 7.3 with the LXQt desktop on Wayland, and PipeWire for the sound |

Each starts from a saved state, so its desktop is there a few seconds after the download of about
110 MB. More is loaded when a program needs it.

## Try it

You need x86-64 Linux and [Nix](https://nixos.org) with flakes enabled.

```
nix run
```

Then open <http://localhost:8080>. If that port is taken, `nix run . -- 8090` uses another one.
The first build compiles QEMU and a Linux kernel, starts both systems and saves them.

## Put it on a web server

```
nix build
cp -rL result/ <folder>
```

The folder is about 1.7 GB. Browsers only allow the threads that this uses over HTTPS or from
`localhost`, and if the server sends these two headers with every file, as
[nix/serve.py](nix/serve.py) does:

```
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
```

Files in `parts/` are named after what is in them, so they can be cached forever.

## What to expect

- It's slow. Programs run about 5 times slower than in QEMU without WebAssembly, and starting new
  programs about 10 times. Desktops, terminals and sound are fine, films and 3D games aren't.
- Closing the tab forgets everything. There is no network.
- A PC has one processor core and at most about 1500 MB of memory.
- Haiku shows the time at which it was saved.
- It's checked in Chromium and Firefox on Linux. Nobody tried Safari or phones yet.

## How it's made

| | |
|---|---|
| `site/` | the page. `worker.js` runs QEMU, `page.js` the screen and the input, `sound.js` the sound |
| `nix/qemu/` | QEMU for WebAssembly. `browser-pc.c` and `browseraudio.c` connect it to the page |
| `nix/machines/` | the systems. `snapshot.py` starts and saves them, `chunks.py` cuts them into pieces |
| `nix/check/` | uses each system in a real browser |

The page and QEMU share memory: QEMU writes the picture and the sound there and reads the input
from it, so neither waits for the other.

To add a system, describe its disk, its devices and the steps until it should be saved, like
[haiku.nix](nix/machines/haiku.nix) does, and list it in
[default.nix](nix/machines/default.nix). It can only have devices that are on in
[nix/qemu](nix/qemu/default.nix). When a step fails, `nix build .#<id> --keep-failed` keeps a
picture of the screen.

```
nix run .#check                   # everything, with pictures in ./pictures
nix run .#check -- pictures haiku # one system
ENGINE=firefox nix run .#check    # in Firefox instead of Chromium
```

## Where the parts come from

- QEMU 11.1.2 (GPL-2.0), with the WebAssembly code generator by Kohei Tokunaga, which isn't part of
  QEMU yet. `wasm-tcg-faster.patch` and `browser.patch` are changes for projects like this one.
- Haiku (MIT, with parts under other licenses), unchanged.
- NixOS and everything in it come from Nixpkgs, each under its own license. If you publish the site,
  the GPL asks you to offer the source of QEMU, Linux and the other GPL programs too. The
  `flake.lock` in this folder says exactly which versions these are.
