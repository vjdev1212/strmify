import ActivityKit
import Foundation

public struct DownloadActivityAttributes: ActivityAttributes {
  public struct ContentState: Codable, Hashable {
    public var title: String
    public var state: String
    public var bytes: Int64
    public var total: Int64
    public var detail: String
    public init(title: String, state: String, bytes: Int64, total: Int64, detail: String) {
      self.title = title; self.state = state; self.bytes = bytes; self.total = total; self.detail = detail
    }
  }
  public var id: String
  public init(id: String) { self.id = id }
}
