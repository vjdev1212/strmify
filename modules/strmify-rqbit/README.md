# StrmifyRqbit

Local Expo module exposing `start(): Promise<string>` and `stop(): Promise<void>`.
`start` returns the Rust HTTP service's loopback URL. Rust owns the server; Swift
and Kotlin serialize every native call, including module teardown, off the UI
thread. Downloads persist in Application Support/StrmifyRqbit on iOS (excluded
from backup) and noBackupFilesDir/StrmifyRqbit on Android. Android downloads are
persistent app-private files excluded from Android Auto Backup, not cache files.
The engine belongs to the app's Expo runtime, not an individual screen:
navigation and screen unmounts must not
call `stop`. Explicit stop stops the runtime. Android module destruction also
stops it; iOS module destruction does not interrupt native background downloads.

Android remains foreground-only (no download foreground service). On iOS,
`StrmifyDownloads` owns direct-file background URL sessions, durable progress and
resume data, and native notification/Live Activity actions. Torrent transfers and
metadata preparation use `BGContinuedProcessingTask` on iOS 26 with Xcode 26 or
newer. These tasks are system-controlled, not an unlimited execution entitlement.
On earlier iOS releases, or when admission fails, a finite background finishing
window is used; expiration pauses torrents and reports the reason. Force-quitting
the app stops background work. Downloads and background playback are separate.
Persistent downloads remain available after stop/start. On return to the
foreground, callers may call `start` again to obtain the active service URL.

## iOS download controls and verification

The `withDownloadActivity` config plugin creates and embeds a WidgetKit extension,
compiles Live Activity intents into both targets, enables Live Activities and
background processing, and declares the extension to EAS for provisioning.
A **new native build** is required; an OTA JavaScript update is insufficient.
No push server, Firebase credentials, App Group, or background-audio workaround
is used. The extension receives progress, not stream URLs or request headers.

- Direct downloads survive normal backgrounding through a background URL session;
  native delegate callbacks persist completion even without a JS runtime.
- iOS 17+ Lock Screen and expanded Dynamic Island activities offer pause, resume,
  and cancel. iOS 16.4 activities link to the app; notification actions remain
  available. Compact/minimal activities show progress, with controls on expansion.
- Notification permission is requested on the first download action. Denial does
  not prevent downloading. Live Activities have an independent system setting.
- Resume opens the app so a new torrent processing request can originate in the
  foreground. Pause/cancel execute natively. Cancelling a torrent stops transfer
  but preserves its files; delete them in Library. Torrent pause affects all
  selected episodes sharing that torrent.
- UI progress is refreshed from native storage while foregrounded. Direct-file
  metadata and existing Library records/IDs remain backward compatible.

Physical-device checks (not executable on Windows):

1. Build/prebuild on macOS with Xcode 26+, verify both app and extension are signed
   under the same team and carry matching version/build numbers.
2. Start a large direct HTTP(S) download, background/lock for several minutes,
   then return and verify bytes and completed-file playback. Repeat with request
   headers, interrupted Wi-Fi, pause/resume, cancellation and app relaunch.
3. Download a movie and a selected season-pack episode on iOS 26. Confirm progress
   continues with the screen locked, and other episodes are not selected.
4. Pause/resume/cancel from a notification and the expanded Dynamic Island;
   confirm Library state agrees. Test a device without Dynamic Island as well.
5. Cancel the system continued-processing task, deny notification permission,
   disable Live Activities, and test an older iOS device. Verify safe pausing,
   actionable status, and no claimed unlimited background torrent execution.
6. Delete a torrent in Library and confirm its activity ends and cannot resume it.

The embedded Rust crate in [rust](./rust) is part of this module and provides:

- Library name `strmify_rqbit`, crate types `staticlib` and `cdylib`.
- Rust edition 2021 and crates.io `librqbit = "=9.1.0"` with default features
  disabled and `rust-tls`, `http-api`, and `tracing-subscriber-utils` enabled.
  The HTTP API requires the tracing utilities even without a log subscriber;
  Serde's `rc` feature is enabled for its `Arc<str>` streaming parameters.
  Bind the HTTP listener with
  `librqbit_dualstack_sockets::TcpListener` to IPv4 loopback only, matching that
  release's API. Version 9.1.0 supports bounded HTTP byte ranges used by players.
- Cargo patches `librqbit-dualstack-sockets` 0.7.0 with the vendored source in
  [vendor](./rust/vendor/librqbit-dualstack-sockets/STRMIFY-PATCH.md). Its interface
  binding incorrectly treats iOS as Linux; the patch selects Apple's existing
  interface-index APIs on all Apple targets. The actual binding source was checked
  for `aarch64-apple-ios`, `aarch64-apple-ios-sim`, and `x86_64-apple-ios` using an
  isolated compile probe. This does not replace a complete iOS build with Xcode.
- The C ABI declared in [strmify_rqbit.h](./ios/include/strmify_rqbit.h).
- JNI instance methods `Java_expo_modules_strmifyrqbit_RqbitModule_nativeStart`
  (String directory to JSON String) and `Java_expo_modules_strmifyrqbit_RqbitModule_nativeStop`.
- The resolver-generated [Cargo.lock](./rust/Cargo.lock), verified with a local
  Linux `cargo check --locked --lib` on Rust 1.95.0. Keep this file in source
  control. CI builds use `--locked` and fail if the file is missing or stale;
  the lockfile is not restored from the dependency cache or regenerated in CI.
  This host check does not verify iOS compilation, linking, or device playback.

From the repository root, run `bash scripts/build-rqbit.sh ios` on macOS with
Xcode, or `bash scripts/build-rqbit.sh android` with `ANDROID_NDK_HOME` pointing
to an installed NDK. The script installs Rust 1.95.0 targets and cargo-ndk 3.5.4
as needed. Codemagic provisions NDK 27.1.12297006. Run this **before** Expo
prebuild and CocoaPods dependency installation. Only the library is built;
the rqbit CLI is never built for iOS.

Generated outputs (not committed):

- `ios/Frameworks/StrmifyRqbitCore.xcframework`: iOS arm64 plus a universal
  arm64/x86_64 simulator static library with the C header and module map.
- `android/src/main/jniLibs/{arm64-v8a,x86_64,armeabi-v7a}/libstrmify_rqbit.so`:
  Android API 24+, linked for 16 KB page alignment.

The iOS pod bundles LICENSE-rqbit and THIRD_PARTY_NOTICES.md in
StrmifyRqbitNotices.bundle. Android generates matching assets under
`strmify-rqbit/` during Gradle preBuild, without modifying checked-in sources.
The bridge follows the repository's [GNU GPL v3 license](../../LICENSE).
rqbit/librqbit retains its separate Apache-2.0 license;
see [third-party credits](./THIRD_PARTY_NOTICES.md) and
[the bundled upstream license](./LICENSE-rqbit).

Native verification: build both platforms, call start twice, overlap start/stop,
reload the JS runtime during startup, stop and restart, and confirm a real torrent
can stream through the returned URL. Confirm download data survives restarts.
Native failures reject the JS promise; the calling app owns user-facing alerts.

Local verification on Linux with Rust 1.95.0: `cargo build --locked --lib`
passes. A smoke check through the C ABI and real rqbit HTTP server passes startup
reuse, loading a generated local torrent, file verification, bounded and open-ended
HTTP Range responses (206), pause/resume, deletion, and engine stop/restart.
The check uses only temporary local data; it does not verify downloading from
remote peers, Android JNI, the Swift bridge, or iOS XCFramework/device playback.
