/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/components/syncplay/SyncPlayModal.tsx
import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Modal,
  TextInput,
  ScrollView,
  ActivityIndicator,
  Switch,
} from 'react-native';
import CloseGlyph from '../ui/CloseGlyph'; // MW-103
import ModalSheet, { useSheetBottomPad } from '../ui/ModalSheet'; // MW-116, MOB-11
import { syncPlayManager, SyncPlayRoom } from '../../api/SyncPlayManager';
import { useSyncplayStore } from '../../store/syncplayStore';
import { syncPlayService } from '../../syncplay/SyncPlayService';
import { hashGroupPassword } from '../../syncplay/sha256';
import { describeSyncPlayRestError } from '../../syncplay/syncplayErrors';
import { fireHaptic } from '../../utils/haptics';
import { pluralize } from '../../utils/formatters'; // S-mui-013 (phlix-mobile-ui-014): single plural helper
import { t } from '../../i18n'; // S-mui-014 (mobile-ui-015): whole-sentence catalog keys
// MW-123: the StyleSheet in this file reads the token family (see
// src/theme/tokens.ts for the law; the ESLint overrides in .eslintrc.js pin
// this file converted — raw hex here is now an error, not a census entry).
import { colors } from '../../theme/tokens';

interface SyncPlayModalProps {
  visible: boolean;
  onClose: () => void;
  itemId: string;
}

type ModalTab = 'browse' | 'create' | 'join';

const SyncPlayModal: React.FC<SyncPlayModalProps> = ({ visible, onClose, itemId: _itemId }) => {
  const sheetBottomPad = useSheetBottomPad(); // MOB-11
  // _itemId: Reserved for future use (e.g., auto-join based on current media)
  const [activeTab, setActiveTab] = useState<ModalTab>('browse');
  const [publicRooms, setPublicRooms] = useState<SyncPlayRoom[]>([]);
  const [isLoadingRooms, setIsLoadingRooms] = useState(false);
  const [roomName, setRoomName] = useState('');
  const [isPublic, setIsPublic] = useState(true);
  const [password, setPassword] = useState('');
  const [joinRoomId, setJoinRoomId] = useState('');
  const [joinPassword, setJoinPassword] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [isJoining, setIsJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const currentGroup = useSyncplayStore((state) => state.currentGroup);
  const isHost = useSyncplayStore((state) => state.isHost);
  const timeSyncStable = useSyncplayStore((state) => state.timeSyncStable);

  // MW-023 (review mobile__exploiter #3): every load carries a monotonic
  // sequence token. Only the most-recently-STARTED request may write the
  // list, surface an error, or lower the spinner — an older response that
  // lands after a newer one is discarded instead of overwriting fresher
  // rooms (the stale-beats-fresh class the unguarded Refresh exposed).
  const roomsRequestSeq = useRef(0);

  const loadPublicRooms = useCallback(async () => {
    const seq = ++roomsRequestSeq.current;
    setIsLoadingRooms(true);
    setError(null);
    try {
      const rooms = await syncPlayManager.getPublicRooms();
      if (seq !== roomsRequestSeq.current) return;
      setPublicRooms(rooms);
    } catch (err) {
      if (seq !== roomsRequestSeq.current) return;
      // R15-10: user-facing text comes from the error-code catalog, never raw
      // err.message (axios transport prose). The raw error stays in dev logs.
      console.warn('[SyncPlayModal] load rooms failed:', err);
      setError(describeSyncPlayRestError(err));
    } finally {
      // A superseded request must not clear the spinner a newer one owns.
      if (seq === roomsRequestSeq.current) {
        setIsLoadingRooms(false);
      }
    }
  }, []);

  useEffect(() => {
    if (visible) {
      loadPublicRooms();
    }
  }, [visible, loadPublicRooms]);

  const handleCreateRoom = async () => {
    if (!roomName.trim()) {
      setError('Watch group name is required.');
      return;
    }

    setIsCreating(true);
    setError(null);

    try {
      const result = await syncPlayManager.createRoom({
        name: roomName.trim(),
        isPublic,
        password: password || undefined,
      });

      // MW-026 (review mobile__exploiter #7): a 2xx create whose envelope
      // carries no group id is a contract violation — dialing the socket with
      // an empty group_id silently strands the viewer outside their own
      // party. Refuse the dial and fail loud instead.
      // ui-033: the wire anatomy (group id, server-version advice) lives in
      // the log line; the sheet shows one plain sentence the viewer can act on.
      if (result.roomId === '') {
        console.warn(
          '[SyncPlayModal] create refused the dial: 2xx create carried an empty group id (contract violation — check server version)'
        );
        setError("We couldn't open your watch group. Please try again.");
        return;
      }

      // Open the SyncPlay socket — the transport (port + token carrier) is
      // resolved inside the service by `syncplay/wsEndpoint.ts`; the modal has
      // no business building WS URLs (audit H1: the old {apiHost}/…/ws URL
      // pointed at the HTTP port and carried no token).
      // C1 (review mobile__asphp): a gated room also needs its WS join arm
      // to carry the gate — the REST create proved the plaintext, the socket
      // frame needs the SPEC §4 digest. Pass it while the viewer still holds
      // it (process-local cache; never persisted).
      syncPlayService.connectWithRoom(
        result.roomId,
        result.sessionId,
        password !== '' ? hashGroupPassword(password) : undefined
      );

      setRoomName('');
      setPassword('');
      onClose();
    } catch (err) {
      console.warn('[SyncPlayModal] create room failed:', err);
      setError(describeSyncPlayRestError(err));
    } finally {
      setIsCreating(false);
    }
  };

  const handleJoinRoom = async (roomId: string, roomPassword?: string) => {
    // MW-026: the same junk lands in the browse list — `mapRoom` degrades a
    // group row with no id to '' (it must, to keep the row honest), so the
    // join dial needs its own refuse-loud gate before any REST/socket leg.
    // ui-033: the malformed-response diagnosis belongs in the log; the user
    // gets the action they can actually take.
    if (roomId === '') {
      console.warn(
        '[SyncPlayModal] join refused: pressed list row carried an empty group id (malformed server response)'
      );
      setError("We couldn't open that watch group. Refresh the list and try again.");
      return;
    }
    setIsJoining(true);
    setError(null);

    try {
      const result = await syncPlayManager.joinRoom(roomId, roomPassword);

      // M-MOBILE-40 (review mobile__gameux m6): a successful group join is a
      // milestone event — medium impact on the join (Android).
      fireHaptic('medium');

      // Open the socket (endpoint resolved internally — see handleCreateRoom).
      // C1: same gate-digest carrier as the create arm — the REST join proved
      // the plaintext; the WS join frame must ride the digest or a gated room
      // refuses the socket-join and the viewer never lands in their party.
      syncPlayService.connectWithRoom(
        roomId,
        result.sessionId,
        roomPassword !== undefined && roomPassword !== ''
          ? hashGroupPassword(roomPassword)
          : undefined
      );

      // Don't let the gate linger in the reopened form (the digest cache in
      // the service is the only place it needs to survive).
      setJoinPassword('');

      onClose();
    } catch (err) {
      console.warn('[SyncPlayModal] join room failed:', err);
      setError(describeSyncPlayRestError(err));
    } finally {
      setIsJoining(false);
    }
  };

  const handleJoinById = async () => {
    if (!joinRoomId.trim()) {
      setError('Watch group code is required.');
      return;
    }
    // M4 (review mobile__gameux): the Join tab had no password field even
    // though `handleJoinRoom` accepts one — a gated room was unjoinable from
    // the exact screen whose purpose is joining by a shared code, so private
    // watch parties silently excluded the members they were made for. The
    // field is optional (a room code without a gate still joins); the REST
    // join demands the plaintext (documented boundary) and the WS join arm
    // carries the SPEC §4 digest (see handleJoinRoom above).
    await handleJoinRoom(joinRoomId.trim(), joinPassword || undefined);
  };

  const handleLeaveRoom = () => {
    syncPlayService.leaveGroup();
    onClose();
  };

  // If already in a group, show group info instead of modal
  if (currentGroup) {
    return (
      <Modal
        visible={visible}
        animationType="slide"
        transparent
        onRequestClose={onClose}
      >
        {/* M-MOBILE-81 (review mobile__gameux Minor 26): tap-outside dismiss —
            same responder law as QualityMenu/ProfileSelect/hub sign-in sheet. */}
        <TouchableOpacity
          style={styles.overlay}
          activeOpacity={1}
          onPress={onClose}
        >
          {/* MW-116: the room panel is a sheet like every other — ModalSheet
              keeps its TextInputs (Join/leave paths sit beside them) clear of
              the keyboard with the repo's single-source padding behavior. */}
          <ModalSheet centered={false}>
          <View style={[styles.content, { paddingBottom: sheetBottomPad }]} onStartShouldSetResponder={() => true}>
            <View style={styles.header}>
              <Text style={styles.title}>SyncPlay</Text>
              <CloseGlyph onPress={onClose} accessibilityLabel="Close SyncPlay" />
            </View>

            <Text style={styles.groupName}>{currentGroup.name}</Text>
            <Text style={styles.groupInfo}>
              {isHost
                ? t('syncplay.room.you_are_host')
                : t('syncplay.room.host_label', {
                    host: currentGroup.members.find((m) => m.id === currentGroup.hostId)?.name ?? t('syncplay.room.host_unknown'),
                  })}
            </Text>

            {/* M-MOBILE-06 — private rooms were unjoinable because the id the
                Join-by-ID tab needs was never surfaced: after create, the
                modal closed with the id only in a discarded result object.
                The id now lives in the in-group panel as SELECTABLE text —
                press-and-hold copies it (both platforms), no new dependency
                — and the host can hand it to friends. */}
            {currentGroup.id !== '' && (
              <View style={styles.roomIdRow}>
                <Text style={styles.roomIdLabel}>Watch group code</Text>
                <Text style={styles.roomIdValue} selectable numberOfLines={1}>
                  {currentGroup.id}
                </Text>
              </View>
            )}
            <Text style={styles.roomIdHint}>
              Sharing a private watch group? Send the watch group code above to friends —
              they enter it on the Join tab.
            </Text>

            <ScrollView style={styles.memberList}>
              {currentGroup.members.map((member) => (
                <View key={member.id} style={styles.memberRow}>
                  <Text style={styles.memberName}>{member.name}</Text>
                  {/* mobile-ui-054 (S-mui-041): the crown duplicates the
                      "Host:" line above — decoration, so it rides outside
                      the announcement; the name carries the meaning. */}
                  {member.id === currentGroup.hostId && (
                    <Text style={styles.memberCrown} accessibilityRole="presentation">
                      👑
                    </Text>
                  )}
                </View>
              ))}
            </ScrollView>

            <TouchableOpacity
              style={styles.leaveButton}
              onPress={handleLeaveRoom}
            >
              <Text style={styles.leaveButtonText}>Leave Watch Group</Text>
            </TouchableOpacity>

            {error && (
              <Text style={styles.errorText} accessibilityLiveRegion="polite">
                {error}
              </Text>
            )}

            <View style={styles.timeSyncStatus}>
              <Text style={styles.timeSyncLabel}>Time Sync</Text>
              <Text style={styles.timeSyncValue}>
                {timeSyncStable ? 'Stable' : 'Syncing…'}
              </Text>
            </View>
          </View>
          </ModalSheet>
        </TouchableOpacity>
      </Modal>
    );
  }

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={onClose}
    >
      {/* M-MOBILE-81 (review mobile__gameux Minor 26): tap-outside dismiss —
          same responder law as the sheet above, QualityMenu and ProfileSelect. */}
      <TouchableOpacity
        style={styles.overlay}
        activeOpacity={1}
        onPress={onClose}
      >
        {/* MW-116: bottom-anchored variant — Create/Join tab fields must
            ride above the keyboard, not behind it. */}
        <ModalSheet centered={false}>
        <View style={[styles.content, { paddingBottom: sheetBottomPad }]} onStartShouldSetResponder={() => true}>
          <View style={styles.header}>
            <Text style={styles.title}>SyncPlay</Text>
            <CloseGlyph onPress={onClose} accessibilityLabel="Close SyncPlay" />
          </View>

          {/* Tab Navigation */}
          <View style={styles.tabBar}>
            <TouchableOpacity
              style={[styles.tab, activeTab === 'browse' && styles.activeTab]}
              onPress={() => setActiveTab('browse')}
            >
              <Text style={[styles.tabText, activeTab === 'browse' && styles.activeTabText]}>
                Browse
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.tab, activeTab === 'create' && styles.activeTab]}
              onPress={() => setActiveTab('create')}
            >
              <Text style={[styles.tabText, activeTab === 'create' && styles.activeTabText]}>
                Create
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.tab, activeTab === 'join' && styles.activeTab]}
              onPress={() => setActiveTab('join')}
            >
              <Text style={[styles.tabText, activeTab === 'join' && styles.activeTabText]}>
                Join
              </Text>
            </TouchableOpacity>
          </View>

          {/* Browse Tab - Public Rooms List */}
          {activeTab === 'browse' && (
            <View style={styles.tabContent}>
              {isLoadingRooms ? (
                <ActivityIndicator size="large" color={colors.textPrimary} />
              ) : publicRooms.length === 0 ? (
                <Text style={styles.emptyText}>No public watch groups available</Text>
              ) : (
                <ScrollView style={styles.roomList}>
                  {publicRooms.map((room) => (
                    <TouchableOpacity
                      key={room.id}
                      style={styles.roomRow}
                      testID="syncplay-room-row"
                      onPress={() => handleJoinRoom(room.id)}
                      disabled={isJoining}
                      // mobile-ui-054 (S-mui-041): the bare ▶ said nothing
                      // aloud — VoiceOver hit an unlabeled glyph. The row now
                      // carries a real label; the arrow is decoration.
                      // r1 (minor): an explicit parent label REPLACES the
                      // aggregated child text on iOS, so the label folds in
                      // the meta line's facts — otherwise the row gained a
                      // name and lost "N members • Host: X".
                      accessibilityRole="button"
                      accessibilityLabel={t('syncplay.modal.room_join_label', {
                        name: room.name,
                        members: pluralize(room.memberCount, 'member'),
                        host: room.hostName,
                      })}
                    >
                      <View style={styles.roomInfo}>
                        <Text style={styles.roomName}>{room.name}</Text>
                        <Text style={styles.roomMeta}>
                          {t('syncplay.modal.room_meta', {
                            members: pluralize(room.memberCount, 'member'),
                            host: room.hostName,
                          })}
                        </Text>
                      </View>
                      <Text style={styles.joinIcon} accessibilityRole="presentation">▶</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              )}
              <TouchableOpacity
                style={[styles.refreshButton, isLoadingRooms && styles.actionButtonDisabled]}
                testID="syncplay-refresh"
                onPress={loadPublicRooms}
                // MW-023: no second GET while one is in flight (the seq token
                // in loadPublicRooms still owns the write lane for every
                // other request origin, e.g. the reopen-while-pending effect).
                disabled={isLoadingRooms}
              >
                <Text style={styles.refreshButtonText}>Refresh</Text>
              </TouchableOpacity>
            </View>
          )}

          {/* Create Tab */}
          {activeTab === 'create' && (
            <View style={styles.tabContent}>
              <Text style={styles.inputLabel}>Watch group name</Text>
              <TextInput
                style={styles.textInput}
                value={roomName}
                onChangeText={setRoomName}
                placeholder="Enter watch group name"
                placeholderTextColor={colors.textSecondary}
              />

              <View style={styles.switchRow}>
                <Text style={styles.switchLabel}>Public watch group</Text>
                <Switch
                  value={isPublic}
                  onValueChange={setIsPublic}
                  trackColor={{ false: colors.cardSurface, true: colors.link }}
                  thumbColor={colors.textPrimary}
                />
              </View>

              {!isPublic && (
                <>
                  <Text style={styles.inputLabel}>Password (optional)</Text>
                  <TextInput
                    style={styles.textInput}
                    value={password}
                    onChangeText={setPassword}
                    placeholder="Enter password"
                    placeholderTextColor={colors.textSecondary}
                    secureTextEntry
                  />
                </>
              )}

              <TouchableOpacity
                style={[styles.actionButton, isCreating && styles.actionButtonDisabled]}
                onPress={handleCreateRoom}
                disabled={isCreating}
              >
                {isCreating ? (
                  <ActivityIndicator size="small" color={colors.textPrimary} />
                ) : (
                  <Text style={styles.actionButtonText}>Create Watch Group</Text>
                )}
              </TouchableOpacity>
            </View>
          )}

          {/* Join Tab */}
          {activeTab === 'join' && (
            <View style={styles.tabContent}>
              <Text style={styles.inputLabel}>Watch group code</Text>
              <TextInput
                style={styles.textInput}
                value={joinRoomId}
                onChangeText={setJoinRoomId}
                placeholder="Enter watch group code"
                placeholderTextColor={colors.textSecondary}
              />

              {/* M4: gated rooms are exactly what a shared room code implies —
               * the password arm of the join form. */}
              <Text style={styles.inputLabel}>Password (if the watch group has one)</Text>
              <TextInput
                style={styles.textInput}
                value={joinPassword}
                onChangeText={setJoinPassword}
                placeholder="Enter password"
                placeholderTextColor={colors.textSecondary}
                secureTextEntry
              />

              <TouchableOpacity
                style={[styles.actionButton, isJoining && styles.actionButtonDisabled]}
                onPress={handleJoinById}
                disabled={isJoining}
              >
                {isJoining ? (
                  <ActivityIndicator size="small" color={colors.textPrimary} />
                ) : (
                  <Text style={styles.actionButtonText}>Join Watch Group</Text>
                )}
              </TouchableOpacity>
            </View>
          )}

          {error && (
            <Text style={styles.errorText} accessibilityLiveRegion="polite">
              {error}
            </Text>
          )}
        </View>
        </ModalSheet>
      </TouchableOpacity>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.7)',
  },
  content: {
    backgroundColor: colors.sheetBackground,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 20,
    maxHeight: '80%',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  title: {
    color: colors.textPrimary,
    fontSize: 20,
    fontWeight: '600',
  },
  tabBar: {
    flexDirection: 'row',
    marginBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: colors.cardSurface,
  },
  tab: {
    flex: 1,
    paddingVertical: 12,
    alignItems: 'center',
  },
  activeTab: {
    borderBottomWidth: 2,
    borderBottomColor: colors.link,
  },
  tabText: {
    color: colors.textSecondary,
    fontSize: 14,
  },
  activeTabText: {
    color: colors.textPrimary,
    fontWeight: '600',
  },
  tabContent: {
    minHeight: 200,
  },
  roomList: {
    maxHeight: 300,
  },
  roomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.cardSurface,
  },
  roomInfo: {
    flex: 1,
  },
  roomName: {
    color: colors.textPrimary,
    fontSize: 16,
    fontWeight: '500',
  },
  roomMeta: {
    color: colors.textSecondary,
    fontSize: 13,
    marginTop: 2,
  },
  joinIcon: {
    color: colors.link,
    fontSize: 16,
  },
  emptyText: {
    color: colors.textSecondary,
    fontSize: 16,
    textAlign: 'center',
    marginVertical: 40,
  },
  refreshButton: {
    marginTop: 12,
    paddingVertical: 10,
    alignItems: 'center',
  },
  refreshButtonText: {
    color: colors.link,
    fontSize: 14,
  },
  inputLabel: {
    color: colors.textSecondary,
    fontSize: 13,
    marginBottom: 6,
    marginTop: 12,
  },
  textInput: {
    backgroundColor: colors.cardSurface,
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
    color: colors.textPrimary,
    fontSize: 16,
  },
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 16,
    paddingVertical: 8,
  },
  switchLabel: {
    color: colors.textPrimary,
    fontSize: 16,
  },
  actionButton: {
    backgroundColor: colors.link,
    paddingVertical: 14,
    borderRadius: 10,
    alignItems: 'center',
    marginTop: 24,
  },
  actionButtonDisabled: {
    opacity: 0.6,
  },
  actionButtonText: {
    color: colors.textPrimary,
    fontSize: 16,
    fontWeight: '600',
  },
  errorText: {
    color: colors.dangerText,
    fontSize: 14,
    textAlign: 'center',
    marginTop: 12,
  },
  memberList: {
    maxHeight: 200,
    marginBottom: 16,
  },
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.cardSurface,
  },
  memberName: {
    color: colors.textPrimary,
    fontSize: 16,
  },
  memberCrown: {
    // r1 (info): the crown used to ride in memberName, which sets this color;
    // 👑 is a colour emoji so the drop was near-nil, but keep the inherited
    // text colour so a non-emoji fallback still reads on the dark surface.
    color: colors.textPrimary,
    fontSize: 16,
    marginLeft: 4,
  },
  leaveButton: {
    backgroundColor: colors.danger,
    paddingVertical: 14,
    borderRadius: 10,
    alignItems: 'center',
    marginBottom: 12,
  },
  leaveButtonText: {
    color: colors.textPrimary,
    fontSize: 16,
    fontWeight: '600',
  },
  timeSyncStatus: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 16,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: colors.cardSurface,
  },
  timeSyncLabel: {
    color: colors.textSecondary,
    fontSize: 14,
  },
  timeSyncValue: {
    color: colors.textPrimary,
    fontSize: 14,
  },
  groupName: {
    color: colors.textPrimary,
    fontSize: 18,
    fontWeight: '500',
    marginBottom: 4,
  },
  groupInfo: {
    color: colors.textSecondary,
    fontSize: 14,
    marginBottom: 16,
  },
  // M-MOBILE-06 — room-code affordance in the in-group panel.
  roomIdRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  roomIdLabel: {
    color: colors.textSecondary,
    fontSize: 13,
    marginRight: 8,
  },
  roomIdValue: {
    color: colors.link,
    fontSize: 15,
    fontWeight: '600',
    flex: 1,
  },
  roomIdHint: {
    color: colors.textSecondary,
    fontSize: 12,
    marginBottom: 16,
  },
});

export default SyncPlayModal;