// What goes wrong on this Mac, and how Waffles is used, told to Waffles' maker while "Share usage data" is on,
// and never otherwise. reports.json (shared/reports.json, in this app's Resources) is all that can be told. send is the
// only way out, and what leaves is that file's own words and numbers: what send is given is only ever compared with
// them. So no name, path, message or address can get out, whoever calls it, with whatever. A report that can't be sent
// is dropped, and nothing waits for one.

import Foundation

enum Reports {
  static let key = "shareUsage"
  static var available: Bool { AppConfig.isDefaultHome && AppConfig.server == AppConfig.defaultServer && AppConfig.env["WAFFLES_NO_SETUP"] != "1" }

  // Somebody who had it on before 0.4.0 said yes to less. They see a line about it in the window (ui/src/desktop.js), and
  // until then no more is told than before (until_told in the list). Who puts it on here has read what it is.
  static let toldKey = "shareUsageTold"
  static var toldThem: Bool { UserDefaults.standard.bool(forKey: toldKey) }
  static var hasNews: Bool { available && UserDefaults.standard.bool(forKey: key) && !toldThem }
  static func tellThem() {
    guard !toldThem else { return }
    fromNow()
    UserDefaults.standard.set(true, forKey: toldKey)
  }
  static func share(_ on: Bool) {
    let on = on && available
    if on, !UserDefaults.standard.bool(forKey: key) { fromNow(); tellThem() }
    UserDefaults.standard.set(on, forKey: key)
  }
  private static let before = UUID().uuidString

  private static let most = 20 // of each event a day, unless the list says otherwise: what fails over and over says so twenty times
  private static let line = DispatchQueue(label: "reports", qos: .utility) // one after the other, away from whatever sends them
  private static var told: [String: Int] = [:]
  private static var day = 0
  private static let list: [String: Any] = {
    guard let u = Bundle.main.url(forResource: "reports", withExtension: "json"), let d = try? Data(contentsOf: u) else { return [:] }
    return (try? JSONSerialization.jsonObject(with: d)) as? [String: Any] ?? [:]
  }()
  private static let id = list["id"] as? String == "copy" ? kept() : UUID().uuidString
  // Tests put another here.
  static var post: (URL, Data) -> Void = { to, body in
    var r = URLRequest(url: to, timeoutInterval: 20)
    r.httpMethod = "POST"
    r.setValue("application/json", forHTTPHeaderField: "Content-Type")
    // macOS would tell the person's languages, and its own versions.
    r.setValue("*", forHTTPHeaderField: "Accept-Language")
    r.setValue("Waffles-Mac", forHTTPHeaderField: "User-Agent")
    r.httpBody = body
    r.httpShouldHandleCookies = false
    URLSession.shared.dataTask(with: r).resume()
  }

  static func send(_ name: String, _ facts: [String: Any] = [:]) {
    let new = toldThem // when it happened, not when its turn comes
    line.async { tell(name, facts, new) }
  }
  static func wait() { line.sync {} } // for tests

  // `new`: they have seen that it tells more than it did when they said yes.
  private static func tell(_ name: String, _ facts: [String: Any], _ new: Bool) {
    let today = Int(Date().timeIntervalSince1970 / 86_400)
    if day != today { day = today; told = [:] }
    guard new || (list["until_told"] as? [String])?.contains(name) == true else { return }
    let most = (((list["events"] as? [String: Any])?[name] as? [String: Any])?["most"] as? NSNumber)?.intValue ?? Self.most
    guard available, UserDefaults.standard.bool(forKey: key), var said = allowed(name, facts), told[name, default: 0] < most,
          let to = (list["to"] as? String).flatMap(URL.init(string:)), let api = list["key"] else { return }
    told[name, default: 0] += 1
    let os = ProcessInfo.processInfo.operatingSystemVersion
    said["$process_person_profile"] = false
    said["$geoip_disable"] = true
    said["version"] = digits("[0-9]{1,4}([.][0-9]{1,4}){2}", AppConfig.version)
    if new { said["build"] = digits("20[0-9]{10}", "\(AppConfig.build)") }
    if new { said["system"] = "mac" }
    if new { said["system_version"] = digits("[0-9]{1,3}([.][0-9]{1,3}){2}", "\(os.majorVersion).\(os.minorVersion).\(os.patchVersion)") }
    guard let body = try? JSONSerialization.data(withJSONObject: ["api_key": api, "event": name, "distinct_id": new ? id : before, "properties": said] as [String: Any]) else { return }
    post(to, body)
  }

  // The words and numbers of the list that say this; nil if it has none for it.
  private static func allowed(_ name: String, _ facts: [String: Any]) -> [String: Any]? {
    guard let event = (list["events"] as? [String: Any])?[name] as? [String: Any], let can = event["facts"] as? [String: [Any]] else { return nil }
    var said: [String: Any] = [:]
    for (fact, options) in can {
      var say: Any?
      if let words = options as? [String] {
        say = words.first { $0 == facts[fact] as? String } ?? words.first { $0 == "other" }
      } else {
        let given = (facts[fact] as? NSNumber)?.doubleValue ?? .nan
        say = (options as? [NSNumber])?.last { given >= $0.doubleValue } // they go up
      }
      guard let say else { return nil }
      said[fact] = say
    }
    return said
  }
  // The app's version and the like aren't on the list: digits and dots, or nothing.
  private static func digits(_ like: String, _ given: String) -> String {
    given.range(of: "\\A(?:\(like))\\z", options: .regularExpression) != nil ? given : "unknown"
  }
  // With "id": "copy" in the list: the same ID for as long as this copy is installed.
  private static func kept() -> String {
    let file = AppConfig.home + "/usage-id"
    if let had = (try? String(contentsOfFile: file, encoding: .utf8)).flatMap(UUID.init(uuidString:)) { return had.uuidString }
    let made = UUID().uuidString
    try? made.write(toFile: file, atomically: true, encoding: .utf8)
    return made
  }

  // What happened in the engine since we last asked (node/src/ended.ts): how connecting a source went, what was used.
  private static var heard = Double.infinity, agreed = 0.0
  // The switch was just put on: what the engine began to count before that stays here.
  static func fromNow() { agreed = Date().timeIntervalSince1970 * 1000 }
  static func listen() { heard = Date().timeIntervalSince1970 * 1000 } // from now on
  static func fromEngine(_ status: [String: Any]) {
    for e in status["ended"] as? [[String: Any]] ?? [] {
      guard let at = (e["at"] as? NSNumber)?.doubleValue, at > heard else { continue }
      heard = at
      guard min(at, (e["since"] as? NSNumber)?.doubleValue ?? at) >= agreed else { continue }
      send(e["event"] as? String ?? "", e)
    }
  }
}

// Something only the person can do in System Settings: how it ended, how long it took and how often they pressed the
// button for it (stuck in the list). One of these for each window that asks.
final class Asked {
  private let what: String, began: Date
  private var presses: Int, over = false
  private var still: Timer?
  init(_ what: String) {
    (self.what, began, presses) = (what, Date(), 0)
    keep()
    still = Timer.scheduledTimer(withTimeInterval: 180, repeats: false) { [weak self] _ in self?.tell("still") }
  }
  // Full Disk Access only works after Waffles was quit and opened again: this goes on where that one was.
  private init(_ what: String, since: Double, presses: Int) { (self.what, began, self.presses) = (what, Date(timeIntervalSince1970: since), presses) }
  static func before(_ what: String) -> Asked? {
    guard let had = UserDefaults.standard.array(forKey: "asked-" + what) as? [Double], had.count == 2 else { return nil }
    return Asked(what, since: had[0], presses: Int(had[1]))
  }
  private func keep() { UserDefaults.standard.set([began.timeIntervalSince1970, Double(presses)], forKey: "asked-" + what) }
  func pressed() { presses += 1; keep() }
  func end(done: Bool) {
    guard !over else { return }
    over = true
    still?.invalidate()
    UserDefaults.standard.removeObject(forKey: "asked-" + what)
    tell(done ? "done" : "gave_up")
  }
  private func tell(_ end: String) {
    Reports.send("stuck", ["on": what, "end": end, "at_least_seconds": Date().timeIntervalSince(began), "at_least_presses": presses])
  }
}

// How far the first setup got, each step once. The same windows opened later from the menu don't count.
enum Setup {
  private static var steps: Set<String> = []
  static func reached(_ step: String) {
    let d = UserDefaults.standard
    if step == "welcome" { d.set(true, forKey: "inSetup") }
    guard d.bool(forKey: "inSetup"), steps.insert(step).inserted else { return }
    if step == "done" { d.removeObject(forKey: "inSetup") }
    Reports.send("setup_step", ["step": step])
  }
}

// Is there something to see in the open window, and does it answer? Asked every second from a thread of its own, which
// goes on when the window hangs. `look`, on the main thread: "" when all is well, nil when nobody can see the window,
// else what is wrong (window_stuck in the list).
final class Watch {
  private let look: () -> String?
  private let opened = DispatchSemaphore(value: 0)
  private var wrong: [String: Int] = [:] // since `began`: what was wrong, and how often
  private var began = 0.0
  private var told = false

  init(_ look: @escaping () -> String?) {
    self.look = look
    Thread.detachNewThread { [self] in run() }
  }
  func open() { opened.signal() }

  private static func clock() -> Double { Double(clock_gettime_nsec_np(CLOCK_UPTIME_RAW)) / 1e9 } // seconds, without the time the Mac slept
  private func run() {
    var isOpen = false
    while true {
      let asked = Self.clock(), done = DispatchSemaphore(value: 0)
      var said: String?
      DispatchQueue.main.async { said = self.look(); done.signal() }
      while done.wait(timeout: .now() + 1) == .timedOut { if isOpen { saw("app", asked) } } // no window yet: only slow to start
      saw(said, asked)
      isOpen = opened.wait(timeout: said == nil ? .distantFuture : .now() + 1) == .success || said != nil
    }
  }
  // Told once: when it is over, or after a minute of it. Under five seconds the list has no number for it.
  private func saw(_ what: String?, _ asked: Double) {
    let well = (what ?? "").isEmpty
    if !well {
      if wrong.isEmpty { began = asked; told = false }
      wrong[what!, default: 0] += 1
    }
    let seconds = Self.clock() - began
    if let most = wrong.max(by: { $0.value < $1.value })?.key, !told, well || seconds >= 60 {
      told = true
      Reports.send("window_stuck", ["how": most, "at_least_seconds": seconds])
    }
    if well { wrong = [:] }
  }
}
