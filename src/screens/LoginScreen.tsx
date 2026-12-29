/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/LoginScreen.tsx
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_SERVER_HOST } from '../utils/serverLabel';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  ActivityIndicator,
} from 'react-native';
import { SafeContainer } from '../components/layout';
import { useAuthStore } from '../stores/useAuthStore';
import { useSettingsStore } from '../stores/useSettingsStore';
import { apiErrorMessage } from '../api/client';
import { t } from '../i18n'; // S-mui-011 (phlix-mobile-ui-012/013): catalog-backed copy
// S-mobile-once-33 (phlix-mobile-once-033): the Quick-Connect entry
// affordance parks `phlix://quick-connect` instead of navigating — the
// approver screen only exists behind the auth gate, and the post-auth
// replay in RootNavigator drains the park through the linking table.
import { parkPendingDeepLink } from '../navigation/deepLinkGate';
import { colors } from '../theme/tokens'; // S-ui-17: AA placeholder ink
// S-mui-019 (findings mobile-ui-021/022/025): the convicted #0066cc ink and
// #dc3545 error sites move to the AA palette slots AND follow the live theme
// (memoized per palette); the static `colors` import stays for the
// placeholder law (wmin61UiPins pins placeholderTextColor={colors.placeholderText}).
import { useThemePalette } from '../theme/useTheme';
import type { MobilePalette } from '../theme/serverTheme';
import { webAuthnService } from '../services/WebAuthnService';
import {
  cleanUsername,
  webauthnErrorMessage,
} from './webauthn/webauthnHelpers';
// S-monce-027 (finding mobile-once-028): "Nearby servers" LAN discovery.
// Additive by law: the manual-URL path and the quiet no-results state are
// UNCHANGED — a probe that finds nothing (or is refused by the OS, or has no
// native module at all) leaves this screen exactly as it was. The whole
// section renders ONLY when the native multicast pump is linked
// (isAvailable()); under Jest / web / any build without the module it renders
// nothing, which is also what keeps every existing LoginScreen pin test
// byte-identical.
import { isAvailable as discoveryAvailable } from '../native/PhlixDiscovery';
import { probeNearbyServers } from '../services/discovery/probe';
import { serverFieldForTap } from '../services/discovery/reducer';
import type { DiscoveredServer } from '../services/discovery/types';

/**
 * Normalize a hand-typed server address (audit M6).
 *
 * Scheme-less input defaults to **https** — mirroring the hub's
 * `HubAuthService.normalizeHubUrl` ("ensure https") — so a missed prefix can
 * never silently downgrade a remote connection to cleartext. Plaintext http
 * stays reachable by EXPLICIT opt-in (typing `http://` yourself, e.g. a LAN
 * lab box); it is never the implicit outcome.
 */
function normalizeServerUrl(rawUrl: string): string {
  const url = rawUrl.trim();
  if (!url.startsWith('http://') && !url.startsWith('https://')) {
    return `https://${url}`;
  }
  return url;
}

/**
 * MW-024 (review mobile__casualgamer #3): the Server field is OPTIONAL.
 * A brand-new viewer has no address to type — refusing blank turned the
 * README's "the app defaults to https://api.phlix.app" promise (tier 3 of
 * `src/api/client.ts` getServerRoot) into dead prose: nobody could reach
 * that default through the form. Blank now means "no override": the saved
 * address is CLEARED and the API tiers dial the app's built-in default, so
 * what the field shows is exactly what the app connects to. A typed address
 * keeps the audit-M6 https-by-default law untouched ({@link
 * normalizeServerUrl}).
 *
 * @returns '' for the default lane; otherwise the normalized address.
 */
function resolveServerTarget(rawField: string): string {
  const raw = rawField.trim();
  return raw === '' ? '' : normalizeServerUrl(raw);
}

const LoginScreen: React.FC = () => {
  // S-mui-019: the themed half of the stylesheet follows the live palette
  // (one memoized derivation per theme change); layout-only styles stay
  // module-level StyleSheet entries.
  const palette = useThemePalette();
  const styles = useMemo(() => makeStyles(palette), [palette]);
  // M-MOBILE-73 (review mobile__casualgamer Minor 1): "sign out and you
  // retype the server URL" no more — the last-connected address is a
  // persisted preference (setServerUrl runs on every login), not a secret.
  // Seed once; the field stays fully editable.
  const [serverUrl, setServerUrl] = useState(() =>
    useSettingsStore.getState().serverUrl
  );
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  // M-MOBILE-05 — account creation reachable from day 1. `mode` flips the
  // same form between sign-in and signup; the server decides whether signup
  // is open (token response = signed in), gated by approval (pending notice),
  // or disabled (contract error surfaced verbatim through apiErrorMessage).
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [notice, setNotice] = useState<string | null>(null);
  const [passkeySupported, setPasskeySupported] = useState(false);
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  // M-MOBILE-47 (review mobile__gameux m13): the form had no Enter path at
  // all — returnKeyType next/go plus a focus chain makes the keyboard's own
  // action walk Server → Username → (go) Sign in.
  // MW-008 (review mobile__exploiter #1): the chain and the submit are now
  // MODE-AWARE. Signup inserts an Email field between Username and Password,
  // so the keyboard must walk it (not skip it), and the Password "Go" key
  // dispatches the SAME action as the button (was: handleLogin hard-coded —
  // keyboard Go in signup mode fired POST /auth/login and the signup path
  // was unreachable by keyboard).
  const usernameRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const emailRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const passwordRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  // S-mui-004 (finding mobile-ui-004): one in-flight law over BOTH auth
  // entries. The passkey ceremony never touches the store — webAuthnService
  // owns it — so `isLoading` cannot see it, and the password handlers could
  // run straight through a live ceremony (the passkey button's
  // `disabled={passkeyBusy || isLoading}` attr only covers the mouse on that
  // one button; keyboard 'Go' and programmatic presses bypass it). This ref
  // mirrors `passkeyBusy` for SYNCHRONOUS reads: the ceremony raises it
  // before its first await and clears it in the finally, and every submit
  // handler obeys it exactly like the store gate. The state stays cosmetic
  // (spinner swap); the ref is the law.
  const passkeyBusyRef = useRef(false);
  // S-monce-027 (finding mobile-once-028): "Nearby servers". The whole rail
  // is ADDITIVE: `showDiscovery` is false wherever the native multicast pump
  // is not linked (web, Jest, a build without the module), and then this
  // screen renders byte-for-byte what it rendered before — the manual-URL
  // path is the fallback for every discovery outcome, including a probe that
  // finds nothing and one the OS refuses. The probe is viewer-triggered
  // (never on mount): on iOS the first multicast send raises the local-
  // network permission prompt, and a prompt nobody asked for on the sign-in
  // screen is exactly the ambush posture this estate refuses.
  const showDiscovery = discoveryAvailable();
  const [discoveryProbing, setDiscoveryProbing] = useState(false);
  const [discovered, setDiscovered] = useState<DiscoveredServer[]>([]);
  const [discoveryDenied, setDiscoveryDenied] = useState(false);
  // The quiet no-results line appears only AFTER a search has actually run —
  // a screen that has never probed shows the button and nothing else.
  const [hasSearched, setHasSearched] = useState(false);

  const runDiscovery = useCallback(async () => {
    setDiscoveryProbing(true);
    setDiscoveryDenied(false);
    // The probe NEVER throws: found-nothing and permission-refusal both
    // arrive as an outcome, and the quiet no-results state is simply the
    // manual form unchanged (the acceptance's explicit regression law).
    const outcome = await probeNearbyServers();
    setDiscovered(outcome.servers);
    setDiscoveryDenied(outcome.permissionDenied);
    setHasSearched(true);
    setDiscoveryProbing(false);
  }, []);

  const login = useAuthStore((state) => state.login);
  const register = useAuthStore((state) => state.register);
  const isLoading = useAuthStore((state) => state.isLoading);
  // S-mui-002 (finding mobile-ui-002): the store's error slot was write-only
  // prose. The M3 auth-invalidation rail and checkAuth's catch arm both fill
  // it, and the store's own comment calls it "the error slot the sign-in
  // screen renders" — but no screen ever read it, so a session proven dead by
  // the refresh flow landed the viewer on a silent sign-in form. Read the slot
  // into the banner live, and consume it ONE-SHOT on mount: crossing the mount
  // boundary is the slot's job (the auth gate lands here with the error
  // already set), and once this screen has taken it the slot clears, so a
  // later remount can never resurrect a stale notice.
  const storeError = useAuthStore((state) => state.error);

  useEffect(() => {
    const pending = useAuthStore.getState().error;
    if (pending !== null) {
      setError(pending);
      useAuthStore.setState({ error: null });
    }
  }, []);

  useEffect(() => {
    let active = true;
    webAuthnService
      .isSupported()
      .then((ok) => {
        if (active) {
          setPasskeySupported(ok);
        }
      })
      .catch(() => {
        if (active) {
          setPasskeySupported(false);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  // Passwordless sign-in: reuses the server URL + username fields. The auth gate
  // (RootNavigator reads useAuthStore) navigates on success, exactly like a
  // password login.
  const handlePasskeyLogin = async () => {
    // S-mui-004: the same one-in-flight law read from the other side — a
    // password dispatch in flight (the store's LIVE isLoading) or a second
    // entry on this lane itself (the busy ref) swallows this call before ANY
    // work: no error reset, no settings write, no ceremony. The button's
    // disabled attr is cosmetic cover; this gate is the law.
    if (useAuthStore.getState().isLoading || passkeyBusyRef.current) {
      return;
    }
    const name = cleanUsername(username);
    if (!name) {
      setError('Enter your username to sign in with a passkey.');
      return;
    }

    // Persist the connection target before authenticating (same as password
    // login — the server URL is an input, not part of the response).
    // MW-024: blank is the DEFAULT lane — it must also CLEAR a stale saved
    // override, so what the field shows is exactly what the app connects to.
    const url = resolveServerTarget(serverUrl);
    useSettingsStore.getState().setServerUrl(url);

    try {
      setError(null);
      setPasskeyBusy(true);
      passkeyBusyRef.current = true;
      await webAuthnService.loginWithPasskey(name);
    } catch (err) {
      setError(webauthnErrorMessage(err));
    } finally {
      passkeyBusyRef.current = false;
      setPasskeyBusy(false);
    }
  };

  // ui-027 (review mobile__ui): keyboard 'Go' called these handlers
  // UNCONDITIONALLY while the button sat disabled={isLoading} — mashing Enter
  // stacked POST /auth/login round-trips (and on signup, duplicate register
  // calls racing a 409/400 cascade). The gate opens BOTH submit handlers, so
  // every entry surface obeys one in-flight law, and it reads the LIVE store
  // value via getState() — never the render-closure `isLoading`, which can
  // still read false within the tick before React commits the spinner. This
  // is the UI half of the MW-009/S-data-28 store latches; it holds the line
  // on its own. S-mui-004 widens the law to the passkey lane: the store
  // cannot see a ceremony, so the busy ref is the gate's second half.
  const handleLogin = async () => {
    if (useAuthStore.getState().isLoading) {
      return; // an auth dispatch is in flight; it owns the outcome.
    }
    if (passkeyBusyRef.current) {
      return; // a passkey ceremony owns the screen; zero dispatch.
    }
    // MW-024: the Server field is optional — blank means "dial the app's
    // built-in default" (client.ts tier 3), so only the identity fields are
    // required here any more.
    if (!username.trim() || !password.trim()) {
      setError(t('errors.fill_in_all_fields'));
      return;
    }

    // Scheme-less input goes https (audit M6 — cleartext http only by explicit
    // opt-in). See {@link resolveServerTarget}. The store's login persists a
    // typed address; the blank lane must explicitly drop the override so the
    // tiers actually fall through to the default.
    const url = resolveServerTarget(serverUrl);
    if (url === '') {
      useSettingsStore.getState().setServerUrl('');
    }

    try {
      setError(null);
      await login(url, username, password);
    } catch (err) {
      // The store already parsed the server's contract `{ error, code }` body;
      // read it through the SAME parser here (audit M2) so the viewer sees the
      // real reason ("Invalid credentials (auth.invalid_credentials)") instead
      // of axios' transport string.
      setError(apiErrorMessage(err, 'Sign-in failed.'));
    }
  };

  // M-MOBILE-05 — account creation. Validates the same server/user/pass fields
  // plus the email `/auth/register` requires; routes the outcome either to the
  // auth gate (mode flips to an open session) or to a notice (approval-gated).
  const handleSignup = async () => {
    // ui-027: same in-flight law as handleLogin (see its gate comment).
    if (useAuthStore.getState().isLoading) {
      return; // a dispatch is in flight; it owns the outcome.
    }
    // S-mui-004: and the same passkey-ceremony half — signup is an auth
    // entry too, so a live ceremony blocks it with zero dispatch.
    if (passkeyBusyRef.current) {
      return;
    }
    // MW-024: same optional-server law as sign-in (see handleLogin).
    if (!username.trim() || !password.trim()) {
      setError(t('errors.fill_in_all_fields'));
      return;
    }
    if (!email.trim()) {
      setError('Email is required to create an account.');
      return;
    }

    const url = resolveServerTarget(serverUrl);
    if (url === '') {
      useSettingsStore.getState().setServerUrl('');
    }
    try {
      setError(null);
      setNotice(null);
      const result = await register(url, username, email, password);
      if (result.outcome === 'pending') {
        setNotice(result.message || 'Account created — awaiting approval.');
      }
      // 'authenticated' → the auth gate navigates on the store state change.
    } catch (err) {
      setError(apiErrorMessage(err, 'Account creation failed.'));
    }
  };

  return (
    <SafeContainer>
      {/* MOB-19: Android already resizes the window (AndroidManifest
          windowSoftInputMode=adjustResize), so a 'height' behavior here
          double-adjusts and jumps the form. Pad on iOS only. */}
      <KeyboardAvoidingView
        style={styles.container}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          {/* Logo/Header */}
          <View style={styles.header}>
            <Text style={styles.logo}>📺</Text>
            <Text style={styles.appName}>Phlix</Text>
            <Text style={styles.tagline}>Media Server</Text>
          </View>

          {/* Form */}
          <View style={styles.form}>
            {/* S-mui-002: the local form error outranks the store slot; the
                store error (session-expiry / auth-check copy) shows whenever
                nothing local is on top of it. */}
            {(error ?? storeError) && (
              <View style={styles.errorContainer}>
                <Text style={styles.errorText} accessibilityLiveRegion="polite">
                  {error ?? storeError}
                </Text>
              </View>
            )}

            {notice && (
              <View style={styles.noticeContainer}>
                {/* S-mui-042 (finding mobile-ui-059): the pending-approval /
                    pairing notice appeared in silence — the error banner above
                    was already a live region (S-ui-16), this one was not, so a
                    screen-reader user who signed up never heard that the
                    account is awaiting approval. Same polite announcement. */}
                <Text style={styles.noticeText} accessibilityLiveRegion="polite">
                  {notice}
                </Text>
              </View>
            )}

            <View style={styles.inputContainer}>
              <Text style={styles.inputLabel}>Server URL</Text>
              <TextInput
                style={styles.input}
                value={serverUrl}
                onChangeText={setServerUrl}
                // ui-035: the placeholder now models the https-default law
                // (a prefix-less address dials https) instead of advertising
                // http://; the help copy below states both lanes honestly.
                placeholder="https://phlix.example.com:8096"
                placeholderTextColor={colors.placeholderText}
                // S-ui-15 (phlix-mobile-ui-017): the visible field labels are
                // sibling Text nodes a screen reader never associates with the
                // input — carry the label on the control itself (all fields).
                accessibilityLabel="Server URL"
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                returnKeyType="next"
                onSubmitEditing={() => usernameRef.current?.focus()}
                blurOnSubmit={false}
              />
              {/* M-MOBILE-02 (review mobile__casualgamer #2): the placeholder
                  advertised http:// while a prefix-less address dials https
                  (audit-M6 law — kept verbatim). Say what the field does.
                  MW-024: one plain sentence for a day-one viewer — whose
                  server this is and where the address comes from — plus the
                  blank-field default lane. */}
              <Text style={styles.inputHelp}>
                No prefix connects over https — for a server on your network,
                use the full http:// address. This app connects to your own
                Phlix server: ask its server administrator for the address. Leave the
                field blank to use the app's built-in default server
                ({DEFAULT_SERVER_HOST}) instead.
              </Text>
            </View>

            {showDiscovery && mode === 'signin' && (
              // S-monce-027 (finding mobile-once-028): "Nearby servers". The
              // whole block is additive — it never renders on web/Jest or a
              // build without the native pump, and every state below leaves
              // the manual-URL path exactly as it was. A tap only FILLS the
              // editable field (never auto-dials): the user still presses
              // Sign In, so a hostile LAN advertisement cannot even silently
              // redirect a login attempt — the value is visible and editable.
              <View style={styles.nearbyContainer}>
                <Text style={styles.inputLabel}>Nearby servers</Text>
                <TouchableOpacity
                  style={styles.nearbyButton}
                  onPress={runDiscovery}
                  disabled={discoveryProbing}
                  accessibilityRole="button"
                  accessibilityLabel="Find Phlix servers on my network"
                  accessibilityState={{ disabled: discoveryProbing, busy: discoveryProbing }}
                >
                  {discoveryProbing ? (
                    <ActivityIndicator size="small" color={palette.accentText} />
                  ) : null}
                  <Text style={styles.nearbyButtonText}>
                    {discoveryProbing
                      ? 'Searching your network…'
                      : 'Find servers on my network'}
                  </Text>
                </TouchableOpacity>
                {discovered.map((entry) => (
                  <TouchableOpacity
                    key={entry.id}
                    style={styles.nearbyItem}
                    accessibilityRole="button"
                    accessibilityLabel={`Use server ${entry.name} at ${entry.baseUrl}`}
                    onPress={() => {
                      setServerUrl(serverFieldForTap(entry));
                      setDiscovered([]);
                    }}
                  >
                    <Text style={styles.nearbyItemName} numberOfLines={1}>
                      {entry.name}
                    </Text>
                    <Text style={styles.nearbyItemUrl} numberOfLines={1}>
                      {entry.baseUrl}
                    </Text>
                  </TouchableOpacity>
                ))}
                {discoveryDenied && (
                  <Text style={styles.nearbyHint} accessibilityLiveRegion="polite">
                    Your device blocked local-network access, so no servers
                    could be found. Enter the address above instead.
                  </Text>
                )}
                {!discoveryProbing && !discoveryDenied && discovered.length > 0 && (
                  <Text style={styles.nearbyHint}>
                    Tap a server to fill in its address.
                  </Text>
                )}
                {!discoveryProbing && !discoveryDenied && discovered.length === 0 && hasSearched && (
                  // The acceptance's quiet no-results line: informative, never
                  // blocking — the manual field above is always live.
                  <Text style={styles.nearbyHint} accessibilityLiveRegion="polite">
                    No Phlix servers found on this network — enter the address
                    above. (A server only advertises when its DLNA/Discovery
                    stack is enabled.)
                  </Text>
                )}
              </View>
            )}

            <View style={styles.inputContainer}>
              <Text style={styles.inputLabel}>Username</Text>
              <TextInput
                style={styles.input}
                value={username}
                onChangeText={setUsername}
                placeholder="Enter your username"
                placeholderTextColor={colors.placeholderText}
                accessibilityLabel="Username"
                // S-mui-042 (finding mobile-ui-057): the day-1 credential form
                // was invisible to every autofill surface — zero
                // textContentType/autoComplete in the file, so iOS Keychain
                // offered nothing and Android's Autofill service had no hint to
                // fill (or to advance one step ahead) with. Declare the
                // credential role on each field; the autoComplete token is the
                // HTML hint Android maps to its autofill type, and
                // textContentType is the iOS counterpart.
                textContentType="username"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect={false}
                ref={usernameRef}
                returnKeyType="next"
                onSubmitEditing={() => (mode === 'signup' ? emailRef.current?.focus() : passwordRef.current?.focus())}
                blurOnSubmit={false}
              />
            </View>

            {mode === 'signup' && (
              <View style={styles.inputContainer}>
                <Text style={styles.inputLabel}>Email</Text>
                <TextInput
                  style={styles.input}
                  value={email}
                  onChangeText={setEmail}
                  placeholder="you@example.com"
                  placeholderTextColor={colors.placeholderText}
                  accessibilityLabel="Email"
                  // S-mui-042 (finding mobile-ui-057): signup's email field
                  // gets the address hint (iOS offers the stored address,
                  // Android fills it and steps to the password).
                  textContentType="emailAddress"
                  autoComplete="email"
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="email-address"
                  ref={emailRef}
                  returnKeyType="next"
                  onSubmitEditing={() => passwordRef.current?.focus()}
                  blurOnSubmit={false}
                />
              </View>
            )}

            <View style={styles.inputContainer}>
              <Text style={styles.inputLabel}>Password</Text>
              <TextInput
                style={styles.input}
                value={password}
                onChangeText={setPassword}
                placeholder="Enter your password"
                placeholderTextColor={colors.placeholderText}
                accessibilityLabel="Password"
                // S-mui-042 (finding mobile-ui-057): the credential half of the
                // pair, MODE-AWARE like the focus chain above — sign-in must
                // offer the STORED password ('password' / 'current-password'),
                // signup must never suggest it and instead offers to save the
                // new one ('newPassword' / 'new-password').
                textContentType={mode === 'signup' ? 'newPassword' : 'password'}
                autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                secureTextEntry
                ref={passwordRef}
                returnKeyType="go"
                onSubmitEditing={mode === 'signup' ? handleSignup : handleLogin}
              />
            </View>

            <TouchableOpacity
              style={[styles.loginButton, isLoading && styles.loginButtonDisabled]}
              onPress={mode === 'signup' ? handleSignup : handleLogin}
              disabled={isLoading}
              // S-mui-042 (finding mobile-ui-059): Android does not reliably
              // announce a disabled RN control without an explicit state, and
              // the spinner swap replaced the label entirely — so the submit
              // window was silent. `busy` says "work in flight", `disabled`
              // says "do not activate", both driven by the same isLoading rail
              // that gates the handlers (ui-027).
              accessibilityState={{ disabled: isLoading, busy: isLoading }}
            >
              {isLoading ? (
                <ActivityIndicator color={palette.textOnAccent} />
              ) : (
                <Text style={styles.loginButtonText}>
                  {mode === 'signup' ? 'Create account' : 'Sign in'}
                </Text>
              )}
            </TouchableOpacity>

            {/* M-MOBILE-05 — the toggle a newcomer needs: `AuthManager.register`
                was wired to the API but no screen could reach it. */}
            <TouchableOpacity
              style={styles.modeToggle}
              onPress={() => {
                setError(null);
                setNotice(null);
                setMode((m) => (m === 'signin' ? 'signup' : 'signin'));
              }}
              disabled={isLoading}
            >
              <Text style={styles.modeToggleText}>
                {mode === 'signup'
                  ? 'Already have an account? Sign in'
                  : "New to Phlix? Create an account"}
              </Text>
            </TouchableOpacity>

            {mode === 'signup' && (
              <Text style={styles.signupHint}>
                Whether accounts can be created here is decided by your server —
                some require a server administrator to approve new accounts first.
              </Text>
            )}

            {mode === 'signin' && passkeySupported && (
              <TouchableOpacity
                style={[
                  styles.passkeyButton,
                  passkeyBusy && styles.loginButtonDisabled,
                ]}
                onPress={handlePasskeyLogin}
                disabled={passkeyBusy || isLoading}
              >
                {passkeyBusy ? (
                  <ActivityIndicator color={palette.accentText} />
                ) : (
                  <Text style={styles.passkeyButtonText}>
                    🔑 Sign in with a passkey
                  </Text>
                )}
              </TouchableOpacity>
            )}

            {/* S-mobile-once-33 (phlix-mobile-once-033): the Quick-Connect
                entry affordance the phone never had. It PARKS the deep link
                (the approver screen lives behind the auth gate; a cold jump
                would resolve to nothing) and tells the truth about what
                happens next — sign in and the parked link replays straight
                onto the pairing screen. Disabled while an auth dispatch is
                in flight, same law as the mode toggle beside it. */}
            {mode === 'signin' && (
              <TouchableOpacity
                style={styles.modeToggle}
                onPress={() => {
                  setError(null);
                  parkPendingDeepLink('phlix://quick-connect');
                  setNotice(
                    'Your pairing code is waiting — sign in and Phlix will open Quick Connect.',
                  );
                }}
                disabled={isLoading}
              >
                <Text style={styles.modeToggleText}>
                  Got a pairing code from your TV?
                </Text>
              </TouchableOpacity>
            )}
          </View>

          {/* Footer */}
          <View style={styles.footer}>
            {/* M-MOBILE-48: the old footer asserted agreement to a
                "Terms of Service" that rendered as dead prose — no link,
                no sheet, nothing to agree to exists in this app. Honest
                copy states what actually governs the session: the user's
                own server. */}
            <Text style={styles.footerText}>
              You sign in to your own Phlix server; its access terms are set
              by your server administrator.
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeContainer>
  );
};

/**
 * S-mui-019: the palette-derived half of the form's stylesheet — every
 * previously hand-copied ink/ground literal (the retired CON-23 accent, the
 * sub-AA #dc3545 error ink, the app shell) now rides a MobilePalette slot.
 * The primary-button FILL moves to the link accent and its label/spinner to
 * the matching dark on-accent ink: white-on-amber measures 2.1:1, the cured
 * pairing measures 8.36. The accent-as-TEXT sites (mode toggle, passkey
 * button + its ring + its spinner) read palette.accentText, the package's
 * --accent-text role — the r1 verdict's point that the fill amber is only
 * AA as a fill: on Daylight's sheet it measures 2.01 as ink, where
 * --accent-text measures 6.28. rgba() notice containers stay (MW-123 scope
 * note).
 */
function makeStyles(palette: MobilePalette) {
  return StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: palette.appBackground,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 24,
  },
  header: {
    alignItems: 'center',
    marginBottom: 48,
  },
  logo: {
    fontSize: 64,
    marginBottom: 16,
  },
  appName: {
    fontSize: 32,
    fontWeight: '700',
    color: palette.textPrimary,
  },
  tagline: {
    fontSize: 16,
    color: palette.textSecondary,
    marginTop: 4,
  },
  form: {
    marginBottom: 32,
  },
  errorContainer: {
    backgroundColor: 'rgba(220, 53, 69, 0.2)',
    borderRadius: 8,
    padding: 12,
    marginBottom: 16,
  },
  errorText: {
    color: palette.dangerText,
    fontSize: 14,
    textAlign: 'center',
  },
  // M-MOBILE-05 — signup surface.
  noticeContainer: {
    backgroundColor: 'rgba(40, 167, 69, 0.18)',
    borderRadius: 8,
    padding: 12,
    marginBottom: 16,
  },
  noticeText: {
    color: palette.successText,
    fontSize: 14,
    textAlign: 'center',
  },
  modeToggle: {
    paddingVertical: 12,
    alignItems: 'center',
    marginTop: 4,
  },
  modeToggleText: {
    color: palette.accentText,
    fontSize: 14,
  },
  signupHint: {
    color: palette.textSecondary,
    fontSize: 12,
    textAlign: 'center',
    marginTop: 8,
    lineHeight: 17,
  },
  inputContainer: {
    marginBottom: 16,
  },
  inputHelp: {
    color: palette.textSecondary,
    fontSize: 12,
    marginTop: 6,
    lineHeight: 17,
  },
  inputLabel: {
    color: palette.textSecondary,
    fontSize: 14,
    marginBottom: 8,
  },
  input: {
    // The wmin61UiPins placeholder-contrast ground: the field rides the
    // sheet slot, exactly the value that ground was measured on.
    backgroundColor: palette.sheetBackground,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 16,
    color: palette.textPrimary,
    borderWidth: 1,
    borderColor: palette.cardSurface,
  },
  // S-monce-027: "Nearby servers" — every ink below is a palette slot (the
  // no-literal-hex law the wmin61UiPins grounds enforce), and the rows reuse
  // the sheet/card surfaces the fields above already ride.
  nearbyContainer: {
    marginBottom: 16,
  },
  nearbyButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 12,
    paddingVertical: 14,
    borderWidth: 1,
    // Same outline law as the passkey button (S-mui-019): accent TEXT ink on
    // the page ground, never an accent fill.
    borderColor: palette.accentText,
  },
  nearbyButtonText: {
    color: palette.accentText,
    fontSize: 15,
    fontWeight: '600',
  },
  nearbyItem: {
    backgroundColor: palette.sheetBackground,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    marginTop: 8,
    borderWidth: 1,
    borderColor: palette.cardSurface,
  },
  nearbyItemName: {
    color: palette.textPrimary,
    fontSize: 15,
    fontWeight: '600',
  },
  nearbyItemUrl: {
    color: palette.textSecondary,
    fontSize: 13,
    marginTop: 2,
  },
  nearbyHint: {
    color: palette.textSecondary,
    fontSize: 12,
    marginTop: 8,
    lineHeight: 17,
  },
  loginButton: {
    backgroundColor: palette.link,
    borderRadius: 12,
    paddingVertical: 16,
    alignItems: 'center',
    marginTop: 8,
  },
  loginButtonDisabled: {
    opacity: 0.6,
  },
  loginButtonText: {
    color: palette.textOnAccent,
    fontSize: 16,
    fontWeight: '600',
  },
  passkeyButton: {
    backgroundColor: 'transparent',
    borderRadius: 12,
    paddingVertical: 16,
    alignItems: 'center',
    marginTop: 12,
    borderWidth: 1,
    // S-mui-019 r1: the OUTLINE of a button is accent paint on the page
    // ground, not an accent FILL — on Daylight the fill amber measures 2.01
    // where --accent-text measures 6.28, so the ring follows the text role.
    borderColor: palette.accentText,
  },
  passkeyButtonText: {
    color: palette.accentText,
    fontSize: 16,
    fontWeight: '600',
  },
  footer: {
    alignItems: 'center',
  },
  footerText: {
    color: palette.textSecondary,
    fontSize: 12,
    textAlign: 'center',
  },
  });
}

export default LoginScreen;
