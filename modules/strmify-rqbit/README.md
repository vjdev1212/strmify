# StrmifyRqbit

Local Expo module exposing `start(): Promise<string>` and `stop(): Promise<void>`.
`start` returns the Rust HTTP service's loopback URL. Rust owns the server; Swift
and Kotlin serialize every native call, including module teardown, off the UI
thread. Downloads persist in Application Support/StrmifyRqbit on iOS (excluded
from backup) and noBackupFilesDir/StrmifyRqbit on Android. Android downloads are
persistent app-private files excluded from Android Auto Backup, not cache files.
The engine belongs to the app's Expo runtime, not an individual screen:
navigation and screen unmounts must not
call `stop`. Explicit stop or Expo module destruction stops the runtime.

This first implementation supports foreground use only. It has no Android
background service or iOS background execution entitlement. There is no
stop-on-background hook, but the operating system may suspend networking and
playback when the app enters the background. The app's UI must describe downloads
and streaming as foreground-only; background playback is not guaranteed.
Persistent downloads remain available after stop/start. On return to the
foreground, callers may call `start` again to obtain the active service URL.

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
