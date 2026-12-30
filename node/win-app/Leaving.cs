// `WafflesApp.exe --uninstalling [--quiet]`: the uninstallers (setup/Setup.cs, ../install.ps1) run this first. With "Share
// usage data" on it asks what made the person remove Waffles, and tells that (uninstalled in shared/reports.json). With
// it off it does nothing. Nobody has to answer: it closes by itself after a minute, and the uninstaller goes on.
using System;
using System.Drawing;
using System.Windows.Forms;

namespace Waffles {
  static class Leaving {
    static readonly (string Why, string Says)[] Reasons = {
      ("did_not_work", "Something didn’t work"), ("could_not_connect", "It couldn’t read my chats"), ("hard_to_set_up", "It was hard to set up"),
      ("not_useful", "I didn’t need it"), ("privacy", "I’m worried about my privacy"), ("only_trying", "I was only trying it"), ("another_reason", "Another reason"),
    };
    public static void Ask(bool quiet) {
      if (!Config.IsDefaultHome || !SetupState.Sharing || !SetupState.Told) return;
      var why = "not_asked";
      if (!quiet) {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        why = "skipped";
        using (var f = new Form { Text = "Removing Waffles", Icon = App.MakeIcon(32), BackColor = Color.White, Font = new Font("Segoe UI", 10f), AutoScaleMode = AutoScaleMode.Dpi, AutoScaleDimensions = new SizeF(96, 96),
          FormBorderStyle = FormBorderStyle.FixedDialog, MaximizeBox = false, MinimizeBox = false, StartPosition = FormStartPosition.CenterScreen, TopMost = true, ClientSize = new Size(420, 392) })
        using (var minute = new Timer { Interval = 60000 }) {
          f.Controls.Add(new Label { Text = "What made you remove Waffles?", Font = new Font("Segoe UI Semibold", 14f), Location = new Point(22, 18), Size = new Size(380, 32) });
          f.Controls.Add(new Label { Text = "Your answer goes to Waffles without your name.", ForeColor = Color.FromArgb(0x55, 0x55, 0x55), Location = new Point(24, 52), Size = new Size(380, 24) });
          var y = 88;
          foreach (var (reason, says) in Reasons) {
            var r = new RadioButton { Text = says, Location = new Point(26, y), Size = new Size(370, 28) };
            r.CheckedChanged += (s, e) => { if (r.Checked) why = reason; };
            f.Controls.Add(r);
            y += 33;
          }
          var ok = new Button { Text = "Continue", DialogResult = DialogResult.OK, Location = new Point(296, 342), Size = new Size(100, 32), FlatStyle = FlatStyle.System };
          f.Controls.Add(ok);
          f.AcceptButton = ok;
          f.ActiveControl = ok; // no answer is ready made
          minute.Tick += (s, e) => f.Close();
          minute.Start();
          f.ShowDialog();
        }
      }
      Reports.Send("uninstalled", ("why", why));
      Reports.Line.Wait(5000);
    }
  }
}
