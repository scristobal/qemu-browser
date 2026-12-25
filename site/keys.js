// From KeyboardEvent.code, which names the key and not the letter, to the scan codes of
// a PC keyboard. The guest's own keyboard layout decides which letter it is.
const keys = {};
const row = (from, names) => names.split(" ").forEach((name, i) => (keys[name] = from + i));
row(0x01, "Escape Digit1 Digit2 Digit3 Digit4 Digit5 Digit6 Digit7 Digit8 Digit9 Digit0 Minus Equal Backspace");
row(0x0f, "Tab KeyQ KeyW KeyE KeyR KeyT KeyY KeyU KeyI KeyO KeyP BracketLeft BracketRight Enter");
row(0x1d, "ControlLeft KeyA KeyS KeyD KeyF KeyG KeyH KeyJ KeyK KeyL Semicolon Quote Backquote");
row(0x2a, "ShiftLeft Backslash KeyZ KeyX KeyC KeyV KeyB KeyN KeyM Comma Period Slash ShiftRight");
row(0x37, "NumpadMultiply AltLeft Space CapsLock F1 F2 F3 F4 F5 F6 F7 F8 F9 F10 NumLock ScrollLock");
row(0x47, "Numpad7 Numpad8 Numpad9 NumpadSubtract Numpad4 Numpad5 Numpad6 NumpadAdd Numpad1 Numpad2 Numpad3 Numpad0 NumpadDecimal");
row(0xc7, "Home ArrowUp PageUp"); // from here on 0x80 marks the keys that came after the first PC
row(0xcf, "End ArrowDown PageDown Insert Delete");
row(0xdb, "MetaLeft MetaRight ContextMenu");
Object.assign(keys, { IntlBackslash: 0x56, F11: 0x57, F12: 0x58, NumpadEnter: 0x9c, ControlRight: 0x9d, NumpadDivide: 0xb5, AltRight: 0xb8, ArrowLeft: 0xcb, ArrowRight: 0xcd });
export default keys;
