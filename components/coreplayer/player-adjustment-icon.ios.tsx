import { Host } from '@expo/ui';
import { Image } from '@expo/ui/swift-ui';
import { frame } from '@expo/ui/swift-ui/modifiers';
import { View } from 'react-native';

export default function PlayerAdjustmentIcon({ kind, muted = false }: { kind: 'brightness' | 'volume'; muted?: boolean }) {
    return <View style={{ alignSelf: 'stretch', height: 24, alignItems: 'center', justifyContent: 'center' }}>
        <Host matchContents alignment="center" ignoreSafeArea="all">
            <Image systemName={kind === 'brightness' ? 'sun.max.fill' : muted ? 'speaker.slash.fill' : 'speaker.wave.2.fill'} size={18} color="white"
                modifiers={[frame({ width: 24, height: 24, alignment: 'center' })]} />
        </Host>
    </View>;
}
