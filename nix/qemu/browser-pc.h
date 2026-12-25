/*
 * What QEMU shares with the page: the screen, the pointer, sound and input.
 * site/shared.js has the same layout.
 *
 * SPDX-License-Identifier: GPL-2.0-or-later
 */
#ifndef UI_BROWSER_PC_H
#define UI_BROWSER_PC_H

#define BROWSER_INPUT 256         /* events */
#define BROWSER_POINTER 64        /* pixels wide and high */
#define BROWSER_SOUND (1 << 16)   /* bytes, 16-bit stereo */

typedef struct BrowserPC {
    /* The screen. `frame` goes up when something changed. */
    uint32_t frame, data, width, height, stride;
    /* The pointer that the guest wants. `pointer` goes up when it changed. */
    uint32_t pointer, pointer_shown, pointer_width, pointer_height;
    int32_t pointer_x, pointer_y;
    /* The page writes events up to `input_write`, QEMU reads them up to `input_read`. */
    uint32_t input_write, input_read;
    /* QEMU writes sound up to `sound_write`. It only counts up, like the ones above. */
    uint32_t sound_write, sound_rate;
    uint32_t unused;
    int32_t input[BROWSER_INPUT][4];
    uint32_t pointer_data[BROWSER_POINTER * BROWSER_POINTER];
    uint8_t sound[BROWSER_SOUND];
} BrowserPC;

extern BrowserPC browser_pc;
void browser_pc_init(void);

#endif
