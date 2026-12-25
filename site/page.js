// The list of machines, and the screen, sound, keyboard and mouse of the one that runs.
import * as at from "./shared.js";
import keys from "./keys.js";

const $ = (id) => document.getElementById(id);
const MB = (bytes) => `${Math.round(bytes / 1e6)} MB`;
const canvas = $("screen"), context = canvas.getContext("2d", { alpha: false });
const pc = (window.pc = { state: "choosing", log: [], frames: 0 }); // for the console and nix/check
let words, memory, base, audio, muted = false;

const machines = await (await fetch("machines.json")).json();
const machine = machines.find((m) => m.id === new URLSearchParams(location.search).get("os"));

if (!crossOriginIsolated || typeof SharedArrayBuffer === "undefined") {
  $("cannot").textContent = "This page can't start a PC here: the server has to send the headers Cross-Origin-Opener-Policy: same-origin and Cross-Origin-Embedder-Policy: require-corp, over HTTPS.";
  $("cannot").hidden = false;
} else if (machine) start();
if (!machine || !crossOriginIsolated) choose();

function choose() {
  $("machines").append(...machines.map((m) => {
    const item = document.createElement("li"), link = document.createElement("a"), image = new Image(), text = document.createElement("div");
    link.href = `?os=${m.id}`;
    image.src = `machines/${m.id}/screen.png`;
    image.alt = "";
    const name = document.createElement("b"), about = document.createElement("span"), size = document.createElement("span");
    [name.textContent, about.textContent, size.textContent] = [m.name, m.about, `${MB(m.size)} to start, more as you use it`];
    text.append(name, about, size);
    link.append(image, text);
    item.append(link);
    return item;
  }));
}

function say(state, text, progress) {
  pc.state = state;
  $("loading").hidden = !text;
  $("state").textContent = text ?? "";
  $("progress").hidden = progress === undefined;
  $("progress").value = progress ?? 0;
}

function start() {
  $("choose").hidden = true;
  $("pc").hidden = false;
  $("name").textContent = document.title = machine.name;
  // What the screen will look like, until it's there.
  const picture = new Image();
  picture.src = `machines/${machine.id}/screen.png`;
  picture.onload = () => { if (!words) { canvas.width = picture.width; canvas.height = picture.height; context.globalAlpha = 0.35; context.drawImage(picture, 0, 0); } };
  say("loading", "Loading", 0);

  const worker = new Worker("worker.js", { type: "module" });
  worker.onerror = (e) => say("broken", `The PC didn't start: ${e.message}`);
  worker.onmessage = ({ data }) => {
    if (data.log !== undefined) pc.log.push(data.log);
    else if (data.loaded) say("loading", data.loaded < data.total ? `Loading ${MB(data.loaded)} of ${MB(data.total)}` : "Starting", data.loaded / data.total);
    else if (data.read) $("disk").textContent = `${MB(data.read)} read from the disk`;
    else if (data.broken) say("broken", `The PC crashed: ${data.broken}. Reload the page to start again.`);
    else if ("stopped" in data) say("stopped", "The PC was turned off. Reload the page to start again.");
    else {
      ({ memory, at: base } = data);
      words = new Int32Array(memory, base, at.POINTER_DATA + 64 * 64);
      pc.words = words;
      requestAnimationFrame(draw);
    }
  };
  worker.postMessage(machine);
  listen();
}

let image, pixels, frame = 0, pointer = -1;
function draw() {
  requestAnimationFrame(draw);
  if (Atomics.load(words, at.POINTER) !== pointer) showPointer();
  const now = Atomics.load(words, at.FRAME), data = words[at.DATA] >>> 0;
  if (now === frame || !data) return;
  frame = now;
  const width = words[at.WIDTH], height = words[at.HEIGHT], line = words[at.STRIDE] / 4;
  if (canvas.width !== width || canvas.height !== height || !image) {
    [canvas.width, canvas.height] = [width, height];
    image = context.createImageData(width, height);
    pixels = new Uint32Array(image.data.buffer);
  }
  const from = new Uint32Array(memory, data, line * height);
  for (let y = 0, o = 0; y < height; y++)
    for (let i = y * line, end = i + width; i < end; i++) {
      const v = from[i]; // QEMU has blue first, the canvas red
      pixels[o++] = 0xff000000 | ((v & 0xff) << 16) | (v & 0xff00) | ((v >>> 16) & 0xff);
    }
  context.putImageData(image, 0, 0);
  // Before the saved memory is there, the screen is empty.
  if (++pc.frames && pc.state === "loading" && pixels.some((v) => v !== 0xff000000)) { say("running"); canvas.focus(); }
}

// The browser draws the pointer, so it follows the hand even when the PC is busy. Systems
// that draw their own never give one, and then the browser's is hidden.
function showPointer() {
  pointer = Atomics.load(words, at.POINTER);
  const width = words[at.POINTER_WIDTH], height = words[at.POINTER_HEIGHT];
  if (!words[at.POINTER_SHOWN] || !width) return void (canvas.style.cursor = "none");
  const picture = new OffscreenCanvas(width, height), g = picture.getContext("2d"), out = g.createImageData(width, height);
  for (let i = 0; i < width * height; i++) {
    const v = words[at.POINTER_DATA + i], alpha = v >>> 24; // the colors are already multiplied by alpha
    [16, 8, 0].forEach((shift, c) => (out.data[i * 4 + c] = alpha && ((v >>> shift) & 0xff) * 255 / alpha));
    out.data[i * 4 + 3] = alpha;
  }
  g.putImageData(out, 0, 0);
  const wanted = pointer;
  picture.convertToBlob().then((blob) => {
    const reader = new FileReader();
    reader.onload = () => { if (wanted === pointer) canvas.style.cursor = `url(${reader.result}) ${words[at.POINTER_X]} ${words[at.POINTER_Y]}, default`; };
    reader.readAsDataURL(blob);
  });
}

// Haiku's menus only look at the mouse button now and then, and this PC is slow, so they
// would miss a short click. The button is held for `hold` ms, and what follows waits.
const waiting = [];
let pressed = 0;
function send(...event) {
  waiting.push(event);
  if (waiting.length === 1) deliver();
}
function deliver() {
  while (waiting.length) {
    const [type, , down] = waiting[0], rest = pressed + machine.hold - performance.now();
    if (type === at.BUTTON && !down && rest > 0) return void setTimeout(deliver, rest);
    if (type === at.BUTTON && down) pressed = performance.now();
    write(...waiting[0]);
    waiting.shift();
  }
}

function write(type, a, b) {
  if (!words) return;
  const n = Atomics.load(words, at.INPUT_WRITE);
  if (type === at.WHEEL) return void [1, 0].forEach((down) => write(at.BUTTON, a, down));
  if (((n - Atomics.load(words, at.INPUT_READ)) | 0) >= at.EVENTS) return; // the PC doesn't listen
  words.set([type, a, b], at.INPUT + ((n >>> 0) % at.EVENTS) * 4);
  Atomics.store(words, at.INPUT_WRITE, n + 1);
}

function listen() {
  const held = new Set();
  const key = (code, down) => { send(at.KEY, code, down); if (down) held.add(code); else held.delete(code); };
  canvas.addEventListener("keydown", (e) => { if (keys[e.code]) { e.preventDefault(); sound(); key(keys[e.code], 1); } });
  canvas.addEventListener("keyup", (e) => { if (keys[e.code]) { e.preventDefault(); key(keys[e.code], 0); } });
  // Otherwise a key that is let go in another window stays pressed in the PC.
  canvas.addEventListener("blur", () => held.forEach((code) => key(code, 0)));

  const move = (e) => {
    const r = canvas.getBoundingClientRect();
    const place = (v, size) => Math.max(0, Math.min(32767, Math.round((v / size) * 32767)));
    send(at.MOVE_TO, place(e.clientX - r.left, r.width), place(e.clientY - r.top, r.height));
  };
  // The browser counts left, middle, right, back, forward. So does QEMU, with the wheel between.
  const button = (n) => (n < 3 ? n : n + 2);
  canvas.addEventListener("pointermove", move);
  canvas.addEventListener("pointerdown", (e) => { e.preventDefault(); canvas.focus(); canvas.setPointerCapture(e.pointerId); sound(); move(e); send(at.BUTTON, button(e.button), 1); });
  canvas.addEventListener("pointerup", (e) => { move(e); send(at.BUTTON, button(e.button), 0); });
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  let turned = 0;
  canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    turned += e.deltaMode ? e.deltaY * 40 : e.deltaY;
    for (; Math.abs(turned) >= 100; turned -= Math.sign(turned) * 100) send(at.WHEEL, turned < 0 ? 3 : 4, 0);
  }, { passive: false });

  $("mute").onclick = () => {
    muted = !muted;
    $("mute").setAttribute("aria-pressed", muted);
    $("mute").textContent = muted ? "Unmute" : "Mute";
    if (audio) muted ? audio.suspend() : audio.resume();
    canvas.focus();
  };
  $("full").onclick = async () => {
    await $("stage").requestFullscreen();
    navigator.keyboard?.lock?.().catch(() => {}); // the PC gets Escape and the Windows key too
    canvas.focus();
  };
}

// Browsers allow sound only after a click or a key, so this is called on each.
async function sound() {
  if (audio) return void (audio.state === "suspended" && !muted && audio.resume());
  if (!words || muted) return;
  audio = pc.audio = new AudioContext({ sampleRate: words[at.SOUND_RATE] || 48000, latencyHint: "interactive" });
  await audio.audioWorklet.addModule("sound.js");
  const place = (word) => base + word * 4;
  pc.speaker = new AudioWorkletNode(audio, "sound", {
    outputChannelCount: [2], processorOptions: { memory, write: place(at.SOUND_WRITE), sound: place(at.SOUND), bytes: at.SOUND_BYTES },
  });
  pc.speaker.connect(audio.destination);
}
