# Strmify Agent Instructions

These instructions are for Codex and other agentic coding assistants working in this repository. Treat them as the shared project contract for production-grade development.

This repo uses two focused Codex TOML agent profiles:

- `.codex/agents/development.toml`: use for new features, enhancements, refactors, UI improvements, integrations, and general ongoing development.
- `.codex/agents/bug-fix.toml`: use for crashes, regressions, broken UI, playback defects, bad data handling, and production bug fixes.

MCP server configuration lives in `.codex/config.toml`. Keep this file token-free; put secrets in the user-level Codex config or environment variables.

## Project Snapshot

Strmify is an Expo Router React Native app targeting iOS and Android; web is not a supported target. It discovers movies and series through TMDB metadata, resolves streams through compatible add-ons, supports direct streams and on-device torrent streaming and downloads through embedded rqbit, integrates OpenSubtitles, and offers native playback paths including React Native Video and a custom iOS KSPlayer bridge.

Primary stack:

- Expo 58, React 19, React Native 0.88, Expo Router typed routes.
- TypeScript with `strict: true` and `@/*` path aliases.
- MMKV-backed local storage through `utils/StorageService.ts`.
- Theme context through `context/ThemeContext.tsx` and shared themed primitives from `@vjdev1212/media-ui-kit`.
- Shared React Native UI components from the sibling `media-ui-kit` repository, installed as `@vjdev1212/media-ui-kit`.
- Expo UI universal controls, with SwiftUI or Jetpack Compose controls only when platform-specific behavior is required.
- Native iOS player integration through `plugins/withKSPlayer.js` and `plugins/ksplayer-bridge/`.

## Repository Map

- `app/`: Expo Router screens and route layouts. Keep routing decisions here.
- `app/(tabs)/`: Tab screens for home, search, library, and settings.
- `app/settings/`: Settings subpages for add-ons, players, subtitles, downloads, and support pages.
- `app/movie/`, `app/series/`, `app/stream/`: Media details, listing, stream selection, and playback routes.
- `components/`: Strmify-specific UI and feature components. Prefer `@vjdev1212/media-ui-kit` for reusable UI shared across apps.
- `components/coreplayer/`: Shared custom player controls, subtitle handling, stream/audio/subtitle action builders, and playback UI helpers.
- `components/nativeplayer/` and `components/ksplayer/`: Platform player wrappers.
- `clients/`: Network clients for rqbit, OpenSubtitles, TorrServer, intro data, and related services.
- `constants/`: TMDB URL constants and theme tokens.
- `context/`: App-level React context.
- `hooks/`: Shared hooks.
- `utils/`: Platform helpers, storage, library/watch history, stream parsing, subtitles, dates, and media player helpers.
- `plugins/`: Expo config plugins and native bridge source.
- `assets/`, `public/`, `sources/`, `Strmify-screenshots/`: Static assets, legacy web/PWA files (not a supported target), SideStore source, and screenshots.

## Agentic Operating Mode

When asked to change the codebase, act autonomously unless the request is ambiguous enough that a wrong assumption would be costly.

1. Inspect the relevant files before editing. Prefer `rg` and targeted reads.
2. Identify the route, component, client, or utility boundary that owns the requested behavior.
3. Make the smallest coherent change that solves the user goal.
4. Preserve user work already present in the tree. Do not revert unrelated edits.
5. Keep the code production-grade: readable, maintainable, debuggable, and newcomer-friendly.
6. Run the most relevant non-watch verification command when practical.
7. Summarize what changed, where, and what was verified.

Ask before doing any destructive operation, dependency installation, native build, release build, or change that requires external service credentials.

## Commands

Use these commands from the repository root:

- Install dependencies: `npm install`
- Start Expo dev server: `npm start`
- Run Android dev build: `npm run android`
- Run iOS dev build: `npm run ios`
- Type-check: `npx tsc --noEmit`
- Run Jest tests once, only when explicitly requested or clearly useful: `npx jest --runInBand`
- Run project tests in watch mode, only for interactive local work: `npm test`
- Android preview build through EAS: `npm run build:android`

Tests are not required by default. Prefer `npx tsc --noEmit`, targeted builds, and clear manual verification notes unless the user asks for tests.

- Do not generate or scaffold `.test.ts` or `.test.tsx` files as part of changes. Avoid creating new test files unless there is an explicit request or a project requirement that already calls for them.

## Coding Standards

- Keep TypeScript strict. Avoid `any` unless the upstream API shape is genuinely dynamic; prefer small local types for TMDB, add-ons, rqbit, OpenSubtitles, and player payloads.
- Use `@/` imports for project modules.
- Prefer clear names, simple control flow, and small focused helpers. New contributors should be able to trace the feature without hidden magic.
- Separate concerns: routes coordinate, components render/interact, clients call services, utilities transform data.
- Keep React hooks stable with `useCallback`, `useMemo`, and refs where they prevent real rerenders or stale closures.
- Avoid introducing global state when existing context, route params, or storage utilities fit.
- Route navigation should use Expo Router APIs and existing route shapes.
- Store persistent settings through `StorageService` and existing `StorageKeys`.
- Keep network clients in `clients/` or narrow utilities in `utils/`; do not bury service calls inside presentational components.
- Prefer structured parsing for stream, subtitle, and URL data. Avoid fragile string handling unless the format is inherently loose.
- Clean up timers, event listeners, and async effects on unmount.
- Do not log sensitive tokens, full URLs containing credentials, or private user data.
- Keep comments sparse and useful. Explain platform quirks, fallbacks, and non-obvious streaming/player decisions.
- Keep code straightforward and easy to understand, debug, and maintain. Prefer clear names and simple control flow over clever abstractions.
- Treat performance as a core requirement. Avoid unnecessary renders, state, effects, and expensive work on the UI thread; virtualize growing collections and clean up or cancel asynchronous work.

## UI And UX Standards

- Match the existing dark, glassy, media-focused UI.
- Before implementing or changing UI, consult both platform guidelines:
  - Apple Human Interface Guidelines: https://developer.apple.com/design/human-interface-guidelines
  - Android design guidance: https://developer.android.com/design/ui/mobile/guides/foundations
- Use shared themed primitives and reusable components from `@vjdev1212/media-ui-kit` where they fit. Put cross-app UI in the `media-ui-kit` repository; keep Strmify routing and app-specific data behavior here.
- Use Expo UI universal controls by default. Consult the Expo UI documentation and use platform-specific SwiftUI or Jetpack Compose controls only when a platform-specific behavior is required and no suitable universal control exists:
  - Universal components and controls: https://docs.expo.dev/versions/latest/sdk/ui/universal/
  - SwiftUI components: https://docs.expo.dev/versions/latest/sdk/ui/swift-ui/
  - Jetpack Compose components: https://docs.expo.dev/versions/latest/sdk/ui/jetpack-compose/
  - Drop-in replacements: https://docs.expo.dev/versions/latest/sdk/ui/drop-in-replacements/
- Do not add third-party or other external UI controls. For controls not covered by Expo UI, use only options documented in Expo UI's Drop-in replacements.
- Prefer shared React Native implementations that work on iOS and Android. Use platform-specific files or checks only for necessary native behavior, and keep shared behavior and types aligned. Do not add web-specific features or target web parity unless explicitly requested.
- Respect safe areas, system bars, keyboard behavior, back navigation, orientation changes, and app lifecycle on both platforms. Keep layouts usable across phone and tablet sizes.
- Make interactive elements accessible to VoiceOver and TalkBack with meaningful labels, roles, and state, logical focus order, sufficient contrast and touch targets, and support for text scaling.
- Keep interactions responsive; use haptics sparingly for meaningful actions and guard platform-specific APIs. Make motion purposeful, interruptible where appropriate, and respectful of reduced-motion preferences.
- Keep player UI touch targets large and accessible. Player overlays must not block core gestures unintentionally.
- Prefer native-feeling controls and iconography from `@expo/vector-icons`.
- Preserve haptics guards through `isHapticsSupported()` before calling Expo Haptics.
- For settings, keep rows scannable and predictable; avoid marketing-style copy.
- Respect platform differences with `Platform.select`, `utils/platform.ts`, and existing player abstractions.

## Streaming And Playback Rules

- Preserve support for both `movie` and `series` content.
- Preserve add-on protocol compatibility for manifests and stream endpoints.
- For streams, handle direct URLs, `infoHash`, `magnet`, `magnetLink`, and optional embed fields where existing flows support them.
- Resolve torrent streams through the embedded rqbit engine before playback. No external torrent server is required; foreground execution is currently required.
- For series torrents, maintain season/episode file selection behavior and graceful fallback.
- Keep subtitle support compatible with OpenSubtitles downloads and direct subtitle URLs.
- Keep playback errors visible to users through the existing alert/error UI patterns.

## Native And Build Rules

- Be careful with `app.json`, `eas.json`, `.github/workflows/`, and Expo plugin changes. They affect builds and releases.
- Do not edit generated native folders unless they are intentionally present and owned by the repo.
- Changes under `plugins/ksplayer-bridge/` can affect iOS compilation; verify with iOS build tooling when practical.
- Keep Android cleartext/local-network behavior aligned with the current streaming-server requirements.
- Do not change bundle identifiers, EAS project IDs, update URLs, or app ownership unless explicitly requested.

## Verification Guidance

- Tests are optional and should only be added or run when explicitly requested or when they are the clearest low-cost verification.
- For TypeScript/API shape changes, prefer `npx tsc --noEmit`.
- For route, UI, and player changes, use type-checking plus a manual iOS and Android verification note when device runs are not practical.
- For build/config changes, run the relevant build command when practical.
- If verification is skipped, state why and describe the path that should be manually checked.

## Security And Privacy

- Treat `.env`, API keys, service credentials, and JSON key files as sensitive. Do not print or copy their values into docs, tests, or logs.
- Do not introduce new committed secrets.
- Keep third-party API errors user-safe and developer-informative.
- Avoid expanding permissions, network security exceptions, or arbitrary-load settings unless needed for a user-approved platform requirement.

## Review Checklist

Before finishing, check:

- The change is scoped to the requested behavior.
- Code is readable, maintainable, debuggable, and easy for a newcomer to follow.
- TypeScript/build verification was run when practical, or the reason it was skipped is documented.
- Any new async path has loading, error, and empty states where user-facing.
- iOS and Android behavior, accessibility, and performance are considered; web is not a supported target.
- Persistent storage keys and route params are backward compatible.
- No unrelated files or generated artifacts were modified accidentally.
