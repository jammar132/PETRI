// =============================================================
// config.js every tunable number in one place.
// Time is measured in TICKS (60 ticks ≈ 1 second at 1x speed).
// Distances are in WORLD PIXELS (1 world px = CONFIG.PIXEL screen px).
// =============================================================

const CONFIG = {
  // ---------- display ----------
  PIXEL: 3,                    
  SIDE_COLUMNS: 300,           
  TOP_MARGIN: 56,
  BOTTOM_MARGIN: 76,
  UI_REFRESH_FRAMES: 10,       // HUD refresh rate (frames)

  // ---------- population ----------
  START_CREATURES: 1,
  MAX_POP: 320,                // hard cap for performance

  // ---------- light cycle ----------
  DAY_LENGTH: 60 * 180,        // ticks per full day/night (3 min at 1x)
  START_TIME: 0.30,            // 0 = midnight, 0.5 = noon
  NIGHT_ENABLED: true,

  // ---------- needs (per tick) ----------
  HUNGER_RATE: 0.00028,        // base hunger gain (scaled by genes)
  ENERGY_IDLE: 0.00007,
  ENERGY_MOVE: 0.00038,        // extra cost at full speed
  ENERGY_SLEEP_GAIN: 0.0017,
  SHELTER_SLEEP_MULT: 2.2,     // sleeping in a shelter/nest restores faster
  STARVE_DAMAGE: 0.0016,       // health lost per tick while starving
  EXHAUST_DAMAGE: 0.0008,
  HEAL_RATE: 0.0004,
  FEAR_DECAY: 0.0045,

  // ---------- life cycle ----------
  LIFESPAN_MIN: 60 * 60 * 3,   // 3 minutes
  LIFESPAN_MAX: 60 * 60 * 7,   // 7 minutes
  MATURITY: 60 * 20,           // can reproduce after 20s
  REPRO_COOLDOWN: 60 * 16,
  REPRO_HUNGER_MAX: 0.45,
  REPRO_ENERGY_MIN: 0.40,
  REPRO_HEALTH_MIN: 0.50,
  REPRO_CHANCE: 0.012,         // chance per tick once eligible
  REPRO_COST_HUNGER: 0.26,
  REPRO_COST_ENERGY: 0.18,
  CROWD_LIMIT: 10,             // more neighbours than this = much lower fertility
  REPRODUCTION_MODE: 'bud',    // 'bud' = one parent (proposal) | 'pair' = two parents + crossover

  // ---------- genetics ----------
  MUTATION_CHANCE: 0.30,       // chance each gene mutates at birth
  MUTATION_SIZE: 0.07,         // std-dev of a mutation
  MORPH_MUTATION_CHANCE: 0.06, // body-shape mutations (ears, eyes, pattern…)

  // ---------- movement / senses ----------
  SPEED_MIN: 0.35,
  SPEED_MAX: 1.05,
  SENSE_MIN: 26,
  SENSE_MAX: 78,
  MAX_FLOCKMATES: 12,          // how many neighbours count for alignment/cohesion
  GRID_CELL: 32,               // spatial hash cell size

  // steering weights (Reynolds-style behaviours blended together)
  W_SEPARATION: 1.7,
  W_ALIGNMENT: 0.55,
  W_COHESION: 0.45,
  W_WANDER: 0.5,
  W_SEEK: 1.2,
  W_AVOID: 3.0,
  W_EDGE: 2.6,
  W_FLEE: 2.3,

  // ---------- food & environment ----------
  FOOD_NUTRITION: 0.32,
  BERRY_NUTRITION: 0.26,
  FOOD_LIFETIME: 60 * 100,     // dropped pellets rot after 100 s
  WILD_FOOD_CHANCE: 0.004,     // per tick: a pellet appears somewhere on its own
  PLANT_GROW_TIME: 60 * 8,
  PLANT_INTERVAL: 60 * 5,      // a grown plant drops a berry this often
  PLANT_MAX_BERRIES: 4,
  SHELTER_RADIUS: 17,

  // ---------- caretaker supply (the player's budget) ----------
  SUPPLY_ENABLED: true,
  SUPPLY_MAX: 100,
  SUPPLY_REGEN: 0.03,          // per tick
  COST: { observe: 0, food: 1, plant: 12, rock: 3, shelter: 18, startle: 2, erase: 0 },

  // ---------- the player's cursor ----------
  CURSOR_THREAT_SPEED: 2.0,    // world px / frame — faster than this is "chasing"
  CURSOR_HARM_RADIUS: 10,
  CURSOR_HARM: 0.010,          // health removed per frame when caught (not inside shelters)
  CURSOR_STILL_FRAMES: 25,     // cursor counts as "still" after this many frames
  TRUST_FROM_FEEDING: 0.05,    // eating food the player just dropped
  TRUST_FROM_CHASE: -0.03,
  TRUST_FROM_STARTLE: -0.10,
  TRUST_FROM_ATTENTION: 0.0006,// cursor resting gently on a creature
  TRUST_SOCIAL_RATE: 0.0015,   // trust drifts toward neighbours' trust (social learning)
  TRUST_INHERIT: 0.6,          // children start with this fraction of parent trust

  // ---------- habituation (getting used to things) ----------
  // Every creature keeps a 0..1 "used to it" value per kind of scare.
  // Familiar things frighten less; harm makes them jumpy again.
  CURSOR_HABITUATE: 0.0005,    // per tick of calm exposure to the cursor (~30 s to get used to you)
  HABIT_GAIN: { death: 0.15, alarm: 0.05, shock: 0.1 },  // per experience
  HABIT_DECAY: 0.00004,        // per tick — unused familiarity fades in ~7 minutes
  HABIT_INHERIT: 0.5,          // children start with half their parent's familiarity
  HABIT_SOCIAL_RATE: 0.002,    // calm neighbours make you calmer about the cursor
  NOTICE_THRESHOLD: 0.25,      // novelty above this → a startle when they first notice the cursor
  WITNESS_RADIUS: 22,          // how close you must be to react to a death
  ALARM_RELAY_DECAY: 0.5,      // each relay of a DANGER call is this much weaker

  // ---------- [8.1] chase stress: making fear evolve ----------
  // Being CAUGHT by a fast cursor stresses a creature and it can't bud until
  // the stress wears off. Vigilant (high-fear) creatures dodge, so they keep
  // breeding while the bold ones are stuck: chasing selects for the fear gene.
  STRESS_FROM_CATCH: 0.25,     // stress added per frame of cursor contact (× how badly it failed to dodge)
  EVADE_CHANCE: 0.9,           // chance × fear gene that a fleeing creature slips away at the moment of contact
  EVADE_UNAWARE: 0.35,         // …and the fraction of that chance if it wasn't fleeing yet
  EVADE_FRAMES: 24,            // after slipping away it can't be caught for this many frames
  STRESS_FROM_SHOCK: 0.7,      // a STARTLE shock-wave that hits it (< 14 px)
  STRESS_DECAY: 1 / (60 * 40), // per tick: full stress wears off in ~40 s (3× faster inside a shelter)
  STRESS_BLOCKS_REPRO: 0.02,   // any stress above this → no budding

  // ---------- [8.2] feeding vs aggression + hunger warning ----------
  FOOD_SCATTER: 6,             // a dropped pellet lands up to this far from the click (no single pile)
  PEACEFUL_FOOD_NEAR: 2,       // if this many other pellets are within reach, a contest ends without a fight
  CONTEST_LUCK: 0.5,           // how much luck (vs aggression + size) decides a contested pellet (was 0.2: aggression ran away to ~0.9)
  FIGHT_ENERGY_COST: 0.05,     // shoving someone is tiring…
  FIGHT_HUNGER_COST: 0.05,     // …and burns food
  FIGHT_DAMAGE: 0.05,          // base wound from a shove (was a fixed 0.035)
  HAWK_RETALIATE_MULT: 1.8,    // two aggressive creatures hurt each other much more
  BRAWL_DAMAGE: 0.2,           // hawk vs hawk over one scarce pellet: both lose this much health
  AGGRESSION_HUNGER: 0.25,     // aggressive bodies burn up to 25% more food (a trade-off, like speed or size)
  HUNGRY_LEVEL: 0.7,           // a creature counts as "hungry" above this
  HUNGER_WARN: 0.3,            // share of the colony that is hungry before the HUD warns (amber)
  STARVE_WARN: 0.12,           // share that is starving (hunger ≥ 0.95, losing health) before it turns red

  // ---------- [8.3] space-based population capacity ----------
  SPACE_CELL: 3,               // flood-fill grid resolution (world px)
  SPACE_MARGIN: 3,             // a gap narrower than about one body doesn't count as passable
  SPACE_PER_CREATURE: 105,     // open px² each creature needs (same density as maxPop)

  // ---------- [8.4] colour from genes + environment ----------
  DIET_MEMORY: 0.1,            // each meal moves the diet record this much (moving average)
  SLEEP_MEMORY: 0.0006,        // per tick of sleep: where it sleeps shapes its looks too
  LOOK_TINT_MAX: 0.5,          // how far (0..1) its environment can pull the hue away from its hue gene
  LOOK_INHERIT: 0.4,           // children start with this share of the parent's diet / sleep record (and so its colour)
  DISTRUST_AVOID: -0.4,        // trust below this → refuses pellets your hand dropped (unless starving)
  DISTRUST_PICKY: 60,          // any distrust makes your pellets look this many px 'further away' per unit (prefers other food)

  // ---------- communication ----------
  SIGNAL_RANGE: 60,
  SIGNAL_COOLDOWN: 60 * 2.5,
  NUM_SYMBOLS: 16,
  LEXICON_MUTATION: 0.035,     // chance a newborn invents a new word for a meaning
  LEARN_RATE: 0.35,            // chance to copy an unknown word (scaled by sociability)
  CONTEXT_INFER: 0.75,         // chance the copied word gets attached to the right meaning

  // ---------- culture / emergent behaviour ----------
  STARE_BASE: 0.0015,          // chance per tick to start staring at a still cursor
  STARE_CONTAGION: 0.06,       // extra chance per staring neighbour fraction
  NEST_CELL: 24,
  NEST_HEAT: 60 * 60 * 1.5,    // sleeping-ticks in one area before the colony builds a nest
  NEST_MAX: 6,
  GROUP_LINK: 20,              // creatures closer than this belong to the same group

  // ---------- bookkeeping ----------
  HISTORY_EVERY: 120,          // ticks between population graph samples
  HISTORY_MAX: 600,
  TRAIT_SNAPSHOT_EVERY: 600,
};
