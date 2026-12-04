# PETRI — An Artificial Life Experiment
*CART 353 term project · Jana Ammar*

## links 
[![Play PETRI!](https://img.shields.io/badge/Play_PETRI-click!-2340C8)](https://jammar132.github.io/PETRI/)

A browser-based artificial-life simulation. It starts with **one** small digital creature in an empty petri dish. You never control it — you only change its world (food, plants, rocks, shelters, shock-waves) and, just by moving your cursor, how safe it feels. It eats, sleeps, reproduces, mutates, talks, copies words from others, and slowly becomes a population you can't fully predict.

> **I control the rules, not the outcome.**

Inspired by Black Mirror's *Plaything* (2025) and Craig Reynolds' *Boids* (1987).

---

## Run it

No build step, no install. The p5.js library and the font are bundled, so it also works offline.

- **Easiest:** open `index.html` in Chrome, Firefox or Edge.
- **Or** serve the folder (VS Code *Live Server*, or `npx serve .` in this folder) and open the URL.

Click anywhere on the boot screen to begin. Press **H** in-game for help.

## Controls

| Key / action | What it does |
|---|---|
| `1` OBSERVE | Click a creature to inspect it (generous click area; a miss keeps your current pick). Rest the cursor still in the dish and curious creatures come closer. |
| `2` FOOD ◆1 | Click or drag to drop food pellets |
| `3` PLANT ◆12 | Plant a seed. Once grown it drops berries forever. |
| `4` ROCK ◆3 | Obstacle |
| `5` SHELTER ◆18 | An old CRT terminal. Faster sleep, calmer fear, and **the cursor can't hurt anything inside it**. |
| `6` STARTLE ◆2 | Shock-wave. Frightens and can hurt nearby creatures. |
| `7` ERASE | Remove food / plants / rocks / shelters |
| ◆ numbers | **Supply cost** of each tool. Your SUPPLY meter sits at the left of the toolbar and refills on its own; a floating `−12` shows each spend, and tools you can't afford dim. |
| `←` `→` (or `↑` `↓`) | **Spectate**: step through every specimen in birth order (works while paused). Also the ◀ ▶ buttons on the SPECIMEN panel. |
| Right-click | Inspect a creature with whatever tool you're holding |
| Fast cursor movement | Creatures see it as a predator. Fast contact hurts them. |
| `Space` | Pause / play |
| `+` / `-` | Speed 1× 2× 4× 8× |
| `V` / lens buttons (top bar) | Lens: OFF · DIALECT · GROUPS · ATTITUDE. The active lens keeps its legend on screen. |
| Hover anything | Every HUD label explains itself (e.g. UNKNOWN SIGNALS) |
| `G` | Debug view: velocity vectors, senses, signal range, nest "heat" |
| `M` | Sound on/off |
| `S` / `L` | Save / load the dish (browser localStorage) |
| `X` | Sandbox: unlimited supply |
| `Tab` | Hide the interface (presentation mode — the dish grows to fill the screen) |
| `Esc` | Deselect / close a panel |

---

## What's built

### Core version (proposal slides 1–6): done

1. **Autonomous movement**: blended Reynolds steering: separation, alignment, cohesion, wander, seek/arrive, flee, obstacle avoidance, stay-in-dish.
2. **Hunger + food**: hunger, energy, health, fear. Food seeking with "claims" (polite creatures avoid food someone else is heading for).
3. **Death + reproduction**: starvation, exhaustion, old age, fights, the player. Asexual budding (two-parent crossover is one config switch away).
4. **Genetic traits + mutation**: 13 genes plus discrete body-shape genes. Children copy the parent with small gaussian mutations.
5. **Social behaviour**: flocking, loneliness, "GATHER" calls, mourning, bullying and backing off.
6. **User / environment interaction**: 7 tools, a cursor that works as a predator or as attention, a supply budget, shelters as safe zones.

### Stretch goals: mostly done

| Stretch goal | Status |
|---|---|
| Communication | 4 meanings (FOOD, DANGER, GATHER, HOME) × 16 pixel glyphs, speech bubbles, alarm cascades |
| Culture / imitation | word-copying (naming game) → dialects; attitudes toward the player spread socially; **staring is contagious** |
| Memory | remembers home shelter and last food spot; parents pass home location to children |
| Shelter building | creatures that keep sleeping in the same open spot **build a nest** there on their own |
| Sound | WebAudio chirps. Each symbol has its own call, and each creature's `voice` gene changes the pitch. |
| Evolution around player behaviour | chasing selects for fear; feeding under a still cursor selects against fear and builds trust |
| Weather | not yet (a day/night cycle exists) |
| Multiple species | not yet |

### Visual direction: cute → strange → unsettling

- Procedural pixel creatures generated from their genome: body shape, ears/antennae, feet, pattern, colour. Their eyes look around, blink, widen when scared, close when sleeping. They blush when eating, scowl when bullying and shiver when afraid.
- Over generations, body mutations make some creatures **one-eyed, three-eyed (with a slit eye where the mouth should be), and asymmetric**.
- At night the dish darkens; the eyes, food and old terminals glow.
- If the cursor rests long enough, the creatures start staring at it, and the staring spreads from one to the next. When most of the colony stares, their pupils turn red, the log prints **THEY ARE ALL LOOKING AT YOU**, and the terminal glitches. Glitches get more frequent as generations go up.

---

## How the code is organised

All plain JavaScript classes loaded with `<script>` tags (no modules, so it runs from `file://`).

```
index.html          layout of the terminal UI + script order
style.css           retro terminal styling (deck palette: black, red, grey, cyan, indigo)
lib/p5.min.js       p5.js 1.11 (bundled)
fonts/VT323.woff2   pixel terminal font (SIL OFL)
src/
  config.js         ★ every tunable number: speeds, hunger, mutation, costs, cursor danger…
  utils.js          maths / random / colour helpers
  spatialGrid.js    spatial hash: agents only check nearby cells (performance)
  genome.js         genes, mutation, crossover, gene → body/behaviour numbers
  language.js       meanings, 16 glyphs, lexicon inheritance, dialect statistics
  sprites.js        procedural pixel art: creatures, rocks, plants, terminals, nests, dish
  sfx.js            tiny WebAudio synth
  entities.js       Food, Plant, Rock, Shelter (user terminal / creature nest), Grave, Effect
  creature.js       ★ the agent: perceive → metabolise → decide → steer → move → act
  world.js          ★ the dish: tick loop, births/deaths, signals, cursor, groups, nests, drawing
  persistence.js    save / load to localStorage
  tools.js          the caretaker's tools + placement previews
  ui.js             HUD panels, inspector, log, graph, overlays
  sketch.js         p5 setup/draw, input, low-res buffer → 3× pixel scaling
```

### One tick of one creature (`creature.js`)

1. **Perceive**: query the spatial grid for neighbours and food within its sense radius (smaller at night). Notice shelters and remember them as home.
2. **Metabolise**: hunger rises (faster for fast, big, sharp-sensed genes), energy drains with speed, health falls when starving, and fear fades.
3. **Decide**: every possible state gets a **utility score**, and the highest one wins (with a little "stickiness" so they don't flicker):

   | State | Score comes from |
   |---|---|
   | FORAGE | hunger (+ a bonus if someone called "FOOD") |
   | SLEEP | low energy + darkness (sleeping creatures prefer to stay asleep at night) |
   | FLEE | current fear |
   | SOCIAL | sociability × loneliness |
   | CURIOUS | curiosity + innate **attraction to the user** + learned **trust** − fear (only when the cursor is still), reduced by hunger |
   | STARE | contagious staring at the cursor |
   | WANDER | constant baseline |

4. **Steer**: always-on separation, rock avoidance, edge avoidance and bully avoidance, plus the state's own behaviour (seek/arrive food, flee the threat, cohesion and alignment with flockmates, approach the cursor and stop at a "polite" distance that shrinks with trust…).
5. **Act**: eat (contests: aggression + size + luck decides who gets contested food; hawks that meet hawks both get hurt), reproduce, call out, absorb neighbours' attitude toward the player, and leave sleep-heat for nest building.

### Getting used to things: habituation (`Creature.startle`, `Creature.observeCursor`)

Every creature carries learned "used to it" values (0–1) for **you (the cursor), death, alarm calls and shock-waves**. Every scare is filtered through one function:

`fear added = intensity × sensitivity (fear gene) × novelty (1 − 0.75 × used-to-it) × safety`

- **Safety**: being inside a shelter (×0.35), having 4+ neighbours around (×0.75), trusting you.
- **First sight of the cursor**: when the cursor comes into view (and wasn't seen in the last 10 s), the shock grows with novelty², so the founder's first contact is a jolt. A colony that knows you only glances.
- **Calm exposure** (the cursor in view, not chasing) makes them used to you in about 30 s. Fearful genes take longer; company and shelter help. Calm neighbours also rub off on each other.
- **Forgetting**: familiarity fades in about 7 minutes without you, and children start with **half** their parent's. Stay away for a few generations and most of the colony has never seen you. Coming back is a shock that spreads through alarm calls, and the log notes *"You return after N generations."*
- **Sensitisation**: getting hurt by the cursor or the STARTLE tool undoes familiarity, so a chased colony stays jumpy.
- **Calmer by default**: only close, awake witnesses (22 px) react to a death. Quiet deaths (old age, starving) barely register; violent ones frighten. Alarm calls lose half their strength with each relay and stop after about two hops. Repeated false alarms stop working (the cry-wolf effect). `!` appears only for a genuine jolt, and `?` only on curious listeners.

### The player shapes evolution (`World.applyCursor`)

- A cursor moving faster than `CURSOR_THREAT_SPEED` is a **predator**. Creatures react at a distance set by their **fear** gene. Contact hurts them, unless they're inside a shelter.
- The fear gene works as **vigilance**: fearful creatures notice the cursor sooner, sprint faster, zig-zag, flinch away from contact, and are much harder to catch while fleeing. The cost is that they're more sensitive to every scare, keep their distance from your hand, and get used to you more slowly.
- A **still** cursor is attention. High `affinity` and high-trust creatures approach it, and food dropped there teaches them that *the hand feeds them* (`trust`). Trust is **learned** (not genetic), partly passed to children and spread socially.

Measured in headless test runs: 4 runs × 16 simulated minutes per behaviour. Every run starts with FEAR 0.45 and USER ATTRACTION 0.60. Results are noisy, so no two runs are the same.

| Player behaviour | Mean FEAR gene | Mean USER ATTRACTION | Learned TRUST | Notes |
|---|---|---|---|---|
| Chasing them ~40% of the time | 0.47 (0.42–0.51) | 0.60 | about −0.8 | 13–18% of deaths caused by the player |
| Feeding under a still cursor | **0.36** (0.33–0.38) | **0.70** | about +0.75 | aggression often rises: food in one spot breeds competition |

### Language (`language.js`, `Creature.hear`)

Every creature has a lexicon `{FOOD, DANGER, GATHER, HOME} → symbol`. It speaks with its own symbol. A listener who uses the same symbol understands it and acts on it: it goes to the food, flees the danger, joins the caller, or learns where home is. If the symbol is **unknown**, the listener is puzzled (`?`), may go to investigate, and may **copy** the word. Young and sociable creatures copy most, and some of the time (`CONTEXT_INFER`) they attach the word to the wrong meaning. Newborns occasionally invent a new word. Result: neighbourhoods converge and isolated groups drift into dialects. **UNKNOWN SIGNALS** is the running total of every time a creature heard a call using a symbol it doesn't use for that meaning, i.e. a foreign word. It climbs faster when dialects split, and slower when the colony agrees on its words.

---

## Tuning

Everything lives in `src/config.js`, with comments. Useful knobs:

- `HUNGER_RATE`, `FOOD_NUTRITION`, `PLANT_INTERVAL`, `WILD_FOOD_CHANCE`: how harsh the world is
- `MUTATION_CHANCE`, `MUTATION_SIZE`, `MORPH_MUTATION_CHANCE`: how fast they change
- `CURSOR_HARM`, `CURSOR_THREAT_SPEED`: how dangerous you are
- `CURSOR_HABITUATE`, `HABIT_DECAY`, `HABIT_INHERIT`, `NOTICE_THRESHOLD`: how fast they get used to you, and forget you
- `WITNESS_RADIUS`, `ALARM_RELAY_DECAY`, `HABIT_GAIN`: how jumpy the colony is
- `LEXICON_MUTATION`, `LEARN_RATE`, `CONTEXT_INFER`: how fast language drifts
- `STARE_BASE`, `STARE_CONTAGION`: how unsettling it gets
- `REPRODUCTION_MODE: 'pair'`: switch to two-parent reproduction with crossover
- `MAX_POP`: hard cap (the dish also caps by area). Tested at 330 creatures: ~1.4 ms per tick and ~55 fps at 8× speed.

---

## Credits & references

- Craig W. Reynolds (1987), *Flocks, Herds, and Schools: A Distributed Behavioral Model*. SIGGRAPH '87.
- Luc Steels (1995), *A self-organizing spatial vocabulary*. The "naming game" behind word copying.
- Black Mirror S7E4, *Plaything* (2025), written by Charlie Brooker.
- [p5.js](https://p5js.org) (LGPL-2.1). [VT323](https://fonts.google.com/specimen/VT323) font by Peter Hull (SIL OFL 1.1).

---

## v0.2: report section 8 (8.1–8.4) + the fear graph

Everything new is tagged in the code with `[8.1]`, `[8.2]`, `[8.3]`, `[8.4]` or `[fear graph]`, and every new number lives in its own block of `config.js`. No earlier comment was edited.

### Fear graph fix (`World.recordHistory`, `UI.drawFearGraph`)
The old graph drew the colony's mean **fear gene** on a fixed 0–1 scale in a 40-px canvas, under a legend that just said FEAR. A real shift (0.45 → 0.50) moved the line about one pixel, and **felt** fear (what the inspector's FEAR bar shows) was never graphed. Fear now has its own strip under POPULATION / TIME:
- **top:** the inherited FEAR gene, on an axis that zooms to the data (the numbers on the left), with a dashed line at the founder's value;
- **bottom:** FELT fear right now (0–100%, the peak of each 2-second window, so panic shows as spikes).

### 8.1 Chase stress: fear that evolves (`World.applyCursor`, `Creature.canReproduce`)
- Being caught by a fast cursor adds **stress**; a stressed creature can't bud until it wears off (~40 s, 3× faster in a shelter). It shows as a sweat drop and a paler body, and the inspector shows the time left.
- **Vigilance, made real.** Test runs showed the cursor caught fearful and bold creatures equally often (caught − population FEAR gene ≈ 0.00), so there was nothing for selection to act on. Now a creature that is already fleeing can slip out from under the cursor at the moment of contact (chance = 0.9 × fear gene; ×0.35 if it wasn't fleeing yet).
- The log says so when the gene pool has clearly moved ("Fear is being inherited…").

### 8.2 Feeding vs aggression + hunger warning (`Creature.tryEat`, `Creature.brawl`, `Tools.dropFood`, `World.updateHunger`)
- **Scarce food → hawk–dove** (Maynard Smith & Price 1973). Over a contested pellet each creature escalates with probability = its aggression. Hawk vs dove: the hawk wins. Hawk vs hawk: a **brawl**, where both are hurt and the pellet is knocked away. Dove vs dove: the original contest. Aggression only pays while it is rare.
- **Plenty of food → no contest.** With ≥ 2 other pellets within reach, the second arrival just turns to the next one.
- Fights cost energy and food; aggressive bodies burn up to 25% more food (a trade-off like speed or size); contest luck raised 0.2 → 0.5.
- Pellets you drop scatter a few pixels instead of piling up.
- **Hunger warning:** HUNGER meter in COLONY, plus a banner above the toolbar: amber when ≥ 30% are hungry, red when ≥ 12% are starving. There's also a log line and a beep (with sound on).

### 8.3 Space-based capacity (`World.updateCapacity`, flood fill)
The dish is rasterised into 3-px cells; a cell is open if a body fits there (inside the glass, clear of rocks). A breadth-first flood fill labels each connected open area. Each area holds creatures in proportion to its size (`maxPop × area / dish`), and budding stops in an area that is full. HUD: **SPACE** (share of the dish the colony can reach, `·2` = split into 2 areas) and **CAPACITY** (population / limit). Holding the ROCK tool (or the G debug view) shows blocked cells in red and separate areas in different tints.

### 8.4 Colour from genes + environment (`Creature.tryEat`, `Creature.updateLooks`)
The creatures are drawn exactly as before (same `Sprites.creature`: shape, shading, outline, pattern). Only the hue they are painted with changes: the **hue gene** sets the base colour, so family lines stay visible, and the creature's **environment** pulls that hue up to halfway toward it. **Berries → pink**, **pellets from your hand → gold**, **sleeping in your terminals → screen-green**. Each creature keeps moving averages of what it eats and where it sleeps; the sprite is redrawn only when the hue has visibly shifted. Creatures that distrust you prefer other food and, below trust −0.4, **refuse your pellets** unless starving, so a hunted lineage lives on berries and drifts pink. Children start with 40% of the parent's diet and sleep record. The inspector shows it under LIVED.

### Measured (headless test runs)
6 seeds per row, about 55 simulated minutes (~45 generations) at 4×, 8 berry plants. The hunter chases at full speed 50% of the time after the colony is established; "fed" = pellets dropped at one spot. Same seeds for both versions.

| | FEAR gene (end) | change since chasing began | AGGRESSION (end) |
|---|---|---|---|
| v0.1 left alone | 0.50 | +0.05 | **0.91** |
| v0.1 chased | 0.57 | +0.12 (−0.05 to +0.45) | **0.97** |
| v0.1 fed at one spot | 0.26 | | **0.97** |
| v0.2 left alone | 0.44 | 0.00 | 0.50 |
| v0.2 chased | **0.59** | **+0.15 (up in 6 of 6)** | 0.43 |
| v0.2 chased, stress off | 0.38 | −0.06 | 0.45 |
| v0.2 chased, slip-away off | 0.51 | +0.08 | 0.50 |
| v0.2 fed at one spot | 0.16 | | 0.27 |

- Hunger banner: median **~20 s** (1× speed) between the amber warning and the point where a tenth of the colony has starved. About 5% of starvation deaths happen with no warning showing.
- Unchanged on purpose: boom-and-bust cycles (starvation is still ~90% of deaths in a neglected dish). The warning makes them readable instead of removing them. Fight deaths rose to roughly 1 in 10, the price of aggression no longer running away.
- Layout fits a 1440×900 window; at 1280×800 the left column scrolls (see 8.7).
