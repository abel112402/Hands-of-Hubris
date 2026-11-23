# Cinderholm: játszható Unity-prototípus lépésről lépésre

Az [`cinderholm-prototype.hohplan.json`](cinderholm-prototype.hohplan.json) a Cinderholm példaterv. A plannerből egyből játszható Unity-prototípus exportálható belőle. Az eredeti [`cinderholm.hohplan.json`](cinderholm.hohplan.json) változatlan maradt. A prototípus-változatot a [`tests/fixtures/cinderholmPrototype.ts`](../tests/fixtures/cinderholmPrototype.ts) állítja elő, és minden hozzáadott érték ott olvasható.

**Kipróbálva (2026-11-23):** Unity 6000.0.40f1 és 2022.3.21f1, Windows. A planner Unity-gate-je (`npm run gate:unity`) minden lépésen zölden ment át, az ítélet: *Almost done base: MET*.

- **Unity 6:**
  - **tesztek:** EditMode 70/71 (1 kihagyva), PlayMode 94/94;
  - **minden választott rendszer:** mind a 11-nek van saját, sikeres bizonyítéka;
  - **a Windows-build:** az önellenőrzése rendben, a képideje kb. 1–1,4 ms, a memóriája kb. 350 MB, és egy korábbi build mentését is betölti.
- **Unity 2022.3:** fordul, EditMode 70/71.

## Mi van benne

Helyszín: **Oakham** falu. A játékos a kút melletti téren indul.

| Mi | Hol | Mit csinál |
|---|---|---|
| 2 × Metal ingot | a kútnál | felvehető (E) |
| Tess | a kezdőponttól 4–7 m-re | beszélgetés (E); az „Any metal to spare?” opció egyszer ad 1 Metal ingotot |
| Wandering peddler | 6–10 m-re | kereskedés (E): deszkát, nyelet, ingotot, pengét, baltát árul |
| Aether crystal | 10–16 m-re | felvehető (E) |
| Greenhollow swarmling | 18–28 m-re, rövid őrjáratban | harc (F) a Tinker’s wrench-csel |

**A játékmenet, a terv saját quest-gráfja szerint:**

1. **Washed ashore** (a kezdő quest): legyen nálad 2 Metal ingot. Jutalom: 1 Calming tea és 40 XP.
2. **The old lighthouse** (az előző után indul): legyen nálad egy Steam lantern. Ezt craftolni kell (C):
   - **Brass gear:** 1 Metal ingot → 2 Brass gear;
   - **Steam lantern:** 2 Brass gear + 1 Metal ingot + 1 Aether crystal.

   Ehhez összesen 2 ingot és a kristály kell; a harmadik ingot Tesstől tartalék. Jutalom: 1 Healing tonic, 120 XP (ezzel 2. szintre lépsz) és 15 pénz.

**Ami még fut:**

- **pénz:** 30-ról indul;
- **nap–éj ciklus:** 24 perces nap, reggel 8-tól. Éjjel sötétebb van, és az ellenfelek erősebbek;
- **szintlépés:** a terv saját képlete szerint;
- **gyorsmentés és -betöltés:** F5 / F9.

## Vezérlés

| Billentyű | Funkció |
|---|---|
| W A S D | mozgás (a kamera követ) |
| E | felvétel / beszélgetés / kereskedés |
| C | crafting panel |
| F | támadás |
| F5 / F9 | gyorsmentés / gyorsbetöltés |

## A leggyorsabb út: a gate mindent elkészít

Ha a planner repójában Node.js és a Unity Hub 6000.0.40f1-es szerkesztője is megvan (a 2022.3.21f1 opcionális), a planner mappájában (`game-design-planner-app`) futtasd:

```powershell
npm run gate:unity -- --plan examples/cinderholm-prototype.hohplan.json --work "$HOME\hoh-unity-gate-cinderholm"
```

Ez 20–40 percig fut. Elkészíti a Unity-projektet és a Windows-buildet, és mindent ellenőriz. A végén kb. 10 másodpercre megnyílik egy játékablak (a teljesítménymérés miatt).

**Utána:**

- **Játék azonnal:** futtasd a `"$HOME\hoh-unity-gate-cinderholm\build-6000.0.40f1\Game.exe"` fájlt.
- **Szerkesztőben:** Unity Hub › *Add* › *Add project from disk* › `…\hoh-unity-gate-cinderholm\project-6000.0.40f1`. Nyisd meg az `Assets/HoHPlanner/Prototype/World.unity` scene-t, és nyomd meg a ▶ Play gombot.
- **Jelentés:** `…\hoh-unity-gate-cinderholm\gate-report.md`.

## Kézzel, saját Unity-projektbe

### 1. A plannerben

1. **Mentsd el** a saját, épp nyitott projektedet (Ctrl+S), mert a megnyitás lecseréli.
2. A **Mentés** gomb melletti **▾** menüben válaszd a **Megnyitás…** pontot, és nyisd meg az `examples/cinderholm-prototype.hohplan.json` fájlt.
3. *(Ellenőrzés, opcionális)* Nyisd meg ezt: *Technical › Data-driven Design › Data schemas › Engine export*.
   - A **Playable prototype** panel azt írja: *Playable in the plan — not checked in the engine yet*.
   - A rendszer-táblázatban mind a 11 rendszer *Working module, set up by the plan*.
4. A **Mentés ▾** menüben válaszd az **Export: Unity (.zip)** pontot. Letöltődik egy zip (kb. 150 fájl).

### 2. Unity-projekt

1. **Unity Hub › New project:**
   - szerkesztő: **Unity 6 (6000.0.40f1)**;
   - sablon: **Universal 3D** (URP);
   - név: például *CinderholmPrototype*.
2. *Window ▸ Package Manager ▸ **+** ▸ **Install package from disk…*** (2022.3-ban: *Add package from disk…*). Ebben a sorrendben válaszd ki:
   - `…\game-design-planner-app\engine-packages\unity\com.handsofhubris.planner-runtime\package.json`;
   - `…\game-design-planner-app\engine-packages\unity\com.handsofhubris.planner-bridge\package.json`.
3. A Package Managerben ellenőrizd, hogy telepítve van az **Input System** és a **Test Framework**; ha nem, telepítsd a *Unity Registry*-ből. Ha a Unity felajánlja az új input backend bekapcsolását és az újraindítást, válaszd a **Yes** gombot.
4. *Edit ▸ Project Settings ▸ Player ▸ Other Settings ▸ **Active Input Handling***: legyen **Both** vagy **Input System Package (New)**. Ha változtattál rajta, indítsd újra a Unityt.

### 3. Import

1. *Tools ▸ Game Design Planner ▸ **Import bundle (.zip)…***, és válaszd ki a letöltött zipet.
2. A Unity lefordítja a generált kódot; az import az újratöltés után magától befejeződik. A Console-ban `[Planner bridge] …` sorok jelennek meg.
   - A *„still a placeholder”* figyelmeztetések rendben vannak: a hiányzó ikonok és prefabok helyére a bridge helyettesítőt tesz.
   - Hiba nem lehet.

### 4. A prototípus-scene és a játék

1. *Tools ▸ Game Design Planner ▸ **Build prototype scene***.
2. Nyisd meg az **`Assets/HoHPlanner/Prototype/World.unity`** scene-t (dupla kattintás a Project ablakban).
3. Nyomd meg a **▶ Play** gombot. Kattints a Game nézetbe, hogy a billentyűzet oda menjen.

### 5. (Opcionális) Futtatható build

*File ▸ Build Profiles ▸ Windows*:

1. *Scene List*: vedd fel az **Open Scenes**-t (a `World.unity` legyen nyitva);
2. **Build**.

### Ha módosítod a tervet

Exportálj újra a plannerben, majd Unityben:

1. *Tools ▸ Game Design Planner ▸ **Reimport last*** (vagy *Import bundle (.zip)…* az új zippel);
2. *Build prototype scene*.

A saját fájljaidat, a `Player.prefab`-ot és a GUID-okat az import megtartja.

## Amit a prototípus-változat a Cinderholmhoz hozzátett vagy megváltoztatott

Mindez a [`cinderholmPrototype.ts`](../tests/fixtures/cinderholmPrototype.ts) fájlban van, kifejezett értékekkel, semmi sincs kitalálva az exportban.

- **Prototípus-profil:** 3D, Third-person, URP, Windows; a település kivételével mind a 11 rendszer bekapcsolva.
  - helyszín: Oakham;
  - scene: *World*;
  - fegyver: Tinker’s wrench.
- **Térképi elhelyezések Oakhamben:** a kezdőpont, a 2 ingot, a kristály, Tess, a peddler, valamint a swarmling és az őrjárata. Mindegyik a térkép járható részén, determinisztikusan kiválasztva.
- **Vezérlés:**
  - a meglévő WASD és E billentyűk megkapták a futásidejű akciójukat;
  - az Attack az F-et kapta;
  - új vezérlés: Crafting (C), Quick save (F5), Quick load (F9);
  - a mozgás és a kamera beállításai kifejezett értékeket kaptak.
- **Questek:**
  - a *Washed ashore* és a *The old lighthouse* típusos célt és jutalmat kapott;
  - a többi quest szöveges marad, ezért játékból nem teljesíthető (a planner figyelmeztet erre).
- **Tess:** három új párbeszédsor.
- **Old Maren nincs elhelyezve.** A „Fate of the lighthouse” döntése a történet szerint csak a negyedik questnél (*The island’s secret*) nyílik meg, a prototípus nem jut el addig.
- **Swarmling:** sebesség, látótáv és feladási táv.
- **Pénz:** induló pénz és pénztárca-korlát.
- **HUD:** inventory-rács a bal felső sarokban.
- **Mentés:**
  - a meglévő *Hero*, *Quest log* és *World clock* részek megkapták a futásidejű állapotukat;
  - új mentett részek: Inventory, Combat, Dialogue, Progression és Trade.
- **Adatsémák** (hogy a Unity-validálás ne bukjon el):
  - **Building:** a költség, a munkások és az alapterület opcionális lett.
  - **Recipe:** az *inputs* és az *output* az *ingredients* és a *result* mezőből jön; az idő és az állomás opcionális.
  - **Quest:** a *giver* és a *steps* opcionális; a *rewards* a típusos jutalomból jön.
  - A stackméret nélküli tárgyak 1-et kaptak, az outputQty nélküli receptek szintén 1-et.
- **Tényleges adathiba az eredeti példában:** az Iron longsword értéke 1100 volt, de a terv saját Balance-ellenőrzése 1–100 közötti értéket enged. A prototípusban az érték 100 lett.

## Amit tudni kell

- **Helyettesítők:** a játékos, az NPC-k és az ellenfél kapszula, a tárgyak kockák. A crafting-, párbeszéd- és kereskedelmi panel egyszerű IMGUI.
- **Csak az életerő működik:** a HUD-on látszik az éhség, a szomjúság és az épelméjűség csíkja is, de ezek nem futnak, mert a túlélési szimuláció nem része a prototípusnak.
- **Csak Oakham van benne:** a kripta és a világtérkép nem része a prototípusnak.
- **Recept-hibák:** a nyersanyagból (fa, érc, étel, ital) készülő receptek nem craftolhatók, mert a nyersanyagok nem inventory-tárgyak; a planner ezt figyelmeztetésként jelzi.
- **Teljesítménykeret:** Cinderholm keretei a *PC min spec* és a *Steam Deck* platformra szólnak, nem Windowsra. A gate ezért mér, de keret nélkül; *„no frame time budget in the plan”*. Ha Windows-keretet szeretnél, adj hozzá egyet itt: *Technical › Performance › Budgets* (platform: Windows).
- **Az első gate-futás** eltesz egy mentést a következő futásokhoz. Ha még egyáltalán nincs korábbi azonos verziójú mentés, a minőség-ellenőrzés lépése egyszer elbukik („no earlier save was loaded”). A második futástól zöld.
- **Ismert, ártalmatlan figyelmeztetés:** a Unity naplójában megjelenhet a `Script error (PlannerDialogue): Start() can not take parameters.` sor. A runtime `PlannerDialogue.Start(string)` metódusának neve egyezik a Unity `Start` üzenetével, ezért a Unity figyelmeztet, de nem hívja meg, és a játékot nem érinti.
