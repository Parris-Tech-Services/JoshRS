#!/usr/bin/env python3
"""Create a private, precompiled Linux x64 revision-377 client package.
Run on a trusted build machine, with an explicitly reviewed local JAR and Java 21 runtime.
Never publish the output to the public repository or CI.
"""
import argparse
import hashlib
import ipaddress
from pathlib import Path
import re
import shutil
import tarfile
import tempfile
import zipfile

LAUNCH = '''#!/bin/sh
set -eu
umask 077
cd -- "$(dirname -- "$0")"
mkdir -p "$HOME/.local/state/joshrs377"
exec ./runtime/bin/java -Djoshrs.host=@HOST@ -jar client.jar 10 @OFFSET@ highmem members 32 >>"$HOME/.local/state/joshrs377/client.log" 2>&1
'''
INSTALL = '''#!/bin/sh
set -eu
umask 077
cd -- "$(dirname -- "$0")"
sha256sum --quiet -c SHA256SUMS
case "$(uname -s):$(uname -m)" in Linux:x86_64) ;; *) echo "Linux x64 required" >&2; exit 1;; esac
base="$HOME/.local/share/joshrs377"
apps="$HOME/.local/share/applications"
mkdir -p "$base/releases" "$apps"
dest="$base/releases/@VERSION@"
case "$dest" in *[!a-zA-Z0-9_./-]*) echo "Unsupported home path for desktop shortcut" >&2; exit 1;; esac
if [ ! -e "$dest" ]; then
    stage=$(mktemp -d "$base/releases/.stage.XXXXXX")
    trap 'rm -rf -- "$stage"' EXIT HUP INT TERM
    cp -a . "$stage/"
    (cd "$stage" && sha256sum --quiet -c SHA256SUMS)
    mv -T -- "$stage" "$dest"
else
    cmp SHA256SUMS "$dest/SHA256SUMS"
    (cd "$dest" && sha256sum --quiet -c SHA256SUMS)
fi
shortcut=$(mktemp "$apps/.joshrs377.XXXXXX")
printf '%s\\n' '[Desktop Entry]' 'Type=Application' 'Name=JoshRS 377 (Portable)' "Exec=$dest/play.sh" 'Icon=applications-games' 'Terminal=false' 'Categories=Game;' > "$shortcut"
mv -f -- "$shortcut" "$apps/joshrs377-portable.desktop"
echo "Installed. Open JoshRS 377 (Portable) from your applications menu."
'''


def digest(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def build(jar, runtime, output, version, host, offset, worldmap=None):
    if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._-]{0,63}', version):
        raise ValueError('Invalid release version')
    addr = ipaddress.IPv4Address(host)
    if not any(addr in ipaddress.IPv4Network(net) for net in ('10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16')):
        raise ValueError('Private IPv4 server address required')
    if not 1 <= offset <= 21941:
        raise ValueError('Invalid port offset')
    with zipfile.ZipFile(jar) as z:
        manifest = z.read('META-INF/MANIFEST.MF').decode('utf-8')
        if 'Main-Class: jagex2.client.Client' not in manifest.splitlines() or 'jagex2/client/Client.class' not in z.namelist():
            raise ValueError('Expected standalone revision-377 client JAR')
    runtime = runtime.resolve(strict=True)
    release = (runtime / 'release').read_text()
    if not re.search(r'^JAVA_VERSION="21(?:[.\"]|$)', release, re.M):
        raise ValueError('Java 21 runtime required')
    with (runtime / 'bin/java').open('rb') as f:
        header = f.read(20)
    if header[:6] != b'\x7fELF\x02\x01' or header[18:20] != b'\x3e\x00' or not (runtime / 'legal').is_dir():
        raise ValueError('Linux x64 Java runtime and legal notices required')
    for p in runtime.rglob('*'):
        if p.is_symlink():
            if not p.resolve(strict=True).is_relative_to(runtime) or not p.is_file():
                raise ValueError('External or directory runtime symlink: ' + str(p))
        elif not (p.is_dir() or p.is_file()):
            raise ValueError('Unsupported runtime file: ' + str(p))
    if output.exists() or output.with_name(output.name + '.sha256').exists():
        raise FileExistsError('Refusing to replace an existing release')
    with tempfile.TemporaryDirectory(dir=output.parent) as temp:
        root = Path(temp) / ('JoshRS-377-' + version)
        root.mkdir()
        shutil.copyfile(jar, root / 'client.jar')
        shutil.copytree(runtime, root / 'runtime')
        if worldmap is not None:
            shutil.copyfile(worldmap, root / 'worldmap_377.png')
        for name, code in [('play.sh', LAUNCH.replace('@HOST@', str(addr)).replace('@OFFSET@', str(offset))), ('install.sh', INSTALL.replace('@VERSION@', version))]:
            (root / name).write_text(code, encoding='utf-8', newline='\n')
            (root / name).chmod(0o755)
        files = sorted(p for p in root.rglob('*') if p.is_file())
        if any('\n' in str(p) or '\\' in str(p) for p in files):
            raise ValueError('Unsupported filename in package')
        (root / 'SHA256SUMS').write_text(''.join(f'{digest(p)}  {p.relative_to(root).as_posix()}\n' for p in files), encoding='utf-8')
        archive = Path(temp) / 'package.tar.gz'
        with tarfile.open(archive, 'w:gz') as tar:
            tar.add(root, arcname=root.name)
        checksum = digest(archive)
        # Exclusive creation protects earlier release files even if another builder races.
        with output.open('xb') as dest, archive.open('rb') as src:
            shutil.copyfileobj(src, dest)
        with output.with_name(output.name + '.sha256').open('x', encoding='utf-8') as f:
            f.write(f'{checksum}  {output.name}\n')


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--jar', required=True, type=Path)
    p.add_argument('--runtime', required=True, type=Path)
    p.add_argument('--output', required=True, type=Path)
    p.add_argument('--version', required=True)
    p.add_argument('--host', required=True)
    p.add_argument('--offset', default=8808, type=int)
    p.add_argument('--worldmap', type=Path)
    p.add_argument('--rights-reviewed', action='store_true', required=True, help='Confirm local package inputs and runtime redistribution notices have been reviewed; this flag is not a licence.')
    a = p.parse_args()
    build(a.jar, a.runtime, a.output, a.version, a.host, a.offset, a.worldmap)
    print('Private package created:', a.output)


if __name__ == '__main__':
    main()
