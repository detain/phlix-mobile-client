/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/components/collections/AddToCollectionSheet.tsx
//
// S-mobile-once-11 (finding phlix-mobile-once-011, high): collections could
// be created, renamed and emptied — but NEVER filled. There was no add path
// anywhere in the app; the wire (POST /collections/{id}/items + /bulk-add)
// and the store mutators (addItem / bulkAdd) existed with zero callers.
//
// This sheet is THE single add-to-collection entry point: the media detail
// screen mounts it for the item (and, for series, the shown episode batch)
// and MediaCard opens it on long-press. It lists only the hand-editable
// collections — smart collections are evaluated server-side from a saved
// playlist and refuse item writes (canEditItems law) — and fills the
// selection through the already-built store actions: one item goes through
// addItem, a batch through bulkAdd (the endpoint built for it).
//
// Store law honored (useCollectionStore header): mutators rethrow — this
// component owns the user-facing Alert, exactly like the other collection
// screens own their create/delete Alerts.

import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  Modal,
  ScrollView,
  Alert,
  StyleSheet,
} from 'react-native';
import { useCollectionStore } from '../../stores/useCollectionStore';
import { apiErrorMessage } from '../../api/client';
import { canEditItems } from '../../screens/collections/collectionScreenHelpers';
import { fireHaptic } from '../../utils/haptics';
import ModalSheet from '../ui/ModalSheet';

interface AddToCollectionSheetProps {
  visible: boolean;
  /** Items to add — one entry for the single-item flows, N for a batch. */
  mediaItemIds: string[];
  onClose: () => void;
}

const AddToCollectionSheet: React.FC<AddToCollectionSheetProps> = ({
  visible,
  mediaItemIds,
  onClose,
}) => {
  const collections = useCollectionStore((s) => s.collections);
  const loadCollections = useCollectionStore((s) => s.loadCollections);
  const addItem = useCollectionStore((s) => s.addItem);
  const bulkAdd = useCollectionStore((s) => s.bulkAdd);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  // Opening is a fresh session: selection resets, and the list is pulled if
  // no screen has populated it yet (getState keeps this to the open moment —
  // a live `collections` dep would re-clear the selection on every store
  // write while the sheet is open).
  useEffect(() => {
    if (!visible) {
      return;
    }
    setSelectedIds([]);
    setBusy(false);
    if (useCollectionStore.getState().collections.length === 0) {
      loadCollections();
    }
  }, [visible, loadCollections]);

  const editable = collections.filter(canEditItems);
  const hiddenSmartCount = collections.length - editable.length;

  const toggle = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleAdd = async () => {
    if (busy || selectedIds.length === 0 || mediaItemIds.length === 0) {
      return;
    }
    setBusy(true);
    try {
      // Sequential, not Promise.all: the store mutators reload the open
      // collection between writes, and a rejected later add must not race a
      // half-applied batch. Partial success stays applied (each add is its
      // own server write); the Alert names the failure.
      for (const collectionId of selectedIds) {
        if (mediaItemIds.length > 1) {
          await bulkAdd(collectionId, mediaItemIds);
        } else {
          await addItem(collectionId, mediaItemIds[0]);
        }
      }
      fireHaptic('light');
      onClose();
    } catch (err) {
      Alert.alert('Add failed', apiErrorMessage(err, 'Failed to add to collection.'));
    } finally {
      setBusy(false);
    }
  };

  const confirmLabel = busy
    ? 'Adding…'
    : selectedIds.length === 0
      ? 'Select a collection'
      : selectedIds.length === 1
        ? 'Add to 1 collection'
        : `Add to ${selectedIds.length} collections`;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <TouchableOpacity
        style={styles.overlay}
        activeOpacity={1}
        onPress={onClose}
      >
        <ModalSheet>
          <View style={styles.card} onStartShouldSetResponder={() => true}>
            <Text style={styles.title}>
              {mediaItemIds.length > 1
                ? `Add ${mediaItemIds.length} Items to Collection`
                : 'Add to Collection'}
            </Text>

            {editable.length === 0 ? (
              <Text style={styles.empty}>
                No collections yet. Create one from the Collections tab.
              </Text>
            ) : (
              <ScrollView style={styles.list} bounces={false}>
                {editable.map((collection) => {
                  const selected = selectedIds.includes(collection.id);
                  return (
                    <TouchableOpacity
                      key={collection.id}
                      testID={`add-to-collection-${collection.id}`}
                      style={[styles.row, selected && styles.rowActive]}
                      onPress={() => {
                        fireHaptic('light');
                        toggle(collection.id);
                      }}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      accessibilityLabel={`Collection ${collection.name}`}
                      disabled={busy}
                    >
                      <Text
                        style={[styles.rowText, selected && styles.rowTextActive]}
                        numberOfLines={1}
                      >
                        {collection.name}
                      </Text>
                      {selected && <Text style={styles.check}>✓</Text>}
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            )}

            {hiddenSmartCount > 0 && (
              <Text style={styles.smartNote}>
                Smart collections refresh from a saved playlist — they cannot
                be filled by hand.
              </Text>
            )}

            <TouchableOpacity
              testID="add-to-collection-confirm"
              style={[styles.submit, (busy || selectedIds.length === 0) && styles.submitDisabled]}
              onPress={handleAdd}
              disabled={busy || selectedIds.length === 0}
              accessibilityRole="button"
              accessibilityLabel={confirmLabel}
            >
              <Text style={styles.submitText}>{confirmLabel}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.cancel} onPress={onClose} disabled={busy}>
              <Text style={styles.cancelText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </ModalSheet>
      </TouchableOpacity>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  card: {
    backgroundColor: '#1a1a2e',
    borderRadius: 16,
    padding: 24,
    width: '85%',
  },
  title: {
    color: '#fff',
    fontSize: 20,
    fontWeight: '600',
    marginBottom: 16,
    textAlign: 'center',
  },
  list: {
    maxHeight: 260,
    marginBottom: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 8,
    backgroundColor: '#2d2d44',
    marginBottom: 8,
  },
  rowActive: {
    backgroundColor: '#0066cc',
  },
  rowText: {
    color: '#ccc',
    fontSize: 15,
    flex: 1,
  },
  rowTextActive: {
    color: '#fff',
    fontWeight: '600',
  },
  check: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
    marginLeft: 8,
  },
  empty: {
    color: '#888',
    fontSize: 14,
    marginBottom: 16,
    textAlign: 'center',
  },
  smartNote: {
    color: '#888',
    fontSize: 12,
    marginBottom: 12,
  },
  submit: {
    backgroundColor: '#0066cc',
    borderRadius: 8,
    padding: 14,
    alignItems: 'center',
  },
  submitDisabled: {
    opacity: 0.5,
  },
  submitText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  cancel: {
    padding: 14,
    alignItems: 'center',
  },
  cancelText: {
    color: '#888',
    fontSize: 16,
  },
});

export default AddToCollectionSheet;
