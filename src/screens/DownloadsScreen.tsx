/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/DownloadsScreen.tsx
import React, { useEffect, useCallback, useMemo } from 'react';
import { View, FlatList, StyleSheet, Text, TouchableOpacity, Alert } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { SafeContainer } from '../components/layout';
import { EmptyState } from '../components/ui/EmptyState';
import { downloadService } from '../services/DownloadService';
import { batchProgressSummary } from '../services/batchProgress';
import { useDownloadStore, DownloadTask, DownloadStatus } from '../store/downloadStore';
import { formatFileSize } from '../utils/formatters';
import { mediaTypeLabel } from '../utils/mediaType';
import type { RootStackParamList } from '../types/navigation';

// S-mui-023 (mobile-ui-028): the status→rank table used to be rebuilt INSIDE
// the sort comparator — one fresh object literal per comparison. Its only
// honest home is module scope, next to the comparator that reads it.
const STATUS_ORDER: Record<DownloadStatus, number> = {
  downloading: 0,
  queued: 1,
  paused: 2,
  failed: 3,
  completed: 4,
  cancelled: 5,
};

const compareTasks = (a: DownloadTask, b: DownloadTask): number => {
  const diff = STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
  if (diff !== 0) {
    return diff;
  }
  return b.createdAt - a.createdAt;
};

// S-mui-023 (mobile-ui-028): a module-scope keyExtractor — an inline arrow
// hands FlatList a brand-new function identity every render.
const taskKey = (item: DownloadTask): string => item.id;

function getStatusColor(status: DownloadStatus): string {
  switch (status) {
    case 'downloading': return '#0066cc';
    case 'queued': return '#888';
    case 'paused': return '#ffc107';
    case 'completed': return '#28a745';
    case 'failed': return '#dc3545';
    // mobile-ui-032 (S-mui-003): cancelled is a first-class terminal arm.
    case 'cancelled': return '#888';
    default: return '#888';
  }
}

/**
 * S-ui-26 (phlix-mobile-ui-009): the row's copy is one complete sentence per
 * state, named here. The meta line used to be JSX fragment stitching — a
 * separator bolted onto a conditionally-present year — which a translation
 * layer could never reassemble; the alerts keep their exact rendered text
 * and merely move into whole-sentence templates.
 */
const cancelDownloadBody = (name: string): string =>
  `Cancel downloading “${name}”?`;

const deleteDownloadBody = (name: string, freedBytes: string): string =>
  `Remove “${name}” from downloads? This will free ${freedBytes}.`;

const downloadMetaLine = (task: DownloadTask): string => {
  const parts: string[] = [mediaTypeLabel(task.item.type)];
  if (task.item.year) {
    parts.push(String(task.item.year));
  }
  parts.push(formatFileSize(task.totalBytes));
  return parts.join(' • ');
};

const DownloadItemRow: React.FC<{
  task: DownloadTask;
  onPause: (id: string) => void;
  onResume: (id: string) => void;
  onCancel: (id: string) => void;
  onRetry: (id: string) => void;
  onDelete: (id: string) => void;
  onPlay: (task: DownloadTask) => void;
}> = ({ task, onPause, onResume, onCancel, onRetry, onDelete, onPlay }) => {
  const isDownloading = task.status === 'downloading';
  const isPaused = task.status === 'paused';
  const isCompleted = task.status === 'completed';
  const isFailed = task.status === 'failed';
  const isQueued = task.status === 'queued';
  const isCancelled = task.status === 'cancelled';

  const handleCancel = useCallback(() => {
    Alert.alert('Cancel download', cancelDownloadBody(task.item.name), [
      { text: 'No', style: 'cancel' },
      { text: 'Yes', style: 'destructive', onPress: () => onCancel(task.id) },
    ]);
  }, [task.id, task.item.name, onCancel]);

  const handleDelete = useCallback(() => {
    Alert.alert(
      'Delete download',
      deleteDownloadBody(task.item.name, formatFileSize(task.totalBytes)),
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => onDelete(task.id) },
      ]
    );
  }, [task.id, task.item.name, task.totalBytes, onDelete]);

  // phlix-mobile-ui-008 (review mobile__ui High): a completed download was a
  // DEAD ROW — the whole list rendered every task inside a plain View with no
  // onPress, and the completed row's only action was 🗑 delete, while the
  // screen's own EmptyState copy promised "watch offline". The Player already
  // resolves the local file for a downloaded item (S-ui-18's offline-first
  // loadPlaybackInfo), so navigating to Player with the itemId is the complete
  // cure. A finished row now opens playback from either its info block (the
  // natural tap target) or an explicit ▶ action; the delete button stays a
  // separate nested touchable so tapping 🗑 never starts playback.
  const playAction = isCompleted ? (
    <TouchableOpacity
      style={styles.actionBtn}
      onPress={() => onPlay(task)}
      accessibilityLabel="Play offline download"
    >
      {/* mobile-ui-054 (S-mui-041): the button label carries the meaning;
          the glyph is decoration. */}
      <Text style={styles.actionBtnText} accessibilityRole="presentation">▶️</Text>
    </TouchableOpacity>
  ) : null;

  const infoBlock = (
    <View style={styles.downloadInfo}>
      <Text style={styles.downloadName} numberOfLines={1}>{task.item.name}</Text>
      <Text style={styles.downloadMeta}>{downloadMetaLine(task)}</Text>
      <View style={styles.statusRow}>
        {(isDownloading || isQueued) && (
          <>
            <Text style={styles.progressText}>
              {isQueued ? 'Queued' : `${Math.round(task.progress * 100)}%`}
            </Text>
            <View style={styles.progressBar}>
              <View style={[styles.progressFill, { width: `${task.progress * 100}%`, backgroundColor: getStatusColor(task.status) }]} />
            </View>
          </>
        )}
        {isPaused && (
          <Text style={[styles.statusText, { color: getStatusColor('paused') }]}>
            Paused — {formatFileSize(task.downloadedBytes)} / {formatFileSize(task.totalBytes)}
          </Text>
        )}
        {isCompleted && (
          <Text style={[styles.statusText, { color: getStatusColor('completed') }]}>
            {formatFileSize(task.totalBytes)} — Ready offline
          </Text>
        )}
        {isFailed && (
          <Text
            style={[styles.statusText, { color: getStatusColor('failed') }]}
            accessibilityLiveRegion="polite"
          >
            Failed{task.error ? `: ${task.error}` : ''}
          </Text>
        )}
        {isCancelled && (
          <Text
            style={[styles.statusText, { color: getStatusColor('cancelled') }]}
            accessibilityLiveRegion="polite"
          >
            Cancelled
          </Text>
        )}
      </View>
    </View>
  );

  return (
    <View style={styles.downloadItem}>
      <View style={styles.thumbnail}>
        <Text style={styles.thumbnailText}>🎬</Text>
      </View>
      {isCompleted ? (
        <TouchableOpacity
          style={styles.playRowWrap}
          onPress={() => onPlay(task)}
          accessibilityRole="button"
          accessibilityLabel={`Play ${task.item.name} offline`}
        >
          {infoBlock}
        </TouchableOpacity>
      ) : (
        infoBlock
      )}
      <View style={styles.actions}>
        {isPaused && (
          <TouchableOpacity
            style={styles.actionBtn}
            onPress={() => onResume(task.id)}
            accessibilityLabel="Resume download"
          >
            <Text style={styles.actionBtnText} accessibilityRole="presentation">▶️</Text>
          </TouchableOpacity>
        )}
        {isDownloading && (
          <TouchableOpacity
            style={styles.actionBtn}
            onPress={() => onPause(task.id)}
            accessibilityLabel="Pause download"
          >
            {/* mobile-ui-054 (S-mui-041) r1 (minor): the same condition as
                the ▶️ above — the button carries the label, the glyph is
                decoration. ⏸️/🔄/✕/🗑️ join it. */}
            <Text style={styles.actionBtnText} accessibilityRole="presentation">⏸️</Text>
          </TouchableOpacity>
        )}
        {isFailed && (
          <TouchableOpacity
            style={styles.actionBtn}
            onPress={() => onRetry(task.id)}
            accessibilityLabel="Retry download"
          >
            <Text style={styles.actionBtnText} accessibilityRole="presentation">🔄</Text>
          </TouchableOpacity>
        )}
        {(isQueued || isDownloading || isPaused) && (
          <TouchableOpacity
            style={styles.actionBtn}
            onPress={handleCancel}
            accessibilityLabel="Cancel download"
          >
            <Text style={styles.actionBtnText} accessibilityRole="presentation">✕</Text>
          </TouchableOpacity>
        )}
        {playAction}
        {/* mobile-ui-003 (S-mui-003): the delete remedy. Failed and cancelled
            rows used to be terminal dead ends — a failed row was retry-only
            (the shape retired here) and a cancelled row rendered no status at
            all — so junk the user could not finish with stayed on the list
            forever. 🗑 reuses the same confirm-gated handleDelete the
            completed row already had. */}
        {(isCompleted || isFailed || isCancelled) && (
          <TouchableOpacity
            style={styles.actionBtn}
            onPress={handleDelete}
            accessibilityLabel="Delete download"
          >
            <Text style={styles.actionBtnText} accessibilityRole="presentation">🗑️</Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
};

// S-data-02 (phlix-mobile-data-028): the old header rendered
// `{used} of {used + available}` and a fill bar sized against that total —
// where `available` was a fabricated 10 GiB minus used (no free-space API
// exists in this app). Every figure on that bar except `used` was fiction, so
// the fiction is gone: the header now states only what is honest — the bytes
// this store's rows account for on the device. A capacity bar returns only
// when a real free-space probe lands on the native bridge.
const StorageHeader: React.FC<{ used: number }> = ({ used }) => {
  return (
    <View style={styles.storageHeader}>
      <View style={styles.storageRow}>
        <Text style={styles.storageLabel}>Storage used</Text>
        <Text style={styles.storageValue}>{formatFileSize(used)}</Text>
      </View>
      <Text style={styles.storageCaption}>Held by downloads on this device</Text>
    </View>
  );
};

/**
 * S-monce-025 (finding mobile-once-026): the batch progress summary. One
 * line per "Download all" gesture — "Season 2: 2 of 3 downloaded" — derived
 * from the rows the queue actually holds (see services/batchProgress). A
 * queue with no batch rows renders nothing.
 */
const BatchSummary: React.FC<{ tasks: DownloadTask[] }> = ({ tasks }) => {
  const batches = batchProgressSummary(tasks);
  if (batches.length === 0) {
    return null;
  }
  return (
    <View style={styles.batchSummary} accessibilityRole="summary">
      <Text style={styles.batchSummaryTitle}>Batches</Text>
      {batches.map((b) => (
        <Text key={b.label} style={styles.batchLine}>
          {`${b.label}: ${b.completed} of ${b.total} downloaded`}
        </Text>
      ))}
    </View>
  );
};

const DownloadsScreen: React.FC = () => {
  // phlix-mobile-ui-008: a finished download now opens playback. The screen
  // mounts as a root tab (RootNavigator.tsx:198), so navigating by the root
  // stack's `Player` name is the parent-stack hop react-navigation resolves.
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const tasks = useDownloadStore((state) => state.tasks);
  const totalStorageUsed = useDownloadStore((state) => state.totalStorageUsed);
  // Download actions are driven through `downloadService` (which owns the native
  // bridge + queue), not the store mutators directly — see the handle* callbacks.
  const refreshStorageStats = useDownloadStore((state) => state.refreshStorageStats);
  const loadPersistedTasks = useDownloadStore((state) => state.loadPersistedTasks);

  useEffect(() => {
    loadPersistedTasks();
    refreshStorageStats();
  }, [loadPersistedTasks, refreshStorageStats]);

  // S-mui-023 (mobile-ui-028): the sort used to run (and rebuild its order
  // table) on every render, and the active/other partition beneath it was a
  // no-op reshuffle — STATUS_ORDER already floats downloading+queued to the
  // front, so [...active, ...other] === downloads. One useMemo over the
  // store's tasks map; the redundant split is gone.
  const downloads = useMemo(
    () => Object.values(tasks).sort(compareTasks),
    [tasks],
  );

  const handlePause = useCallback((id: string) => downloadService.pauseDownload(id), []);
  const handleResume = useCallback((id: string) => downloadService.resumeDownload(id), []);
  const handleCancel = useCallback((id: string) => downloadService.cancelDownload(id), []);
  const handleRetry = useCallback((id: string) => downloadService.retryDownload(id), []);
  const handleDelete = useCallback(async (id: string) => { await downloadService.deleteDownload(id); }, []);
  const handlePlay = useCallback(
    (task: DownloadTask) => {
      navigation.navigate('Player', { itemId: task.itemId });
    },
    [navigation],
  );

  const renderItem = useCallback(({ item }: { item: DownloadTask }) => (
    <DownloadItemRow task={item} onPause={handlePause} onResume={handleResume} onCancel={handleCancel} onRetry={handleRetry} onDelete={handleDelete} onPlay={handlePlay} />
  ), [handlePause, handleResume, handleCancel, handleRetry, handleDelete, handlePlay]);

  if (downloads.length === 0) {
    return (
      <SafeContainer>
        <EmptyState
          icon="⬇️"
          title="No downloads"
          // phlix-mobile-ui-008: the old copy promised offline watching the
          // screen could not deliver (completed rows were dead). Finished
          // downloads now play from this tab, so the copy both promises the
          // loop and teaches the gesture.
          message="Download movies and shows — tap a finished download to watch it offline"
        />
      </SafeContainer>
    );
  }

  return (
    <SafeContainer edges={['top']}>
      <FlatList
        data={downloads}
        renderItem={renderItem}
        keyExtractor={taskKey}
        contentContainerStyle={styles.listContent}
        ListHeaderComponent={
          <>
            <StorageHeader used={totalStorageUsed} />
            <BatchSummary tasks={downloads} />
          </>
        }
      />
    </SafeContainer>
  );
};

const styles = StyleSheet.create({
  listContent: { padding: 16 },
  storageHeader: { marginBottom: 16, padding: 12, backgroundColor: '#1a1a2e', borderRadius: 12 },
  storageRow: { flexDirection: 'row', justifyContent: 'space-between' },
  storageLabel: { color: '#888', fontSize: 13 },
  storageValue: { color: '#fff', fontSize: 13, fontWeight: '600' },
  // S-data-02 (phlix-mobile-data-028): the fabricated-capacity bar styles
  // (storageBar/storageFill) went with the fiction they visualised.
  storageCaption: { color: '#888', fontSize: 12, marginTop: 4 }, // CI-sweep-1208: M-MOBILE-45 floor (was 11)
  // S-monce-025 (finding mobile-once-026): the batch progress summary lines.
  batchSummary: { marginBottom: 16, padding: 12, backgroundColor: '#1a1a2e', borderRadius: 12 },
  batchSummaryTitle: { color: '#888', fontSize: 13, fontWeight: '600', marginBottom: 4 },
  batchLine: { color: '#fff', fontSize: 13 },
  downloadItem: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#1a1a2e', borderRadius: 12, padding: 12, marginBottom: 10 },
  thumbnail: { width: 48, height: 64, borderRadius: 6, backgroundColor: '#2d2d44', justifyContent: 'center', alignItems: 'center', marginRight: 12 },
  thumbnailText: { fontSize: 20 },
  downloadInfo: { flex: 1, marginRight: 8 },
  // phlix-mobile-ui-008: flex container for the completed-row play wrapper so
  // the info block keeps the same layout whether or not it is tappable.
  playRowWrap: { flex: 1 },
  downloadName: { color: '#fff', fontSize: 15, fontWeight: '600', marginBottom: 2 },
  downloadMeta: { color: '#888', fontSize: 12, marginBottom: 6 },
  statusRow: { flexDirection: 'row', alignItems: 'center', minHeight: 20 },
  progressBar: { flex: 1, height: 4, backgroundColor: '#3d3d3d', borderRadius: 2, marginLeft: 10 },
  progressFill: { height: '100%', borderRadius: 2 },
  progressText: { color: '#888', fontSize: 12, minWidth: 38 },
  statusText: { fontSize: 12 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  // M-MOBILE-46 (review mobile__gameux): 36pt row actions under the 44pt
  // platform floor, all now carrying screen-reader labels.
  actionBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#2d2d44', justifyContent: 'center', alignItems: 'center' },
  actionBtnText: { fontSize: 16 },
});

export default DownloadsScreen;
