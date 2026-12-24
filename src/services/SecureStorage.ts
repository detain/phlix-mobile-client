/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/services/SecureStorage.ts
/**
 * Token vault: the ONLY sanctioned home for auth JWTs, server AND hub.
 *
 * Historically this module was dead code and every token read/write went
 * straight to AsyncStorage — plaintext in the app sandbox (audit M1). Both
 * the access and refresh JWTs now live in the OS keychain via
 * `react-native-keychain` (installed, previously unused), and the call sites
 * (`api/client.ts`, `api/AuthManager.ts`, `api/SyncPlayManager.ts`,
 * `syncplay/wsEndpoint.ts`) go through this module. The hub lane was the
 * hole that stayed open after M1 (review mobile__crossfe M2):
 * `store/hubStore.ts` serialized the whole hub session — both JWTs included
 * — into one plaintext AsyncStorage blob. It now routes them through the
 * hub slots below (`storeHubTokens`/`getHubAccessToken`/
 * `getHubRefreshToken`/`clearHubTokens`); only non-secret session metadata
 * stays in the blob. A third piece of state joins the vault with review
 * mobile__exploiter M2: the MINTED HOST of the server pair — configuration,
 * not a credential, but integrity metadata whose lifecycle must be welded to
 * the tokens' (the direct SyncPlay lane refuses to dial any host but that
 * one, and an orphaned pin is as misleading as an orphaned token).
 *
 * Migration: sessions created before the vault put `access_token` /
 * `refresh_token` in AsyncStorage. The first read of each slot in a process
 * moves any legacy value: read → secure-write → delete-plaintext. The delete
 * only happens AFTER the secure write settled, and a failed secure write
 * leaves the plaintext copy in place for the next attempt — an existing
 * session is never orphaned. New writes also sweep the legacy keys so a stale
 * plaintext copy can never resurrect over a fresh login.
 */

import * as Keychain from 'react-native-keychain';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { hostOf } from '../utils/serverHost';

const SERVICE_NAME = 'com.phlix.mobile';
const ACCESS_SERVICE = `${SERVICE_NAME}.access`;
const REFRESH_SERVICE = `${SERVICE_NAME}.refresh`;
const HUB_ACCESS_SERVICE = `${SERVICE_NAME}.hub.access`;
const HUB_REFRESH_SERVICE = `${SERVICE_NAME}.hub.refresh`;
const ACCESS_TOKEN_KEY = 'access_token';
const REFRESH_TOKEN_KEY = 'refresh_token';
/**
 * Which host minted the currently-stored server pair (review
 * mobile__exploiter M2). NOT a secret — a hostname is configuration the user
 * typed or the hub announced, already sitting plaintext in settings — but it
 * is vault INTEGRITY metadata, so its lifecycle is welded to the pair's:
 * written by every `storeTokens`, wiped by every `clearTokens`, never
 * surviving without the tokens it authenticates.
 */
const ISSUED_HOST_KEY = 'phlix.access_issued_host';
/**
 * The RAW minting base URL of the currently-stored server pair (MW-108,
 * review mobile__secnet #2). ISSUED_HOST_KEY keeps the canonical HOSTNAME,
 * which is lossy for calling BACK at the minting origin: the logout revoke
 * leg must land where the pair was minted even after the user moved the
 * current-server setting elsewhere. Stored only when the writer hands an
 * absolute http(s) URL (saveCredentials passes the live API base); empty
 * otherwise, consumers then fall back to the current-settings join. Same
 * lifecycle as the host pin — configuration, not a credential.
 */
const ISSUED_ORIGIN_KEY = 'phlix.access_issued_origin';
/**
 * Which HUB host minted the stored hub pair (MOB-8) — the hub lane's twin of
 * ISSUED_HOST_KEY: configuration, not a secret, welded to the hub slots'
 * lifecycle (written by storeHubTokens, wiped by clearHubTokens).
 */
const HUB_ISSUED_HOST_KEY = 'phlix.hub_issued_host';
/**
 * The biometric gate's ARMED capability flag (review mobile-native-022).
 * Deliberately UNPROTECTED — it records that the gate was armed, it is not
 * the gate. Status reads (SettingsScreen mount) hit this key so opening
 * Settings can never raise a biometric sheet; the OS-protected marker slot
 * stays the only thing a cold start has to pass. Written only AFTER the
 * protected write lands and cleared BEFORE the marker is wiped, so the flag
 * can lag toward "off" (a real gate shown as off — the next arm rewrites
 * both legs) but never claims a gate that does not exist.
 */
const BIOMETRIC_ARMED_KEY = 'phlix_biometric_armed';
const ABSOLUTE_URL_RE = /^https?:\/\//i;
/** Keychain username half — the password half is the credential itself. */
const TOKEN_USERNAME = 'phlix';

async function readSlot(service: string): Promise<string | null> {
  const credentials = await Keychain.getGenericPassword({ service });
  return credentials ? credentials.password : null;
}

async function writeSlot(service: string, secret: string): Promise<void> {
  // Review mobile__secnet m13: the biometric marker deliberately pins a
  // THIS_DEVICE_ONLY access class while the token slots used the keychain
  // default — backup-eligible. A device-backup extraction could therefore
  // carry live JWTs that the marker's own policy would refuse, and Android
  // was mitigated only by `allowBackup="false"`. Every vault secret now
  // writes non-migratable. AFTER_FIRST_UNLOCK (not WHEN_PASSCODE_SET) is the
  // chosen class: same no-backup, no-device-migration guarantee, but a
  // legitimate passcode CHANGE (or removal) does not silently vaporize the
  // session the user just earned.
  // (iOS class; Android: private-dir + allowBackup=false — see AndroidManifest.xml:76)
  await Keychain.setGenericPassword(TOKEN_USERNAME, secret, {
    service,
    accessible: Keychain.ACCESSIBLE.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
  });
}

/**
 * Move one legacy AsyncStorage token into its keychain slot, then delete the
 * plaintext. Order matters (never orphan): the secure write is awaited before
 * the removal, and a throwing secure write propagates WITHOUT touching the
 * legacy copy so a later read retries the migration.
 *
 * The reads may happen off the write lane — a migration reading values a wipe
 * is about to sweep has no durable effect by itself — but the WRITE LEG runs
 * on the server lane under the epoch guard (review phlix-mobile-native-023):
 * an in-flight migration whose captured legacy value predates a completed
 * `storeTokens`/`clearTokens` aborts its write rather than landing after it.
 */
async function migrateSlot(service: string, legacyKey: string): Promise<void> {
  const epochAtRead = serverVaultEpoch;
  const legacy = await AsyncStorage.getItem(legacyKey);
  if (legacy === null) {
    return; // nothing (left) to migrate
  }
  const current = await readSlot(service);
  await afterVaultWrite(async () => {
    if (epochAtRead !== serverVaultEpoch) {
      // Stale snapshot: a chained vault mutation landed between the read and
      // this leg's turn. It swept the legacy key and owns the vault truth —
      // writing (or even removing) here would only stomp it.
      return;
    }
    if (current === null) {
      await writeSlot(service, legacy);
    }
    // The secure side is settled (pre-existing vault value or fresh write) —
    // the plaintext copy is redundant either way.
    await AsyncStorage.removeItem(legacyKey);
  });
}

/** One-shot per process; reset on failure so the next read retries. */
let migrationPromise: Promise<void> | null = null;

/**
 * Vault WRITE-ORDERING law: every vault MUTATION serializes on a lane, so a
 * wipe issued at time T can never land AFTER a store issued at T+ε and orphan
 * a freshly-issued session. This is not hypothetical: the target-change
 * teardown (useAuthStore's settings subscription, review mobile__exploiter
 * M1) fires `clearTokens()` and the very same user gesture then dials a login
 * whose success leg calls `storeTokens` — unchained, the wipe's trailing
 * `multiRemove` can delete the new pair. The hub pair was the hole that
 * stayed open (review phlix-mobile-native-022): a hub sign-out's resets could
 * bury a concurrent `storeHubTokens` the same way — silent hub sign-out — so
 * both hub mutators serialize too, on a lane of their own. Dedicated lanes
 * (server + hub) rather than one shared chain: the lanes guard disjoint
 * slots, and a hub keycall must never stall a server login (or vice versa).
 * Rejections still propagate to the awaiting caller; a lane never wedges on a
 * failed op. Reads are deliberately NOT chained (a read racing a wipe has no
 * durable effect, and chaining reads behind a hung keycall would stall every
 * request). The one read-side exception is a migration's WRITE leg — see
 * `migrateSlot` and the epoch below.
 */
function createVaultWriteLane(): (op: () => Promise<void>) => Promise<void> {
  let tail: Promise<void> = Promise.resolve();
  return function afterWrite(op: () => Promise<void>): Promise<void> {
    const result = tail.then(op, op);
    tail = result.then(
      () => undefined,
      () => undefined
    );
    return result;
  };
}

/** The server pair's lane; also carries the legacy migration's write leg. */
const afterVaultWrite = createVaultWriteLane();
/** The hub pair's lane — disjoint slots, disjoint queue (phlix-mobile-native-022). */
const afterHubVaultWrite = createVaultWriteLane();

/**
 * Server-vault epoch (review phlix-mobile-native-023): bumped by
 * `storeTokens`/`clearTokens` as their ops DEQUEUE onto the server lane. A
 * legacy migration captures the epoch at its read; if it has moved by the
 * time the migration's write leg runs, the captured value was already swept
 * or outranked by the bumping op — and writing it would resurrect revoked
 * tokens over a wipe (or bury a fresh pair under a stale plaintext copy). The
 * stale snapshot aborts its write instead; nothing is orphaned, because the
 * bumping op's own sweep covers the legacy keys it raced.
 */
let serverVaultEpoch = 0;

function migratedOnce(): Promise<void> {
  if (!migrationPromise) {
    migrationPromise = Promise.all([
      migrateSlot(ACCESS_SERVICE, ACCESS_TOKEN_KEY),
      migrateSlot(REFRESH_SERVICE, REFRESH_TOKEN_KEY),
    ]).then(
      () => undefined,
      (error: unknown) => {
        migrationPromise = null; // allow a retry on the next read
        throw error;
      }
    );
  }
  return migrationPromise;
}

/**
 * MW-106 (review mobile__crossfe #13): the request interceptor awaits
 * `getAccessToken()` + `getIssuedHost()` on EVERY api call, which put a fresh
 * keychain decrypt (plus a storage read) on the hot path of the whole app.
 * The three server-vault reads now serve a read-through memo: concurrent and
 * later callers share one physical read until something invalidates it.
 *
 * Invalidation is WRITE-SIDE, never a TTL: every mutation of the server vault
 * funnels through storeTokens/clearTokens in this module, both drop the memo
 * on entry AND again once their queued write settles — a read that started
 * while a write sat in the queue can neither cache the value the write is
 * about to bury nor survive it. A FAILED physical read is never cached (the
 * next caller retries from the disk/vault), so the memo cannot stick a
 * transient keychain hiccup into a permanent logout-shaped shadow. The test
 * seam that re-arms the migration latch re-arms these memos too, which is
 * exactly why the existing real-vault suites keep passing unedited.
 */
let accessTokenMemo: Promise<string | null> | null = null;
let issuedHostMemo: Promise<string | null> | null = null;
let issuedOriginMemo: Promise<string | null> | null = null;

function invalidateServerMemos(): void {
  accessTokenMemo = null;
  issuedHostMemo = null;
  issuedOriginMemo = null;
}

class SecureStorage {
  /**
   * Persist a fresh token pair AND the host that minted it. The vault is the
   * only store: the legacy AsyncStorage keys are swept so a later first-read
   * cannot resurrect an older plaintext session over these values.
   *
   * `issuedHost` is REQUIRED (fail fast): a token stored without its origin
   * is a token the SyncPlay direct lane must refuse to carry anywhere, and
   * the refusal is only honest if the pin was written at issuance. The value
   * is normalized through the shared `hostOf` parser, so callers may hand the
   * minting base URL itself and the vault stores the canonical host.
   */
  async storeTokens(accessToken: string, refreshToken: string, issuedHost: string): Promise<void> {
    const pinnedHost = typeof issuedHost === 'string' ? hostOf(issuedHost) : '';
    if (pinnedHost === '') {
      throw new Error(
        'SecureStorage: storeTokens requires the minting host of the token pair'
      );
    }
    invalidateServerMemos(); // MW-106
    await afterVaultWrite(async () => {
      serverVaultEpoch++; // this op owns the vault truth from here (phlix-mobile-native-023)
      // Review phlix-mobile-native-021: credential slots BEFORE the host/origin
      // pins. A crash between the legs must never leave a FRESH pin bound to
      // STALE creds — the direct SyncPlay lane dials whatever the pin says, so
      // the pin may only ever describe tokens that are already durable. A
      // half-write in the other direction (new pair, old pin) merely fails the
      // dial closed. Mirrors the hub lane, which has always stored creds first.
      await writeSlot(ACCESS_SERVICE, accessToken);
      await writeSlot(REFRESH_SERVICE, refreshToken);
      await AsyncStorage.setItem(ISSUED_HOST_KEY, pinnedHost);
      // MW-108: keep the RAW minting base URL when the caller had one, so a
      // later logout can revoke at the issuing origin across a server change.
      await AsyncStorage.setItem(
        ISSUED_ORIGIN_KEY,
        ABSOLUTE_URL_RE.test(issuedHost) ? issuedHost : ''
      );
      await AsyncStorage.multiRemove([ACCESS_TOKEN_KEY, REFRESH_TOKEN_KEY]);
      invalidateServerMemos(); // MW-106: the NEXT read sees this fresh pair
    });
  }

  /**
   * The host the stored pair was minted for — the anchor the direct SyncPlay
   * dial is checked against — or null for a pre-pin (migrated) session, in
   * which case consumers must FAIL CLOSED. A successful re-issuance (login,
   * register, passkey, or the REST refresh leg) re-pins the pair.
   */
  async getIssuedHost(): Promise<string | null> {
    if (!issuedHostMemo) {
      issuedHostMemo = AsyncStorage.getItem(ISSUED_HOST_KEY).catch((error: unknown) => {
        issuedHostMemo = null; // never memoize a failed read
        throw error;
      });
    }
    try {
      return await issuedHostMemo;
    } catch {
      return null;
    }
  }

  /**
   * The raw base URL the stored pair was minted against (scheme + host +
   * port, typically `<root>/api/v1` as handed by saveCredentials), or null
   * when no absolute origin was ever pinned (bare host from older builds,
   * or a pre-pin migrated session) — consumers then fall back to the current
   * server setting. MW-108 (review mobile__secnet #2).
   */
  async getIssuedOrigin(): Promise<string | null> {
    if (!issuedOriginMemo) {
      issuedOriginMemo = AsyncStorage.getItem(ISSUED_ORIGIN_KEY).then(
        (raw) => (typeof raw === 'string' && raw !== '' ? raw : null),
        (error: unknown) => {
          issuedOriginMemo = null; // never memoize a failed read
          throw error;
        }
      );
    }
    try {
      return await issuedOriginMemo;
    } catch {
      return null;
    }
  }

  /** The access JWT, or null (migrating a pre-vault session on first read). */
  async getAccessToken(): Promise<string | null> {
    if (!accessTokenMemo) {
      accessTokenMemo = (async () => {
        try {
          await migratedOnce();
        } catch (error) {
          console.error('SecureStorage: token migration failed', error);
          // MW-106 folded into the M1 never-orphan law: a snapshot that
          // swallowed a FAILED migration must not be memoized — the next
          // read has to retry the move of the still-present plaintext copy.
          accessTokenMemo = null;
        }
        return await readSlot(ACCESS_SERVICE);
      })().catch((error: unknown) => {
        accessTokenMemo = null; // never memoize a failed read
        throw error;
      });
    }
    try {
      return await accessTokenMemo;
    } catch {
      return null;
    }
  }

  /** The refresh JWT, or null (same migration guarantee as getAccessToken). */
  async getRefreshToken(): Promise<string | null> {
    try {
      await migratedOnce();
    } catch (error) {
      console.error('SecureStorage: token migration failed', error);
    }
    try {
      return await readSlot(REFRESH_SERVICE);
    } catch {
      return null;
    }
  }

  /** Wipe every token trace: both vault slots, the minted-host pin, and both legacy keys. */
  async clearTokens(): Promise<void> {
    invalidateServerMemos(); // MW-106: no in-flight read may cache across a wipe
    await afterVaultWrite(async () => {
      serverVaultEpoch++; // revoke owns the vault truth; in-flight migrations self-abort
      await Keychain.resetGenericPassword({ service: ACCESS_SERVICE });
      await Keychain.resetGenericPassword({ service: REFRESH_SERVICE });
      await AsyncStorage.multiRemove([
        ACCESS_TOKEN_KEY,
        REFRESH_TOKEN_KEY,
        ISSUED_HOST_KEY,
        ISSUED_ORIGIN_KEY,
      ]);
      // A pending (or failed-and-cached) migration must not move values the
      // user just revoked: the epoch bump above makes any in-flight pass
      // abort its write leg once it dequeues, and nulling the latch arms a
      // fresh pass over the now-empty legacy keys (phlix-mobile-native-023).
      migrationPromise = null;
      invalidateServerMemos(); // MW-106
    });
  }

  // ── Hub session vault slots (review mobile__crossfe M2) ──────────────────
  //
  // The hub sign-in mints its OWN access+refresh JWT pair (HubSession),
  // distinct credentials from the server pair above — separate service slots
  // keep them separate (signing out of the hub must never wipe a server
  // session, and vice versa). Pre-vault hub sessions kept the pair inside
  // the `phlix_hub_session` AsyncStorage blob, so the legacy sweep for this
  // lane is blob-level and lives in `store/hubStore.ts` (loadPersistedState),
  // not behind the bare-key `migratedOnce` latch above.
  //
  // Both hub MUTATORS serialize on the dedicated hub write lane
  // (review phlix-mobile-native-022) — same wipe-buries-store hazard as the
  // server lane, disjoint slots so a dedicated queue: hub sign-out's resets
  // must never erase a hub pair stored behind them, and hub keycalls must
  // never stall the server vault's lane.

  /** Persist a fresh hub JWT pair into the hub vault slots. */
  async storeHubTokens(
    accessToken: string,
    refreshToken: string,
    issuedHubUrl: string
  ): Promise<void> {
    // MOB-8: the pin is REQUIRED (fail fast) — a hub pair with no minting
    // origin is one restore must refuse to ride anywhere.
    const pinnedHost = typeof issuedHubUrl === 'string' ? hostOf(issuedHubUrl) : '';
    if (pinnedHost === '') {
      throw new Error('SecureStorage: storeHubTokens requires the minting hub of the token pair');
    }
    await afterHubVaultWrite(async () => {
      await writeSlot(HUB_ACCESS_SERVICE, accessToken);
      await writeSlot(HUB_REFRESH_SERVICE, refreshToken);
      await AsyncStorage.setItem(HUB_ISSUED_HOST_KEY, pinnedHost);
    });
  }

  /**
   * The hub host the stored hub pair was minted for, or null for a pre-pin
   * pair / unreadable key — consumers FAIL CLOSED (mirror of getIssuedHost).
   */
  async getHubIssuedHost(): Promise<string | null> {
    try {
      const raw = await AsyncStorage.getItem(HUB_ISSUED_HOST_KEY);
      return typeof raw === 'string' && raw !== '' ? raw : null;
    } catch {
      return null;
    }
  }

  /** The hub access JWT, or null when the vault slot is empty/unreadable. */
  async getHubAccessToken(): Promise<string | null> {
    try {
      return await readSlot(HUB_ACCESS_SERVICE);
    } catch {
      return null;
    }
  }

  /** The hub refresh JWT, or null when the vault slot is empty/unreadable. */
  async getHubRefreshToken(): Promise<string | null> {
    try {
      return await readSlot(HUB_REFRESH_SERVICE);
    } catch {
      return null;
    }
  }

  /** Wipe the hub slots only — the server vault and blob keys stay untouched. */
  async clearHubTokens(): Promise<void> {
    await afterHubVaultWrite(async () => {
      await Keychain.resetGenericPassword({ service: HUB_ACCESS_SERVICE });
      await Keychain.resetGenericPassword({ service: HUB_REFRESH_SERVICE });
      await AsyncStorage.removeItem(HUB_ISSUED_HOST_KEY);
    });
  }

  // ── Biometric gate (M-MOBILE-33: the switch now GATES, not decorates) ────

  /**
   * Arm the OS-enforced biometric gate by writing the marker slot under
   * `BIOMETRY_ANY` + `WHEN_PASSCODE_SET_THIS_DEVICE_ONLY` access control,
   * then mirror the arming into the unprotected capability flag that
   * `isBiometricEnabled()` reads (review mobile-native-022). The flag is
   * written only AFTER the protected write lands, so a `true` here can never
   * be paired with a flag claiming a gate that does not exist; a flag write
   * that fails after a successful arm leaves the gate real but the status
   * mirror off — the next toggle-on rewrites both legs.
   *
   * Working posture (review mobile-native-004): iOS only lets a
   * `BIOMETRY_ANY`-protected item be read by an app bundle that declares
   * `NSFaceIDUsageDescription` — that purpose string now lives in
   * `ios/PhlixMobile/Info.plist`, so on a device with a passcode set and
   * biometrics enrolled the secure write succeeds and this returns `true`.
   * A `false` is now a genuine refusal — no enrolled biometrics/passcode
   * fails the write — so the UI can say so instead of persisting theater.
   * (Before the plist key existed, `false` was the ONLY outcome on every
   * iOS device: the gate was inert decor, never armable.)
   */
  async enableBiometric(): Promise<boolean> {
    try {
      const result = await Keychain.setGenericPassword(
        'biometric_enabled',
        'true',
        {
          service: `${SERVICE_NAME}.biometric`,
          accessControl: Keychain.ACCESS_CONTROL.BIOMETRY_ANY,
          accessible: Keychain.ACCESSIBLE.WHEN_PASSCODE_SET_THIS_DEVICE_ONLY,
        }
      );
      if (!result) {
        return false;
      }
      // The gate is real — land the unprotected status mirror after it.
      await AsyncStorage.setItem(BIOMETRIC_ARMED_KEY, 'true');
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Gate STATUS only — reads the unprotected armed flag, never the
   * `BIOMETRY_ANY` marker slot (review mobile-native-022). The old shape
   * called `getGenericPassword` on the protected slot, so merely opening
   * Settings raised a Face ID prompt the user never asked for. The
   * protected read stays the property of `authenticateWithBiometric()`,
   * which is the explicit action that means "authenticate me". A flag that
   * disagrees with the slot is transient by construction: the flag is
   * written only after a successful arm and cleared before a disarm, so the
   * mount-time correction may lag toward `false` (the next arm rewrites
   * both legs) but never claims a gate the OS would not enforce.
   */
  async isBiometricEnabled(): Promise<boolean> {
    try {
      return (await AsyncStorage.getItem(BIOMETRIC_ARMED_KEY)) === 'true';
    } catch {
      return false;
    }
  }

  /**
   * Disarm the gate: drop the unprotected armed flag FIRST, then wipe the
   * protected marker slot (SettingsScreen toggle-off). Clearing before the
   * wipe keeps the flag's one-way law — it can never outlive the gate it
   * describes.
   */
  async disableBiometric(): Promise<void> {
    await AsyncStorage.removeItem(BIOMETRIC_ARMED_KEY);
    await Keychain.resetGenericPassword({ service: `${SERVICE_NAME}.biometric` });
  }

  /**
   * Cold-start gate check (M-MOBILE-33).
   *
   * The marker slot is the ONLY storage whose reads the OS protects with
   * `BIOMETRY_ANY` (the token slots are plain vault entries), so reading the
   * marker IS the authentication — one prompt, not two. Truth table:
   * - slot absent (gate never armed / disarmed) → `true`: nothing is gated,
   *   the caller proceeds exactly as before this feature existed;
   * - slot present, read succeeds → the OS accepted the biometric → `true`;
   * - slot present, read fails/cancels → `false`: the caller must NOT read
   *   the vault this launch (tokens stay intact for a retry).
   *
   * Platform caveat (honest): enforcement lives in the OS keystore — iOS
   * honors `BIOMETRY_ANY` fully; Android's prompt binding depends on the
   * device's keystore/biometric stack, where an unsupported control fails
   * the ENABLE write (→ the switch never sticks) rather than pretending.
   */
  async authenticateWithBiometric(): Promise<boolean> {
    try {
      await Keychain.getGenericPassword({
        service: `${SERVICE_NAME}.biometric`,
        authenticationPrompt: {
          title: 'Authenticate to access Phlix',
          subtitle: 'Use biometric authentication',
          cancel: 'Cancel',
        },
      });
      // Resolved — either the slot is absent (no prompt happened, gate not
      // armed) or the OS accepted the biometric and returned the marker.
      return true;
    } catch {
      // The protected read failed: prompt cancelled, biometric rejected, or
      // the OS refuses the item. The gate says no.
      return false;
    }
  }

  /**
   * Test seam: clear the once-per-process migration latch between cases —
   * and, with it, the MW-106 read-through memos, so a test that re-arms the
   * migration always re-arms fresh physical reads too. The server-vault
   * epoch deliberately keeps counting: it is only ever compared
   * read-capture vs write-leg-dequeue inside one flow, and every such flow
   * starts after this seam, so monotonicity is exactly what the guard needs.
   */
  __resetMigrationLatchForTests(): void {
    migrationPromise = null;
    invalidateServerMemos();
  }
}

export const secureStorage = new SecureStorage();
export default secureStorage;
