// What goes wrong on this computer, and how Waffles is used, told to Waffles' maker while "Share usage data" is
// on, and never otherwise. reports.json (shared/reports.json, built into this exe) is all that can be told. Send is the
// only way out, and what leaves is that file's own words and numbers: what Send is given is only ever compared with
// them. So no name, path, message or address can get out, whoever calls it, with whatever. A report that can't be sent
// is dropped, and nothing waits for one.

using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

namespace Waffles {
  static class Reports {
    const int Most = 20; // of each event a day, unless the list says otherwise: what fails over and over says so twenty times
    static readonly HttpClient Client = new HttpClient(new HttpClientHandler { UseCookies = false }) { Timeout = TimeSpan.FromSeconds(20) };
    static readonly Lazy<Dictionary<string, object>> List = new Lazy<Dictionary<string, object>>(Read);
    static readonly Lazy<string> Id = new Lazy<string>(() => (string)List.Value["id"] == "copy" ? Kept() : Guid.NewGuid().ToString());
    static readonly Dictionary<string, int> times = new Dictionary<string, int>();
    static readonly string Before = Guid.NewGuid().ToString();
    static DateTime day;
    static readonly object gate = new object();
    public static Task Line = Task.CompletedTask; // one after the other, away from whatever sends them
    // Tests put another here.
    public static Func<string, string, Task> Post = async (to, body) => {
      using (var data = new StringContent(body, Encoding.UTF8, "application/json")) using (await Client.PostAsync(to, data)) { }
    };

    static Dictionary<string, object> Read() {
      using (var s = typeof(Reports).Assembly.GetManifestResourceStream("reports.json"))
      using (var r = new StreamReader(s, Encoding.UTF8)) return Of(new JavaScriptSerializer().DeserializeObject(r.ReadToEnd()));
    }
    static Dictionary<string, object> Of(object o) => o as Dictionary<string, object>;

    public static void Send(string name, params (string, object)[] facts) {
      var all = new Dictionary<string, object>();
      foreach (var (fact, value) in facts) all[fact] = value;
      Send(name, all);
    }
    public static void Send(string name, Dictionary<string, object> facts) {
      var told = SetupState.Told; // when it happened, not when its turn comes
      lock (gate) Line = Line.ContinueWith(async _ => { try { await Tell(name, facts, told); } catch { } }, TaskScheduler.Default).Unwrap();
    }
    // An update that waits to be put in is found at every look, also after the next start. Each is told once.
    public static void Found(long build) {
      var file = Path.Combine(Config.Home, "update-found");
      try { if (File.ReadAllText(file) == build.ToString()) return; } catch { }
      if (!SetupState.Sharing || !SetupState.Told) return;
      try { File.WriteAllText(file, build.ToString()); } catch { }
      Send("update_found");
    }
    // `told`: they have seen that it tells more than it did when they said yes.
    static async Task Tell(string name, Dictionary<string, object> facts, bool told) {
      if (!Config.IsDefaultHome || !SetupState.Sharing) return;
      if (!told && !((object[])List.Value["until_told"]).Contains(name)) return;
      var said = Allowed(name, facts);
      if (said == null) return;
      if (day != DateTime.UtcNow.Date) { day = DateTime.UtcNow.Date; times.Clear(); }
      times.TryGetValue(name, out var n);
      if (n >= (Of(Of(List.Value["events"])[name]).TryGetValue("most", out var most) ? Number(most) : Most)) return;
      times[name] = n + 1;
      said["$process_person_profile"] = false;
      said["$geoip_disable"] = true;
      said["version"] = Digits("[0-9]{1,4}([.][0-9]{1,4}){2}", typeof(Reports).Assembly.GetName().Version.ToString(3));
      if (told) said["build"] = Digits("20[0-9]{10}", Updater.Installed() is Dictionary<string, object> i && i.TryGetValue("build", out var b) ? b : null);
      if (told) said["system"] = "windows";
      if (told) said["system_version"] = Digits("[0-9]{1,3}[.][0-9]{1,3}[.][0-9]{1,6}", Environment.OSVersion.Version.ToString(3));
      await Post((string)List.Value["to"], new JavaScriptSerializer().Serialize(new Dictionary<string, object> { ["api_key"] = List.Value["key"], ["event"] = name, ["distinct_id"] = told ? Id.Value : Before, ["properties"] = said }));
    }

    // The words and numbers of the list that say this; null if it has none for it.
    static Dictionary<string, object> Allowed(string name, Dictionary<string, object> facts) {
      if (!Of(List.Value["events"]).TryGetValue(name, out var entry)) return null;
      var said = new Dictionary<string, object>();
      foreach (var fact in Of(Of(entry)["facts"])) {
        facts.TryGetValue(fact.Key, out var given);
        object say = null;
        foreach (var can in (object[])fact.Value) {
          if (can is string word) { if (word == (given as string)) { say = word; break; } if (word == "other") say = word; }
          else if (Number(given) >= Number(can)) say = can; // they go up
        }
        if (say == null) return null;
        said[fact.Key] = say;
      }
      return said;
    }
    static double Number(object o) => o is int || o is long || o is double || o is decimal ? Convert.ToDouble(o, CultureInfo.InvariantCulture) : double.NaN;
    // The app's version and the like aren't on the list: digits and dots, or nothing.
    static string Digits(string like, object given) {
      var s = Convert.ToString(given, CultureInfo.InvariantCulture) ?? "";
      return Regex.IsMatch(s, "\\A(?:" + like + ")\\z") ? s : "unknown";
    }
    // With "id": "copy" in the list: the same ID for as long as this copy is installed.
    static string Kept() {
      var file = Path.Combine(Config.Home, "usage-id");
      try { if (Guid.TryParseExact(File.ReadAllText(file), "D", out var had)) return had.ToString(); } catch { }
      var id = Guid.NewGuid().ToString();
      try { File.WriteAllText(file, id); } catch { }
      return id;
    }

    // What happened in the engine since we last asked (node/src/ended.ts): how connecting a source went, what was used.
    static double Now => (DateTime.UtcNow - new DateTime(1970, 1, 1)).TotalMilliseconds;
    static double heard = Now, agreed;
    // The switch was just put on: what the engine began to count before that stays here.
    public static void FromNow() => agreed = Now;
    public static void FromEngine(Dictionary<string, object> status) {
      if (status == null || !status.TryGetValue("ended", out var list) || !(list is object[] ended)) return;
      foreach (var e in ended) {
        if (!(e is Dictionary<string, object> facts) || !facts.TryGetValue("at", out var at) || !(Number(at) > heard)) continue;
        heard = Number(at);
        if (facts.TryGetValue("since", out var since) && Number(since) < agreed || heard < agreed) continue;
        Send(facts.TryGetValue("event", out var name) ? name as string ?? "" : "", facts);
      }
    }
  }

  // Is there something to see in the open window, and does it answer? Asked every second from a thread of its own, which
  // goes on when the window hangs. `look`, in the window's thread: "" when all is well, null when nobody can see the
  // window, else what is wrong (window_stuck in the list).
  sealed class Watch {
    [DllImport("kernel32.dll")] static extern bool QueryUnbiasedInterruptTime(out ulong time);
    static double Clock() { QueryUnbiasedInterruptTime(out var t); return t / 1e7; } // seconds, without the time the computer slept
    readonly AutoResetEvent opened = new AutoResetEvent(false);
    readonly Dictionary<string, int> wrong = new Dictionary<string, int>(); // since `began`: what was wrong, and how often
    double began;
    bool told;
    public void Opened() => opened.Set();
    public Watch(SynchronizationContext window, Func<string> look) {
      new Thread(() => {
        string said = null;
        for (bool open = false; ; open = opened.WaitOne(said == null ? Timeout.Infinite : 1000) || said != null) try {
          var asked = Clock();
          using (var done = new ManualResetEvent(false)) {
            window.Post(_ => { try { said = look(); } catch { said = "blank"; } done.Set(); }, null);
            while (!done.WaitOne(1000)) if (open) Saw("app", asked); // no window yet: only slow to start
          }
          Saw(said, asked);
        } catch { said = ""; }
      }) { IsBackground = true }.Start();
    }
    // Told once: when it is over, or after a minute of it. Under five seconds the list has no number for it.
    void Saw(string what, double asked) {
      bool well = string.IsNullOrEmpty(what);
      if (!well) {
        if (wrong.Count == 0) { began = asked; told = false; }
        wrong[what] = wrong.TryGetValue(what, out var n) ? n + 1 : 1;
      }
      var seconds = Clock() - began;
      if (wrong.Count > 0 && !told && (well || seconds >= 60)) {
        told = true;
        Reports.Send("window_stuck", ("how", wrong.OrderByDescending(w => w.Value).First().Key), ("at_least_seconds", seconds));
      }
      if (well) wrong.Clear();
    }
  }
}
