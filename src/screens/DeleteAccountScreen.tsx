/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/DeleteAccountScreen.tsx
//
// S-monce-004 (finding mobile-once-003): the "Delete account" confirm
// surface the store policies demand (Apple 5.1.1(v), Google Play's
// account-deletion policy). The finding's estate half — a re-auth-gated
// member-scope account DELETE on server/hub with PRIVACY Q5 retention
// cascades — does not exist on disk yet: the vendored 436-tuple manifest
// (server 7c78e57a) carries no self-delete route, the sole user-delete is
// admin-gated /api/v1/admin/users/{id}, and the S280 route gate
// (src/api/test/routeManifest.gate.test.ts) pins every client URL
// tuple-exact against that manifest. This screen therefore runs the honest
// maximum the CURRENT manifest serves — the member-scope erasure sweep in
// src/utils/accountErasure.ts — and its copy says exactly what that does
// and does not remove. No button here pretends to delete what the API
// cannot delete.
//
// Flow law:
//   - CONSEQUENCES FIRST: the full effect list renders above any
//     confirmation control; the destructive path is never a surprise.
//   - TYPED CONFIRMATION: the user types their own username, case-
//     sensitively, before the button arms. A password field is deliberately
//     NOT the gate: passkey-only accounts have no password to type, and
//     POST /api/v1/auth/me/password CHANGES the password rather than
//     proving it — no served verify-password endpoint exists. When the
//     estate endpoint ships, its server-side re-auth gate joins; the typed
//     confirm stays as the intent gate either way.
//   - THE SWEEP IS THE SHARED MODULE: this screen mints zero URL literals —
//     it wires the API managers into runAccountErasure, so the S280 census
//     moves only at the manager call sites that actually dial.
//   - A FAILED LEG NEVER HIDES: per-leg results render after the sweep, so
//     the user sees which data the server refused or never answered.
//   - THE CALLING SESSION SURVIVES THE SWEEP: erasure revokes every OTHER
//     auth session; this device signs out through the ordinary logout door
//     (whose own token goes with it) as the user's final tap.
//
// i18n: this file is fully catalog-backed and joins the checker's pinned
// list (born converted, never born raw — scripts/check-i18n-catalogs.mjs).

import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeContainer, STACK_EDGES } from '../components/layout';
import { useAuthStore } from '../stores/useAuthStore';
import { userManager } from '../api/UserManager';
import { favoritesManager } from '../api/FavoritesManager';
import { profileManager } from '../api/ProfileManager';
import { collectionManager } from '../api/CollectionManager';
import { webAuthnManager } from '../api/WebAuthnManager';
import {
  ERASURE_LEGS,
  runAccountErasure,
  type ErasureLegId,
  type ErasureLegResult,
} from '../utils/accountErasure';
import { t, type MessageKey } from '../i18n';
import { colors } from '../theme/tokens';

/** Leg → its catalog sentence. The sweep's order comes from ERASURE_LEGS,
 *  so the list the user reads is the list the code runs. */
const LEG_KEY: Record<ErasureLegId, MessageKey> = {
  history: 'delete_account.leg_history',
  avatar: 'delete_account.leg_avatar',
  favorites: 'delete_account.leg_favorites',
  passkeys: 'delete_account.leg_passkeys',
  profiles: 'delete_account.leg_profiles',
  collections: 'delete_account.leg_collections',
  sessions: 'delete_account.leg_sessions',
};

type SweepPhase = 'confirm' | 'running' | 'done';

const DeleteAccountScreen: React.FC = () => {
  const user = useAuthStore((state) => state.user);
  const logout = useAuthStore((state) => state.logout);

  const [typedName, setTypedName] = useState('');
  const [phase, setPhase] = useState<SweepPhase>('confirm');
  const [results, setResults] = useState<ErasureLegResult[] | null>(null);

  // Case-SENSITIVE on purpose: the card above shows the exact username, and
  // an exact match is the cheapest gate that proves the typist read which
  // account they are erasing (the repo-deletion ritual this pattern comes
  // from works the same way).
  const armed =
    user !== null && typedName === user.username && phase === 'confirm';

  const refusedRows = useMemo(
    () => (results ?? []).reduce((sum, r) => sum + r.failed, 0),
    [results],
  );

  const runSweep = useCallback(async () => {
    setPhase('running');
    const outcome = await runAccountErasure({
      clearHistory: () => userManager.clearHistory(),
      deleteAvatar: () => userManager.deleteAvatar(),
      getFavoritesPage: (offset, limit) =>
        favoritesManager.getFavorites({ offset, limit }),
      removeFavorite: (id) => favoritesManager.removeFavorite(id),
      clearRating: (id) => favoritesManager.clearRating(id),
      listPasskeys: () => webAuthnManager.getCredentials(),
      deletePasskey: (id) => webAuthnManager.deleteCredential(id),
      listProfiles: () => profileManager.listProfiles(),
      deleteProfile: (id) => profileManager.deleteProfile(id),
      listCollections: () => collectionManager.getCollections(),
      deleteCollection: (id) => collectionManager.deleteCollection(id),
      listSessions: () => userManager.listAuthSessions(),
      revokeSession: (id) => userManager.revokeAuthSession(id),
    });
    setResults(outcome);
    setPhase('done');
  }, []);

  const handleDeletePress = () => {
    Alert.alert(t('delete_account.confirm_title'), t('delete_account.confirm_body'), [
      { text: t('delete_account.cancel'), style: 'cancel' },
      {
        text: t('delete_account.submit'),
        style: 'destructive',
        onPress: () => {
          // runAccountErasure never rejects — every leg is caught inside it —
          // so a rejection here can only be a wiring defect, which stays loud.
          // eslint-disable-next-line no-void -- intentional fire-and-forget (sweep dispatch)
          void runSweep();
        },
      },
    ]);
  };

  const handleFinishPress = () => {
    Alert.alert(t('delete_account.signout_title'), t('delete_account.signout_body'), [
      { text: t('delete_account.cancel'), style: 'cancel' },
      {
        text: t('delete_account.signout_action'),
        style: 'destructive',
        onPress: async () => {
          try {
            await logout();
          } catch {
            Alert.alert(
              t('delete_account.signout_partial_title'),
              t('delete_account.signout_partial_body'),
            );
            return;
          }
          // RootNavigator's auth gate swaps the tree on isAuthenticated — no
          // explicit navigation, and none should be attempted: navigating
          // while the gate re-mounts races it.
        },
      },
    ]);
  };

  return (
    <SafeContainer edges={STACK_EDGES}>
      <ScrollView style={styles.scrollView}>
        <View style={styles.card}>
          <Text style={styles.displayName}>
            {user?.display_name || 'User'}
          </Text>
          <Text style={styles.username}>@{user?.username || 'unknown'}</Text>
        </View>

        {/* Consequences — always rendered, always above the control. */}
        <Text style={styles.sectionTitle} accessibilityRole="header">
          {t('delete_account.section_what')}
        </Text>
        <View style={styles.card}>
          {ERASURE_LEGS.map((leg) => (
            <View key={leg} style={styles.consequenceRow}>
              <Text style={styles.bullet} accessibilityRole="presentation">
                •
              </Text>
              <Text style={styles.consequenceText}>{t(LEG_KEY[leg])}</Text>
            </View>
          ))}
        </View>
        <Text style={styles.honestNote}>{t('delete_account.residue_note')}</Text>

        {phase === 'confirm' && (
          <>
            <Text style={styles.sectionTitle} accessibilityRole="header">
              {t('delete_account.section_confirm')}
            </Text>
            <View style={styles.card}>
              <Text style={styles.prompt}>
                {t('delete_account.prompt', {
                  username: user?.username || 'unknown',
                })}
              </Text>
              <TextInput
                style={styles.input}
                value={typedName}
                onChangeText={setTypedName}
                autoCapitalize="none"
                autoCorrect={false}
                placeholder={t('delete_account.input_placeholder')}
                placeholderTextColor={colors.placeholderText}
                accessibilityLabel={t('delete_account.input_placeholder')}
              />
            </View>
            <TouchableOpacity
              style={[styles.deleteButton, !armed && styles.deleteButtonDisabled]}
              accessibilityLabel={t('delete_account.submit')}
              accessibilityRole="button"
              disabled={!armed}
              onPress={handleDeletePress}
            >
              <Text style={styles.deleteButtonText}>{t('delete_account.submit')}</Text>
            </TouchableOpacity>
          </>
        )}

        {phase === 'running' && (
          <View style={styles.card}>
            <ActivityIndicator color={colors.link} />
            <Text style={styles.runningText}>{t('delete_account.running')}</Text>
          </View>
        )}

        {phase === 'done' && results !== null && (
          <>
            <Text style={styles.sectionTitle} accessibilityRole="header">
              {t('delete_account.section_results')}
            </Text>
            <View style={styles.card}>
              {results.map((r) => (
                <View key={r.leg} style={styles.consequenceRow}>
                  <Text
                    style={r.status === 'done' ? styles.legDone : styles.legFailed}
                    accessibilityRole="presentation"
                  >
                    {r.status === 'done' ? '✓' : '✗'}
                  </Text>
                  <Text style={styles.consequenceText}>
                    {r.status === 'failed'
                      ? t('delete_account.leg_failed', { leg: t(LEG_KEY[r.leg]) })
                      : r.status === 'partial'
                        ? t('delete_account.leg_partial', {
                            leg: t(LEG_KEY[r.leg]),
                            count: r.failed,
                          })
                        : t(LEG_KEY[r.leg])}
                  </Text>
                </View>
              ))}
            </View>
            {refusedRows > 0 && (
              <Text style={styles.honestNote}>{t('delete_account.retry_note')}</Text>
            )}
            <TouchableOpacity
              style={styles.finishButton}
              accessibilityLabel={t('delete_account.signout_action')}
              accessibilityRole="button"
              onPress={handleFinishPress}
            >
              <Text style={styles.finishButtonText}>
                {t('delete_account.signout_action')}
              </Text>
            </TouchableOpacity>
          </>
        )}
      </ScrollView>
    </SafeContainer>
  );
};

const styles = StyleSheet.create({
  scrollView: {
    flex: 1,
    backgroundColor: colors.appBackground,
  },
  sectionTitle: {
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginBottom: 8,
    paddingHorizontal: 20,
    marginTop: 24,
  },
  card: {
    backgroundColor: colors.sheetBackground,
    marginHorizontal: 16,
    borderRadius: 12,
    padding: 16,
  },
  displayName: {
    color: colors.textPrimary,
    fontSize: 18,
    fontWeight: '600',
  },
  username: {
    color: colors.textSecondary,
    fontSize: 14,
    marginTop: 2,
  },
  consequenceRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: 6,
  },
  bullet: {
    color: colors.textSecondary,
    fontSize: 15,
    width: 18,
  },
  consequenceText: {
    color: colors.textPrimary,
    fontSize: 15,
    flex: 1,
  },
  honestNote: {
    color: colors.textSecondary,
    fontSize: 13,
    lineHeight: 19,
    marginHorizontal: 20,
    marginTop: 12,
  },
  prompt: {
    color: colors.textPrimary,
    fontSize: 15,
    marginBottom: 10,
  },
  input: {
    backgroundColor: colors.cardSurface,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    color: colors.textPrimary,
  },
  deleteButton: {
    backgroundColor: colors.danger,
    marginHorizontal: 20,
    marginTop: 16,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
  },
  deleteButtonDisabled: {
    opacity: 0.4,
  },
  deleteButtonText: {
    color: colors.textPrimary,
    fontSize: 16,
    fontWeight: '600',
  },
  runningText: {
    color: colors.textSecondary,
    fontSize: 14,
    textAlign: 'center',
    marginTop: 10,
  },
  legDone: {
    color: colors.successText,
    fontSize: 15,
    width: 18,
  },
  legFailed: {
    color: colors.dangerText,
    fontSize: 15,
    width: 18,
  },
  finishButton: {
    backgroundColor: colors.link,
    marginHorizontal: 20,
    marginTop: 16,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
  },
  finishButtonText: {
    color: colors.textOnAccent,
    fontSize: 16,
    fontWeight: '600',
  },
});

export default DeleteAccountScreen;
