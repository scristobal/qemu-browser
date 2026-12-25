// Runs in the browser's audio thread and reads what QEMU wrote, so a busy page can't
// interrupt the sound.
const START = 2048; // samples to wait for before playing, about 40 ms

registerProcessor("sound", class extends AudioWorkletProcessor {
  constructor({ processorOptions: { memory, write, sound, bytes } }) {
    super();
    this.write = new Int32Array(memory, write, 1);
    this.samples = new Int16Array(memory, sound, bytes / 2);
    this.size = bytes / 4;
    this.at = this.end();
    this.playing = false;
  }

  end() { return Atomics.load(this.write, 0) >>> 2; }

  process(_, [[left, right]]) {
    let ready = (this.end() - this.at) & 0x3fffffff;
    if (ready > this.size / 2) { this.at = this.end() - START; ready = START; } // too late, skip some
    if (!this.playing && ready < START) return true;
    this.playing = ready >= left.length;
    for (let i = 0; i < Math.min(left.length, ready); i++, this.at++) {
      const o = (this.at % this.size) * 2;
      left[i] = this.samples[o] / 32768;
      right[i] = this.samples[o + 1] / 32768;
    }
    return true;
  }
});
