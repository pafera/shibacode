#!/usr/bin/env python3
"""Unit tests for run.py's failed list, first paint and pty. `python3 -m unittest tests/e2e/tui/test_run.py`."""
import os
import select
import sys
import tempfile
import time
import unittest
import unittest.mock

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import run  # noqa: E402


class FailedList(unittest.TestCase):
    def test_roundtrip_sorted(self):
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, "sub", "failed.json")
            run.save_failed(["b/2", "a/1"], p)
            self.assertEqual(run.load_failed(p), ["a/1", "b/2"])

    def test_empty_list_is_a_record(self):
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, "failed.json")
            run.save_failed([], p)
            self.assertEqual(run.load_failed(p), [])

    def test_missing_or_corrupt_is_none(self):
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, "failed.json")
            self.assertIsNone(run.load_failed(p))
            open(p, "w").write("{not json")
            self.assertIsNone(run.load_failed(p))


class FirstPaint(unittest.TestCase):
    """`wait_first_paint`: the marker ends the wait, and the bytes still reach the screen."""

    def test_returns_once_the_marker_arrives(self):
        # Split mid-marker: a pty read lands wherever the kernel buffer ends.
        p = FakePty([b"\x1b[?20", b"04h", b"later"])
        screen = FakeScreen()
        self.assertTrue(run.wait_first_paint(p, screen, 5.0))
        self.assertEqual(screen.seen, b"\x1b[?2004h")

    def test_marker_early_in_a_large_chunk(self):
        # The first read is a whole paint (kilobytes); the marker is its first 8 bytes.
        p = FakePty([b"\x1b[?2004h" + b"\n" * 4096])
        self.assertTrue(run.wait_first_paint(p, FakeScreen(), 5.0))

    def test_times_out_without_the_marker(self):
        p = FakePty([b"\x1b[?1004h"], eof=False)  # focus reporting, not bracketed paste
        screen = FakeScreen()
        self.assertFalse(run.wait_first_paint(p, screen, 0.1))
        self.assertEqual(screen.seen, b"\x1b[?1004h")

    def test_eof_ends_the_wait(self):
        # The process exited before painting (`errors/dead_server_first_run`): no keys are left to
        # send, so the wait ends rather than burning the timeout.
        p = FakePty([b"starting"], eof=True)
        self.assertTrue(run.wait_first_paint(p, FakeScreen(), 5.0))


@unittest.skipIf(sys.platform == "win32", "needs a Unix pty")
class LastOutput(unittest.TestCase):
    def test_a_stalled_reader_still_gets_the_last_line(self):
        # Not `/bin/sh`: it waits for its output to be read, most programs do not.
        code = "import os; os.write(1, b'LAST'); os._exit(7)"
        p = run.Pty([sys.executable, "-I", "-c", code], dict(os.environ), "/", (24, 80))
        try:
            time.sleep(2)
            self.assertEqual(p.wait(10), 7)
            self.assertIn(b"LAST", p.read(1))
        finally:
            p.close()

    def test_a_signal_reaches_the_program(self):
        p = run.Pty(["/bin/sleep", "30"], dict(os.environ), "/", (24, 80))
        try:
            p.signal("KILL")
            self.assertEqual(p.wait(10), -9)
        finally:
            p.close()

    def test_an_exited_program_gets_no_signal(self):
        p = run.Pty(["/usr/bin/true"], dict(os.environ), "/", (24, 80))
        try:
            self.assertTrue(select.select([p.report], [], [], 10)[0])
            with unittest.mock.patch.object(run.os, "kill") as kill:
                p.signal("KILL")
            kill.assert_not_called()
            self.assertEqual(p.wait(10), 0)
        finally:
            p.close()

    def test_close_leaves_no_zombie(self):
        p = run.Pty(["/bin/sleep", "30"], dict(os.environ), "/", (24, 80))
        p.signal("KILL")
        p.close()
        with self.assertRaises(ChildProcessError):
            os.waitpid(p.leader, os.WNOHANG)


class FreeRows(unittest.TestCase):
    def test_only_the_rows_above_the_input_may_vary(self):
        want = {"history": ["▌ one", "", "▌ two", "", "", "key:", "", "  STATUS"]}
        for rows, same in [
            (["▌ one", "", "▌ two", "", "key:", "", "  STATUS"], True),
            (["▌ one", "", "", "▌ two", "", "", "key:", "", "  STATUS"], False),
            (["▌ one", "▌ two", "", "", "key:", "", "  STATUS"], False),
            (["▌ one", "", "▌ two", "key:", "", "  STATUS"], False),
            (["▌ one", "", "▌ two", "", "", "key:", "  STATUS"], False),
        ]:
            self.assertEqual(run.diff_area(want, {"history": rows}, "history") is None, same, rows)
        full = ["▌ one", "▌ two"]
        self.assertEqual(run.without_gap(full), full)


class FakePty:
    """A pty stand-in: hands out `chunks` in order, then nothing (or EOF)."""

    def __init__(self, chunks, eof=True):
        self.chunks = list(chunks)
        self.eof = False
        self.eof_after = eof
        self.written = b""

    def read(self, timeout):
        if self.chunks:
            return self.chunks.pop(0)
        if self.eof_after:
            self.eof = True
        return b""

    def write(self, data):
        self.written += data


class FakeScreen:
    """Records what `feed` was given; no DSR reply."""

    def __init__(self):
        self.seen = b""

    def feed(self, data):
        self.seen += data
        return b""


if __name__ == "__main__":
    unittest.main()
