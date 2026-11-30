# Play! WebAssembly core goes here

This directory is where the **upstream Play! emulator** web build lives at runtime.
The files are intentionally **not committed** (build artifacts, ~10–20 MB).

Required files:

```
public/engine/Play.js    # emscripten glue (default export = module factory)
public/engine/Play.wasm  # the emulator binary (WebGL2)
```

Build steps (see README.md for details):

```bash
git clone --recurse-submodules https://github.com/jpd002/Play-.git
cd Play- && mkdir build && cd build
emcmake cmake .. -DCMAKE_BUILD_TYPE=Release -DBUILD_TESTS=OFF -DBUILD_PLAY=ON -DBUILD_PSFPLAYER=ON -DUSE_QT=OFF
cmake --build . --config Release
cp Source/ui_js/Play.js   /path/to/Emulator-web-base/public/engine/Play.js
cp Source/ui_js/Play.wasm /path/to/Emulator-web-base/public/engine/Play.wasm
```

Runtime contract consumed by `src/engine/WasmPlayEngine.ts`
(mirrors upstream `Source/ui_js`):

- `initVm()` — create WebGL2 context on `<canvas id="outputCanvas">`, init VM, GS, pad, sound
- `bootElf(path)` / `bootDiscImage(path)` — boot
- `getFrames()` / `clearStats()` — FPS accounting
- JS-side `discImageDevice` object with `read(dstPtr, offset, size)` + `isDone()` + `getFileSize()`
  (this app implements it with an LRU sector cache)
- Keyboard input is read by the core itself from the canvas via `keydown`/`keyup` KeyboardEvents

Known upstream web-build caveats (cannot be fixed from this repo):

- no pause/resume and no savestate exports — the app surfaces this honestly in the UI
- WebGL2 cannot invalidate JIT code pages (rare module-reload glitches)
- FP rounding mode is not controllable from the browser
