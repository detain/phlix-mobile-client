/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/components/syncplay/SyncPlayOverlay.tsx
import React from 'react';
import { Modal, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useSyncplayStore } from '../../store/syncplayStore';
import { syncPlayService } from '../../syncplay/SyncPlayService';
import { TEXT_MAX_FONT_SIZE_MULTIPLIER } from '../../utils/textScalePolicy';
import { pluralize, pluralCategory } from '../../utils/formatters'; // S-mui-013 (phlix-mobile-ui-014): single plural helper
import { t } from '../../i18n'; // S-mui-014 (mobile-ui-015): whole-sentence catalog keys

interface SyncPlayOverlayProps {
  onPress: () => void;
  /**
   * MW-101 (review mobile__gameux Major — liveness rails were write-only):
   * a transient membership announcement owned by PlayerScreen — "Bob left",
   * "Carol joined", "X is now the host". Takes precedence over the member
   * count line for as long as it is set; null restores the count.
   */
  notice?: string | null;
}

/**
 * Resolve the typing-rail ids into a human line. Members are named from the
 * room snapshot (the only name source the wire sends).
 *
 * S-mobile-once-35 fix1 (SPEC §4.3 consumer-MUST): typing has no
 * protocol-level cleanup floor — the server relays edges statelessly — so the
 * indicator is BOUND TO ROSTER PRESENCE outright: an id the current room
 * snapshot does not carry (departed, or a cold race the snapshot never
 * caught up with) contributes NOTHING — not even a "Someone" label, which
 * would otherwise render forever after a crash mid-keystroke. The service
 * leave arm additionally retracts departed typers from the rail itself.
 */
function typingLineFor(typingIds: string[], members: { id: string; name: string }[]): string {
  // S-mui-023 (mobile-ui-027): short-circuit BEFORE the Map alloc. The quiet
  // room is the common case, and the id→name map used to be built on every
  // call just to be discarded — the guard answers it with a constant.
  if (typingIds.length === 0) {
    return '';
  }
  const names = new Map(members.map((m) => [m.id, m.name]));
  const present = typingIds
    .map((id) => names.get(id))
    .filter((name): name is string => name !== undefined);
  if (present.length === 0) {
    return '';
  }

  const firstName = present[0];
  if (present.length === 1) {
    return t('syncplay.overlay.typing_one', { member: firstName });
  }

  const rest = present.length - 1;
  return t('syncplay.overlay.typing_many', {
    member: firstName,
    others: pluralize(rest, 'other'),
  });
}

/**
 * SyncPlayOverlay - Shows when user is in a SyncPlay room
 * Displays room name, a LIVE status line (member count, the connection rail,
 * a typing announcement, or a transient membership notice), the sync
 * indicator, and — S-mobile-once-35 — the chat composer rail.
 *
 * Deliberately hook-free (no useState/useEffect): this component renders the
 * ROOM's truth, and every piece of it lives in `syncplayStore` so the party
 * state survives unmounts. The composer's sheet visibility, draft, and typing
 * rail are room-scoped store fields under the `setCurrentGroup` choke — the
 * pill is mounted in the player chrome and can reappear with the same room
 * state intact, which a local useState could not promise.
 */
const SyncPlayOverlay: React.FC<SyncPlayOverlayProps> = ({ onPress, notice = null }) => {
  const currentGroup = useSyncplayStore((state) => state.currentGroup);
  const timeSyncStable = useSyncplayStore((state) => state.timeSyncStable);
  const isConnected = useSyncplayStore((state) => state.isConnected);
  const isConnecting = useSyncplayStore((state) => state.isConnecting);
  // S-mobile-once-35 chat rails.
  const chatTypingMembers = useSyncplayStore((state) => state.chatTypingMembers);
  const chatDraft = useSyncplayStore((state) => state.chatDraft);
  const showChatComposer = useSyncplayStore((state) => state.showChatComposer);

  if (!currentGroup) {
    return null;
  }

  // MW-101: the service mirrors every socket transition into these store
  // flags (M9 liveness rail). Before this file read them, a dropped SyncPlay
  // connection was invisible to the party — the overlay kept smiling a
  // member count while frames went nowhere. Precedence: explicit notice >
  // connection rail > typing rail (S-mobile-once-35) > member count. A
  // "typing…" dot for a socket that cannot deliver mail would be a lie, so
  // the typing line only rides a connected connection.
  const offline = !isConnected;
  const typingLine =
    !offline && chatTypingMembers.length > 0
      ? typingLineFor(chatTypingMembers, currentGroup.members)
      : '';
  const statusLine =
    notice ?? (offline ? (isConnecting ? t('syncplay.overlay.reconnecting') : t('syncplay.overlay.disconnected')) : null) ??
    (typingLine !== '' ? typingLine : null);
  const memberCount = currentGroup.members.length;
  // S-mui-014: the count is a catalog one/many pair behind {count}, picked
  // through the same Intl.PluralRules decision `pluralize` makes — the rule
  // still lives once (utils/formatters), the bytes still live in the catalog.
  const countLine = t(
    pluralCategory(memberCount) === 'one'
      ? 'syncplay.room.members_one'
      : 'syncplay.room.members_many',
    { count: memberCount },
  );

  // --- composer handlers (fresh state via getState: the selector reads above
  //     are for RENDER; these run later, and must see the current draft) ---

  const closeComposer = (): void => {
    const store = useSyncplayStore.getState();
    // Abandoning a half-written message must not leave the room believing I
    // am still typing — clear the edge before the sheet goes away.
    if (store.chatDraft.trim() !== '') {
      syncPlayService.sendTyping(false);
    }
    store.setShowChatComposer(false);
  };

  const onDraftChange = (text: string): void => {
    const store = useSyncplayStore.getState();
    // EDGE law (S-mobile-once-35): announce only crossings of the empty
    // boundary, never per keystroke — the composer owns the typing protocol.
    const wasTyping = store.chatDraft.trim() !== '';
    const isTyping = text.trim() !== '';
    store.setChatDraft(text);
    if (wasTyping !== isTyping) {
      syncPlayService.sendTyping(isTyping);
    }
  };

  const onSend = (): void => {
    const store = useSyncplayStore.getState();
    const message = store.chatDraft.trim();
    if (message === '') {
      // The Send button is disabled for exactly this case; the guard keeps a
      // hardware-keyboard Enter from shipping a blank (which the server drops
      // in silence — a silently-vanishing message is worse than a no-op).
      return;
    }

    // NO local append on success: the server's chat fan-out includes the
    // sender, so my message arrives on `onChatMessage` like everyone else's.
    if (!syncPlayService.sendChat(message)) {
      return;
    }

    store.setChatDraft('');
    // The draft just emptied — that is an empty-boundary crossing by the
    // edge law, and Send is exactly where the other viewers' "typing…" dot
    // should clear.
    syncPlayService.sendTyping(false);
  };

  const pill = (
    <TouchableOpacity
      testID="syncPlayPill"
      style={styles.container}
      onPress={onPress}
      accessibilityLabel="Open SyncPlay"
      accessibilityRole="button"
    >
      <View style={styles.content}>
        {/* M-MOBILE-45 (review mobile__gameux m11): the pill rides a fixed
            row in the player chrome — bounded growth, never squashed-out. */}
        <Text style={styles.icon} maxFontSizeMultiplier={TEXT_MAX_FONT_SIZE_MULTIPLIER}>👥</Text>
        <View style={styles.info}>
          {/* M-MOBILE-14: the room name is the bar's ONLY unbounded string
              (server-authored). It already truncates (numberOfLines 1 under a
              maxWidth cap), so the full title never reaches the layout —
              announce it to screen readers instead, the accessible-name
              pattern for a truncated label. */}
          <Text
            style={styles.roomName}
            numberOfLines={1}
            accessibilityLabel={currentGroup.name}
            maxFontSizeMultiplier={TEXT_MAX_FONT_SIZE_MULTIPLIER}
          >
            {currentGroup.name}
          </Text>
          <Text style={styles.memberCount} maxFontSizeMultiplier={TEXT_MAX_FONT_SIZE_MULTIPLIER}>
            {statusLine ?? countLine}
          </Text>
        </View>
        {/* S-mobile-once-35: the chat toggle. Nested touchable — RN routes
            the press to the inner one, so tapping the glyph opens the
            composer while the rest of the pill keeps its old meaning. */}
        <TouchableOpacity
          testID="syncPlayChatToggle"
          onPress={() => useSyncplayStore.getState().setShowChatComposer(true)}
          accessibilityLabel="Watch group chat"
          accessibilityRole="button"
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Text style={styles.chatIcon} maxFontSizeMultiplier={TEXT_MAX_FONT_SIZE_MULTIPLIER}>
            💬
          </Text>
        </TouchableOpacity>
        <View
          style={[
            styles.syncDot,
            offline ? styles.syncOffline : timeSyncStable ? styles.syncStable : styles.syncUnstable,
          ]}
          accessibilityLabel={
            offline ? 'Sync offline' : timeSyncStable ? 'Sync stable' : 'Sync unstable'
          }
        />
      </View>
    </TouchableOpacity>
  );

  if (!showChatComposer) {
    // Closed-state root stays the pill ELEMENT (not a fragment wrapper): the
    // M-MOBILE-14 chrome pins read the component's root style at the FC-call
    // boundary, and the pill is the whole surface when no sheet is open.
    return pill;
  }

  return (
    <>
      {pill}
      {/* S-mobile-once-35: the composer sheet. Rendered ONLY while open — the
          sheet's strings must never reach the walk of a closed-pill render
          (a visible=false Modal still carries its children in props). */}
      <Modal
        visible
        transparent
        animationType="slide"
        onRequestClose={closeComposer}
      >
          <View style={styles.composerSheet}>
            <View style={styles.composerHeader}>
              <Text
                style={styles.composerTitle}
                numberOfLines={1}
                accessibilityLabel={t('syncplay.overlay.chat_open_label', { room: currentGroup.name })}
                maxFontSizeMultiplier={TEXT_MAX_FONT_SIZE_MULTIPLIER}
              >
                {t('syncplay.overlay.chat_title', { room: currentGroup.name })}
              </Text>
              <TouchableOpacity
                testID="syncPlayChatClose"
                onPress={closeComposer}
                accessibilityLabel="Close chat"
                accessibilityRole="button"
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Text style={styles.composerClose} maxFontSizeMultiplier={TEXT_MAX_FONT_SIZE_MULTIPLIER}>
                  ✕
                </Text>
              </TouchableOpacity>
            </View>
            {typingLine !== '' ? (
              <Text style={styles.composerTyping} maxFontSizeMultiplier={TEXT_MAX_FONT_SIZE_MULTIPLIER}>
                {typingLine}
              </Text>
            ) : null}
            <View style={styles.composerRow}>
              <TextInput
                testID="syncPlayChatInput"
                style={styles.composerInput}
                value={chatDraft}
                onChangeText={onDraftChange}
                onSubmitEditing={onSend}
                placeholder="Message…"
                placeholderTextColor="rgba(255,255,255,0.5)"
                accessibilityLabel="Chat message"
                multiline={false}
                blurOnSubmit
                maxFontSizeMultiplier={TEXT_MAX_FONT_SIZE_MULTIPLIER}
              />
              <TouchableOpacity
                testID="syncPlayChatSend"
                style={styles.composerSend}
                // Send-on-blank is disabled by law: the server drops blank
                // chat in silence, so an enabled-but-vanishing Send would be
                // the worst possible affordance (library: "gate senders").
                disabled={chatDraft.trim() === '' || offline}
                onPress={onSend}
                accessibilityLabel="Send chat message"
                accessibilityRole="button"
              >
                <Text style={styles.composerSendText} maxFontSizeMultiplier={TEXT_MAX_FONT_SIZE_MULTIPLIER}>
                  Send
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>
    </>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: 'rgba(0,102,204,0.8)',
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 6,
    minWidth: 80,
    // M-MOBILE-14: lives in the player top bar cluster — never squish below
    // its content (the room name truncates under its own maxWidth instead).
    flexShrink: 0,
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  icon: {
    fontSize: 14,
  },
  // S-mobile-once-35: the chat glyph rides the pill's fixed row — same bounded
  // growth law as the rest of the chrome.
  chatIcon: {
    fontSize: 14,
  },
  info: {
    flexDirection: 'column',
  },
  roomName: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '600',
    maxWidth: 100,
  },
  memberCount: {
    color: 'rgba(255,255,255,0.8)',
    fontSize: 12,
  },
  syncDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginLeft: 4,
  },
  syncStable: {
    backgroundColor: '#00cc66',
  },
  syncUnstable: {
    backgroundColor: '#ff9500',
  },
  // MW-101: honest gray while the SyncPlay socket is down — the dot no
  // longer claims a sync verdict for a connection that has none. (A chrome
  // background token, not a text color: outside the MW-104 family.)
  syncOffline: {
    backgroundColor: '#555',
  },
  // --- S-mobile-once-35 composer sheet (bottom-anchored, pill palette) ---
  composerSheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(20,24,32,0.96)',
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    padding: 12,
  },
  composerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  composerTitle: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
    flexShrink: 1,
  },
  composerClose: {
    color: 'rgba(255,255,255,0.8)',
    fontSize: 16,
    paddingHorizontal: 4,
  },
  composerTyping: {
    color: 'rgba(255,255,255,0.6)',
    fontSize: 12,
    marginTop: 2,
  },
  composerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
  },
  composerInput: {
    flex: 1,
    color: '#fff',
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderRadius: 18,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 14,
  },
  composerSend: {
    backgroundColor: 'rgba(0,102,204,0.9)',
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  composerSendText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },
});

export default SyncPlayOverlay;
