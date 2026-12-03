/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/RecommendationsScreen.tsx
import React, { useEffect, useState } from 'react';
import { View, FlatList, StyleSheet, Text } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import apiClient, { apiErrorMessage } from '../api/client'; // S-ui-03 (phlix-mobile-ui-003)
import { useFocusRefetch } from '../utils/useFocusRefetch';
import { useSequencedLoader } from '../utils/useSequencedLoader';
import type { UserRecommendation } from '../types/contracts';
import { SafeContainer } from '../components/layout';
import RecommendationCard from '../components/media/RecommendationCard';
import { LoadingSpinner } from '../components/ui/LoadingSpinner';
import { ErrorView } from '../components/ui/ErrorView';

type NavigationProp = NativeStackNavigationProp<any>;

const RecommendationsScreen: React.FC = () => {
  const navigation = useNavigation<NavigationProp>();
  const [items, setItems] = useState<UserRecommendation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // S-ui-20 (phlix-mobile-ui-025/026): focus-refetch and pull-style reloads
  // can overlap; the generation guard keeps a stale recommendation list from
  // painting over a newer one.
  const recommendationsLoader = useSequencedLoader();

  useEffect(() => {
    loadRecommendations();
    // S-ui-20 fix: mount-only load. loadRecommendations is a plain per-render
    // const capturing the stable recommendationsLoader guard; adding it to deps
    // would re-fire the effect every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadRecommendations = async () => {
    const generation = recommendationsLoader.nextGeneration();
    try {
      setError(null);
      const data = await apiClient.get<{ recommendations: UserRecommendation[] }>(
        '/me/recommendations',
        { params: { limit: 20 } }
      );
      if (!recommendationsLoader.isCurrent(generation)) {
        return; // A newer load owns the rail now; this response is discarded.
      }
      setItems(data.recommendations ?? []);
    } catch (e) {
      if (!recommendationsLoader.isCurrent(generation)) {
        return; // A superseded failure must not blank a newer payload.
      }
      setError(apiErrorMessage(e, 'Failed to load recommendations'));
    } finally {
      // A superseded request must not clear the spinner a newer one owns.
      if (recommendationsLoader.isCurrent(generation)) {
        setLoading(false);
      }
    }
  };

  // M-MOBILE-17: the server recomputes recommendations as other devices
  // watch; re-focus re-pulls the rail list (loader never re-arms cold-start
  // loading, so no spinner flash).
  useFocusRefetch(loadRecommendations);

  // S-mobile-once-15 (finding phlix-mobile-once-028): the press routes to
  // MediaDetail, NOT straight to Player — a series recommendation loses its
  // episode chooser on the old path (and films skip the detail-then-play
  // flow every other discovery card gets). The recommendation `id` is the
  // media item id, the same key Home's rails hand MediaDetail.
  const handlePress = (id: string) => {
    navigation.navigate('MediaDetail', { itemId: id });
  };

  if (loading) {
    return <SafeContainer><LoadingSpinner fullScreen /></SafeContainer>;
  }

  if (error) {
    return <SafeContainer><ErrorView message={error} onRetry={loadRecommendations} /></SafeContainer>;
  }

  return (
    <SafeContainer edges={['top']}>
      <View style={styles.container}>
        <Text style={styles.title}>For You</Text>
        {items.length === 0 ? (
          <Text style={styles.empty}>No recommendations yet. Start watching to get personalized suggestions!</Text>
        ) : (
          <FlatList
            data={items}
            horizontal
            showsHorizontalScrollIndicator={false}
            keyExtractor={(item) => item.id}
            contentContainerStyle={styles.list}
            renderItem={({ item }) => (
              <RecommendationCard item={item} onPress={handlePress} />
            )}
          />
        )}
      </View>
    </SafeContainer>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0f0f1a',
    paddingTop: 16,
  },
  title: {
    color: '#fff',
    fontSize: 24,
    fontWeight: 'bold',
    marginBottom: 16,
    marginHorizontal: 16,
  },
  list: {
    paddingHorizontal: 16,
  },
  empty: {
    color: '#888',
    fontSize: 14,
    textAlign: 'center',
    marginTop: 40,
    marginHorizontal: 32,
  },
});

export default RecommendationsScreen;
