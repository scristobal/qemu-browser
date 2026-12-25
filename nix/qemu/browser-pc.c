/*
 * Screen, pointer and input for a web page, through memory that both can access.
 * The page never has to call into QEMU, and QEMU never waits for the page.
 *
 * SPDX-License-Identifier: GPL-2.0-or-later
 */
#include "qemu/osdep.h"
#include "qemu/atomic.h"
#include "ui/browser-pc.h"
#include "ui/console.h"
#include "ui/input.h"
#include "hw/input/ps2.h"
#include <emscripten.h>

enum { KEY = 1, MOVE_TO, MOVE_BY, BUTTON };

BrowserPC browser_pc;

uint32_t browser_pc_address(void);
EMSCRIPTEN_KEEPALIVE uint32_t browser_pc_address(void)
{
    return (uint32_t)(uintptr_t)&browser_pc;
}

/*
 * The keyboard of a PC remembers 16 bytes, and forgets keys after that. A busy guest
 * reads them late, so the page's keys wait here until there is room. If the guest
 * doesn't read the keyboard at all, they wait two seconds, as the mouse has to go on.
 */
static bool keyboard_is_full(void)
{
    static PS2State *keyboard;
    static int waited;

    if (!keyboard) {
        keyboard = PS2_DEVICE(object_resolve_path_type("", TYPE_PS2_KBD_DEVICE, NULL));
    }
    if (keyboard->queue.count <= 8) {
        waited = 0;
        return false;
    }
    return waited++ < 120;
}

static void take_input(QemuConsole *con)
{
    uint32_t end = qatomic_load_acquire(&browser_pc.input_write);
    uint32_t at = browser_pc.input_read;

    for (; at != end; at++) {
        int32_t *e = browser_pc.input[at % BROWSER_INPUT];

        switch (e[0]) {
        case KEY: /* PC scan code, pressed */
            if (keyboard_is_full()) {
                goto later;
            }
            qemu_input_event_send_key_number(con, e[1], e[2]);
            continue;
        case MOVE_TO: /* 0 to 32767, from left to right and from top to bottom */
            if (at + 1 != end && browser_pc.input[(at + 1) % BROWSER_INPUT][0] == MOVE_TO) {
                continue; /* only where it is now matters */
            }
            qemu_input_queue_abs(con, INPUT_AXIS_X, e[1], 0, 0x7fff);
            qemu_input_queue_abs(con, INPUT_AXIS_Y, e[2], 0, 0x7fff);
            break;
        case MOVE_BY:
            qemu_input_queue_rel(con, INPUT_AXIS_X, e[1]);
            qemu_input_queue_rel(con, INPUT_AXIS_Y, e[2]);
            break;
        case BUTTON: /* InputButton, pressed */
            qemu_input_queue_btn(con, e[1], e[2]);
            break;
        }
        qemu_input_event_sync();
    }
later:
    qatomic_store_release(&browser_pc.input_read, at);
}

static void refresh(DisplayChangeListener *dcl)
{
    take_input(dcl->con);
    qemu_console_hw_update(dcl->con);
}

static void changed(uint32_t *counter)
{
    qatomic_store_release(counter, *counter + 1);
}

static void update_screen(DisplayChangeListener *dcl, int x, int y, int w, int h)
{
    changed(&browser_pc.frame);
}

static void switch_screen(DisplayChangeListener *dcl, DisplaySurface *s)
{
    browser_pc.data = s ? (uint32_t)(uintptr_t)surface_data(s) : 0;
    if (s) {
        browser_pc.width = surface_width(s);
        browser_pc.height = surface_height(s);
        browser_pc.stride = surface_stride(s);
    }
    changed(&browser_pc.frame);
}

static bool check_format(DisplayChangeListener *dcl, pixman_format_code_t format)
{
    return format == PIXMAN_x8r8g8b8; /* the guest's screen is converted to it */
}

static void show_pointer(DisplayChangeListener *dcl, int x, int y, bool on)
{
    if (browser_pc.pointer_shown != on) {
        browser_pc.pointer_shown = on;
        changed(&browser_pc.pointer);
    }
}

static void define_pointer(DisplayChangeListener *dcl, QEMUCursor *c)
{
    if (!c || c->width > BROWSER_POINTER || c->height > BROWSER_POINTER) {
        return;
    }
    memcpy(browser_pc.pointer_data, c->data, c->width * c->height * 4);
    browser_pc.pointer_width = c->width;
    browser_pc.pointer_height = c->height;
    browser_pc.pointer_x = c->hot_x;
    browser_pc.pointer_y = c->hot_y;
    changed(&browser_pc.pointer);
}

static const DisplayChangeListenerOps ops = {
    .dpy_name = "browser",
    .dpy_refresh = refresh,
    .dpy_gfx_update = update_screen,
    .dpy_gfx_switch = switch_screen,
    .dpy_gfx_check_format = check_format,
    .dpy_mouse_set = show_pointer,
    .dpy_cursor_define = define_pointer,
};

void browser_pc_init(void)
{
    static DisplayChangeListener listener;
    QemuConsole *con = qemu_console_lookup_by_index(0);

    if (con && qemu_console_is_graphic(con)) {
        qemu_console_register_listener(con, &listener, &ops);
        qemu_console_listener_set_refresh(&listener, 16);
    }
}
