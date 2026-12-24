# Contributing to Phlix Mobile

The ground rules for this repo — layout, wire law, the store-vs-stores trap,
the command canon — live in [AGENTS.md](AGENTS.md) (and its condensed
regeneration [CLAUDE.md](CLAUDE.md)); architecture detail is in
[DEVELOPER.md](DEVELOPER.md), and setup, build and deployment in
[README.md](README.md). This file collects the contribution duties a
first-time human contributor otherwise has to infer from those files and the
git log.

## Pull requests

Open a PR against `master`. CI (`test.yml`) runs on every push and pull
request: `tsc` type check, ESLint, the copyright-header check, the
Podfile.lock sync check, the security audit gate, and the Jest suite. Run the
same gates locally before pushing:

```bash
npm test
npm run lint
npm run typecheck
```

## Commit subjects

One logical change per commit, subject shaped `<type>: <summary>` with type
from `fix`, `feat`, `refactor`, `test`, `docs`, `chore`. Changes landing from
the estate review queue carry the full step id in parentheses at the very end
of the subject line (e.g. `(phlix-mobile-client__once::S-monce-019)`) — that
tag is how the board finds the landing.

## CHANGELOG duty

Every landed change prepends one entry to [CHANGELOG.md](CHANGELOG.md) under
`## [Unreleased]`, shaped `### Type — subject — YYYY-MM-DD`, naming the
finding IDs it cures. History stays verbatim: never edit an old entry, add a
fresh one.

## Version duty

The root `package.json` `"version"` is the single source of truth. Bump it
with `npm version <patch|minor|major> --no-git-tag-version`; Android follows
automatically (its build reads `package.json`), but iOS needs the four literal
`MARKETING_VERSION` / `CURRENT_PROJECT_VERSION` settings in
`ios/PhlixMobile.xcodeproj/project.pbxproj` (both targets) updated in the
same commit — `src/__tests__/versionSync.test.ts` fails the suite the moment
they drift. See README §Versioning.

Then cut the release tag on that commit: `git tag -a v<version>` (annotated,
named exactly `v` + the package.json version) and `git push origin v<version>`
once — never move a pushed `v*` tag. That tag is the ref the release
checklist's "since last release" diffs resolve against; see
docs/signing.md §Release Tag Procedure.<!-- S-monce-038 -->
