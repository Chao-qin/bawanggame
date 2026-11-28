# J2ME kernel sources

Sources of `runtime/j2me/bld/j2me.js` and `runtime/j2me/bld/main-all.js`. Both bundles were edited by hand before; edit the files here and rebuild instead.

```bash
pnpm install
pnpm j2me:build                              # writes bld/j2me.js(.map), bld/main-all.js(.map) and bld/*.wasm from wasm/*.wat
git diff --exit-code runtime/j2me/bld         # the committed bundles match the sources
```

Commit the rebuilt `bld/` files together with the source change; deployment still copies `bld/` as before.

## Origin

Upstream is Mozilla pluotsorbet, commit `46ee3e7` (2017-01), GPL-2.0 (`LICENSE`). `vm/LICENSE`, `libs/forge/LICENSE`, `libs/jsbn/LICENSE` and `libs/FileSaver/LICENSE` are the upstream notices for those parts.

Still prebuilt and not built here: `bld/native.js` (Emscripten C++), `java/classes.jar` and the other `bld/*.js` files.

## j2me.js (TypeScript)

- `references.ts` and the files it references, compiled by `build.mjs` with `tsc --preserveConstEnums --target ES5 --sourcemap references.ts --out ../bld/j2me.js`.
- The compiler is TypeScript 1.5.3, the version upstream's CI used. The bundle was produced by that version: 1.8 emits `}());` and a different `__extends`.
- `config.ts` is upstream's `config.ts.in` with `RELEASE=true`, `PROFILE=0`, `PROFILE_FORMAT=PLAIN` and `ASMJS_TOTAL_MEMORY=64 * 1024 * 1024`. `bindings.ts` is `bindings.ts.in` without the `#if` lines (both JSR blocks stay in).
- The project's changes to the bundle were moved into the TS sources at the matching place. New members use TS declarations that emit nothing, such as `export declare var jitCount` and `backTargets: any`.

## main-all.js (plain JS)

Upstream did not concatenate the raw files. It ran them through Closure Compiler (`WHITESPACE_ONLY`, `PRETTY_PRINT`), which removes comments, rewrites hex literals, adds braces and semicolons, and drops `'use strict'`. The project then edited that output. The files here are therefore that bundle split back into one file per upstream source. Each file starts at a line boundary, and the files keep upstream's names and `MAIN_JS_SRCS` order (the list is in `build.mjs`). Where an upstream file carried a copyright or license header, the header is restored as a comment.

- `project/prelude.js` and `project/vm-timer.js` have no upstream counterpart and sit where they were in the bundle.
- `midp/socket.js` and `game-ui.js` are not in the bundle and are not included.
- `main-all.js.map` maps every output line to its source line. Both maps use `../kernel/...` paths and carry no `sourcesContent`; the dev server serves `runtime/j2me/kernel`, so DevTools loads the sources from there.

## Lossless gate

`verify-lossless.mjs` checked the move to sources (commit `909addb`): the build from these sources reproduced the hand-edited bundles of `bff97c9`. It compares against `bff97c9`, so it reports every later intentional change and is kept only as the record of that step.

`verify-lossless.mjs` tokenizes the built and reference bundles with acorn. It ignores comments and whitespace and requires every other token to be identical, with two exceptions. Each one is anchored to a single function by its name, and the script prints how often it applied. The same difference anywhere else still fails.

| Function | Allowed difference | Why it is equivalent |
|---|---|---|
| `ClassInfo.prototype.buildVTable` | `let`/`const` in the bundle, `var` in the build | The hand edit used ES6 declarations, and TypeScript with `--target ES5` always emits `var`. No closure captures these variables, nothing reads them before assignment (no TDZ case), and every one is assigned before use on each iteration, so function scope gives the same results. |
| `Context.prototype.wait` | two `;` the bundle left out (after `console.log(...)` and `return`) | tsc always ends a statement with `;`. The bundle relied on automatic semicolon insertion, which produces the same two statements. |
