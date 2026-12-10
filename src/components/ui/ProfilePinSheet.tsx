/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/components/ui/ProfilePinSheet.tsx
import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  TextInput,
} from 'react-native';
import ModalSheet from './ModalSheet'; // MW-116 bottom-sheet chrome, same as the profile editor

/**
 * PIN entry sheet for a PIN-protected profile (S-mobile-once-09, phlix-mobile-once-009).
 *
 * This replaces the inline "Courtesy PIN" modal that ProfileSelectScreen used
 * to carry when the PIN gate was a form-check on the device. The gate is now
 * real: `onSubmit` runs the SERVER check (`POST /profiles/{id}/pin/verify`)
 * and only switches the session when the server verified the PIN, so the copy
 * here describes what actually happens.
 *
 * The sheet owns its transient state (typed digits, verifying spinner, inline
 * error) and resets it whenever it closes, so a failed attempt never leaks
 * digits into the next opening. `onSubmit` resolves to `null` on success (the
 * sheet closes itself) or an error string to display inline.
 */

/** A 4- or 6-digit numeric PIN (the server's accepted shape). */
const isValidPin = (pin: string): boolean => /^(\d{4}|\d{6})$/.test(pin);

export interface ProfilePinSheetProps {
  visible: boolean;
  /** Display name of the profile being unlocked. */
  profileName: string;
  /**
   * Run the server verification for the entered PIN.
   * Resolve `null` to accept (switch proceeds and the sheet closes), or an
   * error string to keep the sheet open and show it inline.
   */
  onSubmit: (pin: string) => Promise<string | null>;
  /** Cancel/dismiss (also fired by the backdrop and hardware back). */
  onCancel: () => void;
}

const ProfilePinSheet: React.FC<ProfilePinSheetProps> = ({
  visible,
  profileName,
  onSubmit,
  onCancel,
}) => {
  const [pinValue, setPinValue] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Fresh slate on every open AND on close — never persist typed PIN digits.
  useEffect(() => {
    setPinValue('');
    setVerifying(false);
    setError(null);
  }, [visible]);

  const handleSubmit = useCallback(async () => {
    if (!isValidPin(pinValue)) {
      setError('Enter a 4- or 6-digit numeric PIN.');
      return;
    }
    setVerifying(true);
    setError(null);
    try {
      const failure = await onSubmit(pinValue);
      if (failure) {
        setError(failure);
      } else {
        setPinValue('');
      }
    } finally {
      setVerifying(false);
    }
  }, [onSubmit, pinValue]);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onCancel}
    >
      <TouchableOpacity
        style={styles.overlay}
        activeOpacity={1}
        onPress={verifying ? undefined : onCancel}
      >
        {/* MW-116: single-source keyboard padding for this sheet. */}
        <ModalSheet>
          <View style={styles.card} onStartShouldSetResponder={() => true}>
            <Text style={styles.title}>Profile PIN</Text>
            <Text style={styles.subtitle}>
              {profileName} is PIN protected. The server verifies the PIN
              before your session switches.
            </Text>
            <TextInput
              style={styles.input}
              placeholder="••••"
              placeholderTextColor="#888"
              value={pinValue}
              onChangeText={(t) => setPinValue(t.replace(/\D/g, ''))}
              keyboardType="number-pad"
              secureTextEntry
              maxLength={6}
              editable={!verifying}
              testID="profile-pin-input"
            />
            {error !== null && <Text style={styles.errorText}>{error}</Text>}
            <TouchableOpacity
              style={[styles.submitButton, verifying && styles.submitButtonDisabled]}
              onPress={handleSubmit}
              disabled={verifying}
              testID="profile-pin-submit"
            >
              <Text style={styles.submitButtonText}>
                {verifying ? 'Verifying…' : 'Unlock'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.cancelButton}
              onPress={onCancel}
              disabled={verifying}
            >
              <Text style={styles.cancelButtonText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </ModalSheet>
      </TouchableOpacity>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    justifyContent: 'flex-end',
  },
  card: {
    backgroundColor: '#1a1a2e',
    borderRadius: 16,
    padding: 24,
    margin: 16,
  },
  title: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 8,
  },
  subtitle: {
    color: '#888',
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 16,
  },
  input: {
    backgroundColor: '#0f0f1a',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#333',
    color: '#fff',
    paddingHorizontal: 16,
    paddingVertical: 12,
    fontSize: 16,
    letterSpacing: 4,
    marginBottom: 12,
  },
  errorText: {
    color: '#ff6b6b',
    fontSize: 13,
    marginBottom: 12,
  },
  submitButton: {
    backgroundColor: '#0066cc',
    borderRadius: 8,
    paddingVertical: 14,
    alignItems: 'center',
  },
  submitButtonDisabled: {
    opacity: 0.6,
  },
  submitButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  cancelButton: {
    marginTop: 12,
    paddingVertical: 10,
    alignItems: 'center',
  },
  cancelButtonText: {
    color: '#888',
    fontSize: 14,
  },
});

export default ProfilePinSheet;
