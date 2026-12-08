/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/admin/AdminTasksScreen.tsx
//
// Admin parity slice (S-mobile-once-37): the maintenance task catalogue with
// one-tap quick actions plus the recent-jobs list — the mobile counterpart of
// the web portal's Tasks view. The five task names are server-owned
// (`MaintenanceTask::ALL`); this screen renders whatever the catalogue
// endpoint returns and dispatches by task name, never hardcoding parameters.
// Destructive tasks confirm first; `dedupe-paths` runs its PREVIEW arm (the
// server's default) — deleting duplicates stays a deliberate web-portal act.
import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  Alert,
  RefreshControl,
} from 'react-native';
import { SafeContainer } from '../../components/layout';
import { LoadingSpinner, ErrorView, EmptyState } from '../../components/ui';
import { useAuthStore } from '../../stores/useAuthStore';
import { useAdminStore } from '../../stores/useAdminStore';
import { apiErrorMessage } from '../../api/client';
import type {
  MaintenanceActionResult,
  MaintenanceTaskEntry,
} from '../../types/admin';
import {
  isMaintenanceJobActive,
  maintenanceJobBadge,
  maintenanceModeLabel,
} from './adminScreenHelpers';

const AdminTasksScreen: React.FC = () => {
  const user = useAuthStore((state) => state.user);
  const isAdmin = !!user?.is_admin;

  const maintenanceTasks = useAdminStore((state) => state.maintenanceTasks);
  const maintenanceJobs = useAdminStore((state) => state.maintenanceJobs);
  const maintenanceLoading = useAdminStore((state) => state.maintenanceLoading);
  const maintenanceError = useAdminStore((state) => state.maintenanceError);
  const loadMaintenanceTasks = useAdminStore((state) => state.loadMaintenanceTasks);
  const loadMaintenanceJobs = useAdminStore((state) => state.loadMaintenanceJobs);
  const runStorageSnapshot = useAdminStore((state) => state.runStorageSnapshot);
  const runReapScanJobs = useAdminStore((state) => state.runReapScanJobs);
  const runReapTranscodeJobs = useAdminStore((state) => state.runReapTranscodeJobs);
  const runCleanupOrphanedStats = useAdminStore((state) => state.runCleanupOrphanedStats);
  const runDedupePaths = useAdminStore((state) => state.runDedupePaths);

  const [lastResult, setLastResult] = useState<string | null>(null);

  const refresh = useCallback(() => {
    if (isAdmin) {
      loadMaintenanceTasks();
      loadMaintenanceJobs();
    }
  }, [isAdmin, loadMaintenanceTasks, loadMaintenanceJobs]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const describe = useCallback((result: MaintenanceActionResult): string => {
    if (result.mode === 'queued') {
      return result.created
        ? `Queued ${result.task}.`
        : `${result.task} was already pending.`;
    }
    return `${result.task} finished.`;
  }, []);

  // Dispatch table keyed by the server's task vocabulary. A catalogue entry
  // without a handler here is surfaced, not silently ignorable — the button
  // stays disabled rather than hitting an unrelated endpoint.
  const handlers: Record<
    string,
    () => Promise<MaintenanceActionResult>
  > = {
    'storage-snapshot': runStorageSnapshot,
    'reap-scan-jobs': () => runReapScanJobs(),
    'reap-transcode-jobs': () => runReapTranscodeJobs(),
    'cleanup-orphaned-stats': () => runCleanupOrphanedStats(),
    'dedupe-paths': () => runDedupePaths({ apply: false }),
  };

  const runTask = useCallback(
    (entry: MaintenanceTaskEntry) => {
      const handler = handlers[entry.task];
      if (!handler) {
        Alert.alert('Unsupported on mobile', `${entry.task} has no mobile action yet.`);
        return;
      }
      const fire = async () => {
        try {
          const result = await handler();
          setLastResult(describe(result));
        } catch (error) {
          Alert.alert(
            'Task failed',
            apiErrorMessage(error, `Failed to run ${entry.task}`)
          );
        }
      };
      if (entry.destructive) {
        Alert.alert(
          entry.label,
          `${entry.description}\n\nThis deletes or rewrites data. Run it?`,
          [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Run', style: 'destructive', onPress: fire },
          ]
        );
        return;
      }
      fire();
    },
    // handlers rebuilt per render on purpose (store refs are stable; this
    // avoids a stale-closure lint farm — every entry reads fresh state).
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [runStorageSnapshot, runReapScanJobs, runReapTranscodeJobs, runCleanupOrphanedStats, runDedupePaths, describe]
  );

  const renderTask = useCallback(
    ({ item }: { item: MaintenanceTaskEntry }) => (
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <Text style={styles.cardTitle}>{item.label}</Text>
          {item.destructive && <Text style={styles.destructiveTag}>destructive</Text>}
        </View>
        <Text style={styles.muted}>{item.description}</Text>
        <View style={styles.cardFooter}>
          <Text style={styles.muted}>{maintenanceModeLabel(item.mode)}</Text>
          <TouchableOpacity
            style={styles.runButton}
            onPress={() => runTask(item)}
          >
            <Text style={styles.runButtonText}>Run</Text>
          </TouchableOpacity>
        </View>
      </View>
    ),
    [runTask]
  );

  if (!isAdmin) {
    return (
      <SafeContainer>
        <ErrorView message="Administrator access is required to run maintenance tasks." />
      </SafeContainer>
    );
  }

  return (
    <SafeContainer>
      {lastResult && <Text style={styles.inlineOk}>{lastResult}</Text>}
      {maintenanceError && (
        <Text style={styles.inlineError}>{maintenanceError}</Text>
      )}

      <Text style={styles.sectionTitle}>Tasks</Text>
      {maintenanceLoading && maintenanceTasks.length === 0 ? (
        <LoadingSpinner fullScreen />
      ) : null}

      <FlatList
        data={maintenanceTasks}
        keyExtractor={(item) => item.task}
        renderItem={renderTask}
        ListEmptyComponent={
          !maintenanceLoading ? (
            <EmptyState
              icon="🧰"
              title="No maintenance tasks"
              message="The server returned an empty catalogue."
            />
          ) : undefined
        }
        refreshControl={
          <RefreshControl refreshing={maintenanceLoading} onRefresh={refresh} />
        }
      />

      <Text style={styles.sectionTitle}>Recent jobs</Text>
      {maintenanceJobs.length === 0 ? (
        <Text style={styles.mutedCenter}>No queued or completed runs yet.</Text>
      ) : (
        maintenanceJobs.map((job) => (
          <View key={job.id} style={styles.jobRow}>
            <Text style={styles.jobText}>
              {job.task} · {maintenanceJobBadge(job.status)}
              {isMaintenanceJobActive(job.status) ? ' (in progress)' : ''}
            </Text>
            <Text style={styles.muted}>{job.queued_at ?? '—'}</Text>
          </View>
        ))
      )}
    </SafeContainer>
  );
};

const styles = StyleSheet.create({
  sectionTitle: { fontSize: 16, fontWeight: '700', marginHorizontal: 12, marginTop: 12 },
  inlineOk: { color: '#66bb6a', fontSize: 12, marginHorizontal: 12, marginTop: 8 },
  inlineError: { color: '#ef5350', fontSize: 12, marginHorizontal: 12, marginTop: 8 },
  card: {
    marginHorizontal: 12,
    marginVertical: 5,
    padding: 12,
    borderRadius: 8,
    backgroundColor: '#12121a',
  },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardTitle: { fontSize: 15, fontWeight: '600', flexShrink: 1 },
  destructiveTag: { color: '#ef5350', fontSize: 12, fontWeight: '700' }, // CI-sweep-1208: M-MOBILE-45 floor (was 11)
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 8,
  },
  runButton: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 6,
    backgroundColor: '#2b2b3d',
  },
  runButtonText: { fontSize: 13, fontWeight: '600' },
  muted: { color: '#8a8a99', fontSize: 12, marginTop: 4 },
  mutedCenter: { color: '#8a8a99', fontSize: 12, marginHorizontal: 12, marginBottom: 12 },
  jobRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginHorizontal: 12,
    marginVertical: 3,
  },
  jobText: { fontSize: 13 },
});

export default AdminTasksScreen;
