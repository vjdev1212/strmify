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

    AsyncFunction("prepareDownloads") { (temporaryHashes: [String]) throws -> String in
      let manager = FileManager.default
      let support = try manager.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
        .appendingPathComponent("StrmifyRqbit", isDirectory: true)
      var downloads = try manager.url(for: .documentDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
        .appendingPathComponent("Downloads", isDirectory: true)
      try manager.createDirectory(at: downloads, withIntermediateDirectories: true)
      var values = URLResourceValues()
      values.isExcludedFromBackup = true
      try downloads.setResourceValues(values)
      try restoreDownloadPaths(in: support, downloads: downloads, temporaryHashes: Set(temporaryHashes))
      return downloads.path
    }.runOnQueue(rqbitQueue)

    AsyncFunction("stop") { strmify_rqbit_stop() }.runOnQueue(rqbitQueue)

    // iOS downloads outlive the JS runtime. Only explicit stop tears down rqbit.
  }
}

// iOS may relocate the data container during an update. rqbit persists absolute paths.
private func restoreDownloadPaths(in directory: URL, downloads: URL, temporaryHashes: Set<String>) throws {
  let sessionFile = directory.appendingPathComponent(".session/session.json")
  guard FileManager.default.fileExists(atPath: sessionFile.path) else { return }
  let data = try Data(contentsOf: sessionFile)
  guard var session = try JSONSerialization.jsonObject(with: data) as? [String: Any],
        var torrents = session["torrents"] as? [String: Any] else {
    throw RqbitError.invalidSession
  }
  var changed = false
  for (id, value) in torrents {
    guard var torrent = value as? [String: Any],
          let path = torrent["output_folder"] as? String else { continue }
    var components = URL(fileURLWithPath: path).pathComponents
    if components.first == "/" { components.removeFirst() }
    if components.first == "private" { components.removeFirst() }
    guard components.count >= 8,
          Array(components.prefix(5)) == ["var", "mobile", "Containers", "Data", "Application"],
          UUID(uuidString: components[5]) != nil else { continue }
    let tail = Array(components.dropFirst(6))
    let wasPrivate = tail.starts(with: ["Library", "Application Support", "StrmifyRqbit"])
    let wasDownload = tail.starts(with: ["Documents", "Downloads"])
    guard wasPrivate || wasDownload else { continue }
    let suffix = Array(tail.dropFirst(wasPrivate ? 3 : 2))
    guard !suffix.contains(".."), !suffix.contains("."),
          let hash = torrent["info_hash"] as? String else { continue }
    let isTemporary = temporaryHashes.contains(hash.lowercased())
    let targetRoot = wasPrivate && isTemporary ? directory : downloads
    // Only migrate torrent-owned subfolders, never the storage root or session data.
    guard !suffix.isEmpty, suffix[0].lowercased() == hash.lowercased() else { continue }
    let sourceRoot = wasPrivate ? directory : downloads
    let source = suffix.reduce(sourceRoot) { $0.appendingPathComponent($1) }
    let destination = suffix.reduce(targetRoot) { $0.appendingPathComponent($1) }
    if source.path != destination.path {
      let manager = FileManager.default
      let sourceExists = manager.fileExists(atPath: source.path)
      let destinationExists = manager.fileExists(atPath: destination.path)
      if sourceExists && destinationExists { throw RqbitError.downloadConflict }
      if sourceExists {
        try manager.createDirectory(at: destination.deletingLastPathComponent(), withIntermediateDirectories: true)
        try manager.moveItem(at: source, to: destination)
      }
    }
    let restored = destination.path
    guard restored != path else { continue }
    torrent["output_folder"] = restored
    torrents[id] = torrent
    changed = true
  }
  guard changed else { return }
  session["torrents"] = torrents
  try JSONSerialization.data(withJSONObject: session).write(to: sessionFile, options: .atomic)
}

private struct StartResponse: Decodable {
  let url: String?
  let error: String?
}

private enum RqbitError: LocalizedError {
  case invalidResponse
  case startFailed(String)
  case downloadConflict
  case invalidSession

  var errorDescription: String? {
    switch self {
    case .invalidResponse: return "The embedded torrent service returned an invalid response."
    case .startFailed(let message): return message
    case .downloadConflict: return "Download folders conflict. Existing files have been preserved."
    case .invalidSession: return "Unable to read saved downloads. Their files have been preserved."
    }
  }
}
