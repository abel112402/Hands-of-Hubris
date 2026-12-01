using System;
using System.Collections.Generic;
using UnityEditor;
using UnityEditor.TestTools.TestRunner.Api;
using UnityEngine;

namespace HoHPlanner.Bridge.Editor
{
    /// <summary>
    /// Records the result of every test run in this project — the Test Runner window and -runTests alike — into
    /// Library/HoHPlanner/test-results.json, with the export the project was imported from at the time, so the report for
    /// the planner can say what was tested automatically, what failed, and on which version
    /// (plans/UNITY_PLAYABLE_GAME_GENERATION_PLAN.md, phase 23). Only with the Unity Test Framework installed.
    /// </summary>
    [InitializeOnLoad]
    public static class PlannerTestResults
    {
        static PlannerTestResults()
        {
            ScriptableObject.CreateInstance<TestRunnerApi>().RegisterCallbacks(new Callbacks());
        }

        private sealed class Callbacks : ICallbacks
        {
            public void RunStarted(ITestAdaptor testsToRun) { }
            public void TestStarted(ITestAdaptor test) { }
            public void TestFinished(ITestResultAdaptor result) { }

            public void RunFinished(ITestResultAdaptor result)
            {
                try
                {
                    var leaves = new List<PlannerTestLog.Entry>();
                    Collect(result, leaves);
                    PlannerTestLog.Record(leaves, DateTime.UtcNow);
                }
                catch (Exception e)
                {
                    Debug.LogWarning($"[Planner bridge] Could not record the test results for the planner: {e.Message}");
                }
            }
        }

        private static void Collect(ITestResultAdaptor r, List<PlannerTestLog.Entry> into)
        {
            if (r == null) return;
            if (r.Test != null && !r.Test.IsSuite)
            {
                var status = r.TestStatus == TestStatus.Passed ? "passed" : r.TestStatus == TestStatus.Failed ? "failed" : "skipped";
                into.Add(new PlannerTestLog.Entry { name = r.Test.FullName, result = status, message = status == "failed" ? r.Message : null });
                return;
            }
            if (r.Children != null) foreach (var c in r.Children) Collect(c, into);
        }
    }
}
