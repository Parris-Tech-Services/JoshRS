# Private revision-377 portable client prototype

Agent-owned workstream: [JRC-007–010 in the master roadmap](../../research/parity/roadmap/MASTER_ROADMAP.md#home-revision-377-client-distribution-and-hosting--1-january-2027).

## Current boundary

This is **source and synthetic-fixture verified**, not a deployed family-game installer. Do not reinstall the working ASUS or ThinkPad clients. No server restart, firewall change, SSH connection, or save migration is needed to develop this prototype.

The pinned upstream Client-Java build declares `jagex2.client.Client` and an executable JAR. The active customised client must be checked independently: its own `build.gradle`, actual JAR manifest, local resources and `joshrs.host` property. Never replace custom code with upstream or package a whole world.

## Trusted build machine only

1. Select the actual active client and verify its identity, rights and runtime inputs. Copy the authorised client-only source to a separate build workspace if needed. Exclude saves, passwords, account databases, private configuration and all unrelated files.
2. Run the selected client's Gradle wrapper `jar` task using JDK 21. Identify the exact generated executable JAR; do not choose by a broad recursive search.
3. Obtain a reviewed, self-contained Linux x64 Java 21 runtime with all required modules and redistribution notices. For the real client, validate AWT, MIDI/audio, networking and other runtime needs; the synthetic jlink fixture is not a complete client module audit.
4. Build in a private directory outside the public checkout. Example placeholders (not real addresses or private paths):

```sh
python3 deploy/client377/package-linux.py \
  --jar /private/build/client.jar \
  --runtime /private/java21-linux-x64 \
  --output /private/releases/joshrs-linux-x64-1.tar.gz \
  --version 1 --host 192.168.1.10 --offset 8808 --rights-reviewed
```

Add `--worldmap /private/build/worldmap_377.png` only if the actual client needs it and the asset is cleared for the intended distribution. The rights-review flag is an acknowledgement, not permission or a substitute for review. Python 3.11+ is needed only on the builder.

The resulting private archive includes a runtime, executable JAR, launch/install shell scripts, per-file checksums and separate archive SHA-256. Keep the archive and its trusted checksum private; never upload private game packages or protected assets to GitHub or public CI. A checksum is an integrity check, not authentication.

## Installation prototype

On Linux x64 test hardware connected to the trusted home LAN, verify the outer archive hash using the trusted checksum before extraction, extract to a fresh directory, then execute the enclosed `install.sh`. The installer verifies file hashes, installs a per-user versioned release under `~/.local/share/joshrs377`, and adds a separate **JoshRS 377 (Portable)** application menu shortcut. It does not touch `~/Games/JoshRS` or system Java. Launch uses the bundled Java directly, not Gradle or Git. Diagnostic output is appended to `~/.local/state/joshrs377/client.log` (private permissions for new files; log rotation remains future work).

This is deliberately a separate test installation. No root privileges, SSH, package-manager changes or firewall changes are needed on the client. It does not change server access rules. The owner's 1 January 2027 policy is trusted home LAN access without per-device enrolment; until the live firewall is updated, the previous two-device rules remain in place. Keep game-account authentication and block non-LAN/internal-service access. A true browser-to-click installer, signed releases, safe discovery, uninstall, update/rollback UI and Windows/macOS remain open.

## Repeatable fixture test

Run on disposable Linux x64 with Python 3.11+, JDK 21 and standard Unix tools:

```sh
bash deploy/client377/test-package-linux.sh
```

The test builds an original synthetic Java main class, constructs a temporary Java runtime, checks archive integrity, installs in an isolated HOME, launches the fixture with expected arguments, checks menu entry and idempotence, preserves an existing-client sentinel, and rejects tampering, public server addresses, external runtime symlinks and release overwrite. It never starts a game or contacts the home server.

## Promotion gate

Only after actual customised-client/resource verification and rights review: build privately, test the package in a clean Linux environment, confirm original world login/rendering/audio/interaction and no changes to existing game files, then measure install time. Do not call this deployed or one-click complete until the real target passes.
