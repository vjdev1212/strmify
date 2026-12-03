import { Colors } from "@/constants/theme";
import { Platform, StyleSheet } from "react-native";

export const styles = StyleSheet.create({
    // Container
    container: {
        flex: 1,
        backgroundColor: 'transparent',
    },

    // Video
    video: {
        width: '100%',
        height: '100%',
    },

    // Touch Area
    touchArea: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
    },

    // Controls Overlay
    controlsOverlay: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        justifyContent: 'space-between',
        zIndex: 100,
    },

    //Glass Effect
    glassIcon: {
        padding: 12,
        borderRadius: 100
    },
    glassSlider: {
        borderRadius: 100
    },
    glassTime: {
        paddingHorizontal: 10,
        paddingVertical: 8,
        borderRadius: 100
    },

    // Top Controls
    topControls: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        flexDirection: 'row',
        alignItems: 'center',
        paddingTop: 20,
        paddingHorizontal: '3%',
        paddingBottom: 20,
        zIndex: 100
    },

    backButton: {
        width: 48,
        height: 48,
        alignItems: 'center',
        justifyContent: 'center',
        marginLeft: 8,
        marginRight: 8,
    },

    titleContainer: {
        flex: 1,
        marginRight: 8,
    },

    titleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },

    torrentFileName: {
        color: '#cccccc',
        fontSize: 12,
        marginTop: 4,
    },

    titleText: {
        color: 'white',
        fontSize: 18,
        fontWeight: 500,
    },

    playerLoadingOverlay: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 110,
    },

    playerLoadingContent: {
        position: 'absolute',
        top: 0,
        bottom: 0,
        left: 0,
        right: 0,
        justifyContent: 'center',
        alignItems: 'center',
        paddingHorizontal: 24,
        pointerEvents: 'none',
    },

    playerLoadingLog: {
        position: 'absolute',
        right: '5%',
        top: 80,
        bottom: 24,
        width: '34%',
        maxWidth: 360,
        justifyContent: 'flex-end',
        gap: 6,
        overflow: 'hidden',
    },
    playerLoadingLogLine: {
        color: '#FFFFFF',
        fontSize: 11,
        lineHeight: 16,
        fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace' }),
        fontVariant: ['tabular-nums'],
        textShadowColor: 'rgba(0, 0, 0, 0.8)',
        textShadowOffset: { width: 0, height: 1 },
        textShadowRadius: 3,
    },

    topRightControls: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        borderRadius: 100,
        marginRight: 8,
        paddingHorizontal: 8,
        paddingVertical: 4,
    },

    controlButton: {
        width: 44,
        height: 44,
        alignItems: 'center',
        justifyContent: 'center',
    },

    // Center Controls
    centerControls: {
        position: 'absolute',
        top: '50%',
        left: 0,
        right: 0,
        transform: [{ translateY: -40 }],
        flexDirection: 'row',
        justifyContent: 'center',
        alignItems: 'center',
        zIndex: 100,
        gap: 10
    },

    skipButton: {
        marginHorizontal: 30,
        borderRadius: 25,
    },

    playButton: {
        borderRadius: 100,
    },

    bufferingButton: {
        padding: 12,
        borderRadius: 100,
    },

    disabledButton: {
        opacity: 0.5,
    },

    // Bottom Controls
    bottomControls: {
        position: 'absolute',
        bottom: 6,
        left: 0,
        right: 0,
        paddingTop: 20,
        marginHorizontal: '5%',
        zIndex: 100,
    },

    // Progress Bar
    torrentPlaybackStats: {
        alignSelf: 'flex-end',
        color: '#ffffff',
        borderRadius: 8,
        paddingHorizontal: 10,
        paddingTop: 6,
        paddingBottom: 0,
        marginRight: 10,
        maxWidth: '100%',
        textAlign: 'right',
        fontSize: 12,
        lineHeight: 22,
        fontVariant: ['tabular-nums'],
    },
    progressContainerWithMargin: {
        marginBottom: 15,
        paddingVertical: 6,
    },

    glassContainer: {
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 100,
        borderCurve: 'continuous',
    },

    solidGlassSurface: {
        backgroundColor: '#242424',
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.2)',
    },

    sliderRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 12,
    },

    progressSlider: {
        flex: 1,
        height: 32,
    },

    timeText: {
        color: 'white',
        fontSize: 14,
        marginHorizontal: 5,
        fontWeight: '500',
    },

    speedText: {
        color: Colors.text,
        fontSize: 14,
        fontWeight: '500',
        marginLeft: 12,
    },

    // Buffering
    bufferingContainer: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        justifyContent: 'center',
        alignItems: 'center',
        backgroundColor: 'rgba(0, 0, 0, 0.7)',
        zIndex: 10,
    },

    bufferingText: {
        color: 'white',
        fontSize: 16,
        marginTop: 8,
        fontWeight: 500,
    },

    // Content Fit Label
    contentFitLabelContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: 'rgba(0, 0, 0, 0.8)',
        paddingHorizontal: 20,
        paddingVertical: 12,
        borderRadius: 25,
    },

    contentFitLabelText: {
        color: 'white',
        fontSize: 16,
        fontWeight: '600',
        marginLeft: 8,
    },

    // Artwork Background
    artworkContainer: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 1,
    },

    artworkImage: {
        width: '100%',
        height: '100%',
    },

    artworkOverlay: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0
    },

    artworkLoadingOverlay: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        justifyContent: 'center',
        alignItems: 'center',
        zIndex: 2,
    },

    backButtonGradient: {
        padding: 8,
        borderRadius: 8,
    },

    loadingBackButtonContainer: {
        position: "absolute",
        top: 0,
        left: 0,
        right: 0,
        paddingTop: 20,
        paddingHorizontal: 20,
        zIndex: 1000,
        flexDirection: "row",
        alignItems: "center",
    },

    // Subtitle Display
    subtitleContainer: {
        position: 'absolute',
        bottom: 20,
        left: 20,
        right: 20,
        alignItems: 'center',
        zIndex: 5,
    },

    subtitleBackground: {
        maxWidth: '90%',
        borderRadius: 8,
        overflow: 'hidden',
    },

    blurView: {
        borderRadius: 8,
        overflow: 'hidden',
    },

    gradientOverlay: {
        paddingHorizontal: 16,
        paddingVertical: 7,
    },

    subtitleText: {
        color: '#fff',
        fontSize: 16,
        letterSpacing: 0.3,
        textAlign: 'center',
    },
    // Error Display
    errorContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        backgroundColor: 'black',
        padding: 20,
    },

    errorTitle: {
        color: '#ff6b6b',
        fontSize: 24,
        fontWeight: '600',
        marginTop: 16,
        marginBottom: 12,
        textAlign: 'center',
    },

    errorText: {
        color: 'rgba(255, 255, 255, 0.8)',
        fontSize: 16,
        textAlign: 'center',
        lineHeight: 24,
        marginBottom: 24,
    },

    retryButton: {
        backgroundColor: Colors.primary,
        paddingHorizontal: 24,
        paddingVertical: 12,
        borderRadius: 8,
    },

    retryButtonText: {
        color: 'white',
        fontSize: 16,
        fontWeight: '600',
    },

    errorBackButton: {
        position: 'absolute',
        top: 40,
        left: 20,
        padding: 8,
        zIndex: 1,
    },

    // Seek Feedback
    seekFeedback: {
        position: 'absolute',
        top: '40%',
        zIndex: 15,
        backgroundColor: 'rgba(0, 0, 0, 0.8)',
        borderRadius: 12,
        padding: 16,
    },

    seekFeedbackContent: {
        alignItems: 'center',
        justifyContent: 'center',
    },

    seekFeedbackText: {
        color: 'white',
        fontSize: 14,
        fontWeight: '600',
        marginTop: 8,
    },

    // Settings Panel (if needed for web)
    glassOverlay: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.8)',
        justifyContent: 'center',
        alignItems: 'center',
    },

    glassPanel: {
        backgroundColor: Colors.backgroundCard,
        borderRadius: 12,
        padding: 24,
        minWidth: 500,
        maxWidth: '90%',
        maxHeight: '75%',
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: 'rgba(255, 255, 255, 0.1)',
        shadowColor: '#000',
        shadowOffset: {
            width: 0,
            height: 4,
        },
        shadowOpacity: 0.3,
        shadowRadius: 8,
        elevation: 8,
    },

    panelTitle: {
        color: 'white',
        fontSize: 20,
        fontWeight: '600',
        marginBottom: 20,
        textAlign: 'center',
    },

    settingsContent: {
        maxHeight: 300,
    },

    settingOption: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        backgroundColor: 'rgba(142, 142, 142, 0.1)',
        paddingHorizontal: 16,
        paddingVertical: 12,
        borderRadius: 12,
        marginBottom: 8,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: 'rgba(255, 255, 255, 0.1)',
    },

    settingOptionSelected: {
        backgroundColor: Colors.primaryMuted,
        borderColor: Colors.primaryBorder,
    },

    settingOptionText: {
        color: 'white',
        fontSize: 16,
        fontWeight: 500,
    },

    speedOptionsGrid: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        justifyContent: 'center',
        gap: 12,
    },

    speedOption: {
        backgroundColor: 'rgba(255, 255, 255, 0.1)',
        paddingHorizontal: 16,
        paddingVertical: 10,
        borderRadius: 12,
        minWidth: 60,
        alignItems: 'center',
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.1)',
    },

    speedOptionSelected: {
        backgroundColor: Colors.primaryMuted,
        borderColor: Colors.primaryBorder,
    },

    speedOptionText: {
        color: 'white',
        fontSize: 14,
        fontWeight: 500,
    },

    speedOptionTextSelected: {
        fontWeight: '700',
        color: Colors.primary,
    },

    loadingContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 16,
        paddingVertical: 8,
    },

    loadingText: {
        color: 'rgba(255, 255, 255, 0.7)',
        fontSize: 14,
        marginLeft: 8,
    },

    noTracksText: {
        color: 'rgba(255, 255, 255, 0.6)',
        fontSize: 16,
        textAlign: 'center',
        paddingVertical: 20,
    },

    subtitleOptionContent: {
        flex: 1,
    },

    subtitleSourceText: {
        color: 'rgba(255, 255, 255, 0.5)',
        fontSize: 12,
        marginTop: 2,
    },

    gestureZoneLeft: {
        position: 'absolute',
        left: 0,
        top: 0,
        bottom: 0,
        width: '25%',
        zIndex: 10,
        justifyContent: 'center',
        alignItems: 'flex-start',
        paddingLeft: '5%',
    },
    gestureZoneRight: {
        position: 'absolute',
        right: 0,
        top: 0,
        bottom: 0,
        width: '25%',
        zIndex: 10,
        justifyContent: 'center',
        alignItems: 'flex-end',
        paddingRight: '5%',
    },
    gesturePill: {
        width: 40,
        height: 150,
        borderRadius: 24,
        backgroundColor: 'rgba(0,0,0,0.55)',
        alignItems: 'center',
        paddingVertical: 10,
        gap: 8,
    },
    pillIcon: {
        marginTop: 2,
    },
    pillTrack: {
        flex: 1,
        width: 4,
        borderRadius: 2,
        backgroundColor: 'rgba(255,255,255,0.25)',
        overflow: 'hidden',
        justifyContent: 'flex-end',
    },
    pillFill: {
        width: '100%',
        borderRadius: 2,
        backgroundColor: '#ffffff',
    },
    pillPercent: {
        color: '#ffffff',
        fontSize: 10,
        marginBottom: 2,
        opacity: 0.85,
    },
});
