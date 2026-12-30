// Opens the Mac app's own window (Window.swift) on a page of the test's, and prints what would have been posted about it.
// Nothing comes onto the screen: the window only believes that it is there. Nothing leaves.
//   window <address> <seconds until the window is closed>
import AppKit

extension NSWindow {
  @objc var believesVisible: Bool { Main.open }
  @objc var believesInSight: OcclusionState { .visible }
  @objc func rememberedNowhere(_ name: String) -> Bool { true } // its place would go into the settings of whoever runs the tests
}

@main enum Main {
  static var open = true
  static func main() {
    setbuf(stdout, nil)
    for (its, ours) in [
      (#selector(getter: NSWindow.isVisible), #selector(getter: NSWindow.believesVisible)),
      (#selector(getter: NSWindow.occlusionState), #selector(getter: NSWindow.believesInSight)),
      (#selector(NSWindow.setFrameAutosaveName(_:)), #selector(NSWindow.rememberedNowhere(_:))),
    ] { method_exchangeImplementations(class_getInstanceMethod(NSWindow.self, its)!, class_getInstanceMethod(NSWindow.self, ours)!) }
    UserDefaults.standard.setVolatileDomain([Reports.key: true, Reports.toldKey: true], forName: UserDefaults.argumentDomain)
    Reports.post = { _, body in print(String(decoding: body, as: UTF8.self)) }
    NSApplication.shared.setActivationPolicy(.prohibited)
    let window = MainWindowController()
    window.loadForSnapshot(URL(string: CommandLine.arguments[1])!)
    DispatchQueue.main.asyncAfter(deadline: .now() + Double(CommandLine.arguments[2])!) {
      open = false
      DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { Reports.wait(); exit(0) } // it looks every second
    }
    NSApplication.shared.run()
  }
}
