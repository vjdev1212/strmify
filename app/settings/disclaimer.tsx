import React from 'react';
import { SettingsPage, SettingsRow, SettingsSection } from '@vjdev1212/media-ui-kit';

export default function DisclaimerScreen() {
  return (
    <SettingsPage hideScrollIndicator>
      <SettingsSection title="About Strmify">
        <SettingsRow
          title="Purpose"
          detail="Strmify helps you discover movies and TV shows and play content from sources you choose. The developer does not host or supply video content. Streaming and downloads may store data on your device."
          detailSameFont
          isLast
        />
      </SettingsSection>
      <SettingsSection title="Torrent streaming">
        <SettingsRow
          title="Peer-to-peer sharing"
          detail="Torrent streaming downloads and uploads data directly between users. Other peers can see your connection's IP address. Use this feature at your own risk and only for content you are authorized to access and share."
          detailSameFont
          isLast
        />
      </SettingsSection>
      <SettingsSection title="Your responsibility">
        <SettingsRow
          title="Legal compliance"
          detail="Laws and content rights vary by country and region. You are responsible for following the laws and license terms that apply where you use Strmify, including when streaming, downloading, or sharing content."
          detailSameFont
          isLast
        />
      </SettingsSection>
      <SettingsSection title="Third-party content">
        <SettingsRow
          title="Not endorsed"
          detail="Add-ons and external sources are provided by third parties. Their availability in Strmify does not imply endorsement or permission to use their content. Strmify does not promote piracy or unauthorized access or sharing."
          detailSameFont
          isLast
        />
      </SettingsSection>
      <SettingsSection title="Data privacy">
        <SettingsRow
          title="On-device data"
          detail="Your settings, watch history, watchlists, and download records stay on your device. Strmify does not automatically send these records to external services."
          detailSameFont
          isLast
        />
      </SettingsSection>
      <SettingsSection title="Developer responsibility">
        <SettingsRow
          title="Limits of responsibility"
          detail="The developer does not control third-party add-ons, sources, or content and cannot guarantee their safety, availability, or accuracy. To the extent permitted by applicable law, the developer is not responsible for misuse of Strmify or resulting losses or legal consequences."
          detailSameFont
          isLast
        />
      </SettingsSection>
    </SettingsPage>
  );
}
