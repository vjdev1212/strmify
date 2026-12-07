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
      Text(stale && state.state == "downloading" ? "Progress may be outdated" : state.detail)
        .font(.caption2).foregroundStyle(.secondary).lineLimit(1)
      if state.state != "completed" && state.state != "cancelled" {
        if #available(iOS 17.0, *) {
          HStack(spacing: 16) {
            Spacer(minLength: 0)
            if state.state == "downloading" {
              Button(intent: PauseDownloadIntent(id: id)) {
                actionLabel("Pause", symbol: "pause.fill")
              }
            } else {
              Button(intent: ResumeDownloadIntent(id: id)) {
                actionLabel("Resume", symbol: "play.fill")
              }
            }
            Link(destination: cancelURL) {
              actionLabel("Cancel", symbol: "xmark")
            }
            Spacer(minLength: 0)
          }
          .buttonStyle(.plain)
        }
      }
    }
    .foregroundStyle(.primary)
  }

  private var cancelURL: URL {
    var url = URLComponents()
    url.scheme = "strmify"; url.host = "stream"; url.path = "/download-action"
    url.queryItems = [URLQueryItem(name: "id", value: id), URLQueryItem(name: "action", value: "cancel")]
    return url.url!
  }

  private func actionLabel(_ title: String, symbol: String) -> some View {
    Label(title, systemImage: symbol)
      .font(.subheadline.weight(.semibold))
      .padding(.horizontal, 12)
      .frame(minHeight: 44)
      .background(Color.primary.opacity(0.08), in: Capsule())
  }
}
