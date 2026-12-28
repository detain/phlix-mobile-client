/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/QuickConnectScreen.tsx
//
// S-mobile-once-33 (finding phlix-mobile-once-033): the Quick-Connect
// APPROVER leg. The server has spoken the whole pairing protocol since it
// shipped (QuickConnectController): the TV initiates and shows a 6-letter
// code plus a QR carrying that code and the pairing secret; a signed-in
// phone POSTs the secret to approve. No client had the phone half — this
// screen is it. No camera here (the app has no scanner dependency), so both
// halves the TV displays are FIELD-BACKED: the code gates the status poll,
// the secret is the approval proof. The session — not any body field — is
// the approval authority (the server reads the approving user from it), so
// this screen lives behind the auth gate and rides the shared bearer plus
// its refresh-and-replay interceptor. Error copy goes through the single
// apiErrorMessage door; every refusal the server answers (pairing_not_found,
// invalid_secret, pairing_not_pending, invalid_request, rate limit) speaks
// with its existing envelope — nothing here invents a code.

import React, { useRef, useState } from 'react';
import {
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

import { authManager } from '../api';
import type { QuickConnectState } from '../api';
import { apiErrorMessage } from '../api/client';
import { colors } from '../theme/tokens';

// Mirrors the server's QuickConnectStateStore::normalizeCode shape gate:
// exactly six characters of the unambiguous alphabet, case-folded to upper.
// Same reason the server has it: a wrong-shape code is a typo (or fuzz),
// never a table lookup — and the 404 envelope says the same thing either
// way, so the honest UX is to fix the typo locally instead of asking.
const QC_CODE_RE = /^[ACDEFGHJKMNPQRTVWXY]{6}$/;

const SHAPE_ERROR =
  'Pairing codes are exactly 6 letters from the alphabet shown on your TV.';

// The server's state enum, answered honestly on the phone — a spent
// pairing never offers Approve again.
const STATE_COPY: Record<QuickConnectState, string> = {
  pending: 'This pairing is waiting for approval.',
  approved: 'This TV is already connected.',
  denied: 'This pairing request was denied.',
  expired: 'This pairing code has expired — start again on your TV.',
};

function normalizeQcCode(raw: string): string {
  return raw.trim().toUpperCase();
}

const QuickConnectScreen = () => {
  const [code, setCode] = useState('');
  const [secret, setSecret] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [lastState, setLastState] = useState<QuickConnectState | null>(null);
  const secretRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  // S-mui-034 (finding mobile-ui-044): a check answers for the code that was
  // typed when it ran. Editing the code retires that answer — clear the
  // status card (lastState) and the success notice so a stale verdict can
  // never ride a pairing the user is now changing. The secret field and the
  // Approve arm hang off lastState, so they blank with it.
  const handleCodeChange = (text: string) => {
    setCode(text);
    setLastState(null);
    setNotice(null);
  };

  const handleCheck = async () => {
    if (busy) {
      return; // one pairing leg at a time; it owns the outcome.
    }
    const n = normalizeQcCode(code);
    if (!QC_CODE_RE.test(n)) {
      setError(SHAPE_ERROR);
      return;
    }
    setBusy(true);
    try {
      const status = await authManager.getQuickConnectStatus(n);
      setError(null);
      setNotice(null);
      setLastState(status.state);
    } catch (err) {
      setLastState(null);
      setError(apiErrorMessage(err, 'Could not check this pairing.'));
    } finally {
      setBusy(false);
    }
  };

  const handleApprove = async () => {
    // Refuse-to-send-while-gated: the button hides once the pairing is
    // spent, but a direct handler call on a non-pending pairing (or an
    // empty secret) must still send nothing.
    if (busy || lastState !== 'pending' || secret.trim() === '') {
      return;
    }
    const n = normalizeQcCode(code);
    if (!QC_CODE_RE.test(n)) {
      setError(SHAPE_ERROR);
      return;
    }
    setBusy(true);
    try {
      const state = await authManager.approveQuickConnect(n, secret.trim());
      setError(null);
      setLastState(state);
      setNotice('TV connected — you can close this screen.');
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not approve this pairing.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.content}>
        <Text style={styles.intro}>
          Connect your TV to your Phlix account. Type the pairing code your TV
          is showing, then check it.
        </Text>

        {error !== null && (
          <View style={styles.errorContainer}>
            <Text style={styles.errorText} accessibilityLiveRegion="polite">
              {error}
            </Text>
          </View>
        )}

        {notice !== null && (
          <View style={styles.noticeContainer}>
            <Text style={styles.noticeText}>{notice}</Text>
          </View>
        )}

        <View style={styles.inputContainer}>
          <Text style={styles.inputLabel}>Pairing code</Text>
          <TextInput
            style={styles.input}
            value={code}
            onChangeText={handleCodeChange}
            placeholder="ABCDEF"
            placeholderTextColor={colors.placeholderText}
            accessibilityLabel="Pairing code"
            autoCapitalize="characters"
            autoCorrect={false}
            returnKeyType="next"
            onSubmitEditing={() => secretRef.current?.focus()}
            blurOnSubmit={false}
          />
          <Text style={styles.inputHelp}>
            Six letters from your TV screen — codes use only A, C, D, E, F, G,
            H, J, K, M, N, P, Q, R, T, V, W, X and Y.
          </Text>
        </View>

        <TouchableOpacity
          style={[styles.primaryButton, busy && styles.buttonDisabled]}
          onPress={handleCheck}
          disabled={busy}
        >
          <Text style={styles.primaryButtonText}>Check pairing</Text>
        </TouchableOpacity>

        {lastState !== null && (
          <Text style={styles.statusText}>{STATE_COPY[lastState]}</Text>
        )}

        {lastState === 'pending' && (
          <View style={styles.inputContainer}>
            <Text style={styles.inputLabel}>Pairing secret</Text>
            <TextInput
              style={styles.input}
              value={secret}
              onChangeText={setSecret}
              placeholder="Pairing secret"
              placeholderTextColor={colors.placeholderText}
              accessibilityLabel="Pairing secret"
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="go"
              onSubmitEditing={handleApprove}
              ref={secretRef}
            />
            <Text style={styles.inputHelp}>
              The secret travels with the code in your TV&apos;s QR — paste it
              here, or read it from your TV&apos;s pairing screen.
            </Text>
          </View>
        )}

        {lastState === 'pending' && (
          <TouchableOpacity
            style={[styles.approveButton, busy && styles.buttonDisabled]}
            onPress={handleApprove}
            disabled={busy || secret.trim() === ''}
          >
            <Text style={styles.approveButtonText}>Approve</Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0f0f1a',
  },
  content: {
    padding: 24,
  },
  intro: {
    color: '#ccc',
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 16,
  },
  errorContainer: {
    backgroundColor: 'rgba(220, 53, 69, 0.2)',
    borderRadius: 8,
    padding: 12,
    marginBottom: 16,
  },
  errorText: {
    color: '#dc3545',
    fontSize: 14,
  },
  noticeContainer: {
    backgroundColor: 'rgba(40, 167, 69, 0.18)',
    borderRadius: 8,
    padding: 12,
    marginBottom: 16,
  },
  noticeText: {
    color: '#28a745',
    fontSize: 14,
  },
  statusText: {
    color: '#fff',
    fontSize: 15,
    marginTop: 16,
    textAlign: 'center',
  },
  inputContainer: {
    marginBottom: 16,
    marginTop: 16,
  },
  inputLabel: {
    color: '#888',
    fontSize: 14,
    marginBottom: 8,
  },
  inputHelp: {
    color: '#888',
    fontSize: 12,
    marginTop: 6,
    lineHeight: 17,
  },
  input: {
    backgroundColor: '#1a1a2e',
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 16,
    color: '#fff',
    borderWidth: 1,
    borderColor: '#2d2d44',
  },
  primaryButton: {
    backgroundColor: '#0066cc',
    borderRadius: 12,
    paddingVertical: 16,
    alignItems: 'center',
    marginTop: 8,
  },
  primaryButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  approveButton: {
    backgroundColor: '#28a745',
    borderRadius: 12,
    paddingVertical: 16,
    alignItems: 'center',
    marginTop: 12,
  },
  approveButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  buttonDisabled: {
    opacity: 0.6,
  },
});

export default QuickConnectScreen;
