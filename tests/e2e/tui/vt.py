"""A VT100/xterm screen model: enough of the escape-sequence vocabulary for a TUI to be compared.

Feeds raw pty bytes in and keeps the state a terminal would show — the main grid plus
scrollback, the alternate grid, the cursor, the scroll region, the modes the TUI turns on and
the OSC strings it emits. `snapshot()` returns that state so the runner can diff two runs.

Deliberately not a complete emulator: unknown sequences are consumed and counted in
`self.unknown`, never raised. A sequence the TUI actually sends but this model mishandles shows
up as a snapshot diff, which is the failure the harness exists to report.

Width rules follow what the TUI's own layout assumes: East Asian W/F are two cells, combining
marks (Mn/Me/Cf) join the previous cell, everything else is one.
"""
import codecs
import re
import unicodedata

# `CSI` parameter bytes, an optional space intermediate (`DECSCUSR` is `CSI Ps SP q`), and the
# final byte; plus the OSC body up to BEL or ST.
CSI = re.compile(rb"\x1b\[([0-9;?<>=]*)( ?)([@-~])")
OSC = re.compile(rb"\x1b\]([^\x07\x1b]*)(?:\x07|\x1b\\)")
# `ESC` plus one intermediate-ish byte: `7`, `8`, `D`, `M`, `E`, `(B`, `#8`, ...
ESC_SIMPLE = re.compile(rb"\x1b([0-9A-Za-z()#][0-9A-Za-z()#]?)")

# Spinner glyphs the TUI animates; masked to `*` before compare.
SPINNERS = "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏"


def cell_width(ch: str) -> int:
    """Columns `ch` occupies: 2 for wide/fullwidth, 0 for a combining mark, else 1."""
    if unicodedata.combining(ch) or unicodedata.category(ch) in ("Mn", "Me", "Cf"):
        return 0
    if unicodedata.east_asian_width(ch) in ("W", "F"):
        return 2
    return 1


CSI_PARAMS = re.compile(r"[0-9;?<>=]*")
ST = "\x1b\\"


def _incomplete(tail: str) -> bool:
    """Whether `tail` (which starts with ESC) is a prefix of a longer sequence.

    A pty read splits wherever the kernel's buffer ends, so an escape sequence routinely arrives
    in two pieces. Without this check the first piece's ESC is dropped as unknown and the second
    piece prints its parameters as text — a `CSI 18;1 H` becoming the literal `[18;1H` on screen.
    """
    if len(tail) == 1:
        return True  # a bare ESC: whatever follows has not arrived yet
    second = tail[1]
    if second == "[":
        body = tail[2:]
        params = CSI_PARAMS.match(body).group(0)
        rest = body[len(params):]
        if not rest:
            return True  # no final byte yet
        if rest[0] == " ":
            return len(rest) == 1  # the space intermediate arrived, the final byte did not
        return False
    if second == "]":
        return "\x07" not in tail and ST not in tail
    if second in "()#":
        return len(tail) == 2  # these take exactly one more byte
    return False  # `ESC 7`, `ESC 8`, `ESC D`, `ESC M`, `ESC E` are complete as they stand


class Screen:
    """A terminal's visible state, fed bytes."""

    def __init__(self, rows: int, cols: int):
        self.rows = rows
        self.cols = cols
        self._blank_grid()
        self.scrollback = []
        self.alt = None            # the saved main grid while `?1049` is on
        self.cursor_row = 0
        self.cursor_col = 0
        self.saved_cursor = (0, 0)
        self.wrap_pending = False
        self.top = 0
        self.bottom = rows - 1
        self.modes = {
            "cursor_visible": True,
            "alt_screen": False,
            "bracketed_paste": False,
            "focus_events": False,
            "mouse": None,
            "sgr_mouse": False,
        }
        self.kitty_stack = []
        self.cursor_style = None
        self.osc = []
        self.unknown = 0
        self._decoder = codecs.getincrementaldecoder("utf-8")("replace")
        # An escape sequence can arrive split across two reads. Holding the tail here is the
        # difference between parsing `ESC[18;1H` and printing `[18;1H` as text: the ESC lands in
        # one read, the parameters in the next.
        self._pending = ""

    # -- grid ------------------------------------------------------------------
    def _blank_grid(self):
        self.grid = [[" "] * self.cols for _ in range(self.rows)]

    def _blank_row(self):
        return [" "] * self.cols

    def _scroll_up(self, n=1):
        """Scroll the region up: the top row leaves (to scrollback only when it is the whole
        screen and we are on the main grid), rows below move up, the bottom row blanks."""
        for _ in range(max(0, n)):
            if self.top == 0 and self.bottom == self.rows - 1 and self.alt is None:
                self.scrollback.append(self._row_text(self.grid[0]))
            del self.grid[self.top]
            self.grid.insert(self.bottom, self._blank_row())

    def _scroll_down(self, n=1):
        for _ in range(max(0, n)):
            del self.grid[self.bottom]
            self.grid.insert(self.top, self._blank_row())

    def _row_text(self, row):
        return "".join(row).rstrip()

    # -- cursor ----------------------------------------------------------------
    def _clamp(self):
        self.cursor_row = max(0, min(self.rows - 1, self.cursor_row))
        self.cursor_col = max(0, min(self.cols - 1, self.cursor_col))

    def _linefeed(self):
        if self.cursor_row == self.bottom:
            self._scroll_up()
        elif self.cursor_row < self.rows - 1:
            self.cursor_row += 1

    def _reverse_index(self):
        if self.cursor_row == self.top:
            self._scroll_down()
        elif self.cursor_row > 0:
            self.cursor_row -= 1

    # -- printing --------------------------------------------------------------
    def _put(self, ch: str):
        w = cell_width(ch)
        if w == 0:
            # A combining mark joins the cell to the left, wherever the cursor is.
            c = self.cursor_col - 1 if self.cursor_col else 0
            self.grid[self.cursor_row][c] += ch
            return
        if self.wrap_pending:
            self.cursor_col = 0
            self._linefeed()
            self.wrap_pending = False
        if self.cursor_col + w > self.cols:
            self.cursor_col = 0
            self._linefeed()
        self.grid[self.cursor_row][self.cursor_col] = ch
        if w == 2:
            self.grid[self.cursor_row][self.cursor_col + 1] = ""
        self.cursor_col += w
        if self.cursor_col >= self.cols:
            self.cursor_col = self.cols - 1
            self.wrap_pending = True

    # -- input -----------------------------------------------------------------
    def feed(self, data: bytes) -> bytes:
        """Consume `data`, returning the bytes to write back (a DSR reply)."""
        replies = bytearray()
        text = self._pending + self._decoder.decode(data)
        self._pending = ""
        i = 0
        while i < len(text):
            ch = text[i]
            if ch == "\x1b":
                if _incomplete(text[i:]):
                    self._pending = text[i:]
                    break
                n, rep = self._escape(text, i)
                if n == 0:
                    self.unknown += 1
                    i += 1
                    continue
                replies += rep
                i += n
                continue
            if ch == "\r":
                self.cursor_col = 0
                self.wrap_pending = False
            elif ch == "\n":
                self._linefeed()
                self.wrap_pending = False
            elif ch == "\b":
                if self.wrap_pending:
                    self.wrap_pending = False
                elif self.cursor_col > 0:
                    self.cursor_col -= 1
            elif ch == "\t":
                self.cursor_col = min(self.cols - 1, (self.cursor_col // 8 + 1) * 8)
                self.wrap_pending = False
            elif ch == "\x07":
                pass
            elif ord(ch) < 0x20:
                self.unknown += 1
            else:
                self._put(ch)
            i += 1
        return bytes(replies)

    def _escape(self, text, i):
        """Handle one escape sequence at `i`; `(bytes consumed, reply)`, or `(0, b"")` if unknown."""
        rest = text[i:].encode("utf-8", "replace")
        m = OSC.match(rest)
        if m:
            body = m.group(1).decode("utf-8", "replace")
            self.osc.append(body)
            if body.startswith("52;"):
                pass  # a clipboard write: recorded, nothing to reply
            return len(m.group(0)), b""
        m = CSI.match(rest)
        if m:
            params = m.group(1).decode("ascii", "replace")
            final = m.group(3).decode("ascii", "replace")
            return len(m.group(0)), self._csi(params, final)
        m = ESC_SIMPLE.match(rest)
        if m:
            self._esc_simple(m.group(1).decode("ascii", "replace"))
            return len(m.group(0)), b""
        return 0, b""

    def _esc_simple(self, body):
        if body == "7":
            self.saved_cursor = (self.cursor_row, self.cursor_col)
        elif body == "8":
            self.cursor_row, self.cursor_col = self.saved_cursor
            self._clamp()
        elif body == "D":
            self._linefeed()
        elif body == "M":
            self._reverse_index()
        elif body == "E":
            self.cursor_col = 0
            self._linefeed()
        # `(B` charset select, `#8` alignment test, `=`/`>` keypad: no visible effect here.

    @staticmethod
    def _ints(params):
        out = []
        for p in params.split(";"):
            if not p or p.startswith(("?", "<", ">", "=")):
                continue
            try:
                out.append(int(p))
            except ValueError:
                out.append(0)
        return out

    def _csi(self, params, final):
        private = params[:1] if params[:1] in "?<>=" else ""
        body = params[1:] if private else params
        n = self._ints(body)
        a = n[0] if n and n[0] else 1

        if private == "?" and final in "hl":
            self._dec_mode(body, final == "h")
            return b""
        if private == ">" and final == "u":
            self.kitty_stack.append(body)
            return b""
        if private == "<" and final == "u":
            if self.kitty_stack:
                self.kitty_stack.pop()
            return b""

        if final == "A":
            self.cursor_row -= a
            self.wrap_pending = False
        elif final == "B":
            self.cursor_row += a
            self.wrap_pending = False
        elif final == "C":
            self.cursor_col += a
            self.wrap_pending = False
        elif final == "D":
            self.cursor_col -= a
            self.wrap_pending = False
        elif final == "E":
            self.cursor_row += a
            self.cursor_col = 0
            self.wrap_pending = False
        elif final == "F":
            self.cursor_row -= a
            self.cursor_col = 0
            self.wrap_pending = False
        elif final == "G" or final == "`":
            self.cursor_col = a - 1
            self.wrap_pending = False
        elif final == "d":
            self.cursor_row = a - 1
            self.wrap_pending = False
        elif final in "Hf":
            self.cursor_row = (n[0] if n and n[0] else 1) - 1
            self.cursor_col = (n[1] if len(n) > 1 and n[1] else 1) - 1
            self.wrap_pending = False
        elif final == "J":
            self._erase_display(n[0] if n else 0)
        elif final == "K":
            self._erase_line(n[0] if n else 0)
        elif final == "L":
            self._insert_lines(a)
        elif final == "M":
            self._delete_lines(a)
        elif final == "S":
            self._scroll_up(a)
        elif final == "T":
            self._scroll_down(a)
        elif final == "X":
            for c in range(self.cursor_col, min(self.cols, self.cursor_col + a)):
                self.grid[self.cursor_row][c] = " "
        elif final == "@":
            row = self.grid[self.cursor_row]
            for _ in range(a):
                row.insert(self.cursor_col, " ")
                row.pop()
        elif final == "P":
            row = self.grid[self.cursor_row]
            for _ in range(a):
                if self.cursor_col < len(row):
                    del row[self.cursor_col]
                    row.append(" ")
        elif final == "r":
            self._set_margins(n)
        elif final == "n" and (n[0] if n else 0) == 6:
            return f"\x1b[{self.cursor_row + 1};{self.cursor_col + 1}R".encode()
        elif final == "q" and private == "":
            self.cursor_style = body.strip() or "0"
        elif final in "mhl":
            pass  # SGR, mode set/reset handled above
        else:
            self.unknown += 1
        self._clamp()
        return b""

    def _dec_mode(self, body, on):
        for p in body.split(";"):
            if p == "25":
                self.modes["cursor_visible"] = on
            elif p == "1049":
                self._set_alt(on)
            elif p == "2004":
                self.modes["bracketed_paste"] = on
            elif p == "1004":
                self.modes["focus_events"] = on
            elif p in ("1000", "1002", "1003", "1015"):
                self.modes["mouse"] = p if on else None
            elif p == "1006":
                self.modes["sgr_mouse"] = on
            # `2026` (synchronised output) is ignored on purpose: never buffer.

    def _set_alt(self, on):
        if on and self.alt is None:
            self.alt = self.grid
            self.saved_cursor = (self.cursor_row, self.cursor_col)
            self.grid = [self._blank_row() for _ in range(self.rows)]
            self.cursor_row = 0
            self.cursor_col = 0
            self.wrap_pending = False
            self.modes["alt_screen"] = True
        elif not on and self.alt is not None:
            self.grid = self.alt
            self.alt = None
            self.cursor_row, self.cursor_col = self.saved_cursor
            self._clamp()
            self.modes["alt_screen"] = False

    def _set_margins(self, n):
        top = (n[0] if n and n[0] else 1) - 1
        bottom = (n[1] if len(n) > 1 and n[1] else self.rows) - 1
        if 0 <= top < bottom < self.rows:
            self.top, self.bottom = top, bottom
        else:
            self.top, self.bottom = 0, self.rows - 1
        self.cursor_row, self.cursor_col = self.top, 0
        self.wrap_pending = False

    def _erase_display(self, mode):
        if mode == 0:
            self._erase_line(0)
            for r in range(self.cursor_row + 1, self.rows):
                self.grid[r] = self._blank_row()
        elif mode == 1:
            self._erase_line(1)
            for r in range(0, self.cursor_row):
                self.grid[r] = self._blank_row()
        elif mode == 2:
            self.grid = [self._blank_row() for _ in range(self.rows)]
        elif mode == 3:
            self.scrollback = []

    def _erase_line(self, mode):
        row = self.grid[self.cursor_row]
        if mode == 0:
            for c in range(self.cursor_col, self.cols):
                row[c] = " "
        elif mode == 1:
            for c in range(0, min(self.cols, self.cursor_col + 1)):
                row[c] = " "
        elif mode == 2:
            self.grid[self.cursor_row] = self._blank_row()

    def _insert_lines(self, n):
        if not self.top <= self.cursor_row <= self.bottom:
            return
        for _ in range(n):
            del self.grid[self.bottom]
            self.grid.insert(self.cursor_row, self._blank_row())

    def _delete_lines(self, n):
        if not self.top <= self.cursor_row <= self.bottom:
            return
        for _ in range(n):
            del self.grid[self.cursor_row]
            self.grid.insert(self.bottom, self._blank_row())

    # -- output ----------------------------------------------------------------
    def resize(self, rows: int, cols: int, anchor: str = "bottom"):
        """Resize the grid; `anchor` says which end keeps its rows on a shrink.

        `bottom` is xterm's rule: the bottom rows survive, the top ones go to scrollback (or are
        dropped on the alternate screen), and a growth inserts blank rows at the top.

        `cursor` is tmux's rule (measured in tmux 3.8): the rows *above the cursor* survive. A
        shrink first drops the rows below the cursor, then — when those are not enough — the
        top rows, so the cursor ends on the bottom row of the shorter screen. A growth still
        inserts at the top, which pushes the cursor's row down with its content.
        """
        if rows == self.rows and cols == self.cols:
            return
        for r in range(self.rows):
            row = self.grid[r]
            if cols < len(row):
                self.grid[r] = row[:cols]
            else:
                self.grid[r] = row + [" "] * (cols - len(row))
        if rows < self.rows:
            drop = self.rows - rows
            below = max(0, self.rows - 1 - self.cursor_row) if anchor == "cursor" else 0
            below = min(drop, below)
            for _ in range(below):
                # Rows below the cursor are discarded, not scrolled: a terminal cannot push
                # them into scrollback (measured in tmux 3.8 — nothing reappears).
                del self.grid[-1]
            top_drop = drop - below
            for _ in range(top_drop):
                if self.alt is None:
                    self.scrollback.append(self._row_text(self.grid[0]))
                del self.grid[0]
            # The cursor moves with its content on both anchors (measured in tmux 3.8): a
            # shrink that pulls rows off the top takes the cursor up with them.
            self.cursor_row -= top_drop
            if anchor == "cursor":
                self.cursor_row = min(self.cursor_row, rows - 1)
        elif rows > self.rows:
            added = rows - self.rows
            for _ in range(added):
                self.grid.insert(0, [" "] * cols)
            self.cursor_row += added
        self.rows, self.cols = rows, cols
        self.top, self.bottom = 0, rows - 1
        self._clamp()
        self.wrap_pending = False

    def rows_text(self, grid=None):
        g = self.grid if grid is None else grid
        return [self._row_text(r) for r in g]

    def snapshot(self) -> dict:
        """The visible state, unmasked: history, alt screen, modes, OSC strings."""
        main = self.alt if self.alt is not None else self.grid
        history = list(self.scrollback) + self.rows_text(main)
        # Leading and trailing blank rows carry no signal (setup may print blank lines), so
        # trim them.
        while history and not history[0]:
            history.pop(0)
        while history and not history[-1]:
            history.pop()
        alt = None
        if self.alt is not None:
            alt = self.rows_text(self.grid)
            while alt and not alt[0]:
                alt.pop(0)
            while alt and not alt[-1]:
                alt.pop()
        modes = dict(self.modes)
        modes["kitty_stack"] = list(self.kitty_stack)
        return {
            "history": history,
            "alt": alt,
            "modes": modes,
            "osc": list(self.osc),
            "cursor": [self.cursor_row, self.cursor_col],
            "cursor_style": self.cursor_style,
        }
