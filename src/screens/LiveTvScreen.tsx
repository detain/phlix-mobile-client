/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/LiveTvScreen.tsx
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  RefreshControl,
  Alert,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { SafeContainer } from '../components/layout';
import { LoadingSpinner, ErrorView, EmptyState } from '../components/ui';
import { useAuthStore } from '../stores/useAuthStore';
import { useLiveTvStore } from '../stores/useLiveTvStore';
import { useFocusRefetch } from '../utils/useFocusRefetch';
import { useAppActiveInterval } from '../utils/useAppActiveInterval';
import {
  channelTypeLabel,
  currentProgram,
  formatProgramTime,
  type Channel,
  type Program,
} from '../types/livetv';
import type { RootStackParamList } from '../types/navigation';
import { apiErrorMessage } from '../api/client'; // S-ui-03 (phlix-mobile-ui-003): single error door
import { t } from '../i18n'; // S-mui-011 (phlix-mobile-ui-012/013): catalog-backed copy

type LiveTvNavProp = NativeStackNavigationProp<RootStackParamList, 'LiveTv'>;

// S-ui-30 (phlix-mobile-ui-050): the 'now' anchor used to be recomputed at
// RENDER time only — a resident guide froze its 'Now:' labels until some
// unrelated data mutation re-rendered the screen. A 45s ticker owns the clock
// so the live edge advances on its own (the finding's 30-60s window).
// S-mui-018 (phlix-mobile-ui-020): exported — the ticker test asserts the
// seam's period against this constant and advances by whole ticks, so
// retuning the window moves the test world with it.
export const NOW_TICK_MS = 45_000;

const LiveTvScreen: React.FC = () => {
  const navigation = useNavigation<LiveTvNavProp>();
  const isAdmin = useAuthStore((s) => s.user?.is_admin ?? false);

  const channels = useLiveTvStore((s) => s.channels);
  const channelsLoading = useLiveTvStore((s) => s.channelsLoading);
  const channelsError = useLiveTvStore((s) => s.channelsError);
  const notConfigured = useLiveTvStore((s) => s.notConfigured);

  const guide = useLiveTvStore((s) => s.guide);
  const guideChannelId = useLiveTvStore((s) => s.guideChannelId);
  const guideLoading = useLiveTvStore((s) => s.guideLoading);

  const loadChannels = useLiveTvStore((s) => s.loadChannels);
  const loadGuide = useLiveTvStore((s) => s.loadGuide);
  const refreshGuide = useLiveTvStore((s) => s.refreshGuide);
  const getChannelStreamUrl = useLiveTvStore((s) => s.getChannelStreamUrl);

  // Which channel's EPG is expanded (null = none).
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [refreshingGuide, setRefreshingGuide] = useState(false);

  // S-ui-30 (phlix-mobile-ui-050): the clock is STATE owned by the ticker
  // below — the live edge must advance on its own while the screen sits open,
  // not wait for an unrelated data mutation to re-render it.
  const [nowSecs, setNowSecs] = useState(() => Math.floor(Date.now() / 1000));

  useEffect(() => {
    if (isAdmin) {
      // eslint-disable-next-line no-void -- fire-and-forget; loader owns its errors
      void loadChannels();
      // Pull the full upcoming-week guide once so "now playing" labels populate.
      // eslint-disable-next-line no-void
      void loadGuide();
    }
  }, [isAdmin, loadChannels, loadGuide]);

  // S-ui-30 (phlix-mobile-ui-050): own the 'now' clock so a resident guide's
  // live edge advances between data mutations.
  // S-mui-022 (phlix-mobile-ui-026): the tick runs through the AppState-aware
  // seam (same idiom as the sleep-timer countdown, S-ui-41) instead of a bare
  // setInterval, so backgrounding tears the 45 s wakes down — no timer ticks
  // and no invisible re-renders while the screen sits popped.
  useAppActiveInterval(
    () => setNowSecs(Math.floor(Date.now() / 1000)),
    NOW_TICK_MS,
    true
  );

  const handleRefreshChannels = useCallback(() => {
    // eslint-disable-next-line no-void -- fire-and-forget; loader owns its errors
    void loadChannels();
    // eslint-disable-next-line no-void
    void loadGuide();
  }, [loadChannels, loadGuide]);

  // M-MOBILE-17: channel lineup + EPG are server-side config; re-focus
  // re-pulls them through the SAME manual-refresh path (admin view only,
  // mirroring the mount effect).
  useFocusRefetch(() => {
    if (isAdmin) {
      handleRefreshChannels();
    }
  });

  const handleRefreshGuide = useCallback(async () => {
    setRefreshingGuide(true);
    try {
      await refreshGuide();
    } catch (err) {
      Alert.alert(t('livetv.refresh_failed_title'), apiErrorMessage(err, t('livetv.refresh_failed_body')));
    } finally {
      setRefreshingGuide(false);
    }
  }, [refreshGuide]);

  const handlePlay = useCallback(
    async (channel: Channel) => {
      setResolvingId(channel.id);
      try {
        const url = await getChannelStreamUrl(channel.id);
        navigation.navigate('Player', {
          itemId: `livetv:${channel.id}`,
          streamUrl: url,
          liveTitle: channel.name,
        });
      } catch (err) {
        Alert.alert(t('livetv.playback_failed_title'), apiErrorMessage(err, t('livetv.playback_failed_body')));
      } finally {
        setResolvingId(null);
      }
    },
    [getChannelStreamUrl, navigation]
  );

  const handleToggleGuide = useCallback(
    (channel: Channel) => {
      if (expandedId === channel.id) {
        setExpandedId(null);
        return;
      }
      setExpandedId(channel.id);
      // eslint-disable-next-line no-void -- loader owns its errors
      void loadGuide({ channelId: channel.id });
    },
    [expandedId, loadGuide]
  );

  // S-ui-30 (phlix-mobile-ui-037): per-cell `guide.filter(...)` re-walked the
  // WHOLE guide for every visible row on every render — O(channels ×
  // programs) per frame with a week of EPG loaded. Pre-group once per guide
  // change; the now-ticker reads the SAME buckets without re-walking.
  const programsByChannel = useMemo(() => {
    const map = new Map<string, Program[]>();
    for (const program of guide) {
      const bucket = map.get(program.channel_id);
      if (bucket) {
        bucket.push(program);
      } else {
        map.set(program.channel_id, [program]);
      }
    }
    return map;
  }, [guide]);

  // ── Gating + states ──
  if (!isAdmin) {
    return (
      <SafeContainer edges={['top']}>
        <EmptyState
          icon="🔒"
          title={t('admin.access_required_title')}
          message={t('admin.access_required_livetv_body')}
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

  if (channelsLoading && channels.length === 0) {
    return (
      <SafeContainer edges={['top']}>
        <LoadingSpinner fullScreen />
      </SafeContainer>
    );
  }

  if (channelsError && channels.length === 0) {
    return (
      <SafeContainer edges={['top']}>
        <ErrorView message={channelsError} onRetry={handleRefreshChannels} />
      </SafeContainer>
    );
  }

  const renderProgram = (program: Program) => (
    <View key={program.id} style={styles.programRow}>
      <Text style={styles.programTime}>{formatProgramTime(program)}</Text>
      <View style={styles.programBody}>
        <Text style={styles.programTitle} numberOfLines={1}>
          {program.title}
        </Text>
        {program.description ? (
          <Text style={styles.programDesc} numberOfLines={2}>
            {program.description}
          </Text>
        ) : null}
      </View>
    </View>
  );

  const renderChannel = ({ item }: { item: Channel }) => {
    const channelPrograms = programsByChannel.get(item.id) ?? [];
    const live = currentProgram(channelPrograms, nowSecs);
    const expanded = expandedId === item.id;
    const isResolving = resolvingId === item.id;
    return (
      <View style={styles.channelCard}>
        <TouchableOpacity
          style={styles.channelHeader}
          onPress={() => handlePlay(item)}
          disabled={isResolving}
          // S-ui-40 (phlix-mobile-ui-065): the ▶/… glyph used to carry the
          // action's meaning alone. Spoken label follows the CastScreen
          // precedent; visible strings stay byte-identical.
          accessibilityLabel={isResolving ? t('livetv.tuning_label', { name: item.name }) : t('livetv.play_label', { name: item.name })}
        >
          <View style={styles.channelNumberBox}>
            <Text style={styles.channelNumber}>{String(item.number)}</Text>
          </View>
          <View style={styles.channelIdentity}>
            <Text style={styles.channelName} numberOfLines={1}>
              {item.name}
            </Text>
            <Text style={styles.channelNow} numberOfLines={1}>
              {isResolving
                ? t('livetv.tuning')
                : live
                  ? t('livetv.now_playing', { title: live.title })
                  : channelTypeLabel(item.type)}
            </Text>
          </View>
          <Text style={styles.playGlyph}>{isResolving ? '…' : '▶'}</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.guideToggle}
          onPress={() => handleToggleGuide(item)}
        >
          <Text style={styles.guideToggleText}>
            {expanded ? t('livetv.hide_guide') : t('livetv.show_guide')}
          </Text>
        </TouchableOpacity>

        {expanded ? (
          <View style={styles.guideList}>
            {guideLoading && guideChannelId === item.id ? (
              <Text style={styles.guideHint}>{t('livetv.loading_guide')}</Text>
            ) : channelPrograms.length === 0 ? (
              <Text style={styles.guideHint}>{t('livetv.no_guide_data')}</Text>
            ) : (
              channelPrograms.map(renderProgram)
            )}
          </View>
        ) : null}
      </View>
    );
  };

  return (
    <SafeContainer edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>{t('livetv.header_title')}</Text>
        <View style={styles.headerActions}>
          <TouchableOpacity
            style={styles.headerButton}
            onPress={() => navigation.navigate('LiveTvRecordings')}
          >
            <Text style={styles.headerButtonText}>Recordings</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.headerButton}
            onPress={handleRefreshGuide}
            disabled={refreshingGuide}
          >
            <Text style={styles.headerButtonText}>
              {refreshingGuide ? t('livetv.refreshing') : t('livetv.refresh_guide')}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      <FlatList
        data={channels}
        keyExtractor={(item) => item.id}
        renderItem={renderChannel}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl
            refreshing={channelsLoading}
            onRefresh={handleRefreshChannels}
            tintColor="#0066cc"
          />
        }
        ListEmptyComponent={
          <EmptyState
            icon="📺"
            title={t('livetv.no_channels_title')}
            message={t('livetv.no_channels_body')}
          />
        }
      />
    </SafeContainer>
  );
};

const styles = StyleSheet.create({
  header: {
    paddingHorizontal: 20,
    paddingVertical: 16,
  },
  headerTitle: {
    color: '#fff',
    fontSize: 26,
    fontWeight: '700',
  },
  headerActions: {
    flexDirection: 'row',
    marginTop: 12,
    gap: 10,
  },
  headerButton: {
    backgroundColor: '#2d2d44',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
  },
  headerButtonText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },
  listContent: {
    paddingHorizontal: 20,
    paddingBottom: 16,
    flexGrow: 1,
  },
  channelCard: {
    backgroundColor: '#1a1a2e',
    borderRadius: 12,
    marginBottom: 12,
    overflow: 'hidden',
  },
  channelHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
  },
  channelNumberBox: {
    width: 48,
    height: 48,
    borderRadius: 8,
    backgroundColor: '#2d2d44',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  channelNumber: {
    color: '#0066cc',
    fontSize: 16,
    fontWeight: '700',
  },
  channelIdentity: {
    flex: 1,
    marginRight: 8,
  },
  channelName: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  channelNow: {
    color: '#888',
    fontSize: 13,
    marginTop: 4,
  },
  playGlyph: {
    color: '#0066cc',
    fontSize: 18,
    fontWeight: '700',
  },
  guideToggle: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: '#2d2d44',
  },
  guideToggleText: {
    color: '#888',
    fontSize: 13,
    fontWeight: '600',
  },
  guideList: {
    paddingHorizontal: 14,
    paddingBottom: 12,
  },
  guideHint: {
    color: '#888',
    fontSize: 13,
    paddingVertical: 8,
  },
  programRow: {
    flexDirection: 'row',
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: '#23233a',
  },
  programTime: {
    color: '#0066cc',
    fontSize: 13,
    width: 96,
  },
  programBody: {
    flex: 1,
  },
  programTitle: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '500',
  },
  programDesc: {
    color: '#888',
    fontSize: 12,
    marginTop: 2,
  },
});

export default LiveTvScreen;
