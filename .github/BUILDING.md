# GitHub Actions builds

The four manual workflows replace the former Codemagic pipelines:

| Workflow | Runner | Outputs |
| --- | --- | --- |
| Strmify iOS Build | macOS, latest installed stable Xcode | Unsigned Release .ipa and .ipa.zip only |
| Strmify iOS Development Build | macOS, latest installed stable Xcode | Unsigned Debug .ipa and .ipa.zip only |
| Strmify Android Build | Ubuntu, latest Temurin Java | Release APK, AAB, Gradle outputs, Cargo.lock |
| Strmify Android Development Build | Ubuntu, latest Temurin Java | Debug APK, Gradle outputs, Cargo.lock |

All jobs retain the 90-minute timeout, Node.js LTS, sibling media-ui-kit checkout,
dependency installation, embedded rqbit build, Expo prebuild, and original native
build and packaging steps. Rust versions and Android NDK 27.1.12297006 remain
controlled by the existing build scripts. Runner images differ from Codemagic;
identical build inputs and filenames do not imply byte-identical binaries.

## Run a build

Commit and push the workflows. In GitHub, open **Actions**, select the desired
workflow, choose **Run workflow**, and select the branch. GitHub must know the
workflow on the default branch for the manual-run button to appear.

There are no push, pull-request, or scheduled native-build triggers. Jobs with the
same workflow and branch are serialized rather than cancelling an active build.
Running workflows consumes GitHub Actions minutes and artifact storage; no builds
are started by this migration itself.

## Environment values

Codemagic variable groups do not transfer automatically. Copy the following names
from the old EXPO group into repository **Settings → Secrets and variables →
Actions**. Each workflow reads a secret first, then a repository variable:

- `EXPO_PUBLIC_TMDB_API_KEY` — required for movie and TV metadata.
- `EXPO_PUBLIC_OPENSUBTITLES_API_KEY` — optional subtitle integration.
- `EXPO_PUBLIC_OPENSUBTITLES_USER_AGENT` — optional subtitle integration.
- `EXPO_PUBLIC_SHOW_CONTACT` — set to `true` to show Contact, Disclaimer, and Donate.
- `EXPO_PUBLIC_REPORT_BUG_URL` — optional contact link.
- `EXPO_PUBLIC_BUY_ME_COFFEE` — optional support link.

Values prefixed with EXPO_PUBLIC are embedded in the app; they are not private
runtime secrets. Do not commit their values. No Expo login or EAS build token is
required for these local native builds. Add any other project-specific Codemagic
variables explicitly to the workflows if your installation uses them.

Development builds preserve `APP_VARIANT=development`, the name `Strmify Dev`, and
the identifier `com.vijayyuvi.strmify.dev`. App metadata changes happen only in the
runner checkout. Version and artifact base names are read before the dev rename,
matching the former pipelines.

## Android release signing

For signed releases, add these repository secrets:

- `KEYSTORE_BASE64`: the base64-encoded contents of the existing keystore file,
  not its Codemagic file path.
- `KEYSTORE_PASSWORD`
- `KEYSTORE_ALIAS`
- `KEYSTORE_KEY_PASSWORD`

The release workflow decodes the keystore into a restricted temporary file, passes
the signing properties to Gradle, and removes the file even after failure. Never
upload signing files as artifacts. Without KEYSTORE_BASE64, the original unsigned
build path is used; the workflow also handles Gradle's app-release-unsigned.apk
filename while preserving the public artifact name. Debug builds use the normal
debug signing setup. Keep the existing keystore for releases that must update an
already-installed or store-published app.

## Artifacts

Download the artifact bundle from the completed run. Filenames are unchanged:

- iOS release: `<APP_NAME>_v<APP_VERSION>.ipa` and `<APP_NAME>_v<APP_VERSION>.ipa.zip`.
- iOS dev: `<APP_NAME>_Dev_v<APP_VERSION>.ipa` and `<APP_NAME>_Dev_v<APP_VERSION>.ipa.zip`.
- Android release: `<APP_NAME>_v<APP_VERSION>_release.apk`, corresponding
  `_release.aab`, `latest-release.apk`, and `latest-release.aab`.
- Android dev: `<APP_NAME>_Dev_v<APP_VERSION>_debug.apk` and `latest-debug.apk`.

GitHub wraps uploaded files in an artifact download, retained for 14 days. IPA and
ZIP files contain the corresponding IPA. iOS artifact uploads exclude Xcode
archives, Cargo.lock, and the duplicate latest IPA aliases.
These workflows do not publish GitHub Releases or submit to app stores.

## Validation

### iOS build-time optimizations

The IPA workflows set `RQBIT_IOS_DEVICE_ONLY=1`, compiling only the arm64 device
slice. Local `bash scripts/build-rqbit.sh ios` still builds device and simulator
slices by default. The podspec validates the slices required by the selected mode.

The compiled device XCFramework is cached using its Rust sources, lockfile, build
script, public headers, podspec, runner architecture, Xcode version, and iOS SDK.
An exact cache hit skips Rust compilation entirely. The framework cache is saved
immediately after compilation, so later app-build failures do not discard it.
Large Rust target directories are no longer transferred by the iOS dependency cache.

CocoaPods downloads are cached. Expo prebuild uses `--no-install`, followed by one
explicit pod installation. The workflows use the project's Expo CLI rather than
installing another global copy, download Metal only when unavailable, and enable
Xcode parallel jobs and build timing summaries. No simulator support is removed
from normal local builds, and the uploaded IPA filenames remain unchanged.

The first run, or a run after native/toolchain changes, still needs a cold build.
Use the workflow step durations and Xcode timing summary to identify any remaining
bottleneck; a specific overall build duration is not guaranteed.

The workflows can be checked with actionlint before starting paid builds. Actual
Xcode, Android, signing, and installation verification still requires a runner
build. The unrelated stale-issues workflow is unchanged.
