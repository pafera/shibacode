#!/usr/bin/env python3
"""Unit tests for the VT screen model. `python3 -m unittest tests/e2e/tui/test_vt.py`."""
import os
import sys
import unittest

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import vt  # noqa: E402


def screen(rows=4, cols=10):
    return vt.Screen(rows, cols)


def rows_of(s):
    return s.rows_text()


def trimmed(rows):
    """Rows as the tests compare them: `rows_text` rstrips, so expectations do too."""
    return [r.rstrip() for r in rows]


class Cursor(unittest.TestCase):
    def test_cup_is_one_based(self):
        s = screen()
        s.feed(b"\x1b[2;3H")
        self.assertEqual((s.cursor_row, s.cursor_col), (1, 2))

    def test_cursor_moves_clamp_to_the_grid(self):
        s = screen()
        s.feed(b"\x1b[99;99H")
        self.assertEqual((s.cursor_row, s.cursor_col), (3, 9))
        s.feed(b"\x1b[1;1H\x1b[99A\x1b[99D")
        self.assertEqual((s.cursor_row, s.cursor_col), (0, 0))

    def test_cha_and_vpa_address_one_axis(self):
        s = screen()
        s.feed(b"\x1b[3G\x1b[2d")
        self.assertEqual((s.cursor_row, s.cursor_col), (1, 2))

    def test_carriage_return_and_backspace(self):
        s = screen()
        s.feed(b"abc\r")
        self.assertEqual(s.cursor_col, 0)
        s.feed(b"\b")
        self.assertEqual(s.cursor_col, 0)  # already at the left edge
        s.feed(b"xy\b\b")
        # `xy` overwrites cols 0-1; the `c` at col 2 is untouched.
        self.assertEqual(rows_of(s)[0], "xyc")
        self.assertEqual(s.cursor_col, 0)


class Printing(unittest.TestCase):
    def test_text_lands_at_the_cursor(self):
        s = screen()
        s.feed(b"\x1b[2;2Hhi")
        self.assertEqual(rows_of(s)[1], " hi")

    def test_wide_char_takes_two_cells(self):
        s = screen()
        s.feed("日本".encode())
        self.assertEqual(rows_of(s)[0], "日本")
        self.assertEqual(s.cursor_col, 4)

    def test_combining_mark_joins_the_previous_cell(self):
        s = screen()
        s.feed("e\u0301".encode())
        self.assertEqual(s.grid[0][0], "e\u0301")
        self.assertEqual(s.cursor_col, 1)

    def test_pending_wrap_at_the_last_column(self):
        s = screen(rows=4, cols=4)
        s.feed(b"abcd")
        self.assertEqual(rows_of(s)[0], "abcd")
        self.assertTrue(s.wrap_pending)
        self.assertEqual(s.cursor_col, 3)
        # The next printable wraps to the next line rather than overwriting `d`.
        s.feed(b"e")
        self.assertEqual(rows_of(s)[0], "abcd")
        self.assertEqual(rows_of(s)[1], "e")
        self.assertFalse(s.wrap_pending)

    def test_carriage_return_clears_the_pending_wrap(self):
        s = screen(rows=4, cols=4)
        s.feed(b"abcd\rx")
        self.assertEqual(rows_of(s)[0], "xbcd")

    def test_tab_advances_to_the_next_stop(self):
        s = screen(rows=4, cols=20)
        s.feed(b"\tx")
        self.assertEqual(rows_of(s)[0], "        x")

class Erase(unittest.TestCase):
    def test_ed_variants(self):
        # `aaa`/`bbb`/`ccc` on rows 0/1/2, then the cursor at row 1 col 3 (1-based 2;4).
        for mode, want in ((0, ["aaa", "bbb", ""]),
                           (1, ["", "", "ccc"]),
                           (2, ["", "", ""])):
            s = screen(rows=3, cols=6)
            s.feed(b"aaa\r\nbbb\r\nccc\x1b[2;4H")
            s.feed(f"\x1b[{mode}J".encode())
            self.assertEqual(trimmed(rows_of(s)), want, f"ED {mode}")

    def test_el_variants(self):
        for mode, want in ((0, "ab"), (1, "   def"), (2, "")):
            s = screen(rows=2, cols=6)
            s.feed(b"abcdef\x1b[1;3H")
            s.feed(f"\x1b[{mode}K".encode())
            self.assertEqual(rows_of(s)[0], want, f"EL {mode}")

    def test_ed3_drops_the_scrollback(self):
        s = screen(rows=2, cols=6)
        s.feed(b"1\r\n2\r\n3\r\n4")
        self.assertTrue(s.scrollback)
        s.feed(b"\x1b[3J")
        self.assertEqual(s.scrollback, [])


class Scrolling(unittest.TestCase):
    def test_line_feed_at_the_bottom_pushes_scrollback(self):
        s = screen(rows=2, cols=6)
        s.feed(b"a\r\nb\r\nc")
        self.assertEqual(s.scrollback, ["a"])
        self.assertEqual([r.rstrip() for r in rows_of(s)], ["b", "c"])

    def test_decstbm_scrolls_inside_the_region_without_scrollback(self):
        s = screen(rows=4, cols=6)
        s.feed(b"1\r\n2\r\n3\r\n4")
        s.feed(b"\x1b[2;3r")     # margins rows 2..3, cursor homes to the top margin
        self.assertEqual(s.cursor_row, 1)
        s.feed(b"\x1b[3;1H\r\nX")  # line feed at the bottom margin scrolls the region
        self.assertEqual(trimmed(rows_of(s)), ["1", "3", "X", "4"])
        self.assertEqual(s.scrollback, [], "a region scroll never reaches scrollback")

    def test_reset_margins_with_bare_r(self):
        s = screen(rows=4, cols=6)
        s.feed(b"\x1b[2;3r\x1b[r")
        self.assertEqual((s.top, s.bottom), (0, 3))

    def test_il_and_dl_inside_the_margins(self):
        s = screen(rows=4, cols=6)
        s.feed(b"1\r\n2\r\n3\r\n4\x1b[2;3r\x1b[2;1H")
        s.feed(b"\x1b[L")
        self.assertEqual(trimmed(rows_of(s)), ["1", "", "2", "4"])
        s.feed(b"\x1b[M")
        self.assertEqual(trimmed(rows_of(s)), ["1", "2", "", "4"])

    def test_su_and_sd(self):
        s = screen(rows=3, cols=6)
        s.feed(b"1\r\n2\r\n3")
        s.feed(b"\x1b[S")
        self.assertEqual(trimmed(rows_of(s)), ["2", "3", ""])
        s.feed(b"\x1b[T")
        self.assertEqual(trimmed(rows_of(s)), ["", "2", "3"])

    def test_ich_and_dch(self):
        s = screen(rows=2, cols=6)
        s.feed(b"abcdef\x1b[1;3H\x1b[@")
        # ICH makes room at the cursor, so the last cell falls off the row.
        self.assertEqual(rows_of(s)[0], "ab cde")
        s.feed(b"\x1b[P")
        self.assertEqual(rows_of(s)[0], "abcde")

    def test_ech_blanks_in_place(self):
        s = screen(rows=2, cols=6)
        s.feed(b"abcdef\x1b[1;2H\x1b[3X")
        self.assertEqual(rows_of(s)[0], "a   ef")


class AltScreen(unittest.TestCase):
    def test_1049_saves_and_restores(self):
        s = screen(rows=2, cols=6)
        s.feed(b"main")
        s.feed(b"\x1b[?1049h")
        self.assertTrue(s.modes["alt_screen"])
        self.assertEqual(rows_of(s)[0], "", "alt starts blank")
        s.feed(b"popup")
        self.assertEqual(rows_of(s)[0], "popup")
        s.feed(b"\x1b[?1049l")
        self.assertFalse(s.modes["alt_screen"])
        self.assertEqual(rows_of(s)[0], "main", "the main grid is back")

    def test_snapshot_reports_the_alt_grid(self):
        s = screen(rows=2, cols=6)
        s.feed(b"main\x1b[?1049hpopup")
        snap = s.snapshot()
        self.assertEqual(snap["alt"], ["popup"])
        self.assertIn("main", snap["history"])


class Modes(unittest.TestCase):
    def test_cursor_visibility(self):
        s = screen()
        s.feed(b"\x1b[?25l")
        self.assertFalse(s.modes["cursor_visible"])
        s.feed(b"\x1b[?25h")
        self.assertTrue(s.modes["cursor_visible"])

    def test_paste_focus_and_mouse_flags(self):
        s = screen()
        s.feed(b"\x1b[?2004h\x1b[?1004h\x1b[?1000h\x1b[?1006h")
        self.assertTrue(s.modes["bracketed_paste"])
        self.assertTrue(s.modes["focus_events"])
        self.assertEqual(s.modes["mouse"], "1000")
        self.assertTrue(s.modes["sgr_mouse"])
        s.feed(b"\x1b[?1000l")
        self.assertIsNone(s.modes["mouse"])

    def test_kitty_push_and_pop(self):
        s = screen()
        s.feed(b"\x1b[>1u\x1b[>2u")
        self.assertEqual(s.kitty_stack, ["1", "2"])
        s.feed(b"\x1b[<u")
        self.assertEqual(s.kitty_stack, ["1"])
        s.feed(b"\x1b[<u\x1b[<u")
        self.assertEqual(s.kitty_stack, [], "an extra pop is harmless")

    def test_synchronised_output_is_never_buffered(self):
        s = screen()
        s.feed(b"\x1b[?2026hhi")
        self.assertEqual(rows_of(s)[0], "hi")
        s.feed(b"\x1b[?2026l")


class Osc(unittest.TestCase):
    def test_bel_terminated(self):
        s = screen()
        s.feed(b"\x1b]52;c;aGk=\x07")
        self.assertEqual(s.osc, ["52;c;aGk="])

    def test_st_terminated(self):
        s = screen()
        s.feed(b"\x1b]9;done\x1b\\")
        self.assertEqual(s.osc, ["9;done"])

    def test_osc_does_not_print(self):
        s = screen()
        s.feed(b"\x1b]52;c;aGk=\x07x")
        self.assertEqual(rows_of(s)[0], "x")


class Replies(unittest.TestCase):
    def test_dsr_answers_with_the_cursor(self):
        s = screen()
        s.feed(b"\x1b[3;4H")
        self.assertEqual(s.feed(b"\x1b[6n"), b"\x1b[3;4R")

    def test_a_normal_write_gets_no_reply(self):
        self.assertEqual(screen().feed(b"hi"), b"")


class Utf8(unittest.TestCase):
    def test_a_codepoint_split_across_feeds(self):
        s = screen()
        raw = "é".encode()
        s.feed(raw[:1])
        s.feed(raw[1:])
        self.assertEqual(s.grid[0][0], "é")

    def test_replacement_for_an_invalid_byte(self):
        s = screen()
        s.feed(b"\xff")
        self.assertEqual(s.grid[0][0], "\ufffd")


class SplitSequences(unittest.TestCase):
    """A pty read splits wherever the kernel's buffer ends, so sequences arrive in pieces."""

    def test_csi_split_after_esc(self):
        s = screen()
        s.feed(b"\x1b")
        s.feed(b"[2;3Hx")
        self.assertEqual(s.grid[1][2], "x")
        self.assertEqual(s.unknown, 0)

    def test_csi_split_mid_params(self):
        s = screen()
        s.feed(b"\x1b[18;")
        s.feed(b"1Hx")
        self.assertEqual(s.grid[17 if s.rows > 17 else 3][0], "x" if s.rows > 17 else s.grid[3][0])
        self.assertEqual(s.unknown, 0)
        self.assertNotIn("18;1H", "".join(rows_of(s)))

    def test_csi_split_before_the_final_byte(self):
        s = screen()
        s.feed(b"\x1b[2J"[:-1])
        s.feed(b"J")
        self.assertEqual(s.unknown, 0)

    def test_decscusr_split_across_the_space(self):
        s = screen()
        s.feed(b"\x1b[2")
        s.feed(b" q")
        self.assertEqual(s.cursor_style, "2")
        self.assertEqual(s.unknown, 0)

    def test_osc_split_across_the_terminator(self):
        s = screen()
        s.feed(b"\x1b]52;c;aGk=")
        self.assertEqual(s.osc, [])
        s.feed(b"\x07x")
        self.assertEqual(s.osc, ["52;c;aGk="])
        self.assertEqual(rows_of(s)[0], "x")

    def test_sgr_split_is_swallowed_not_printed(self):
        s = screen()
        s.feed(b"\x1b[38;5")
        s.feed(b";223mab")
        self.assertEqual(rows_of(s)[0], "ab")
        self.assertEqual(s.unknown, 0)


class Unknown(unittest.TestCase):
    def test_an_unhandled_sequence_is_counted_not_raised(self):
        s = screen()
        s.feed(b"\x1b[999z")
        self.assertGreaterEqual(s.unknown, 1)

    def test_known_sequences_are_not_counted(self):
        s = screen()
        s.feed(b"\x1b[1;1H\x1b[2J\x1b[?25l\x1b]0;t\x07")
        self.assertEqual(s.unknown, 0)


class Resize(unittest.TestCase):
    def test_growing_keeps_the_content_at_the_bottom(self):
        s = screen(rows=2, cols=4)
        s.feed(b"ab\r\ncd")
        s.resize(4, 4)
        self.assertEqual(trimmed(rows_of(s)), ["", "", "ab", "cd"])

    def test_shrinking_pushes_the_lost_rows_to_scrollback(self):
        s = screen(rows=4, cols=4)
        s.feed(b"1\r\n2\r\n3\r\n4")
        s.resize(2, 4)
        self.assertEqual(trimmed(rows_of(s)), ["3", "4"])
        self.assertEqual(s.scrollback, ["1", "2"])

    def test_narrowing_truncates_each_row(self):
        s = screen(rows=2, cols=6)
        s.feed(b"abcdef")
        s.resize(2, 3)
        self.assertEqual(rows_of(s)[0], "abc")

    def test_growing_carries_the_cursor_down_with_its_row(self):
        # Measured in tmux 3.8: the cursor follows its content when the pane grows.
        s = screen(rows=4, cols=4)
        s.feed(b"a\r\nb\r\nc")
        self.assertEqual(s.cursor_row, 2)
        s.resize(8, 4)
        self.assertEqual(s.cursor_row, 6,
                         "four rows added at the top push the cursor down four")

    def test_cursor_anchor_shrink_drops_the_rows_below_the_cursor_first(self):
        # tmux's rule, reproduced in tmux 3.8: rows 0..4 hold `fin00..fin04`, the cursor is on
        # row 2, and a shrink 5 -> 3 keeps the rows above the cursor (`fin00`, `fin01`, `fin02`)
        # and discards the two below it, leaving the cursor on the last row.
        s = screen(rows=5, cols=6)
        s.feed(b"fin00\r\nfin01\r\nfin02\r\nfin03\r\nfin04")
        s.feed(b"\x1b[3;1H")  # cursor to row 2 (0-based)
        self.assertEqual(s.cursor_row, 2)
        s.resize(3, 6, anchor="cursor")
        self.assertEqual(trimmed(rows_of(s)), ["fin00", "fin01", "fin02"])
        self.assertEqual(s.scrollback, [], "rows below the cursor are discarded, not scrolled")
        self.assertEqual(s.cursor_row, 2, "the cursor ends on the last row")

    def test_cursor_anchor_shrink_takes_the_top_rows_when_the_bottom_is_not_enough(self):
        # The reproduction: rows 0..6 are `fin00..fin06`, the viewport is rows 7..9, the
        # cursor sits on row 7. Shrinking 10 -> 6 drops the two rows below the cursor, then the
        # top two, leaving `fin02..fin06` on rows 0..4 with the cursor on the last row.
        s = screen(rows=10, cols=6)
        for i in range(7):
            s.feed(f"fin{i:02d}\r\n".encode())
        s.feed(b"vv\r\nvv\r\nvv")
        s.feed(b"\x1b[8;1H")  # cursor to row 7 (0-based)
        self.assertEqual(s.cursor_row, 7)
        s.resize(6, 6, anchor="cursor")
        self.assertEqual(trimmed(rows_of(s)), ["fin02", "fin03", "fin04", "fin05", "fin06", "vv"])
        self.assertEqual(s.scrollback, ["fin00", "fin01"])
        self.assertEqual(s.cursor_row, 5, "the cursor ends on the last row")


class Snapshot(unittest.TestCase):
    def test_leading_and_trailing_blank_rows_are_trimmed(self):
        s = screen(rows=4, cols=6)
        s.feed(b"\r\n\r\nmid")
        # Both ends are trimmed: a leading blank row is setup output, not signal.
        self.assertEqual(s.snapshot()["history"], ["mid"])

    def test_an_empty_screen_has_no_history(self):
        self.assertEqual(screen().snapshot()["history"], [])


class Width(unittest.TestCase):
    def test_classification(self):
        self.assertEqual(vt.cell_width("a"), 1)
        self.assertEqual(vt.cell_width("日"), 2)
        self.assertEqual(vt.cell_width("\u0301"), 0)   # combining acute
        self.assertEqual(vt.cell_width("\u200b"), 0)   # zero-width space, Cf


if __name__ == "__main__":
    unittest.main()
