import React, { memo, useEffect, useMemo, useState } from 'react';
import { Image, StyleSheet } from 'react-native';
import { PosterArtwork } from '@vjdev1212/media-ui-kit';
import { getCachedPoster, peekCachedPoster } from '@/clients/posterCache';

// Only artwork changes render this subtree; download progress does not.
const LibraryPoster = memo(function LibraryPoster({ uri, borderRadius = 12 }: { uri: string; borderRadius?: number }) {
  const [cached, setCached] = useState<{ original: string; uri: string } | undefined>(() => {
    const localUri = peekCachedPoster(uri);
    return localUri ? { original: uri, uri: localUri } : undefined;
  });
  useEffect(() => {
    let mounted = true;
    void getCachedPoster(uri).then(localUri => {
      if (mounted) setCached(previous => previous?.original === uri && previous.uri === localUri
        ? previous : { original: uri, uri: localUri });
    });
    return () => { mounted = false; };
  }, [uri]);

  const resolved = cached?.original === uri ? cached.uri : undefined;
  const source = useMemo(() => resolved ? { uri: resolved, cache: 'force-cache' as const } : undefined, [resolved]);
  return <PosterArtwork key={uri} style={styles.image} borderRadius={borderRadius}>
    {onImageLoad => source ? <Image
      source={source}
      onLoad={onImageLoad}
      onError={() => {
        if (resolved !== uri) setCached({ original: uri, uri });
      }}
      resizeMethod="resize"
      resizeMode="cover"
      style={styles.image}
      accessible={false}
    /> : null}
  </PosterArtwork>;
});

const styles = StyleSheet.create({ image: { width: '100%', height: '100%' } });
export default LibraryPoster;
