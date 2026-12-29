# Signing Guide

This document describes how to sign the Phlix Mobile client for both iOS and Android release builds.

## Why Signing Is Required

Code signing cryptographically authenticates the identity of the application publisher and ensures that the binary has not been tampered with since it was signed.

- **iOS**: Apple requires all apps distributed outside the App Store (including Ad Hoc and Enterprise distributions) to be signed with a valid Apple Distribution Certificate and provisioning profile.
- **Android**: Android requires APKs and AABs to be signed before they can be installed on devices or published to the Google Play Store.

---

## iOS Signing

### Prerequisites

- An active **Apple Developer Program** membership ([developer.apple.com](https://developer.apple.com))
- A Mac with **Xcode** installed
- An **App-Specific Password** for your Apple ID (required for CI signing)
- A **Distribution Certificate** (`.p12` file)
- A **Provisioning Profile** (`.mobileprovision` file)

### Required Credentials

| Credential | Purpose |
|---|---|
| Apple ID | Authentication with Apple developer services |
| App-Specific Password | Used by CI to authenticate Apple ID |
| Distribution Certificate (`.p12`) | Code signing identity — contains private key + certificate |
| Provisioning Profile (`.mobileprovision`) | Grants permission to install/publish the app for specific devices or distribution types |

### Types of Distribution Certificates

| Type | Use Case |
|---|---|
| **Apple Distribution** | App Store Connect submissions and Ad Hoc/Enterprise distribution |
| **Developer** | Internal testing only (not for release) |

### Step-by-Step Manual Signing

#### 1. Export or Import Your Certificate

If you have a certificate on another Mac, export it:

```bash
# Export from Keychain Access
# security(1) grammar: -k takes the KEYCHAIN path (optional — omit to search
# the default keychain list), the identity is selected with -s, and the class
# passed to -t is 'identities'.
security export -k ~/Library/Keychains/login.keychain -t identities -s "Apple Distribution: Your Name (TEAMID)" -f pkcs12 -o cert.p12
```

To import a certificate on a new machine:

```bash
security import cert.p12 -k ~/Library/Keychains/login.keychain
```

#### 2. Obtain or Renew a Provisioning Profile

1. Go to [developer.apple.com → Certificates, Identifiers & Profiles](https://developer.apple.com/account/resources/profiles)
2. Create a new **Provisioning Profile**:
   - Type: **App Store** (for TestFlight/App Store) or **Ad Hoc** (for direct device testing)
   - App ID: Select the App ID matching your bundle identifier (`com.phlixmobile.PhlixMobile` — the value committed in `ios/PhlixMobile.xcodeproj/project.pbxproj` `PRODUCT_BUNDLE_IDENTIFIER`; note: the Android `applicationId` is the shorter `com.phlixmobile` — the two are not the same string)
   - Select your Distribution Certificate
   - Add device UDIDs if using Ad Hoc
3. Download the `.mobileprovision` file

#### 3. Install the Provisioning Profile

```bash
# Copy to ~/Library/MobileDevice/Provisioning Profiles/
cp your_profile.mobileprovision ~/Library/MobileDevice/Provisioning\ Profiles/
```

#### 4. Archive and Export via the Xcode GUI

1. Open `ios/PhlixMobile.xcworkspace` (created by `pod install` — only the `.xcodeproj` is committed) in Xcode
2. Select the **PhlixMobile** scheme → **Product** → **Archive**
3. In the Xcode Organizer, select your archive and click **Distribute App**
4. Choose your distribution method (App Store Connect / Ad Hoc / Enterprise)
5. Select the signing identity and provisioning profile
6. Complete the export

Alternatively, configure signing in the Xcode project directly:

- **Signing & Capabilities** tab: Set "Automatically manage signing" = OFF for manual control
- Set Code Signing Identity → Release → "Apple Distribution: Your Name (TEAMID)"
- Set Provisioning Profile → your profile

> **What the committed project actually carries** (M-MOBILE-21, review
> mobile__devops MIN-4): the project ships **half-manual** — the app target
> configurations set `"CODE_SIGN_IDENTITY[sdk=iphoneos*]" = "iPhone Developer"`
> (a deprecated generic identity; `project.pbxproj:321,406`) and define **no
> `DEVELOPMENT_TEAM` and no `CODE_SIGN_STYLE`** anywhere (greps: zero hits).
> CI never exercises any of it (all three `build-ios.yml` compile legs —
> steps 'Build iOS (Debug)', 'Build iOS (Release)', 'Build iOS (Release,
> device slice, unsigned)' — pass `CODE_SIGNING_ALLOWED=NO`; compile gates
> only). So the first real manual archive on your machine must explicitly
> set your team and your distribution identity — leaving the committed values
> in place means Xcode/codesign picks an identity that no longer exists on
> modern Apple programs, which is exactly the "no profiles / identity not
> found" class below.<!-- S-mobile-once-47 -->

#### 5. Build a Signed IPA (Manual)

This is a two-step process: first the `archive` action produces a signed
`.xcarchive`, then the separate `-exportArchive` action repackages that
archive into an `.ipa`. A single `xcodebuild` invocation cannot do both —
`-exportArchive` is a distinct action that requires an archive that already
exists on disk, so `-archivePath` on its own (without the `archive` action)
builds nothing to export.

```bash
cd ios

# 1. Archive — produces build/PhlixMobile.xcarchive
xcodebuild -workspace PhlixMobile.xcworkspace \
  -scheme PhlixMobile \
  -configuration Release \
  archive \
  -archivePath build/PhlixMobile.xcarchive \
  CODE_SIGNING_ALLOWED=YES

# 2. Export — reads the .xcarchive produced above and writes the .ipa
xcodebuild -exportArchive \
  -archivePath build/PhlixMobile.xcarchive \
  -exportOptionsPlist exportOptions.plist \
  -exportPath build/ipa
```

As a GUI alternative to both steps, Xcode's **Product → Archive** menu runs
the archive action and the Organizer window (**Window → Organizer → Distribute
App**) performs the export with the same options — see step 4 above for the
click-through flow.

Create `exportOptions.plist` (in the `ios/` directory, next to the workspace) before step 2:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>method</key>
    <string>app-store</string>
    <key>signingCertificate</key>
    <string>Apple Distribution: Your Name (TEAMID)</string>
    <key>provisioningProfiles</key>
    <dict>
        <key>com.phlixmobile.PhlixMobile</key>
        <string>Your Provisioning Profile Name</string>
    </dict>
</dict>
</plist>
```

### CI Signing Configuration (When Ready)

When you are ready to wire CI to sign builds automatically:

1. Store the following as **GitHub Actions secrets** in the repository:
   - `APPLE_ID` — your Apple ID email
   - `APPLE_APP_SPECIFIC_PASSWORD` — app-specific password for your Apple ID
   - `APPLE_TEAM_ID` — your Apple Developer Team ID
   - `CERTIFICATE` — base64-encoded `.p12` distribution certificate
   - `CERTIFICATE_PASSWORD` — password for the `.p12` file
   - `PROVISIONING_PROFILE` — base64-encoded `.mobileprovision` file

2. In `.github/workflows/build-ios.yml`, add the steps below before the
   build. Import the certificate into a **dedicated build keychain** under
   `$RUNNER_TEMP`, not into the machine's `login.keychain`: the job does not
   know the login keychain's password, a key imported there outlives the job
   on self-hosted runners, and the login recipe left the decoded `.p12`
   sitting at the fixed, world-visible `/tmp/cert.p12` past its own import.
   A disposable keychain with a random per-job password keeps the exported
   private key's lifetime inside the build.

```yaml
- name: Import Certificate
  env:
    CERTIFICATE: ${{ secrets.CERTIFICATE }}
    CERTIFICATE_PASSWORD: ${{ secrets.CERTIFICATE_PASSWORD }}
  run: |
    KEYCHAIN_PATH="$RUNNER_TEMP/phlix-build.keychain"
    # Random per-job password: the keychain is disposable, so nothing needs
    # to be stored or added to the secrets list above.
    KEYCHAIN_PASSWORD="$(openssl rand -hex 32)"
    security create-keychain -p "$KEYCHAIN_PASSWORD" "$KEYCHAIN_PATH"
    security unlock-keychain -p "$KEYCHAIN_PASSWORD" "$KEYCHAIN_PATH"
    # Auto-lock after 30 idle minutes so the key is not left unlocked for
    # the life of the runner.
    security set-keychain-settings -t 1800 "$KEYCHAIN_PATH"
    security default-keychain -s "$KEYCHAIN_PATH"
    security list-keychains -d user -s "$KEYCHAIN_PATH" "$HOME/Library/Keychains/login.keychain-db"
    echo "$CERTIFICATE" | base64 -d > "$RUNNER_TEMP/cert.p12"
    security import "$RUNNER_TEMP/cert.p12" -k "$KEYCHAIN_PATH" \
      -P "$CERTIFICATE_PASSWORD" -T /usr/bin/codesign -T /usr/bin/codesign_allocate
    # Shred the decoded .p12 the moment the import consumes it.
    rm -f "$RUNNER_TEMP/cert.p12"
    # Runs AFTER the import — it applies to the key the import just placed.
    # See the set-key-partition-list note below for why it is mandatory.
    security set-key-partition-list -S apple-tool:,apple: -s \
      -k "$KEYCHAIN_PASSWORD" "$KEYCHAIN_PATH"

- name: Install Provisioning Profile
  env:
    PROVISIONING_PROFILE: ${{ secrets.PROVISIONING_PROFILE }}
  run: |
    echo "$PROVISIONING_PROFILE" | base64 -d > ~/Library/MobileDevice/Provisioning\ Profiles/profile.mobileprovision

- name: Remove build keychain
  if: always()
  run: |
    # No-op on GitHub-hosted runners (the VM is destroyed at job end); this
    # matters on self-hosted Macs, where the redirects above and the
    # keychain file would otherwise outlive the build.
    security default-keychain -s "$HOME/Library/Keychains/login.keychain-db"
    security delete-keychain "$RUNNER_TEMP/phlix-build.keychain"
```

> **base64 portability (M-MOBILE-21, review mobile__devops MIN-4)**: these
> decode steps previously read `base64 --decode --output FILE`. That form is
> broken on BOTH platforms a reader would paste it into: GNU coreutils
> `base64` has no `--output` option at all (verified against `base64 --help`,
> coreutils 9.x), and the `/usr/bin/base64` macOS runners ship is BSD-derived
> with no GNU-style long options. `base64 -d` + shell redirection is the one
> invocation that decodes identically on GNU (ubuntu runners) and BSD
> (macos runners); keep it that way.

> **The dedicated keychain and `set-key-partition-list` are what make the
> import headless** (phlix-mobile-once-048): a private key imported without
> a partition list is still guarded by a keychain ACL, so the first
> `codesign` that touches it asks for user approval — a GUI dialog nobody
> can click on a CI Mac, which surfaces as a build that hangs until its
> timeout. `-S apple-tool:,apple:` grants Apple's signing tools that access
> without a prompt, and it must run after `security import` because it
> applies to the key the import just placed. Belt-and-braces in the recipe
> above: the decoded `.p12` is removed immediately after import, the
> keychain auto-locks after 30 idle minutes, and the `Remove build keychain`
> step reverses the `default-keychain`/search-list changes on self-hosted
> runners. Honest framing, same posture as the `CODE_SIGNING_ALLOWED=NO`
> note above: this recipe is **not exercised by this repository's CI today**
> (all three `build-ios.yml` compile legs — steps 'Build iOS (Debug)',
> 'Build iOS (Release)', 'Build iOS (Release, device slice, unsigned)' — pass
> `CODE_SIGNING_ALLOWED=NO` and sign nothing) and
> could not be executed for verification in this environment (macOS-only;
> no runner available), so validate it on a Mac before trusting a signed
> release build to it.<!-- S-mobile-once-48 -->

3. Remove `CODE_SIGNING_ALLOWED=NO` from the release build step and provide `EXPORT_OPTIONS_PATH` pointing to a plist with `method`, `signingCertificate`, and `provisioningProfiles` entries.

> **Note**: Signing configurations that require private keys and certificates are intentionally **not hardcoded** in the repository. Store all secrets in GitHub Actions secrets or a proper secrets manager.

### Known Issues

- **"No profiles for bundle identifier"**: Ensure the provisioning profile's App ID matches the Xcode project's bundle identifier exactly.
- **"Certificate identity not found"**: The distribution certificate has not been imported into the machine's Keychain, or it has expired.
- **Expired certificates**: Apple Distribution certificates expire after 3 years. Renew in Apple Developer portal and re-sign any in-flight builds.

---

## Android Signing

### Prerequisites

- A **Java Keystore** (`.jks` or `.pkcs12`) file containing your release signing key
- The **key alias**, **keystore password**, and **key password** for the signing key

### Required Credentials

| Credential | Purpose |
|---|---|
| Keystore file (`.jks` / `.pkcs12`) | Contains the private key used to sign APKs/AABs |
| Key alias | Identifies the specific key within the keystore |
| Keystore password | Password that protects the keystore file |
| Key password | Password that protects the private key (may be same as keystore password) |

### Creating a New Signing Key

If you do not yet have a keystore:

```bash
keytool -genkey -v -storetype PKCS12 \
  -keyalg RSA -keysize 2048 -validity 10000 \
  -keystore my-release-keystore.p12 \
  -alias phlix-signing-key \
  -storepass <keystore-password> \
  -dname "CN=Phlix, O=Phlix, C=US"
```

> **PKCS12, not JKS** (mobile-once-035): `-storetype PKCS12` writes the
> standard format Google recommends for new signing keys; JKS is the legacy
> Java-only format. A PKCS12 keystore protects the private key with the
> keystore password — there is no separate key password to pass or store —
> and both `apksigner` and Gradle read `.p12` files directly.

### Step-by-Step Manual Signing

> **Read this first** (M-MOBILE-21, review mobile__devops MIN-4; wiring state
> moved by phlix-mobile-client__native::S-mnative-022): `buildTypes.release` in
> `android/app/build.gradle` now signs through the **`KEYSTORE_*` availability
> gate** described in *Stable-Sideload / Store Release Signing* below. With the
> four variables unset — which is what this repo's CI has today, because no
> workflow supplies a keystore secret — the release build **debug-signs**, so
> `assembleRelease` emits an installable, debug-signed **`app-release.apk`**,
> never an `app-release-unsigned.apk`. What the 'Upload Release APK artifact'
> step in `.github/workflows/build-android.yml` uploads is precisely that
> debug-signed `app-release.apk` — an unsigned artifact never exists there.
> Set the four variables and the same command emits an APK already signed with
> your release key. The manual align-then-`apksigner` walkthrough below
> therefore applies only to an APK that arrives unsigned from somewhere else
> (a re-sign of a third-party build); it is no longer the route to a store
> artifact, and it never requires editing `build.gradle` — there is nothing to
> remove, only env to set.<!-- S-mobile-once-47 --><!-- S-mnative-022 -->

#### 1. Build the Release APK

```bash
cd android
./gradlew assembleRelease
```

An unsigned APK exists **only** when the release build type carries no signing
config at all — a state this repo's Gradle cannot reach: unset `KEYSTORE_*`
debug-signs the artifact, a fully-set contract release-signs it (see the
read-this-first note). If an APK you obtained elsewhere lands here unsigned, it
is at:
`android/app/build/outputs/apk/release/app-release-unsigned.apk`

(If Gradle signed the build — debug-signed or release-signed — you get a signed
`app-release.apk` and there is nothing to sign below; verify the identity you
actually got with `apksigner verify --print-certs`.)

> **Why align FIRST, and why `apksigner` (mobile-once-035)**: the order of
> these steps is load-bearing. `zipalign` shifts entry offsets inside the
> archive, and the APK Signature Scheme v2/v3 blocks sign the whole file —
> so aligning **after** signing breaks v2/v3, and the only signature that
> survives a post-signing re-align is the v1 (JAR) signature. That is
> exactly what the old jarsigner-then-zipalign recipe shipped: a **v1-only
> APK**. `jarsigner -verify` reads the v1 block and still reports such an
> APK green, but Android 11+ (API 30+) refuses to **install** an APK whose
> `targetSdkVersion` is 30 or higher unless it carries v2 or better — and
> this app targets SDK 36 (`android/build.gradle:9`, `targetSdkVersion =
> 36`). The old order therefore produced releases that verified clean in
> the terminal and could not be installed on any modern device. Sign with
> `apksigner` AFTER aligning: it applies v1+v2+v3 over the final aligned
> bytes, and `apksigner verify` checks the schemes that actually gate
> installation.

#### 2. Align the APK

```bash
zipalign -p -f 4 app-release-unsigned.apk app-release-aligned.apk
```

`-p` page-aligns uncompressed shared libraries (required since
`targetSdkVersion` 29+) and `-f` forces re-alignment of an already-aligned
input; 4 is the mandatory entry-alignment value.

#### 3. Sign the APK

```bash
apksigner sign --ks /path/to/my-release-keystore.p12 \
  --ks-key-alias phlix-signing-key \
  --ks-pass pass:<keystore-password> \
  app-release-aligned.apk
```

`apksigner` ships in `$ANDROID_HOME/build-tools/` (30.0.0 or later — put
that directory on `PATH`). It signs `app-release-aligned.apk` in place and
writes the signature padding to a sibling `.idsig` file; keep the `.idsig`
beside the APK if you ever rotate signing keys. A PKCS12 keystore protects
the key with the keystore password, so there is no separate `--key-pass`.

#### 4. Verify the Signature

```bash
apksigner verify --print-certs app-release-aligned.apk
```

Add `--verbose` to see exactly which scheme versions are present (a
release APK for this app must list v2 or v3, never v1 alone).
`--print-certs` names the signing certificate, so you can confirm the
artifact carries YOUR release key identity — not the debug key — before
publishing.

#### 5. Build a Signed AAB (For Google Play Store)

If you need an AAB instead of an APK:

1. Point Gradle at your keystore through the env contract — **do not add a
   `signingConfigs.release` block with a literal path and passwords** (the
   shape this document used to recommend here; it puts a secret in the tree,
   which *Plaintext secrets stay out of the working tree* below forbids). The
   wiring already exists in `android/app/build.gradle`; see step 3 of
   *Stable-Sideload / Store Release Signing* for the four variables and the
   fail-loud gate that reads them:

```bash
# Any absolute path OUTSIDE the checkout — $RUNNER_TEMP is the CI form; on a
# local machine use a directory that git can never see (docs below).
export KEYSTORE_FILE="$HOME/secrets/app-signing.p12"
export KEYSTORE_PASSWORD='<keystore-password>'
export KEYSTORE_ALIAS='phlix-signing-key'
export KEYSTORE_KEY_PASSWORD='<keystore-password>'    # PKCS12: same value
```

2. Build the AAB:

```bash
./gradlew bundleRelease
```

The signed AAB is output to: `android/app/build/outputs/bundle/release/app-release.aab`

### Stable-Sideload / Store Release Signing — `KEYSTORE_*` env-driven recipe

**Honest state of the committed build (phlix-mobile-once-022; wiring landed by
phlix-mobile-client__native::S-mnative-022):** `buildTypes.release` in
`android/app/build.gradle` reads the `KEYSTORE_*` environment contract described
below and swaps identity on it — all four values present (and a keystore that
exists at an absolute path) means a real release signature, none present means
the committed `signingConfigs.debug`. What is **still** absent is the secret,
not the machinery: this repo's CI supplies no keystore and no workflow triggers
on version tags, so every artifact Actions publishes today is the debug-signed
sideload APK. That is deliberate for the sideload artifact (an unsigned APK
cannot be installed at all), but the runner's debug keystore is
**per-machine**: consecutive rolling-`latest` APKs built on different runners
carry different signatures, so sideload upgraders must uninstall + reinstall
between builds. The cure for both the sideload churn and any Play Store build is
ONE durable keystore fed into the gate that now exists — provisioning it is an
owner action, and until it lands every build you produce is debug-signed.

1. Store these as **GitHub Actions secrets** (the `KEYSTORE_*` names are
   the environment contract Gradle reads):
   - `KEYSTORE_FILE` — base64-encoded keystore (`.jks` / `.pkcs12`)
   - `KEYSTORE_PASSWORD` — keystore password
   - `KEYSTORE_ALIAS` — signing key alias
   - `KEYSTORE_KEY_PASSWORD` — signing key password

2. Add a `Create Keystore` step to `.github/workflows/build-android.yml`
   before the release build. It decodes the keystore under `$RUNNER_TEMP`
   — the job temp directory, which lives **outside the repository
   checkout** — and hands the absolute path to Gradle through the env
   contract:

```yaml
- name: Create Keystore
  env:
    KEYSTORE_FILE: ${{ secrets.KEYSTORE_FILE }}
  run: echo "$KEYSTORE_FILE" | base64 -d > "$RUNNER_TEMP/app-signing.jks"

- name: Assemble signed release
  env:
    KEYSTORE_FILE: ${{ runner.temp }}/app-signing.jks
    KEYSTORE_PASSWORD: ${{ secrets.KEYSTORE_PASSWORD }}
    KEYSTORE_ALIAS: ${{ secrets.KEYSTORE_ALIAS }}
    KEYSTORE_KEY_PASSWORD: ${{ secrets.KEYSTORE_KEY_PASSWORD }}
  run: cd android && ./gradlew bundleRelease
```

3. **Already wired — nothing to add to `android/app/build.gradle`.** The gate
   lives at the top of that file (S-mnative-022) and is evaluated at
   *configure* time, alongside the versionCode identity guard, so a hand-run
   `./gradlew` cannot bypass it. Its shape, in the file's own words:

```groovy
// ONE evaluation, three consumers — signingConfigs.release,
// buildTypes.release, and the lint gate — so they can never disagree
// about the identity of this build.
def phlixKeystoreEnv = [ /* the four KEYSTORE_* names via System.getenv */ ]
def phlixKeystorePresent = /* the entries whose value is non-empty */
def phlixReleaseSigningReady = phlixKeystorePresent.size() == 4

if (phlixKeystorePresent.size() > 0 && phlixKeystorePresent.size() < 4) {
    throw new GradleException('KEYSTORE_* signing env is partially set — …')
}

signingConfigs {
    release {
        if (phlixReleaseSigningReady) { /* storeFile / storePassword / keyAlias / keyPassword */ }
    }
}
buildTypes {
    release {
        signingConfig phlixReleaseSigningReady ? signingConfigs.release : signingConfigs.debug
    }
}
lint {
    checkReleaseBuilds phlixReleaseSigningReady   // re-armed under the same gate
}
```

   Three properties worth knowing before you set the variables:

   - **Fail-loud on a PARTIAL set.** 1–3 of the four values abort configuration
     naming which are present and which are missing. A half-wired keystore must
     not silently fall back to debug signing and publish a "release" artifact
     under the wrong identity — the signing key IS the sideload upgrade
     identity.
   - **Empty counts as absent, not as partial.** An unprovisioned GitHub
     Actions secret arrives in `env` as an empty string, so a workflow that
     maps all four keys before the owner has filled them in still lands on the
     debug arm instead of breaking the build.
   - **`signingReport` is idempotent.** With no secrets set, the
     `signingConfigs.release` block declares nothing, Gradle writes nothing and
     throws nothing: `./gradlew signingReport` answers with the debug identity,
     the same answer on the second run as on the tenth. Only a partial set, a
     relative `KEYSTORE_FILE`, or a fully-set contract naming a file that is not
     on disk aborts configuration — the latter two are precisely the "secret is
     absent" cases that would otherwise surface as a half-signed or unbuildable
     artifact deep inside packaging.

`KEYSTORE_FILE` must carry an **absolute** path (a relative name
re-anchors against the module directory inside the checkout); never
hardcode a password in the Gradle file itself.

> **Sideload cutover: the first real-signed build replaces, it does not update**
> (phlix-mobile-client__native::S-mnative-022). Every `latest` APK shipped so far
> was signed by whatever per-runner debug keystore built it, so a device holding
> one of them refuses the first build signed with the durable release key
> (`INSTALL_FAILED_UPDATE_INCOMPATIBLE`, signature mismatch) — Android matches
> upgrades on the signing identity, not on the version stamp. This is a **one-time**
> cost, and it is smaller than the churn it ends: today the same refusal fires on
> *every* upgrade that happens to land on a different runner, whereas after the
> cutover one uninstall + reinstall per device moves it onto the key that never
> changes again. Plan the announcement around it — the release notes for the first
> real-signed build must tell sideload users to uninstall the old build before
> installing (the workflow's `latest` notes already carry that instruction for the
> debug-to-debug case; the same wording serves this one). Two rules keep the
> identity durable from then on: the keystore is backed up as a production secret
> (the note below), and the key is never rotated in place — a new key is a new
> cutover with the same uninstall cost.

> **Plaintext secrets stay out of the working tree (phlix-mobile-once-024)**: an earlier revision of this recipe wrote `app-signing.jks` and `keystore.properties` into the repo root (the step's default working directory), leaving **both signing passwords in plaintext inside the checked-out tree** — where build globs, path-keyed caches, and `actions/upload-artifact` scans can sweep them into logs or published artifacts. `$RUNNER_TEMP` is job-scoped, sits outside the checkout, and is deleted by the runner when the job ends, so confining the keystore there caps the secrets' lifetime at the build itself. The env contract above carries the two passwords as process environment, never as files in the tree. As belt-and-braces for hand-run drift, `.gitignore` carries a `keystore.properties` entry — `git check-ignore keystore.properties` confirms the path — so even a file dropped into the tree by an ad-hoc local run can never be staged.<!-- S-mobile-once-29 -->

> **Note**: Never commit a keystore file or raw credentials to version control. The `.jks` file should be generated locally (see *Creating a New Signing Key*) and the CI step decodes it from a secret at runtime. Because the signing key IS the sideload upgrade identity, back the keystore up with the same urgency as a production secret — a lost key means every installed app must be uninstalled and reinstalled under a new identity (for Play, only pre-enrolled App Signing can bridge the change).

### Store bring-up: the separate lane, and what the CI probe already de-risked (phlix-mobile-once-025)

A Play Store build (a real keystore + a shrunk, optimized AAB) remains its
own bring-up lane — this document is that lane's runbook, and the honest
state after this section is:

- **Signing machinery: IN the repo; the secret is not.** `android/app/build.gradle`
  reads the four `KEYSTORE_*` variables and gates on them (S-mnative-022), so a
  store build is now an owner provisioning action plus the CI step above — not a
  Gradle edit. No workflow supplies those variables and no workflow triggers on
  version tags yet, so every artifact CI publishes today is still debug-signed
  and unminified. `checkReleaseBuilds` rides the same gate: it stays `false`
  while the build debug-signs (the sideload lane must not die on the
  `ReleaseLifecycle` finding it exists to allow) and flips `true` the moment a
  real keystore is wired, which re-arms `lintVitalRelease` on the store path.
  The `ReleaseLifecycle` suppression stays disabled-by-id either way — one
  targeted suppression, not a gag order (review M-MOBILE-22).
- **Shrinking: property-gated and CI-exercised.** `android/app/build.gradle`
  derives `phlixEnableMinify` from `-PenableMinify`; default builds keep
  `minifyEnabled false`, so the rolling sideload artifact is unchanged. The
  `android-r8-probe` job in `.github/workflows/build-android.yml` runs
  `assembleRelease -PenableMinify` on every push: the first real R8
  exercise against this dependency graph happens in CI, not on the store
  bring-up afternoon, and `android.enableR8.fullMode=true`
  (`android/gradle.properties`) governs that path with real effect. A red
  probe leg means the R8 rules (`proguard-rules.pro`) need work — that is
  precisely this lane's bring-up debt surfacing early, never a reason to
  weaken the probe.
- **Producing the store AAB** once the keystore is wired: run
  `./gradlew bundleRelease -PenableMinify` with the four `KEYSTORE_*`
  environment values set — the same property the probe leg exercises, so by
  the time a store build happens it is a re-run, not a first run.

### Known Issues

- **"Keystore was tampered with, or password was incorrect"**: The keystore password or key password is wrong. Double-check the credentials.
- **"Single JAR signature" warning**: The APK carries only a v1 (JAR) signature — the signature `jarsigner` produces. It verifies green but will not install on Android 11+ at this app's targetSdk 36; re-sign with the align-then-`apksigner` flow above rather than re-running `jarsigner` with different flags.
- **Missing upload key for Google Play**: If you lose your signing key, Google Play App Signing can help recover — but only if you enrolled in Play App Signing before the issue occurred.

---

## Release Checklist

Check the following before cutting each release, in addition to the signing steps above.

### Release Tag Procedure (phlix-mobile-once-046)

Rows below diff "since the last release" — that is only operable when a
release has a real ref to diff against. Until now it had none: the repo's
only tag is the rolling `latest`, which `release-latest` in
`.github/workflows/build-android.yml` force-moves to the current tip on
every green master push — a build pointer, never a release ref. The law
below makes the diff base exist.

**Law: every version bump gets an annotated semver tag `v<version>`
aligned with `package.json`, cut on the bump commit and pushed once.**

1. **Cut the bump as one commit.** Run
   `npm version <patch|minor|major> --no-git-tag-version` — the flag is
   mandatory: bare `npm version` auto-commits `package.json`/lock and
   tags *that* commit before the four iOS `MARKETING_VERSION` /
   `CURRENT_PROJECT_VERSION` pbxproj literals and the About-screen string
   have moved, so its tag would point at a commit where
   `src/__tests__/versionSync.test.ts` is red. Update those literals in
   the same commit, move the accumulated `## [Unreleased]` CHANGELOG
   entries verbatim under a fresh `## [x.y.z] - YYYY-MM-DD` heading (the
   CHANGELOG preamble's release-cut discipline), and land the commit only
   after `npx jest src/__tests__/versionSync.test.ts --runInBand` is
   green. See README §Versioning.
2. **Tag the bump commit, annotated.**
   `git tag -a v<version> -m "phlix-mobile v<version>"` — the name is
   exactly `v` + the `package.json` version string; annotated, not
   lightweight, so the tag object carries the who/when of the cut.
3. **Push the tag once, immediately:** `git push origin v<version>`.
   Never move, re-cut or delete a pushed `v*` tag — a relocated release
   tag silently rewrites every "since last release" diff below.
4. **The rolling `latest` is unchanged.** CI keeps force-moving it on
   every green push; it stays a build pointer. Release diffs never use
   it.

Checklist rows resolve "the previous release tag" with
`git describe --tags --abbrev=0 --match 'v[0-9]*'`. Honest state: no `v*`
tag exists yet — the next version bump is the first cut and the proof of
this procedure. Until then, the transitional diff base named by the rows
below is the `latest` release's `target_commitish` as recorded *before*
the bump being checked (`gh release view latest --json targetCommitish`,
read before CI moves it), never the tag itself.<!-- S-monce-038 -->

- [ ] **Re-verify `relay.phlix.app` ownership.** The hub-relay lane builds its URL as `https://relay.phlix.app/relay/{serverId}` (see `src/store/hubStore.ts`, relay branch); that domain is an estate supply-chain pin. Confirm at each release that the domain is still registered to and controlled by the Phlix project (registrar/WHOIS record and DNS/TLS certificate issuer unchanged) before shipping, since a lapsed or transferred domain would receive relay traffic from every client built from that release.
- [ ] **Hosted demo/reviewer server is live and a clean-install login is proven.** The app's tier-3 default host `https://api.phlix.app` (`DEFAULT_SERVER_HOST` in `src/utils/serverLabel.ts`) is the designated store-reviewer demo server (S-monce-035, finding mobile-once-036; the story is README §Reviewer access). Before any store submission — and re-checked at every release that touches the login lane — confirm: (a) the host resolves and serves `/api/v1` with a seeded demo library, (b) the reviewer credentials recorded in App Store Connect review notes / Play Console testing tracks still log in (credentials live in the store consoles, never in this repo), and (c) a clean install with a BLANK Server field signs in end to end. Apple Review 2.1 rejects a login-gated app whose demo access does not work, and this repo cannot verify host liveness from CI — ticking this row is the human-with-infra check, and until it is ticked the default-host lane is design-only (README says so honestly).<!-- S-monce-035 (finding mobile-once-036) -->
- [ ] **Version bump — every published artifact needs a fresh, in-band stamp.** `package.json` "version" is THE single source: `npm version patch|minor|major` moves Android `versionName` and the derived `versionCode` together (`android/app/build.gradle:10-26`) and reddens `src/__tests__/versionSync.test.ts` until the iOS literals and the About-screen string follow. Monotonic-identity law (phlix-mobile-once-022/049): the versionCode packing reserves 3 decimal digits per band, so **minor/patch must stay 0..999** — `1.0.1000` would pack to the same stamp as `1.1.0` and break sideload install-over; the gate now fails loud (and also refuses a derived code past Android's 32-bit ceiling). Prerelease suffixes never move the versionCode (documented policy band: a beta shares its core release's stamp). Re-publishing the rolling-`latest` sideload APK without a bump is exactly the old frozen-`versionCode 1` failure this law exists to prevent — and since S-monce-032 that failure mode is automated away: every Actions build folds the CI run number into the sideload `versionName` as SemVer build metadata (`1.0.0+ci501`, derived in `android/app/build.gradle` from `GITHUB_RUN_NUMBER`), so consecutive `latest` publishes are always distinguishable and strictly ordered even between bumps. The store `versionCode` is untouched by the suffix (build metadata never carries precedence; the packing reads the raw package.json string), and a local hand build with no CI env keeps the plain `versionName`. The bump duty stands for anything that moves the store stamp. Then run `npx jest src/__tests__/versionSync.test.ts --runInBand` and ship only on green.<!-- S-mobile-once-27 --><!-- S-monce-032 -->
- [ ] **iOS: re-validate the app privacy manifest.** `ios/PhlixMobile/PrivacyInfo.xcprivacy` is wired into the app target's Copy Bundle Resources (`ios/PhlixMobile.xcodeproj/project.pbxproj`) so it lands at the `.app` root. Our pods link **statically** (`ios/Podfile` sets no `USE_FRAMEWORKS`), so since Apple's May 2024 enforcement, statically-linked pod code is evaluated against this **app-level** manifest — the per-pod `PrivacyInfo.xcprivacy` files under `node_modules` are NOT merged into the archive and cannot substitute for it. The required-reason set (FileTimestamp `C617.1`, UserDefaults `CA92.1`, SystemBootTime `35F9.1`) mirrors the RN 0.8x pod manifests vendored today; when a React Native upgrade or new pod starts touching another Apple required-reason API, extend this manifest in that same upgrade (and retire reasons the code no longer uses). Before uploading: `plutil -lint ios/PhlixMobile/PrivacyInfo.xcprivacy` on the mac builder, and confirm the built `.app` carries the file beside `Info.plist`. The collected-data declarations (Email Address, User ID, Device ID, Product Interaction — all linked to the user, non-tracking, app-functionality purposes) MUST match the App Store Connect privacy "nutrition label" on every release; label-vs-manifest drift is both a rejection vector and a disclosure-accuracy problem. Reconciliation duty: whoever changes `src/api/` payloads/headers or the login/register/device-identity flow re-checks the manifest and the ASC label together (the login password itself is not declared — it travels only to service that request and is retained server-side as a one-way hash).<!-- S-mobile-once-06 -->
- [ ] **Privacy record is current — `docs/PRIVACY.md` + `docs/data-safety.md`.** The worksheet rows must trace to their code cites for the four collection sites (the keychain vault `src/services/SecureStorage.ts`, the device UUID `src/api/deviceIdentity.ts`, `POST_NOTIFICATIONS`, and the cleartext lane in `android/app/src/main/AndroidManifest.xml`), and the policy text must match the transport reality on disk. If any of those files (or the notification surface / dial seams listed in the worksheet) changed since the last release, update both documents in that same change — their maintenance-law sections name the exact set — then re-read the privacy rows end to end for drift.<!-- S-mobile-once-31 -->
- [ ] **Store privacy forms == worksheet == reality.** With store access, reconcile the Google Play Data-Safety answers against `docs/data-safety.md` and the App Store Connect "nutrition label" against `ios/PhlixMobile/PrivacyInfo.xcprivacy` (the manifest row above carries the label-vs-manifest duty; this row closes the triangle against actual code). The worksheet rows that were OPEN (form treatment of vault credentials and passwords, in-transit wording where a user-supplied `http://` dial is possible by design) and every publication decision are the M34 owner-only answers enumerated as Q1..Q7 in `docs/PRIVACY.md` — they must be resolved before the FIRST public store listing and re-checked whenever a release changes data handling. **Ratified 2026-12-29 (owner ruling S-monce-036):** Q1–Q6 are answered AS RECOMMENDED and recorded dated in `docs/PRIVACY.md` "Owner decisions (M34)", and the `OPEN` markers of `docs/data-safety.md` are closed in place — this release reconciles the consoles against a fixed answer, not an open question; the row stays UNTICKED until a human with Console access files and verifies those answers, and the answers must be re-filed in the same change as any release that alters data handling.<!-- S-mobile-once-31 --><!-- S-monce-036 -->
- [ ] **Privacy-policy URL resolves.** Store listings require a live public policy URL. **Canonical URL recorded 2026-12-29 (owner ruling S-monce-036):** `https://detain.github.io/phlix-mobile-client/privacy/` — `docs/PRIVACY.md` published verbatim as the single canonical policy, a generated page never hand-edited, and the same string in both the Play Console `PRIVACY_POLICY_URL` field and App Store Connect; no per-instance pages (Q1). Before any listing-affecting release, confirm that URL still serves the current text of `docs/PRIVACY.md`, and that the sideload lane at least ships the document with the repo it is built from. The row stays UNTICKED until the GitHub Pages site actually resolves the path and the consoles carry the string (both owner acts).<!-- S-mobile-once-31 --><!-- S-monce-036 -->
- [ ] **Permission footprint unchanged since last release.** Diff `android/app/src/main/AndroidManifest.xml` against the previous release tag — resolved per the Release Tag Procedure above (`git describe --tags --abbrev=0 --match 'v[0-9]*'`; until the first `v*` cut exists, the `latest` release's `target_commitish` as recorded before the bump): the declared set is exactly INTERNET + ACCESS_NETWORK_STATE + POST_NOTIFICATIONS (the media-permission absence and the notification declaration are fs-pinned by `src/__tests__/androidPermissions.gate.test.ts`), the cleartext grant still carries its dated retained-by-ruling comment block, and no new `<uses-permission>` slipped in without a data-safety worksheet row and a PRIVACY.md permissions bullet beside it.<!-- S-mobile-once-31 --><!-- S-monce-038 -->
- [ ] **iOS: verify the current App Store Connect minimum build-SDK / Xcode requirement at upload time (row added 2026-12-24).** Apple periodically raises the minimum SDK (and with it the Xcode major) accepted for App Store Connect uploads, each change announced with a cutoff date after which archives built with older SDKs are rejected outright. Before every upload, re-check Apple's current submission requirement rather than trusting that the last-checked value still holds — this row's date marks when it was last reconciled, and uploading on a stale read is how a toolchain mandate turns into a rejected archive at the worst moment. Record the min-OS support decision beside it: the floor today is `IPHONEOS_DEPLOYMENT_TARGET = 15.1` (`ios/PhlixMobile.xcodeproj/project.pbxproj`) with pods following React Native's `min_ios_version_supported` (`ios/Podfile`), and CI builds pin Xcode 16.4 on `macos-15` runners (`.github/workflows/build-ios.yml`). When Apple's mandate forces a newer build SDK, or the team decides to raise or hold the min-OS floor, write the decision here with its date (old → new floor, who ruled) — a floor silently moved by a toolchain bump is a support-policy change nobody approved.<!-- S-mobile-once-44 -->
- [ ] **Android: Play Console foreground-services declaration matches the shipped type.** The app ships exactly one foreground service — WorkManager's `androidx.work.impl.foreground.SystemForegroundService`, typed `dataSync` through the manifest merge, permission `FOREGROUND_SERVICE_DATA_SYNC` — with the on-disk evidence and the one-line justification (user-initiated resumable downloads) recorded in `docs/data-safety.md` Row 5. Google Play's foreground-services policy additionally requires that type and justification to be declared **in the Play Console**, and that Console-side state is NOT verifiable from this repo: before any release that changes the download lane or the manifest, open the Console's foreground-services form, confirm the declared set is exactly `dataSync` with the resumable-download purpose, and tick this row only after that human-with-Console check. If the Console declaration is missing or drifted, that is a store-compliance gap to fix in the Console, never a reason to add a second type to the manifest.<!-- S-monce-037 (finding mobile-once-038) -->
