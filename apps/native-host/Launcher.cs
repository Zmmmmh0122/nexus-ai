using System;
using System.Diagnostics;
using System.IO;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using Microsoft.Win32;

// The browser starts this console executable with its extension origin as argv[1].
// Only the explicit --register invocation changes a per-user browser setting.
internal static class Launcher {
    const string Host = "ai.nexus.local_host";

    static int Register(string browser, string id) {
        if ((browser != "chrome" && browser != "edge") || !Regex.IsMatch(id, "^[a-p]{32}$"))
            throw new ArgumentException("Expected --register chrome|edge <32-letter extension ID>");
        string vendor = browser == "chrome" ? @"Google\Chrome" : @"Microsoft\Edge";
        string key = @"Software\" + vendor + @"\NativeMessagingHosts\" + Host;
        string dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "NexusAI", "runtime");
        Directory.CreateDirectory(dir);
        string manifest = Path.Combine(dir, Host + "." + browser + "." + id + ".json");
        string json = new JavaScriptSerializer().Serialize(new {
            name = Host, description = "Nexus AI browser bridge",
            path = Process.GetCurrentProcess().MainModule.FileName, type = "stdio",
            allowed_origins = new [] { "chrome-extension://" + id + "/" }
        });
        using (var entry = Registry.CurrentUser.CreateSubKey(key)) {
            string existing = entry.GetValue(null) as string;
            if (!String.IsNullOrEmpty(existing) && !String.Equals(existing, manifest, StringComparison.OrdinalIgnoreCase))
                throw new IOException("Another host is registered. No changes made: " + existing);
            if (File.Exists(manifest)) {
                if (File.ReadAllText(manifest) != json)
                    throw new IOException("Existing manifest differs. No changes made: " + manifest);
            } else {
                using (var stream = new FileStream(manifest, FileMode.CreateNew, FileAccess.Write))
                using (var writer = new StreamWriter(stream)) writer.Write(json);
            }
            entry.SetValue("", manifest);
        }
        Console.WriteLine(manifest);
        return 0;
    }

    // Keep each small frame moving even while the browser holds stdin open.
    static void Pump(Stream source, Stream destination) {
        byte[] bytes = new byte[16384];
        int count;
        while ((count = source.Read(bytes, 0, bytes.Length)) > 0) {
            destination.Write(bytes, 0, count);
            destination.Flush();
        }
    }

    static int Main(string[] args) {
        try {
            if (args.Length == 3 && args[0] == "--register") return Register(args[1], args[2]);
            if (args.Length == 0 || !Regex.IsMatch(args[0], "^chrome-extension://[a-p]{32}/$")) return 2;
            string dir = AppDomain.CurrentDomain.BaseDirectory;
            string app = Path.GetFullPath(Path.Combine(dir, @"..\..\Nexus AI.exe"));
            var info = new ProcessStartInfo(app, "host.mjs " + args[0]) {
                WorkingDirectory = dir, UseShellExecute = false, CreateNoWindow = true,
                RedirectStandardInput = true, RedirectStandardOutput = true
            };
            info.EnvironmentVariables["ELECTRON_RUN_AS_NODE"] = "1";
            using (var child = Process.Start(info)) {
                System.Threading.Tasks.Task.Run(() => {
                    using (var input = child.StandardInput.BaseStream) Pump(Console.OpenStandardInput(), input);
                });
                Pump(child.StandardOutput.BaseStream, Console.OpenStandardOutput());
                child.WaitForExit();
                return child.ExitCode;
            }
        } catch (Exception error) {
            Console.Error.WriteLine(error.Message);
            return 1;
        }
    }
}
