/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/components/settings/HubSignInModal.tsx
//
// S-mui-024 (finding mobile-ui-031): the hub sign-in sheet used to live
// inside SettingsScreen's render scope — its three field states
// (hubSignInUrl / hubUsername / hubPassword) sat at the screen top, so every
// keystroke re-rendered the whole settings tree. The sheet is now its own
// component: the fields live here, SettingsScreen mounts this ONLY while the
// sheet is visible (the sibling-picker precedent — guarded content, the
// ServerSwitcher extraction shape), a keystroke repaints the sheet and
// nothing else, and closing unmounts the form — which is itself the ui-058
// wipe: no stale prefill can outlive the close.

import React, { useRef, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  TextInput,
  Modal,
  Alert,
  StyleSheet,
} from 'react-native';
import ModalSheet from '../ui/ModalSheet'; // MW-116
import { useHubStore } from '../../store/hubStore';
import { useShallow } from 'zustand/react/shallow';
import { apiErrorMessage } from '../../api/client';

interface HubSignInModalProps {
  /** The parent's door: hides the sheet, which unmounts this component. */
  onClose: () => void;
}

const HubSignInModal: React.FC<HubSignInModalProps> = ({ onClose }) => {
  // M-MOBILE-76 (review mobile__crossfe Minor 16): per-field selection via a
  // shallow-compared slice — the sheet re-renders on sign-in traffic, not on
  // any hub-store churn elsewhere in the app.
  const { isLoading, error, signInToHub, clearError } = useHubStore(
    useShallow((state) => ({
      isLoading: state.isLoading,
      error: state.error,
      signInToHub: state.signInToHub,
      clearError: state.clearError,
    }))
  );

  const [url, setUrl] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  // MOB-42: Hub form field chain (URL → username → password → submit).
  const userRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const passRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  // ui-058 (review mobile__ui Low): Android back and the overlay tap must
  // close through the SAME door as Cancel — the red error line is store
  // state, so it is cleared explicitly; the three fields are local state
  // that dies with the unmount the parent performs, so the wipe is
  // structural rather than three explicit resets.
  const handleClose = () => {
    clearError();
    onClose();
  };

  const handleSignIn = async () => {
    if (!url || !username || !password) {
      // ui-035: honest title for an empty-field refusal (not a format claim).
      Alert.alert('All fields are required', 'Please fill in all fields.');
      return;
    }

    try {
      await signInToHub(url, username, password);
      // Success closes the sheet; the unmount wipes the form — the password
      // included (the explicit setHubPassword('') this replaces could not
      // outlive the component).
      onClose();
      Alert.alert('Success', 'Signed in to Hub.');
    } catch (err) {
      Alert.alert(
        'Sign-in failed',
        // M-MOBILE-34: the hub's failure reason comes from its response body —
        // parse the contract envelope through the same code-first, quarantined
        // lane the server-session login uses, instead of rendering `err.message`
        // (transport prose or unquarantined server text) raw.
        apiErrorMessage(err, 'Failed to sign in to Hub.')
      );
    }
  };

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      onRequestClose={handleClose}
    >
      <TouchableOpacity
        style={styles.modalOverlay}
        activeOpacity={1}
        onPress={handleClose}
      >
        {/* MW-116: three fields + submit — the form the keyboard used to
            bury — now sit inside the single-source sheet padding. */}
        <ModalSheet>
          <View
            style={styles.hubSignInModal}
            onStartShouldSetResponder={() => true}
          >
            <Text style={styles.hubSignInTitle}>Sign in to Hub</Text>

            {/* MW-034 (review mobile__casualgamer #5): the form asked for a
                "Hub URL" on the assumption the reader knows what a hub is
                and where its address comes from. One honest sentence —
                optional remote-access service, address supplied by your
                hub operator (there is no default hub to point at). */}
            <Text style={styles.hubSignInIntro}>
              The Hub is the optional service that lets this app reach your
              Phlix servers from outside your home network. Enter the Hub
              address your Hub operator gave you.
            </Text>

            <TextInput
              style={styles.hubInput}
              placeholder="Hub URL (e.g., https://hub.example.com)"
              placeholderTextColor="#888"
              value={url}
              onChangeText={setUrl}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              returnKeyType="next"
              blurOnSubmit={false}
              onSubmitEditing={() => userRef.current?.focus()}
            />

            <TextInput
              ref={userRef}
              style={styles.hubInput}
              placeholder="Username"
              placeholderTextColor="#888"
              value={username}
              onChangeText={setUsername}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="next"
              blurOnSubmit={false}
              onSubmitEditing={() => passRef.current?.focus()}
            />

            <TextInput
              ref={passRef}
              style={styles.hubInput}
              placeholder="Password"
              placeholderTextColor="#888"
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              returnKeyType="go"
              onSubmitEditing={() => {
                // ui-028 (review mobile__ui Medi): the keyboard 'Go' was a
                // side door around the disabled submit button — mashing
                // Enter during an in-flight signInToHub raced concurrent
                // calls. Gate it the same way the button is gated.
                if (!isLoading) {
                  handleSignIn();
                }
              }}
            />

            {error && (
              <Text style={styles.hubErrorText} accessibilityLiveRegion="polite">
                {error}
              </Text>
            )}

            <TouchableOpacity
              style={styles.hubSubmitButton}
              onPress={handleSignIn}
              disabled={isLoading}
            >
              <Text style={styles.hubSubmitButtonText}>
                {isLoading ? 'Signing in…' : 'Sign in'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.hubCancelButton}
              onPress={handleClose}
            >
              <Text style={styles.hubCancelButtonText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </ModalSheet>
      </TouchableOpacity>
    </Modal>
  );
};

// The sheet's card vocabulary, ported verbatim from SettingsScreen's hub
// modal styles — the same centered-dialog surface the in-screen pickers keep.
const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  hubSignInModal: {
    backgroundColor: '#1a1a2e',
    borderRadius: 16,
    padding: 24,
    width: '85%',
  },
  hubSignInTitle: {
    color: '#fff',
    fontSize: 20,
    fontWeight: '600',
    marginBottom: 20,
    textAlign: 'center',
  },
  // MW-034: modal intro copy sits centered under the centered title; the
  // shared hint style is the signed-out button's (left-aligned, marginTop).
  hubSignInIntro: {
    color: '#9a9ab0',
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
    marginBottom: 16,
  },
  hubInput: {
    backgroundColor: '#2d2d44',
    borderRadius: 8,
    padding: 14,
    marginBottom: 12,
    color: '#fff',
    fontSize: 16,
  },
  hubErrorText: {
    color: '#ef4444',
    fontSize: 14,
    marginBottom: 12,
    textAlign: 'center',
  },
  hubSubmitButton: {
    backgroundColor: '#0066cc',
    borderRadius: 8,
    padding: 14,
    alignItems: 'center',
    marginTop: 4,
  },
  hubSubmitButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  hubCancelButton: {
    padding: 14,
    alignItems: 'center',
    marginTop: 8,
  },
  hubCancelButtonText: {
    color: '#888',
    fontSize: 16,
  },
});

export { HubSignInModal };
export default HubSignInModal;
