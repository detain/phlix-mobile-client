/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/admin/AdminHealthScreen.tsx
//
// Admin parity slice (S-mobile-once-37): relay health, hub network health,
// read-mostly metrics and relay enable/disable/ping controls, mirroring the
// server web portal's Health/Metrics views on a mobile surface. Pure display
// + control wiring only — every value comes from useAdminStore loaders, and
// every wire shape lives in AdminManager (never fetched inline here).
import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
} from 'react-native';
import { SafeContainer } from '../../components/layout';
import { LoadingSpinner, ErrorView } from '../../components/ui';
import { useAuthStore } from '../../stores/useAuthStore';
import { useAdminStore } from '../../stores/useAdminStore';
import {
  networkStatusTone,
  formatLatency,
  formatThroughput,
  formatErrorRate,
} from './adminScreenHelpers';

// Tone → text color (same token set the rest of the admin screens use).
const TONE_COLORS: Record<'success' | 'warning' | 'error', string> = {
  success: '#2e7d32',
  warning: '#f9a825',
  error: '#c62828',
};

const AdminHealthScreen: React.FC = () => {
  const user = useAuthStore((state) => state.user);
  const isAdmin = !!user?.is_admin;

  const relayHealth = useAdminStore((state) => state.relayHealth);
  const networkHealth = useAdminStore((state) => state.networkHealth);
  const healthLoading = useAdminStore((state) => state.healthLoading);
  const healthError = useAdminStore((state) => state.healthError);
  const loadHealth = useAdminStore((state) => state.loadHealth);

  const relayStatus = useAdminStore((state) => state.relayStatus);
  const relayStatusError = useAdminStore((state) => state.relayStatusError);
  const loadRelayStatus = useAdminStore((state) => state.loadRelayStatus);
  const enableRelay = useAdminStore((state) => state.enableRelay);
  const disableRelay = useAdminStore((state) => state.disableRelay);
  const pingRelay = useAdminStore((state) => state.pingRelay);

  const metricsSnapshot = useAdminStore((state) => state.metricsSnapshot);
  const metricsRoutes = useAdminStore((state) => state.metricsRoutes);
  const metricsError = useAdminStore((state) => state.metricsError);
  const loadMetrics = useAdminStore((state) => state.loadMetrics);

  const [busy, setBusy] = useState(false);
  const [pingMessage, setPingMessage] = useState<string | null>(null);

  const refresh = useCallback(() => {
    if (!isAdmin) {
      return;
    }
    loadHealth();
    loadRelayStatus();
    loadMetrics();
  }, [isAdmin, loadHealth, loadRelayStatus, loadMetrics]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const withBusy = useCallback(
    async (fn: () => Promise<unknown>, onDone?: (r: unknown) => void) => {
      setBusy(true);
      try {
        const result = await fn();
        onDone?.(result);
      } catch {
        // Loaders/mutators already surface failures via store error slots.
      } finally {
        setBusy(false);
      }
    },
    []
  );

  if (!isAdmin) {
    return (
      <SafeContainer>
        <ErrorView message="Administrator access is required to view server health." />
      </SafeContainer>
    );
  }

  if (healthLoading && !relayHealth && !networkHealth) {
    return (
      <SafeContainer>
        <LoadingSpinner fullScreen />
      </SafeContainer>
    );
  }

  return (
    <SafeContainer>
      <ScrollView
        style={styles.scroll}
        refreshControl={
          <RefreshControl refreshing={healthLoading} onRefresh={refresh} />
        }
      >
        {healthError && <ErrorView message={healthError} onRetry={refresh} />}
        {relayStatusError && <Text style={styles.inlineError}>{relayStatusError}</Text>}
        {metricsError && <Text style={styles.inlineError}>{metricsError}</Text>}

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Relay</Text>
          {relayHealth ? (
            <>
              <Text style={styles.row}>
                Connected: {relayHealth.relay.connected ? 'yes' : 'no'}
                {relayHealth.relay.stale ? ' (stale)' : ''}
              </Text>
              <Text style={styles.row}>
                Active: {relayHealth.relay.active ? 'yes' : 'no'}
              </Text>
              <Text style={styles.row}>
                Reconnect attempts: {relayHealth.relay.reconnectAttempts}
              </Text>
              <Text style={styles.row}>
                Active sessions: {relayHealth.relay.activeSessions}
              </Text>
              <Text style={styles.row}>
                Last disconnect: {relayHealth.relay.lastDisconnectTime ?? '—'}
              </Text>
              {relayHealth.relay.lastConnectError && (
                <Text style={styles.errorText}>
                  Last error: {relayHealth.relay.lastConnectError}
                </Text>
              )}
              <Text style={styles.row}>
                Hub heartbeat: {relayHealth.hub.lastSuccessfulHeartbeat ?? '—'}
                {relayHealth.hub.stale ? ' (stale)' : ''}
              </Text>
              <Text style={styles.row}>
                Hub latency: {formatLatency(relayHealth.hub.lastLatencyMs)}
              </Text>
              <Text style={styles.row}>
                Enrollment: {relayHealth.hub.isEnrolled ? 'enrolled' : 'not enrolled'}
                {relayHealth.hub.consecutiveFailures > 0
                  ? ` · ${relayHealth.hub.consecutiveFailures} failed heartbeats`
                  : ''}
              </Text>
            </>
          ) : (
            <Text style={styles.muted}>No relay snapshot loaded.</Text>
          )}
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Network</Text>
          {networkHealth ? (
            <>
              <Text
                style={[
                  styles.row,
                  { color: TONE_COLORS[networkStatusTone(networkHealth.status)] },
                ]}
              >
                Status: {networkHealth.status}
              </Text>
              <Text style={styles.row}>
                Latency: {formatLatency(networkHealth.latencyMs)}
              </Text>
              <Text style={styles.row}>Measured: {networkHealth.measuredAt}</Text>
              {networkHealth.error && (
                <Text style={styles.errorText}>{networkHealth.error}</Text>
              )}
            </>
          ) : (
            <Text style={styles.muted}>No network measurement loaded.</Text>
          )}
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Metrics (last 60s)</Text>
          {metricsSnapshot ? (
            <>
              <Text style={styles.row}>
                In {formatThroughput(metricsSnapshot.bytes_in_per_sec)} · Out{' '}
                {formatThroughput(metricsSnapshot.bytes_out_per_sec)}
              </Text>
              <Text style={styles.row}>
                {metricsSnapshot.requests_per_sec.toFixed(1)} req/s ·{' '}
                {metricsSnapshot.active_connections} connections
              </Text>
              <Text style={styles.row}>
                Errors: {formatErrorRate(metricsSnapshot.error_rate)} · p50{' '}
                {metricsSnapshot.p50_ms}ms · p95 {metricsSnapshot.p95_ms}ms · p99{' '}
                {metricsSnapshot.p99_ms}ms
              </Text>
            </>
          ) : (
            <Text style={styles.muted}>No metrics snapshot loaded.</Text>
          )}
          {metricsRoutes.length > 0 && (
            <View style={styles.routes}>
              <Text style={styles.subTitle}>Top routes</Text>
              {metricsRoutes.slice(0, 5).map((route) => (
                <Text key={`${route.method} ${route.route}`} style={styles.row}>
                  {route.method} {route.route} · {route.request_count} req ·{' '}
                  {route.error_count} err · {route.avg_ms}ms avg
                </Text>
              ))}
            </View>
          )}
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Relay control</Text>
          {relayStatus && (
            <Text style={styles.row}>
              {relayStatus.disabled ? 'Disabled by setting' : 'Enabled'} ·{' '}
              {relayStatus.connected ? 'connected' : 'not connected'} ·{' '}
              {relayStatus.active ? 'active' : 'idle'}
            </Text>
          )}
          <View style={styles.buttonRow}>
            <TouchableOpacity
              style={styles.button}
              disabled={busy}
              onPress={() =>
                withBusy(() => enableRelay(), () => {
                  setPingMessage(null);
                })
              }
            >
              <Text style={styles.buttonText}>Enable</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.button}
              disabled={busy}
              onPress={() =>
                withBusy(() => disableRelay(), () => {
                  setPingMessage(null);
                })
              }
            >
              <Text style={styles.buttonText}>Disable</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.button}
              disabled={busy}
              onPress={() =>
                withBusy(
                  () => pingRelay(),
                  (result) => {
                    const ping = result as { latencyMs: number | null };
                    setPingMessage(`Ping ok · ${formatLatency(ping.latencyMs)}`);
                  }
                )
              }
            >
              <Text style={styles.buttonText}>Ping</Text>
            </TouchableOpacity>
          </View>
          {pingMessage && <Text style={styles.row}>{pingMessage}</Text>}
          <Text style={styles.muted}>
            Toggling takes effect on the next server reload.
          </Text>
        </View>
      </ScrollView>
    </SafeContainer>
  );
};

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  card: {
    margin: 12,
    padding: 12,
    borderRadius: 8,
    backgroundColor: '#12121a',
  },
  cardTitle: { fontSize: 16, fontWeight: '700', marginBottom: 8 },
  subTitle: { fontSize: 14, fontWeight: '600', marginTop: 8, marginBottom: 4 },
  row: { fontSize: 13, marginVertical: 2 },
  muted: { color: '#8a8a99', fontSize: 12 },
  errorText: { color: '#ef5350', fontSize: 12, marginTop: 4 },
  inlineError: { color: '#ef5350', fontSize: 12, marginHorizontal: 12, marginTop: 8 },
  routes: { marginTop: 4 },
  buttonRow: { flexDirection: 'row', marginTop: 8, gap: 8 },
  button: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 6,
    backgroundColor: '#2b2b3d',
  },
  buttonText: { fontSize: 13, fontWeight: '600' },
});

export default AdminHealthScreen;
