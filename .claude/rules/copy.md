---
paths:
  - src/screens/**
  - src/components/**
  - src/i18n/**
---

# Copy Style Law

User-facing strings follow one law. The `en.json` catalog is the reference
posture (keyed copy is sentence-case and ends sentences with '.'); un-keyed
inline copy must not disagree with it by construction.

- **Terminal punctuation**: a user-facing sentence ends with '.'. Labels,
  buttons, placeholders and caption fragments do not. The fallbacks handed
  to `apiErrorMessage(err, '...')` are sentences — give them the period
  ('Failed to load video.', 'Transcode failed.').
- **Alert titles**: the failure family is '<Action> failed' in sentence
  case — 'Settings failed', 'Sessions failed', 'Revoke failed', 'Add
  failed'. Title Case ('Settings Failed') is banned. A title must carry a
  fact the body doesn't: never a bare 'Success' — fold the fact into the
  title ('Signed in to Hub') and drop a body that only repeats it.
- **Quotation marks**: interpolated user data rides inside curly quotes
  “...” — never straight `"..."` (write `Sign out of “Living Room”?`).
  Apostrophes stay `&apos;` in JSX text and `'` in string literals; a
  typographic-apostrophe pass is deferred until a second catalog ships.
- **Field labels**: sentence case — 'Watch group name', 'Public watch
  group', 'Watch group code', 'Password (optional)'. Title Case field
  labels are banned.
- **Product nouns**: keep their capitalization inside sentences — the rail
  titled 'Continue Watching' is 'your Continue Watching row', never a
  lowercased 'continue-watching rows'.
- **'TV shows'**: the one written form of the noun is 'TV shows' (docs
  law), in placeholders and sentences alike — never bare 'shows'.
