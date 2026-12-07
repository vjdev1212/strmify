import AppIntents
import Foundation
#if !STRMIFY_WIDGET
internal import StrmifyRqbit
#endif

@available(iOS 17.0, *)
struct PauseDownloadIntent: LiveActivityIntent {
  static var title: LocalizedStringResource = "Pause download"
  static var openAppWhenRun: Bool = true
  @Parameter(title: "Download") var downloadID: String
  init() {}
  init(id: String) { downloadID = id }
  func perform() async throws -> some IntentResult {
    #if !STRMIFY_WIDGET
    try await DownloadActions.perform(id: downloadID, action: "pause")
    #endif
    return .result()
  }
}

@available(iOS 17.0, *)
struct ResumeDownloadIntent: LiveActivityIntent {
  static var title: LocalizedStringResource = "Resume download"
  // Continued-processing requests must be submitted from the foreground.
  static var openAppWhenRun: Bool = true
  @Parameter(title: "Download") var downloadID: String
  init() {}
  init(id: String) { downloadID = id }
  func perform() async throws -> some IntentResult {
    #if !STRMIFY_WIDGET
    try await DownloadActions.perform(id: downloadID, action: "resume")
    #endif
    return .result()
  }
}

@available(iOS 17.0, *)
struct CancelDownloadIntent: LiveActivityIntent {
  static var title: LocalizedStringResource = "Cancel download"
  static var openAppWhenRun: Bool = true
  @Parameter(title: "Download") var downloadID: String
  init() {}
  init(id: String) { downloadID = id }
  func perform() async throws -> some IntentResult {
    #if !STRMIFY_WIDGET
    try await DownloadActions.perform(id: downloadID, action: "cancel")
    #endif
    return .result()
  }
}
