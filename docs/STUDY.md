# Study: Play! (PlayStation 2 Emulator) — architecture & lessons

Upstream: <https://github.com/jpd002/Play-> (branch `master`, inspected at shallow depth on 2026-11-30, latest commit `1f27232`).
License: BSD-style permissive license (© 2006–2026 Jean-Philip Desjardins, see `License.txt` upstream). Attribution retained in this repo's `NOTICE`.
This document is an original analysis written from reading the source. No upstream code is copied into this repository.

---

## 1. What Play! is

Play! is a full **PlayStation 2 emulator** written in C++17, targeting Windows, macOS, Linux, Android, iOS, libretro and **the web browser** (via Emscripten + WebAssembly + WebGL2). It boots real games from ISO/CHD disc images or homebrew ELFs **without a BIOS dump** — it uses a built-in *high-level emulation (HLE)* BIOS implemented natively (`Source/ee/PS2OS.cpp`, `ee_functions.xml`).

Measured size (C++/headers only, via `find … | xargs wc -l`):

| Area | LOC | Files | Notes |
|---|---:|---:|---|
| `Source/iop` | 31,297 | 156 | IOP (Vector/R3000-class) CPU, IOMAN, Namco System 246/256 arcade drivers |
| `Source/ee` | 30,505 | 71 | EE (Emotion Engine, MIPS-IV-ish 64-bit) CPU, VU0/VU1, DMAC, VIF0/1, GIF, IPU, timers, INTC, SIF |
| `Source/gs` | 21,527 | 51 | Graphics Synthesizer rasterizer: `GSH_OpenGL`, `GSH_Vulkan`, `GSH_Direct3D9`, `GSH_Null` |
| `Source/ui_qt` | 16,721 | 158 | Desktop UI (library, prefs, debugger, memory cards, arcade defs) |
| `Source/ui_libretro` | 5,338 | 8 | libretro core |
| `Source/ui_shared` + `app_shared` | 2,077 | 25 | Shared dialogs/paths |
| `Source/saves` | 1,478 | 22 | Memory cards (VMMc, MaxMemoryCard VMC format) |
| `Source/discimages` + `ISO9660` | 2,093 | 35 | ISO9660, CHD (libchdr), bin/cue |
| `Source/sound` | 655 | 13 | SPU2: OpenAL / XAudio2 / WaveOut backends |
| `Source/states` | 437 | 11 | Savestates |
| `Source/ui_js` + `js/*` | ~2,000 | ~30 | **Web build**: Emscripten bridge C++ + React 17 frontend |
| **Total** | **≈132,000** | **~700** | |

Build: CMake (`CMakeLists.txt`, `CMakePresets.json`) with per-platform build dirs (`build_cmake`, `build_android`, `build_retro`) and GitHub Actions CI. Dependencies are git submodules under `deps/`: **CodeGen** (JIT backend), **Framework** (cross-platform utils), **Nuanceur** (GS shading math), **libchdr** (CHD decompression), **AltKit** (iOS JIT hacks).

## 2. Core architecture

### 2.1 One VM, one mailbox, many threads

`CPS2VM` (`Source/PS2VM.cpp`) is the composition root. Platform UIs (`ui_qt`, `ui_js`, …) do the same dance:

```cpp
auto vm = new CPS2VM();
vm->Initialize();
vm->CreateGSHandler(...factory...);   // rendering backend
vm->CreatePadHandler(...);            // input backend
vm->CreateSoundHandler(...);          // audio backend
vm->Run();                            // blocks; emulator runs on worker thread(s)
```

All external commands (boot ELF, boot disc, savestate, pause) are marshalled onto the emulator thread through `CMailBox` (`Source/MailBox.cpp`) — a producer/consumer queue. `ScopedVmPauser` makes it safe to touch VM state from the UI thread. Destructors and factory functions are reference-counted (`shared_ptr` factories), which keeps the design backend-agnostic.

### 2.2 Dynamic recompilation (“Jitter”)

There is no interpreter in the hot path. `Source/GenericMipsExecutor.h` + `Source/MIPS.cpp` implement a **JIT** ("Jitter") that translates MIPS basic blocks (`CBasicBlock`, `BlockLookupOneWay/TwoWay`) to native-ish code via `deps/CodeGen`. The web build plugs in **`Jitter_CodeGen_Wasm.h`**: instructions are compiled to WebAssembly functions at runtime and registered through `CWasmFunctionRegistry::RegisterFunction(ptr, "name", "signature")` (see `Source/ui_js/Ps2VmJs.cpp` — it registers memory get/set proxies, `LWL/LWR/LDL/LDR` misaligned-access helpers, etc.). This is the same architectural trick as PCSX2's recompiler, tuned for WASM.

### 2.3 HLE BIOS — no BIOS dump needed

`Source/ee/PS2OS.cpp` implements the PS2 OS: boot, module loading (`rom0:` modules are re-implemented in C++), syscall page dispatch driven by tables (`ee_functions.xml`), TLB, interrupts, DMAC. Consequences: zero legal friction for end users, instant boot, but a huge maintenance surface for game compatibility (hence `GameConfig.xml` — per-title patches selected by serial).

### 2.4 Addressing & coprocessors

- EE is 64-bit superscalar MIPS IV + PS2 extensions (MMI integer SIMD — `MA_EE.cpp`, COP1 FPU — `COP_FPU.cpp`, VU = Vector Units — `COP_VU.cpp`, COP0 — `COP_SCU.cpp`).
- 64-bit and 32-bit address translators exist (`CMIPS::TranslateAddress64/32`) because EE addresses are 64-bit but games use 32-bit flat spaces mostly.
- Memory map with page granularity + a two-way block lookup cache keeps JIT translation sane.

### 2.5 GS (graphics)

`Source/gs/` is a software-ish renderer layer over GPU APIs. `CGSH_*` classes implement the same interface (`GSH_OpenGL`, `GSH_Vulkan`, `GSH_Direct3D9`, null). The web build uses **`GSH_OpenGLJs`** — OpenGL 3.2+ Core **transpiled to WebGL2**, rendering into `#outputCanvas`. Texture palette expansion, framebuffer format emulation, and blend correctness are the perennially hard parts (upstream has extensive per-game quirks in `GameConfig.xml` for a reason).

### 2.6 SPU2 (audio)

`Source/sound/` — SPU2 core drives backends OpenAL (desktop/web), XAudio2 (Win), WaveOut (legacy). Web uses `SH_OpenALProxy`.

### 2.7 Disc images

`Source/discimages/` + `Source/ISO9660/` — ISO9660 (with multi-extent directory records), `bin/cue`, **CHD** via libchdr (MAME’s compressed Hunks of Data — de facto archival standard), and s3stream (S3-backed streaming for arcade defs). `OpticalMedia` abstracts volume reads; `GameConfig.xml` + `arcadedefs/` (INI-style: `[iso]`, `[dvd]`, `region`, `dongle`…) configure Namco System 147/246/256 arcade titles.

## 3. The web build, exactly as shipped upstream

### 3.1 C++ bridge (`Source/ui_js/`, 420 LOC)

- `Main.cpp` — `emscripten_set_keydown/up_callback` on `#outputCanvas`; `initVm()` creates the WebGL2 context (`attr.majorVersion = 2`), `CPs2VmJs` VM, GS (`GSH_OpenGLJs::GetFactoryFunction(g_context)`), pad (`CPH_GenericInput` + `CInputProviderEmscripten`), sound (OpenAL proxy), wires GS frame stats to `CStatsManager`, and exports five functions via `EMSCRIPTEN_BINDINGS`:
  `initVm()`, `bootElf(path)`, `bootDiscImage(path)`, `getFrames()`, `clearStats()`.
- Default keyboard map: arrows = D-Pad, `Z`=Cross `X`=Circle `A`=Square `S`=Triangle, `Enter`=Start `Back`=Select, `1/2/3`=L1/L2/L3, `8/9/0`=R1/R2/R3, `T/G/F/H`=left stick, `I/K/J/L`=right stick (`InputProviderEmscripten.cpp`).
- `Js_DiscImageDeviceStream` (C++) → JS `DiscImageDevice` object → `file.slice(offset, offset+size).arrayBuffer()` → copies into WASM heap → sets `doneFlag = true`. **The C++ side busy-polls `isDone()`** in a synchronous read path (`Ps2VmJs`-adjacent stream class). This works but is a design smell (see §5.3).
- Output: `Play.js` (glue) + `Play.wasm` (~10–20 MB), copied into `js/play_browser/{src,public}`.

### 3.2 JS frontend (`js/play_browser/`)

- **Stack**: Create React App + `react-scripts@5` + `react-app-rewired` (React 17, TypeScript 4.4, Redux Toolkit, react-redux). `config-overrides.js` only customizes Webpack’s `allowedHosts`/wasm handling.
- **State**: one slice `"play"` with `{ value: "unknown" | "initialized" | "loaded" | "loading failed: …" }`; async thunks `init`, `bootFile`.
- **Flow**: `initPlayModule()` loads wasm → `FS.mkdir("/work")` → `ccall("initVm")`. `bootFile` writes an `.elf` into MEMFS and calls `bootElf`, or hands a `File` object to `discImageDevice.setFile` and calls `bootDiscImage`. `<input type="file">`, one `<Stats/>` FPS counter, one canvas.
- **Missing**: no library (files must be picked every reload), no disc parsing (no SYSTEM.CNF preview, no ELF info), no settings UI, no controller remap, no savestates, no error boundaries, no persistence of any kind, no tests for app logic (only CRA boilerplate), `console.log(state.value)` in render path.

### 3.3 Emscripten caveats (from upstream README)

- No page-level write protection ⇒ JIT cache cannot be invalidated when games overwrite EE code pages; some modules misbehave.
- No control over FP environment ⇒ default rounding mode can break picky games.

## 4. Desktop/Qt UI strengths worth copying

- **Library-first UX** with cover art, metadata scrape, import by scanning folders.
- **Per-game config** (`GameConfig.xml` sidecar semantics) and **arcade defs** browser.
- **Debugger**: disassembly, breakpoints, vram/ram viewers, GS debug, IOP debug (`ui_qt/DebugSupport`).
- **Memory card manager** (VMC editor), screenshot hotkeys, FFmpeg-free frame capture via `FrameDump`.

## 5. Weaknesses & improvement opportunities

### 5.1 The web frontend is a tech-debt snapshot
CRA/react-scripts is unmaintained; React 17 + TS 4.4; zero persistence; zero tests; FPS counter is the only telemetry; no game library; no offline support.

### 5.2 Synchronous disc streaming with busy-wait
`DiscImageDevice.read()` + `isDone()` polling forces the WASM thread to spin on a JS promise. A sector-size **LRU cache + read-ahead**, and pre-sizing, drastically cuts File.slice() calls (DVD streaming is highly sequential).

### 5.3 Metadata blindness
The web build cannot show *what* a disc is before booting (no ISO9660/SYSTEM.CNF parsing in JS). Desktop knows; web doesn’t. This is easy to fix entirely in-browser and is implemented in this repo (`src/core/iso9660.ts`, `src/core/elf.ts`).

### 5.4 Observability
`printf("…\r\n")` to the browser console only. A structured log ring buffer with levels, exportable to a file, would serve both debugging and user bug reports.

### 5.5 No static analysis tooling for homebrew
Play! ships desktop debugger tools, but the web build has nothing. This repo adds an **in-browser Disc Inspector**: ISO9660 tree browser, SYSTEM.CNF viewer, PS2 ELF header/section/symbol viewers and an **R5900 (Emotion Engine) disassembler** — all client-side.

## 6. What this repository contains (the “improved recreation”)

This repo (`Emulator-web-base`) re-imagines the Play! web experience as a modern, test-covered, fully client-side web app. It does **not** redistribute or mechanically port the ~132k LOC C++ core; instead it re-implements the parts that make the web experience viable, in idiomatic TypeScript, with the Play! architecture as the blueprint:

| Upstream concept | This repo |
|---|---|
| `js/play_browser` (CRA, React 17, Redux, 0 tests) | Vite + React 19 + TypeScript 5, strict, **vitest** suite, zero heavy deps |
| Emscripten bridge (`ui_js`, `EMSCRIPTEN_BINDINGS`) | `src/engine/WasmPlayEngine.ts` — same exported ccalls, same canvas id, cleaner async contract, sector cache, structured log bridge |
| `DiscImageDevice.ts` busy-poll | LRU sector cache (`src/engine/discCache.ts`), pre-size checks, same `read/isDone` wasm contract, documented |
| — (nothing existed) | `src/core/iso9660.ts` — real ISO9660 reader (PVD, path table optional, multi-sector sizes 2048/2336/2352,Joliet ignored), SYSTEM.CNF parser |
| `ELF.h`/`ElfFile.cpp` (C++ only) | `src/core/elf.ts` — 32-bit LSB ELF parser: header, program headers, sections, symbol table |
| `EEAssembler`/`MIPSReflection` (C++, huge) | `src/core/r5900.ts` — focused R5900/MIPS-IV disassembler (base set + EE MMI + COP0/COP1), used by the Inspector |
| Loose preferences | `src/core/settings.ts` — typed, persisted settings (renderer, scale, audio, controller map) |
| — | `src/core/library.ts` — IndexedDB-backed game library with drag & drop import, auto SYSTEM.CNF metadata, procedural cover art |
| iOS/touch gap | On-screen touch controls + fullscreen + save states with thumbnails (IndexedDB) |
| — | `src/engine/DemoEngine.ts` — built-in canvas “virtual console” so the app is interactive without a wasm core; clearly badged as DEMO |
| CRA boilerplate only | `docs/STUDY.md` (this file) + `NOTICE` (attribution) + tests |

### Engine contract (drop-in wasm core)

`WasmPlayEngine` expects `Play.js` + `Play.wasm` in `public/engine/`, built from upstream with:

```sh
mkdir build && cd build
emcmake cmake .. -DCMAKE_BUILD_TYPE=Release -DBUILD_TESTS=OFF -DBUILD_PLAY=ON -DBUILD_PSFPLAYER=ON -DUSE_QT=OFF
cmake --build . --config Release
# build/Source/ui_js/Play.js   -> public/engine/Play.js
# build/Source/ui_js/Play.wasm -> public/engine/Play.wasm
```

The app probes for `public/engine/Play.js` at startup; if absent it runs the DemoEngine and shows a banner explaining how to enable the real core. Both engines implement `EmulatorEngine` (`src/engine/types.ts`): `init/boot/pause/resume/reset/screenshot/saveState/loadState/setButton/dispose`, evented logs + frame stats.

## 7. Facts worth remembering (for future ports)

- EE RAM: 32 MB base + 32 MB ext (`EE_BASE_RAM_SIZE`/`EE_EXT_RAM_SIZE`); SPR at `EE_RAM_SIZE` (16 KB scratch). IOP RAM 2 MB base + 2 MB ext. VU mem0/1 4 KB+16 KB, micro mem0/1 likewise (`Ps2Const.h`).
- EE clock ≈ 294.912 MHz (`0x11940000`); IOP clock = 44100×256×3 (or 48000 for 48 kHz mode).
- PS2 ELF: 32-bit, little-endian, `e_machine = EM_MIPS (0x08)`; entry typically in kernel ELF vaddr space (`0x00100000+`); `e_flags` for PS2 typically `0x2092_4051`-ish family (EF_MIPS_ARCH_3 | MACH_5900 flag set) — see `ElfDefs.h` upstream; treat raw values, don't over-assert.
- SYSTEM.CNF keys: `BOOT2`, `VER`, `VMODE`, `OSD`, `PAL` (`Source/ee/PS2OS.cpp` parses these).
- MMI opcodes live at EE primary opcode `0x1C` with subtables selected by bits 10..6 (MMI0=0x08→PADDW…, MMI2=0x09, MMI1=0x28, MMI3=0x29, PMFHL=0x30); `LQ`=`0x1E`, `SQ`=`0x1F`; EE adds `MTSAB`/`MTSAH` at REGIMM `0x18`/`0x19` and `MFSA`/`MTSA` at SPECIAL `0x28`/`0x29` (`MA_EE_Reflection.cpp`).
- WebGL2 cannot invalidate JIT code pages ⇒ unimplemented-module edge cases; FP rounding mode not controllable ⇒ rare game quirks. Both are upstream-acknowledged and out of scope here.
