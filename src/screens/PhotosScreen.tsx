/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/PhotosScreen.tsx
import React, { useEffect, useState } from 'react';
import {
  View,
  FlatList,
  StyleSheet,
  Text,
  TouchableOpacity,
  Image,
  useWindowDimensions,
} from 'react-native';
import { useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { usePhotoStore } from '../stores/usePhotoStore';
import { useFocusRefetch } from '../utils/useFocusRefetch';
import type { RootStackParamList } from '../types/navigation';
import type { Library } from '../types/media';
import type { PhotoAlbum } from '../types/photo';
import { SafeContainer } from '../components/layout';
import { LoadingSpinner } from '../components/ui/LoadingSpinner';
import { ErrorView } from '../components/ui/ErrorView';
import { EmptyState } from '../components/ui/EmptyState';
import { LocalPlaceholder } from '../components/ui/LocalPlaceholder';
import { firstUsableUri } from '../utils/mediaFallback';
import {
  albumGridTitle,
  photoCountLabel,
} from './photos/photoScreenHelpers';
import { searchGridColumns } from './search/searchScreenHelpers';

type PhotosNavigationProp = NativeStackNavigationProp<any>;
type PhotosRouteProp = RouteProp<RootStackParamList, 'Photos'>;

// M-MOBILE-42 (review mobile__crossfe): the old remote `PLACEHOLDER` image
// uri is gone — a missing cover renders the local tile instead.
// S-ui-42 (phlix-mobile-ui-071): the fixed GRID_COLUMNS=2 is gone too — the
// count now follows the live window width through the shared
// `searchGridColumns` seam (photoGridColumns.test.ts pins the conduit).
const GRID_GAP = 12;

const PhotosScreen: React.FC = () => {
  const navigation = useNavigation<PhotosNavigationProp>();
  const route = useRoute<PhotosRouteProp>();
  const paramLibraryId = route.params?.libraryId;
  const { width } = useWindowDimensions();

  const photoLibraries = usePhotoStore((s) => s.photoLibraries);
  const librariesLoading = usePhotoStore((s) => s.librariesLoading);
  const librariesError = usePhotoStore((s) => s.librariesError);
  const selectedLibraryId = usePhotoStore((s) => s.selectedLibraryId);
  const setSelectedLibraryId = usePhotoStore((s) => s.setSelectedLibraryId);
  const loadPhotoLibraries = usePhotoStore((s) => s.loadPhotoLibraries);

  const albums = usePhotoStore((s) => s.albums);
  const albumsLoading = usePhotoStore((s) => s.albumsLoading);
  const albumsError = usePhotoStore((s) => s.albumsError);
  const loadAlbums = usePhotoStore((s) => s.loadAlbums);

  // The library actually in use: route param wins, else the store selection.
  const [chosenId, setChosenId] = useState<string | null>(
    paramLibraryId ?? null
  );

  // If a libraryId arrived via params, use it; otherwise discover libraries.
  useEffect(() => {
    if (paramLibraryId) {
      setChosenId(paramLibraryId);
      return;
    }
    loadPhotoLibraries();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paramLibraryId]);

  // When no param and the store auto-selected (single library), adopt it.
  useEffect(() => {
    if (!paramLibraryId && selectedLibraryId) {
      setChosenId(selectedLibraryId);
    }
  }, [paramLibraryId, selectedLibraryId]);

  // Load albums whenever the chosen library changes.
  useEffect(() => {
    if (chosenId) {
      loadAlbums(chosenId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chosenId]);

  // M-MOBILE-17: photo libraries/albums are server content; the chosen-id
  // effect only fires on ID change, so re-focus re-pulls the current set.
  useFocusRefetch(() => {
    if (chosenId) {
      loadAlbums(chosenId);
    } else {
      loadPhotoLibraries();
    }
  });

  const handlePickLibrary = (lib: Library) => {
    setSelectedLibraryId(lib.id);
    setChosenId(lib.id);
  };

  const handleAlbumPress = (album: PhotoAlbum) => {
    if (!chosenId) {
      return;
    }
    navigation.navigate('PhotoAlbum', {
      albumId: album.id,
      libraryId: chosenId,
      title: albumGridTitle(album),
    });
  };

  // ── No library chosen yet → library discovery UI ────────────────────────
  if (!chosenId) {
    if (librariesLoading && photoLibraries.length === 0) {
      return <LoadingSpinner fullScreen />;
    }
    if (librariesError && photoLibraries.length === 0) {
      return (
        <ErrorView message={librariesError} onRetry={loadPhotoLibraries} />
      );
    }
    if (photoLibraries.length === 0) {
      return (
        <SafeContainer edges={['top']}>
          <EmptyState
            icon="🖼️"
            title="No photo libraries"
            message="Your server doesn't have any photo libraries yet."
          />
        </SafeContainer>
      );
    }
    // Multiple libraries → picker.
    return (
      <SafeContainer edges={['top']}>
        <Text style={styles.pickerHeader}>Choose a photo library</Text>
        <FlatList
          data={photoLibraries}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.pickerContent}
          renderItem={({ item }) => (
            <TouchableOpacity
              style={styles.pickerRow}
              onPress={() => handlePickLibrary(item)}
            >
              <Text style={styles.pickerRowText}>{item.name}</Text>
            </TouchableOpacity>
          )}
        />
      </SafeContainer>
    );
  }

  // ── Album grid ──────────────────────────────────────────────────────────
  // S-ui-42: the column count is derived from the LIVE width via the shared
  // seam (phone 2 / small tablet 3 / large 4); cell width follows it.
  const columns = searchGridColumns(width);
  const cellWidth = (width - GRID_GAP * (columns + 1)) / columns;

  const renderAlbum = ({ item }: { item: PhotoAlbum }) => {
    // M-MOBILE-42: missing cover stays local — no third-party placeholder call.
    const cover = firstUsableUri(item.cover_photo?.thumbnail_url);
    return (
      <TouchableOpacity
        style={[styles.albumCell, { width: cellWidth }]}
        onPress={() => handleAlbumPress(item)}
      >
        {cover !== undefined ? (
          <Image
          resizeMethod="resize"
            source={{ uri: cover }}
            style={[styles.albumCover, { width: cellWidth, height: cellWidth }]}
          />
        ) : (
          <LocalPlaceholder
            kind="photo"
            style={[styles.albumCover, { width: cellWidth, height: cellWidth }]}
          />
        )}
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{photoCountLabel(item)}</Text>
        </View>
        <Text style={styles.albumTitle} numberOfLines={1}>
          {albumGridTitle(item)}
        </Text>
      </TouchableOpacity>
    );
  };

  if (albumsLoading && albums.length === 0) {
    return <LoadingSpinner fullScreen />;
  }
  if (albumsError && albums.length === 0) {
    return (
      <ErrorView
        message={albumsError}
        onRetry={() => chosenId && loadAlbums(chosenId)}
      />
    );
  }

  return (
    <SafeContainer edges={['top']}>
      <FlatList
        data={albums}
        keyExtractor={(item) => item.id}
        numColumns={columns}
        renderItem={renderAlbum}
        columnWrapperStyle={styles.columnWrapper}
        contentContainerStyle={styles.gridContent}
        ListEmptyComponent={
          !albumsLoading ? (
            <EmptyState
              icon="🖼️"
              title="No albums"
              message="No photos found in this library."
            />
          ) : undefined
        }
      />
    </SafeContainer>
  );
};

const styles = StyleSheet.create({
  pickerHeader: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '700',
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 8,
  },
  pickerContent: {
    padding: 16,
    flexGrow: 1,
  },
  pickerRow: {
    backgroundColor: '#1a1a2e',
    borderRadius: 8,
    paddingHorizontal: 16,
    paddingVertical: 16,
    marginBottom: 8,
  },
  pickerRowText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  gridContent: {
    padding: GRID_GAP,
    flexGrow: 1,
  },
  columnWrapper: {
    justifyContent: 'space-between',
    marginBottom: GRID_GAP,
  },
  albumCell: {
    borderRadius: 8,
    overflow: 'hidden',
  },
  albumCover: {
    borderRadius: 8,
    backgroundColor: '#2d2d44',
  },
  badge: {
    position: 'absolute',
    top: 8,
    right: 8,
    backgroundColor: 'rgba(0,0,0,0.7)',
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  badgeText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '600',
  },
  albumTitle: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
    marginTop: 6,
  },
});

export default PhotosScreen;
