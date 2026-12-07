import React, { useEffect, useRef } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { iosDownloads } from '@/clients/iosDownloads';
import { showAlert } from '@/utils/platform';
import { useTheme } from '@/context/ThemeContext';

export default function DownloadActionScreen() {
  const { id, action } = useLocalSearchParams<{ id?: string; action?: string }>();
  const router = useRouter();
  const { colors } = useTheme();
  const handled = useRef(false);
  useEffect(() => {
    if (handled.current) return;
    handled.current = true;
    void (async () => {
      try {
        if (!iosDownloads || typeof id !== 'string' ||
          (action !== 'pause' && action !== 'resume' && action !== 'cancel')) {
          throw new Error('This download action is unavailable.');
        }
        if (action === 'cancel') {
          const confirmed = await new Promise<boolean>(resolve => showAlert('Cancel download?',
            'Stops this download. Torrent files are kept; partial direct-download files are removed.', [
              { text: 'Keep downloading', style: 'cancel', onPress: () => resolve(false) },
              { text: 'Cancel download', style: 'destructive', onPress: () => resolve(true) },
            ]));
          if (!confirmed) return;
        }
        await iosDownloads.action(id, action);
      } catch {
        showAlert('Download action failed', 'Open the download menu in Library to retry.');
      } finally {
        router.replace({ pathname: '/(tabs)/library', params: { section: 'downloads' } });
      }
    })();
  }, [id, action, router]);
  return <View style={{ flex: 1, backgroundColor: colors.background, justifyContent: 'center' }}>
    <ActivityIndicator color={colors.primary} accessibilityLabel="Updating download" />
  </View>;
}
