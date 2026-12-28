// ios/LocalPods/PhlixPlayer/PhlixWebAuthn.swift
//
// UNTESTED-in-CI / device-only: no simulator can run a passkey ceremony — the
// platform shows a system biometric/PIN sheet that only exists on a real
// device. The JS wrapper (src/native/PhlixWebAuthn.ts) reports isSupported()
// false and the UI hides the affordances when this module is absent, so Jest +
// non-native runs stay functional.
//
// Method names / arg order / the JSON-string in & JSON-string out shape MUST
// match src/native/types.ts (PhlixWebAuthnInterface) and the Android module
// (android/.../webauthn/PhlixWebAuthnModule.kt).
//
// Uses ASAuthorizationPlatformPublicKeyCredentialProvider (iOS 15+ passkeys).
// The bridge stays thin: it parses the server's WebAuthn options JSON (rpId,
// challenge base64url -> Data, user.id base64url -> Data), runs an
// ASAuthorizationController, and returns the attestation/assertion as the
// standard WebAuthn JSON the server's verify endpoint expects (binary fields
// base64url-encoded).
//
// S-native-15 (finding phlix-mobile-native-021): the server's rpId is
// CONSUMED, not believed. Both ceremonies also take the connected server's
// host (expectedRpId, hostOf of the API base) and refuse fail-closed
// (rp_id_missing / rp_id_mismatch) before any sheet appears — the same
// bounded-suffix rule the JS service and the Android bridge apply
// (S-mnative-026 renamed the helper to what it actually checks: equal, or
// the host is the rpId plus exactly one leading label; never a
// public-suffix-aware domain test).
//
// S-native-14 (findings phlix-mobile-native-009, phlix-mobile-native-033):
// ceremony lifetime, made honest. Apple documents ASAuthorizationController
// .delegate as WEAK, so a controller whose only strong owner is an async-
// block local can be deallocated mid-ceremony and the JS promise never
// settles — every in-flight ceremony now stores its (controller, delegate)
// pair STRONGLY in a collection keyed by controller identity until the
// didComplete callback fires, and a second concurrent ceremony runs beside
// the first instead of orphaning its resolve/reject pair. An allowCredentials
// array whose listed ids all fail to decode now fails the request
// (allow_credentials_invalid) instead of silently unconstraining it. And
// with no foreground window there is no fabricated off-screen anchor: the
// ceremony is refused (presentation_unavailable). The JS service pairs this
// with a bounded ceremony deadline (WebAuthnService.withCeremonyTimeout).
//
// S-mnative-028 (finding phlix-mobile-native-030): iOS isSupported() is an
// OS-version gate, not a capability probe, and no probe is faked — Apple
// publishes none (the docblock on isSupported says why, and records the
// documented asymmetry with Android's three-condition provider probe). What CAN
// be made honest is the failure that gate defers into: a passkey provider that
// is absent or restricted now rejects with its own `provider_unavailable` code
// and UI-explainable wording instead of dissolving into generic
// `ceremony_failed`.
//
// S-mnative-009 (finding phlix-mobile-native-009): registration HONORS the
// server's authenticatorSelection and excludeCredentials. Android has always
// handed the options JSON verbatim to Credential Manager, which consumes both;
// the manual iOS parse took only rp.id / challenge / user.*, silently dropping
// the resident-key and user-verification policy and every credential
// exclusion — duplicate passkeys could be minted and UV levels downgraded
// without the server knowing. register now maps residentKey -> request
// .residentKey + .requireResidentKey (RK/crk semantics, with the legacy
// requireResidentKey boolean honored when residentKey is absent) and
// userVerification -> the ASAuthorizationPublicKeyCredentialUV* constants
// (spec default "preferred"; an unknown value is refused fail-closed, never
// guessed), and turns excludeCredentials into a descriptor list carrying the
// SAME law the assertion-side allowCredentials arm learned in S-native-14: an
// all-undecodable list is a corrupt request -> refusal, not a silently
// unconstrained ceremony).
//
// S-mnative-029 (finding phlix-mobile-native-031): registration WITHOUT an
// attestation object fails loudly. Apple's
// ASAuthorizationPlatformPublicKeyCredentialRegistration.rawAttestationObject
// is optional, and the old delegate read that optionality as "omit the key
// and resolve anyway" — a completed-with-nil ceremony shipped a
// structurally-valid, keyless credential JSON to the server's verify
// endpoint, where the failure (if it lands at all) is a remote parse error
// with no local trace. A ceremony that produced no attestation produced no
// credential: the delegate now refuses with its OWN attestation_missing code
// and returns before any resolve, and the response dictionary carries
// attestationObject unconditionally — the optional-include shape that let the
// keyless payload through is gone.
//
// S-monce-003 (finding mobile-once-002, owner law (b)): iOS platform passkeys
// are ENTITLEMENT-gated, and the entitlement is now real. Apple requires the
// app build itself to carry a `webcredentials:<rpId>` Associated Domains
// entitlement for every platform (iCloud Keychain) passkey ceremony — the
// server's AASA file alone is only half the pair. This build carries exactly
// one: webcredentials:phlix.app, wired through CODE_SIGN_ENTITLEMENTS in
// ios/PhlixMobile.xcodeproj/project.pbxproj (Debug AND Release) pointing at
// ios/PhlixMobile/PhlixMobile.entitlements. Per Apple's matching rule that
// one entry covers phlix.app and every subdomain of it. Self-hosted rpIds are
// NOT entitled, so this bridge refuses their platform ceremonies fail-closed
// with its own `rp_id_not_entitled` code before any sheet appears (an
// un-entitled ceremony otherwise dies opaquely inside the provider), and the
// JS service pairs the refusal by gating isSupported() on the connected
// host's entitlement coverage — the platform option is hidden for a
// non-entitled server and those users route to security-key / browser
// (hybrid) passkeys. Three mirrors, one list: the entitlements file, the JS
// gate (ENTITLED_PLATFORM_PASSKEY_DOMAINS) and the Swift constant below —
// pinned against each other by
// src/__tests__/sMonce003PlatformPasskeyEntitlement.gate.test.ts.
import Foundation
import React
import AuthenticationServices

@objc(PhlixWebAuthn)
class PhlixWebAuthn: NSObject {

    // S-native-14 (finding phlix-mobile-native-009): the old shape stored ONE
    // optional delegate slot and no strong owner for the CONTROLLER at all.
    // Both halves were wrong: Apple documents ASAuthorizationController
    // .delegate as weak, so ARC can deallocate an unowned controller mid-
    // ceremony and the JS promise never settles; and a second concurrent
    // ceremony overwrote the slot, orphaning the first resolve/reject pair.
    //
    // Every in-flight ceremony now stores its (controller, delegate) pair
    // strongly, keyed by controller identity — the object BOTH delegate
    // callbacks hand back, so each completion removes exactly its own entry.
    // Concurrent ceremonies run side by side instead of clobbering each
    // other. Access is main-queue-confined (runCeremony dispatches there and
    // the callbacks fire there), so no locking is needed.
    @available(iOS 15.0, *)
    private struct Ceremony {
        let controller: ASAuthorizationController
        let delegate: CeremonyDelegate
    }

    @available(iOS 15.0, *)
    private var ceremonies: [ObjectIdentifier: Ceremony] = [:]

    // NOT `override`: this class subclasses NSObject directly (it is exported as
    // a plain RCT_EXTERN_MODULE, not an RCTViewManager/RCTEventEmitter), so
    // requiresMainQueueSetup is a bridge requirement satisfied via @objc, not a
    // superclass override.
    @objc static func requiresMainQueueSetup() -> Bool {
        return true
    }

    // MARK: - base64url helpers

    private static func dataFromBase64url(_ s: String) -> Data? {
        var base64 = s
            .replacingOccurrences(of: "-", with: "+")
            .replacingOccurrences(of: "_", with: "/")
        // Pad to a multiple of 4.
        let remainder = base64.count % 4
        if remainder > 0 {
            base64 += String(repeating: "=", count: 4 - remainder)
        }
        return Data(base64Encoded: base64)
    }

    private static func base64url(_ data: Data) -> String {
        return data.base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }

    private static func jsonString(_ object: [String: Any]) -> String? {
        guard let data = try? JSONSerialization.data(withJSONObject: object, options: []) else {
            return nil
        }
        return String(data: data, encoding: .utf8)
    }

    // MARK: - S-native-15 rpId host binding

    private static func normalizedHost(_ value: String) -> String {
        return value.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    }

    /// The honest rpId binding test (S-mnative-026, finding
    /// phlix-mobile-native-028): a BOUNDED SUFFIX check — equal, or the
    /// connected host is the rpId plus exactly one leading label — NOT a
    /// public-suffix-aware domain test; no suffix table ships here, so this
    /// lane never claims to know which two-label strings are real
    /// registrable domains. Enforced: equality passes; the suffix ride is
    /// depth <= 1 (`honeypot.phlix.is.cc` under rpId `phlix.is.cc` yes,
    /// `a.b.phlix.is.cc` no); and a bare-TLD-shaped rpId (a single label,
    /// e.g. `app` or `cc`) never takes the suffix arm, so rpId `cc` cannot
    /// ride every `*.cc` host. The dot is mandatory, so
    /// `phlix.is.cc.evil.example` cannot ride the suffix. Mirrors the JS
    /// matcher in WebAuthnService and the Kotlin lane — three gates, one law.
    private static func rpIdIsHostOrOneLabelSuffix(rpId: String, expectedHost: String) -> Bool {
        let rp = normalizedHost(rpId)
        let host = normalizedHost(expectedHost)
        if rp.isEmpty || host.isEmpty {
            return false
        }
        if rp == host {
            return true
        }
        // A bare TLD (single label) never takes the suffix arm.
        if !rp.contains(".") {
            return false
        }
        guard host.hasSuffix("." + rp) else {
            return false
        }
        // Depth <= 1: the host part above the rpId is exactly one label.
        let prefix = String(host.dropLast(rp.count + 1))
        return !prefix.isEmpty && !prefix.contains(".")
    }

    // MARK: - S-monce-003 platform-passkey entitlement law

    /// The one domain this build is entitled for (S-monce-003, finding
    /// mobile-once-002, owner law (b)). MUST mirror the single
    /// `webcredentials:` entry in ios/PhlixMobile/PhlixMobile.entitlements
    /// AND the JS gate list ENTITLED_PLATFORM_PASSKEY_DOMAINS in
    /// src/services/WebAuthnService.ts — the gate test parses the
    /// entitlements file and pins all three against each other, so a domain
    /// added on one side alone fails loud.
    private static let entitledPlatformPasskeyDomain = "phlix.app"

    /// Apple's Associated Domains matching rule for a `webcredentials:`
    /// entry: the bare domain AND every subdomain of it are covered. This is
    /// entitlement COVERAGE — a different law from the bounded one-label
    /// suffix the rpId host-binding matcher enforces, and deliberately not
    /// merged with it: what the codesigning domain line grants is exactly
    /// this domain plus its subdomain ride, nothing deeper and nothing
    /// shallower. An rpId outside it cannot run a platform ceremony in this
    /// build at all, so the bridge refuses fail-closed instead of letting
    /// the provider swallow the ceremony.
    private static func entitledDomainCovers(_ rpId: String) -> Bool {
        let rp = normalizedHost(rpId)
        if rp.isEmpty {
            return false
        }
        return rp == entitledPlatformPasskeyDomain
            || rp.hasSuffix("." + entitledPlatformPasskeyDomain)
    }

    /// The user-facing refusal for a non-entitled platform rpId (owner law
    /// (b)'s "route to security-key/hybrid only" half). The wording carries
    /// "not available" so the JS helper `webauthnErrorMessage` classifies it
    /// as the passkeys-unavailable sentence — never the cancel sentence.
    private static func rejectNotEntitled(
        _ reject: @escaping RCTPromiseRejectBlock
    ) {
        reject(
            "rp_id_not_entitled",
            "Platform passkeys are not available for this server's domain — sign in with a security key or a browser passkey instead.",
            nil
        )
    }

    // MARK: - Exported methods

    /// S-mnative-028 (finding phlix-mobile-native-030): this is an OS-version
    /// gate, NOT a capability probe — and no probe is implemented here, on
    /// purpose.
    ///
    /// `#available(iOS 15.0)` answers exactly one question, "does the system
    /// ship the passkey API?", and nothing else. Whether THIS device can
    /// actually run a ceremony — a passcode or biometric enrolled, biometrics
    /// permitted for passkeys, no Screen Time / MDM restriction on
    /// passwords-and-passkeys, iCloud Keychain not disabled by policy — is not
    /// public: `AuthenticationServices` exposes no "is a platform provider
    /// available" query (the provider is a system lane an app cannot ask), and
    /// the one availability-shaped API Apple does ship,
    /// `ASAuthorizationWebBrowserPublicKeyCredentialManager` (iOS 17.4+), is a
    /// registered-web-browser authorization gate, not a passkey-provider probe
    /// for an app like this one.
    ///
    /// The fake probes rejected instead of implemented:
    ///   * `LAContext.canEvaluatePolicy(.deviceOwnerAuthentication)` — it tests
    ///     biometrics/passcode for LOCAL AUTH, not passkeys: it answers false
    ///     on a Touch-ID-less iPad whose passkeys work fine and true on a
    ///     device whose passkeys Screen Time has removed, and it drags
    ///     LocalAuthentication (plus its usage-string law) into a module that
    ///     never authenticates.
    ///   * `ASAuthorizationAppleIDProvider.getCredentialState` — that is the
    ///     Apple ID provider, a different credential family entirely.
    ///   * A throwaway ceremony to sniff the error — it raises the very system
    ///     sheet this gate exists to avoid showing.
    /// Each would answer "supported" from evidence that does not imply it.
    ///
    /// The asymmetry with Android is therefore real and stays documented, not
    /// papered over: the Kotlin bridge CAN probe three live conditions (API
    /// level, `KeyguardManager.isDeviceSecure`, `GoogleApiAvailability` — see
    /// `passkeyProviderAvailable()` in PhlixWebAuthnModule.kt) while iOS can
    /// only report the API. A `true` here is a promise about the OS version,
    /// never about the device, so callers must treat a ceremony rejection as
    /// the authoritative capability answer. The honest half of the cure lives
    /// in `didCompleteWithError`: an absent/refused provider rejects with its
    /// own `provider_unavailable` code and wording the UI already explains,
    /// instead of hiding inside the generic `ceremony_failed`.
    @objc(isSupported:rejecter:)
    func isSupported(
        _ resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        // OS-version gate ONLY — see the docblock above (S-mnative-028).
        if #available(iOS 15.0, *) {
            resolve(true)
        } else {
            resolve(false)
        }
    }

    @objc(register:expectedRpId:resolver:rejecter:)
    func register(
        _ optionsJson: String,
        expectedRpId: String,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard #available(iOS 15.0, *) else {
            reject("unsupported", "Passkeys require iOS 15 or newer.", nil)
            return
        }
        // S-native-15: the connected host arrives bound; an empty one is a
        // wiring bug, not a pass.
        let expected = PhlixWebAuthn.normalizedHost(expectedRpId)
        if expected.isEmpty {
            reject(
                "rp_id_missing",
                "No connected-server host was bound to this passkey ceremony.",
                nil
            )
            return
        }
        guard
            let data = optionsJson.data(using: .utf8),
            let options = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
        else {
            reject("bad_options", "Invalid registration options JSON.", nil)
            return
        }

        let rp = options["rp"] as? [String: Any]
        let user = options["user"] as? [String: Any]
        let rpId = PhlixWebAuthn.normalizedHost((rp?["id"] as? String) ?? "")
        if rpId.isEmpty {
            reject(
                "rp_id_missing",
                "The passkey ceremony options carry no relying-party id to bind against.",
                nil
            )
            return
        }
        if !PhlixWebAuthn.rpIdIsHostOrOneLabelSuffix(rpId: rpId, expectedHost: expected) {
            reject(
                "rp_id_mismatch",
                "The passkey ceremony names a relying party that is not the connected server.",
                nil
            )
            return
        }
        // S-monce-003 (owner law (b)): the rpId passed host binding, but this
        // build is entitled for platform passkeys on one domain only
        // (webcredentials:phlix.app + every subdomain). A self-hosted rpId is
        // not entitled — Apple would fail the ceremony opaquely inside the
        // provider — so refuse it here, fail-closed, before any sheet.
        if !PhlixWebAuthn.entitledDomainCovers(rpId) {
            PhlixWebAuthn.rejectNotEntitled(reject)
            return
        }
        guard
            let challengeStr = options["challenge"] as? String,
            let challenge = PhlixWebAuthn.dataFromBase64url(challengeStr),
            let userIdStr = user?["id"] as? String,
            let userId = PhlixWebAuthn.dataFromBase64url(userIdStr)
        else {
            reject("bad_options", "Missing challenge / user.id in options.", nil)
            return
        }
        let userName = (user?["name"] as? String) ?? (user?["displayName"] as? String) ?? ""

        let provider = ASAuthorizationPlatformPublicKeyCredentialProvider(
            relyingPartyIdentifier: rpId
        )
        let request = provider.createCredentialRegistrationRequest(
            challenge: challenge,
            name: userName,
            userID: userId
        )

        // S-mnative-009 (finding phlix-mobile-native-009): the server's
        // authenticatorSelection policy is CONSUMED, not dropped. Android has
        // always handed the options JSON verbatim to Credential Manager, which
        // reads residentKey / userVerification / excludeCredentials itself;
        // this manual parse ignored them, so duplicate passkeys could be
        // minted and UV levels downgraded without the server knowing.
        //
        // authenticatorAttachment is deliberately NOT mapped: this bridge is
        // platform-only (ASAuthorizationPlatformPublicKeyCredentialProvider),
        // so the attachment is platform by construction — setting it would be
        // theater, and refusing a server that asked for "cross-platform" here
        // would diverge from the Android provider lane, which answers that
        // request with its own capability rules.
        if let selection = options["authenticatorSelection"] as? [String: Any] {
            // residentKey -> requireResidentKey/crk semantics. The spec makes
            // residentKey outrank the legacy boolean and equates "required"
            // with requireResidentKey=true, so BOTH halves of the Apple
            // request carry the same answer.
            if let residentKey = selection["residentKey"] as? String {
                switch residentKey {
                case "required":
                    request.residentKey = .required
                    request.requireResidentKey = true
                case "preferred":
                    request.residentKey = .preferred
                    request.requireResidentKey = false
                case "discouraged":
                    request.residentKey = .discouraged
                    request.requireResidentKey = false
                default:
                    // An unrecognized value is a corrupt policy, not a licence
                    // to guess — refuse before any sheet appears.
                    reject(
                        "authenticator_selection_invalid",
                        "The server's authenticatorSelection carries an unrecognized residentKey value; refusing to guess.",
                        nil
                    )
                    return
                }
            } else if let legacy = selection["requireResidentKey"] as? Bool {
                // Legacy-only request (no residentKey): the spec equates
                // requireResidentKey=true with residentKey "required", so the
                // crk flag carries to both halves for modern authenticators.
                request.requireResidentKey = legacy
                if legacy {
                    request.residentKey = .required
                }
            }
            // userVerification -> the ASAuthorizationPublicKeyCredential
            // user-verification constants. Absent means the spec default
            // ("preferred"), which is also Apple's default — so leaving the
            // property unset honors the policy rather than dropping it. An
            // unrecognized value is refused, never silently downgraded.
            if let uv = selection["userVerification"] as? String {
                switch uv {
                case "required":
                    request.userVerificationRequirement = .required
                case "preferred":
                    request.userVerificationRequirement = .preferred
                case "discouraged":
                    request.userVerificationRequirement = .discouraged
                default:
                    reject(
                        "authenticator_selection_invalid",
                        "The server's authenticatorSelection carries an unrecognized userVerification value; refusing to guess.",
                        nil
                    )
                    return
                }
            }
        }

        // excludeCredentials -> descriptor list, with the SAME fail-closed law
        // the assertion-side allowCredentials arm learned in S-native-14: the
        // server NAMING credentials and every listed id failing base64url
        // decode is a corrupt request, not an absent constraint — falling
        // through there would mint a passkey the server explicitly excluded.
        // Only a missing or empty array means "no exclusion".
        if let exclude = options["excludeCredentials"] as? [[String: Any]],
           !exclude.isEmpty {
            let descriptors = exclude.compactMap { entry -> ASAuthorizationPlatformPublicKeyCredentialDescriptor? in
                guard
                    let idStr = entry["id"] as? String,
                    let idData = PhlixWebAuthn.dataFromBase64url(idStr)
                else { return nil }
                return ASAuthorizationPlatformPublicKeyCredentialDescriptor(
                    credentialID: idData
                )
            }
            if descriptors.isEmpty {
                reject(
                    "exclude_credentials_invalid",
                    "The server's excludeCredentials list carried no decodable credential id; refusing to run a ceremony that could mint a duplicate.",
                    nil
                )
                return
            }
            request.excludeCredentials = descriptors
        }

        runCeremony(request: request, isRegistration: true, resolve: resolve, reject: reject)
    }

    @objc(authenticate:expectedRpId:resolver:rejecter:)
    func authenticate(
        _ optionsJson: String,
        expectedRpId: String,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard #available(iOS 15.0, *) else {
            reject("unsupported", "Passkeys require iOS 15 or newer.", nil)
            return
        }
        // S-native-15: same bound-host law as the registration ceremony.
        let expected = PhlixWebAuthn.normalizedHost(expectedRpId)
        if expected.isEmpty {
            reject(
                "rp_id_missing",
                "No connected-server host was bound to this passkey ceremony.",
                nil
            )
            return
        }
        guard
            let data = optionsJson.data(using: .utf8),
            let options = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
        else {
            reject("bad_options", "Invalid authentication options JSON.", nil)
            return
        }

        let rpId = PhlixWebAuthn.normalizedHost((options["rpId"] as? String) ?? "")
        if rpId.isEmpty {
            reject(
                "rp_id_missing",
                "The passkey ceremony options carry no relying-party id to bind against.",
                nil
            )
            return
        }
        if !PhlixWebAuthn.rpIdIsHostOrOneLabelSuffix(rpId: rpId, expectedHost: expected) {
            reject(
                "rp_id_mismatch",
                "The passkey ceremony names a relying party that is not the connected server.",
                nil
            )
            return
        }
        // S-monce-003 (owner law (b)): same entitlement gate as registration —
        // an assertion under a non-entitled rpId is refused before the sheet.
        if !PhlixWebAuthn.entitledDomainCovers(rpId) {
            PhlixWebAuthn.rejectNotEntitled(reject)
            return
        }
        guard
            let challengeStr = options["challenge"] as? String,
            let challenge = PhlixWebAuthn.dataFromBase64url(challengeStr)
        else {
            reject("bad_options", "Missing challenge in options.", nil)
            return
        }

        let provider = ASAuthorizationPlatformPublicKeyCredentialProvider(
            relyingPartyIdentifier: rpId
        )
        let request = provider.createCredentialAssertionRequest(challenge: challenge)

        // Constrain to the server-supplied allowCredentials when present.
        // S-native-14 (finding phlix-mobile-native-009), honest handling: the
        // server NAMING credentials and every listed id failing base64url
        // decode is a corrupt request, not an absent constraint — the old
        // `if !descriptors.isEmpty` sent an UNCONSTRAINED request in exactly
        // that case, silently weakening "sign with one of these" to "sign
        // with any". Only a missing or empty array means "no constraint".
        if let allow = options["allowCredentials"] as? [[String: Any]],
           !allow.isEmpty {
            let descriptors = allow.compactMap { entry -> ASAuthorizationPlatformPublicKeyCredentialDescriptor? in
                guard
                    let idStr = entry["id"] as? String,
                    let idData = PhlixWebAuthn.dataFromBase64url(idStr)
                else { return nil }
                return ASAuthorizationPlatformPublicKeyCredentialDescriptor(
                    credentialID: idData
                )
            }
            if descriptors.isEmpty {
                reject(
                    "allow_credentials_invalid",
                    "The server's allowCredentials list carried no decodable credential id; refusing to run an unconstrained assertion.",
                    nil
                )
                return
            }
            request.allowedCredentials = descriptors
        }

        runCeremony(request: request, isRegistration: false, resolve: resolve, reject: reject)
    }

    @available(iOS 15.0, *)
    private func runCeremony(
        request: ASAuthorizationRequest,
        isRegistration: Bool,
        resolve: @escaping RCTPromiseResolveBlock,
        reject: @escaping RCTPromiseRejectBlock
    ) {
        DispatchQueue.main.async {
            // S-native-14 (finding phlix-mobile-native-033): resolve a REAL
            // on-screen presentation anchor BEFORE the ceremony starts. The
            // old delegate fabricated a detached anchor window when no
            // foreground scene/key window existed — the sheet attached to an
            // invisible window, the ceremony hung, and with no visible prompt
            // there was no user-cancel route. Honest posture: no anchor,
            // refuse with presentation_unavailable.
            guard let anchor = PhlixWebAuthn.currentPresentationAnchor() else {
                reject(
                    "presentation_unavailable",
                    "No foreground window is available to present the passkey prompt.",
                    nil
                )
                return
            }

            let delegate = CeremonyDelegate(
                isRegistration: isRegistration,
                anchor: anchor,
                resolve: resolve,
                reject: { code, message, error in reject(code, message, error) },
                onFinish: { [weak self] finishedController in
                    // The completion callback hands back the controller that
                    // finished, so this drops exactly that ceremony's strong
                    // pair — a concurrent one stays untouched.
                    let key = ObjectIdentifier(finishedController)
                    DispatchQueue.main.async {
                        self?.ceremonies[key] = nil
                    }
                }
            )

            let controller = ASAuthorizationController(authorizationRequests: [request])
            controller.delegate = delegate
            controller.presentationContextProvider = delegate

            // S-native-14: STRONG ownership of the pair until
            // didCompleteWithAuthorization / didCompleteWithError fires (which
            // is what the onFinish removal above performs). The weak-delegate
            // controller cannot be swept by ARC mid-ceremony.
            self.ceremonies[ObjectIdentifier(controller)] = Ceremony(
                controller: controller,
                delegate: delegate
            )

            controller.performRequests()
        }
    }

    /// The active foreground window scene's key window — falling back to any
    /// window of that scene while the key window is mid-transition, so the
    /// sheet still lands on a visible surface. Returns nil when there is no
    /// foreground-active window scene at all; the caller must then REFUSE the
    /// ceremony rather than fabricate an off-screen anchor. (Multi-scene /
    /// iPad safe; `UIApplication.shared.windows` is deprecated since iOS 15.)
    @available(iOS 15.0, *)
    private static func currentPresentationAnchor() -> ASPresentationAnchor? {
        guard let scene = UIApplication.shared.connectedScenes
            .compactMap({ $0 as? UIWindowScene })
            .first(where: { $0.activationState == .foregroundActive })
        else {
            return nil
        }
        return scene.windows.first { $0.isKeyWindow } ?? scene.windows.first
    }
}

// MARK: - Ceremony delegate

@available(iOS 15.0, *)
private class CeremonyDelegate: NSObject,
    ASAuthorizationControllerDelegate,
    ASAuthorizationControllerPresentationContextProviding {

    private let isRegistration: Bool
    private let resolve: RCTPromiseResolveBlock
    private let reject: (String, String, Error?) -> Void
    // S-native-14: cleanup is keyed by the CONTROLLER that finished, so each
    // ceremony removes exactly its own entry and a concurrent one is safe.
    private let onFinish: (ASAuthorizationController) -> Void
    // S-native-14 (finding phlix-mobile-native-033): the anchor is resolved
    // (and held) BEFORE the ceremony starts — this delegate never hands the
    // controller a fabricated off-screen window.
    private let anchor: ASPresentationAnchor
    // The JS promise settles at most once per ceremony, even if a completion
    // callback pattern ever doubled up.
    private var settled = false

    init(
        isRegistration: Bool,
        anchor: ASPresentationAnchor,
        resolve: @escaping RCTPromiseResolveBlock,
        reject: @escaping (String, String, Error?) -> Void,
        onFinish: @escaping (ASAuthorizationController) -> Void
    ) {
        self.isRegistration = isRegistration
        self.anchor = anchor
        self.resolve = resolve
        self.reject = reject
        self.onFinish = onFinish
    }

    private static func base64url(_ data: Data) -> String {
        return data.base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }

    private static func jsonString(_ object: [String: Any]) -> String? {
        guard let data = try? JSONSerialization.data(withJSONObject: object, options: []) else {
            return nil
        }
        return String(data: data, encoding: .utf8)
    }

    func authorizationController(
        controller: ASAuthorizationController,
        didCompleteWithAuthorization authorization: ASAuthorization
    ) {
        // S-native-14: settle once, then drop this ceremony's strong pair —
        // the controller is released only AFTER the callback completes.
        defer { onFinish(controller) }
        guard !settled else { return }
        settled = true

        if let reg = authorization.credential
            as? ASAuthorizationPlatformPublicKeyCredentialRegistration {
            // S-mnative-029 (finding phlix-mobile-native-031): nil attestation
            // is a failed ceremony, not a payload missing one key. Refuse with
            // the dedicated code and return — a structurally-valid keyless
            // credential must never reach the server's verify endpoint.
            guard let attestation = reg.rawAttestationObject else {
                reject(
                    "attestation_missing",
                    "The passkey provider finished the ceremony without an attestation object; no credential was registered.",
                    nil
                )
                return
            }
            let rawId = CeremonyDelegate.base64url(reg.credentialID)
            let response: [String: Any] = [
                "clientDataJSON": CeremonyDelegate.base64url(reg.rawClientDataJSON),
                "attestationObject": CeremonyDelegate.base64url(attestation),
            ]
            let credential: [String: Any] = [
                "id": rawId,
                "rawId": rawId,
                "type": "public-key",
                "response": response,
            ]
            if let json = CeremonyDelegate.jsonString(credential) {
                resolve(json)
            } else {
                reject("encode_failed", "Failed to encode attestation.", nil)
            }
            return
        }

        if let assertion = authorization.credential
            as? ASAuthorizationPlatformPublicKeyCredentialAssertion {
            let rawId = CeremonyDelegate.base64url(assertion.credentialID)
            var response: [String: Any] = [
                "clientDataJSON": CeremonyDelegate.base64url(assertion.rawClientDataJSON),
                "authenticatorData": CeremonyDelegate.base64url(assertion.rawAuthenticatorData),
                "signature": CeremonyDelegate.base64url(assertion.signature),
            ]
            response["userHandle"] = CeremonyDelegate.base64url(assertion.userID)
            let credential: [String: Any] = [
                "id": rawId,
                "rawId": rawId,
                "type": "public-key",
                "response": response,
            ]
            if let json = CeremonyDelegate.jsonString(credential) {
                resolve(json)
            } else {
                reject("encode_failed", "Failed to encode assertion.", nil)
            }
            return
        }

        reject("unexpected_credential", "Unexpected credential type.", nil)
    }

    func authorizationController(
        controller: ASAuthorizationController,
        didCompleteWithError error: Error
    ) {
        // S-native-14: same once-only settle + keyed teardown as success path.
        defer { onFinish(controller) }
        guard !settled else { return }
        settled = true

        let nsError = error as NSError
        if nsError.domain == ASAuthorizationErrorDomain,
           nsError.code == ASAuthorizationError.Code.canceled.rawValue {
            reject("user_canceled", "Passkey prompt was cancelled.", error)
            return
        }
        // S-mnative-028 (finding phlix-mobile-native-030): "the provider could
        // not run" is NOT the same answer as "the ceremony failed", and it is
        // the answer the OS-version-only isSupported() gate above cannot give.
        // Two documented surfaces mean this device has no passkey provider it
        // is allowed to use right now — no passcode/biometric enrolled, or
        // Screen Time / MDM restriction on passwords-and-passkeys:
        //   * ASAuthorizationError.notHandled — the request reached NO provider;
        //   * anything in the ASExtensionError domain — the credential-provider
        //     lane itself refused or could not run.
        // Both reject with their OWN code plus wording the JS helper's
        // unavailable arm already explains (`webauthnErrorMessage` maps "not
        // available"/"unavailable" text to the passkeys-unavailable sentence),
        // so the user is told the capability is missing instead of being shown
        // a generic failure whose only detail is a system string. A cancel the
        // user performed INSIDE the provider lane stays user_canceled — that is
        // a choice, not a missing capability.
        if nsError.domain == ASExtensionErrorDomain,
           nsError.code == ASExtensionError.Code.userCanceled.rawValue {
            reject("user_canceled", "Passkey prompt was cancelled.", error)
            return
        }
        let providerRefused =
            (nsError.domain == ASAuthorizationErrorDomain
                && nsError.code == ASAuthorizationError.Code.notHandled.rawValue)
            || nsError.domain == ASExtensionErrorDomain
        if providerRefused {
            reject(
                "provider_unavailable",
                "No passkey provider is available on this device — passkeys are not available until a passcode or biometric is set up and passkeys are allowed in Screen Time.",
                error
            )
            return
        }
        reject("ceremony_failed", error.localizedDescription, error)
    }

    func presentationAnchor(
        for controller: ASAuthorizationController
    ) -> ASPresentationAnchor {
        // S-native-14 (finding phlix-mobile-native-033): the anchor was
        // resolved on the main queue when the ceremony started — the sheet
        // presents on the visible window it was found on, never on a
        // fabricated detached window.
        return anchor
    }
}
