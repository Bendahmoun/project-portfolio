# Third-party source and licenses

- ytDownloader v4.0.1, aandrew-me: https://github.com/aandrew-me/ytDownloader, commit 6294f211ee8408c44b5e12c85a3e7a2c057005a3. GPL-3.0. `src/history.js` is copied from this project; format selection in `src/core.js` follows its renderer logic. The original text/source snapshot is in `upstream/ytDownloader`. LICENSE is preserved. Quartz Downloader adds a new interface and queue orchestration rather than replacing the underlying extraction engine.
- yt-dlp-wrap-plus: https://github.com/aandrew-me/yt-dlp-wrap-plus. Original TypeScript source compiled to CommonJS without engine changes. MIT; vendor/yt-dlp-wrap-plus/LICENSE.
- yt-dlp 2026.08.19: https://github.com/yt-dlp/yt-dlp. Bundled Windows executable reused from the user's existing music-box project. Official release SHA-256: 66674953fe251b89f4d08c5f0e35e0728679bd67ab3d7d05c0562af101dd3e7a. Run `yt-dlp.exe --print-traffic` only for your own diagnostics; sensitive data should never be published. The binary's full third-party license set must accompany redistribution; it is recorded by the official project.
- Electron 44.3.0: https://www.electronjs.org. MIT; LICENSE and LICENSES.chromium.html are included in the Windows folder copied from the local Quartz runtime.
- Node.js 24.21.0: https://nodejs.org. Bundled as `resources/tools/node.exe` to run yt-dlp's YouTube JavaScript challenge solver. Its complete license text is retained as `resources/tools/NODE-LICENSE.txt`.
- Manrope font: SIL Open Font License; assets/Manrope-LICENSE.txt.
- The Quartz Downloader logo is an original faceted purple download arrow created for this app; it does not reuse the Quartz Notes logo. FFmpeg is not bundled in the initial build; its official Gyan essentials package can be installed from Settings with checksum validation. The package retains its own licenses.

When distributing the modified app, include the corresponding Quartz Downloader source archive, the upstream snapshot, and license notices. This is a personal local build, not an official release of the upstream projects.

- spotDL 4.5.2: https://github.com/spotDL/spotify-downloader and the official PyPI distribution https://pypi.org/project/spotdl/4.5.2/. MIT, retained in vendor/spotdl/spotdl-4.5.2.dist-info/licenses. Its full published Python source is vendored. Quartz adds a JSON bridge and a small get_spotdl_path() patch in spotdl/utils/config.py to honor QUARTZ_SPOTIFY_CACHE before Path.home(), keeping all cache data in this app's own folder. Matching and tag code remain upstream.
- Python 3.13.15: Python Software Foundation License. LICENSE.txt is retained in resources/tools/quartz-spotify; dependency license and metadata files remain in its Lib/site-packages. The complete dependency pins are in engine/requirements-spotify.lock.txt.
- The Spotify interface icon is an original SVG drawing. Spotify and the service names remain trademarks of their respective owners.

Quartz ranks spotDL match results using the upstream title/artist/duration score without extra view-count lookups. The generic YouTube fallback searches flat metadata so an unavailable unrelated result cannot abort the entire search.

- Lucide 1.44.0 (ISC), https://lucide.dev, from the installed local lucide-react package: copy, delete, sun, moon, chevron, check and close icon node data is reused in app/library-icons.js. LICENSE is retained at assets/Lucide-LICENSE.txt. No React runtime is added.

- Microsoft.Web.WebView2 SDK 1.0.4258.31: official Microsoft NuGet package https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.4258.31. SDK license and third-party notices are retained with the bundled native helper as WebView2-LICENSE.txt and WebView2-NOTICE.txt. The Evergreen WebView2 Runtime is installed and maintained by Microsoft separately; it is not copied into this package. Native host source is native/webview2/BrowserHost.cs.
