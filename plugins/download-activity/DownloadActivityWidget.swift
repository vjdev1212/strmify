import ActivityKit
import SwiftUI
import WidgetKit
import UIKit

@main
struct StrmifyDownloadWidgets: WidgetBundle {
  var body: some Widget { StrmifyDownloadActivity() }
}

struct StrmifyDownloadActivity: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: DownloadActivityAttributes.self) { context in
      DownloadActivityView(id: context.attributes.id, state: context.state, stale: context.isStale)
        .padding(16)
        .activityBackgroundTint(Color(uiColor: .secondarySystemBackground))
        .activitySystemActionForegroundColor(Color(uiColor: .label))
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
            // Dynamic Island remains a dark system surface in both appearances.
            .environment(\.colorScheme, .dark)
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

private func byteCount(_ bytes: Int64) -> String {
  ByteCountFormatter.string(fromByteCount: max(0, bytes), countStyle: .file)
}

private func transferRate(_ speed: Double?) -> String {
  let value = speed ?? 0
  return byteCount(value.isFinite ? Int64(min(Double(Int64.max / 2), max(0, value))) : 0) + "/s"
}

private struct DownloadActivityView: View {
  let id: String
  let state: DownloadActivityAttributes.ContentState
  let stale: Bool
  var body: some View {
    VStack(alignment: .leading, spacing: 10) {
      HStack(alignment: .center, spacing: 10) {
        Group {
          if let data = state.posterData, let image = UIImage(data: data) {
            Image(uiImage: image).resizable().scaledToFill()
          } else {
            Image(systemName: "film").frame(maxWidth: .infinity, maxHeight: .infinity)
              .foregroundStyle(.secondary)
              .background(Color(uiColor: .tertiarySystemFill))
          }
        }
        .frame(width: 36, height: 54).clipShape(RoundedRectangle(cornerRadius: 6))
        .accessibilityHidden(true)
        VStack(alignment: .leading, spacing: 3) {
          Text(state.title).font(.headline).lineLimit(2).privacySensitive()
          if let name = state.displayName, !name.isEmpty {
            Text(name).font(.caption2).foregroundStyle(.secondary).lineLimit(2).privacySensitive()
          }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
      }
      Text("\(byteCount(state.bytes)) / \(state.total > 0 ? byteCount(state.total) : "Unknown size")")
        .font(.subheadline).monospacedDigit()
        .accessibilityLabel("Downloaded \(byteCount(state.bytes)) of \(state.total > 0 ? byteCount(state.total) : "unknown size")")
      if !stale && state.state == "downloading" {
        HStack(spacing: 16) {
          Label(transferRate(state.downloadSpeed), systemImage: "arrow.down")
            .accessibilityLabel("Download speed \(transferRate(state.downloadSpeed))")
          if let upload = state.uploadSpeed {
            Label(transferRate(upload), systemImage: "arrow.up")
              .accessibilityLabel("Upload speed \(transferRate(upload))")
          }
        }
        .font(.caption).monospacedDigit().foregroundStyle(.secondary)
      }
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
          HStack(spacing: 12) {
            if state.state == "downloading" {
              Button(intent: PauseDownloadIntent(id: id)) {
                Label("Pause", systemImage: "pause.fill").frame(maxWidth: .infinity, minHeight: 44)
              }.buttonStyle(.borderedProminent).tint(.blue)
            } else {
              Button(intent: ResumeDownloadIntent(id: id)) {
                Label("Resume", systemImage: "play.fill").frame(maxWidth: .infinity, minHeight: 44)
              }.buttonStyle(.borderedProminent).tint(.blue)
            }
            Button(intent: CancelDownloadIntent(id: id)) {
              Label("Cancel", systemImage: "xmark").frame(maxWidth: .infinity, minHeight: 44)
            }.buttonStyle(.bordered).tint(Color.primary)
          }
          .font(.subheadline.weight(.semibold)).buttonBorderShape(.capsule)
        } else {
          Link("Manage download", destination: URL(string: "strmify://library?section=downloads")!)
        }
      }
    }
    .foregroundStyle(.primary)
  }
}
