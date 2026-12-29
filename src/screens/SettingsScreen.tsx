/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/SettingsScreen.tsx
import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  Switch,
  Alert,
  Modal,
  Platform,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { SafeContainer } from '../components/layout';
import ModalSheet from '../components/ui/ModalSheet'; // MW-116
import { useAuthStore } from '../stores/useAuthStore';
import { useSettingsStore } from '../stores/useSettingsStore';
// S-mobile-once-14 (finding phlix-mobile-once-032): the appearance vocabulary
// is the shared single source (store sanitize door + bridge payload).
import {
  SUBTITLE_FONT_SIZE_OPTIONS,
  SUBTITLE_COLOR_OPTIONS,
  SUBTITLE_OFFSET_OPTIONS,
  SUBTITLE_BACKGROUND_MODES,
  type SubtitleBackgroundMode,
  type SubtitleFontSize,
} from '../native/types';
// S-monce-049 (finding phlix-mobile-once-066): the subtitle render-delay law
// (web's captionRenderTime twin) — bounds, grid and row copy live in the
// shared module; the store door and the bridge read the SAME normalizer.
import {
  SUBTITLE_DELAY_STEP_SECONDS,
  formatSubtitleDelay,
} from '../native/subtitleDelay';
import { useHubStore } from '../store/hubStore';
import { useShallow } from 'zustand/react/shallow';
import { apiErrorMessage } from '../api/client';
import ServerSwitcher from '../components/ServerSwitcher';
import HubSignInModal from '../components/settings/HubSignInModal'; // S-mui-024
import { secureStorage } from '../services/SecureStorage';
import { notificationService } from '../services/NotificationService';
import { adminManager } from '../api/AdminManager';
import { userManager } from '../api/UserManager';
import { themeManager, type ServerTheme } from '../api/ThemeManager';
import {
  resolveMobileTheme,
  themeDisplayName,
  themePickerOptions,
} from '../theme/serverTheme';
import type { AuthSession } from '../types/media';
import { serverCardLabel, DEFAULT_SERVER_HOST, isLiveTvEnabled, RELAY_MODE_LABEL } from '../utils/serverLabel';

/**
 * S-mobile-once-57 (review phlix-mobile-once-058): options for the Playback
 * "Default video quality" row. The 'auto' value is the store default and the
 * same sentinel seedQualitySelection falls back to (src/components/player/
 * quality.ts); the rung ids are the transcode-ladder ids PlayerScreen matches
 * exactly at play time. A stored value outside this set displays — and plays —
 * as Auto, so the picker and the seeding never disagree.
 */
const QUALITY_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'auto', label: 'Auto' },
  { value: '2160p', label: '2160p (4K)' },
  { value: '1080p', label: '1080p (Full HD)' },
  { value: '720p', label: '720p (HD)' },
  { value: '480p', label: '480p (SD)' },
];

/**
 * S-mobile-once-36 priority 5: curated choices for the audio/subtitle
 * language pickers. The server stores `preferred_audio_language` /
 * `preferred_subtitle_language` as free strings (whitelisted keys, no enum
 * validation — verified on WebPortalRouter users/me/settings), so the picker
 * constrains what mobile WRITES while displaying whatever is stored, even a
 * value outside this list (cross-device round-trip honesty). ISO 639-1 two-
 * letter codes, the server's own default vocabulary ('en').
 */
const LANGUAGE_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'en', label: 'English' },
  { value: 'es', label: 'Español' },
  { value: 'fr', label: 'Français' },
  { value: 'de', label: 'Deutsch' },
  { value: 'it', label: 'Italiano' },
  { value: 'pt', label: 'Português' },
  { value: 'ru', label: 'Русский' },
  { value: 'ja', label: '日本語' },
  { value: 'zh', label: '中文' },
];

const SettingsScreen: React.FC = () => {
  const navigation = useNavigation<NativeStackNavigationProp<any>>();
  const user = useAuthStore((state) => state.user);
  const logout = useAuthStore((state) => state.logout);

  // M-MOBILE-76 (review mobile__crossfe Minor 16): shallow slices instead of
  // whole-store subscriptions — see ServerSwitcher for the law.
  const {
    autoplay,
    setAutoplay,
    autoPlayNextEpisode,
    setAutoPlayNextEpisode,
    autoPictureInPicture,
    setAutoPictureInPicture,
    downloadOverWifiOnly,
    setDownloadOverWifiOnly,
    enableNotifications,
    setEnableNotifications,
    enableBiometricAuth,
    setEnableBiometricAuth,
    serverUrl,
    serverName,
    defaultQuality,
    setDefaultQuality,
    defaultAudioLanguage,
    setDefaultAudioLanguage,
    defaultSubtitleLanguage,
    setDefaultSubtitleLanguage,
    subtitleFontSize,
    subtitleFontColor,
    subtitleBackgroundMode,
    subtitleOffset,
    subtitleDelaySeconds,
    setSubtitleDelaySeconds,
    setSubtitleAppearance,
    serverTheme,
    serverThemeNote,
    setServerThemeState,
  } = useSettingsStore(
    useShallow((state) => ({
      autoplay: state.autoplay,
      setAutoplay: state.setAutoplay,
      autoPlayNextEpisode: state.autoPlayNextEpisode,
      setAutoPlayNextEpisode: state.setAutoPlayNextEpisode,
      autoPictureInPicture: state.autoPictureInPicture,
      setAutoPictureInPicture: state.setAutoPictureInPicture,
      downloadOverWifiOnly: state.downloadOverWifiOnly,
      setDownloadOverWifiOnly: state.setDownloadOverWifiOnly,
      enableNotifications: state.enableNotifications,
      setEnableNotifications: state.setEnableNotifications,
      enableBiometricAuth: state.enableBiometricAuth,
      setEnableBiometricAuth: state.setEnableBiometricAuth,
      serverUrl: state.serverUrl,
      serverName: state.serverName,
      defaultQuality: state.defaultQuality,
      setDefaultQuality: state.setDefaultQuality,
      defaultAudioLanguage: state.defaultAudioLanguage,
      setDefaultAudioLanguage: state.setDefaultAudioLanguage,
      defaultSubtitleLanguage: state.defaultSubtitleLanguage,
      setDefaultSubtitleLanguage: state.setDefaultSubtitleLanguage,
      subtitleFontSize: state.subtitleFontSize,
      subtitleFontColor: state.subtitleFontColor,
      subtitleBackgroundMode: state.subtitleBackgroundMode,
      subtitleOffset: state.subtitleOffset,
      subtitleDelaySeconds: state.subtitleDelaySeconds,
      setSubtitleDelaySeconds: state.setSubtitleDelaySeconds,
      setSubtitleAppearance: state.setSubtitleAppearance,
      serverTheme: state.serverTheme,
      serverThemeNote: state.serverThemeNote,
      setServerThemeState: state.setServerThemeState,
    }))
  );

  // Hub state
  // S-mui-024 (finding mobile-ui-031): the sign-in slice (isLoading/error/
  // signInToHub/clearError) left with the form — HubSignInModal subscribes to
  // the store itself.
  const {
    hubUrl,
    session,
    servers,
    activeServerId,
    connectionMode,
    signOutOfHub,
    setConnectionMode,
  } = useHubStore(
    useShallow((state) => ({
      hubUrl: state.hubUrl,
      session: state.session,
      servers: state.servers,
      activeServerId: state.activeServerId,
      connectionMode: state.connectionMode,
      signOutOfHub: state.signOutOfHub,
      setConnectionMode: state.setConnectionMode,
    }))
  );

  // S-mui-024 (finding mobile-ui-031): only the visibility door stays here —
  // the three field states moved into HubSignInModal, which is mounted only
  // while visible (sibling-picker precedent), so a keystroke repaints the
  // sheet and never the settings tree.
  const [showHubSignIn, setShowHubSignIn] = useState(false);
  // MOB-14: Live TV row follows the server's TV-enabled flag (admin only).
  const [liveTvEnabled, setLiveTvEnabled] = useState(true);
  useEffect(() => {
    if (!user?.is_admin) return;
    let alive = true;
    adminManager
      .getServerSettings()
      .then((res) => {
        if (alive) setLiveTvEnabled(isLiveTvEnabled(res?.settings));
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [user?.is_admin]);
  const [showServerSwitcher, setShowServerSwitcher] = useState(false);
  // S-mobile-once-57: the 'Default video quality' picker sheet (Playback card).
  const [showQualityPicker, setShowQualityPicker] = useState(false);
  // S-mobile-once-36 priority 5: audio/subtitle language picker sheets.
  const [showAudioLanguagePicker, setShowAudioLanguagePicker] = useState(false);
  const [showSubtitleLanguagePicker, setShowSubtitleLanguagePicker] =
    useState(false);
  // S-mobile-once-14 (finding phlix-mobile-once-032): which subtitle-appearance
  // sheet is open (null = none). Size/color/background/offset pickers.
  const [subtitleAppearancePicker, setSubtitleAppearancePicker] = useState<
    'size' | 'color' | 'background' | 'offset' | null
  >(null);
  // S-mobile-once-38: theme picker sheet + the theme gallery backing its
  // labels and plugin options.
  const [showThemePicker, setShowThemePicker] = useState(false);
  const [themeGallery, setThemeGallery] = useState<ServerTheme[]>([]);
  // S-mobile-once-36 priority 4: /auth/sessions list + revoke sheet.
  const [showSessions, setShowSessions] = useState(false);
  const [sessions, setSessions] = useState<AuthSession[]>([]);
  const [sessionsBusy, setSessionsBusy] = useState(false);
  // S-mui-030 (finding mobile-ui-041): non-blocking failure notice for the
  // session poll — set only when a refresh failed and the stale rows are
  // still the freshest truth on screen (LibraryScreen refreshNotice shape).
  const [sessionsNotice, setSessionsNotice] = useState<string | null>(null);

  // S-mui-010 (finding mobile-ui-011): in-flight gating for the two switches
  // that await a native answer. Which row has a request in flight (null =
  // none) rides the AdminAuthProvidersScreen per-row busy idiom — the busy
  // row's Switch renders `disabled`. The requested-target refs are the law:
  // each gated handler refuses a re-entrant toggle synchronously, before the
  // disabled attr has had a render to land in, so rapid taps can never
  // interleave two native arms.
  const [busySwitch, setBusySwitch] = useState<
    'biometric' | 'notifications' | null
  >(null);
  const biometricTargetRef = useRef<boolean | null>(null);
  const notificationsTargetRef = useRef<boolean | null>(null);

  // S-mui-033 (finding mobile-ui-043): write stamps for the optimistic
  // mirrors. Every guarded push takes the next stamp for its key, and the
  // rejection arm reverts ONLY while its own stamp is still the newest write
  // for that key — a stale rejection (B) must never roll back a newer value
  // (C) that was written (and accepted) after it. The server-authoritative
  // re-pull on (re)login (the getSettings effect below) stays the backstop
  // for anything the stamps cannot arbitrate.
  const languageWriteRef = useRef<{ audio: number; subtitle: number }>({
    audio: 0,
    subtitle: 0,
  });
  const themeWriteRef = useRef(0);

  // S-mobile-once-36 priority 5: cross-device preferences. The server row is
  // the authority — on (re)login pull the two language keys into the local
  // store mirrors. Best-effort by the same law as the Live TV read above:
  // unreachable server or pre-settings build keeps local values. Keys absent
  // from the response are left untouched (UserSettings fields are optional).
  useEffect(() => {
    if (!user) {
      return;
    }
    let alive = true;
    userManager
      .getSettings()
      .then((settings) => {
        if (!alive) {
          return;
        }
        if (typeof settings.preferred_audio_language === 'string') {
          setDefaultAudioLanguage(settings.preferred_audio_language);
        }
        if (typeof settings.preferred_subtitle_language === 'string') {
          setDefaultSubtitleLanguage(settings.preferred_subtitle_language);
        }
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [user, setDefaultAudioLanguage, setDefaultSubtitleLanguage]);

  // S-mobile-once-38: the theme gallery is the same authenticated door as the
  // language settings (GET /themes lives server-side in the AuthMiddleware
  // group), so its fetch is gated on `user` like the reads above. Best-effort
  // by the same law: a hub deployment answers 404 and the picker degrades to
  // the built-in options (which-render law: src/theme/serverTheme.ts).
  useEffect(() => {
    if (!user) {
      return;
    }
    let alive = true;
    themeManager
      .listThemes()
      .then((gallery) => {
        if (alive) {
          setThemeGallery(gallery);
        }
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [user]);

  // S-mobile-once-36 priority 5: writing a language optimistically mirrors
  // it locally, then PUTs the single whitelisted key. A rejected write
  // reverts the mirror — the UI never lies about what the server holds.
  // S-mui-033 (finding mobile-ui-043): the revert is GUARDED. Out-of-order
  // responses used to let a slow rejection of an older pick (B) clobber a
  // newer one (C) that had already been accepted — setLocal(previous) wrote
  // B's stale predecessor over C. Each push stamps its key; the catch only
  // reverts while its own stamp is still the newest write for that key, so a
  // B-rejects-after-C-succeeds race leaves C standing. The login re-pull
  // above remains the server-authoritative backstop.
  const applyLanguageSetting = (kind: 'audio' | 'subtitle', value: string) => {
    const previous =
      kind === 'audio' ? defaultAudioLanguage : defaultSubtitleLanguage;
    if (value === previous) {
      return;
    }
    const setLocal =
      kind === 'audio'
        ? setDefaultAudioLanguage
        : setDefaultSubtitleLanguage;
    const stamp = ++languageWriteRef.current[kind];
    setLocal(value);
    const partial =
      kind === 'audio'
        ? { preferred_audio_language: value }
        : { preferred_subtitle_language: value };
    userManager.updateSettings(partial).catch((err) => {
      if (languageWriteRef.current[kind] === stamp) {
        setLocal(previous);
      }
      Alert.alert(
        'Settings failed',
        apiErrorMessage(err, 'Could not save the language preference.')
      );
    });
  };

  // S-mobile-once-38: the theme row writes through the SAME door as the
  // language rows (optimistic mirror, single-key PUT of the whitelisted
  // `theme` key, revert + Alert on rejection) — plus the one difference the
  // feature demands: the mirror is the whole resolved bundle (id + palette +
  // note + dark) in ONE store update, so a torn half-applied repaint is
  // impossible. The PUT itself goes through themeManager.persistTheme: the
  // theme facade is the single door for the `theme` wire key (r1 review —
  // make-it-real-or-remove-it resolved toward single-door, so the key
  // literal lives in exactly one production place, symmetric to the
  // applyEffectiveTheme read door).
  // S-mui-033 (finding mobile-ui-043): the revert is GUARDED by a write
  // stamp, same law as the language rows — when B's rejection lands after C
  // was already accepted, B's stamp is stale and its revert must not tear C's
  // bundle back to B's predecessor. The Alert still fires: the server did
  // refuse that write, and the login/gallery re-pull keeps the mirror honest.
  const applyThemeChoice = (themeId: string) => {
    if (themeId === serverTheme) {
      return;
    }
    const previous = resolveMobileTheme(serverTheme, themeGallery);
    const next = resolveMobileTheme(themeId, themeGallery);
    const stamp = ++themeWriteRef.current;
    setServerThemeState({
      serverTheme: themeId,
      themePalette: next.palette,
      serverThemeNote: next.note,
      serverThemeDark: next.dark,
    });
    themeManager.persistTheme(themeId).catch((err) => {
      if (themeWriteRef.current === stamp) {
        setServerThemeState({
          serverTheme,
          themePalette: previous.palette,
          serverThemeNote: previous.note,
          serverThemeDark: previous.dark,
        });
      }
      Alert.alert(
        'Settings failed',
        apiErrorMessage(err, 'Could not save the theme preference.')
      );
    });
  };

  // S-mobile-once-36 priority 4: the token-session list (login families, NOT
  // the legacy device registry). Loads on sheet open; revoke refetches.
  const refreshSessions = () => {
    setSessionsBusy(true);
    // S-mui-030 (finding mobile-ui-041): the notice belongs to the attempt
    // that raised it — every new poll starts clean (same law as LibraryScreen
    // clearing its refreshNotice at the head of a load).
    setSessionsNotice(null);
    userManager
      .listAuthSessions()
      .then((rows) => {
        // A confirmed answer is the ONLY door that rewrites the list —
        // including a confirmed-empty one, which blanks it honestly.
        setSessions(rows);
        setSessionsBusy(false);
      })
      .catch((err) => {
        // S-mui-030 (finding mobile-ui-041): a failed poll used to Alert AND
        // setSessions([]) — the healthy rows vanished on one network miss.
        // The LibraryScreen split now governs: with rows on screen the list
        // is left alone and a non-blocking inline notice with Retry carries
        // the failure; with nothing loaded yet there are no stale rows to
        // keep, so the blocking Alert stays the honest first-load arm.
        setSessionsBusy(false);
        if (sessions.length > 0) {
          setSessionsNotice(
            apiErrorMessage(err, 'Could not refresh your sessions.')
          );
          return;
        }
        Alert.alert(
          'Sessions failed',
          apiErrorMessage(err, 'Could not load your active sessions.')
        );
      });
  };

  const openSessions = () => {
    setShowSessions(true);
    refreshSessions();
  };

  const handleRevokeSession = (sessionId: string) => {
    setSessionsBusy(true);
    userManager
      .revokeAuthSession(sessionId)
      .then(() => refreshSessions())
      .catch((err) => {
        setSessionsBusy(false);
        Alert.alert(
          'Revoke failed',
          apiErrorMessage(err, 'Could not revoke that session.')
        );
      });
  };

  // Load persisted hub state on mount
  useEffect(() => {
    useHubStore.getState().loadPersistedState();
  }, []);

  // M-MOBILE-33 — the OS marker slot is the authority for the biometric gate;
  // the persisted settings flag is only a UI mirror. If the vault lost the
  // marker (device wipe, keychain eviction) the switch must not lie about a
  // gate that no longer exists. The status read itself goes through the
  // unprotected armed flag (review mobile-native-022): opening Settings must
  // never raise a Face ID prompt — the protected read belongs to
  // authenticateWithBiometric's explicit cold-start action only.
  useEffect(() => {
    let active = true;
    secureStorage
      .isBiometricEnabled()
      .then((armed) => {
        // S-mui-010: the marker read may predate an arm toggle's write —
        // while a toggle is in flight the handler owns the mirror, so the
        // mount correction must not stomp it from behind.
        if (
          active &&
          biometricTargetRef.current === null &&
          !armed &&
          useSettingsStore.getState().enableBiometricAuth
        ) {
          useSettingsStore.getState().setEnableBiometricAuth(false);
        }
      })
      .catch(() => {
        // Keychain unreadable → leave the mirror as-is; checkAuth fails safe
        // through authenticateWithBiometric's throw→deny arm.
      });
    return () => {
      active = false;
    };
  }, []);

  const handleBiometricToggle = async (enable: boolean) => {
    // S-mui-010: one request in flight per row — while the ref holds the
    // requested target, any further toggle is refused with zero work, so
    // two native arms can never interleave. The switch value therefore
    // converges to the LAST ACKNOWLEDGED target of the single live request.
    if (biometricTargetRef.current !== null) {
      return;
    }
    biometricTargetRef.current = enable;
    setBusySwitch('biometric');
    try {
      // Arm/disarm the real OS gate FIRST; the preference only follows the
      // vault's answer (a failed arm never sticks the switch on — the exact
      // theater this review item called out).
      if (enable) {
        const armed = await secureStorage.enableBiometric();
        if (!armed) {
          Alert.alert(
            'Not available',
            'This device refused biometric protection (no enrolled biometrics or passcode).'
          );
          return;
        }
        setEnableBiometricAuth(true);
      } else {
        await secureStorage.disableBiometric();
        setEnableBiometricAuth(false);
      }
    } catch {
      // ui-035: bare 'Error' told nothing — name the thing that failed.
      Alert.alert('Biometric setting failed', 'Could not change the biometric setting.');
    } finally {
      // S-mui-010: whatever the vault answered is now the acknowledged
      // target; the row is free for the next request.
      biometricTargetRef.current = null;
      setBusySwitch(null);
    }
  };

  const activeServer = servers.find((s) => s.serverId === activeServerId);

  const handleLogout = () => {
    // S-ui-39 (phlix-mobile-ui-062): name the target and the effect instead of
    // a generic confirmation. The hub roster's active server wins when it
    // exists; the direct-lane card label (serverCardLabel, the same source the
    // Server card renders) names the server otherwise.
    const signOutTarget =
      activeServer?.serverName || serverCardLabel(serverName, serverUrl);
    Alert.alert(
      'Sign out',
      `Sign out of “${signOutTarget}”? This ends your session on this device.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Sign out',
          style: 'destructive',
          // S-mui-030 (finding mobile-ui-039): useAuthStore.logout() flips
          // the local session off in its finally and THEN re-throws a failed
          // server leg — un-caught, that rejection landed on the Alert
          // button (unhandled rejection, red box in dev) and the user never
          // learned the server still believes this device is signed in.
          onPress: async () => {
            try {
              await logout();
            } catch {
              Alert.alert(
                'Signed out',
                'Signed out on this device, but the server could not be notified.'
              );
            }
          },
        },
      ]
    );
  };

  // ui-049 (review mobile__ui Low): flipping the switch used to stick ON
  // regardless of the OS answer — requestPermissions() was fire-and-forget,
  // so a denial (first-ask iOS / revoked Android) kept the lie until the
  // next cold-boot re-read. Await the request and mirror the real status:
  // the preference now follows the grant, the same law the biometric row on
  // this screen already keeps.
  const handleNotificationsToggle = async (next: boolean) => {
    // S-mui-010: the same in-flight door as the biometric row — a second
    // toggle while requestPermissions() is pending is refused outright, and
    // the mirror converges to the OS's answer for the ONE request issued.
    if (notificationsTargetRef.current !== null) {
      return;
    }
    notificationsTargetRef.current = next;
    setBusySwitch('notifications');
    try {
      if (!next) {
        setEnableNotifications(false);
        // Review Minor 3 (M-MOBILE-72 era): flipping OFF mid-play used to leave
        // the ongoing "Now Playing" notification pinned — the player's update
        // path early-returns on the setting, so its own dismiss arms never run.
        // Cancel at the moment the OFF intent is expressed (idempotent when
        // nothing is showing).
        notificationService.cancelPlaybackNotification();
        return;
      }
      const granted = await notificationService.requestPermissions();
      setEnableNotifications(granted);
      if (!granted) {
        // Post-denial the OS does not re-show its own prompt, so say why the
        // switch fell back — the fix is in the system settings, not in-app.
        Alert.alert(
          'Notifications unavailable',
          'The system refused notification permission, so the setting stays off. Allow notifications for Phlix in the system settings to turn this on.'
        );
      }
    } finally {
      notificationsTargetRef.current = null;
      setBusySwitch(null);
    }
  };

  // ui-058 (review mobile__ui Low): the one shared close path (Android back,
  // overlay tap, Cancel) that clears the store error and every prefill now
  // lives in HubSignInModal — S-mui-024 moved the whole form there.

  const handleHubSignOut = () => {
    // S-ui-39 (phlix-mobile-ui-062): name the target and the effect; the row
    // is the Hub door, so the copy speaks Hub Relay terms (ui-036 canon).
    const hubTarget = hubUrl ? `the Hub at “${hubUrl}”` : 'the Hub';
    Alert.alert(
      'Sign out of Hub',
      `Sign out of ${hubTarget}? Remote access over the Hub Relay ends on this device.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Sign out',
          style: 'destructive',
          // S-data-09: sign-out is honestly Promise-typed now — await it
          // instead of flinging the teardown (and its failures) into the void.
          // S-mui-030 (finding mobile-ui-039): and catch it — signOutOfHub
          // commits the local teardown before its vault legs can reject, so a
          // rejection means "signed out here, the hub never heard", and the
          // user hears exactly that instead of an unhandled rejection.
          onPress: async () => {
            try {
              await signOutOfHub();
            } catch {
              Alert.alert(
                'Signed out',
                'Signed out on this device, but the server could not be notified.'
              );
            }
          },
        },
      ]
    );
  };

  const renderSettingRow = (
    label: string,
    value: React.ReactNode,
    onPress?: () => void
  ) => (
    <TouchableOpacity
      style={styles.settingRow}
      onPress={onPress}
      disabled={!onPress}
    >
      <Text style={styles.settingLabel}>{label}</Text>
      {value}
    </TouchableOpacity>
  );

  // S-mobile-once-57: the row displays the persisted rung id verbatim when the
  // ladder offers it, and 'Auto' for the sentinel or any value the seed would
  // drop — mirroring what the player will actually do with the stored value.
  const qualityRowValue =
    QUALITY_OPTIONS.find((o) => o.value === defaultQuality)?.label ?? 'Auto';

  // S-mobile-once-36 priority 5: a stored language outside LANGUAGE_OPTIONS
  // displays its raw server value (cross-device honesty — the write door is
  // the picker, the READ door never falsifies).
  const languageRowValue = (value: string): string =>
    LANGUAGE_OPTIONS.find((o) => o.value === value)?.label ?? value;

  // S-mobile-once-36 priority 5: audio/subtitle pickers share the quality
  // sheet's shape (S-mobile-once-57 precedent): guarded children, check-mark
  // on the current value, single write door through applyLanguageSetting.
  const renderLanguagePicker = (
    kind: 'audio' | 'subtitle',
    visible: boolean,
    hide: () => void
  ) => {
    const current =
      kind === 'audio' ? defaultAudioLanguage : defaultSubtitleLanguage;
    return (
      <Modal
        visible={visible}
        transparent
        animationType="fade"
        onRequestClose={hide}
      >
        {visible && (
          <TouchableOpacity
            style={styles.modalOverlay}
            activeOpacity={1}
            onPress={hide}
          >
            <ModalSheet>
              <View
                style={styles.hubSignInModal}
                onStartShouldSetResponder={() => true}
              >
                <Text style={styles.hubSignInTitle}>
                  {kind === 'audio' ? 'Audio language' : 'Subtitle language'}
                </Text>
                {LANGUAGE_OPTIONS.map((option) => (
                  <TouchableOpacity
                    key={option.value}
                    style={styles.qualityOptionRow}
                    accessibilityLabel={`language-${kind}-${option.value}`}
                    onPress={() => {
                      applyLanguageSetting(kind, option.value);
                      hide();
                    }}
                  >
                    <Text
                      style={[
                        styles.qualityOptionText,
                        option.value === current && styles.qualityOptionActive,
                      ]}
                    >
                      {option.label}
                    </Text>
                    {option.value === current && (
                      <Text style={styles.qualityOptionActive}>✓</Text>
                    )}
                  </TouchableOpacity>
                ))}
                <TouchableOpacity
                  style={styles.hubCancelButton}
                  accessibilityLabel={`language-${kind}-cancel`}
                  onPress={hide}
                >
                  <Text style={styles.hubCancelButtonText}>Cancel</Text>
                </TouchableOpacity>
              </View>
            </ModalSheet>
          </TouchableOpacity>
        )}
      </Modal>
    );
  };

  // S-mobile-once-14 (finding phlix-mobile-once-032): the four subtitle-
  // appearance sheets reuse the language sheet's shape. Every write goes
  // through the store's single door (persist + sanitize); PlayerScreen
  // forwards the persisted style to the Android setSubtitleStyle bridge arm.
  // On iOS the sheet still persists the choice, but rendered subtitles
  // follow AVPlayer's embedded/system styling (no public styling API) — the
  // divergence is labeled in PHLIX_PLAYER_ANDROID_ONLY_COMMANDS, not hidden.
  const BACKGROUND_MODE_LABELS: Record<SubtitleBackgroundMode, string> = {
    none: 'None',
    shadow: 'Shadow',
    box: 'Box',
  };

  const renderAppearancePicker = (
    kind: 'size' | 'color' | 'background' | 'offset',
    visible: boolean,
    hide: () => void
  ) => {
    const options =
      kind === 'size'
        ? SUBTITLE_FONT_SIZE_OPTIONS.map((option) => ({
            value: option.value,
            label: option.label,
          }))
        : kind === 'color'
          ? SUBTITLE_COLOR_OPTIONS.map((option) => ({
              value: option.value,
              label: option.label,
            }))
          : kind === 'background'
            ? SUBTITLE_BACKGROUND_MODES.map((mode) => ({
                value: mode,
                label: BACKGROUND_MODE_LABELS[mode],
              }))
            : SUBTITLE_OFFSET_OPTIONS.map((option) => ({
                value: String(option.value),
                label: option.label,
              }));
    const current =
      kind === 'size'
        ? subtitleFontSize
        : kind === 'color'
          ? subtitleFontColor
          : kind === 'background'
            ? subtitleBackgroundMode
            : String(subtitleOffset);
    const title =
      kind === 'size'
        ? 'Subtitle size'
        : kind === 'color'
          ? 'Subtitle color'
          : kind === 'background'
            ? 'Subtitle background'
            : 'Subtitle position';
    const applyAppearance = (value: string) => {
      if (kind === 'size') {
        setSubtitleAppearance({ subtitleFontSize: value as SubtitleFontSize });
      } else if (kind === 'color') {
        setSubtitleAppearance({ subtitleFontColor: value });
      } else if (kind === 'background') {
        setSubtitleAppearance({
          subtitleBackgroundMode: value as SubtitleBackgroundMode,
        });
      } else {
        setSubtitleAppearance({ subtitleOffset: Number(value) });
      }
      hide();
    };
    return (
      <Modal
        visible={visible}
        transparent
        animationType="fade"
        onRequestClose={hide}
      >
        {visible && (
          <TouchableOpacity
            style={styles.modalOverlay}
            activeOpacity={1}
            onPress={hide}
          >
            <ModalSheet>
              <View
                style={styles.hubSignInModal}
                onStartShouldSetResponder={() => true}
              >
                <Text style={styles.hubSignInTitle}>{title}</Text>
                {options.map((option) => (
                  <TouchableOpacity
                    key={option.value}
                    style={styles.qualityOptionRow}
                    accessibilityLabel={`appearance-${kind}-${option.value}`}
                    onPress={() => {
                      applyAppearance(option.value);
                      hide();
                    }}
                  >
                    <Text
                      style={[
                        styles.qualityOptionText,
                        option.value === current && styles.qualityOptionActive,
                      ]}
                    >
                      {option.label}
                    </Text>
                    {option.value === current && (
                      <Text style={styles.qualityOptionActive}>✓</Text>
                    )}
                  </TouchableOpacity>
                ))}
                <TouchableOpacity
                  style={styles.hubCancelButton}
                  accessibilityLabel={`appearance-${kind}-cancel`}
                  onPress={hide}
                >
                  <Text style={styles.hubCancelButtonText}>Cancel</Text>
                </TouchableOpacity>
              </View>
            </ModalSheet>
          </TouchableOpacity>
        )}
      </Modal>
    );
  };

  // S-mobile-once-38: the theme sheet reuses the language sheets' shape
  // verbatim (guarded children, check-mark on the current id, one write door
  // through applyThemeChoice). Options = built-ins ∪ gallery (deduped).
  const themeRowValue = themeDisplayName(serverTheme, themeGallery);

  const renderThemePicker = (visible: boolean, hide: () => void) => (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={hide}
    >
      {visible && (
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={hide}
        >
          <ModalSheet>
            <View
              style={styles.hubSignInModal}
              onStartShouldSetResponder={() => true}
            >
              <Text style={styles.hubSignInTitle}>Theme</Text>
              {themePickerOptions(themeGallery).map((option) => (
                <TouchableOpacity
                  key={option.id}
                  style={styles.qualityOptionRow}
                  accessibilityLabel={`theme-${option.id}`}
                  onPress={() => {
                    applyThemeChoice(option.id);
                    hide();
                  }}
                >
                  <Text
                    style={[
                      styles.qualityOptionText,
                      option.id === serverTheme && styles.qualityOptionActive,
                    ]}
                  >
                    {option.label}
                  </Text>
                  {option.id === serverTheme && (
                    <Text style={styles.qualityOptionActive}>✓</Text>
                  )}
                </TouchableOpacity>
              ))}
              <TouchableOpacity
                style={styles.hubCancelButton}
                accessibilityLabel="theme-cancel"
                onPress={hide}
              >
                <Text style={styles.hubCancelButtonText}>Cancel</Text>
              </TouchableOpacity>
            </View>
          </ModalSheet>
        </TouchableOpacity>
      )}
    </Modal>
  );

  return (
    <SafeContainer>
      <ScrollView style={styles.scrollView}>
        {/* Account Section */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle} accessibilityRole="header">Account</Text>
          <View style={styles.card}>
            <View style={styles.accountInfo}>
              <View style={styles.avatar}>
                <Text style={styles.avatarText}>
                  {user?.display_name?.charAt(0).toUpperCase() || '?'}
                </Text>
              </View>
              <View style={styles.accountDetails}>
                <Text style={styles.displayName}>{user?.display_name || 'User'}</Text>
                <Text style={styles.username}>@{user?.username || 'unknown'}</Text>
              </View>
            </View>
            {/* S-mobile-once-36 priority 4: /auth/sessions is an
                authenticated-only endpoint, so the row (and its fetch) is
                gated on `user` — guests never issue it. */}
            {user && (
              <TouchableOpacity
                style={styles.settingRow}
                accessibilityLabel="account-sessions"
                onPress={openSessions}
              >
                <Text style={styles.settingLabel}>Active Sessions</Text>
                <Text style={styles.chevron}>›</Text>
              </TouchableOpacity>
            )}
            {/* S-monce-004 (finding mobile-once-003): the account-deletion
                surface the store policies require (Apple 5.1.1(v) / Play).
                Gated on `user` like the sessions row — the flow runs
                authenticated legs only. The row navigates; every
                confirmation step lives on DeleteAccountScreen, where the
                consequences render before any control can be armed. */}
            {user && (
              <TouchableOpacity
                style={styles.settingRow}
                accessibilityLabel="delete-account"
                onPress={() => navigation.navigate('DeleteAccount')}
              >
                <Text style={[styles.settingLabel, styles.deleteAccountLabel]}>
                  Delete account
                </Text>
                <Text style={styles.chevron}>›</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>

        {/* Profiles Section */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle} accessibilityRole="header">Profiles</Text>
          <View style={styles.card}>
            <TouchableOpacity
              style={styles.settingRow}
              onPress={() => navigation.navigate('Profiles')}
            >
              <Text style={styles.settingLabel}>Switch Profile</Text>
              <Text style={styles.chevron}>›</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Library Section — user-facing browse extras (E10a) */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle} accessibilityRole="header">Library</Text>
          <View style={styles.card}>
            <TouchableOpacity
              style={styles.settingRow}
              onPress={() => navigation.navigate('Favorites')}
            >
              <Text style={styles.settingLabel}>Favorites</Text>
              <Text style={styles.chevron}>›</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.settingRow}
              onPress={() => navigation.navigate('WatchHistory')}
            >
              <Text style={styles.settingLabel}>Watch History</Text>
              <Text style={styles.chevron}>›</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.settingRow}
              onPress={() => navigation.navigate('Collections')}
            >
              <Text style={styles.settingLabel}>Collections</Text>
              <Text style={styles.chevron}>›</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Security Section — passkeys (E10e) */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle} accessibilityRole="header">Security</Text>
          <View style={styles.card}>
            <TouchableOpacity
              style={styles.settingRow}
              onPress={() => navigation.navigate('Passkeys')}
            >
              <Text style={styles.settingLabel}>Passkeys</Text>
              <Text style={styles.chevron}>›</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Parental Controls Section (P5-S5) */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle} accessibilityRole="header">Parental controls</Text>
          <View style={styles.card}>
            <TouchableOpacity
              style={styles.settingRow}
              onPress={() => navigation.navigate('ParentalControls')}
            >
              <Text style={styles.settingLabel}>Schedules, Tags & Limits</Text>
              <Text style={styles.chevron}>›</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Admin Section — only for server administrators */}
        {user?.is_admin ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle} accessibilityRole="header">Admin</Text>
            <View style={styles.card}>
              <TouchableOpacity
                style={styles.settingRow}
                onPress={() => navigation.navigate('AdminDashboard')}
              >
                <Text style={styles.settingLabel}>Dashboard</Text>
                <Text style={styles.chevron}>›</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.settingRow}
                onPress={() => navigation.navigate('AdminUsers')}
              >
                <Text style={styles.settingLabel}>Users</Text>
                <Text style={styles.chevron}>›</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.settingRow}
                onPress={() => navigation.navigate('AdminLibraries')}
              >
                <Text style={styles.settingLabel}>Libraries</Text>
                <Text style={styles.chevron}>›</Text>
              </TouchableOpacity>
              {liveTvEnabled ? (
                <TouchableOpacity
                  style={styles.settingRow}
                  onPress={() => navigation.navigate('LiveTv')}
                >
                  <Text style={styles.settingLabel}>Live TV</Text>
                  <Text style={styles.chevron}>›</Text>
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity
                style={styles.settingRow}
                onPress={() => navigation.navigate('AdminPlugins')}
              >
                <Text style={styles.settingLabel}>Plugins</Text>
                <Text style={styles.chevron}>›</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.settingRow}
                onPress={() => navigation.navigate('AdminAuthProviders')}
              >
                <Text style={styles.settingLabel}>Auth Providers</Text>
                <Text style={styles.chevron}>›</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.settingRow}
                onPress={() => navigation.navigate('AdminServerSettings')}
              >
                <Text style={styles.settingLabel}>Server Settings</Text>
                <Text style={styles.chevron}>›</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.settingRow}
                onPress={() => navigation.navigate('AdminBackup')}
              >
                <Text style={styles.settingLabel}>Backup</Text>
                <Text style={styles.chevron}>›</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.settingRow}
                onPress={() => navigation.navigate('AdminLogs')}
              >
                <Text style={styles.settingLabel}>Logs</Text>
                <Text style={styles.chevron}>›</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.settingRow}
                onPress={() => navigation.navigate('AdminFsBrowse')}
              >
                <Text style={styles.settingLabel}>File Browser</Text>
                <Text style={styles.chevron}>›</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : null}

        {/* Hub Section */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle} accessibilityRole="header">Hub</Text>
          <View style={styles.card}>
            {session && hubUrl ? (
              <>
                {/* Signed in to Hub */}
                <View style={styles.hubSignedIn}>
                  <View style={styles.hubInfo}>
                    {/* MW-025 (review mobile__casualgamer #4): the row used to
                        print the raw 36-char account UUID. Show the hub's
                        friendly identity when the boundary captured one, and a
                        plain label (never the id) when the hub carried none. */}
                    <Text style={styles.hubSignedInText}>
                      {session.displayName
                        ? `Signed in as ${session.displayName}`
                        : 'Signed in to Hub'}
                    </Text>
                    <Text style={styles.hubUrlText}>{hubUrl}</Text>
                  </View>
                  <TouchableOpacity
                    style={styles.hubSignOutButton}
                    onPress={handleHubSignOut}
                  >
                    {/* ui-035: the account logout button (below) shares no
                        label with this door any more — this row ends the HUB
                        session, matching its dialog title. */}
                    <Text style={styles.hubSignOutText}>Sign out of Hub</Text>
                  </TouchableOpacity>
                </View>

                {/* Active Server */}
                <TouchableOpacity
                  style={styles.settingRow}
                  onPress={() => setShowServerSwitcher(true)}
                >
                  <Text style={styles.settingLabel}>Active Server</Text>
                  <View style={styles.activeServerInfo}>
                    <Text style={styles.activeServerName}>
                      {activeServer?.serverName || 'None'}
                    </Text>
                    <Text style={styles.chevron}>›</Text>
                  </View>
                </TouchableOpacity>

                {/* Connection Mode */}
                <View style={styles.settingRow}>
                  <Text style={styles.settingLabel}>Connection Mode</Text>
                  <View style={styles.connectionModeToggle}>
                    <TouchableOpacity
                      style={[
                        styles.modeOption,
                        connectionMode === 'direct' && styles.modeOptionActive,
                      ]}
                      onPress={() => {
                        // S-mdata-003: the mode flip now persists BEFORE it
                        // commits; a rejected write leaves the store on the
                        // previous lane and fills the hub error slot. The
                        // handler owns no recovery path — discharged, not
                        // floated.
                        // eslint-disable-next-line no-void -- intentional discharge (S-mdata-003 mode door)
                        void setConnectionMode('direct');
                      }}
                      // S-ui-17 (phlix-mobile-ui-052): selected-mode cue was
                      // color-only; the ServerSwitcher mode-rail idiom (MW-102)
                      // carries the announcement.
                      accessibilityRole="button"
                      accessibilityState={{ selected: connectionMode === 'direct' }}
                    >
                      <Text
                        style={[
                          styles.modeOptionText,
                          connectionMode === 'direct' && styles.modeOptionTextActive,
                        ]}
                      >
                        Direct
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[
                        styles.modeOption,
                        connectionMode === 'relay' && styles.modeOptionActive,
                      ]}
                      onPress={() => {
                        // S-mdata-003: see the direct arm above.
                        // eslint-disable-next-line no-void -- intentional discharge (S-mdata-003 mode door)
                        void setConnectionMode('relay');
                      }}
                      // S-ui-17: see the direct option above.
                      accessibilityRole="button"
                      accessibilityState={{ selected: connectionMode === 'relay' }}
                    >
                      {/* ui-036: renders the shared constant, never a second literal. */}
                      <Text
                        style={[
                          styles.modeOptionText,
                          connectionMode === 'relay' && styles.modeOptionTextActive,
                        ]}
                      >
                        {RELAY_MODE_LABEL}
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>

                {/* Server List Preview */}
                <View style={styles.serverListPreview}>
                  <Text style={styles.serverListTitle}>
                    Claimed Servers ({servers.length})
                  </Text>
                  {servers.slice(0, 3).map((srv) => (
                    <View key={srv.serverId} style={styles.serverListItem}>
                      <View
                        style={[
                          styles.serverStatusDot,
                          srv.status === 'online'
                            ? styles.serverStatusOnline
                            : styles.serverStatusOffline,
                        ]}
                      />
                      <Text style={styles.serverListItemName}>
                        {srv.serverName}
                      </Text>
                      {srv.serverId === activeServerId && (
                        <Text style={styles.serverListItemActive}>Active</Text>
                      )}
                    </View>
                  ))}
                  {servers.length > 3 && (
                    <TouchableOpacity
                      style={styles.viewAllButton}
                      onPress={() => setShowServerSwitcher(true)}
                    >
                      <Text style={styles.viewAllButtonText}>
                        View all {servers.length} servers
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
              </>
            ) : (
              /* Not signed in to Hub */
              <TouchableOpacity
                style={styles.hubSignInButton}
                onPress={() => setShowHubSignIn(true)}
              >
                <Text style={styles.hubSignInButtonText}>Sign in to Hub</Text>
                <Text style={styles.hubSignInHint}>
                  Optional — access your claimed servers remotely
                </Text>
              </TouchableOpacity>
            )}
          </View>
        </View>

        {/* Playback Section */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle} accessibilityRole="header">Playback</Text>
          <View style={styles.card}>
            {renderSettingRow(
              'Start playing automatically',
              <Switch
                value={autoplay}
                onValueChange={setAutoplay}
                trackColor={{ false: '#3d3d3d', true: '#0066cc' }}
                // S-ui-15 (phlix-mobile-ui-017): the row label renders inside
                // the wrapping TouchableOpacity, not on the switch — name the
                // control itself (applies to every labeled switch below).
                accessibilityLabel="Start playing automatically"
              />
            )}
            {renderSettingRow(
              'Auto-play next episode',
              <Switch
                value={autoPlayNextEpisode}
                onValueChange={setAutoPlayNextEpisode}
                trackColor={{ false: '#3d3d3d', true: '#0066cc' }}
                accessibilityLabel="Auto-play next episode"
              />
            )}
            {/* S-mnative-018 (finding mobile-native-019): the Home-button PiP
                parity gate. iOS auto-enters picture-in-picture when you leave
                the app; Android pauses instead. This switch lets a viewer
                choose Android's posture (OFF = pause on background). The row
                is iOS-gated because Android exposes no auto-enter-PiP-on-
                background API to gate — an Android row would be a knob that
                changes nothing (M-MOBILE-33 theater doctrine; the Platform.OS
                divergence precedent is setSubtitleStyle/setSubtitleDelay,
                inverted). */}
            {Platform.OS === 'ios' &&
              renderSettingRow(
                'Auto picture-in-picture',
                <Switch
                  value={autoPictureInPicture}
                  onValueChange={setAutoPictureInPicture}
                  trackColor={{ false: '#3d3d3d', true: '#0066cc' }}
                  accessibilityLabel="Auto picture-in-picture"
                />
              )}
            {renderSettingRow(
              'Default video quality',
              <View style={styles.activeServerInfo}>
                <Text style={styles.activeServerName}>{qualityRowValue}</Text>
                <Text style={styles.chevron}>›</Text>
              </View>,
              () => setShowQualityPicker(true)
            )}
            {/* S-mobile-once-36 priority 5: cross-device language prefs. The
                GET/PUT /users/me/settings door is authenticated-only, so the
                rows are gated on `user` like every other new call site. */}
            {user &&
              renderSettingRow(
                'Audio language',
                <View style={styles.activeServerInfo}>
                  <Text style={styles.activeServerName}>
                    {languageRowValue(defaultAudioLanguage)}
                  </Text>
                  <Text style={styles.chevron}>›</Text>
                </View>,
                () => setShowAudioLanguagePicker(true)
              )}
            {user &&
              renderSettingRow(
                'Subtitle language',
                <View style={styles.activeServerInfo}>
                  <Text style={styles.activeServerName}>
                    {languageRowValue(defaultSubtitleLanguage)}
                  </Text>
                  <Text style={styles.chevron}>›</Text>
                </View>,
                () => setShowSubtitleLanguagePicker(true)
              )}
          </View>
        </View>

        {/* Appearance Section — S-mobile-once-38 (finding phlix-mobile-once-038):
            first real theme surface on mobile. Gated on `user`: the server
            reads/writes are authenticated doors (GET /themes AuthMiddleware,
            PUT /users/me/settings likewise) — guests see no theme row, same
            law as the language rows above. The disclosure note renders when
            the persisted id names a theme this server no longer has. */}
        {user && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle} accessibilityRole="header">Appearance</Text>
            <View style={styles.card}>
              {renderSettingRow(
                'Theme',
                <View style={styles.activeServerInfo}>
                  <Text style={styles.activeServerName}>{themeRowValue}</Text>
                  <Text style={styles.chevron}>›</Text>
                </View>,
                () => setShowThemePicker(true)
              )}
              {serverThemeNote !== null && (
                <Text style={styles.hubSignInHint} accessibilityLabel="theme-fallback-note">
                  {serverThemeNote}
                </Text>
              )}
            </View>
          </View>
        )}

        {/* S-mobile-once-14 (finding phlix-mobile-once-032): Subtitle
            appearance — device-local knobs (NOT user-gated: nothing here
            touches the server; the values persist in the settings store and
            PlayerScreen forwards them to the bridge). On Android the style
            reaches the renderer via the setSubtitleStyle command; on iOS
            rendered subtitles follow AVPlayer's embedded/system styling
            (no public styling API) — the divergence is labeled in
            PHLIX_PLAYER_ANDROID_ONLY_COMMANDS, not hidden. */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle} accessibilityRole="header">
            Subtitle appearance
          </Text>
          <View style={styles.card}>
            {renderSettingRow(
              'Subtitle size',
              <View style={styles.activeServerInfo}>
                <Text style={styles.activeServerName}>
                  {SUBTITLE_FONT_SIZE_OPTIONS.find(
                    (option) => option.value === subtitleFontSize
                  )?.label ?? subtitleFontSize}
                </Text>
                <Text style={styles.chevron}>›</Text>
              </View>,
              () => setSubtitleAppearancePicker('size')
            )}
            {renderSettingRow(
              'Subtitle color',
              <View style={styles.activeServerInfo}>
                <Text style={styles.activeServerName}>
                  {SUBTITLE_COLOR_OPTIONS.find(
                    (option) => option.value === subtitleFontColor
                  )?.label ?? subtitleFontColor}
                </Text>
                <Text style={styles.chevron}>›</Text>
              </View>,
              () => setSubtitleAppearancePicker('color')
            )}
            {renderSettingRow(
              'Subtitle background',
              <View style={styles.activeServerInfo}>
                <Text style={styles.activeServerName}>
                  {BACKGROUND_MODE_LABELS[subtitleBackgroundMode]}
                </Text>
                <Text style={styles.chevron}>›</Text>
              </View>,
              () => setSubtitleAppearancePicker('background')
            )}
            {renderSettingRow(
              'Subtitle position',
              <View style={styles.activeServerInfo}>
                <Text style={styles.activeServerName}>
                  {SUBTITLE_OFFSET_OPTIONS.find(
                    (option) => option.value === subtitleOffset
                  )?.label ?? 'Custom'}
                </Text>
                <Text style={styles.chevron}>›</Text>
              </View>,
              () => setSubtitleAppearancePicker('offset')
            )}
            {/* S-monce-049 (finding phlix-mobile-once-066): subtitle render
                DELAY — web's ±10 s / 0.1 s stepper (S-ui-once-16) as a row of
                −/+ arms. Positive = captions paint later than the audio. The
                store door normalizes and persists; PlayerScreen forwards to
                the Android bridge (cue-stamp re-shift at sidecar load — the
                mobile twin of web's captionRenderTime window law; the iOS
                divergence is labeled in PHLIX_PLAYER_ANDROID_ONLY_COMMANDS,
                not hidden). The row is device-local like the four above: the
                /users/me/settings wire carries no delay key and inventing one
                breaches the contracts door (once-14 doctrine). */}
            {renderSettingRow(
              'Subtitle delay',
              <View style={styles.subtitleDelayControl}>
                <TouchableOpacity
                  accessibilityLabel="subtitle-delay-decrease"
                  style={styles.subtitleDelayButton}
                  onPress={() =>
                    setSubtitleDelaySeconds(subtitleDelaySeconds - SUBTITLE_DELAY_STEP_SECONDS)
                  }
                >
                  <Text style={styles.subtitleDelayButtonInk}>−</Text>
                </TouchableOpacity>
                <Text style={styles.subtitleDelayValue} accessibilityLabel="subtitle-delay-value">
                  {formatSubtitleDelay(subtitleDelaySeconds)}
                </Text>
                <TouchableOpacity
                  accessibilityLabel="subtitle-delay-increase"
                  style={styles.subtitleDelayButton}
                  onPress={() =>
                    setSubtitleDelaySeconds(subtitleDelaySeconds + SUBTITLE_DELAY_STEP_SECONDS)
                  }
                >
                  <Text style={styles.subtitleDelayButtonInk}>+</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        </View>

        {/* Downloads Section — M3 (deferred lane). The ORIGINAL era of this
            row was theater (M-MOBILE-01: no network API existed to read);
            with netinfo in the lock the gate is real — DownloadService holds
            queued tasks on cellular while this switch is on. */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle} accessibilityRole="header">Downloads</Text>
          <View style={styles.card}>
            {renderSettingRow(
              'Download over Wi-Fi only',
              <Switch
                value={downloadOverWifiOnly}
                onValueChange={setDownloadOverWifiOnly}
                trackColor={{ false: '#3d3d3d', true: '#0066cc' }}
                accessibilityLabel="Download over Wi-Fi only"
              />
            )}
          </View>
        </View>

        {/* Notifications Section */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle} accessibilityRole="header">Notifications</Text>
          <View style={styles.card}>
            {renderSettingRow(
              // Not "Push": this app has no FCM/APNs registration anywhere.
              // The toggle gates LOCAL notifee displays (download-complete
              // lane, review mobile__crossfe M3 / M-MOBILE-06).
              'Notifications',
              <Switch
                value={enableNotifications}
                onValueChange={handleNotificationsToggle}
                // S-mui-010: busy-gated per row (AdminAuthProvidersScreen
                // precedent) — cosmetic; the handler's ref gate is the law.
                disabled={busySwitch === 'notifications'}
                trackColor={{ false: '#3d3d3d', true: '#0066cc' }}
                accessibilityLabel="Notifications"
              />
            )}
            {renderSettingRow(
              'Biometric authentication',
              <Switch
                value={enableBiometricAuth}
                onValueChange={handleBiometricToggle}
                // S-mui-010: busy-gated per row — see the Notifications row.
                disabled={busySwitch === 'biometric'}
                trackColor={{ false: '#3d3d3d', true: '#0066cc' }}
                accessibilityLabel="Biometric authentication"
              />
            )}
          </View>
        </View>

        {/* Server Section — connection target (read-only here — the editable field is on the login screen) */}
        {/* MOB-16: blank address = the built-in default host (never hide the card). */}
        {(
          <View style={styles.section}>
            <Text style={styles.sectionTitle} accessibilityRole="header">Server</Text>
            <View style={styles.card}>
              <View style={styles.serverInfo}>
                <Text style={styles.serverName}>
                  {serverCardLabel(serverName, serverUrl)}
                </Text>
                <Text style={styles.serverUrl}>
                  {serverUrl || `${DEFAULT_SERVER_HOST} (default)`}
                </Text>
              </View>
            </View>
          </View>
        )}

        {/* S-mobile-once-10 (phlix-mobile-once-008): hub member surfaces.
            The rows live unconditionally like Favorites/WatchHistory above —
            registeredRoutesGuard pins every navigate() target against the
            route table; the screens themselves render an honest "sign in to
            the hub" EmptyState while no hub session exists. */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle} accessibilityRole="header">Hub</Text>
          <View style={styles.card}>
            <TouchableOpacity
              style={styles.settingRow}
              onPress={() => navigation.navigate('SharedWithMe')}
            >
              <Text style={styles.settingLabel}>Shared With Me</Text>
              <Text style={styles.chevron}>›</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.settingRow}
              onPress={() => navigation.navigate('Requests')}
            >
              <Text style={styles.settingLabel}>Requests</Text>
              <Text style={styles.chevron}>›</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* S-mobile-once-44 (phlix-mobile-once-044): About row — version +
            user-doc links. The version footer below stays the versionSync
            single-source literal; the About screen derives its copy from
            package.json instead of repeating it. */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle} accessibilityRole="header">About</Text>
          <View style={styles.card}>
            <TouchableOpacity
              style={styles.settingRow}
              onPress={() => navigation.navigate('About')}
              accessibilityRole="button"
              accessibilityLabel="About Phlix Mobile"
            >
              <Text style={styles.settingLabel}>About Phlix Mobile</Text>
              <Text style={styles.chevron}>›</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Logout Button */}
        <View style={styles.section}>
          <TouchableOpacity style={styles.logoutButton} onPress={handleLogout}>
            <Text style={styles.logoutButtonText}>Sign out</Text>
          </TouchableOpacity>
        </View>

        {/* App Info */}
        <View style={styles.appInfo}>
          <Text style={styles.appName}>Phlix Mobile</Text>
          {/* M-MOBILE-86: literal kept honest by src/__tests__/versionSync.test.ts (single-source version law) */}
          <Text style={styles.appVersion}>Version 1.0.0</Text>
        </View>
      </ScrollView>

      {/* Hub Sign In Modal — S-mui-024 (finding mobile-ui-031): mounted ONLY
          while visible (the guarded-children sibling-picker law), so the
          sheet owns its three field states and a keystroke repaints the
          sheet instead of the whole settings tree. */}
      {showHubSignIn && (
        <HubSignInModal onClose={() => setShowHubSignIn(false)} />
      )}

      {/* Default video quality picker — S-mobile-once-57 (review
          phlix-mobile-once-058): the persisted defaultQuality field used to be
          reachable only from inside a playback session; this row lets the
          preference be set before the first play, and the player's
          seedQualitySelection honors it on the transcode ladder. */}
      <Modal
        visible={showQualityPicker}
        transparent
        animationType="fade"
        onRequestClose={() => setShowQualityPicker(false)}
      >
        {/* Guarded children: the hook-host element-tree tests (and any tree
            inspector) must see the options ONLY while the sheet is open — a
            Modal's children are eager props otherwise. */}
        {showQualityPicker && (
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setShowQualityPicker(false)}
        >
          <ModalSheet>
            <View
              style={styles.hubSignInModal}
              onStartShouldSetResponder={() => true}
            >
              <Text style={styles.hubSignInTitle}>Default video quality</Text>
              {QUALITY_OPTIONS.map((option) => (
                <TouchableOpacity
                  key={option.value}
                  style={styles.qualityOptionRow}
                  accessibilityLabel={`quality-option-${option.value}`}
                  onPress={() => {
                    setDefaultQuality(option.value);
                    setShowQualityPicker(false);
                  }}
                >
                  <Text
                    style={[
                      styles.qualityOptionText,
                      option.value === defaultQuality &&
                        styles.qualityOptionActive,
                    ]}
                  >
                    {option.label}
                  </Text>
                  {option.value === defaultQuality && (
                    <Text style={styles.qualityOptionActive}>✓</Text>
                  )}
                </TouchableOpacity>
              ))}
              <TouchableOpacity
                style={styles.hubCancelButton}
                accessibilityLabel="quality-cancel"
                onPress={() => setShowQualityPicker(false)}
              >
                <Text style={styles.hubCancelButtonText}>Cancel</Text>
              </TouchableOpacity>
            </View>
          </ModalSheet>
        </TouchableOpacity>
        )}
      </Modal>

      {/* S-mobile-once-36 (priority 5): language picker sheets — same shape as
          the quality sheet above; rows only render while the sheet is open. */}
      {renderLanguagePicker(
        'audio',
        showAudioLanguagePicker,
        () => setShowAudioLanguagePicker(false)
      )}
      {renderLanguagePicker(
        'subtitle',
        showSubtitleLanguagePicker,
        () => setShowSubtitleLanguagePicker(false)
      )}

      {/* S-mobile-once-14: the four subtitle-appearance sheets. */}
      {renderAppearancePicker(
        'size',
        subtitleAppearancePicker === 'size',
        () => setSubtitleAppearancePicker(null)
      )}
      {renderAppearancePicker(
        'color',
        subtitleAppearancePicker === 'color',
        () => setSubtitleAppearancePicker(null)
      )}
      {renderAppearancePicker(
        'background',
        subtitleAppearancePicker === 'background',
        () => setSubtitleAppearancePicker(null)
      )}
      {renderAppearancePicker(
        'offset',
        subtitleAppearancePicker === 'offset',
        () => setSubtitleAppearancePicker(null)
      )}

      {/* S-mobile-once-38: theme picker sheet — same shape as the language
          sheets above; options = built-ins ∪ gallery. */}
      {renderThemePicker(showThemePicker, () => setShowThemePicker(false))}

      {/* S-mobile-once-36 (priority 4): token-session list + revoke. Revoke is
          never offered for the CURRENT session — killing your own session from
          the device using it is self-logout theater. */}
      <Modal
        visible={showSessions}
        transparent
        animationType="fade"
        onRequestClose={() => setShowSessions(false)}
      >
        {showSessions && (
          <TouchableOpacity
            style={styles.modalOverlay}
            activeOpacity={1}
            onPress={() => setShowSessions(false)}
          >
            <ModalSheet>
              <View
                style={styles.hubSignInModal}
                onStartShouldSetResponder={() => true}
              >
                <Text style={styles.hubSignInTitle}>Active Sessions</Text>
                {sessionsNotice ? (
                  <View style={styles.sessionsNotice}>
                    <Text
                      style={styles.sessionsNoticeText}
                      accessibilityLiveRegion="polite"
                    >
                      {sessionsNotice}
                    </Text>
                    <TouchableOpacity
                      style={styles.sessionsRetryButton}
                      accessibilityLabel="sessions-retry"
                      onPress={refreshSessions}
                      disabled={sessionsBusy}
                    >
                      <Text style={styles.sessionsRetryText}>Retry</Text>
                    </TouchableOpacity>
                  </View>
                ) : null}
                {sessions.length === 0 && !sessionsBusy && !sessionsNotice && (
                  <Text style={styles.settingValue}>No sessions found.</Text>
                )}
                {sessions.map((entry) => (
                  <View key={entry.id} style={styles.settingRow}>
                    <View style={styles.sessionInfo}>
                      <Text style={styles.settingLabel} numberOfLines={1}>
                        {entry.device_name || entry.device_type || 'Session'}
                        {entry.current ? ' (this device)' : ''}
                      </Text>
                      <Text style={styles.sessionMeta} numberOfLines={1}>
                        {[
                          entry.last_used_at
                            ? `last used ${entry.last_used_at}`
                            : null,
                          entry.created_at
                            ? `started ${entry.created_at}`
                            : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </Text>
                    </View>
                    {entry.current ? (
                      <Text style={styles.settingValue}>current</Text>
                    ) : (
                      <TouchableOpacity
                        style={styles.revokeButton}
                        accessibilityLabel={`revoke-session-${entry.id}`}
                        disabled={sessionsBusy}
                        onPress={() => handleRevokeSession(entry.id)}
                      >
                        <Text style={styles.revokeButtonText}>Revoke</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                ))}
                <TouchableOpacity
                  style={styles.hubCancelButton}
                  accessibilityLabel="sessions-close"
                  onPress={() => setShowSessions(false)}
                >
                  <Text style={styles.hubCancelButtonText}>Close</Text>
                </TouchableOpacity>
              </View>
            </ModalSheet>
          </TouchableOpacity>
        )}
      </Modal>

      {/* Server Switcher Modal */}
      <ServerSwitcher
        visible={showServerSwitcher}
        onClose={() => setShowServerSwitcher(false)}
      />
    </SafeContainer>
  );
};

const styles = StyleSheet.create({
  scrollView: {
    flex: 1,
  },
  section: {
    marginBottom: 24,
  },
  sectionTitle: {
    color: '#888',
    fontSize: 14,
    fontWeight: '600',
    textTransform: 'uppercase',
    marginBottom: 8,
    paddingHorizontal: 20,
  },
  card: {
    backgroundColor: '#1a1a2e',
    marginHorizontal: 20,
    borderRadius: 12,
    overflow: 'hidden',
  },
  settingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#2d2d44',
  },
  settingLabel: {
    color: '#fff',
    fontSize: 16,
  },
  accountInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
  },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#0066cc',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 16,
  },
  avatarText: {
    color: '#fff',
    fontSize: 24,
    fontWeight: '600',
  },
  accountDetails: {
    flex: 1,
  },
  displayName: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '600',
  },
  username: {
    color: '#888',
    fontSize: 14,
    marginTop: 4,
  },
  serverInfo: {
    padding: 16,
  },
  serverName: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  serverUrl: {
    color: '#888',
    fontSize: 14,
    marginTop: 4,
  },
  serverVersion: {
    color: '#888',
    fontSize: 12,
    marginTop: 4,
  },
  logoutButton: {
    backgroundColor: '#dc3545',
    marginHorizontal: 20,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
  },
  logoutButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  // S-monce-004 (finding mobile-once-003): the Delete account row ink —
  // the danger-text value (same ink as the colors.dangerText token, 5.97:1
  // on the sheet, AA-clear) so the row reads destructive without a fill.
  deleteAccountLabel: {
    color: '#ff6666',
  },
  appInfo: {
    alignItems: 'center',
    paddingVertical: 30,
  },
  appName: {
    color: '#888',
    fontSize: 14,
    fontWeight: '600',
  },
  appVersion: {
    color: '#444',
    fontSize: 12,
    marginTop: 4,
  },
  // Hub section styles
  hubSignInButton: {
    padding: 20,
    alignItems: 'center',
  },
  hubSignInButtonText: {
    color: '#0066cc',
    fontSize: 16,
    fontWeight: '600',
  },
  hubSignInHint: {
    color: '#888',
    fontSize: 13,
    marginTop: 4,
  },
  hubSignedIn: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
  },
  hubInfo: {
    flex: 1,
  },
  hubSignedInText: {
    color: '#fff',
    fontSize: 14,
  },
  hubUrlText: {
    color: '#888',
    fontSize: 12,
    marginTop: 2,
  },
  hubSignOutButton: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    // S-ui-14 (phlix-mobile-ui-016): sign-out of the hub is a destructive
    // mode control — 44pt floor, ink centred.
    minHeight: 44,
    justifyContent: 'center',
  },
  hubSignOutText: {
    color: '#dc3545',
    fontSize: 14,
  },
  activeServerInfo: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  activeServerName: {
    color: '#888',
    fontSize: 16,
  },
  chevron: {
    color: '#888',
    fontSize: 20,
    marginLeft: 4,
  },
  // S-monce-049 (finding phlix-mobile-once-066): the subtitle-delay stepper —
  // −/+ arms flanking the signed value (web's ±10 s / 0.1 s window). The
  // buttons carry the repo's 44pt touch floor (S-ui-14 idiom: minHeight on
  // the control, ink centered inside it).
  subtitleDelayControl: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  subtitleDelayButton: {
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  subtitleDelayButtonInk: {
    color: '#0066cc',
    fontSize: 22,
  },
  subtitleDelayValue: {
    color: '#888',
    fontSize: 16,
    minWidth: 72,
    textAlign: 'center',
  },
  // S-mobile-once-57: quality picker rows (sheet card reuses the hub modal
  // surface styles — same centered dialog vocabulary).
  qualityOptionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 4,
  },
  qualityOptionText: {
    color: '#fff',
    fontSize: 16,
  },
  qualityOptionActive: {
    color: '#0066cc',
    fontWeight: '600',
  },
  connectionModeToggle: {
    flexDirection: 'row',
    backgroundColor: '#2d2d44',
    borderRadius: 8,
    padding: 2,
  },
  modeOption: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    // S-ui-14 (phlix-mobile-ui-016): match the ServerSwitcher mode-rail
    // (MW-102) — both segments clear 44pt with centred ink.
    minHeight: 44,
    justifyContent: 'center',
    borderRadius: 6,
  },
  modeOptionActive: {
    backgroundColor: '#0066cc',
  },
  modeOptionText: {
    color: '#888',
    fontSize: 13,
  },
  modeOptionTextActive: {
    color: '#fff',
  },
  serverListPreview: {
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: '#2d2d44',
  },
  serverListTitle: {
    color: '#888',
    fontSize: 13,
    marginBottom: 8,
  },
  serverListItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
  },
  serverStatusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 8,
  },
  serverStatusOnline: {
    backgroundColor: '#22c55e',
  },
  serverStatusOffline: {
    backgroundColor: '#ef4444',
  },
  serverListItemName: {
    color: '#fff',
    fontSize: 14,
    flex: 1,
  },
  serverListItemActive: {
    color: '#0066cc',
    fontSize: 12,
    fontWeight: '500',
  },
  viewAllButton: {
    marginTop: 8,
  },
  viewAllButtonText: {
    color: '#0066cc',
    fontSize: 14,
  },
  // S-mui-024 (finding mobile-ui-031): the hub form's own styles
  // (hubSignInIntro / hubInput / hubErrorText / hubSubmitButton /
  // hubSubmitButtonText) left with the sheet into HubSignInModal. What stays
  // here is the centered-dialog vocabulary the in-screen pickers share
  // (modalOverlay, hubSignInModal, hubSignInTitle, hubCancelButton,
  // hubCancelButtonText).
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
  hubCancelButton: {
    padding: 14,
    alignItems: 'center',
    marginTop: 8,
  },
  hubCancelButtonText: {
    color: '#888',
    fontSize: 16,
  },
  sessionInfo: {
    flex: 1,
    marginRight: 12,
  },
  settingValue: {
    color: '#888',
    fontSize: 14,
  },
  sessionMeta: {
    color: '#888',
    fontSize: 12,
    marginTop: 2,
  },
  revokeButton: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
    backgroundColor: '#2d2d44',
  },
  revokeButtonText: {
    color: '#ff6b6b',
    fontSize: 13,
    fontWeight: '600',
  },
  // S-mui-030 (finding mobile-ui-041): the LibraryScreen pageError/Retry
  // vocabulary, kept inside the sheet.
  sessionsNotice: {
    alignItems: 'center',
    paddingVertical: 12,
  },
  sessionsNoticeText: {
    color: '#ccc',
    fontSize: 14,
    textAlign: 'center',
    marginBottom: 8,
  },
  sessionsRetryButton: {
    minHeight: 44,
    minWidth: 44,
    justifyContent: 'center',
    paddingHorizontal: 24,
    backgroundColor: '#0066cc',
    borderRadius: 8,
  },
  sessionsRetryText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },
});

export default SettingsScreen;
