import SwiftUI

struct Welcome: View {
  let first: Bool
  let finish: (Bool) -> Void
  @State private var sharing = UserDefaults.standard.object(forKey: Reports.key) as? Bool ?? true
  @State private var disk = Permissions.hasFullDiskAccess() == true
  @State private var trusted = AXRead.trusted
  @State private var probing = false
  @State private var access: Permissions.Access?
  @State private var openedFiles = false
  // For the reports, once Continue was pressed with the switch on: what was off as this window opened, and how often
  // the buttons for it were pressed.
  @State private var opened = Date()
  @State private var missed: Set<String> = Set((Permissions.route == .none || Permissions.hasFullDiskAccess() == true ? [] : ["disk_access"]) + (AXRead.trusted ? [] : ["accessibility"]))
  @State private var presses: [String: Int] = [:]
  // Each step here, in order, and when (setup_did in the list).
  @State private var steps: [(String, Date)] = []

  var body: some View {
    VStack(spacing: 20) {
      Image(nsImage: NSApp.applicationIconImage).resizable().frame(width: 76, height: 76)
      VStack(spacing: 6) {
        Text(first ? "Welcome to Waffles" : "Permissions & usage").font(.system(size: 28, weight: .bold))
        Text("Choose how Waffles works on this Mac.").font(.title3).foregroundColor(.secondary)
      }
      Divider()
      row("See conversations locally", "Give waffles local access to your conversations so that it can connect your agents to your messages on WhatsApp, Slack, Teams, Discord etc.") {
        if Permissions.route != .none {
          if disk { enabled }
          else {
            Button("Disk Access", action: openDiskAccess).disabled(probing && Permissions.route == .filesAndFolders)
          }
        }
      }
      if Permissions.route == .filesAndFolders, !disk, let hint = filesHint {
        Text(hint).font(.callout).foregroundColor(.secondary).fixedSize(horizontal: false, vertical: true)
          .frame(maxWidth: .infinity, alignment: .leading)
      }
      Divider()
      row("Accessibility", "Lets waffles see which chat applications are open to enhance your communication") {
        if trusted { enabled }
        else {
          Button("Open Accessibility") {
            presses["accessibility", default: 0] += 1
            steps.append(("accessibility", Date()))
            AXIsProcessTrustedWithOptions([kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary)
            NSWorkspace.shared.open(OverlayPermissionController.paneURL)
          }
        }
      }
      if Reports.available {
        Divider()
        row("Share usage data", "Which parts of Waffles you use and where it gets stuck, under a random ID. Never your messages or contacts.") {
          Toggle("Share usage data", isOn: $sharing).labelsHidden().toggleStyle(.switch)
        }
      }
      Divider()
      HStack {
        Link("Privacy policy", destination: URL(string: AppConfig.defaultServer + "/privacy")!)
        Text("·")
        Link("Terms", destination: URL(string: AppConfig.defaultServer + "/terms")!)
        Spacer()
        Button(first ? "Continue" : "Save") {
          finish(sharing)
          if first {
            var last = opened
            for (i, step) in ([("opened", opened)] + steps + [("continue", Date())]).prefix(50).enumerated() {
              Reports.send("setup_did", ["page": "welcome", "did": step.0, "which": "none", "at_least_nth": i + 1, "at_least_seconds": step.1.timeIntervalSince(last)])
              last = step.1
            }
          }
          for what in missed.sorted() where first || presses[what] != nil {
            Reports.send("stuck", ["on": what, "end": (what == "accessibility" ? trusted : disk) ? "done" : "gave_up",
              "at_least_seconds": Date().timeIntervalSince(opened), "at_least_presses": presses[what] ?? 0])
          }
        }.controlSize(.large).keyboardShortcut(.defaultAction)
      }
    }.padding(32).frame(width: 570).background(Color.white)
      .accentColor(Color(nsColor: Brand.accent))
      .onReceive(Timer.publish(every: 1.5, on: .main, in: .common).autoconnect()) { _ in
        trusted = AXRead.trusted
        guard Permissions.asksEveryLaunch, !probing else { return }
        probing = true
        Permissions.fullDiskAccessInChild { disk = $0 == true; probing = false }
      }
      // macOS 27: back from Files & Folders, see whether the switch took.
      .onReceive(NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)) { _ in
        if openedFiles { tryReading() }
      }
  }

  // macOS 27 lists Waffles under Files & Folders only after it has tried to
  // read, so try first and open the list when that has been answered.
  private func openDiskAccess() {
    presses["disk_access", default: 0] += 1
    steps.append(("disk_access", Date()))
    guard Permissions.route == .filesAndFolders else { NSWorkspace.shared.open(Permissions.paneURL); return }
    tryReading {
      // WhatsApp is installed but its chats look missing: macOS may be hiding them, so open the list anyway.
      guard !disk, access != .missing || Permissions.whatsAppInstalled else { return }
      openedFiles = true
      NSWorkspace.shared.open(Permissions.paneURL)
    }
  }

  private func tryReading(_ then: @escaping () -> Void = {}) {
    guard !probing else { return }
    probing = true
    Permissions.tryReading { access = $0; disk = $0 == .readable; probing = false; then() }
  }

  private var filesHint: String? {
    if openedFiles { return "In Files & Folders, find Waffles and switch on WhatsApp under it, then come back here." + (access == .missing ? " Not in the list? Open WhatsApp, check you’re signed in, then press Disk Access again." : "") }
    return access == .missing ? "Waffles can’t find WhatsApp on this Mac. Install it, sign in, then press Disk Access again. Or press Continue and do this later." : nil
  }

  private var enabled: some View { Label("Enabled", systemImage: "checkmark.circle.fill").foregroundColor(.green) }
  private func row<Content: View>(_ title: String, _ detail: String, @ViewBuilder action: () -> Content) -> some View {
    HStack(spacing: 18) {
      VStack(alignment: .leading, spacing: 5) {
        Text(title).font(.headline)
        Text(detail).foregroundColor(.secondary).fixedSize(horizontal: false, vertical: true)
      }.frame(maxWidth: .infinity, alignment: .leading)
      VStack(spacing: 6) { action() }
    }
  }
}
