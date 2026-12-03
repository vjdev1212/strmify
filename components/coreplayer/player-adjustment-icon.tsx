import { MaterialIcons } from '@expo/vector-icons';

export default function PlayerAdjustmentIcon({ kind, muted = false }: { kind: 'brightness' | 'volume'; muted?: boolean }) {
    return <MaterialIcons name={kind === 'brightness' ? 'brightness-7' : muted ? 'volume-off' : 'volume-up'} size={20} color="white"
        style={{ alignSelf: 'stretch', height: 24, lineHeight: 24, textAlign: 'center' }} />;
}
