/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/api/ProfileManager.ts
import apiClient, { getApiBaseUrl } from './client';
import { confirmCleartextCredentialTarget } from '../hub/HubAuthService';
import type {
  Profile,
  CreateProfileInput,
  UpdateProfileInput,
} from '../types/profile';

/**
 * Wire envelope returned by `POST /profiles/{id}/switch` — the same shape as
 * the login response (AuthManager's LoginResponse) minus `user`, which the
 * mobile client ignores here because the account identity does not change on
 * a profile switch; only the token's profile scoping does.
 */
export interface SwitchProfileResponse {
  access_token: string;
  refresh_token: string;
  token_type: string;
  expires_in: number;
  profile_id: string;
}

/**
 * Multi-user profile management (slice E5, repointed by review M-MOBILE-07).
 *
 * All legs here use the server's SELF-SERVICE routes (registered under
 * `/api/v1/profiles...` behind plain `AuthMiddleware`): the caller manages
 * THEIR OWN profiles — a signed-in parent gets child profiles without holding
 * the server-admin hat. (This replaced the admin-scoped `/admin/users/{id}/profiles`
 * lane, which locked ordinary family accounts out of profile management; the
 * admin routes still exist server-side for administrative management of other
 * users and are NOT used by mobile.)
 *
 * The identity is the bearer token; no userId ever appears in a path.
 * Envelopes are BARE (no `{success,data}` wrapper); each method unwraps the
 * named key the server returns.
 *
 * Activation seam: ADOPTED by S-mobile-once-09. Selecting a profile now calls
 * `POST /api/v1/profiles/{id}/switch` and CONSUMES the returned auth envelope
 * (the scoped token pair is written to the secure vault before the store
 * flips), so every later request carries a token whose `profile_id` claim
 * drives the server's rating gate. That was the precondition the old docblock
 * said was missing — calling switch without consuming the credentials (or
 * vice-versa) is what desynced identity; the pair is consumed atomically now.
 *
 * PIN gate: `verifyPin` calls `POST /api/v1/profiles/{id}/pin/verify` — the
 * server checks the stored PIN (403 `profile.pin_mismatch`, 409
 * `profile.no_pin`, 429 rate-limited). Selection of a PIN-required profile is
 * refused unless that call verifies first, so the PIN is no longer an
 * on-device courtesy.
 */
class ProfileManager {
  /**
   * S-mdata-008 (finding mobile-data-009): the PIN legs POST a credential —
   * `setPin` ships a NEW PIN and `verifyPin` ships the live one — and until
   * now both dialed an `http://` base with zero gate, the residue the
   * AuthManager census comment named. Run the SAME shared MOB-31 gate the
   * login/register/refresh legs run, keyed by the SAME server root (the
   * `/api/v1` prefix stripped exactly as AuthManager.gateCleartextCredentials
   * strips it) under a 'Profile PIN' subject, so a root the user already
   * cleared for sign-in is not re-prompted here and a refusal throws with
   * ZERO POSTs. https:// bases return from the gate untouched.
   */
  private async gateCleartextPin(subject: string): Promise<void> {
    const base = getApiBaseUrl();
    const root = typeof base === 'string' ? base.replace(/\/api\/v1\/?$/, '') : '';
    await confirmCleartextCredentialTarget(root, subject, 'server');
  }

  // GET /api/v1/profiles → { profiles } (the caller's own)
  async listProfiles(): Promise<Profile[]> {
    const res = await apiClient.get<{ profiles: Profile[] }>('/profiles');
    return res.profiles;
  }

  // GET /api/v1/profiles/{profileId} → { profile }
  async getProfile(id: string): Promise<Profile> {
    const res = await apiClient.get<{ profile: Profile }>(`/profiles/${encodeURIComponent(id)}`);
    return res.profile;
  }

  // POST /api/v1/profiles → 201 { profile_id, message }
  async createProfile(input: CreateProfileInput): Promise<string> {
    const res = await apiClient.post<{ profile_id: string; message: string }>(
      '/profiles',
      input
    );
    return res.profile_id;
  }

  // PUT /api/v1/profiles/{profileId} → { message }
  // (the route REJECTS an `is_active` field — activation is switch-only)
  async updateProfile(id: string, input: UpdateProfileInput): Promise<void> {
    await apiClient.put<{ message: string }>(`/profiles/${encodeURIComponent(id)}`, input);
  }

  // DELETE /api/v1/profiles/{profileId} → { message }
  // (deleting your LAST profile is refused 409 `profile.last_profile`)
  async deleteProfile(id: string): Promise<void> {
    await apiClient.delete<{ message: string }>(`/profiles/${encodeURIComponent(id)}`);
  }

  // POST /api/v1/profiles/{profileId}/pin → { message } (4/6-digit numeric PIN)
  // S-mdata-008: the PIN is a credential — gate the cleartext root BEFORE the
  // POST (a decline/no-confirmer throws with zero POSTs).
  async setPin(id: string, pin: string): Promise<void> {
    await this.gateCleartextPin('Profile PIN');
    await apiClient.post<{ message: string }>(`/profiles/${encodeURIComponent(id)}/pin`, { pin });
  }

  // DELETE /api/v1/profiles/{profileId}/pin → { message }
  async clearPin(id: string): Promise<void> {
    await apiClient.delete<{ message: string }>(`/profiles/${encodeURIComponent(id)}/pin`);
  }

  // POST /api/v1/profiles/{profileId}/pin/verify → 200 { verified: true }
  // (server-side check; the route THROWS on 403 profile.pin_mismatch, 409
  // profile.no_pin and 429 rate-limit — the store surfaces those verbatim via
  // apiErrorMessage). Returns the server's verified flag, never a guess.
  // S-mdata-008: same cleartext gate as setPin, same 'Profile PIN' subject —
  // one acceptance covers both legs to the same root.
  async verifyPin(id: string, pin: string): Promise<boolean> {
    await this.gateCleartextPin('Profile PIN');
    const res = await apiClient.post<{ verified: boolean }>(
      `/profiles/${encodeURIComponent(id)}/pin/verify`,
      { pin }
    );
    return res.verified === true;
  }

  // POST /api/v1/profiles/{profileId}/switch → 200 full auth envelope
  // ({ access_token, refresh_token, token_type, expires_in, profile_id, user })
  // scoped to the target profile; 404 when the caller does not own it. The
  // consumer MUST store the returned pair (see useProfileStore.selectProfile).
  async switchProfile(id: string): Promise<SwitchProfileResponse> {
    return apiClient.post<SwitchProfileResponse>(`/profiles/${encodeURIComponent(id)}/switch`);
  }
}

export const profileManager = new ProfileManager();
export default profileManager;
