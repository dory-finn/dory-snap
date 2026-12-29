# Dory Desktop for Snap

This recipe packages the [Dory SQL client](https://github.com/dorylab/dory)
for amd64 and arm64. It verifies the SHA-256 digest, version and architecture
of each upstream Debian package before unpacking it. The desktop client
starts its own server on the loopback interface.

## Build and test

Run `snapcraft pack` on a Linux host with Snapcraft and a supported
build provider. Test each build on a desktop of the matching architecture.
For a locally built, unsigned package, run these commands from the build directory.

```sh
sudo snap install --dangerous "./dory_0.44.0_$(dpkg --print-architecture).snap"
snap connections dory
snap run dory
```

Check that the workspace opens, run a read-only query against a test database,
export a result file and restart Dory to check that the workspace persists.

## Confinement

The snap uses strict confinement and the GNOME extension on core24.
The launcher disables Electron's internal Chromium sandbox with
`--no-sandbox`. Snap confinement applies to the entire application.
The package omits the setuid helper and the Debian updater configuration.

The network interfaces support database connections and the local server.
The home interface supports opening and saving files. To allow access to
the desktop keyring, review the implications of the
[password-manager-service interface](https://snapcraft.io/docs/password-manager-service-interface)
before connecting it with `sudo snap connect dory:password-manager-service`.

## Updates

Update the version and both release digests in `snap/snapcraft.yaml`.
Review the upstream Linux file layout and test both architectures before release.
