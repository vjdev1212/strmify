export interface PlayerTrackMetadata {
    id?: number;
    index?: number;
    title?: string;
    label?: string;
    name?: string;
    language?: string;
    languageCode?: string;
    codec?: string;
    type?: string;
    bitrate?: number;
    channels?: number;
    sampleRate?: number;
    forced?: boolean;
    hearingImpaired?: boolean;
}

const languages = (() => {
    try { return new Intl.DisplayNames(['en'], { type: 'language' }); }
    catch { return undefined; }
})();

export function formatTrackLabel(track: PlayerTrackMetadata, fallback: string): string {
    const parts: string[] = [];
    const add = (value?: string) => {
        const text = value?.trim();
        if (text && !parts.some(part => part.toLowerCase().includes(text.toLowerCase()))) parts.push(text);
    };
    add(track.title || track.label || track.name);
    const language = track.languageCode || track.language;
    if (language && !['und', 'unknown'].includes(language.toLowerCase())) {
        try { add(languages?.of(language.replace(/_/g, '-')) || language); }
        catch { add(language); }
    }
    if (!parts.length) add(fallback);
    const codec = track.codec || track.type;
    if (codec) {
        const formats: Record<string, string> = {
            'audio/mp4a-latm': 'AAC', mp4a: 'AAC', 'audio/ac3': 'AC-3',
            'audio/eac3': 'E-AC-3', 'audio/opus': 'Opus',
            'application/x-subrip': 'SRT', 'text/vtt': 'VTT',
            'application/ttml+xml': 'TTML',
        };
        add(formats[codec.toLowerCase()] || codec.toUpperCase());
    }
    if (track.channels && track.channels > 0) add(`${track.channels} ${track.channels === 1 ? 'channel' : 'channels'}`);
    if (track.sampleRate && Number.isFinite(track.sampleRate) && track.sampleRate > 0) add(`${Number((track.sampleRate / 1000).toFixed(1))} kHz`);
    if (track.bitrate && Number.isFinite(track.bitrate) && track.bitrate > 0) add(`${Math.round(track.bitrate / 1000)} kbps`);
    if (track.forced) add('Forced');
    if (track.hearingImpaired) add('SDH');
    return parts.join(' · ');
}
