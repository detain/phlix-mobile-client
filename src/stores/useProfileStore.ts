/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/stores/useProfileStore.ts
import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { profileManager } from '../api/ProfileManager';
// S-data-21 (phlix-mobile-data-006): error slots go through the code-first
// apiErrorMessage choke point (MW-022 law), never raw Error.message passthrough.
// S-mobile-once-09 adds getApiBaseUrl: the profile-switch token pair is
// re-vaulted under the SAME host pin storeTokens has always used.
import { apiErrorMessage, getApiBaseUrl } from '../api/client';
// S-mobile-once-09: selecting a profile now CONSUMES the scoped credentials
// POST /profiles/{id}/switch mints, written through the same vault seam
// (SecureStorage.storeTokens → keychain/keystore) AuthManager.saveCredentials uses.
import { secureStorage } from '../services/SecureStorage';
import type { Profile, CreateProfileInput, UpdateProfileInput } from '../types/profile';

interface ProfileState {
  profiles: Profile[];
  activeProfile: Profile | null;
  /** Last-selected profile id (disk-pinned mirror of `activeProfile.id`).
   * On `loadProfiles` it rehydrates only as a FALLBACK behind the server's
   * `is_active` row — see the MOB-38 ordering note there (S-mobile-once-09). */
  activeProfileId: string | null;
  isLoading: boolean;
  error: string | null;

  // Actions
  /** Load the signed-in user's own profiles (M-MOBILE-07: identity is the
   * bearer token — no userId parameter; no admin hat required). */
  loadProfiles: () => Promise<void>;
  createProfile: (input: CreateProfileInput) => Promise<void>;
  updateProfile: (id: string, input: UpdateProfileInput) => Promise<void>;
  deleteProfile: (id: string) => Promise<void>;
  setPin: (id: string, pin: string) => Promise<void>;
  clearPin: (id: string) => Promise<void>;
  /**
   * S-mobile-once-09: selecting is now a REAL switch. The store first calls
   * `POST /profiles/{id}/switch`; the scoped token pair it returns is written
   * to the vault BEFORE the in-memory selection flips, so a rejected switch
   * leaves the previous profile fully in force. There is no local-only
   * selection path anymore.
   */
  selectProfile: (profile: Profile) => Promise<void>;
  /**
   * Server-side PIN check for the PIN-gate flow (S-mobile-once-09): returns
   * true only when `POST /profiles/{id}/pin/verify` says `verified:true`.
   * A wrong/absent PIN or a rate-limit comes back false with the reason
   * mirrored into `error` (code-first copy via apiErrorMessage).
   */
  verifyPin: (profileId: string, pin: string) => Promise<boolean>;
  clearActiveProfile: () => void;
  /**
   * Drop the loaded profiles and the active selection (M-MOBILE-18): profile
   * rows AND their ids are minted by the CURRENT server, so a hub server
   * switch invalidates this whole view. The persisted `phlix_active_profile_id`
   * stays on disk — it is the user's remembered choice; `loadProfiles`
   * consults it only as a FALLBACK behind the server's own `is_active` row
   * (S-mobile-once-09 MOB-38 law), and only when a NEW-server profile actually
   * carries that id (`.find() ?? null`), so a foreign id can never activate
   * anything.
   */
  reset: () => void;
}

const ACTIVE_PROFILE_KEY = 'phlix_active_profile_id';

/** Persist (or clear) the active profile id. Fire-and-forget — never throws. */
const persistActiveProfileId = (id: string | null): void => {
  if (id) {
    AsyncStorage.setItem(ACTIVE_PROFILE_KEY, id).catch((err) =>
      console.error('Failed to persist active profile id:', err)
    );
  } else {
    AsyncStorage.removeItem(ACTIVE_PROFILE_KEY).catch((err) =>
      console.error('Failed to clear active profile id:', err)
    );
  }
};

export const useProfileStore = create<ProfileState>((set, get) => ({
  profiles: [],
  activeProfile: null,
  activeProfileId: null,
  isLoading: false,
  error: null,

  loadProfiles: async () => {
    set({ isLoading: true, error: null });
    try {
      const profiles = await profileManager.listProfiles();

      // S-mobile-once-09 (MOB-38): the server's `is_active` row is the
      // account's real scoped profile — switch/creation set it server-side and
      // a freshly-minted login token carries it in its claim, so the
      // CONTENT FILTER follows `is_active`, not the disk pin. The persisted id
      // stays the fallback for the multi-device case where this client
      // selected after another device switched (the pin remembers where the
      // bearer token still verifies; the filter follows the server either
      // way). The pin must therefore never out-vote the server truth.
      const persistedId = get().activeProfileId ?? (await AsyncStorage.getItem(ACTIVE_PROFILE_KEY));
      const serverActive = profiles.find((p) => p.is_active) ?? null;
      // S-mdata-025 (mobile-data-029): the same law that keeps the disk pin
      // behind server truth also demotes STALE MEMORY — when another device
      // switches profiles, `is_active` moves server-side and a re-entrant
      // loadProfiles must adopt the new server-active profile without a full
      // reset, so the in-memory pick can never out-vote `is_active` either.
      const activeProfile =
        serverActive ??
        get().activeProfile ??
        (persistedId ? profiles.find((p) => p.id === persistedId) ?? null : null);

      set({
        profiles,
        activeProfile,
        activeProfileId: activeProfile?.id ?? persistedId ?? null,
        isLoading: false,
      });
    } catch (error) {
      set({
        error: apiErrorMessage(error, 'Failed to load profiles'),
        isLoading: false,
      });
    }
  },

  createProfile: async (input: CreateProfileInput) => {
    set({ isLoading: true, error: null });
    try {
      await profileManager.createProfile(input);
      // Re-fetch so the new profile (with its server-assigned id/settings) appears.
      await get().loadProfiles();
    } catch (error) {
      set({
        error: apiErrorMessage(error, 'Failed to create profile'),
        isLoading: false,
      });
      throw error;
    }
  },

  updateProfile: async (id: string, input: UpdateProfileInput) => {
    set({ isLoading: true, error: null });
    try {
      await profileManager.updateProfile(id, input);
      const refreshed = await profileManager.getProfile(id);
      set((state) => ({
        profiles: state.profiles.map((p) => (p.id === id ? refreshed : p)),
        activeProfile: state.activeProfile?.id === id ? refreshed : state.activeProfile,
        isLoading: false,
      }));
    } catch (error) {
      set({
        error: apiErrorMessage(error, 'Failed to update profile'),
        isLoading: false,
      });
      throw error;
    }
  },

  deleteProfile: async (id: string) => {
    set({ isLoading: true, error: null });
    try {
      await profileManager.deleteProfile(id);
      const isActive = get().activeProfile?.id === id;
      if (isActive) {
        persistActiveProfileId(null);
      }
      set((state) => ({
        profiles: state.profiles.filter((p) => p.id !== id),
        activeProfile: isActive ? null : state.activeProfile,
        activeProfileId: isActive ? null : state.activeProfileId,
        isLoading: false,
      }));
    } catch (error) {
      set({
        error: apiErrorMessage(error, 'Failed to delete profile'),
        isLoading: false,
      });
      throw error;
    }
  },

  setPin: async (id: string, pin: string) => {
    set({ error: null });
    try {
      await profileManager.setPin(id, pin);
    } catch (error) {
      set({ error: apiErrorMessage(error, 'Failed to set PIN') });
      throw error;
    }
  },

  clearPin: async (id: string) => {
    set({ error: null });
    try {
      await profileManager.clearPin(id);
    } catch (error) {
      set({ error: apiErrorMessage(error, 'Failed to clear PIN') });
      throw error;
    }
  },

  selectProfile: async (profile: Profile) => {
    // S-mobile-once-09: this is the switch — no longer a local display pick.
    // The server re-mints the auth pair scoped to the target profile; the
    // pair goes into the vault (same host-pinned seam AuthManager uses)
    // BEFORE the selection state flips, so a refused switch (404/403 — e.g.
    // the profile vanished server-side) keeps the previous profile fully in
    // force and the UI shows the reason instead of a silently cosmetic pick.
    set({ error: null });
    try {
      const scoped = await profileManager.switchProfile(profile.id);
      await secureStorage.storeTokens(scoped.access_token, scoped.refresh_token, getApiBaseUrl());
      persistActiveProfileId(profile.id);
      set({ activeProfile: profile, activeProfileId: profile.id });
    } catch (error) {
      set({ error: apiErrorMessage(error, 'Failed to switch profile') });
      throw error;
    }
  },

  verifyPin: async (profileId: string, pin: string) => {
    // Server-side gate (S-mobile-once-09): 403 profile.pin_mismatch /
    // 409 profile.no_pin / 429 rate-limit all arrive as failures; the
    // catalog-mirrored copy lands in `error` for the sheet to render.
    set({ error: null });
    try {
      return await profileManager.verifyPin(profileId, pin);
    } catch (error) {
      set({ error: apiErrorMessage(error, 'PIN verification failed') });
      return false;
    }
  },

  clearActiveProfile: () => {
    persistActiveProfileId(null);
    set({ activeProfile: null, activeProfileId: null });
  },

  reset: () => {
    // In-memory eviction only — see the action contract in ProfileState.
    // The stale id itself lives on in the AsyncStorage pin (by design, for
    // the never-matching `.find() ?? null` rehydration); clearing the
    // in-memory copy just keeps it from resurrecting across a switch where
    // the persisted read would fall to the same dead value anyway.
    set({
      profiles: [],
      activeProfile: null,
      activeProfileId: null,
      isLoading: false,
      error: null,
    });
  },
}));
