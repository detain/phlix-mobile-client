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
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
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
    private val ceremonyJob = Job()
    private val ceremonyScope = CoroutineScope(Dispatchers.Main + ceremonyJob)

    override fun invalidate() {
        // Tear down with the reactContext: cancel in-flight ceremonies instead of
        // letting them outlive the bridge.
        ceremonyJob.cancel()
        super.invalidate()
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
     * S-native-15 (finding phlix-mobile-native-021): the server's rpId is
     * CONSUMED, not believed. The wrapper hands down the connected server's
     * host (hostOf of the API base); the bridge re-checks the ceremony's
     * relying party against it BEFORE showing any prompt and refuses
     * fail-closed. Accept when equal or when the host is a strict subdomain
     * of the rpId (the legitimate registrable-domain relationship) — the dot
     * is mandatory, so `phlix.is.cc.evil.example` cannot ride the suffix.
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
        if (rpId.trim().lowercase() != expected && !expected.endsWith(".${rpId.trim().lowercase()}")) {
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

        ceremonyScope.launch {
            try {
                val response = credentialManager.createCredential(
                    context = activity,
                    request = request
                ) as CreatePublicKeyCredentialResponse
                // registrationResponseJson is the standard WebAuthn attestation
                // JSON the server's verify endpoint expects.
                promise.resolve(response.registrationResponseJson)
            } catch (e: CreateCredentialCancellationException) {
                promise.reject("user_canceled", "Passkey prompt was cancelled.", e)
            } catch (e: CancellationException) {
                // Scope cancelled with the reactContext (invalidate()): nothing
                // left to resolve against; rethrow so structured cancellation works.
                throw e
            } catch (e: CreateCredentialException) {
                promise.reject("ceremony_failed", e.message ?: "Passkey registration failed.", e)
            } catch (e: Exception) {
                promise.reject("ceremony_failed", e.message ?: "Passkey registration failed.", e)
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
                    promise.resolve(credential.authenticationResponseJson)
                } else {
                    promise.reject(
                        "unexpected_credential",
                        "Unexpected credential type returned."
                    )
                }
            } catch (e: GetCredentialCancellationException) {
                promise.reject("user_canceled", "Passkey prompt was cancelled.", e)
            } catch (e: CancellationException) {
                // Scope cancelled with the reactContext (invalidate()): nothing
                // left to resolve against; rethrow so structured cancellation works.
                throw e
            } catch (e: GetCredentialException) {
                promise.reject("ceremony_failed", e.message ?: "Passkey authentication failed.", e)
            } catch (e: Exception) {
                promise.reject("ceremony_failed", e.message ?: "Passkey authentication failed.", e)
            }
        }
    }
}
