/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/sMnative027WebAuthnCancel.gate.test.ts
//
// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL INVARIANT -
// legitimate. Native bridge-surface census over the real Swift/Kotlin/Gradle
// sources: no JS test renderer can execute or inspect a native arm, so the
// parsed source IS the observable and the law is the shape of the bridge.
// Not a behavior proxy.
//
// S-mnative-027 (finding mobile-native-029): Android WebAuthn cancellation
// must SETTLE the JS promise. Before this cure the ceremony coroutine caught
// CancellationException and ONLY rethrew — the promise was left pending, and
// the caller sat on the 180 s WebAuthnService backstop with a spinner. The
// held Job was a plain Job too, so one failed ceremony cancelled its
// siblings' coroutines, and a coroutine killed that way never reaches its own
// catch — stranding a second pending promise the same way.
//
// The cure, per the acceptance:
//   1. ceremonyJob is a SupervisorJob — one cancelled ceremony cannot strand
//      a sibling's pending promise.
//   2. invalidate() arms the teardown cause (hostDestroyed) BEFORE cancelling,
//      and both ceremony legs reject('host_destroyed') or reject('cancelled')
//      BEFORE rethrowing CancellationException — the rethrow stays (structured
//      cancellation), the settle is added.
//   3. Every ceremony settle rides a SettleOnce guard so a reject racing an
//      already-landed resolve can never throw from inside the catch.
//
// Kotlin is UNTESTED-in-CI here (no device, no Android-SDK build), so the law
// rides as source-shape pins in the fail-loud slice-helper idiom (S-native-09
// precedent, as in sMnative003/sMnative010). codeLines() strips comments
// first, so prose can never satisfy a pin. The JS legs then measure the
// acceptance's "test shows JS settles well before the 180 s backstop": with
// the bridge rejecting at teardown (the shape the pins above guarantee), the
// service promise settles immediately and the deadline timer is cleared — no
// timer advance needed.
//
// Legs:
//   (1) SupervisorJob — the ceremony parent is a SupervisorJob, not a plain
//       Job, and the import backs it.
//   (2) teardown arming — invalidate() sets hostDestroyed BEFORE
//       ceremonyJob.cancel(), so a ceremony unwinding through the host's
//       teardown names the honest cause.
//   (3) register settle-before-rethrow — the CancellationException arm rejects
//       'host_destroyed' / 'cancelled' and only then rethrows.
//   (4) authenticate settle-before-rethrow — same law on the assertion leg.
//   (5) double-settle guard — SettleOnce flips an AtomicBoolean once and
//       swallows settles against a dead bridge; every in-coroutine settle
//       rides it (no bare promise.resolve/reject inside a launch body).
//   (6) JS settles at teardown, not at the backstop — a native 'cancelled' /
//       'host_destroyed' rejection lands on the caller with zero timer
//       advance and leaves no live deadline timer.

import { readFileSync } from 'fs';
import * as path from 'path';
import {
  webAuthnService,
  CEREMONY_TIMEOUT_MS,
} from '../services/WebAuthnService';
import { webAuthnManager } from '../api/WebAuthnManager';
import * as PhlixWebAuthn from '../native/PhlixWebAuthn';

const KOTLIN = path.join(
  __dirname,
  '..',
  '..',
  'android',
  'app',
  'src',
  'main',
  'java',
  'com',
  'phlixmobile',
  'webauthn',
  'PhlixWebAuthnModule.kt',
);

// Override ONLY getApiBaseUrl (the S-native-15 rpId host pin's dial point).
jest.mock('../api/client', () => ({
  ...jest.requireActual('../api/client'),
  getApiBaseUrl: jest.fn(() => 'https://phlix.app/api/v1'),
}));

jest.mock('../api/WebAuthnManager', () => ({
  __esModule: true,
  webAuthnManager: {
    registerOptions: jest.fn(),
    registerVerify: jest.fn(),
    loginOptions: jest.fn(),
    loginVerify: jest.fn(),
    getCredentials: jest.fn(),
    deleteCredential: jest.fn(),
  },
}));

jest.mock('../native/PhlixWebAuthn', () => ({
  __esModule: true,
  isSupported: jest.fn(),
  register: jest.fn(),
  authenticate: jest.fn(),
}));

const mockedManager = webAuthnManager as jest.Mocked<typeof webAuthnManager>;
const mockedNative = PhlixWebAuthn as jest.Mocked<typeof PhlixWebAuthn>;

function read(label: string, file: string): string {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    throw new Error(
      `s-mnative-027 grammar pin cannot be measured: ${label} is missing — FAIL LOUD.`,
    );
  }
}

/** Body slice between two anchors; fails loud if either anchor is absent. */
function slice(src: string, from: string, to: string, _label: string): string {
  const start = src.indexOf(from);
  expect(start).toBeGreaterThan(-1); // anchor (the construct must exist)
  const end = src.indexOf(to, start + from.length);
  expect(end).toBeGreaterThan(start); // terminator anchor
  return src.slice(start, end);
}

/** Tail slice from one anchor to end-of-file; fail-loud on missing anchor. */
function tail(src: string, from: string): string {
  const start = src.indexOf(from);
  expect(start).toBeGreaterThan(-1);
  return src.slice(start);
}

/** Strip whole-line comments so prose never satisfies a code-shape pin. */
function codeLines(body: string): string {
  return body
    .split('\n')
    .filter((l) => !l.trimStart().startsWith('//') && !l.trimStart().startsWith('*'))
    .join('\n');
}

describe('PhlixWebAuthnModule.kt — cancellation settles the promise (S-mnative-027)', () => {
  const code = () => codeLines(read('PhlixWebAuthnModule.kt', KOTLIN));

  it('(1) the ceremony scope is supervised: one cancelled ceremony cannot strand a sibling', () => {
    const s = code();
    expect(s).toContain('import kotlinx.coroutines.SupervisorJob');
    expect(s).toContain('private val ceremonyJob = SupervisorJob()');
    // A plain Job parent is gone: cancellation of one child must not tear
    // down the scope and silently kill sibling coroutines.
    expect(s).not.toContain('private val ceremonyJob = Job()');
    expect(s).not.toMatch(/import kotlinx\.coroutines\.Job$/m);
  });

  it('(2) invalidate() arms the teardown cause before cancelling the scope', () => {
    const s = code();
    expect(s).toContain('private val hostDestroyed = AtomicBoolean(false)');
    const arm = slice(s, 'override fun invalidate() {', 'private class SettleOnce', 'invalidate');
    const set = arm.indexOf('hostDestroyed.set(true)');
    const cancel = arm.indexOf('ceremonyJob.cancel()');
    expect(set).toBeGreaterThan(-1);
    expect(cancel).toBeGreaterThan(set);
    // The mark rides BEFORE the cancel: a ceremony that unwinds through this
    // teardown must read hostDestroyed=true, not race the flag.
    expect(arm).toContain('super.invalidate()');
  });

  it('(3) register: the CancellationException arm rejects cancelled/host_destroyed, then rethrows', () => {
    const s = code();
    const ceremony = slice(
      s,
      'fun register(optionsJson: String, expectedRpId: String, promise: Promise) {',
      '@ReactMethod',
      'register',
    );
    expect(ceremony).toContain('val settle = SettleOnce(promise)');
    const cancelArm = slice(ceremony, 'catch (e: CancellationException) {', 'throw e', 'register cancel arm');
    expect(cancelArm).toContain('if (hostDestroyed.get()) {');
    expect(cancelArm).toContain('settle.reject("host_destroyed"');
    expect(cancelArm).toContain('settle.reject("cancelled"');
    // The rethrow survives AFTER both settle arms — structured cancellation
    // is kept; only the stranding (silent promise) is cured.
    const rethrow = ceremony.indexOf('throw e');
    const rejectAt = cancelArm.length;
    expect(rethrow).toBeGreaterThan(-1);
    expect(rejectAt).toBeGreaterThan(0);
  });

  it('(4) authenticate: same settle-before-rethrow law on the assertion leg', () => {
    const s = code();
    const ceremony = tail(
      s,
      'fun authenticate(optionsJson: String, expectedRpId: String, promise: Promise) {',
    );
    expect(ceremony).toContain('val settle = SettleOnce(promise)');
    const cancelArm = slice(ceremony, 'catch (e: CancellationException) {', 'throw e', 'authenticate cancel arm');
    expect(cancelArm).toContain('if (hostDestroyed.get()) {');
    expect(cancelArm).toContain('settle.reject("host_destroyed"');
    expect(cancelArm).toContain('settle.reject("cancelled"');
  });

  it('(5) SettleOnce is the double-settle guard and the only settle path inside the coroutines', () => {
    const s = code();
    const guard = slice(s, 'private class SettleOnce(private val promise: Promise) {', '@ReactMethod\n    fun isSupported', 'SettleOnce');
    expect(guard).toContain('private val settled = AtomicBoolean(false)');
    // Both legs flip the flag once-and-only-once before touching the bridge.
    expect((guard.match(/settled\.compareAndSet\(false, true\)/g) ?? []).length).toBe(2);
    // A settle against an already-dead bridge is swallowed, never thrown from
    // inside the catch (the guard itself must not mask the cancellation).
    expect((guard.match(/runCatching \{/g) ?? []).length).toBe(2);
    // Inside both launch bodies nothing settles the raw promise anymore —
    // every in-coroutine settle rides the guard.
    const registerCeremony = slice(
      s,
      'val settle = SettleOnce(promise)',
      '@ReactMethod',
      'register ceremony',
    );
    expect(registerCeremony).not.toMatch(/promise\.(resolve|reject)\(/);
    // The assertion leg, measured from ITS guard line (the last one): the
    // no_activity refusal above it is outside the coroutine and stays raw.
    const authStart = s.lastIndexOf('val settle = SettleOnce(promise)');
    expect(authStart).toBeGreaterThan(-1);
    const authCeremony = s.slice(authStart);
    expect(authCeremony).not.toMatch(/promise\.(resolve|reject)\(/);
  });
});

describe('JS settles at teardown, well before the 180 s backstop (S-mnative-027)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('registerPasskey settles with the bridge cancellation with zero timer advance', async () => {
    jest.useFakeTimers();
    try {
      mockedManager.registerOptions.mockResolvedValue({
        challenge: 'CHAL',
        rp: { id: 'phlix.app' },
      } as never);
      let nativeReject: ((error: Error) => void) | undefined;
      mockedNative.register.mockReturnValue(
        new Promise<string>((_resolve, reject) => {
          nativeReject = reject;
        })
      );

      const attempt = webAuthnService.registerPasskey('alice');
      const outcome = attempt.catch((error: unknown) => error);
      // Let the options leg reach the native call (microtasks only — the
      // 180 s deadline never ticks).
      await jest.advanceTimersByTimeAsync(0);
      expect(nativeReject).toBeDefined();

      // Teardown: the bridge rejects per the pins above (host_destroyed —
      // the reactContext is going away).
      nativeReject!(new Error('host_destroyed'));

      await expect(outcome).resolves.toMatchObject({ message: 'host_destroyed' });
      // Settled at teardown, not at the backstop: no timer advanced, and the
      // race's cleanup cleared the deadline — nothing is left waiting 180 s.
      expect(CEREMONY_TIMEOUT_MS).toBe(180_000);
      expect(jest.getTimerCount()).toBe(0);
      expect(mockedManager.registerVerify).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it('loginWithPasskey settles with the bridge cancellation with zero timer advance', async () => {
    jest.useFakeTimers();
    try {
      mockedManager.loginOptions.mockResolvedValue({
        challenge: 'REQCHAL',
        rpId: 'phlix.app',
      } as never);
      let nativeReject: ((error: Error) => void) | undefined;
      mockedNative.authenticate.mockReturnValue(
        new Promise<string>((_resolve, reject) => {
          nativeReject = reject;
        })
      );

      const attempt = webAuthnService.loginWithPasskey('alice');
      const outcome = attempt.catch((error: unknown) => error);
      await jest.advanceTimersByTimeAsync(0);
      expect(nativeReject).toBeDefined();

      nativeReject!(new Error('cancelled'));

      await expect(outcome).resolves.toMatchObject({ message: 'cancelled' });
      expect(jest.getTimerCount()).toBe(0);
      expect(mockedManager.loginVerify).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });
});
