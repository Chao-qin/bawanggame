// Builds the J2ME kernel bundles from the sources in this directory:
//   ../bld/j2me.js     + j2me.js.map      TypeScript (references.ts) compiled with TypeScript 1.5.3
//   ../bld/main-all.js + main-all.js.map  the JS sources below, concatenated in MAIN_JS order
// Both maps use paths relative to bld/ ("../kernel/..."); the dev server serves runtime/j2me/kernel.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const kernelDir = dirname(fileURLToPath(import.meta.url));
const bldDir = join(kernelDir, "..", "bld");
const require = createRequire(import.meta.url);

// Concatenation order of bld/main-all.js. Upstream files keep upstream's MAIN_JS_SRCS order
// (midp/socket.js and game-ui.js are not part of this runtime); project/ files have no upstream counterpart.
const MAIN_JS = [
  "project/prelude.js",
  "polyfill/canvas-toblob.js",
  "polyfill/fromcodepoint.js",
  "polyfill/codepointat.js",
  "polyfill/map.js",
  "polyfill/contains.js",
  "polyfill/find.js",
  "polyfill/findIndex.js",
  "polyfill/fround.js",
  "blackBox.js",
  "timer.js",
  "project/vm-timer.js",
  "util.js",
  "native.js",
  "libs/load.js",
  "libs/zipfile.js",
  "libs/jarstore.js",
  "libs/compiled-method-cache.js",
  "libs/encoding.js",
  "libs/fs.js",
  "libs/fs-init.js",
  "libs/forge/util.js",
  "libs/forge/md5.js",
  "libs/jsbn/jsbn.js",
  "libs/jsbn/jsbn2.js",
  "libs/contacts.js",
  "libs/pipe.js",
  "libs/contact2vcard.js",
  "libs/emoji.js",
  "libs/FileSaver/FileSaver.js",
  "midp/midp.js",
  "midp/frameanimator.js",
  "midp/fs.js",
  "midp/crypto.js",
  "midp/gfx.js",
  "midp/text_editor.js",
  "midp/localmsg.js",
  "midp/sms.js",
  "midp/codec.js",
  "midp/pim.js",
  "midp/device_control.js",
  "midp/background.js",
  "midp/media.js",
  "midp/content.js",
  "midp/location.js",
  "midp/sensor.js",
  "libs/console.js",
  "main.js",
];

const VLQ_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function vlq(value) {
  let v = value < 0 ? (-value << 1) | 1 : value << 1;
  let out = "";
  do {
    let digit = v & 31;
    v >>>= 5;
    if (v > 0) digit |= 32;
    out += VLQ_CHARS[digit];
  } while (v > 0);
  return out;
}

function buildJ2me() {
  const tsc = require.resolve("typescript/bin/tsc");
  const result = spawnSync(
    process.execPath,
    [tsc, "--preserveConstEnums", "--target", "ES5", "--sourcemap", "references.ts", "--out", "../bld/j2me.js"],
    { cwd: kernelDir, stdio: "inherit" },
  );
  if (result.status !== 0) {
    throw new Error(`tsc failed with exit code ${result.status}`);
  }
}

// J2ME.buildHash identifies this build of bld/j2me.js; libs/compiled-method-cache.js drops saved JIT code from any
// other build. It goes in before the sourceMappingURL comment, after every mapped line.
function stampJ2me() {
  const file = join(bldDir, "j2me.js");
  const code = readFileSync(file, "utf8");
  const hash = createHash("sha256").update(code).digest("hex").slice(0, 16);
  const marker = "//# sourceMappingURL=j2me.js.map";
  if (!code.trimEnd().endsWith(marker)) throw new Error("bld/j2me.js does not end with its sourceMappingURL comment");
  writeFileSync(file, code.trimEnd().slice(0, -marker.length) + 'J2ME.buildHash = "' + hash + '";\n' + marker + "\n");
}

// Every source starts at the beginning of an output line, so a line-level map is exact:
// output line N maps to column 0 of the source line it was copied from.
function buildMainAll() {
  let code = "";
  const mappings = [];
  let prevSource = 0;
  let prevLine = 0;
  MAIN_JS.forEach((name, sourceIndex) => {
    const text = readFileSync(join(kernelDir, name), "utf8");
    if (sourceIndex < MAIN_JS.length - 1 && !text.endsWith("\n")) {
      throw new Error(`${name} must end with a newline`);
    }
    code += text;
    const lineCount = text.endsWith("\n") ? text.split("\n").length - 1 : text.split("\n").length;
    for (let line = 0; line < lineCount; line++) {
      mappings.push("A" + vlq(sourceIndex - prevSource) + vlq(line - prevLine) + "A");
      prevSource = sourceIndex;
      prevLine = line;
    }
  });
  if (!code.endsWith("\n")) code += "\n";
  code += "//# sourceMappingURL=main-all.js.map\n";
  const map = {
    version: 3,
    file: "main-all.js",
    sourceRoot: "",
    sources: MAIN_JS.map((name) => "../kernel/" + name),
    names: [],
    mappings: mappings.join(";"),
  };
  writeFileSync(join(bldDir, "main-all.js"), code);
  writeFileSync(join(bldDir, "main-all.js.map"), JSON.stringify(map));
}

// Every wasm/<name>.wat is assembled to ../bld/<name>.wasm.
async function buildWasm() {
  const wasmDir = join(kernelDir, "wasm");
  const sources = readdirSync(wasmDir).filter((name) => name.endsWith(".wat")).sort();
  if (!sources.length) return [];
  const wabt = await require("wabt")();
  return sources.map((name) => {
    const module = wabt.parseWat(name, readFileSync(join(wasmDir, name), "utf8"));
    try {
      module.validate();
      const out = name.replace(/\.wat$/, ".wasm");
      writeFileSync(join(bldDir, out), Buffer.from(module.toBinary({}).buffer));
      return out;
    } finally {
      module.destroy();
    }
  });
}

buildJ2me();
stampJ2me();
buildMainAll();
const wasm = await buildWasm();
console.log("built bld/j2me.js, bld/main-all.js and their source maps" + wasm.map((name) => ", bld/" + name).join(""));
