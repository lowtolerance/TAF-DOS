#!/usr/bin/env bash
# Clean bootstrap on Ubuntu 24.04 x86_64. Nothing is installed system-wide.
set -euo pipefail
export LC_ALL=C TZ=UTC SOURCE_DATE_EPOCH=1735689600
unset MAKEFLAGS MAKE WATCOM COMPILER DEBUG CFLAGS CPPFLAGS LDFLAGS
root=$(cd "$(dirname "$0")/.." && pwd)
out=$(realpath -m "${1:?Usage: bash scripts/build-freedos.sh OUTPUT_DIRECTORY}")
tmp=$(mktemp -d)
tmp=$(realpath "$tmp")
cache=$(realpath -m "${TAF_DOS_TOOL_CACHE:-$tmp}")
trap 'rm -rf "$tmp"' EXIT
cd "$tmp"
mkdir tools
mkdir -p "$cache"
fetch_tool() {
    local sum=$1 url=$2 file="$cache/$1.deb"
    if [[ ! -f "$file" ]]; then
        if ! curl -fsSL --retry 3 --proto '=https' --proto-redir '=https' "$url" -o "$tmp/$sum.part"; then
            [[ "$url" == https://ppa.launchpadcontent.net/tkchia/* ]] || return 1
            curl -fsSL --retry 2 --proto '=https' --proto-redir '=https' \
              "https://launchpad.net/~tkchia/+archive/ubuntu/build-ia16/+files/${url##*/}" -o "$tmp/$sum.part"
        fi
        echo "$sum  $tmp/$sum.part" | sha256sum -c -
        mv "$tmp/$sum.part" "$file"
    fi
    echo "$sum  $file" | sha256sum -c -
}
fetch_repo() {
    local sha=$1 repository=$2 path=$3
    git init -q "$path"
    git -C "$path" fetch -q --no-tags --depth=1 "https://github.com/$repository.git" "$sha"
    git -C "$path" -c core.autocrlf=false checkout -q --detach "$sha"
    test "$(git -C "$path" rev-parse HEAD)" = "$sha"
}
pids=()
while read -r sha repository path; do
    fetch_repo "$sha" "$repository" "$path" &
    pids+=($!)
done < "$root/build/sources.lock"
while read -r sum url; do
    fetch_tool "$sum" "$url" &
    pids+=($!)
done < "$root/build/toolchain.lock"
status=0
for pid in "${pids[@]}"; do wait "$pid" || status=1; done
if (( status )); then echo 'Could not verify all build inputs' >&2; exit 1; fi
while read -r sum url; do
    dpkg-deb -x "$cache/$sum.deb" tools
done < "$root/build/toolchain.lock"
for submodule in country sys; do
    test "$(git -C kernel rev-parse HEAD:$submodule)" = "$(git -C "$submodule" rev-parse HEAD)"
    rmdir "kernel/$submodule"
    mv "$submodule" kernel/
done
export PATH="$tmp/tools/usr/bin:$PATH"
export LD_LIBRARY_PATH="$tmp/tools/usr/x86_64-linux-gnu/ia16-elf/lib"

# The pinned ia16 newlib now exports POSIX truncate(path, length). Keep the
# unrelated private DOS file-position helper local to FreeCOM. These three
# toolchains also embed wall time, so identify the exact source build instead.
sed -i 's/truncate(/freecom_truncate(/g' freecom/{cmd/copy.c,lib/truncate.c,include/misc.h}
sed -i 's/__DATE__ " " __TIME__/"TAF-DOS 352c845"/' freecom/shell/ver.c
sed -i 's/__DATE__/"TAF-DOS 85888ad"/' kernel/hdr/version.h
sed -i 's/@CatStr(!"%@Date!")/"bbaf6b8"/' HimemX/HimemX.asm

# CALL normally returns zero even when an external program fails. Preserve
# EXEC results, and fail missing commands instead of reusing a stale success.
# Empty and truncated MZ files must not execute as a flat COM image. Keep
# support for headerless COM binaries regardless of their filename extension.
node --input-type=module <<'FREECOM'
import {readFileSync, writeFileSync} from 'node:fs';
const patch = (path, edits) => {
  let src = readFileSync(path, 'latin1');
  for (const [pattern, count, replacement] of edits) {
    if (src.split(pattern).length !== count + 1) throw Error('Review FreeCOM patch for ' + path);
    src = src.replaceAll(pattern, replacement);
  }
  writeFileSync(path, src, 'latin1');
};
patch('freecom/cmd/call.c', [
  ['parsecommandline(param, FALSE);', 1, 'errorlevel = 0; parsecommandline(param, FALSE);'],
  ['return 0;', 1, 'return errorlevel;'],
]);
patch('freecom/shell/command.c', [
  ['error_bad_command(first);', 3, 'errorlevel = 2; error_bad_command(first);'],
  ['/* exec the program */', 1, `
    {
      unsigned short hdr[14];
      int fd = dos_open(fullname, O_RDONLY);
      int got = fd < 0 ? -1 : dos_read(fd, hdr, sizeof hdr);
      if (fd >= 0) dos_close(fd);
      if (got <= 0 || (got >= 2 && (hdr[0] == 0x5a4d || hdr[0] == 0x4d5a) &&
        (got < 28 || hdr[1] > 511 || hdr[2] == 0 || hdr[4] < 2))) {
        errorlevel = 11;
        error_exe_corrupt();
        return;
      }
    }`],
]);
FREECOM

make -C JWasm -f GccUnix.mak -j2
./JWasm/build/GccUnixR/jwasm -mz -nologo -Sg -FoHIMEMX.EXE HimemX/HimemX.asm
nasm -f bin -i kernel/sys/boot/ -DISFAT12 -o boot.bin kernel/sys/boot/boot.asm
make -C kernel kernel COMPILER=gcc XCPU=386 XFAT=16
(cd freecom && ./build.sh gcc english)
node "$root/scripts/build-image.js" boot.bin kernel/bin/kernel.sys freecom/command.com boot.img
sha256sum boot.img HIMEMX.EXE
node --input-type=module - "$root/src/source-hashes.js" <<'NODE'
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
const { sourceHashes } = await import(process.argv[2]);
for (const file of ['boot.img','HIMEMX.EXE']) {
  const digest = createHash('sha256').update(readFileSync(file)).digest('hex');
  if (digest !== sourceHashes[file]) throw Error('Unexpected source build of ' + file + ': ' + digest);
}
NODE
mkdir -p "$out"
install -m 644 boot.img HIMEMX.EXE "$out/"
