// Runs the Mac app's Reports.swift as it is, with a stand-in for its settings, and prints what would have been posted.
// ../reports.test.ts says what to do, on stdin. Nothing leaves.
import Foundation

enum AppConfig {
  static let defaultServer = "https://waffles.to"
  static var server = defaultServer
  static var isDefaultHome = true
  static let env: [String: String] = [:]
  static let home = ProcessInfo.processInfo.environment["WAFFLES_HOME"]!
  static var version = "0.2.5"
  static var build = 202612250600
}

@main enum Main {
  static func main() {
    setbuf(stdout, nil)
    Thread.detachNewThread { listen(); exit(0) } // the main thread is the window's
    dispatchMain()
  }
  static func listen() {
    let own = Reports.post
    Reports.post = { to, body in print("\(to)\t\(String(decoding: body, as: UTF8.self))") }
    Reports.listen()
    while let line = readLine() {
      let ask = try! JSONSerialization.jsonObject(with: Data(line.utf8)) as! [String: Any]
      // Only in this process: what is set for good goes into the settings of whoever runs the tests.
      if let on = ask["share"] as? Bool { UserDefaults.standard.setVolatileDomain([Reports.key: on, Reports.toldKey: true], forName: UserDefaults.argumentDomain) }
      if ask["before"] != nil { UserDefaults.standard.setVolatileDomain([Reports.key: true], forName: UserDefaults.argumentDomain) }
      if ask["seen"] != nil { Reports.fromNow(); UserDefaults.standard.setVolatileDomain([Reports.key: true, Reports.toldKey: true], forName: UserDefaults.argumentDomain) }
      if let other = ask["elsewhere"] as? Bool { AppConfig.isDefaultHome = !other }
      if let build = ask["build"] { AppConfig.build = (build as? NSNumber)?.intValue ?? 0 }
      if let there = ask["post"] as? String { Reports.post = { _, body in own(URL(string: there)!, body) } }
      if ask["stall"] != nil { Reports.post = { _, _ in Thread.sleep(forTimeInterval: 3600) } }
      let from = Date()
      if let name = ask["send"] as? String { Reports.send(name, ask["facts"] as! [String: Any]) }
      if let status = ask["status"] as? [String: Any] { Reports.fromEngine(status) }
      if var seen = ask["window"] as? [Any] {
        let over = DispatchSemaphore(value: 0)
        let watch = Watch {
          guard !seen.isEmpty else { over.signal(); return nil }
          let now = seen.removeFirst()
          if let hangs = now as? NSNumber { Thread.sleep(forTimeInterval: hangs.doubleValue); return "" }
          return now as? String
        }
        watch.open()
        over.wait()
        Thread.sleep(forTimeInterval: 0.2)
      }
      if ask["wait"] == nil { Reports.wait() }
      print("done \(Int(Date().timeIntervalSince(from) * 1000))")
    }
  }
}
