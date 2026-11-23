using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

namespace HoHPlanner.Bridge.Editor
{
    /// <summary>
    /// The last result of each test of this project, kept in Library/HoHPlanner/test-results.json (not shared through
    /// version control), with when it ran and the export (ir hash) the project was imported from then. Filled by
    /// PlannerTestResults when the Unity Test Framework is installed; read by PlannerReport.
    /// </summary>
    public static class PlannerTestLog
    {
        public const string File = "Library/HoHPlanner/test-results.json";
        public const int MaxTests = 5000;

        public sealed class Entry
        {
            public string name;
            public string result;
            public string message;
            public string at;
            public string irHash;
        }

        public static List<Entry> Load(string path = null)
        {
            path = path ?? File;
            try
            {
                return System.IO.File.Exists(path) ? JsonConvert.DeserializeObject<List<Entry>>(System.IO.File.ReadAllText(path)) ?? new List<Entry>() : new List<Entry>();
            }
            catch (JsonException)
            {
                return new List<Entry>();
            }
        }

        /// <summary>Keeps the newest result per test: a run of some tests leaves the others' last results as they were.</summary>
        public static void Record(IEnumerable<Entry> results, DateTime at, string root = null, string path = null)
        {
            path = path ?? File;
            var hash = IrHash(root ?? PlannerBridgeSettings.instance.Root);
            var all = Load(path).Where(e => e?.name != null).ToDictionary(e => e.name, StringComparer.Ordinal);
            foreach (var e in results)
            {
                if (e?.name == null) continue;
                e.at = at.ToString("o");
                e.irHash = hash ?? "";
                if (e.message != null && e.message.Length > 300) e.message = e.message.Substring(0, 300);
                all[e.name] = e;
            }
            Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(path)));
            var list = all.Values.OrderByDescending(e => e.at, StringComparer.Ordinal).Take(MaxTests).OrderBy(e => e.name, StringComparer.Ordinal).ToList();
            System.IO.File.WriteAllText(path, JsonConvert.SerializeObject(list, Formatting.Indented));
        }

        /// <summary>The hash of ir/engine-ir.json of the export the project was last imported from, or null.</summary>
        public static string IrHash(string root)
        {
            var manifest = $"{root}/hoh-engine.json";
            if (!System.IO.File.Exists(manifest)) return null;
            try
            {
                return PlannerManifest.Parse(System.IO.File.ReadAllText(manifest)).FileHashes.TryGetValue("ir/engine-ir.json", out var h) ? h : null;
            }
            catch (Exception e) when (e is PlannerImportException || e is JsonException || e is IOException)
            {
                return null;
            }
        }

        public static JArray ToReport(IEnumerable<Entry> entries) =>
            new JArray(entries.Select(e =>
            {
                var o = new JObject { ["name"] = e.name.Length > 300 ? e.name.Substring(0, 300) : e.name, ["result"] = e.result, ["at"] = e.at ?? "", ["irHash"] = e.irHash ?? "" };
                if (!string.IsNullOrEmpty(e.message)) o["message"] = e.message;
                return o;
            }));
    }
}
