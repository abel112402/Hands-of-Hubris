# Játszható prototípus 2D-ben és más motorokon: a tényleges feltételek

**Státusz:** dokumentált feltételek, nem megvalósított terv.
**Dátum:** 2026-11-26.
**Kapcsolódó:** [UNITY_PLAYABLE_GAME_GENERATION_PLAN.md](UNITY_PLAYABLE_GAME_GENERATION_PLAN.md), 25. fázis.

A játszható prototípus ma **csak egy profilban** támogatott: *Unity · 3D · URP · third-person · Windows standalone*.

- **Unity 2D:** nem támogatott.
- **Godot, Unreal:** nincs játszható prototípus, az export csak adatot és kódkeretet ad.

A planner ezt nem titkolja. 2D-s tervnél vagy Godot/Unreal célmotornál:

- a terv nem kap „játszható” jelzést;
- a diagnózis megmondja, mi vihető át és mi hiányzik;
- az export README *What a playable prototype here would need* szakasza ugyanezt részletezi.

Az adatok forrása az [`src/core/engine/portability.ts`](../src/core/engine/portability.ts). A [`tests/portability.test.ts`](../tests/portability.test.ts) a valódi IR-ből és a runtime forrásaiból ellenőrzi, hogy a besorolás igaz-e.

## 1. A semleges játékmeneti szerződés állapota (audit)

Az IR `gameplay` része (`ir/engine-ir.json`) a szerződés, amelyet bármely motor runtime-ja olvashat. Az audit eredménye: **nem szennyeződött motorspecifikus elemmel**. Nincs benne Unity-típus, prefab, render pipeline, NavMesh vagy CharacterController; ezt teszt ellenőrzi a referencián és a Cinderholm-prototípuson.

**Semleges részek:**

| Rész | Tartalom | Megjegyzés |
|---|---|---|
| `profile`, `systems` | a profil és a választott rendszerek | |
| `quests`, `crafting`, `dialogue`, `progression`, `trade`, `save`, `inventory` | típusos szabályok | |
| `input` | futásidejű akciók és tervezett billentyűk | |
| `placements`, `world.passages` | térképegységekben, x jobbra, y lefelé | |
| `time` | napszakok, a láthatóság %-ban | |
| `player.moveSpeed`, `interactRange`, `attackRange`, `combat` távolságai | méterben | 2D-ben világegységként olvasandó |

**A 3D-profilhoz kötött mezők** (2D-ben ezeknek kell megfelelő):

| Mező | Mit jelent 3D-ben | 2D-s megfelelő |
|---|---|---|
| `player.cameraDistance`, `player.cameraHeight` | a third-person kamera | ortografikus kameraméret, oldalnézetben függőleges eltolás |
| `world.locations[].offset {x, z}`, `size {w, d}` | a helyszínek elrendezése a talajsíkon | x/y sík, vagy helyszínenként külön scene |

Ezeket nem írtam át: a Unity 3D export (IR v9, adapter v22) változatlan. A 2D-s megfelelőket a 2D profil bevezetésekor kell felvenni, a semleges részek érintése nélkül.

## 2. A Unity runtime megoszlása

A Unity runtime-csomag (`com.handsofhubris.planner-runtime`) moduljai fájlonként, a forrásaik alapján:

**Semleges** (nincs bennük tér; egy 2D-s Unity-prototípus változatlanul használhatja):

- runtime-mag és események;
- inventory és HUD-binding;
- questek, crafting és panelje, párbeszéd és panelje;
- fejlődés, kereskedés, életerő, gyorsmentés;
- elhelyezés, interakciós felirat, Input System-forrás.

**Talajsíkon (x/z) számoló** (kis átírás x/y-ra):

- az interakció távolságmérése és az interaktálható elemek pozíciója (felvehető tárgy, zsákmány, NPC, kereskedő);
- a harc hatótávja;
- a helyszínhatár és az átjáró;
- a mentett pozíció: új mentésverzió migrációval;
- az óra fénye: 2D-ben a URP 2D Renderer globális fénye.

**Kifejezetten 3D-s** (2D-ben saját változat kell):

| 3D-s modul | Amire épül | 2D-s változat |
|---|---|---|
| `PlannerMovement`, `PlannerPlayer` | CharacterController | Rigidbody2D; oldalnézetben gravitáció és ugrás |
| `PlannerThirdPersonCamera` | perspektivikus követő kamera | ortografikus követő kamera |
| `PlannerNavigation` | a Unity NavMesh-e, ami csak 3D | útkeresés a térkép járhatósági rácsán |
| `PlannerEnemy` | NavMesh-utak, 3D-s mozgás | ugyanazok az állapotok 2D-s mozgással, rácsúttal és 2D-s raycasttal |

A bridge prototípus-scene-építője is 3D-s: padló, 2 m-es falak, mesh-ek, URP Lit anyagok.

**Rendszerenként 2D-ben:**

- **Változatlanul átvihető:** inventory, questek, crafting, párbeszéd, fejlődés.
- **2D-munkát igényel:** mozgás, interakció, mentés (pozíció), harc, kereskedés (pozíció), idő (fény).
- **3D-ben sem támogatott:** település.

## 3. Mi kell ahhoz, hogy a 2D támogatott legyen (sorrendben)

1. **2D profil a képességmátrixban.**
   - Dimenzió 2D, Top-down vagy Side view nézettel, URP 2D Rendererrel.
   - A tervben kifejezetten kell kiválasztani; a perspektívából nem következtetünk rá.
2. **2D-s pályaépítő a bridge-ben.**
   - A helyszín térképének járhatóságából Tilemap (vagy sprite-ok) készül, 2D-s ütközőkkel.
   - Az elhelyezések az x/y síkra kerülnek.
3. **A runtime 3D-s moduljainak 2D-s változata**, ugyanazok mögött az interfészek mögött:
   - mozgás, kamera, rácsalapú navigáció, ellenfél-mozgás;
   - a talajsíkos modulok x/y-on mérnek.
4. **A szerződés 3D-profilos mezőinek 2D-s megfelelője**, a semleges részek változtatása nélkül.
5. **Bizonyítás egy 2D-s referenciatervvel.** Generált PlayMode-tesztek, a játékos önellenőrzése és a minőségmérés a 2D-s scene-re, majd egy 2D-s referenciatervvel átmenő Unity-gate.

Amíg ezek nincsenek meg, a 2D nem nevezhető elkészültnek, és a planner nem is nevezi annak.

## 4. Godot és Unreal

A Unity runtime **nem hordozható automatikusan**: C#-ban, MonoBehaviour-okra és Unity-API-kra épül. Más motoron csak a semleges szerződés (`ir/engine-ir.json`) és a modulok **viselkedése** vihető át. A viselkedést a Unity-oldali PlayMode-tesztek és az önellenőrzés rögzíti, ez szolgálhat specifikációként.

**Godot:**

- Godot runtime (GDScript vagy C#) ugyanazokkal a modulokkal, ugyanabból a szerződésből olvasva.
- Scene-építő a Godot-addonban (pálya a térképből, elhelyezések, játékos, HUD), és Input Map a terv vezérléséből.
- Godoton belül futó tesztek (például GUT vagy GdUnit), és egy gate, amely headless futtatja a szerkesztőt és egy buildet.

**Unreal:**

- Runtime-plugin (C++, game instance subsystemek) ugyanazokkal a modulokkal.
- Pályaépítő a bridge-pluginban, Enhanced Input a vezérlésből, UMG a HUD-hoz.
- Szerkesztőben és csomagolt buildben futó automation-tesztek, és egy gate, amely futtatja őket.

**Mindkettőhöz:**

- külön terv (a Unity-tervhez hasonló fázisokkal);
- **tényleges, motoron belüli futtatás** a bizonyításhoz.

A planner addig ezeknél a motoroknál a prototípus-rendszereket *not supported* szinten tartja.
