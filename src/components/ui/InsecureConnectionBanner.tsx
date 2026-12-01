/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/components/ui/InsecureConnectionBanner.tsx
//
// M-MOBILE-51 (review mobile__secnet m3) — the review's own MINIMUM: "a
// persistent insecure-connection indicator while any cleartext lane is live".
// This is that indicator: a non-dismissible bar pinned to the top of the
// root (same placement law as CastSessionPill in RootNavigator), rendered
// exactly while `useConnectionSecurityStore` reports a live cleartext lane.
//
// Copy discipline: it says WHAT (unencrypted) and WHAT TO DO (trusted
// networks only) — no scare red, since LAN-http is a ratified working mode;
// amber, once, persistent, gone the moment every lane is secure again.

import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  useConnectionSecurityStore,
  selectAnyCleartext,
} from '../../stores/useConnectionSecurityStore';
import { TEXT_MAX_FONT_SIZE_MULTIPLIER } from '../../utils/textScalePolicy';

export const INSECURE_BANNER_TEXT =
  'Unencrypted connection — traffic is readable on this network. Use only on networks you trust.';

/** Breathing gap between the dynamic cutout inset and the banner copy
 * (phlix-mobile-ui-013): the 44pt status-bar GUESS is retired — the offset
 * now rides the real safe-area inset, plus this fixed clearance. Same
 * insets-derived discipline the root surfaces already carry (the
 * PlayerScreen/MediaDetail `insets.top + 8` idiom, CastSessionPill M-MOBILE-77). */
export const BANNER_TOP_CLEARANCE = 8;

export const InsecureConnectionBanner: React.FC = () => {
  const anyCleartext = useConnectionSecurityStore(selectAnyCleartext);
  // phlix-mobile-ui-013 — read the live safe-area inset (status bar/notch/
  // cutout) so the copy sits BELOW it on every device shape instead of
  // under a hard-coded 44.
  const insets = useSafeAreaInsets();
  if (!anyCleartext) {
    return null;
  }
  return (
    <View
      style={[styles.banner, { paddingTop: insets.top + BANNER_TOP_CLEARANCE }]}
      testID="insecure-connection-banner"
    >
      <Text
        style={styles.text}
        numberOfLines={2}
        // phlix-mobile-ui-055 — the repo CEILING law (textScalePolicy):
        // large system text grows this bounded 1.5x chrome copy instead of
        // silently eating the 2-line allowance past its geometry.
        maxFontSizeMultiplier={TEXT_MAX_FONT_SIZE_MULTIPLIER}
      >
        {INSECURE_BANNER_TEXT}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  banner: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 50,
    backgroundColor: 'rgba(255, 159, 10, 0.92)',
    // phlix-mobile-ui-013: no static top padding — paddingTop is derived
    // per-device from the safe-area inset above (was a 44pt guess).
    paddingBottom: 8,
    paddingHorizontal: 16,
  },
  text: {
    color: '#1a1a2e',
    fontSize: 12,
    fontWeight: '600',
  },
});

export default InsecureConnectionBanner;
