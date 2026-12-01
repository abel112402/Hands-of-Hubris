using System.Collections.Generic;
using System.Linq;
using UnityEngine;
using UnityEngine.InputSystem;

namespace HoHPlanner.Runtime
{
    /// <summary>
    /// Movement input from the plan's Input System asset (the generated .inputactions): the map's Move action (a 2D vector
    /// from the planned keys) and Interact. Compiles only when the Input System package is installed.
    /// </summary>
    [AddComponentMenu("Game Design Planner/Planner Input System Source")]
    public sealed class PlannerInputSystemSource : MonoBehaviour, IPlannerMoveSource, IPlannerMenuSource, IPlannerCombatSource, IPlannerSaveSource, IPlannerInputCheck
    {
        public InputActionAsset Actions;
        public string Map = "Prototype";
        public string MoveAction = "Move";
        public string InteractAction = "Interact";
        public string CraftingAction = "Crafting";
        public string AttackAction = "Attack";
        public string QuickSaveAction = "QuickSave";
        public string QuickLoadAction = "QuickLoad";

        InputAction move;
        InputAction interact;
        InputAction crafting;
        InputAction attack;
        InputAction quickSave;
        InputAction quickLoad;

        public Vector2 Move => move != null ? move.ReadValue<Vector2>() : Vector2.zero;
        public bool InteractPressed => interact != null && interact.WasPressedThisFrame();
        /// <summary>The map's Crafting action (only when the plan has a control whose Runtime action is Open crafting).</summary>
        public bool CraftingPressed => crafting != null && crafting.WasPressedThisFrame();
        /// <summary>The map's Attack action (only when the plan has a control whose Runtime action is Attack).</summary>
        public bool AttackPressed => attack != null && attack.WasPressedThisFrame();
        /// <summary>The map's QuickSave and QuickLoad actions (the plan's Quick save and Quick load controls).</summary>
        public bool QuickSavePressed => quickSave != null && quickSave.WasPressedThisFrame();
        public bool QuickLoadPressed => quickLoad != null && quickLoad.WasPressedThisFrame();

        /// <summary>Adds the source to <paramref name="player"/>, reading <paramref name="map"/> of <paramref name="actions"/>.</summary>
        public static PlannerInputSystemSource Attach(GameObject player, InputActionAsset actions, string map)
        {
            var s = player.AddComponent<PlannerInputSystemSource>();
            s.Actions = actions;
            s.Map = map;
            s.Bind();
            return s;
        }

        /// <summary>The map's actions with their keyboard/mouse and gamepad paths (composite parts included), for the quality check.</summary>
        public IReadOnlyList<PlannerInputBinding> Bindings
        {
            get
            {
                var m = Actions != null ? Actions.FindActionMap(Map) : null;
                if (m == null) return new PlannerInputBinding[0];
                return m.actions.Select(a => new PlannerInputBinding
                {
                    Action = a.name,
                    Keyboard = a.bindings.Where(b => !b.isComposite && (b.effectivePath.StartsWith("<Keyboard>") || b.effectivePath.StartsWith("<Mouse>"))).Select(b => b.effectivePath).ToArray(),
                    Gamepad = a.bindings.Where(b => !b.isComposite && b.effectivePath.StartsWith("<Gamepad>")).Select(b => b.effectivePath).ToArray(),
                }).ToList();
            }
        }

        void OnEnable() => Bind();

        void OnDisable() => Actions?.FindActionMap(Map)?.Disable();

        void Bind()
        {
            if (Actions == null) return;
            var m = Actions.FindActionMap(Map);
            if (m == null)
            {
                Debug.LogError($"[Planner runtime] The input asset {Actions.name} has no action map “{Map}”. Export the plan again with player movement chosen.", this);
                return;
            }
            move = m.FindAction(MoveAction);
            interact = m.FindAction(InteractAction);
            crafting = m.FindAction(CraftingAction);
            attack = m.FindAction(AttackAction);
            quickSave = m.FindAction(QuickSaveAction);
            quickLoad = m.FindAction(QuickLoadAction);
            m.Enable();
        }
    }
}
