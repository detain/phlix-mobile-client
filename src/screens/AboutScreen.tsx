/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/AboutScreen.tsx
//
// S-mobile-once-44 (phlix-mobile-once-044 [low]): minimal Settings→About
// screen — app version plus the user-facing documentation links.
//
// VERSION LAW (src/__tests__/versionSync.test.ts): package.json is the one
// version source of truth. The Settings footer already carries the version
// literal that file pins; this screen DERIVES its copy from the package.json
// import below instead of repeating a second literal — aboutScreen.gate.test
// .ts refuses to bless a hardcoded version here.
//
// REACHABILITY LAW (S-mobile-once-01 / registeredRoutesGuard): the About
// route travels as a trio — the RootStackParamList declaration
// (types/navigation.ts), the lazy <Stack.Screen name="About"> registration
// (RootNavigator.tsx), and the `About: 'about'` linking entry
// (navigation/linking.ts). The guard is derived, so the trio keeps passing
// exactly as long as all three legs stay consistent.

import React from 'react';
import {
  View,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  Linking,
  Alert,
} from 'react-native';
import { SafeContainer, STACK_EDGES } from '../components/layout';
import packageJson from '../../package.json';

// ── Constants ────────────────────────────────────────────────────────────────

/** The single-source app version: package.json, never a second literal. */
export const APP_VERSION: string = packageJson.version;

export type PhlixUserDocLink = {
  label: string;
  url: string;
};

/**
 * User-facing links to the published Phlix documentation site
 * (phlix-docs, VitePress base '/phlix-docs/' — page links carry the .html
 * suffix per the site's own README idiom). Deliberately docs-only: no API
 * endpoints, no wire surface (contracts stay frozen).
 */
export const PHLIX_USER_DOC_LINKS: readonly PhlixUserDocLink[] = [
  { label: 'Getting Started', url: 'https://detain.github.io/phlix-docs/first-run.html' },
  { label: 'Mobile Guide', url: 'https://detain.github.io/phlix-docs/clients/mobile.html' },
  { label: 'FAQ', url: 'https://detain.github.io/phlix-docs/faq.html' },
  { label: 'Documentation Home', url: 'https://detain.github.io/phlix-docs/' },
];

// ── Helpers ──────────────────────────────────────────────────────────────────

/** Open a doc link in the system browser; surface the target on failure. */
const openDocLink = (url: string): void => {
  Linking.openURL(url).catch(() => {
    Alert.alert('Unable to open link', url);
  });
};

// ── Component ────────────────────────────────────────────────────────────────

const AboutScreen: React.FC = () => (
  <SafeContainer edges={STACK_EDGES}>
    <ScrollView contentContainerStyle={styles.content}>
      {/* Identity block — same voice as the Settings footer, derived copy. */}
      <View style={styles.header}>
        <Text style={styles.appName}>Phlix Mobile</Text>
        <Text style={styles.appVersion} testID="about-version">
          {`Version ${APP_VERSION}`}
        </Text>
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle} accessibilityRole="header">
          Documentation
        </Text>
        <View style={styles.card}>
          {PHLIX_USER_DOC_LINKS.map((link, index) => (
            <TouchableOpacity
              key={link.url}
              style={styles.linkRow}
              onPress={() => openDocLink(link.url)}
              accessibilityRole="link"
              accessibilityLabel={link.label}
              testID={`about-doc-${index}`}
            >
              <Text style={styles.linkLabel}>{link.label}</Text>
              <Text style={styles.chevron}>›</Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>
    </ScrollView>
  </SafeContainer>
);

// ── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  content: {
    paddingVertical: 24,
  },
  header: {
    alignItems: 'center',
    marginBottom: 32,
  },
  appName: {
    color: '#fff',
    fontSize: 20,
    fontWeight: '600',
  },
  appVersion: {
    color: '#888',
    fontSize: 14,
    marginTop: 4,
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
  linkRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#2d2d44',
  },
  linkLabel: {
    color: '#fff',
    fontSize: 16,
  },
  chevron: {
    color: '#888',
    fontSize: 20,
    marginLeft: 4,
  },
});

export default AboutScreen;
