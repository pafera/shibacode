"""Key names -> the bytes a legacy xterm sends.

The TUI turns on kitty's `DISAMBIGUATE_ESCAPE_CODES`, but the harness is not a kitty terminal:
both decoders accept the legacy xterm spellings, so the scenarios send those and stay readable.
Ctrl is `& 0x1f`, Alt is an `ESC` prefix.

`Esc` alone needs a gap after it (the runner adds one), or the decoder merges it into the next
byte's sequence.
"""

CTRL = {
    "Ctrl+A": b"\x01", "Ctrl+B": b"\x02", "Ctrl+C": b"\x03", "Ctrl+D": b"\x04",
    "Ctrl+E": b"\x05", "Ctrl+F": b"\x06", "Ctrl+G": b"\x07", "Ctrl+H": b"\x08",
    "Ctrl+I": b"\x09", "Ctrl+J": b"\x0a", "Ctrl+K": b"\x0b", "Ctrl+L": b"\x0c",
    "Ctrl+M": b"\x0d", "Ctrl+N": b"\x0e", "Ctrl+O": b"\x0f", "Ctrl+P": b"\x10",
    "Ctrl+Q": b"\x11", "Ctrl+R": b"\x12", "Ctrl+S": b"\x13", "Ctrl+T": b"\x14",
    "Ctrl+U": b"\x15", "Ctrl+V": b"\x16", "Ctrl+W": b"\x17", "Ctrl+X": b"\x18",
    "Ctrl+Y": b"\x19", "Ctrl+Z": b"\x1a",
}

NAMED = {
    "Enter": b"\r",
    "Tab": b"\t",
    "BackTab": b"\x1b[Z",
    "Backspace": b"\x7f",
    "Esc": b"\x1b",
    "Space": b" ",
    "Up": b"\x1b[A",
    "Down": b"\x1b[B",
    "Right": b"\x1b[C",
    "Left": b"\x1b[D",
    "Home": b"\x1b[H",
    "End": b"\x1b[F",
    "PageUp": b"\x1b[5~",
    "PageDown": b"\x1b[6~",
    "Insert": b"\x1b[2~",
    "Delete": b"\x1b[3~",
}

# xterm's F1-F4 are SS3, F5 on are CSI.
for _n, _b in {
    "F1": b"\x1bOP", "F2": b"\x1bOQ", "F3": b"\x1bOR", "F4": b"\x1bOS",
    "F5": b"\x1b[15~", "F6": b"\x1b[17~", "F7": b"\x1b[18~", "F8": b"\x1b[19~",
    "F9": b"\x1b[20~", "F10": b"\x1b[21~", "F11": b"\x1b[23~", "F12": b"\x1b[24~",
}.items():
    NAMED[_n] = _b

# A scenario may name a modified arrow; xterm's modifier parameter is 1 + (shift 1, alt 2, ctrl 4).
_MOD = {"Shift": 1, "Alt": 2, "Ctrl": 4}
_ARROWS = {"Up": "A", "Down": "B", "Right": "C", "Left": "D", "Home": "H", "End": "F"}


def key_bytes(name: str) -> bytes:
    """The bytes for a key name; raises `KeyError` for a name this table does not know."""
    if name in CTRL:
        return CTRL[name]
    if name in NAMED:
        return NAMED[name]
    parts = name.split("+")
    if len(parts) == 2 and parts[0] in _MOD:
        mod, base = _MOD[parts[0]], parts[1]
        if base in _ARROWS:
            return f"\x1b[1;{mod + 1}{_ARROWS[base]}".encode()
        if base in NAMED:
            return b"\x1b" + NAMED[base]  # Alt+<key>: an ESC prefix
        if len(base) == 1:
            # `Alt+P` is the ESC prefix on a printable byte, which is how xterm sends meta.
            return b"\x1b" + base.encode()
    if len(name) == 1:
        return name.encode()
    raise KeyError(f"unknown key name {name!r}")


def is_esc_alone(name: str) -> bool:
    """`Esc` needs a gap before whatever follows, or the decoder merges the two."""
    return name == "Esc"


# SGR mouse: `CSI < Cb ; Cx ; Cy M` (press) / `m` (release). Cb 64 = wheel up, 65 = wheel down.
MOUSE = {
    "wheel_up": b"\x1b[<64;1;1M",
    "wheel_down": b"\x1b[<65;1;1M",
    "left_click": b"\x1b[<0;1;1M\x1b[<0;1;1m",
}

FOCUS = {"in": b"\x1b[I", "out": b"\x1b[O"}
