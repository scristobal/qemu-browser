// nix run .#check [folder for pictures] [machine]: uses each machine in a real
// browser, like a person would, and checks the screen, the pointer, the keyboard and the sound.
// ENGINE=firefox uses Firefox instead of Chromium. Neither is heard on the speakers.
import * as browsers from "playwright-core";

const [address, folder, only] = process.argv.slice(2);
const engine = process.env.ENGINE ?? "chromium";
const browser = await browsers.default[engine].launch(engine === "chromium" ? { channel: "chromium" } : { firefoxUserPrefs: { "media.volume_scale": "0.0" } });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;

function report(name, ok, detail) {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`);
  if (!ok) failed++;
}

// The list shows every machine, and says what is wrong when the headers are missing.
async function list() {
  const page = await (await browser.newContext({ viewport: { width: 1200, height: 800 } })).newPage();
  await page.goto(address);
  await page.waitForSelector("#machines a");
  await page.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth));
  report("list", (await page.locator("#machines a").count()) === machines.length && (await page.locator("#cannot").isHidden()));
  await page.screenshot({ path: `${folder}/list.png` });
}

async function machine(id) {
  const page = await (await browser.newContext({ viewport: { width: 1300, height: 860 } })).newPage();
  page.on("pageerror", (e) => report(`${id}: page`, false, e.message));
  const started = Date.now();
  await page.goto(`${address}/?os=${id}`);

  // The part of the screen's pixels that differ from a picture kept before.
  await page.evaluate(() => {
    const canvas = document.getElementById("screen"), g = canvas.getContext("2d");
    const kept = {}, look = () => new Uint32Array(g.getImageData(0, 0, canvas.width, canvas.height).data.buffer);
    window.keep = (name) => { kept[name] = look(); };
    window.changed = (name) => { const now = look(); return now.length !== kept[name].length ? 1 : now.reduce((n, v, i) => n + (v !== kept[name][i]), 0) / now.length; };
  });
  const until = async (name, what, within, ...args) => {
    const from = Date.now();
    const ok = await page.waitForFunction(what, args, { timeout: within * 1000, polling: 100 }).then(() => true, () => false);
    const state = ok ? "" : `, ${await page.evaluate(() => `${pc.state} ${document.getElementById("state").textContent} ${pc.log.slice(-2).join(" ")}`)}`;
    report(`${id}: ${name}`, ok, `${((Date.now() - from) / 1000).toFixed(1)} s${state}`);
    if (!ok) await page.screenshot({ path: `${folder}/${id}-failed.png` });
    return ok;
  };
  const mouse = async (x, y, press = true) => {
    const [left, top, scale] = await page.evaluate(() => { const c = document.getElementById("screen"), r = c.getBoundingClientRect(); return [r.left, r.top, r.width / c.width]; });
    await page.mouse.move(left + x * scale, top + y * scale);
    await sleep(200);
    if (press) { await page.mouse.down(); await sleep(20); await page.mouse.up(); }
  };
  const type = async (text, delay = 25) => { // Playwright doesn't press Shift by itself
    for (const c of text) {
      const shift = /[A-Z~!@#$%^&*()_+{}|:"<>?]/.test(c);
      if (shift) await page.keyboard.down("Shift");
      await page.keyboard.press(c === "\n" ? "Enter" : c, { delay });
      if (shift) await page.keyboard.up("Shift");
      if (delay) await sleep(delay);
    }
  };

  if (!(await until("starts", () => pc.state === "running", 60))) return;
  await sleep(1500);
  const { use, tone, pointer } = { haiku, nixos }[id];
  await use({ page, until, mouse, type });
  // Exactly one pointer: the browser's with the picture that the system gave, or the system's own.
  const cursor = await page.evaluate(() => document.getElementById("screen").style.cursor);
  report(`${id}: shows one pointer`, cursor.startsWith(pointer), cursor.slice(0, 20));

  // A tone of 440 Hz, listened to after everything, where it would go to the speakers.
  await page.evaluate(() => {
    const meter = pc.audio.createAnalyser();
    meter.fftSize = 16384;
    pc.speaker.connect(meter);
    window.pitch = () => {
      const levels = new Float32Array(meter.frequencyBinCount);
      meter.getFloatFrequencyData(levels);
      const top = levels.indexOf(Math.max(...levels));
      return levels[top] > -50 ? (top * pc.audio.sampleRate) / meter.fftSize : 0;
    };
  });
  await type(tone);
  await until("plays a tone of 440 Hz", () => Math.abs(pitch() - 440) < 5, 60);
  await page.screenshot({ path: `${folder}/${id}.png` });
  report(`${id}: still running`, await page.evaluate(() => pc.state === "running"), `${Math.round((Date.now() - started) / 1000)} s in total`);
}

const haiku = {
  async use({ page, until, mouse, type }) {
    await page.evaluate(() => keep("desktop"));
    await mouse(1212, 13);
    await until("the mouse opens the menu", () => changed("desktop") > 0.03, 20);
    await sleep(1000);
    await mouse(1040, 227, false); // Applications
    await until("its submenu opens", () => changed("desktop") > 0.1, 20);
    await sleep(1000);
    await mouse(882, 728); // Terminal
    await until("the terminal opens", () => changed("desktop") > 0.2, 40);
    await sleep(4000);
  },
  // Haiku has no tone generator, but it has Python. 4800 samples are exactly 44 waves.
  tone: `python3 -c "import wave,math,struct as s;w=wave.open('/tmp/a.wav','wb');w.setparams((1,2,48000,0,'NONE',''));w.writeframes(b''.join(s.pack('<h',int(9000*math.sin(i*math.pi*2*44/4800))) for i in range(4800))*200)"; media_client play /tmp/a.wav\n`,
  pointer: "none",
};

const nixos = {
  async use({ page, until, mouse, type }) {
    await page.evaluate(() => keep("desktop"));
    // Typed faster than the PC can follow. It only clears the screen if every letter arrived.
    await type(`x=${"abcdefghij".repeat(8)}; [ \${#x} = 80 ] && clear && seq 40\n`, 0);
    await until("the keyboard loses no letters", () => changed("desktop") > 0.03, 20);
    await sleep(1500);
    await page.evaluate(() => keep("desktop"));
    await mouse(13, 783);
    await until("the mouse opens the menu", () => changed("desktop") > 0.05, 30);
    await page.keyboard.press("Escape", { delay: 60 });
    await until("and Escape closes it", () => changed("desktop") < 0.02, 30);
  },
  tone: "clear; speaker-test -t sine -f 440 -c 2 -l 8\n",
  pointer: "url(",
};

const machines = (await (await fetch(`${address}/machines.json`)).json()).map((m) => m.id).filter((id) => !only || id === only);
await Promise.all([...machines.map(machine), only ? null : list()]);
await browser.close();
process.exit(failed ? 1 : 0);
