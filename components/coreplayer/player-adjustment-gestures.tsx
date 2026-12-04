import { useCallback, useEffect, useMemo, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ScreenOrientation from 'expo-screen-orientation';
import { GlassView } from 'expo-glass-effect';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedReaction, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { styles } from './styles';
import PlayerAdjustmentIcon from './player-adjustment-icon';

interface Props {
    brightness: number;
    volume: number;
    onBrightnessChange: (value: number) => void;
    onVolumeChange: (value: number) => void;
    onTap: () => void;
}

export default function PlayerAdjustmentGestures({ brightness, volume, onBrightnessChange, onVolumeChange, onTap }: Props) {
    const insets = useSafeAreaInsets();
    const [orientation, setOrientation] = useState(ScreenOrientation.Orientation.UNKNOWN);
    useEffect(() => {
        if (Platform.OS !== 'ios' || Platform.isPad) return;
        let active = true;
        let receivedEvent = false;
        const subscription = ScreenOrientation.addOrientationChangeListener(event => {
            receivedEvent = true;
            if (active) setOrientation(event.orientationInfo.orientation);
        });
        void ScreenOrientation.getOrientationAsync().then(value => {
            if (active && !receivedEvent) setOrientation(value);
        }).catch(() => {});
        return () => {
            active = false;
            ScreenOrientation.removeOrientationChangeListener(subscription);
        };
    }, []);
    // Expo uses interface orientation on iOS: landscape-right puts the camera on the left.
    const leftInset = orientation === ScreenOrientation.Orientation.LANDSCAPE_RIGHT ? Math.max(30, insets.left + 12) : 30;
    const rightInset = orientation === ScreenOrientation.Orientation.LANDSCAPE_LEFT ? Math.max(30, insets.right + 12) : 30;
    const width = useSharedValue(0);
    const side = useSharedValue(0);
    const start = useSharedValue(0);
    const light = useSharedValue(brightness);
    const sound = useSharedValue(volume);
    const [activeAdjustment, setActiveAdjustment] = useState(0);
    const [percent, setPercent] = useState({ brightness: Math.round(brightness * 100), volume: Math.round(volume * 100) });

    useEffect(() => { light.set(brightness); }, [brightness, light]);
    useEffect(() => { sound.set(volume); }, [volume, sound]);

    const applyAdjustment = useCallback((which: number, value: number) => {
        if ((which !== 1 && which !== 2) || !Number.isFinite(value)) return;
        const level = value / 100;
        if (which === 1) {
            onBrightnessChange(level);
            setPercent(previous => ({ ...previous, brightness: value }));
        } else {
            onVolumeChange(level);
            setPercent(previous => ({ ...previous, volume: value }));
        }
    }, [onBrightnessChange, onVolumeChange]);

    // Cross to the native command bridge only when the displayed percentage changes.
    useAnimatedReaction(
        () => ({ side: side.get(), value: Math.round((side.get() === 1 ? light.get() : sound.get()) * 100) }),
        (current, previous) => {
            if (current.side !== previous?.side) {
                scheduleOnRN(setActiveAdjustment, current.side);
            }
            if (current.side && (current.side !== previous?.side || current.value !== previous?.value)) {
                scheduleOnRN(applyAdjustment, current.side, current.value);
            }
        },
        [applyAdjustment],
    );

    const gesture = useMemo(() => {
        const pan = Gesture.Pan()
            .activeOffsetY([-10, 10])
            .failOffsetX([-20, 20])
            .onTouchesDown((event, manager) => {
                'worklet';
                const x = event.allTouches[0]?.x;
                if (x === undefined || width.get() <= 0 || (x > width.get() * 0.3 && x < width.get() * 0.7)) manager.fail();
            })
            .onStart(event => {
                'worklet';
                side.set(event.x <= width.get() * 0.3 ? 1 : 2);
                start.set(side.get() === 1 ? light.get() : sound.get());
            })
            .onUpdate(event => {
                'worklet';
                const value = Math.max(0, Math.min(1, start.get() - event.translationY / 250));
                if (side.get() === 1) light.set(value);
                else sound.set(value);
            })
            .onEnd(() => {
                'worklet';
                const which = side.get();
                if (which) scheduleOnRN(applyAdjustment, which, Math.round((which === 1 ? light.get() : sound.get()) * 100));
            })
            .onFinalize(() => {
                'worklet';
                side.set(0);
            });
        const tap = Gesture.Tap().maxDistance(10).onEnd((_event, success) => {
            'worklet';
            if (success) scheduleOnRN(onTap);
        });
        return Gesture.Exclusive(pan, tap);
    }, [light, sound, side, start, width, onTap, applyAdjustment]);

    const brightnessFillStyle = useAnimatedStyle(() => ({ height: `${light.get() * 100}%` as `${number}%` }));
    const volumeFillStyle = useAnimatedStyle(() => ({ height: `${sound.get() * 100}%` as `${number}%` }));

    return <GestureDetector gesture={gesture}>
        <View style={styles.touchArea} onLayout={event => width.set(event.nativeEvent.layout.width)}>
            <View pointerEvents="none" style={[styles.gestureZoneLeft, { paddingLeft: leftInset }]}
                accessible accessibilityRole="adjustable" accessibilityLabel="Screen brightness"
                accessibilityValue={{ min: 0, max: 100, now: percent.brightness }}
                accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
                onAccessibilityAction={event => {
                    const value = Math.max(0, Math.min(100, Math.round(light.get() * 100) + (event.nativeEvent.actionName === 'increment' ? 5 : -5)));
                    light.set(value / 100);
                    applyAdjustment(1, value);
                }}>
                {activeAdjustment === 1 && <GlassView glassEffectStyle="clear" style={adjustmentStyles.container}>
                  <View style={adjustmentStyles.content}>
                    <PlayerAdjustmentIcon kind="brightness" />
                    <View style={styles.pillTrack}>
                        <Animated.View style={[styles.pillFill, brightnessFillStyle]} />
                    </View>
                    <Text style={[styles.pillPercent, adjustmentStyles.percent]}>{percent.brightness}%</Text>
                  </View>
                </GlassView>}
            </View>
            <View pointerEvents="none" style={[styles.gestureZoneRight, { paddingRight: rightInset }]}
                accessible accessibilityRole="adjustable" accessibilityLabel="Playback volume"
                accessibilityValue={{ min: 0, max: 100, now: percent.volume }}
                accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
                onAccessibilityAction={event => {
                    const value = Math.max(0, Math.min(100, Math.round(sound.get() * 100) + (event.nativeEvent.actionName === 'increment' ? 5 : -5)));
                    sound.set(value / 100);
                    applyAdjustment(2, value);
                }}>
                {activeAdjustment === 2 && <GlassView glassEffectStyle="clear" style={adjustmentStyles.container}>
                  <View style={adjustmentStyles.content}>
                    <PlayerAdjustmentIcon kind="volume" muted={percent.volume === 0} />
                    <View style={styles.pillTrack}>
                        <Animated.View style={[styles.pillFill, volumeFillStyle]} />
                    </View>
                    <Text style={[styles.pillPercent, adjustmentStyles.percent]}>{percent.volume}%</Text>
                  </View>
                </GlassView>}
            </View>
        </View>
    </GestureDetector>;
}

const adjustmentStyles = StyleSheet.create({
    container: {
        width: 48,
        height: 180,
        borderRadius: 24,
    },
    content: {
        flex: 1,
        alignItems: 'center',
        paddingVertical: 10,
        gap: 8,
    },
    percent: {
        width: '100%',
        textAlign: 'center',
        fontVariant: ['tabular-nums'],
    },
});
