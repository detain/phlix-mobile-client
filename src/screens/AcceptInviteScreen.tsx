/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/AcceptInviteScreen.tsx
//
// S-mobile-once-10 (phlix-mobile-once-008): the landing screen for the
// windows client's `phlix://accept-invite/{token}` deep link
// (deepLinkValidator.ts mint grammar — the token is base64url, ≤256 chars,
// and the link docblock there names it a ONE-TIME SECRET). This is the
// route the windows mint always promised and mobile never had: the
// linking law only maps routes that EXIST, so the screen's existence IS
// the cure.
//
// THE TOKEN IS A SECRET: it arrives through the route params and rides
// ONLY the redeem leg (`POST /api/v1/me/invite-links/{token}/redeem`,
// path-encoded like the relay-token mint). It is never rendered, never
// logged, never stored by this client.
//
// ONE-SHOT LAW: a redeem consumes the token hub-side, so the automatic
// leg fires AT MOST ONCE per mount (startedRef). A re-focus must never
// re-redeem — unlike the list screens, this surface deliberately does NOT
// useFocusRefetch. The retry arm is explicit (ErrorView), and the hub's
// own arms (410 expired/exhausted, 409 share_exists) answer a replay
// honestly.
//
// Auth legs: the SERVER session gate is upstream — a cold link arriving
// signed-out parks on the deepLinkGate (M-MOBILE-67) and replays after
// sign-in. The HUB session is this screen's own precondition: the redeem
// bearer is the hub JWT, so without one the screen shows the honest
// "sign in to the hub" state instead of dialing without a credential.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, StyleSheet, Text } from 'react-native';
import { useRoute, type RouteProp } from '@react-navigation/native';
import { useHubStore } from '../store/hubStore';
import { hubAuthService } from '../hub/HubAuthService';
import { apiErrorMessage } from '../api/client';
import type { HubRedeemedShare } from '../hub/HubAuthService';
import type { RootStackParamList } from '../types/navigation';
import { SafeContainer } from '../components/layout';
import { LoadingSpinner } from '../components/ui/LoadingSpinner';
import { ErrorView } from '../components/ui/ErrorView';
import { EmptyState } from '../components/ui/EmptyState';

type RedeemPhase = 'redeeming' | 'done' | 'failed';

// tunnel-033: the redeemed row's library_id may carry the '' all-libraries
// sentinel — a wildcard grant, never an identifier.
const WILDCARD_LIBRARY_LABEL = 'All libraries';

const AcceptInviteScreen: React.FC = () => {
  const route = useRoute<RouteProp<RootStackParamList, 'AcceptInvite'>>();
  const token = route.params?.token ?? '';

  const hubUrl = useHubStore((s) => s.hubUrl);
  const session = useHubStore((s) => s.session);

  const [phase, setPhase] = useState<RedeemPhase>('redeeming');
  const [share, setShare] = useState<HubRedeemedShare | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  // One-shot guard: the token is consumed by the first successful leg; a
  // dependency re-run (e.g. a hub token rotation mid-flight) must never
  // re-redeem. Retry is the explicit ErrorView arm only.
  const startedRef = useRef(false);

  const redeem = useCallback(async () => {
    if (hubUrl === null || session === null) {
      return;
    }
    setPhase('redeeming');
    setFailure(null);
    try {
      const accepted = await hubAuthService.redeemInviteLink(hubUrl, session, token);
      setShare(accepted);
      setPhase('done');
    } catch (err) {
      // The hub's member-error frame is the authority (invalid_invite,
      // invite_expired_or_exhausted, share_exists, quota.exceeded, …);
      // render it code-first. The token never enters the copy.
      setFailure(apiErrorMessage(err, 'Could not accept that invite.'));
      setPhase('failed');
    }
  }, [hubUrl, session, token]);

  useEffect(() => {
    if (startedRef.current) {
      return;
    }
    startedRef.current = true;
    if (token === '') {
      // A route reached without its path param (no producer mints this
      // shape today — the link grammar requires the token): fail loud,
      // honestly, without dialing `/redeem` on an empty segment.
      setFailure('This invite link is missing its token.');
      setPhase('failed');
      return;
    }
    if (hubUrl === null || session === null) {
      // No hub credential to redeem with — the not-signed-in arm below.
      setPhase('failed');
      return;
    }
    redeem();
  }, [token, hubUrl, session, redeem]);

  if (hubUrl === null || session === null) {
    return (
      <SafeContainer edges={['top']}>
        <EmptyState
          icon="✉️"
          title="Sign in to the Hub first"
          message="Accepting an invite needs your Phlix Hub session. Sign in from Settings, then open the invite link again."
        />
      </SafeContainer>
    );
  }

  if (phase === 'redeeming') {
    return <LoadingSpinner fullScreen />;
  }

  if (phase === 'failed') {
    return (
      <ErrorView
        message={failure ?? 'Could not accept that invite.'}
        onRetry={token === '' ? undefined : redeem}
      />
    );
  }

  const libraryLabel =
    share !== null && (share.libraryId === '' || share.libraryName === '')
      ? WILDCARD_LIBRARY_LABEL
      : share?.libraryName ?? '';

  return (
    <SafeContainer edges={['top']}>
      <View style={styles.card}>
        <Text style={styles.successIcon}>✅</Text>
        <Text style={styles.title} accessibilityRole="header">
          Invite accepted
        </Text>
        {libraryLabel !== '' && (
          <Text style={styles.library} testID="accepted-library-name">
            {libraryLabel}
          </Text>
        )}
        {share !== null && (
          <Text style={styles.meta}>
            {`Permission: ${share.permissionLevel}`}
          </Text>
        )}
        <Text style={styles.meta}>
          The shared library is now part of your hub roster.
        </Text>
      </View>
    </SafeContainer>
  );
};

const styles = StyleSheet.create({
  card: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 40,
  },
  successIcon: {
    fontSize: 56,
    marginBottom: 16,
  },
  title: {
    color: '#fff',
    fontSize: 20,
    fontWeight: '600',
    textAlign: 'center',
    marginBottom: 8,
  },
  library: {
    color: '#0066cc',
    fontSize: 16,
    fontWeight: '600',
    textAlign: 'center',
    marginBottom: 8,
  },
  meta: {
    color: '#888',
    fontSize: 14,
    textAlign: 'center',
    marginTop: 4,
  },
});

export default AcceptInviteScreen;
