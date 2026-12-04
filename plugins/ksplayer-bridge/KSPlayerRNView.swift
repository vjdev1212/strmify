import UIKit
import AVKit
import MediaPlayer
import React
import KSPlayer

private final class HiddenAdjustmentIndicator: UIView, BrightnessVolumeViewProtocol {
    func setProgress(_ progress: Float, type: UInt) {}
    func move(to view: UIView) {}
}

@objc(KSPlayerRNView)
class KSPlayerRNView: UIView {

    @objc var mediaTitle: String = "" { didSet { updateNowPlaying() } }
    @objc var mediaSubtitle: String = "" { didSet { updateNowPlaying() } }
    @objc var artworkUrl: String = "" {
        didSet { if artworkUrl != oldValue { loadNowPlayingArtwork() } }
    }

    @objc var url: String = "" {
        didSet {
            guard !url.isEmpty, url != oldValue else { return }
            loadVideo()
        }
    }

    @objc var headers: NSDictionary = [:] {
        didSet {
            guard !headers.isEqual(oldValue) else { return }
            loadVideo()
        }
    }

    @objc var paused: Bool = false {
        didSet {
            if paused { playerView.pause() } else { playerView.play() }
            updateNowPlaying()
        }
    }

    @objc var muted: Bool = false {
        didSet { playerView.playerLayer?.player.isMuted = muted }
    }

    @objc var rate: Float = 1.0 {
        didSet {
            playerView.playerLayer?.player.playbackRate = rate
            updateNowPlaying()
        }
    }

    @objc var resizeMode: String = "cover" {
        didSet { applyResizeMode() }
    }

    @objc var pictureInPictureEnabled: Bool = true {
        didSet { configurePictureInPicture() }
    }

    @objc var onLoad: RCTDirectEventBlock?
    @objc var onProgress: RCTDirectEventBlock?
    @objc var onEnd: RCTDirectEventBlock?
    @objc var onError: RCTDirectEventBlock?
    @objc var onBuffer: RCTDirectEventBlock?
    @objc var onReadyForDisplay: RCTDirectEventBlock?
    @objc var onAudioTracks: RCTDirectEventBlock?
    @objc var onTextTracks: RCTDirectEventBlock?
    @objc var onSubtitleText: RCTDirectEventBlock?
    @objc var onPlaybackStateChanged: RCTDirectEventBlock?

    private var hasSetup = false
    private var lastReportedTime: Double = -1
    private var lastSubtitleText: String = ""
    private var volumeView: MPVolumeView?
    private var artworkTask: URLSessionDataTask?
    private var nowPlayingArtwork: MPMediaItemArtwork?
    private var lastNowPlayingSecond: Double = -1
    private var isDisposed = false
    private var originalBrightness: CGFloat?
    private var originalAdjustmentIndicator: (UIView & BrightnessVolumeViewProtocol)?
    private let hiddenAdjustmentIndicator = HiddenAdjustmentIndicator()

    private lazy var playerView: IOSVideoPlayerView = {
        let view = IOSVideoPlayerView()
        view.translatesAutoresizingMaskIntoConstraints = false
        view.toolBar.isHidden = true
        view.navigationBar.isHidden = true
        return view
    }()

    // MARK: - Brightness / Volume

    func setBrightness(_ value: CGFloat) {
        guard !isDisposed, value.isFinite else { return }
        if originalBrightness == nil { originalBrightness = UIScreen.main.brightness }
        UIScreen.main.brightness = max(0, min(1, value))
    }

    func setVolume(_ value: Float) {
        guard !isDisposed, value.isFinite else { return }
        volumeSlider?.setValue(max(0, min(1, value)), animated: false)
        volumeSlider?.sendActions(for: .valueChanged)
    }

    private lazy var volumeSlider: UISlider? = {
        let v = MPVolumeView(frame: .zero)
        volumeView = v
        if let scene = UIApplication.shared.connectedScenes
            .compactMap({ $0 as? UIWindowScene }).first,
           let window = scene.windows.first {
            window.addSubview(v)
            v.frame = CGRect(x: -2000, y: -2000, width: 1, height: 1)
        }
        return v.subviews.compactMap { $0 as? UISlider }.first
    }()

    // MARK: - Init

    override init(frame: CGRect) {
        super.init(frame: frame)
        setupPlayer()
    }

    required init?(coder: NSCoder) {
        super.init(coder: coder)
        setupPlayer()
    }

    override func willMove(toSuperview newSuperview: UIView?) {
        if newSuperview == nil, superview != nil {
            isDisposed = true
            if let originalBrightness {
                UIScreen.main.brightness = originalBrightness
                self.originalBrightness = nil
            }
            if let originalAdjustmentIndicator,
               BrightnessVolume.shared.progressView === hiddenAdjustmentIndicator {
                BrightnessVolume.shared.progressView = originalAdjustmentIndicator
            }
            self.originalAdjustmentIndicator = nil
            artworkTask?.cancel()
            artworkTask = nil
            nowPlayingArtwork = nil
            // Stop native decoding and detach callbacks before React removes the view.
            onLoad = nil
            onProgress = nil
            onEnd = nil
            onError = nil
            onBuffer = nil
            onReadyForDisplay = nil
            onAudioTracks = nil
            onTextTracks = nil
            onSubtitleText = nil
            onPlaybackStateChanged = nil
            playerView.playTimeDidChange = nil
            playerView.delegate = nil
            playerView.playerLayer?.delegate = nil
            playerView.playerLayer?.isPipActive = false
            playerView.pause()
            playerView.playerLayer?.stop()
            playerView.playerLayer?.player.view?.removeFromSuperview()
            playerView.playerLayer = nil
            MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
            MPNowPlayingInfoCenter.default().playbackState = .stopped
            volumeView?.removeFromSuperview()
            volumeView = nil
        }
        super.willMove(toSuperview: newSuperview)
    }

    // MARK: - Setup

    private func setupPlayer() {
        guard !hasSetup else { return }
        hasSetup = true

        backgroundColor = .black
        addSubview(playerView)
        // Install after creating the native player, which can configure its own HUD.
        originalAdjustmentIndicator = BrightnessVolume.shared.progressView
        originalAdjustmentIndicator?.removeFromSuperview()
        BrightnessVolume.shared.progressView = hiddenAdjustmentIndicator

        NSLayoutConstraint.activate([
            playerView.topAnchor.constraint(equalTo: topAnchor),
            playerView.bottomAnchor.constraint(equalTo: bottomAnchor),
            playerView.leadingAnchor.constraint(equalTo: leadingAnchor),
            playerView.trailingAnchor.constraint(equalTo: trailingAnchor),
        ])

        playerView.playTimeDidChange = { [weak self] currentTime, totalTime in
            guard let self = self else { return }
            if currentTime.isFinite, floor(currentTime) != self.lastNowPlayingSecond {
                self.lastNowPlayingSecond = floor(currentTime)
                self.updateNowPlaying()
            }

            // Progress event (throttled to 0.25 s)
            if abs(currentTime - self.lastReportedTime) >= 0.25 {
                self.lastReportedTime = currentTime
                self.onProgress?([
                    "currentTime": currentTime,
                    "duration": totalTime,
                    "playableDuration": totalTime,
                    "seekableDuration": totalTime
                ])
            }

            // Subtitle text: ask srtControl to evaluate the current time,
            // then read whatever part it resolved.
            if self.playerView.srtControl.subtitle(currentTime: currentTime) {
                let text = self.playerView.srtControl.parts.first?.text?.string ?? ""
                if text != self.lastSubtitleText {
                    self.lastSubtitleText = text
                    self.onSubtitleText?(["text": text])
                }
            }
        }

        playerView.delegate = self
    }

    // MARK: - Load

    private func loadVideo() {
        guard !url.isEmpty, let videoURL = URL(string: url) else { return }

        var httpHeaders: [String: String] = [:]
        headers.forEach { key, value in
            if let k = key as? String, let v = value as? String {
                httpHeaders[k] = v
            }
        }

        let options = KSOptions()
        options.registerRemoteControll = true
        options.isSecondOpen = true
        options.isAccurateSeek = true
        options.canStartPictureInPictureAutomaticallyFromInline = pictureInPictureEnabled
        // Must be false so KSPlayer doesn't auto-select and render its own
        // subtitle overlay — we render the text in React via onSubtitleText.
        options.autoSelectEmbedSubtitle = false

        KSOptions.audioPlayerType = AudioRendererPlayer.self
        KSOptions.isAutoPlay = !paused
        KSOptions.secondPlayerType = KSMEPlayer.self

        if !httpHeaders.isEmpty { options.appendHeader(httpHeaders) }

        let resource = KSPlayerResource(url: videoURL, options: options)
        playerView.set(resource: resource)

        lastReportedTime = -1
        lastSubtitleText = ""
        lastNowPlayingSecond = -1
    }

    private func updateNowPlaying() {
        guard !isDisposed, let player = playerView.playerLayer?.player else { return }
        let center = MPNowPlayingInfoCenter.default()
        var info = center.nowPlayingInfo ?? [:]
        info[MPMediaItemPropertyTitle] = mediaTitle.isEmpty ? "Strmify" : mediaTitle
        info[MPMediaItemPropertyArtist] = mediaSubtitle.isEmpty ? "Strmify" : mediaSubtitle
        info[MPNowPlayingInfoPropertyMediaType] = MPNowPlayingInfoMediaType.video.rawValue
        info[MPNowPlayingInfoPropertyDefaultPlaybackRate] = rate
        info[MPNowPlayingInfoPropertyPlaybackRate] = player.isPlaying ? rate : 0
        if player.duration.isFinite, player.duration > 0 {
            info[MPMediaItemPropertyPlaybackDuration] = player.duration
        }
        if player.currentPlaybackTime.isFinite {
            info[MPNowPlayingInfoPropertyElapsedPlaybackTime] = max(0, player.currentPlaybackTime)
        }
        info[MPMediaItemPropertyArtwork] = nowPlayingArtwork
        center.nowPlayingInfo = info
        center.playbackState = player.isPlaying ? .playing : .paused
    }

    private func loadNowPlayingArtwork() {
        artworkTask?.cancel()
        artworkTask = nil
        nowPlayingArtwork = nil
        updateNowPlaying()
        guard !isDisposed, let url = URL(string: artworkUrl),
              ["https", "http"].contains(url.scheme?.lowercased() ?? "") else { return }
        let request = URLRequest(url: url, cachePolicy: .returnCacheDataElseLoad, timeoutInterval: 15)
        artworkTask = URLSession.shared.dataTask(with: request) { [weak self] data, response, _ in
            guard let response = response as? HTTPURLResponse, (200..<300).contains(response.statusCode),
                  let data, data.count <= 10 * 1024 * 1024, let image = UIImage(data: data) else { return }
            DispatchQueue.main.async { [weak self] in
                guard let self, !self.isDisposed, self.artworkUrl == url.absoluteString else { return }
                self.nowPlayingArtwork = MPMediaItemArtwork(boundsSize: image.size) { _ in image }
                self.updateNowPlaying()
            }
        }
        artworkTask?.resume()
    }

    // MARK: - Resize

    private func applyResizeMode() {
        guard let player = playerView.playerLayer?.player else { return }
        switch resizeMode {
        case "contain": player.contentMode = .scaleAspectFit
        case "stretch": player.contentMode = .scaleToFill
        default:        player.contentMode = .scaleAspectFill
        }
    }

    private func configurePictureInPicture() {
        guard #available(iOS 14.2, *),
              let controller = playerView.playerLayer?.player.pipController else {
            return
        }
        controller.canStartPictureInPictureAutomaticallyFromInline = pictureInPictureEnabled
    }

    // MARK: - Track reporting

    private func trackMetadata(_ track: any MediaPlayerTrack, index: Int) -> [String: Any] {
        var metadata: [String: Any] = [
            "index": index, "title": track.name,
            "language": track.language ?? "",
            "languageCode": track.languageCode ?? "",
            "selected": track.isEnabled,
        ]
        let code = track.codecType
        let codecBytes = [24, 16, 8, 0].map { UInt8(truncatingIfNeeded: code >> $0) }
        if codecBytes.allSatisfy({ $0 >= 32 && $0 <= 126 }),
           let codec = String(bytes: codecBytes, encoding: .ascii) {
            metadata["codec"] = codec.trimmingCharacters(in: .whitespaces)
        }
        if track.bitRate > 0 { metadata["bitrate"] = track.bitRate }
        if let audio = track.audioStreamBasicDescription {
            if audio.mChannelsPerFrame > 0 { metadata["channels"] = audio.mChannelsPerFrame }
            if audio.mSampleRate > 0 { metadata["sampleRate"] = audio.mSampleRate }
        }
        return metadata
    }

    // KSPlayer adds embedded subtitles asynchronously (1 s after readyToPlay).
    // We mirror that delay so srtControl.subtitleInfos is already populated
    // when we report tracks to JS.
    private func reportTracksAndLoad() {
        guard let player = playerView.playerLayer?.player else { return }

        let duration    = player.duration
        let audioTracks = player.tracks(mediaType: .audio)

        let audioPayload: [[String: Any]] = audioTracks.enumerated().map { idx, track in
            trackMetadata(track, index: idx)
        }

        // Fire onLoad immediately with audio tracks; text tracks follow after
        // the 1-second delay KSPlayer needs to populate them.
        onLoad?([
            "duration": duration,
            "currentTime": 0,
            "naturalSize": ["width": 1920, "height": 1080, "orientation": "landscape"],
            "audioTracks": audioPayload,
            "textTracks": [],
            "brightness": UIScreen.main.brightness,
            "volume": AVAudioSession.sharedInstance().outputVolume
        ])

        if !audioPayload.isEmpty { onAudioTracks?(["audioTracks": audioPayload]) }

        // Wait 1.1 s (matches KSPlayer's own asyncAfter(deadline: .now() + 1))
        // then read the embedded subtitle infos from srtControl.
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.1) { [weak self] in
            guard let self = self else { return }
            let subtitleTracks = self.playerView.playerLayer?.player.tracks(mediaType: .subtitle) ?? []
            let textPayload: [[String: Any]] = self.playerView.srtControl.subtitleInfos
                .enumerated()
                .map { idx, info in
                    // Subtitle menu indices belong to subtitleInfos, not the decoder track array.
                    let matches = subtitleTracks.filter { $0.name == info.name }
                    var metadata: [String: Any] = matches.count == 1
                        ? self.trackMetadata(matches[0], index: idx)
                        : ["index": idx, "language": ""]
                    metadata["title"] = info.name
                    metadata["selected"] = self.playerView.srtControl.selectedSubtitleInfo?.subtitleID == info.subtitleID
                    return metadata
                }
            if !textPayload.isEmpty {
                self.onTextTracks?(["textTracks": textPayload])
            }
        }
    }

    // MARK: - Imperative commands

    func play()  { playerView.play() }
    func pause() { playerView.pause() }

    func seek(to time: Double) {
        playerView.seek(time: time) { [weak self] _ in _ = self }
    }

    func selectAudioTrack(_ jsIndex: Int32) {
        guard let player = playerView.playerLayer?.player else { return }
        let tracks = player.tracks(mediaType: .audio)
        let idx = Int(jsIndex)
        guard idx >= 0, idx < tracks.count else { return }
        tracks.enumerated().forEach { i, track in
            if i == idx {
                func doSelect<T: MediaPlayerTrack>(_ t: T) {
                    player.select(track: t)
                }
                doSelect(track)
            }
        }
    }

    func selectTextTrack(_ jsIndex: Int32) {
        let idx = Int(jsIndex)
        let infos = playerView.srtControl.subtitleInfos
        guard idx >= 0, idx < infos.count else { return }
        lastSubtitleText = ""
        onSubtitleText?(["text": ""])
        playerView.srtControl.selectedSubtitleInfo = infos[idx]
    }

    func disableTextTrack() {
        playerView.srtControl.selectedSubtitleInfo = nil
        lastSubtitleText = ""
        onSubtitleText?(["text": ""])
    }

    func enterFullscreen() { playerView.updateUI(isLandscape: true) }
    func exitFullscreen()  { playerView.updateUI(isLandscape: false) }

    func enterPictureInPicture() {
        guard pictureInPictureEnabled,
              AVPictureInPictureController.isPictureInPictureSupported() else {
            return
        }
        playerView.playerLayer?.isPipActive = true
    }

    func exitPictureInPicture() {
        playerView.playerLayer?.isPipActive = false
    }
}

// MARK: - PlayerControllerDelegate

extension KSPlayerRNView: PlayerControllerDelegate {
    func playerController(state: KSPlayerState) {
        guard !isDisposed else { return }
        switch state {
        case .readyToPlay:
            DispatchQueue.main.async {
                self.playerView.controllerView.isHidden = true
                self.playerView.maskImageView.isHidden = true
                self.playerView.isUserInteractionEnabled = false
            }
            onBuffer?(["isBuffering": false])
            onReadyForDisplay?([:])
            reportTracksAndLoad()
            playerView.playerLayer?.player.isMuted = muted
            playerView.playerLayer?.player.playbackRate = rate
            applyResizeMode()
            configurePictureInPicture()

        case .buffering:
            onBuffer?(["isBuffering": true])

        case .bufferFinished:
            onBuffer?(["isBuffering": false])

        case .error:
            onError?(["error": ["message": "KSPlayer playback error", "code": -1]])

        case .playedToTheEnd:
            onEnd?([:])

        default:
            break
        }
        if state == .paused || state == .buffering || state == .bufferFinished || state == .playedToTheEnd {
            onPlaybackStateChanged?([
                "isPlaying": state.isPlaying,
                "isPaused": state == .paused || state == .playedToTheEnd,
            ])
        }
        if state == .error {
            MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
            MPNowPlayingInfoCenter.default().playbackState = .stopped
        } else {
            updateNowPlaying()
        }
    }

    func playerController(currentTime: TimeInterval, totalTime: TimeInterval) {}
    func playerController(finish error: Error?) {
        if let e = error {
            onError?(["error": ["message": e.localizedDescription, "code": -1]])
        }
    }
    func playerController(maskShow: Bool) {}
    func playerController(action: PlayerButtonType) {}
    func playerController(bufferedCount: Int, consumeTime: TimeInterval) {}
    func playerController(seek: TimeInterval) {}
}
