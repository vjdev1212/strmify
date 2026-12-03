import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { styles } from './styles';

interface LogLine {
    time: string;
    text: string;
}

export default function PlayerLoadingLog({ message, torrentStats }: { message?: string; torrentStats?: string }) {
    const [history, setHistory] = useState<{
        message?: string;
        torrentStats?: string;
        lines: LogLine[];
    }>({ lines: [] });

    useEffect(() => {
        setHistory(previous => {
            const updates = [
                message !== previous.message ? message : undefined,
                torrentStats !== previous.torrentStats ? torrentStats : undefined,
            ].filter((text): text is string => !!text?.trim());
            if (!updates.length && previous.lines.length) return previous;
            const now = new Date();
            const time = [now.getHours(), now.getMinutes(), now.getSeconds()]
                .map(value => String(value).padStart(2, '0')).join(':');
            const lines = updates.length ? updates.flatMap(update => update.split('\n')) : ['Loading stream…'];
            return {
                message, torrentStats,
                lines: [...previous.lines, ...lines.map(text => ({ time, text }))].slice(-6),
            };
        });
    }, [message, torrentStats]);

    return <View pointerEvents="none" style={styles.playerLoadingLog}>
        {history.lines.map((line, index) => <Text
            key={`${index}:${line.time}:${line.text}`}
            style={[styles.playerLoadingLogLine, { opacity: index === history.lines.length - 1 ? 1 : 0.65 }]}
            numberOfLines={2}
            accessibilityLiveRegion={index === history.lines.length - 1 ? 'polite' : 'none'}
        >
            {line.time}  {line.text}
        </Text>)}
    </View>;
}
