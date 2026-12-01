import { Ionicons } from '@expo/vector-icons';

export default function PlaybackSourceIndicator({ videoUrl }: { videoUrl: string }) {
    const local = /^(?:file|content):\/\//i.test(videoUrl);
    if (local || !videoUrl) return null;
    return <Ionicons
        name="cloud-outline"
        size={18}
        color="#ffffff"
        accessible
        accessibilityRole="image"
        accessibilityLabel="Online playback: network stream"
    />;
}
