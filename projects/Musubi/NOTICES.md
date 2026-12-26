# Upstream components

This project wraps the unmodified **Syncthing v2.1.6 Windows AMD64** executable.

- Project: https://github.com/syncthing/syncthing
- Corresponding release source: https://github.com/syncthing/syncthing/tree/v2.1.6
- Source archive: https://github.com/syncthing/syncthing/releases/download/v2.1.6/syncthing-source-v2.1.6.tar.gz
- Binary release: https://github.com/syncthing/syncthing/releases/tag/v2.1.6
- Windows archive: `syncthing-windows-amd64-v2.1.6.zip`
- Published archive SHA-256: `589098269cabb9a5a1703a934305b4153609d7623e978e1c94f0f49d77ae5e9f`
- License: Mozilla Public License 2.0, retained verbatim in `vendor/syncthing-windows-amd64-v2.1.6/LICENSE.txt`.
- Original README, authors and metadata are retained beside the binary. Syncthing source was not modified by this delivery.

The SHA-256 archive check used the official GitHub release asset digest before extraction/execution. It detects an archive differing from that published digest. No independent GPG verification or upstream code audit is claimed.

The recommended Android companion is a separate upstream application, **Syncthing-Fork v2.1.6.0** from https://github.com/researchxxl/syncthing-android/releases/tag/v2.1.6.0 . Its source and MPL-2.0 license are in that repository. It is not bundled, installed, modified, or rebranded by this PC package. Current same-generation releases were inspected to avoid relying on the discontinued original Android client or an arbitrary personal fork.

The original PC wrapper/UI is delivered as editable source. It communicates with Syncthing's documented REST API; it does not implement or replace the peer synchronization protocol.

The original Musubi name treatment, lilac interface and SVG knot symbol belong to the PC wrapper. This does not rebrand the separately supplied Android app. Name reference: https://dictionary.cambridge.org/us/dictionary/japanese-english/%E7%B5%90%E3%81%B3 .

The unmodified universal Android APK v2.1.6.0 is provided separately in Downloads. Its official asset SHA-256 is `183df465d2bbefca43833128dae8a57ba9fdf7a5f815473120acb5faa1efded0`; the checked file size is 68,351,491 bytes. Corresponding source: https://github.com/researchxxl/syncthing-android/tree/v2.1.6.0 . It is not included in the PC ZIP and was not installed on the phone.

## Electron desktop runtime, v0.4

Electron v44.7.0 Windows x64, released 7 October 2026. Source/release: https://github.com/electron/electron/releases/tag/v44.7.0 . Downloaded official electron-v44.7.0-win32-x64.zip; SHA-256 matched GitHub release asset digest eee30dc8fa1f5ea95490e59f44e46ea68dd24c6e93d22facf70fe5c2d4c2665c. Node 24.21.0 is embedded in this runtime. The executable is renamed Musubi.exe; the unmodified runtime LICENSE and LICENSES.chromium.html are included. Electron is MIT licensed; Chromium and bundled components have their own included notices. Musubi is not endorsed by Electron or Syncthing. The app and knot assets are this project's wrapper code; no unrelated code or private state is included.

## QR and native Android companion

The PC QR generator is unmodified qrcode-generator 2.0.4 by Kazuhiko Arase, MIT license. Source: https://github.com/kazuhikoarase/qrcode-generator ; npm archive: https://registry.npmjs.org/qrcode-generator/-/qrcode-generator-2.0.4.tgz . The archive was checked against npm’s published SHA-512 integrity. Copyright and full MIT terms are retained in public/vendor/QRCODE-LICENSE.txt.

The separate Musubi Android companion is original editable source under android/. Its QR decoder is the unmodified ZXing core 3.5.3 library, Apache License 2.0: https://github.com/zxing/zxing/tree/zxing-3.5.3 . The Maven Central core JAR’s SHA-256 is 8d8064c1636fdaef7189dd9055c7d59950a8940a12f2293956446ec3c109fd82; its published SHA-1 was checked before use. License retained in android/vendor/ZXING-LICENSE.txt. It is unrelated to the separately supplied Syncthing-Fork app and does not rebrand that engine.

Android build used the official Google Build Tools 35.0.0/platform 35 and Temurin JDK 21.0.12.1+1. Target SDK is 37, minimum 26; the optional Android 17 local-network permission is requested by name. New-version behavior still needs real-device verification. SDK/JDK build caches and local release-signing credentials are outside the shared source and app packages. The APK’s v2/v3 signatures were verified with Google apksigner; this is a local publisher signature, not a Play Store audit.

