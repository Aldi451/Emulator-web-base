# Emulator Web Base — Play! Web, Reimagined

A modern, fully client-side web experience for **Play!**, the open-source PlayStation 2 emulator by Jean-Philip Desjardins.
Built by studying the upstream architecture (see [`docs/STUDY.md`](docs/STUDY.md)) and re-implementing the web side the way it deserves:
typed, tested, persistent, and honest about what runs where.

> **Status:** the web shell, disc/ELF tooling and the demo core are fully working. The real PS2 emulation
> core is the upstream Play! WebAssembly build, which this app probes at `public/engine/` and drives when present —
> it is **not** redistributed here (you build it from source, see below). Everything else works offline today.

![ci](https://img.shields.io/badge/ci-vitest%20%2B%20build-57c8ff) ![license](https://img.shields.io/badge/license-MIT-8dffb0) ![upstream](https://img.shields.io/badge/upstream-jpd002/Play---ffd479)

## What you get

| Area | What works |
|---|---|
| **Library** | Drag & drop `.iso`/`.img`/`.bin`/`.elf` import, automatic parsing of `SYSTEM.CNF` (BOOT2, VMODE, VER), serial + region detection, procedural cover art, persistent storage via IndexedDB, one-click boot |
| **Player** | 640×448 canvas, fullscreen, screenshot (PNG), pause/reset, **save states** (4 slots, thumbnails, IndexedDB), structured console log with copy/clear, on-screen **touch controller**, **1–4 controller ports** with per-port active/inactive checklist (keyboard / gamepad / both per port), shared gamepad remapping + deadzone, co-op in the demo core, live FPS/frame stats |
| **Inspector** | In-browser **ISO9660 reader** (2048/2336/2352-byte sectors incl. raw dumps), `SYSTEM.CNF` viewer, file tree with search + per-file extraction, **PS2 ELF parser** (header, program headers, sections, symbols), and an **R5900 (Emotion Engine) disassembler** — base MIPS IV + EE MMI + COP0/COP1, with the entry point auto-located |
| **Engines** | `DemoEngine` — a real, playable software "virtual console" so the app is interactive with zero assets. `WasmPlayEngine` — adapter for the upstream Play! **WebAssembly** build (WebGL2), with a proper LRU disc-sector cache instead of per-read `Blob.slice()` |
| **Settings** | Renderer select, resolution scale (1–4×), VSync, volume, language, **controller rebinding** with `localStorage` persistence, settings export/import, danger zone |
| **Tests** | 79 unit tests (vitest) covering the ISO9660/ELF parsers, the disassembler, the gamepad adapter and port assignment against synthetic fixtures |

Legal note: no BIOS dump is ever needed (the upstream core uses HLE — a high-level emulation BIOS), and no game
data is distributed or uploaded anywhere; files stay in your browser. Use disc dumps of media you own.

## Quick start

**Windows — satu klik:** double-click `run.bat` di root repo. Script cek Node.js → install dependencies (`npm ci`) kalau belum ada → build → jalankan server dan buka browser otomatis ke <http://localhost:4173>. `run.bat dev` untuk mode development (hot reload, port 5173). Butuh [Node.js LTS](https://nodejs.org/).

```bash
npm install
npm run dev        # dev server on 0.0.0.0:5173
npm test           # unit tests (vitest)
npm run build      # type-check + production build → dist/
npm run preview    # serve the production build on :4173
```

Open the app, go to **Player**, press **START** — the built-in demo core boots a playable attract mode
(no disc required). Import a disc image in **Library** to boot real games through the wasm core.

A synthetic 64 KiB disc image is included at [`samples/TEST_GAME.iso`](samples/TEST_GAME.iso) — try it in the
Library (boot) or the Inspector (ISO9660 tree, SYSTEM.CNF, ELF extraction, R5900 disassembly of its boot module).
Regenerate it with `npm run make:sample`. It is synthetic test data, not a real game.

## Enable the real Play! WebAssembly core

**Easiest — one click on Windows:** double-click **`setup-engine.bat`**. It installs what's missing (emsdk 4.0.1, cmake/ninja via winget), clones `jpd002/Play-` into `external/`, builds the `wasm-ninja-release` preset and copies `Play.js` + `Play.wasm` into `public/engine/`. ~10–30 minutes, needs internet; no BIOS dump required.

Manual steps (what the script automates — works on Linux/macOS too):

```bash
git clone https://github.com/emscripten-core/emsdk.git ~/emsdk && ~/emsdk/emsdk.sh install 4.0.1 && ~/emsdk/emsdk.sh activate 4.0.1
source ~/emsdk/emsdk_env.sh
git clone --recurse-submodules --depth 1 https://github.com/jpd002/Play-.git external/Play-
cd external/Play-
emcmake cmake --preset wasm-ninja
cmake --build --preset wasm-ninja-release
# then copy the artifacts into this repo:
cp build_cmake/build/wasm-ninja/Source/ui_js/Release/Play.js   ../../public/engine/
cp build_cmake/build/wasm-ninja/Source/ui_js/Release/Play.wasm ../../public/engine/
```

Requirements: [emscripten](https://emscripten.org/) (emsdk 4.0.1, the version upstream CI uses), cmake + ninja, git with submodules, and a WebGL2-capable browser at runtime.
On next reload the app detects `public/engine/Play.js`, flips the sidebar badge to **ENGINE ONLINE — Play! WebAssembly core**,
and discs/ELFs boot through the real emulator. See `public/engine/README.md` and `NOTICE` for details and the upstream
web-build caveats (no JIT page invalidation, FP rounding mode, no pause/savestate exports).

## Project layout

```
├── docs/STUDY.md          # deep study of the upstream Play! codebase (architecture, LOC map, web pipeline, flaws)
├── public/engine/         # drop Play.js + Play.wasm here (not committed)
├── src/
│   ├── core/              # iso9660.ts · elf.ts · r5900.ts · library.ts · settings.ts · ps2.ts
│   ├── engine/            # types.ts · DemoEngine.ts · WasmPlayEngine.ts · discCache.ts · index.ts
│   ├── components/        # Sidebar · Library · Player · Inspector · Settings · icons
│   └── test/              # vitest suite + synthetic ISO9660/ELF fixtures
└── .github/workflows/     # CI: unit tests + production build
```

## Keyboard map (defaults, remappable)

Arrows = D-Pad · `Z` ✕ · `X` ◯ · `A` ◻ · `S` △ · `Enter` Start · `Backspace` Select ·
`1/2/3` L1/L2/L3 · `8/9/0` R1/R2/R3

## Controllers & ports (1–4 players)

Settings → **Controller — ports & players**. It works like the ports on the back of a console: check which
ports have a player, and each active port can be driven by the **keyboard**, a **gamepad**, or **both**.

- **Port checklist P1–P4** — tick/untick each port. The header chip shows how many players are active (`2P CONTROLLERS`), and Settings shows the live summary with which ports are armed.
- **Per-port assignment** — each port independently toggles `Keyboard` and picks its pad: `No pad` · `Pad · Auto (first free)` · a specific connected pad by name.
- **Auto distribution** — pads on `Auto` are dealt out in port order, skipping pads explicitly bound to another port; lower ports win a contested explicit pad; a missing bound pad shows up as *not connected* with one click back to Auto.
- **Co-op in the demo core** — each active port gets its own tinted ship (P1 cyan · P2 gold · P3 pink · P4 green, labeled on screen), shared score/lives, `CO-OP nP` HUD. The upstream Play! **wasm core is single-pad** (P1; its keyboard bridge feeds only pad 0) — P2+ input is ignored there and the app says so in the console log.
- **Shared tuning** — one gamepad mapping (remap any PS2 button by pressing the pad button, `Esc` cancels), left-stick-as-D-pad toggle, 10–90% deadzone, reset to standard layout; keyboard rebind unchanged. All of it is per-device and applies live.

Wireless is not a separate mode: a Bluetooth/USB gamepad shows up through the OS gamepad subsystem (Gamepad API) — pair it with the PC/laptop/Android once and it is instantly available in every port, on Chrome / Edge / Firefox / Safari 16+ and Chrome Android.

## How this maps to upstream Play!

| Upstream (`jpd002/Play-`) | Here |
|---|---|
| `js/play_browser` (CRA, React 17, Redux, 0 tests) | Vite + React 19 + strict TS 5, vitest, 0 heavy deps |
| `Source/ui_js` (`EMSCRIPTEN_BINDINGS`: `initVm`, `bootElf`, `bootDiscImage`, `getFrames`, `clearStats`) | `src/engine/WasmPlayEngine.ts` — same contract, clean async API, structured logs |
| `DiscImageDevice.ts` (per-read `Blob.slice`) | `src/engine/discCache.ts` — LRU sector cache, large-read bypass |
| `ISO9660/` (C++ only, desktop-only ground truth) | `src/core/iso9660.ts` — async reader, works on `Blob`, no full-file load |
| `ElfFile.cpp` (C++ only) | `src/core/elf.ts` — 32-bit ELF parser incl. symbols |
| `EEAssembler`/`MIPSReflection` (C++, huge) | `src/core/r5900.ts` — focused R5900 disassembler for the Inspector |
| Qt library UI | `src/components/Library.tsx` — IndexedDB persistence + cover art |
| — | save states with screenshots, touch controls, controller rebinding, settings export |

## Roadmap

- [ ] CHD support in-browser (needs libchdr compiled to wasm — realistic; the parsing story is already here)
- [ ] Joliet / UDF layer on the ISO9660 reader
- [ ] Per-game config UI (upstream `GameConfig.xml` semantics) and arcade def browser
- [ ] WASM savestates once upstream exports them; true pause
- [ ] GPU-accelerated demo core effects; rich Inspector (xref, CFG)

## Contributing & license

Issues/PRs welcome. This app's original work is MIT (`LICENSE`); attribution for the upstream
architecture study and Play! itself lives in `NOTICE`. Play! is © Jean-Philip Desjardins, BSD-style license.
Compatibility data lives at <https://github.com/jpd002/Play-Compatibility>; upstream discussion at
<https://github.com/jpd002/Play->.
