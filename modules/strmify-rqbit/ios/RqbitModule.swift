import ExpoModulesCore
import Foundation
import StrmifyRqbitCore

// All calls into the process-wide Rust runtime, including teardown, share one FIFO.
private let rqbitQueue = DispatchQueue(label: "expo.modules.strmifyrqbit", qos: .utility)

public final class RqbitModule: Module {
  public func definition() -> ModuleDefinition {
    Name("StrmifyRqbit")

    AsyncFunction("start") { () throws -> String in
      let manager = FileManager.default
      var directory = try manager.url(
        for: .applicationSupportDirectory, in: .userDomainMask,
        appropriateFor: nil, create: true
      ).appendingPathComponent("StrmifyRqbit", isDirectory: true)
      try manager.createDirectory(at: directory, withIntermediateDirectories: true)
      var values = URLResourceValues()
      values.isExcludedFromBackup = true
      try directory.setResourceValues(values)

      guard let result = directory.path.withCString({ strmify_rqbit_start($0) }) else {
        throw RqbitError.invalidResponse
      }
      defer { strmify_rqbit_free(result) }
      let response = try JSONDecoder().decode(StartResponse.self, from: Data(String(cString: result).utf8))
      if let error = response.error { throw RqbitError.startFailed(error) }
      guard let value = response.url, let url = URLComponents(string: value),
        url.scheme == "http", url.host == "127.0.0.1", url.port != nil else {
        strmify_rqbit_stop()
        throw RqbitError.invalidResponse
      }
      return value
    }.runOnQueue(rqbitQueue)

    AsyncFunction("stop") { strmify_rqbit_stop() }.runOnQueue(rqbitQueue)

    OnDestroy {
      rqbitQueue.async { strmify_rqbit_stop() }
    }
  }
}

private struct StartResponse: Decodable {
  let url: String?
  let error: String?
}

private enum RqbitError: LocalizedError {
  case invalidResponse
  case startFailed(String)

  var errorDescription: String? {
    switch self {
    case .invalidResponse: return "The embedded torrent service returned an invalid response."
    case .startFailed(let message): return message
    }
  }
}
