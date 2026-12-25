"""snapshot.py <machine.json> <folder>: starts a machine, follows its steps and saves it.

This uses the normal QEMU, but without help from the processor, so that it is the same
PC as the one in the page. Writes <folder>/state and <folder>/screen.png. A step that
takes too long stops the build, and leaves the screen in screen.png too.

Steps: {"pixel": [x, y, "rrggbb"]}   wait until the screen has this color there
       {"still": [seconds, x, y, width, height]}   wait until nothing moved there for so long
       {"click": [x, y]}  {"type": "text"}  {"keys": ["alt", "w"]}  {"wait": seconds}
       {"hear": "text"}              wait until the serial port says this
       {"run": "command"}            in the shell on the serial port, must succeed
"""
import json, os, socket, subprocess, sys, tempfile, time

machine, out = json.load(open(sys.argv[1])), os.path.abspath(sys.argv[2])
os.makedirs(out, exist_ok=True)
work = tempfile.mkdtemp()
started = time.time()
qemu = subprocess.Popen(
    [machine["qemu"], "-accel", "tcg,thread=single", "-display", "none", "-audiodev", "none,id=sound", *machine["args"], *machine["boot"],
     "-drive", f"id=disk,file={machine['disk']},format=raw,if=none,read-only=on",
     "-chardev", f"socket,id=serial,path={work}/serial,server=on,wait=off", "-qmp", f"unix:{work}/qmp,server=on,wait=off"])


def connect(name):
    s = socket.socket(socket.AF_UNIX)
    for _ in range(100):
        try:
            s.connect(f"{work}/{name}")
            return s
        except OSError:
            time.sleep(0.1)
    sys.exit(f"no {name}")


control = connect("qmp").makefile("rw")
serial = connect("serial")


def do(command, **arguments):
    control.write(json.dumps({"execute": command, "arguments": arguments}) + "\n")
    control.flush()
    while True:
        answer = json.loads(control.readline())
        if "error" in answer:
            sys.exit(f"{command}: {answer['error']['desc']}")
        if "return" in answer:
            return answer["return"]


def screen():
    do("screendump", filename=f"{work}/screen.ppm")
    data = open(f"{work}/screen.ppm", "rb").read()
    width, height = map(int, data.split(b"\n", 2)[1].split())
    return width, height, data[-width * height * 3:]


def fail(why):
    do("screendump", filename=f"{out}/screen.png", format="png")
    qemu.kill()
    sys.exit(f"{why} after {time.time() - started:.0f} s, see screen.png")


def until(check, what, within):
    end = time.time() + within
    while not check():
        if time.time() > end:
            fail(f"waited {within} s for {what}")
        time.sleep(0.2)


def pixel(x, y, color):
    width, height, data = screen()
    return x < width and y < height and data[(y * width + x) * 3:][:3].hex() == color


def still(where, within):
    seconds, x, y, w, h = where
    before, since = None, time.time()
    end = since + within
    while time.time() - since < seconds:
        width, height, data = screen()
        now = [data[(row * width + x) * 3:][:w * 3] for row in range(y, min(y + h, height))]
        if now != before:
            before, since = now, time.time()
        if time.time() > end:
            fail(f"waited {within} s for a still screen")
        time.sleep(0.3)


def click(x, y):
    width, height, _ = screen()
    do("input-send-event", events=[{"type": "abs", "data": {"axis": a, "value": v * 32767 // m}} for a, v, m in (("x", x, width), ("y", y, height))])
    time.sleep(0.5)
    for down in (True, False):
        do("input-send-event", events=[{"type": "btn", "data": {"button": "left", "down": down}}])
        time.sleep(0.15)


names = {" ": "spc", "\n": "ret", "-": "minus", "=": "equal", "[": "bracket_left", "]": "bracket_right", ";": "semicolon", "'": "apostrophe",
         "`": "grave_accent", "\\": "backslash", ",": "comma", ".": "dot", "/": "slash"}
shifted = dict(zip('!@#$%^&*()_+{}:"~|<>?', "1234567890-=[];'`\\,./"))


def write(text):
    for c in text:
        shift = c.isupper() or c in shifted
        c = shifted.get(c, c.lower())
        do("send-key", keys=[{"type": "qcode", "data": k} for k in (["shift"] if shift else []) + [names.get(c, c)]], **{"hold-time": 30})
        time.sleep(0.06)


def hear(text, within):
    serial.settimeout(within)
    heard = b""
    while text.encode() not in heard:
        try:
            heard += serial.recv(4096)
        except TimeoutError:
            print(heard.decode(errors="replace")[-3000:])
            fail(f"never heard '{text}'")


def run(command, within):
    """The end is written in two parts, so that it isn't mistaken for the command itself."""
    serial.settimeout(within)
    serial.sendall(f"( {command} ) < /dev/null\necho D''ONE $?\n".encode())
    heard = b""
    while b"DONE " not in heard or b"\n" not in heard[heard.index(b"DONE "):]:
        try:
            heard += serial.recv(4096)
        except TimeoutError:
            print(heard.decode(errors="replace")[-3000:])
            fail(f"no end of '{command}'")
    before, _, code = heard.partition(b"DONE ")
    print("   ", before.decode(errors="replace").strip()[-3000:].replace("\n", "\n    "))
    if code.split()[0] != b"0":
        fail(f"'{command}' failed")


do_step = {"pixel": lambda v, w: until(lambda: pixel(*v), f"the color {v[2]} at {v[0]}, {v[1]}", w), "still": still, "click": lambda v, w: click(*v),
           "type": lambda v, w: write(v), "hear": hear,
           "keys": lambda v, w: do("send-key", keys=[{"type": "qcode", "data": k} for k in v]), "wait": lambda v, w: time.sleep(v), "run": run}
control.readline()
do("qmp_capabilities")
for step in machine["steps"]:
    within = step.pop("within", 120)
    (name, value), = step.items()
    do_step[name](value, within)
    print(f"[{time.time() - started:.0f} s] {name} {value}", flush=True)

do("screendump", filename=f"{out}/screen.png", format="png")
do("migrate", uri=f"file:{out}/state")
until(lambda: do("query-migrate").get("status") in ("completed", "failed"), "the end of saving", 300)
if do("query-migrate")["status"] == "failed":
    fail("could not save")
do("quit")
qemu.wait()
print(f"[{time.time() - started:.0f} s] saved, {os.path.getsize(out + '/state') / 1e6:.0f} MB")
