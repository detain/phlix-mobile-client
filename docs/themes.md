# Themes on the mobile client

_S-mobile-once-38 (finding `phlix-mobile-once-038`): which themes actually
render on this client, and what the theme row in Settings writes._

## The doors (zero new wire surface)

- **Read the selection:** `GET /users/me/settings` → `theme` (a theme id or
  empty). Reuse of the existing `UserManager.getSettings()` door.
- **Persist the selection:** `PUT /users/me/settings` with the single key
  `{theme: "<id>"}` — the server accepts ONLY a built-in id or an enabled
  plugin slug (anything else is a 400, which the settings sheet reverts +
  alerts). Same optimistic-mirror/revert law as the language rows.
- **Discover installed themes:** `GET /themes` →
  `{themes: [{id, name, dark, extends, tokens, source, builtIn}]}` (server
  only; authenticated). No hub equivalent exists — a hub-targeted build gets
  a 404 and the gallery degrades silently to the built-ins.

## Which plugin themes render on mobile

The mapping lives in `src/theme/serverTheme.ts` (the law, with its pins in
`src/theme/__tests__/serverTheme.test.ts`):

- **Built-ins** (`nocturne`, `daylight`, `midnight` — tripwire-pinned against
  the `@phlix/tokens` package): full native rendering. Their palettes come
  straight from the shared token maps.
- **Gallery-listed plugin themes** (a UI-theme plugin installed AND enabled on
  the server): render by extending-chain layering — the plugin's own `tokens`
  overlay its `extends` parent (recursively; cycles are cut), rooted at a
  built-in. Values are adopted per slot only when renderable on React Native
  (hex `#rgb/#rgba/#rrggbb/#rrggbbaa` or an `rgb()/rgba()` literal; `var()`
  and CSS-math strings lose their slot to the base theme, never poison the
  paint). So a plugin theme renders exactly as far as its layered map carries
  the slots mobile consumes (`--bg`, `--surface`, `--surface-2`, `--text`,
  `--text-muted`, `--text-subtle`, `--text-faint`, `--accent`,
  `--accent-text`, `--accent-soft`, `--text-on-accent`, `--success`,
  `--warning`, `--error`);
  anything it does not define is inherited from the chain base (Nocturne by
  default).
- **A stored id the server does not know** (plugin since uninstalled or
  disabled): Nocturne renders, and the Appearance section shows a disclosure
  note naming the saved id. Nothing is silently rewritten — the saved value
  only changes when the user picks again.
- **No selection / unreachable server / hub build:** the boot palette
  (`src/theme/tokens.ts` `colors`) stays; the effective-theme read and the
  gallery read are both best-effort and never throw.

## Mechanics

- `themeManager.applyEffectiveTheme()` runs as a fire-and-forget door on every
  VERIFIED login path (`login()` success and the verified `checkAuth()` arm)
  — the "effective theme applied at login" law. It reads the server's
  `theme`, resolves the palette (fetching the gallery only when the id is not
  a built-in), and writes the whole bundle — id + palette + disclosure note +
  dark flag — in ONE `useSettingsStore.setServerThemeState()` update.
- On sign-out the live paint is dropped (`resetServerThemeLive()`) so a second
  account can never inherit the first one's rendering; the stored id mirror
  (`serverTheme`) is device-global like `serverUrl` and survives until the
  next account's effective-theme read replaces it.
- The `dark` flag follows the server gallery field when it is a real boolean,
  otherwise built-ins (`daylight` is the only light one), otherwise dark.
- Wire ids only: the picker always sends the theme `id`, never the display
  `name` (the console client's proven id-vs-name law).

## Chrome wiring (S-mobile-once-38b)

- React Native 0.88's `StatusBar` keeps a DECLARATIVE props stack (each
  mounted `<StatusBar>` pushes on mount, pops on unmount) and tracks only
  `barStyle`/`hidden` — the legacy Android `backgroundColor`/`translucent`
  props were removed from the component and its stack entirely, and the
  imperative `set*` methods are documented as overridden by any later
  mount/unmount. There is therefore no single-site imperative trick: the
  theme must flow through the app's two declared doors.
- Those doors now consume `src/theme/useTheme.ts`: `App.tsx` (root) and
  `SafeContainer.tsx` (per-screen — 90 mounted JSX doors across 35 files,
  `src/`, measured 2026-12-04) declare
  `barStyle = barStyleForShell(serverThemeDark)` live — dark shells
  (Nocturne/Midnight/every plugin by default) keep `light-content` icons,
  Daylight flips to `dark-content`. At boot the store defaults reproduce the
  pre-38b static `barStyle="light-content"` posture byte-for-byte (pinned).
- The themed shell itself reaches pixels through the mounted View:
  SafeContainer's default `backgroundColor` is now the live palette's
  `appBackground` (boot `#0f0f1a`, identical to the old literal; an explicit
  caller color still wins). `PlayerScreen`'s own `<StatusBar hidden />` is
  fullscreen intent, not chrome theming, and stays untouched.
- Palette consumers still on the static `colors` token object are untouched
  by design — new doors read `useThemePalette()` and app surfaces adopt it
  incrementally file-by-file (the MW-123 hex ratchet drives conversion).
