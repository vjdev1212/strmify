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
      DownloadLockScreenView(id: context.attributes.id, state: context.state, stale: context.isStale)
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

private struct DownloadLockScreenView: View {
  @Environment(\.colorScheme) private var systemScheme
  let id: String
  let state: DownloadActivityAttributes.ContentState
  let stale: Bool
  private var scheme: ColorScheme {
    state.appearance == "light" ? .light : state.appearance == "dark" ? .dark : systemScheme
  }
  var body: some View {
    DownloadActivityView(id: id, state: state, stale: stale)
      .padding(16)
      .environment(\.colorScheme, scheme)
      .activityBackgroundTint(scheme == .light ? Color(white: 0.96) : Color(white: 0.11))
      .activitySystemActionForegroundColor(scheme == .light ? .black : .white)
  }
}

private func formattedBytes(_ value: Int64) -> String {
  ByteCountFormatter.string(fromByteCount: max(0, value), countStyle: .file)
}

private func formattedSpeed(_ value: Double?) -> String {
  let speed = value ?? 0
  let bytes = speed.isFinite ? Int64(min(Double(Int64.max / 2), max(0, speed))) : 0
  return "\(formattedBytes(bytes))/s"
}

private struct DownloadActivityView: View {
  let id: String
  let state: DownloadActivityAttributes.ContentState
  let stale: Bool
  var body: some View {
    VStack(alignment: .leading, spacing: 12) {
      HStack(spacing: 12) {
        VStack(alignment: .leading, spacing: 4) {
          Text(state.title).font(.headline).lineLimit(1).privacySensitive()
          if let name = state.displayName, !name.isEmpty {
            Text(name).font(.caption).foregroundStyle(.secondary).lineLimit(1).privacySensitive()
          }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
      }
      if state.total > 0 {
        HStack(spacing: 10) {
          ProgressView(value: min(Double(state.bytes), Double(state.total)), total: Double(state.total))
            .tint(.primary)
            .accessibilityLabel("Download progress")
            .accessibilityValue(percentage(state))
          Text(percentage(state))
            .font(.caption.monospacedDigit()).foregroundStyle(.secondary)
            .fixedSize().accessibilityHidden(true)
        }
      } else {
        Text("Waiting for download size").font(.caption)
      }
      HStack(spacing: 8) {
        Text("\(formattedBytes(state.bytes)) / \(state.total > 0 ? formattedBytes(state.total) : "Unknown size")")
          .accessibilityLabel("\(formattedBytes(state.bytes)) downloaded of \(state.total > 0 ? formattedBytes(state.total) : "unknown size")")
        Spacer(minLength: 0)
        if !stale {
          Label(formattedSpeed(state.state == "downloading" ? state.downloadSpeed : 0), systemImage: "arrow.down")
            .accessibilityLabel("Download speed \(formattedSpeed(state.state == "downloading" ? state.downloadSpeed : 0))")
          if let speed = state.uploadSpeed {
            Label(formattedSpeed(state.state == "downloading" ? speed : 0), systemImage: "arrow.up")
              .accessibilityLabel("Upload speed \(formattedSpeed(state.state == "downloading" ? speed : 0))")
          }
        }
      }
      .font(.caption2.monospacedDigit()).foregroundStyle(.secondary)
      .lineLimit(1).minimumScaleFactor(0.8)
      Text(stale && state.state == "downloading" ? "Progress may be outdated" : state.detail)
        .font(.caption2).foregroundStyle(.secondary).lineLimit(1)

    }
    .foregroundStyle(.primary)
  }

}
