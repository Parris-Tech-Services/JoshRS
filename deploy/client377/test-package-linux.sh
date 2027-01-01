#!/usr/bin/env bash
# Synthetic Java fixture only. No live game, accounts, protected assets or network.
set -euo pipefail
here=$(cd -- "$(dirname -- "$0")" && pwd)
t=$(mktemp -d)
trap 'rm -rf -- "$t"' EXIT
mkdir -p "$t/src/jagex2/client" "$t/classes" "$t/home/Games/JoshRS"
printf 'preserve\n' > "$t/home/Games/JoshRS/existing.txt"
cat > "$t/src/jagex2/client/Client.java" <<'JAVA'
package jagex2.client;
public class Client {
    public static void main(String[] args) {
        System.out.println(System.getProperty("joshrs.host") + " " + String.join(" ", args));
    }
}
JAVA
javac -d "$t/classes" "$t/src/jagex2/client/Client.java"
jar cfe "$t/client.jar" jagex2.client.Client -C "$t/classes" .
jlink --add-modules java.desktop --output "$t/runtime" --strip-debug --no-header-files --no-man-pages
build() {
    python3 "$here/package-linux.py" --jar "$t/client.jar" --runtime "$t/runtime" --rights-reviewed "$@"
}
reject() {
    if "$@"; then echo 'Expected refusal but command succeeded' >&2; exit 1; fi
}
cd "$t"
build --output fixture.tar.gz --version fixture-1 --host 192.168.1.10
sha256sum -c fixture.tar.gz.sha256
tar -xzf fixture.tar.gz
export HOME="$t/home"
# Install and launch without Gradle, Git or a system Java command.
sh JoshRS-377-fixture-1/install.sh
sh "$HOME/.local/share/joshrs377/releases/fixture-1/play.sh"
grep -Fx '192.168.1.10 10 8808 highmem members 32' "$HOME/.local/state/joshrs377/client.log"
grep -Fx "Exec=$HOME/.local/share/joshrs377/releases/fixture-1/play.sh" "$HOME/.local/share/applications/joshrs377-portable.desktop"
sh JoshRS-377-fixture-1/install.sh
grep -Fx preserve "$HOME/Games/JoshRS/existing.txt"
reject build --output fixture.tar.gz --version fixture-1 --host 192.168.1.10
reject build --output public.tar.gz --version fixture-2 --host 8.8.8.8
ln -s /etc/passwd "$t/runtime/external-link"
reject build --output external.tar.gz --version fixture-2 --host 192.168.1.10
rm "$t/runtime/external-link"
printf tamper >> JoshRS-377-fixture-1/client.jar
reject sh JoshRS-377-fixture-1/install.sh
(cd "$HOME/.local/share/joshrs377/releases/fixture-1" && sha256sum --quiet -c SHA256SUMS)
echo 'PASS: synthetic package, checksums, install, launch, idempotence, existing-client preservation, no overwrite, public-address and external-link refusal, tamper refusal'
