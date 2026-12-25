// The memory that QEMU and this page share. nix/qemu/browser-pc.h has the same layout.
export const FRAME = 0, DATA = 1, WIDTH = 2, HEIGHT = 3, STRIDE = 4;
export const POINTER = 5, POINTER_SHOWN = 6, POINTER_WIDTH = 7, POINTER_HEIGHT = 8, POINTER_X = 9, POINTER_Y = 10;
export const INPUT_WRITE = 11, INPUT_READ = 12, SOUND_WRITE = 13, SOUND_RATE = 14;
export const INPUT = 16, EVENTS = 256; // four words each
export const POINTER_DATA = INPUT + EVENTS * 4;
export const SOUND = POINTER_DATA + 64 * 64, SOUND_BYTES = 1 << 16;

export const KEY = 1, MOVE_TO = 2, MOVE_BY = 3, BUTTON = 4;
export const WHEEL = 5; // only in page.js, for QEMU it's a button
