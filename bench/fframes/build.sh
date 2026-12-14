#!/bin/sh
# Builds the FFrames bench binary into bench/fframes/bin and deletes the Cargo target folder
# (about 4.5 GB). FFrames' prebuilt FFmpeg wants a newer libx264 than Homebrew's, so FFmpeg
# is built from source against Homebrew's x264 (brew install x264). A two-line pkg-config is
# put on PATH when there is none.
set -e
cd "$(dirname "$0")"
if ! command -v pkg-config >/dev/null 2>&1; then
  shim=$(mktemp -d)
  cat > "$shim/pkg-config" <<'SH'
#!/bin/sh
out=""; for a in "$@"; do case "$a" in --cflags) out="$out -I/opt/homebrew/include";; --libs) out="$out -L/opt/homebrew/lib -lx264";; --*|x264*) ;; *) exit 1;; esac; done
[ -n "$out" ] && echo $out; exit 0
SH
  chmod +x "$shim/pkg-config"
  PATH="$shim:$PATH"
fi
FFMPEG_FORCE_BUILD=1 cargo build --release
mkdir -p bin
cp target/release/bench-fframes bin/
rm -rf target
