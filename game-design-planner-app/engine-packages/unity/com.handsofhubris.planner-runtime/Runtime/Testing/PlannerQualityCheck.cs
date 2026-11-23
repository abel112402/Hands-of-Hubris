using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Unity.Profiling;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.UIElements;

namespace HoHPlanner.Runtime
{
    /// <summary>What an input source can say about its bindings (the quality check reads it).</summary>
    public interface IPlannerInputCheck
    {
        /// <summary>The actions the game reads and the keyboard/mouse and gamepad paths each one is bound to.</summary>
        IReadOnlyList<PlannerInputBinding> Bindings { get; }
    }

    public sealed class PlannerInputBinding
    {
        public string Action;
        public string[] Keyboard;
        public string[] Gamepad;
    }

    /// <summary>
    /// The quality check of a built player (plans/UNITY_PLAYABLE_GAME_GENERATION_PLAN.md, phase 24): start it with
    /// <c>-hohQualityTest</c> (and <c>-hohQualityReport &lt;file&gt;</c> for a JSON report), with graphics, at the
    /// resolution to check (<c>-screen-width</c>, <c>-screen-height</c>). On the first scene it measures, after a warm-up:
    /// the frame time (mean, 95th percentile, worst) and the memory in use, against <c>-hohFrameBudgetMs</c> and
    /// <c>-hohMemoryBudgetMb</c> when the plan has those budgets; checks that every action the chosen systems read has a
    /// keyboard binding; that the HUD is there with its bound elements, on screen; and, with <c>-hohLoadSlot &lt;slot&gt;</c>,
    /// that a save written by an earlier build loads (each slot, comma-separated); <c>-hohSaveSlot &lt;slot&gt;</c> saves this
    /// build's game for the next builds. It quits with 0 when every check
    /// passed, 1 otherwise. Without the argument it does nothing.
    /// </summary>
    public sealed class PlannerQualityCheck : MonoBehaviour
    {
        public const string Argument = "-hohQualityTest";
        public const string ReportArgument = "-hohQualityReport";
        const float WarmUp = 2f;

        [Serializable]
        sealed class Check
        {
            public string name;
            public bool passed;
            public string detail;
        }

        [Serializable]
        sealed class Report
        {
            public string scene;
            public string runtimeVersion;
            public string unityVersion;
            public string platform;
            public string graphics;
            public int width;
            public int height;
            public string persistentDataPath;
            public float frameMeanMs;
            public float frameP95Ms;
            public float frameMaxMs;
            public int frames;
            public float memoryMb;
            public bool passed;
            public List<Check> checks = new List<Check>();
        }

        readonly Report report = new Report();

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
        static void Begin()
        {
            if (!Environment.GetCommandLineArgs().Contains(Argument)) return;
            var go = new GameObject("Planner quality check");
            DontDestroyOnLoad(go);
            go.AddComponent<PlannerQualityCheck>();
        }

        static string Arg(string name)
        {
            var args = Environment.GetCommandLineArgs();
            var i = Array.IndexOf(args, name);
            return i >= 0 && i + 1 < args.Length ? args[i + 1] : null;
        }

        static float? Number(string name) =>
            float.TryParse(Arg(name), System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out var v) ? v : (float?)null;

        void Add(string name, bool passed, string detail)
        {
            report.checks.Add(new Check { name = name, passed = passed, detail = detail });
            Debug.Log($"[Planner quality] {(passed ? "PASS" : "FAIL")} {name}: {detail}");
        }

        static T One<T>() where T : UnityEngine.Object => FindFirstObjectByType<T>(FindObjectsInactive.Include);

        IEnumerator Start()
        {
            report.scene = SceneManager.GetActiveScene().name;
            report.runtimeVersion = PlannerRuntimeInfo.Version;
            report.unityVersion = Application.unityVersion;
            report.platform = Application.platform.ToString();
            report.graphics = SystemInfo.graphicsDeviceType.ToString();
            report.width = Screen.width;
            report.height = Screen.height;
            report.persistentDataPath = Application.persistentDataPath;
            yield return Performance();
            try
            {
                InputChecks();
            }
            catch (Exception e)
            {
                Add("input", false, e.Message);
            }
            yield return Hud();
            yield return Saves();
            // -hohSaveSlot <slot>: this build's save, for the next builds' compatibility check.
            var keep = Arg("-hohSaveSlot");
            var saver = FindObjectsByType<MonoBehaviour>(FindObjectsSortMode.None).OfType<IPlannerSaveSystem>().FirstOrDefault();
            if (keep != null && saver != null)
            {
                try
                {
                    saver.Save(keep);
                }
                catch (Exception e)
                {
                    Add("save for later builds", false, e.Message);
                }
            }
            report.passed = report.checks.Count > 0 && report.checks.All(c => c.passed);
            var file = Arg(ReportArgument);
            if (file != null) File.WriteAllText(file, JsonUtility.ToJson(report, true));
            Debug.Log($"[Planner quality] {(report.passed ? "PASSED" : "FAILED")}: {report.checks.Count(c => c.passed)}/{report.checks.Count} checks.");
            Application.Quit(report.passed ? 0 : 1);
        }

        // ---- frame time and memory, while the camera sweeps the level ----

        IEnumerator Performance()
        {
            var seconds = Mathf.Clamp(Number("-hohQualitySeconds") ?? 5f, 1f, 120f);
            var player = One<PlannerPlayer>();
            var start = player != null ? player.transform.position : Vector3.zero;
            // What the frames cost, not the display's refresh: no vertical sync and no frame rate cap while timing.
            var vSync = QualitySettings.vSyncCount;
            var cap = Application.targetFrameRate;
            QualitySettings.vSyncCount = 0;
            Application.targetFrameRate = -1;
            var memory = new[] { "System Used Memory", "Total Used Memory", "Total Reserved Memory", "GC Reserved Memory" }
                .Select(n => ProfilerRecorder.StartNew(ProfilerCategory.Memory, n)).ToArray();
            for (var t = 0f; t < WarmUp; t += Time.unscaledDeltaTime) yield return null;
            var frames = new List<float>();
            var peak = 0L;
            for (var t = 0f; t < seconds; t += Time.unscaledDeltaTime)
            {
                // Turn the player round on the spot, so the camera sweeps the level while the frames are timed.
                if (player != null) player.Teleport(start, t * 72f % 360f);
                yield return null;
                frames.Add(Time.unscaledDeltaTime * 1000f);
                peak = Math.Max(peak, MemoryInUse(memory));
            }
            foreach (var r in memory) r.Dispose();
            QualitySettings.vSyncCount = vSync;
            Application.targetFrameRate = cap;
            frames.Sort();
            report.frames = frames.Count;
            report.frameMeanMs = frames.Count > 0 ? frames.Average() : 0f;
            report.frameP95Ms = frames.Count > 0 ? frames[Mathf.Min(frames.Count - 1, Mathf.FloorToInt(frames.Count * 0.95f))] : 0f;
            report.frameMaxMs = frames.Count > 0 ? frames[frames.Count - 1] : 0f;
            report.memoryMb = peak / (1024f * 1024f);
            var frameBudget = Number("-hohFrameBudgetMs");
            var budgetText = frameBudget == null ? "no frame time budget in the plan" : $"budget {frameBudget.Value:0.##} ms";
            Add("frame time", frames.Count > 0 && (frameBudget == null || report.frameMeanMs <= frameBudget.Value),
                $"mean {report.frameMeanMs:0.00} ms, 95% {report.frameP95Ms:0.00} ms, worst {report.frameMaxMs:0.00} ms over {frames.Count} frames at {Screen.width}x{Screen.height} ({report.graphics}{(Application.isBatchMode ? ", batch mode: frames are not shown, so this is not the real cost" : "")}, no vsync); {budgetText}");
            var memoryBudget = Number("-hohMemoryBudgetMb");
            var memoryText = memoryBudget == null ? "no memory budget in the plan" : $"budget {memoryBudget.Value:0.##} MB";
            Add("memory", report.memoryMb > 0f && (memoryBudget == null || report.memoryMb <= memoryBudget.Value), report.memoryMb > 0f ? $"{report.memoryMb:0} MB in use at most; {memoryText}" : "could not be measured in this player");
            if (player != null) player.Teleport(start, 0f);
        }

        /// <summary>The largest of Unity's memory counters (the system's view of the process first), or the managed heap.</summary>
        static long MemoryInUse(ProfilerRecorder[] recorders)
        {
            var best = 0L;
            foreach (var r in recorders) if (r.Valid) best = Math.Max(best, r.LastValue);
            best = Math.Max(best, UnityEngine.Profiling.Profiler.GetTotalReservedMemoryLong());
            return best > 0 ? best : GC.GetTotalMemory(false);
        }

        // ---- input: every action the chosen systems read has a key ----

        void InputChecks()
        {
            var player = One<PlannerPlayer>();
            if (player == null) return;
            var source = player.GetComponents<MonoBehaviour>().OfType<IPlannerInputCheck>().FirstOrDefault();
            if (source == null)
            {
                Add("input", false, "the player has no input source that can be checked (the Input System package and the plan's input asset)");
                return;
            }
            var needed = new List<string> { "Move", "Interact" };
            if (One<PlannerCrafting>() != null) needed.Add("Crafting");
            if (One<PlannerCombat>() != null) needed.Add("Attack");
            var quick = One<PlannerQuickSave>();
            if (quick != null && !string.IsNullOrEmpty(quick.SaveKeyLabel)) needed.AddRange(new[] { "QuickSave", "QuickLoad" });
            var bindings = new Dictionary<string, PlannerInputBinding>(StringComparer.Ordinal);
            foreach (var b in source.Bindings) bindings[b.Action] = b;
            foreach (var a in needed)
            {
                bindings.TryGetValue(a, out var b);
                var keys = b?.Keyboard ?? new string[0];
                var pad = b?.Gamepad ?? new string[0];
                Add($"input {a}", keys.Length > 0,
                    b == null ? "the action is not in the input asset" : $"keyboard/mouse: {(keys.Length > 0 ? string.Join(", ", keys) : "none")}; gamepad: {(pad.Length > 0 ? string.Join(", ", pad) : "none")}");
            }
        }

        // ---- UI: the HUD and its bound elements are there and on screen ----

        IEnumerator Hud()
        {
            var binding = One<PlannerHudBinding>();
            if (binding == null) yield break;
            yield return null;
            var root = binding.Document != null ? binding.Document.rootVisualElement : null;
            if (root == null)
            {
                Add("HUD", false, "the HUD's UIDocument shows nothing");
                yield break;
            }
            var names = new List<string> { PlannerHudBinding.InventoryElement };
            if (binding.Quests != null) names.Add(PlannerHudBinding.QuestElement);
            if (binding.PlayerHealth != null) names.Add(PlannerHudBinding.HealthElement);
            var panel = root.worldBound;
            foreach (var n in names)
            {
                var e = root.Q(n);
                var box = e != null ? e.worldBound : Rect.zero;
                var onScreen = e != null && box.width > 0f && box.height > 0f && box.xMin >= panel.xMin - 1f && box.yMin >= panel.yMin - 1f && box.xMax <= panel.xMax + 1f && box.yMax <= panel.yMax + 1f;
                Add($"HUD {n}", onScreen, e == null ? "not in the HUD screen" : $"at {box.x:0},{box.y:0} size {box.width:0}x{box.height:0} on a {panel.width:0}x{panel.height:0} panel");
            }
        }

        // ---- save compatibility: saves of earlier builds load ----

        IEnumerator Saves()
        {
            var slots = (Arg("-hohLoadSlot") ?? "").Split(new[] { ',' }, StringSplitOptions.RemoveEmptyEntries);
            if (slots.Length == 0) yield break;
            var save = FindObjectsByType<MonoBehaviour>(FindObjectsSortMode.None).OfType<IPlannerSaveSystem>().FirstOrDefault();
            if (save == null)
            {
                Add("earlier saves load", false, "there is no save system in the scene");
                yield break;
            }
            foreach (var slot in slots)
            {
                string detail;
                bool ok;
                try
                {
                    ok = save.Load(slot);
                    detail = ok ? "loaded" : "the slot is empty";
                }
                catch (Exception e)
                {
                    ok = false;
                    detail = e.Message;
                }
                yield return null;
                var host = One<PlannerRuntimeHost>();
                var running = host != null && host.Runtime != null && host.Runtime.State == PlannerRuntimeState.Running;
                Add($"save {slot} loads", ok && running, $"{detail}; runtime {(running ? "running" : "not running")}");
            }
        }
    }
}
