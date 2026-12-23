# The Windows driver for the TUI input-reader test: what the old `/bin/sh` driver did
# (`sleep 0.4; printf 'a'; sleep 0.3; printf ESC; sleep 1.2`), on a host with no sh.
#
# Run under a pty by the test: the bytes it prints are the "typed" input the reader
# must report. Written through the raw fd so nothing is buffered until exit -- a
# pipe-backed pty on Windows is not a console stream, so stdout's own buffering
# would otherwise hold every byte.
import os
import sys
import time


def main():
    fd = sys.stdout.fileno()

    def emit(text):
        os.write(fd, text.encode())

    time.sleep(0.4)
    emit('a')
    time.sleep(0.3)
    emit('\033')
    time.sleep(1.2)


if __name__ == '__main__':
    main()
