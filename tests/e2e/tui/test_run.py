#!/usr/bin/env python3
"""Unit tests for run.py's failed-list persistence. `python3 -m unittest tests/e2e/tui/test_run.py`."""
import os
import sys
import tempfile
import unittest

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
