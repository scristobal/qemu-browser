/*
 * Sound for a web page: writes it to memory that the page's audio thread reads.
 *
 * SPDX-License-Identifier: GPL-2.0-or-later
 */
#include "qemu/osdep.h"
#include "qemu/atomic.h"
#include "qemu/audio.h"
#include "qom/object.h"
#include "ui/browser-pc.h"
#include "audio_int.h"

#define TYPE_AUDIO_BROWSER "audio-browser"
OBJECT_DECLARE_SIMPLE_TYPE(AudioBrowser, AUDIO_BROWSER)

struct AudioBrowser {
    AudioMixengBackend parent_obj;
};

typedef struct BrowserVoiceOut {
    HWVoiceOut hw;
    RateCtl rate;
} BrowserVoiceOut;

static int browser_init_out(HWVoiceOut *hw, struct audsettings *as)
{
    BrowserVoiceOut *voice = (BrowserVoiceOut *)hw;
    struct audsettings settings = {
        .freq = as->freq, .nchannels = 2, .fmt = AUDIO_FORMAT_S16, .big_endian = false,
    };

    audio_pcm_init_info(&hw->info, &settings);
    hw->samples = 1024;
    browser_pc.sound_rate = settings.freq;
    audio_rate_start(&voice->rate);
    return 0;
}

static void browser_fini_out(HWVoiceOut *hw)
{
}

static size_t browser_write(HWVoiceOut *hw, void *buf, size_t len)
{
    BrowserVoiceOut *voice = (BrowserVoiceOut *)hw;
    size_t bytes = audio_rate_get_bytes(&voice->rate, &hw->info, len);
    uint32_t from = browser_pc.sound_write % BROWSER_SOUND;
    size_t first = MIN(bytes, BROWSER_SOUND - from);

    memcpy(browser_pc.sound + from, buf, first);
    memcpy(browser_pc.sound, (uint8_t *)buf + first, bytes - first);
    qatomic_store_release(&browser_pc.sound_write, browser_pc.sound_write + (uint32_t)bytes);
    return bytes;
}

static void browser_enable_out(HWVoiceOut *hw, bool enable)
{
    if (enable) {
        audio_rate_start(&((BrowserVoiceOut *)hw)->rate);
    }
}

static void audio_browser_class_init(ObjectClass *klass, const void *data)
{
    AudioMixengBackendClass *k = AUDIO_MIXENG_BACKEND_CLASS(klass);

    k->max_voices_out = 1;
    k->max_voices_in = 0;
    k->voice_size_out = sizeof(BrowserVoiceOut);
    k->init_out = browser_init_out;
    k->fini_out = browser_fini_out;
    k->write = browser_write;
    k->buffer_get_free = audio_generic_buffer_get_free;
    k->run_buffer_out = audio_generic_run_buffer_out;
    k->enable_out = browser_enable_out;
}

static const TypeInfo audio_types[] = {
    {
        .name = TYPE_AUDIO_BROWSER,
        .parent = TYPE_AUDIO_MIXENG_BACKEND,
        .instance_size = sizeof(AudioBrowser),
        .class_init = audio_browser_class_init,
    }
};

DEFINE_TYPES(audio_types)
module_obj(TYPE_AUDIO_BROWSER);
