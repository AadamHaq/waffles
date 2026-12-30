// Runs the Windows app's Reports.cs and its switch (Onboarding.cs) as they are, with stand-ins for the parts of the app
// they lean on, and prints what would have been posted. ../reports.test.ts says what to do, on stdin. Nothing leaves.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Reflection;
using System.Text.Json;
using System.Threading.Tasks;

namespace System.Web.Script.Serialization {
  // .NET Framework's own, as far as those two files use it.
  class JavaScriptSerializer {
    static object Plain(JsonElement e) => e.ValueKind switch {
      JsonValueKind.Object => e.EnumerateObject().ToDictionary(p => p.Name, p => Plain(p.Value)),
      JsonValueKind.Array => e.EnumerateArray().Select(Plain).ToArray(),
      JsonValueKind.String => e.GetString(),
      JsonValueKind.Number => e.TryGetInt32(out var i) ? i : e.TryGetInt64(out var l) ? (object)l : e.GetDouble(),
      JsonValueKind.True => true, JsonValueKind.False => false, _ => null,
    };
    public object DeserializeObject(string s) => Plain(JsonDocument.Parse(s).RootElement);
    public T Deserialize<T>(string s) => (T)DeserializeObject(s);
    public string Serialize(object o) => JsonSerializer.Serialize(o);
  }
}
namespace Waffles {
  static class Config { public static string Home = Environment.GetEnvironmentVariable("WAFFLES_HOME"); public static bool IsDefaultHome = true; }
  static class Updater { public static object Build = 202612250600; public static Dictionary<string, object> Installed() => new Dictionary<string, object> { ["build"] = Build }; }
  static class App { public static void OpenInBrowser(string url) { } }
  static class AppLog { public static void Write(string line) { } }
  sealed class Health { public string Base = ""; }
  sealed class LocalApi { public Task<(Dictionary<string, object>, string)> AskAsync(string b, string method, object prms, bool slow) => Task.FromResult<(Dictionary<string, object>, string)>((null, "")); }

  static class Program {
    static void Main() {
      var own = Reports.Post;
      Reports.Post = (to, body) => { Console.WriteLine(to + "\t" + body); return Task.CompletedTask; };
      // As with this word in the list.
      if (Environment.GetEnvironmentVariable("REPORTS_ID") is string id) ((Lazy<Dictionary<string, object>>)typeof(Reports).GetField("List", BindingFlags.NonPublic | BindingFlags.Static).GetValue(null)).Value["id"] = id;
      for (string line; (line = Console.ReadLine()) != null; ) {
        var ask = (Dictionary<string, object>)new System.Web.Script.Serialization.JavaScriptSerializer().DeserializeObject(line);
        if (ask.TryGetValue("share", out var on)) SetupState.Share((bool)on);
        if (ask.ContainsKey("before")) { System.IO.File.WriteAllText(System.IO.Path.Combine(Config.Home, "share-usage"), "on"); System.IO.File.Delete(System.IO.Path.Combine(Config.Home, "share-usage-told")); }
        if (ask.ContainsKey("seen")) SetupState.Tell();
        if (ask.TryGetValue("elsewhere", out var other)) Config.IsDefaultHome = !(bool)other;
        if (ask.TryGetValue("build", out var build)) Updater.Build = build;
        if (ask.TryGetValue("post", out var there)) Reports.Post = (to, body) => own((string)there, body);
        if (ask.ContainsKey("stall")) Reports.Post = (to, body) => Task.Delay(-1);
        var took = Stopwatch.StartNew();
        if (ask.TryGetValue("send", out var name)) Reports.Send((string)name, (Dictionary<string, object>)ask["facts"]);
        if (ask.TryGetValue("look", out var times)) for (var i = 0; i < (int)times; i++) new Looks().Check(false).Wait();
        if (ask.TryGetValue("status", out var status)) Reports.FromEngine((Dictionary<string, object>)status);
        if (!ask.ContainsKey("wait")) Reports.Line.Wait();
        Console.WriteLine("done " + took.ElapsedMilliseconds);
      }
    }
  }
}
