/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/ProfileSelectScreen.tsx
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  Image,
  Modal,
  TextInput,
  Alert,
} from 'react-native';
import { SafeContainer, STACK_EDGES } from '../components/layout';
import ModalSheet from '../components/ui/ModalSheet'; // MW-116
import ProfilePinSheet from '../components/ui/ProfilePinSheet'; // S-mobile-once-09: server-verified PIN gate
import { LoadingSpinner, ErrorView, EmptyState } from '../components/ui';
import { useAuthStore } from '../stores/useAuthStore';
import { colors } from '../theme/tokens'; // S-mui-019: AA placeholder ink (S-ui-17 token)
import { useProfileStore } from '../stores/useProfileStore';
import { apiErrorMessage } from '../api/client'; // S-ui-03 (phlix-mobile-ui-003): single error door
import { CHIP_TOUCH_LAYOUT } from '../utils/touchTargets'; // S-mui-021 (phlix-mobile-ui-024): 44pt chip floor
// S-mui-019 (findings mobile-ui-021/022/025): the convicted #0066cc ink sites
// (active border, badge, action buttons, fills) and the #dc3545 Delete ink
// move to the AA palette slots, and the whole sheet follows the live theme.
import { useThemePalette } from '../theme/useTheme';
import type { MobilePalette } from '../theme/serverTheme';
import {
  Profile,
  ratingToLabel,
  labelToRating,
  ContentRatingLabel,
} from '../types/profile';

const RATING_OPTIONS: ContentRatingLabel[] = [
  'G',
  'PG',
  'PG-13',
  'R',
  'NC-17',
  'X',
  'UNRATED',
];

const ProfileSelectScreen: React.FC = () => {
  // S-mui-019: the whole stylesheet follows the live theme (memoized per
  // palette); the convicted #0066cc/#dc3545 inks are gone with it.
  const palette = useThemePalette();
  const styles = useMemo(() => makeStyles(palette), [palette]);
  const user = useAuthStore((state) => state.user);
  const userId = user?.id;

  const profiles = useProfileStore((state) => state.profiles);
  const activeProfile = useProfileStore((state) => state.activeProfile);
  const isLoading = useProfileStore((state) => state.isLoading);
  const error = useProfileStore((state) => state.error);
  const loadProfiles = useProfileStore((state) => state.loadProfiles);
  const createProfile = useProfileStore((state) => state.createProfile);
  const updateProfile = useProfileStore((state) => state.updateProfile);
  const deleteProfile = useProfileStore((state) => state.deleteProfile);
  const selectProfile = useProfileStore((state) => state.selectProfile);
  const verifyPin = useProfileStore((state) => state.verifyPin);

  // Editor modal (create or rename + rating)
  const [editorVisible, setEditorVisible] = useState(false);
  const [editingProfile, setEditingProfile] = useState<Profile | null>(null);
  const [draftName, setDraftName] = useState('');
  const [draftRating, setDraftRating] = useState<ContentRatingLabel>('UNRATED');
  const [submitting, setSubmitting] = useState(false);

  // PIN entry sheet (server-verified, S-mobile-once-09): the sheet owns the
  // typed digits; the screen only tracks which profile is being unlocked.
  const [pinVisible, setPinVisible] = useState(false);
  const [pinProfile, setPinProfile] = useState<Profile | null>(null);

  const refresh = useCallback(() => {
    // M-MOBILE-07: profiles are SELF-SERVICE now (identity is the bearer
    // token) — every signed-in account can manage its own family profiles;
    // the server-admin hat is no longer required to load or mutate them.
    if (userId) {
      loadProfiles();
    }
  }, [userId, loadProfiles]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const openCreate = () => {
    setEditingProfile(null);
    setDraftName('');
    setDraftRating('UNRATED');
    setEditorVisible(true);
  };

  const openEdit = (profile: Profile) => {
    setEditingProfile(profile);
    setDraftName(profile.name);
    setDraftRating(profile.settings?.content_rating ?? 'UNRATED');
    setEditorVisible(true);
  };

  const handleSubmitEditor = async () => {
    const name = draftName.trim();
    if (name.length < 1 || name.length > 50) {
      Alert.alert('Invalid name', 'Name must be 1–50 characters.');
      return;
    }
    if (!userId) {
      return;
    }
    setSubmitting(true);
    try {
      // The self-service lane carries `content_rating` as the LABEL string
      // directly (M-MOBILE-07) — the int 0–6 encoding belongs to the admin
      // routes, which mobile no longer calls.
      if (editingProfile) {
        await updateProfile(editingProfile.id, { name, content_rating: draftRating });
      } else {
        await createProfile({ name, content_rating: draftRating });
      }
      setEditorVisible(false);
    } catch (err) {
      Alert.alert(
        'Save failed',
        apiErrorMessage(err, 'Could not save profile.')
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = (profile: Profile) => {
    Alert.alert(
      'Delete profile',
      `Delete "${profile.name}"? This cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              await deleteProfile(profile.id);
            } catch (err) {
              Alert.alert(
                'Delete failed',
                apiErrorMessage(err, 'Could not delete profile.')
              );
            }
          },
        },
      ]
    );
  };

  const handleSelect = (profile: Profile) => {
    if (profile.settings?.pin_required_for_admin) {
      setPinProfile(profile);
      setPinVisible(true);
      return;
    }
    // S-mobile-once-09: selection IS a server switch now (scoped token pair
    // consumed into the vault before the pick flips) — a refusal is surfaced,
    // never swallowed into a cosmetic "Active" badge.
    selectProfile(profile).catch((err) => {
      Alert.alert('Switch failed', apiErrorMessage(err, 'Could not switch profile.'));
    });
  };

  /**
   * ProfilePinSheet's submit leg (S-mobile-once-09, phlix-mobile-once-009):
   * the PIN is checked by the SERVER (`POST /profiles/{id}/pin/verify`) and
   * the switch runs only after `verified:true`. The old flow form-checked the
   * digits on-device and switched regardless (M-MOBILE-66 disclosure) — that
   * path is gone; nothing below the sheet verifies locally-only anymore.
   */
  const handlePinSubmit = async (pin: string): Promise<string | null> => {
    if (!pinProfile) {
      return 'That profile is no longer selected. Try again.';
    }
    const verified = await verifyPin(pinProfile.id, pin);
    if (!verified) {
      // verifyPin mirrors the server's reason (catalog-first) into the store.
      return useProfileStore.getState().error ?? 'That PIN was not accepted.';
    }
    try {
      await selectProfile(pinProfile);
    } catch (err) {
      return apiErrorMessage(err, 'The PIN verified, but switching failed.');
    }
    setPinVisible(false);
    setPinProfile(null);
    return null;
  };

  const renderProfile = ({ item }: { item: Profile }) => {
    const isActive = activeProfile?.id === item.id;
    // S-mui-044 (phlix-mobile-ui-061): the active profile rode only the
    // #0066cc border and the small 'Active' badge — color-first signalling a
    // screen reader never hears. Follow the MediaCard label+role precedent
    // (S-ui-35): the press target is announced as a button, carries its
    // selected state via accessibilityState, and 'Active' is folded into the
    // single spoken label so the state survives without the badge/color.
    const ratingText = ratingToLabel(
      labelToRating(item.settings?.content_rating ?? 'UNRATED')
    );
    const spokenLabel = [
      item.name,
      ratingText,
      item.is_admin ? 'Admin' : null,
      item.settings?.pin_required_for_admin ? 'PIN protected' : null,
      isActive ? 'Active' : null,
    ]
      .filter((part): part is string => part !== null)
      .join(', ');
    return (
      <View style={[styles.profileCard, isActive && styles.profileCardActive]}>
        <TouchableOpacity
          style={styles.profileMain}
          onPress={() => handleSelect(item)}
          accessibilityRole="button"
          accessibilityState={{ selected: isActive }}
          accessibilityLabel={spokenLabel}
        >
          {item.avatar_url ? (
            <Image source={{ uri: item.avatar_url }} style={styles.avatar} resizeMethod="resize" />
          ) : (
            <View style={styles.avatarPlaceholder}>
              <Text style={styles.avatarPlaceholderText}>
                {item.name.charAt(0).toUpperCase() || '?'}
              </Text>
            </View>
          )}
          <View style={styles.profileInfo}>
            <Text style={styles.profileName}>{item.name}</Text>
            <Text style={styles.profileMeta}>
              {ratingToLabel(labelToRating(item.settings?.content_rating ?? 'UNRATED'))}
              {item.is_admin ? ' · Admin' : ''}
              {item.settings?.pin_required_for_admin ? ' · 🔒 PIN protected' : ''}
            </Text>
          </View>
          {/* S-mobile-once-09: this badge now means the session IS scoped —
              selecting called POST /profiles/{id}/switch and the vault holds
              the returned profile-token pair, so the server's rating filter
              follows the selection. (The old MOB-2 "display only" caveat is
              fulfilled-and-retired.) */}
          {isActive && <Text style={styles.activeBadge}>Active</Text>}
        </TouchableOpacity>
        <View style={styles.profileActions}>
          <TouchableOpacity
            style={styles.actionButton}
            onPress={() => openEdit(item)}
          >
            <Text style={styles.actionButtonText}>Edit</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.actionButton}
            onPress={() => handleDelete(item)}
          >
            <Text style={styles.actionButtonDanger}>Delete</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  // M-MOBILE-07: the old `!isAdmin` informational state is GONE — profile
  // management moved to the server's self-service routes, so any signed-in
  // account manages its own family profiles.

  if (isLoading && profiles.length === 0) {
    return (
      <SafeContainer edges={STACK_EDGES}>
        <LoadingSpinner fullScreen />
      </SafeContainer>
    );
  }

  if (error && profiles.length === 0) {
    return (
      <SafeContainer edges={STACK_EDGES}>
        <ErrorView message={error} onRetry={refresh} />
      </SafeContainer>
    );
  }

  return (
    <SafeContainer edges={STACK_EDGES}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Profiles</Text>
        <Text style={styles.headerSubtitle}>
          {profiles.length} of 5 profiles
        </Text>
      </View>

      <FlatList
        data={profiles}
        keyExtractor={(item) => item.id}
        renderItem={renderProfile}
        contentContainerStyle={styles.listContent}
        ListEmptyComponent={
          <EmptyState
            icon="👥"
            title="No profiles yet"
            message="Add a profile to personalize content and parental controls."
          />
        }
      />

      {profiles.length < 5 && (
        <TouchableOpacity style={styles.addButton} onPress={openCreate}>
          <Text style={styles.addButtonText}>+ Add Profile</Text>
        </TouchableOpacity>
      )}

      {/* Create / edit profile modal */}
      <Modal
        visible={editorVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setEditorVisible(false)}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setEditorVisible(false)}
        >
          {/* MW-116: single-source keyboard padding for this sheet. */}
          <ModalSheet>
          <View style={styles.modalCard} onStartShouldSetResponder={() => true}>
            <Text style={styles.modalTitle}>
              {editingProfile ? 'Edit Profile' : 'New Profile'}
            </Text>

            <TextInput
              style={styles.input}
              placeholder="Profile name"
              placeholderTextColor={colors.placeholderText}
              value={draftName}
              onChangeText={setDraftName}
              maxLength={50}
              autoCapitalize="words"
            />

            <Text style={styles.fieldLabel}>Max content rating</Text>
            <View style={styles.ratingRow}>
              {RATING_OPTIONS.map((label) => {
                // S-mui-021 (phlix-mobile-ui-024): the selected rating rode
                // only the #0066cc fill — a screen reader heard a bare
                // glyph with no state. Same law as the profile card above
                // (S-mui-044): button role, accessibilityState.selected, and
                // the state folded into the single spoken label.
                const active = draftRating === label;
                return (
                  <TouchableOpacity
                    key={label}
                    style={[styles.ratingChip, active && styles.ratingChipActive]}
                    onPress={() => setDraftRating(label)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={active ? `${label}, selected` : label}
                  >
                    <Text
                      style={[styles.ratingChipText, active && styles.ratingChipTextActive]}
                    >
                      {label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <TouchableOpacity
              style={styles.submitButton}
              onPress={handleSubmitEditor}
              disabled={submitting}
            >
              <Text style={styles.submitButtonText}>
                {submitting ? 'Saving…' : 'Save'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.cancelButton}
              onPress={() => setEditorVisible(false)}
            >
              <Text style={styles.cancelButtonText}>Cancel</Text>
            </TouchableOpacity>
          </View>
          </ModalSheet>
        </TouchableOpacity>
      </Modal>

      {/* S-mobile-once-09: server-verified PIN gate (replaces the on-device
          "Courtesy PIN" modal, whose honest disclosure said the check was
          local-only — that gap was phlix-mobile-once-009). */}
      <ProfilePinSheet
        visible={pinVisible}
        profileName={pinProfile?.name ?? ''}
        onSubmit={handlePinSubmit}
        onCancel={() => {
          setPinVisible(false);
          setPinProfile(null);
        }}
      />
    </SafeContainer>
  );
};

/**
 * S-mui-019 (findings mobile-ui-021/022/025): the palette-derived stylesheet.
 * The active-profile border, badge, action-button and chip/fill inks rode the
 * retired CON-23 #0066cc (3.06 on this sheet — sub-AA) and Delete rode
 * #dc3545 (3.77); they now read the palette's accent slots / colors.dangerText
 * through the live palette. Fills that move to the amber accent pair with the
 * dark on-accent ink (white-on-amber is 2.1:1); the accent-as-TEXT and
 * accent-as-OUTLINE sites (active card ring, 'Active' badge, action buttons)
 * read palette.accentText per the r1 verdict — the fill amber is 2.01 as ink
 * on Daylight's sheet, where --accent-text measures 6.28.
 */
function makeStyles(palette: MobilePalette) {
  return StyleSheet.create({
  header: {
    paddingHorizontal: 20,
    paddingVertical: 16,
  },
  headerTitle: {
    color: palette.textPrimary,
    fontSize: 24,
    fontWeight: '700',
  },
  headerSubtitle: {
    color: palette.textSecondary,
    fontSize: 14,
    marginTop: 4,
  },
  listContent: {
    paddingHorizontal: 20,
    paddingBottom: 16,
    flexGrow: 1,
  },
  profileCard: {
    backgroundColor: palette.sheetBackground,
    borderRadius: 12,
    marginBottom: 12,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'transparent',
  },
  profileCardActive: {
    // Non-text accent paint on the sheet: the fill amber is 2.01 on
    // Daylight's ground, under even the 3:1 WCAG 1.4.11 floor, so the active
    // ring follows the accent TEXT role like the badge and buttons below it.
    borderColor: palette.accentText,
  },
  profileMain: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
  },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    marginRight: 16,
  },
  avatarPlaceholder: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: palette.link,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 16,
  },
  avatarPlaceholderText: {
    color: palette.textOnAccent,
    fontSize: 20,
    fontWeight: '600',
  },
  profileInfo: {
    flex: 1,
  },
  profileName: {
    color: palette.textPrimary,
    fontSize: 16,
    fontWeight: '600',
  },
  profileMeta: {
    color: palette.textSecondary,
    fontSize: 13,
    marginTop: 4,
  },
  activeBadge: {
    color: palette.accentText,
    fontSize: 12,
    fontWeight: '600',
  },
  profileActions: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderTopColor: palette.cardSurface,
  },
  actionButton: {
    flex: 1,
    paddingVertical: 12,
    alignItems: 'center',
  },
  actionButtonText: {
    color: palette.accentText,
    fontSize: 14,
    fontWeight: '500',
  },
  actionButtonDanger: {
    color: palette.dangerText,
    fontSize: 14,
    fontWeight: '500',
  },
  addButton: {
    backgroundColor: palette.link,
    marginHorizontal: 20,
    marginBottom: 20,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
  },
  addButtonText: {
    color: palette.textOnAccent,
    fontSize: 16,
    fontWeight: '600',
  },
  // Modal styles
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalCard: {
    backgroundColor: palette.sheetBackground,
    borderRadius: 16,
    padding: 24,
    width: '85%',
  },
  modalTitle: {
    color: palette.textPrimary,
    fontSize: 20,
    fontWeight: '600',
    marginBottom: 16,
    textAlign: 'center',
  },
  input: {
    backgroundColor: palette.cardSurface,
    borderRadius: 8,
    padding: 14,
    marginBottom: 16,
    color: palette.textPrimary,
    fontSize: 16,
  },
  fieldLabel: {
    color: palette.textSecondary,
    fontSize: 13,
    marginBottom: 8,
  },
  ratingRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginBottom: 16,
  },
  ratingChip: {
    // S-mui-021 (phlix-mobile-ui-024): 44pt floor from the shared pure
    // layout — the chip was a ~25pt pill (paddingVertical 6 on 13pt ink).
    ...CHIP_TOUCH_LAYOUT,
    backgroundColor: palette.cardSurface,
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginRight: 8,
    marginBottom: 8,
  },
  ratingChipActive: {
    backgroundColor: palette.link,
  },
  ratingChipText: {
    color: palette.textSecondary,
    fontSize: 13,
  },
  ratingChipTextActive: {
    color: palette.textOnAccent,
    fontWeight: '600',
  },
  submitButton: {
    backgroundColor: palette.link,
    borderRadius: 8,
    padding: 14,
    alignItems: 'center',
  },
  submitButtonText: {
    color: palette.textOnAccent,
    fontSize: 16,
    fontWeight: '600',
  },
  cancelButton: {
    padding: 14,
    alignItems: 'center',
    marginTop: 4,
  },
  cancelButtonText: {
    color: palette.textSecondary,
    fontSize: 16,
  },
  });
}

export default ProfileSelectScreen;
