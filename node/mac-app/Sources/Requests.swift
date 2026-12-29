// Someone is waiting for the person's answer: said once, as a notification,
// unless the window is in front. A click opens the bell (ui/src/requests.js).
//
// Quietly: macOS delivers a "provisional" notification to Notification Center
// without a banner or a sound, and never asks whether Waffles may. A person who
// wants banners turns them on there, or in System Settings.

import AppKit
import UserNotifications

final class Requests: NSObject, UNUserNotificationCenterDelegate {
  private var onOpen: (() -> Void)?
  private let key = "toldRequest"
  // There is no notification centre for a program outside an app bundle (a build being tried by itself).
  private lazy var center: UNUserNotificationCenter? = Bundle.main.bundleIdentifier == nil ? nil : .current()

  // From the start: a click on one can be what opened the app.
  func start(_ open: @escaping () -> Void) {
    onOpen = open
    center?.delegate = self
  }

  func tell(_ latest: [String: Any]?, inFront: Bool) {
    guard let id = latest?["id"] as? String, UserDefaults.standard.string(forKey: key) != id else { return }
    UserDefaults.standard.set(id, forKey: key)
    guard !inFront, let center else { return }
    let c = UNMutableNotificationContent()
    c.title = latest?["title"] as? String ?? "Someone is waiting for your answer"
    c.body = latest?["detail"] as? String ?? ""
    center.requestAuthorization(options: [.alert, .provisional]) { ok, _ in
      if ok { center.add(UNNotificationRequest(identifier: "request", content: c, trigger: nil)) }
    }
  }

  func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse, withCompletionHandler done: @escaping () -> Void) {
    DispatchQueue.main.async { [weak self] in self?.onOpen?() }
    done()
  }
}
