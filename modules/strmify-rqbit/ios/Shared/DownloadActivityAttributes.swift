import ActivityKit
import Foundation

public struct DownloadActivityAttributes: ActivityAttributes {
  public struct ContentState: Codable, Hashable {
    public var title: String
    public var state: String
    public var bytes: Int64
    public var total: Int64
    public var detail: String
    public var posterData: Data?
    public var displayName: String?
    public var appearance: String?
    public var downloadSpeed: Double?
    public var uploadSpeed: Double?
    public init(title: String, state: String, bytes: Int64, total: Int64, detail: String,
      downloadSpeed: Double? = nil, uploadSpeed: Double? = nil, posterData: Data? = nil, displayName: String? = nil, appearance: String? = nil) {
      self.title = title; self.state = state; self.bytes = bytes; self.total = total; self.detail = detail
      self.downloadSpeed = downloadSpeed; self.uploadSpeed = uploadSpeed
      self.posterData = posterData; self.displayName = displayName
      self.appearance = appearance
    }
  }
  public var id: String
  public init(id: String) { self.id = id }
}
