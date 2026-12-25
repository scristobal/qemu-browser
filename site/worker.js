// Runs QEMU and gives it the saved machine. The memory is loaded first. The disk is far
// too big for that, so it gets only the pieces that the machine reads.
import startPC from "./qemu/qemu-system-x86_64.js";

const KEEP = 192; // pieces of the disk to remember, 1 MB each
let unzstd, folder;

onmessage = ({ data }) => start(data).catch((e) => postMessage({ broken: e.message }));
onunhandledrejection = (e) => postMessage({ broken: String(e.reason?.message ?? e.reason) });

const need = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(`${url} is missing (${r.status})`); return r; };
const bytes = async (url) => new Uint8Array(await (await need(url)).arrayBuffer());
const url = (key) => `${folder}/parts/${key}.zst`;

function unpack(packed, size) {
  const x = unzstd.exports, from = x.malloc(packed.length), to = x.malloc(size);
  new Uint8Array(x.memory.buffer).set(packed, from);
  const n = x.ZSTD_decompress(to, size, from, packed.length);
  if (x.ZSTD_isError(n)) throw new Error("a piece of the machine is damaged");
  const data = new Uint8Array(x.memory.buffer).slice(to, to + n);
  x.free(from); x.free(to);
  return data;
}

// QEMU waits for each read, so this can't be asynchronous. Workers may do that.
function fetchNow(key) {
  for (let attempt = 1; attempt < 5; attempt++) {
    const r = new XMLHttpRequest();
    r.open("GET", url(key), false);
    r.responseType = "arraybuffer";
    try { r.send(); if (r.status === 200) return new Uint8Array(r.response); } catch { /* try again */ }
  }
  postMessage({ broken: "a piece of the disk couldn't be loaded" });
  throw new Error("disk");
}

// A file made of pieces. `take` returns the bytes of one piece.
const file = ({ size, step, parts }, take) => ({
  size,
  read(buffer, offset, length, position) {
    while (length > 0) {
      const i = Math.floor(position / step), at = position % step, n = Math.min(length, step - at);
      if (parts[i]) buffer.set(take(i, parts[i], Math.min(step, size - i * step)).subarray(at, at + n), offset);
      else buffer.fill(0, offset, offset + n);
      offset += n; position += n; length -= n;
    }
  },
});

function disk(index) {
  const kept = new Map(), early = new Map();
  let loaded = 0;
  // Files are mostly read in order, so get the next piece while the machine works.
  const ahead = async (key) => {
    if (!key || kept.has(key) || early.has(key)) return;
    try { early.set(key, await bytes(url(key))); } catch { return; } // then it's loaded when it's needed
    if (early.size > 8) early.delete(early.keys().next().value);
  };
  return file(index, (i, key, size) => {
    let data = kept.get(key);
    if (data) kept.delete(key);
    else {
      const packed = early.get(key) ?? fetchNow(key);
      early.delete(key);
      postMessage({ read: (loaded += packed.length) });
      data = unpack(packed, size);
      ahead(index.parts[i + 1]);
    }
    kept.set(key, data);
    if (kept.size > KEEP) kept.delete(kept.keys().next().value);
    return data;
  });
}

// The saved memory is read once, from start to end.
function memory(index, packed) {
  let current = -1, data;
  return file(index, (i, key, size) => {
    if (i !== current) { data = unpack(packed[i], size); packed[i] = null; current = i; }
    return data;
  });
}

async function start({ id, args, wake }) {
  folder = `machines/${id}`;
  const [diskIndex, state, unzstdFile, ...roms] = await Promise.all([
    need(`${folder}/disk.json`).then((r) => r.json()), need(`${folder}/state.json`).then((r) => r.json()),
    ...["unzstd.wasm", "bios-256k.bin", "kvmvapic.bin", "vgabios-stdvga.bin"].map((f) => bytes("qemu/" + f)),
  ]);
  unzstd = (await WebAssembly.instantiate(unzstdFile, { env: { emscripten_notify_memory_growth() {} } })).instance;
  unzstd.exports._initialize?.();

  const packed = [];
  let loaded = 0, following = 0;
  const load = async () => {
    while (following < state.parts.length) {
      const i = following++, key = state.parts[i];
      if (!key) continue;
      packed[i] = await bytes(url(key));
      postMessage({ loaded: (loaded += packed[i].length), total: state.packed });
    }
  };
  await Promise.all(Array.from({ length: 6 }, load));

  // The machine loses what arrives before it continues, hence the empty lines.
  const now = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 19).replace("T", " ");
  const files = {
    "bios-256k.bin": roms[0], "kvmvapic.bin": roms[1], "vgabios-stdvga.bin": roms[2],
    wake: new TextEncoder().encode(wake && "\n".repeat(8) + wake.replace("@TIME@", now) + "\n"),
  };
  const log = (text) => { console.debug("QEMU:", text); postMessage({ log: text }); };
  const M = await startPC({
    arguments: [
      "-L", "/", "-accel", "tcg,thread=single", "-display", "none", "-audiodev", "driver=browser,id=sound,out.frequency=48000", ...args,
      "-chardev", "file,id=serial,path=/serial,input-path=/wake", "-incoming", "file:/state",
      "-drive", "id=disk,file=/disk,format=raw,if=none,read-only=on,file.locking=off",
    ],
    print: log, printErr: log,
    onExit: (code) => postMessage({ stopped: code }), onAbort: (why) => postMessage({ broken: String(why) }),
    preRun: [({ FS }) => {
      for (const [name, data] of Object.entries(files)) FS.writeFile("/" + name, data, { canOwn: true });
      for (const [name, f] of [["disk", disk(diskIndex)], ["state", memory(state, packed)]]) {
        const node = FS.createFile("/", name, {}, true, false);
        node.usedBytes = f.size;
        node.stream_ops = {
          llseek: node.stream_ops.llseek,
          read(stream, buffer, offset, length, position) {
            const n = Math.max(0, Math.min(length, f.size - position));
            f.read(buffer, offset, n, position);
            return n;
          },
        };
      }
    }],
  });
  postMessage({ memory: M.wasmMemory.buffer, at: M._browser_pc_address() });
}
