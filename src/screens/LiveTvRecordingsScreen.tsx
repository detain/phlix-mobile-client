/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/LiveTvRecordingsScreen.tsx
import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  SectionList,
  TouchableOpacity,
  RefreshControl,
  Alert,
  Modal,
  ScrollView,
} from 'react-native';
import CloseGlyph from '../components/ui/CloseGlyph'; // MW-103
import { SafeContainer } from '../components/layout';
import { LoadingSpinner, ErrorView, EmptyState } from '../components/ui';
import { useAuthStore } from '../stores/useAuthStore';
import { useLiveTvStore } from '../stores/useLiveTvStore';
import { useFocusRefetch } from '../utils/useFocusRefetch';
import {
  formatProgramTime,
  programIsLive,
  type Program,
  type Recording,
  type RecordingStatus,
} from '../types/livetv';
import { apiErrorMessage } from '../api/client'; // S-ui-03 (phlix-mobile-ui-003): single error door
import { t } from '../i18n'; // S-mui-011 (phlix-mobile-ui-012/013): catalog-backed copy

// M-MOBILE-82: section payload carries its own empty-state copy so the
// footer renderer stays data-driven (see the SectionList note below).
type SectionData = {
  title: string;
  emptyHint: string;
  data: readonly Recording[];
};

const statusLabel = (status: RecordingStatus): string => {
  switch (status) {
    case 'pending':
      return 'Scheduled';
    case 'recording':
      return 'Recording';
    case 'completed':
      return 'Completed';
    case 'failed':
      return 'Failed';
    default:
      return status;
  }
};

const LiveTvRecordingsScreen: React.FC = () => {
  const isAdmin = useAuthStore((s) => s.user?.is_admin ?? false);

  const recordings = useLiveTvStore((s) => s.recordings);
  const upcoming = useLiveTvStore((s) => s.upcoming);
  const seriesRules = useLiveTvStore((s) => s.seriesRules);
  const recordingsLoading = useLiveTvStore((s) => s.recordingsLoading);
  const recordingsError = useLiveTvStore((s) => s.recordingsError);
  const notConfigured = useLiveTvStore((s) => s.notConfigured);
  const guide = useLiveTvStore((s) => s.guide);

  const loadRecordings = useLiveTvStore((s) => s.loadRecordings);
  const loadUpcoming = useLiveTvStore((s) => s.loadUpcoming);
  const loadSeriesRules = useLiveTvStore((s) => s.loadSeriesRules);
  const loadGuide = useLiveTvStore((s) => s.loadGuide);
  const createRecording = useLiveTvStore((s) => s.createRecording);
  const deleteRecording = useLiveTvStore((s) => s.deleteRecording);

  const [showCreate, setShowCreate] = useState(false);
  const [creatingId, setCreatingId] = useState<string | null>(null);

  const refreshAll = useCallback(() => {
    // eslint-disable-next-line no-void -- loaders own their errors
    void loadRecordings();
    // eslint-disable-next-line no-void
    void loadUpcoming();
    // eslint-disable-next-line no-void
    void loadSeriesRules();
  }, [loadRecordings, loadUpcoming, loadSeriesRules]);

  useEffect(() => {
    if (isAdmin) {
      refreshAll();
    }
  }, [isAdmin, refreshAll]);

  // M-MOBILE-17: a recording completes on the SERVER while this screen sits
  // backgrounded; re-focus re-runs the same composite refresh the manual
  // path uses (admin view only, mirroring the mount effect).
  useFocusRefetch(() => {
    if (isAdmin) {
      refreshAll();
    }
  });

  const openCreate = useCallback(() => {
    // Pull the upcoming-week guide so the picker has programs to choose from.
    // eslint-disable-next-line no-void -- loader owns its errors
    void loadGuide();
    setShowCreate(true);
  }, [loadGuide]);

  const handleCreateFromProgram = useCallback(
    async (program: Program) => {
      setCreatingId(program.id);
      try {
        await createRecording({
          channel_id: program.channel_id,
          title: program.title,
          start_time: program.start_time,
          end_time: program.end_time,
          program_id: program.id,
        });
        setShowCreate(false);
        Alert.alert('Scheduled', t('livetv.recordings.scheduled_body', { title: program.title }));
      } catch (err) {
        Alert.alert(t('livetv.recordings.create_failed_title'), apiErrorMessage(err, t('livetv.recordings.create_failed_body')));
      } finally {
        setCreatingId(null);
      }
    },
    [createRecording]
  );

  const handleDelete = useCallback(
    (recording: Recording) => {
      Alert.alert(
        t('livetv.recordings.delete_title'),
        t('livetv.recordings.delete_body', { title: recording.title }),
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Delete',
            style: 'destructive',
            onPress: () => {
              deleteRecording(recording.id).catch((err) => {
                Alert.alert(t('livetv.recordings.delete_failed_title'), apiErrorMessage(err, t('livetv.recordings.delete_failed_body')));
              });
            },
          },
        ]
      );
    },
    [deleteRecording]
  );

  // ── Gating + states ──
  if (!isAdmin) {
    return (
      <SafeContainer edges={['top']}>
        <EmptyState
          icon="🔒"
          title={t('admin.access_required_title')}
          message={t('admin.access_required_dvr_body')}
        />
      </SafeContainer>
    );
  }

  if (notConfigured) {
    return (
      <SafeContainer edges={['top']}>
        <EmptyState
          icon="📺"
          title={t('errors.server_livetv_not_configured_title')}
          message={t('errors.server_livetv_not_configured_body')}
        />
      </SafeContainer>
    );
  }

  if (recordingsLoading && recordings.length === 0 && upcoming.length === 0) {
    return (
      <SafeContainer edges={['top']}>
        <LoadingSpinner fullScreen />
      </SafeContainer>
    );
  }

  if (recordingsError && recordings.length === 0 && upcoming.length === 0) {
    return (
      <SafeContainer edges={['top']}>
        <ErrorView message={recordingsError} onRetry={refreshAll} />
      </SafeContainer>
    );
  }

  const nowSecs = Math.floor(Date.now() / 1000);
  const guidePrograms = guide.filter((p) => p.end_time > nowSecs);

  const renderRecording = (recording: Recording) => (
    <View key={recording.id} style={styles.recordingCard}>
      <View style={styles.recordingBody}>
        <Text style={styles.recordingTitle} numberOfLines={1}>
          {recording.title}
        </Text>
        <Text style={styles.recordingMeta}>
          {statusLabel(recording.status)} ·{' '}
          {formatProgramTime({
            id: recording.id,
            channel_id: recording.channel_id,
            title: recording.title,
            start_time: recording.start_time,
            end_time: recording.end_time,
          })}
        </Text>
      </View>
      <TouchableOpacity style={styles.deleteButton} onPress={() => handleDelete(recording)}>
        <Text style={styles.deleteButtonText}>Delete</Text>
      </TouchableOpacity>
    </View>
  );

  // M-MOBILE-82 (review mobile__crossfe Minor 18): this used to be a
  // `<FlatList data={[]} renderItem={() => null}>` with EVERY row crammed
  // into ListHeaderComponent — zero windowing as schedules grow, and props
  // that mislead. The two recording rails are now real SectionList sections
  // keyed on item.id; the (small, admin-managed) series-rules block rides a
  // static footer.
  return (
    <SafeContainer edges={['top']}>
      <SectionList<Recording, SectionData>
        sections={[
          { title: 'Upcoming', data: upcoming, emptyHint: t('livetv.recordings.upcoming_empty_hint') },
          { title: t('livetv.recordings.section_all'), data: recordings, emptyHint: t('livetv.recordings.recordings_empty_hint') },
        ]}
        renderItem={({ item }) => renderRecording(item)}
        renderSectionHeader={({ section }) => (
          <Text style={styles.sectionTitle} accessibilityRole="header">{section.title}</Text>
        )}
        renderSectionFooter={({ section }) =>
          section.data.length === 0 ? (
            <Text style={styles.emptyHint}>{section.emptyHint}</Text>
          ) : null
        }
        keyExtractor={(item) => item.id}
        refreshControl={
          <RefreshControl
            refreshing={recordingsLoading}
            onRefresh={refreshAll}
            tintColor="#0066cc"
          />
        }
        ListHeaderComponent={
          <View style={styles.header}>
            <Text style={styles.headerTitle}>Recordings</Text>
            <TouchableOpacity style={styles.createButton} onPress={openCreate}>
              {/* mobile-ui-054 (S-mui-041): the leading + read as "plus"
                  before the label; it is decoration, so it rides outside the
                  announcement. */}
              <Text style={styles.createButtonText} accessibilityRole="presentation">+ </Text>
              <Text style={styles.createButtonText}>Schedule</Text>
            </TouchableOpacity>
          </View>
        }
        ListFooterComponent={
          <View>
            {/* Series rules (list-only) */}
            <Text style={styles.sectionTitle} accessibilityRole="header">{t('livetv.recordings.series_rules_header')}</Text>
            {seriesRules.length === 0 ? (
              <Text style={styles.emptyHint}>{t('livetv.recordings.no_series_rules')}</Text>
            ) : (
              seriesRules.map((rule) => (
                <View key={rule.id} style={styles.ruleRow}>
                  <Text style={styles.ruleTitle} numberOfLines={1}>
                    {rule.title}
                  </Text>
                  <Text style={styles.ruleMeta}>
                    {rule.enabled === false ? 'Disabled' : 'Active'}
                  </Text>
                </View>
              ))
            )}
          </View>
        }
      />

      {/* Create-from-program modal */}
      <Modal
        visible={showCreate}
        animationType="slide"
        transparent
        onRequestClose={() => setShowCreate(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{t('livetv.recordings.modal_title')}</Text>
              <CloseGlyph onPress={() => setShowCreate(false)} accessibilityLabel={t('livetv.recordings.close_modal_label')} />
            </View>
            <Text style={styles.modalHint}>
              {t('livetv.recordings.modal_hint')}
            </Text>
            <ScrollView style={styles.programScroll}>
              {guidePrograms.length === 0 ? (
                <Text style={styles.emptyHint}>
                  {t('livetv.recordings.no_programs_hint')}
                </Text>
              ) : (
                guidePrograms.map((program) => {
                  const live = programIsLive(program, nowSecs);
                  return (
                    <TouchableOpacity
                      key={program.id}
                      style={styles.programPick}
                      onPress={() => handleCreateFromProgram(program)}
                      disabled={creatingId === program.id}
                    >
                      <Text style={styles.programPickTitle} numberOfLines={1}>
                        {program.title}
                        {live ? t('livetv.recordings.live_suffix') : ''}
                      </Text>
                      <Text style={styles.programPickTime}>
                        {creatingId === program.id
                          ? 'Scheduling…'
                          : formatProgramTime(program)}
                      </Text>
                    </TouchableOpacity>
                  );
                })
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </SafeContainer>
  );
};

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 8,
  },
  headerTitle: {
    color: '#fff',
    fontSize: 26,
    fontWeight: '700',
  },
  createButton: {
    backgroundColor: '#0066cc',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    // S-mui-041 r1 (major): the + Schedule button holds two SIBLING Texts
    // (the presentation-marked + and the word). RN's default flex direction
    // is column, so without this the + and "Schedule" stacked on two lines —
    // a layout regression jest cannot see (no layout engine).
    flexDirection: 'row',
    alignItems: 'center',
  },
  createButtonText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },
  sectionTitle: {
    color: '#888',
    fontSize: 13,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    paddingHorizontal: 20,
    marginTop: 20,
    marginBottom: 8,
  },
  emptyHint: {
    color: '#888',
    fontSize: 14,
    paddingHorizontal: 20,
    paddingVertical: 6,
  },
  recordingCard: {
    backgroundColor: '#1a1a2e',
    borderRadius: 12,
    marginHorizontal: 20,
    marginBottom: 10,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
  },
  recordingBody: {
    flex: 1,
    marginRight: 8,
  },
  recordingTitle: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  recordingMeta: {
    color: '#888',
    fontSize: 13,
    marginTop: 4,
  },
  deleteButton: {
    backgroundColor: '#5a1a1a',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
  },
  deleteButtonText: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '600',
  },
  ruleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#1a1a2e',
    borderRadius: 12,
    marginHorizontal: 20,
    marginBottom: 10,
    padding: 14,
  },
  ruleTitle: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '500',
    flex: 1,
    marginRight: 8,
  },
  ruleMeta: {
    color: '#888',
    fontSize: 13,
  },
  modalOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.7)',
  },
  modalCard: {
    backgroundColor: '#1a1a2e',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 20,
    maxHeight: '75%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  modalTitle: {
    color: '#fff',
    fontSize: 20,
    fontWeight: '700',
  },
  modalHint: {
    color: '#888',
    fontSize: 14,
    marginTop: 6,
    marginBottom: 12,
  },
  programScroll: {
    maxHeight: 380,
  },
  programPick: {
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#2d2d44',
  },
  programPickTitle: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '500',
  },
  programPickTime: {
    color: '#0066cc',
    fontSize: 13,
    marginTop: 4,
  },
});

export default LiveTvRecordingsScreen;
