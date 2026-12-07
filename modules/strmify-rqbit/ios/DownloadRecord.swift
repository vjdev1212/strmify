import Foundation

struct DownloadRecord: Codable {
  var id: String
  var title: String
  var poster: String?
  var displayName: String?
  var state: String = "paused"
  var bytes: Int64 = 0
  var total: Int64 = 0
  var speed: Double = 0
  var uploadSpeed: Double?
  var detail: String = ""
  var url: String?
  var filename: String?
  var headers: [String: String]?
  var resumeData: Data?
  var hash: String?
  var fileIdx: Int?
  var isDirect: Bool { filename != nil }
}

enum DownloadFailure: LocalizedError {
  case unavailable, invalid, missing, busy
  var errorDescription: String? {
    switch self {
    case .unavailable: return "Download storage is unavailable."
    case .invalid: return "The download request or server response is invalid."
    case .missing: return "This download is no longer available."
    case .busy: return "Wait for the current download action to finish."
    }
  }
}
