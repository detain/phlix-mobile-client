/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/components/ServerSwitcher.tsx
/**
 * ServerSwitcher Component
 *
 * A dropdown/modal component for switching between claimed servers.
 * Shows:
 * - All claimed servers from the hub
 * - Active server highlighted
 * - Online/offline status indicator
 */

import React from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  Modal,
  StyleSheet,
  FlatList,
  Alert,
} from 'react-native';
import CloseGlyph from './ui/CloseGlyph'; // MW-103
import { useHubStore } from '../store/hubStore';
import { RELAY_MODE_LABEL } from '../utils/serverLabel'; // ui-036
import { useShallow } from 'zustand/react/shallow';

interface ServerSwitcherProps {
  visible: boolean;
  onClose: () => void;
}

const ServerSwitcher: React.FC<ServerSwitcherProps> = ({ visible, onClose }) => {
  // M-MOBILE-76 (review mobile__crossfe Minor 16): per-field selection via a
  // shallow-compared slice — a bare useHubStore() re-renders this component on
  // ANY hub-store churn (every relay beat elsewhere in the app).
  const {
    servers,
    activeServerId,
    setActiveServer,
    connectionMode,
    setConnectionMode,
  } = useHubStore(
    useShallow((state) => ({
      servers: state.servers,
      activeServerId: state.activeServerId,
      setActiveServer: state.setActiveServer,
      connectionMode: state.connectionMode,
      setConnectionMode: state.setConnectionMode,
    }))
  );

  const renderServerItem = ({
    item,
  }: {
    item: {
      serverId: string;
      serverName: string;
      status: 'online' | 'offline';
      hostname: string;
    };
  }) => {
    const isActive = item.serverId === activeServerId;

    // phlix-mobile-ui-015 (review mobile__ui): switching to an OFFLINE server
    // was a one-tap dead end — the tap landed, the modal closed, and the app
    // spoke to a server that was not there. Offline rows now confirm first
    // (Cancel + destructive action, the SettingsScreen sign-out idiom); the
    // coordinated store-side refusal state is routed to phlix-mobile-data.
    const handleSwitchPress = () => {
      if (item.status === 'offline') {
        Alert.alert(
          'Server offline',
          `${item.serverName} (${item.hostname}) is not reachable right now. Switch to it anyway?`,
          [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Switch anyway',
              style: 'destructive',
              onPress: () => {
                // S-mdata-003: the switch persists BEFORE it commits (the
                // action is now honestly async); the failure verdict lands in
                // the store's error slot, which the rows already read — the
                // handler owns no second recovery path, so the promise is
                // discharged, not floated.
                // eslint-disable-next-line no-void -- intentional discharge (S-mdata-003 switch door)
                void setActiveServer(item.serverId);
                onClose();
              },
            },
          ]
        );
        return;
      }
      // S-mdata-003: see the offline arm above — honest async, discharged.
      // eslint-disable-next-line no-void -- intentional discharge (S-mdata-003 switch door)
      void setActiveServer(item.serverId);
      onClose();
    };

    return (
      <TouchableOpacity
        style={[styles.serverItem, isActive && styles.serverItemActive]}
        onPress={handleSwitchPress}
        // S-ui-17 (phlix-mobile-ui-052): active-server state rode only the
        // border highlight and the ✓ glyph — announce it like the mode rail
        // (MW-102) does, so the row is heard selected, not just pressed.
        accessibilityState={{ selected: isActive }}
      >
        <View style={styles.serverInfo}>
          <View
            style={[
              styles.statusIndicator,
              item.status === 'online'
                ? styles.statusOnline
                : styles.statusOffline,
            ]}
          />
          <View style={styles.serverDetails}>
            <Text
              style={[styles.serverName, isActive && styles.serverNameActive]}
            >
              {item.serverName}
            </Text>
            <Text style={styles.serverHostname}>{item.hostname}</Text>
          </View>
        </View>
        {isActive && <Text style={styles.activeLabel}>✓</Text>}
      </TouchableOpacity>
    );
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <TouchableOpacity
        style={styles.modalOverlay}
        activeOpacity={1}
        onPress={onClose}
      >
        <View
          style={styles.modalContent}
          // phlix-mobile-ui-014 (review mobile__ui): taps landing on the
          // card's own padding (header, mode-rail gutters, empty-state)
          // bubbled to the overlay's dismiss press and closed the switcher.
          // The card claims the responder — the SettingsScreen/
          // ParentalControlsScreen sheet idiom.
          onStartShouldSetResponder={() => true}
        >
          <View style={styles.header}>
            <Text style={styles.headerTitle}>Switch Server</Text>
            <CloseGlyph onPress={onClose} accessibilityLabel="Close server switcher" color="#888" />
          </View>

          {/* Connection Mode Toggle */}
          <View style={styles.modeToggle}>
            <TouchableOpacity
              style={[
                styles.modeButton,
                connectionMode === 'direct' && styles.modeButtonActive,
              ]}
              onPress={() => {
                // S-mdata-003: the mode flip now rides the same awaited
                // persist-commit seam as the server switch; a rejected write
                // leaves the store on the previous lane and fills the error
                // slot. Discharged here — the handler owns no recovery.
                // eslint-disable-next-line no-void -- intentional discharge (S-mdata-003 mode door)
                void setConnectionMode('direct');
              }}
              // MW-102: 8pt padding on 13pt text measured ~33pt tall; the
              // mode rail is now a real 44pt control with selected-state
              // announcement.
              accessibilityRole="button"
              accessibilityState={{ selected: connectionMode === 'direct' }}
            >
              <Text
                style={[
                  styles.modeButtonText,
                  connectionMode === 'direct' && styles.modeButtonTextActive,
                ]}
              >
                Direct
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                styles.modeButton,
                connectionMode === 'relay' && styles.modeButtonActive,
              ]}
              onPress={() => {
                // S-mdata-003: see the direct arm above.
                // eslint-disable-next-line no-void -- intentional discharge (S-mdata-003 mode door)
                void setConnectionMode('relay');
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: connectionMode === 'relay' }}
            >
              <Text
                style={[
                  styles.modeButtonText,
                  connectionMode === 'relay' && styles.modeButtonTextActive,
                ]}
              >
                {RELAY_MODE_LABEL}
              </Text>
            </TouchableOpacity>
          </View>

          {/* Server List */}
          <FlatList
            data={servers}
            keyExtractor={(item) => item.serverId}
            renderItem={renderServerItem}
            style={styles.serverList}
            ListEmptyComponent={
              <View style={styles.emptyState}>
                <Text style={styles.emptyStateText}>No servers found</Text>
                <Text style={styles.emptyStateSubtext}>
                  Sign in to your hub to see claimed servers
                </Text>
              </View>
            }
          />
        </View>
      </TouchableOpacity>
    </Modal>
  );
};

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContent: {
    backgroundColor: '#1a1a2e',
    borderRadius: 16,
    width: '90%',
    maxHeight: '70%',
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#2d2d44',
  },
  headerTitle: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '600',
  },
  modeToggle: {
    flexDirection: 'row',
    padding: 12,
    gap: 8,
  },
  modeButton: {
    flex: 1,
    // MW-102: 13pt vertical padding + 13pt text clears the 44pt floor;
    // minHeight states the law outright for any future font metric.
    paddingVertical: 13,
    paddingHorizontal: 12,
    minHeight: 44,
    justifyContent: 'center',
    borderRadius: 8,
    backgroundColor: '#2d2d44',
    alignItems: 'center',
  },
  modeButtonActive: {
    backgroundColor: '#0066cc',
  },
  modeButtonText: {
    color: '#888',
    fontSize: 13,
    fontWeight: '500',
  },
  modeButtonTextActive: {
    color: '#fff',
  },
  serverList: {
    maxHeight: 300,
  },
  serverItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#2d2d44',
  },
  serverItemActive: {
    backgroundColor: 'rgba(0, 102, 204, 0.15)',
  },
  serverInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  statusIndicator: {
    width: 10,
    height: 10,
    borderRadius: 5,
    marginRight: 12,
  },
  statusOnline: {
    backgroundColor: '#22c55e',
  },
  statusOffline: {
    backgroundColor: '#ef4444',
  },
  serverDetails: {
    flex: 1,
  },
  serverName: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '500',
  },
  serverNameActive: {
    color: '#0066cc',
  },
  serverHostname: {
    color: '#888',
    fontSize: 13,
    marginTop: 2,
  },
  activeLabel: {
    color: '#0066cc',
    fontSize: 18,
    fontWeight: '600',
  },
  emptyState: {
    padding: 32,
    alignItems: 'center',
  },
  emptyStateText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '500',
  },
  emptyStateSubtext: {
    color: '#888',
    fontSize: 14,
    marginTop: 8,
    textAlign: 'center',
  },
});

export default ServerSwitcher;
