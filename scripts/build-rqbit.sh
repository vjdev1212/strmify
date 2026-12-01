#!/usr/bin/env bash
set -euo pipefail

# Run before Expo prebuild/pod install. Only build the bridge library, never rqbit's CLI.
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MODULE="$ROOT/modules/strmify-rqbit"
MANIFEST="$MODULE/rust/Cargo.toml"
# rqbit's resolved dependencies (including parking_lot) require Rust 1.95.
TOOLCHAIN=1.95.0
CARGO_NDK_VERSION=3.5.4
export CARGO_TARGET_DIR="$MODULE/rust/target"
PLATFORM="${1:-}"
if [[ "$PLATFORM" != ios && "$PLATFORM" != android ]]; then
  echo 'Usage: bash scripts/build-rqbit.sh ios|android' >&2
  exit 2
fi
test -f "$MANIFEST"
command -v rustup >/dev/null || { echo 'Install rustup before building rqbit.' >&2; exit 1; }
rustup toolchain install "$TOOLCHAIN" --profile minimal

# Until a lockfile is committed, regenerate any cached bootstrap lock so manifest
# changes cannot leave --locked builds using a stale dependency graph.
if [[ ! -f "$MODULE/rust/Cargo.lock" ]] || ! git -C "$ROOT" ls-files --error-unmatch modules/strmify-rqbit/rust/Cargo.lock >/dev/null 2>&1; then
  cargo "+$TOOLCHAIN" generate-lockfile --manifest-path "$MANIFEST"
  echo 'Generated Cargo.lock: commit the CI artifact to modules/strmify-rqbit/rust/Cargo.lock.'
fi

if [[ "$PLATFORM" == ios ]]; then
  [[ "$(uname -s)" == Darwin ]] || { echo 'iOS packaging requires macOS and Xcode.' >&2; exit 1; }
  export IPHONEOS_DEPLOYMENT_TARGET=16.4
  targets=(aarch64-apple-ios aarch64-apple-ios-sim x86_64-apple-ios)
  rustup target add --toolchain "$TOOLCHAIN" "${targets[@]}"
  for target in "${targets[@]}"; do
    cargo "+$TOOLCHAIN" build --manifest-path "$MANIFEST" --locked --release --lib --target "$target"
  done
  staging="$CARGO_TARGET_DIR/xcframework"
  mkdir -p "$staging/headers" "$staging/simulator" "$MODULE/ios/Frameworks"
  cp "$MODULE/ios/include/strmify_rqbit.h" "$staging/headers/"
  cat > "$staging/headers/module.modulemap" <<'MODULEMAP'
module StrmifyRqbitCore {
  header "strmify_rqbit.h"
  export *
}
MODULEMAP
  xcrun lipo -create \
    "$CARGO_TARGET_DIR/aarch64-apple-ios-sim/release/libstrmify_rqbit.a" \
    "$CARGO_TARGET_DIR/x86_64-apple-ios/release/libstrmify_rqbit.a" \
    -output "$staging/simulator/libstrmify_rqbit.a"
  # Delete only the generated bundle owned by this script, never native app projects.
  rm -rf "$MODULE/ios/Frameworks/StrmifyRqbitCore.xcframework"
  xcodebuild -create-xcframework \
    -library "$CARGO_TARGET_DIR/aarch64-apple-ios/release/libstrmify_rqbit.a" -headers "$staging/headers" \
    -library "$staging/simulator/libstrmify_rqbit.a" -headers "$staging/headers" \
    -output "$MODULE/ios/Frameworks/StrmifyRqbitCore.xcframework"
  # Verify both static-library slices retain the public C module and header.
  bundle="$MODULE/ios/Frameworks/StrmifyRqbitCore.xcframework"
  for slice in ios-arm64 ios-arm64_x86_64-simulator; do
    test -s "$bundle/$slice/libstrmify_rqbit.a"
    cmp "$staging/headers/strmify_rqbit.h" "$bundle/$slice/Headers/strmify_rqbit.h"
    cmp "$staging/headers/module.modulemap" "$bundle/$slice/Headers/module.modulemap"
  done
else
  rustup target add --toolchain "$TOOLCHAIN" aarch64-linux-android x86_64-linux-android armv7-linux-androideabi
  # Use the exact cargo-ndk version even when a runner has another version installed.
  if ! cargo "+$TOOLCHAIN" ndk --version 2>/dev/null | grep -q " $CARGO_NDK_VERSION$"; then
    cargo "+$TOOLCHAIN" install cargo-ndk --version "$CARGO_NDK_VERSION" --locked --force
  fi
  : "${ANDROID_NDK_HOME:?Set ANDROID_NDK_HOME to the installed Android NDK directory}"
  export RUSTFLAGS="${RUSTFLAGS:-} -C link-arg=-Wl,-z,max-page-size=16384"
  cargo "+$TOOLCHAIN" ndk -t arm64-v8a -t x86_64 -t armeabi-v7a -p 24 \
    -o "$MODULE/android/src/main/jniLibs" \
    build --manifest-path "$MANIFEST" --locked --release --lib
  for abi in arm64-v8a x86_64 armeabi-v7a; do
    test -s "$MODULE/android/src/main/jniLibs/$abi/libstrmify_rqbit.so"
  done
fi
