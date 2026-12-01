import React from 'react';
import { Linking } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SettingsPage, SettingsRow, SettingsSection } from '@vjdev1212/media-ui-kit';
import { settingsIconColors } from '@/constants/theme';
import { showAlert } from '@/utils/platform';

async function openCredit(url: string) {
  try {
    await Linking.openURL(url);
  } catch {
    showAlert('Unable to open link', 'Please try again later.');
  }
}

export default function CreditsScreen() {
  return (
    <SettingsPage hideScrollIndicator>
      <SettingsSection title="Credits">
        <SettingsRow
          title="The Movie Database (TMDB)"
          detail="Movie and TV information, posters, and artwork."
          leading={<Ionicons name="film-outline" size={20} color={settingsIconColors.action} />}
          trailing={<Ionicons name="open-outline" size={17} color={settingsIconColors.neutral} />}
          onPress={() => void openCredit('https://www.themoviedb.org')}
        />
        <SettingsRow
          title="rqbit"
          detail="On-device torrent streaming and downloads."
          leading={<Ionicons name="magnet-outline" size={20} color={settingsIconColors.action} />}
          trailing={<Ionicons name="open-outline" size={17} color={settingsIconColors.neutral} />}
          onPress={() => void openCredit('https://github.com/ikatson/rqbit')}
          isLast
        />
      </SettingsSection>
    </SettingsPage>
  );
}
