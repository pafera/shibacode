# Sourced: sets and exports PYTHON, the interpreter every script uses. An already-set PYTHON is
# kept if it runs; otherwise `python3`, else `python` (on Windows `python3` is often the Microsoft
# Store stub, which fails). Probes read /dev/null so they cannot swallow the caller's stdin.
if [ -n "${PYTHON:-}" ] && ! "$PYTHON" -c 'import sys' </dev/null >/dev/null 2>&1; then PYTHON=; fi
if [ -z "${PYTHON:-}" ]; then
  for _py in python3 python; do
    if "$_py" -c 'import sys' </dev/null >/dev/null 2>&1; then PYTHON=$_py; break; fi
  done
  unset _py
fi
if [ -z "${PYTHON:-}" ]; then echo "no working python3 or python on PATH (set PYTHON)" >&2; exit 1; fi
export PYTHON
