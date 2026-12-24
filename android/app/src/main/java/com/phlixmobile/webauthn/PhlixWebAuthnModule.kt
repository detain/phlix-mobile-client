// android/app/src/main/java/com/phlixmobile/webauthn/PhlixWebAuthnModule.kt
//
// UNTESTED-in-CI / device-only: a passkey ceremony cannot run in CI — the
// platform shows a system biometric/PIN sheet that requires a real device with a
// configured screen lock. The JS wrapper (src/native/PhlixWebAuthn.ts) reports
// isSupported() false and the UI hides the affordances when this module is
// absent, so Jest + non-native runs stay functional.
//
// Method names + arg order + the JSON-string in / JSON-string out shape MUST
// match src/native/types.ts (PhlixWebAuthnInterface) and the iOS module
// (ios/LocalPods/PhlixPlayer/PhlixWebAuthn.swift).
//
// Uses the AndroidX Credential Manager
// (androidx.credentials:credentials + credentials-play-services-auth):
// CreatePublicKeyCredentialRequest / GetCredentialRequest take the server's
// WebAuthn options JSON as the request JSON and return the standard WebAuthn
// response JSON directly — so the bridge stays very thin (no manual base64url).
package com.phlixmobile.webauthn

import android.app.KeyguardManager
import android.content.Context
import android.os.Build
import androidx.credentials.CreatePublicKeyCredentialRequest
import androidx.credentials.CreatePublicKeyCredentialResponse
import androidx.credentials.CredentialManager
import androidx.credentials.GetCredentialRequest
import androidx.credentials.GetCredentialResponse
import androidx.credentials.GetPublicKeyCredentialOption
import androidx.credentials.PublicKeyCredential
import androidx.credentials.exceptions.CreateCredentialCancellationException
import androidx.credentials.exceptions.CreateCredentialException
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.google.android.gms.common.ConnectionResult
import com.google.android.gms.common.GoogleApiAvailability
import java.util.concurrent.atomic.AtomicBoolean
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import org.json.JSONObject

class PhlixWebAuthnModule(
    private val reactContext: ReactApplicationContext
) : ReactContextBaseJavaModule(reactContext) {

    override fun getName(): String = "PhlixWebAuthn"

    // Ceremonies run on ONE module-held scope tied to the reactContext lifecycle:
    // RN calls invalidate() when the context is torn down, and the held Job is
    // cancelled there. A scope created ad-hoc per call (CoroutineScope(...).launch)
    // would be an orphan — nothing ever cancels it, so a pending Credential
    // Manager ceremony keeps running after the host/activity is gone and can
    // resolve its promise against a dead bridge.
    //
    // S-mnative-027 (finding mobile-native-029): the held Job is a SupervisorJob.
    // Under a plain Job, one ceremony that fails or is cancelled propagates to
    // the parent and tears down every SIBLING ceremony's coroutine too — and a
    // coroutine killed that way never reaches its own catch, so the sibling's
    // JS promise hangs until the 180 s backstop in WebAuthnService. Supervision
    // keeps one ceremony's end its own business; invalidate() still cancels the
    // parent, which reaches every child.
    private val ceremonyJob = SupervisorJob()
    private val ceremonyScope = CoroutineScope(Dispatchers.Main + ceremonyJob)

    // S-mnative-027: invalidate() flips this BEFORE cancelling, so a ceremony
    // unwinding through CancellationException names the honest cause in its
    // rejection: host_destroyed (the bridge is going away) vs cancelled (the
    // ceremony itself was cancelled while the host lives).
    private val hostDestroyed = AtomicBoolean(false)

    override fun invalidate() {
        // Tear down with the reactContext: cancel in-flight ceremonies instead of
        // letting them outlive the bridge. Their promises settle in the
        // CancellationException legs below (S-mnative-027) — JS learns the host
        // is gone immediately, not 180 s later at the backstop.
        hostDestroyed.set(true)
        ceremonyJob.cancel()
        super.invalidate()
    }

    /**
     * S-mnative-027: double-settle guard. The cancellation legs reject and then
     * rethrow; if the ceremony had already settled in the same tick as the
     * teardown, a second settle would throw from inside the catch and mask the
     * cancellation. First settle wins, and a settle against an already-dead
     * bridge is swallowed (runCatching) for the same reason — the rethrow must
     * always survive.
     */
    private class SettleOnce(private val promise: Promise) {
        private val settled = AtomicBoolean(false)

        fun resolve(value: String?) {
            if (settled.compareAndSet(false, true)) {
                runCatching { promise.resolve(value) }
            }
        }

        fun reject(code: String, message: String, error: Throwable? = null) {
            if (settled.compareAndSet(false, true)) {
                runCatching {
                    if (error == null) {
                        promise.reject(code, message)
                    } else {
                        promise.reject(code, message, error)
                    }
                }
            }
        }
    }

    private val credentialManager: CredentialManager by lazy {
        CredentialManager.create(reactContext)
    }

    @ReactMethod
    fun isSupported(promise: Promise) {
        // S-native-15 (finding phlix-mobile-native-020): report the HONEST
        // answer, not resolve(true) theater — the iOS bridge already gates
        // #available(iOS 15.0); Android must actually probe. See
        // passkeyProviderAvailable() for the three gates.
        promise.resolve(passkeyProviderAvailable())
    }

    /**
     * Capability probe behind isSupported(), cheapest gate first:
     *   1. API level — Credential Manager public-key ceremonies need API 26+.
     *   2. Device security — passkeys require a configured screen lock;
     *      KeyguardManager.isDeviceSecure is the framework truth for that.
     *   3. Provider state — the passkey provider is Google Play Services, so
     *      GoogleApiAvailability reports missing / outdated / unsupported
     *      installs. (Deliberately NOT PackageManager.hasSystemFeature: no
     *      dedicated passkey feature constant exists, making provider state
     *      the honest equivalent.) androidx.credentials 1.3.0 also predates
     *      the 1.4+ provider-listing helpers, which we must not call.
     * Any unexpected failure degrades to false, keeping the JS wrapper's
     * fail-soft law ("resolves false, never throws") true end to end.
     */
    private fun passkeyProviderAvailable(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            return false
        }
        return runCatching {
            val keyguard =
                reactContext.getSystemService(Context.KEYGUARD_SERVICE) as? KeyguardManager
            keyguard?.isDeviceSecure == true &&
                GoogleApiAvailability.getInstance()
                    .isGooglePlayServicesAvailable(reactContext) == ConnectionResult.SUCCESS
        }.getOrDefault(false)
    }

    /**
     * The honest rpId binding test (S-mnative-026, finding
     * phlix-mobile-native-028): a BOUNDED SUFFIX check — equal, or the
     * connected host is the rpId plus exactly one leading label — NOT a
     * public-suffix-aware domain test; no suffix table ships here, so this
     * lane never claims to know which two-label strings are real registrable
     * domains. Enforced: equality passes; the suffix ride is depth <= 1
     * (`honeypot.phlix.is.cc` under rpId `phlix.is.cc` yes, `a.b.phlix.is.cc`
     * no); a bare-TLD-shaped rpId (a single label, e.g. `app` or `cc`) never
     * takes the suffix arm, so rpId `cc` cannot ride every `*.cc` host. The
     * dot is mandatory, so `phlix.is.cc.evil.example` cannot ride the suffix.
     * This is the bridge's own pre-flight gate: CredentialManager's provider
     * lane enforces its OWN rpId/asset-linkage rules underneath, but that
     * answer arrives only once the sheet exists, so the fail-closed refusal
     * happens here first. Mirrors the JS matcher and the Swift lane — three
     * gates, one law.
     */
    private fun rpIdIsHostOrOneLabelSuffix(rpId: String, expectedHost: String): Boolean {
        val rp = rpId.trim().lowercase()
        val host = expectedHost.trim().lowercase()
        if (rp.isEmpty() || host.isEmpty()) {
            return false
        }
        if (rp == host) {
            return true
        }
        // A bare TLD (single label) never takes the suffix arm.
        if (!rp.contains('.')) {
            return false
        }
        if (!host.endsWith(".$rp")) {
            return false
        }
        // Depth <= 1: the host part above the rpId is exactly one label.
        val prefix = host.dropLast(rp.length + 1)
        return prefix.isNotEmpty() && !prefix.contains('.')
    }

    /**
     * S-native-15 (finding phlix-mobile-native-021): the server's rpId is
     * CONSUMED, not believed. The wrapper hands down the connected server's
     * host (hostOf of the API base); the bridge re-checks the ceremony's
     * relying party against it BEFORE showing any prompt and refuses
     * fail-closed. Accept when equal or when the host is the rpId plus
     * exactly one leading label — see rpIdIsHostOrOneLabelSuffix for the
     * honest shape of that rule (S-mnative-026).
     * Returns false after rejecting; callers must return immediately.
     */
    private fun assertRpIdBound(optionsJson: String, expectedRpId: String, promise: Promise): Boolean {
        val expected = expectedRpId.trim().lowercase()
        if (expected.isEmpty()) {
            promise.reject(
                "rp_id_missing",
                "No connected-server host was bound to this passkey ceremony."
            )
            return false
        }
        // Malformed options JSON fails CLOSED too: garbage must never reach the
        // authenticator prompt.
        val options = runCatching { JSONObject(optionsJson) }.getOrNull()
        val rpId = options?.optJSONObject("rp")?.optString("id")?.takeIf { it.isNotBlank() }
            ?: options?.optString("rpId")?.takeIf { it.isNotBlank() }
        if (rpId == null) {
            promise.reject(
                "rp_id_missing",
                "The passkey ceremony options carry no relying-party id to bind against."
            )
            return false
        }
        if (!rpIdIsHostOrOneLabelSuffix(rpId, expected)) {
            promise.reject(
                "rp_id_mismatch",
                "The passkey ceremony names a relying party that is not the connected server."
            )
            return false
        }
        return true
    }

    @ReactMethod
    fun register(optionsJson: String, expectedRpId: String, promise: Promise) {
        // S-native-15: bind check runs before anything touches the ceremony.
        if (!assertRpIdBound(optionsJson, expectedRpId, promise)) {
            return
        }

        val activity = reactApplicationContext.currentActivity
        if (activity == null) {
            promise.reject("no_activity", "No foreground activity for the passkey prompt.")
            return
        }

        val request = CreatePublicKeyCredentialRequest(
            requestJson = optionsJson
        )

        val settle = SettleOnce(promise)
        ceremonyScope.launch {
            try {
                val response = credentialManager.createCredential(
                    context = activity,
                    request = request
                ) as CreatePublicKeyCredentialResponse
                // registrationResponseJson is the standard WebAuthn attestation
                // JSON the server's verify endpoint expects.
                settle.resolve(response.registrationResponseJson)
            } catch (e: CreateCredentialCancellationException) {
                settle.reject("user_canceled", "Passkey prompt was cancelled.", e)
            } catch (e: CancellationException) {
                // S-mnative-027 (finding mobile-native-029): settle the promise
                // BEFORE rethrowing. Rethrowing alone strands the JS leg until
                // the 180 s backstop; here the caller learns at once whether the
                // ceremony was cancelled or the host is going away. The rethrow
                // still happens — structured cancellation of this coroutine is
                // required, and the SupervisorJob keeps it from taking a
                // sibling ceremony down with it.
                if (hostDestroyed.get()) {
                    settle.reject("host_destroyed", "Passkey host was destroyed mid-ceremony.", e)
                } else {
                    settle.reject("cancelled", "Passkey ceremony was cancelled.", e)
                }
                throw e
            } catch (e: CreateCredentialException) {
                settle.reject("ceremony_failed", e.message ?: "Passkey registration failed.", e)
            } catch (e: Exception) {
                settle.reject("ceremony_failed", e.message ?: "Passkey registration failed.", e)
            }
        }
    }

    @ReactMethod
    fun authenticate(optionsJson: String, expectedRpId: String, promise: Promise) {
        // S-native-15: bind check runs before anything touches the ceremony.
        if (!assertRpIdBound(optionsJson, expectedRpId, promise)) {
            return
        }

        val activity = reactApplicationContext.currentActivity
        if (activity == null) {
            promise.reject("no_activity", "No foreground activity for the passkey prompt.")
            return
        }

        val option = GetPublicKeyCredentialOption(
            requestJson = optionsJson
        )
        val request = GetCredentialRequest(
            credentialOptions = listOf(option)
        )

        val settle = SettleOnce(promise)
        ceremonyScope.launch {
            try {
                val response: GetCredentialResponse = credentialManager.getCredential(
                    context = activity,
                    request = request
                )
                val credential = response.credential
                if (credential is PublicKeyCredential) {
                    // authenticationResponseJson is the standard WebAuthn
                    // assertion JSON the server's verify endpoint expects.
                    settle.resolve(credential.authenticationResponseJson)
                } else {
                    settle.reject(
                        "unexpected_credential",
                        "Unexpected credential type returned."
                    )
                }
            } catch (e: GetCredentialCancellationException) {
                settle.reject("user_canceled", "Passkey prompt was cancelled.", e)
            } catch (e: CancellationException) {
                // S-mnative-027 (finding mobile-native-029): settle the promise
                // BEFORE rethrowing. Rethrowing alone strands the JS leg until
                // the 180 s backstop; here the caller learns at once whether the
                // ceremony was cancelled or the host is going away. The rethrow
                // still happens — structured cancellation of this coroutine is
                // required, and the SupervisorJob keeps it from taking a
                // sibling ceremony down with it.
                if (hostDestroyed.get()) {
                    settle.reject("host_destroyed", "Passkey host was destroyed mid-ceremony.", e)
                } else {
                    settle.reject("cancelled", "Passkey ceremony was cancelled.", e)
                }
                throw e
            } catch (e: GetCredentialException) {
                settle.reject("ceremony_failed", e.message ?: "Passkey authentication failed.", e)
            } catch (e: Exception) {
                settle.reject("ceremony_failed", e.message ?: "Passkey authentication failed.", e)
            }
        }
    }
}
