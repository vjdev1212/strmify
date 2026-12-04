import ActivityKit
import SwiftUI
import WidgetKit

@main
struct StrmifyDownloadWidgets: WidgetBundle {
  var body: some Widget { StrmifyDownloadActivity() }
}

struct StrmifyDownloadActivity: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: DownloadActivityAttributes.self) { context in
      DownloadActivityView(id: context.attributes.id, state: context.state, stale: context.isStale)
        .padding(16)
        .activityBackgroundTint(.black.opacity(0.9))
        .activitySystemActionForegroundColor(.white)
        .widgetURL(URL(string: "strmify://library?section=downloads"))
    } dynamicIsland: { context in
      DynamicIsland {
        DynamicIslandExpandedRegion(.leading) {
          Image(systemName: "arrow.down.circle.fill").foregroundStyle(.blue)
        }
        DynamicIslandExpandedRegion(.trailing) {
          Text(percentage(context.state)).monospacedDigit()
        }
        DynamicIslandExpandedRegion(.bottom) {
          DownloadActivityView(id: context.attributes.id, state: context.state, stale: context.isStale)
        }
      } compactLeading: {
        Image(systemName: context.state.state == "paused" ? "pause.fill" : "arrow.down")
          .foregroundStyle(.blue)
      } compactTrailing: {
        Text(percentage(context.state)).font(.caption).monospacedDigit()
      } minimal: {
        Image(systemName: context.state.state == "paused" ? "pause.fill" : "arrow.down.circle")
      }
      .widgetURL(URL(string: "strmify://library?section=downloads"))
      .keylineTint(.blue)
    }
  }
}

private func percentage(_ state: DownloadActivityAttributes.ContentState) -> String {
  guard state.total > 0 else { return "…" }
  return "\(min(100, max(0, Int(Double(state.bytes) / Double(state.total) * 100))))%"
}

private struct DownloadActivityView: View {
  let id: String
  let state: DownloadActivityAttributes.ContentState
  let stale: Bool
  var body: some View {
    VStack(alignment: .leading, spacing: 10) {
      Text(state.title).font(.headline).lineLimit(2).privacySensitive()
      if state.total > 0 {
        ProgressView(value: min(Double(state.bytes), Double(state.total)), total: Double(state.total))
          .tint(.blue)
          .accessibilityLabel("Download progress")
          .accessibilityValue(percentage(state))
      } else {
        Text("Waiting for download size").font(.caption)
      }
      Text(stale && state.state == "downloading" ? "Open Strmify for current progress" : state.detail)
        .font(.subheadline).foregroundStyle(.secondary).lineLimit(2)
      if state.state != "completed" && state.state != "cancelled" {
        if #available(iOS 17.0, *) {
          HStack(spacing: 16) {
            if state.state == "downloading" {
              Button(intent: PauseDownloadIntent(id: id)) { Label("Pause", systemImage: "pause.fill") }
            } else {
              Button(intent: ResumeDownloadIntent(id: id)) { Label("Resume", systemImage: "play.fill") }
            }
            Button(intent: CancelDownloadIntent(id: id)) { Label("Cancel", systemImage: "xmark") }
          }
          .buttonStyle(.bordered).controlSize(.regular)
        } else {
          Link("Manage download", destination: URL(string: "strmify://library?section=downloads")!)
        }
      }
    }
    .foregroundStyle(.white)
  }
}
