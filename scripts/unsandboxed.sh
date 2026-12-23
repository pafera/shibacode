# Sourced by the gate scripts that run `shibac check/test/build`: on Git Bash there is no sandbox
# backend (no sandbox-exec, no bwrap), so build scripts fail with E1014 unless SHIBAC_FLAGS carries
# --allow-unsandboxed-build. Adds it there when missing. SHIBAC_AUTO_UNSANDBOXED=0 opts out.
if [ "${SHIBAC_AUTO_UNSANDBOXED:-1}" != 0 ]; then
  case $(uname -s 2>/dev/null) in
    MINGW* | MSYS* | CYGWIN*)
      case " ${SHIBAC_FLAGS:-} " in
        *" --allow-unsandboxed-build "*) ;;
        *) SHIBAC_FLAGS="${SHIBAC_FLAGS:-} --allow-unsandboxed-build" ;;
      esac
      ;;
  esac
fi
