// =============================================================
// world.js — the petri dish and everything in it.
// Owns the tick loop, births/deaths, signals, the player's
// influence, emergent statistics (groups, dialects, nests) and
// the drawing order.
// =============================================================

class World {
  constructor(w, h) {
    this.w = w;
    this.h = h;
    this.computeDish();
    this.creatureGrid = new SpatialGrid(w, h, CONFIG.GRID_CELL);
    this.foodGrid = new SpatialGrid(w, h, CONFIG.GRID_CELL);
    this.bg = Sprites.background(w, h, this.dish);
    this.onLog = null;          
    this.reset();
  }

  reset() {
    this.creatures = [];
    this.births = [];
    this.foods = [];
    this.plants = [];
    this.rocks = [];
    this.shelters = [];
    this.graves = [];
    this.effects = [];
    this.signals = [];
    this.tick = 0;
    this.nextId = 1;
    this.day = 1;
    this.timeOfDay = CONFIG.START_TIME;
    this.light = 1;
    this.darkness = 0;
    this.visionMult = 1;
    this.supply = CONFIG.SUPPLY_MAX;
    this.sandbox = !CONFIG.SUPPLY_ENABLED;
    this.cursor = { x: -999, y: -999, speed: 0, inside: false, still: false, stillFrames: 0, pressed: false };
    this.stats = { born: 0, died: 0, maxGen: 0, peak: 0, signals: 0, understood: 0, unknown: 0, fights: 0, causes: {} };
    this.history = [];
    this.traitSnapshots = [];
    this.groups = { count: 0, loners: 0, largest: 0 };
    this.language = Language.survey([]);
    this.dominantWords = {};
    this.spreading = new Set();
    this.selected = null;
    this.stareFraction = 0;
    this.watching = false;
    this._cursorWasInside = false;
    this.lastCursorTick = 0;
    this.lastCursorGen = 1;
    this.extinct = false;
    this.extinctAcknowledged = false;
    this.milestones = new Set();
    this.stats.caught = 0;                                   // [8.1] times a creature was caught by the cursor
    this.famine = { level: 0, hungry: 0, starving: 0, n: 0, mean: 0, calm: 0, lastLog: -1e9 };   // [8.2]
    this.space = null;                                       // [8.3] flood-fill result 
    this.spaceDirty = true;
    this.capacity = this.maxPop;
    this.spaceFrac = 1;
    this.occupiedAreas = 1;
    this.dishFull = false;
    this._feltPeak = 0;                                      // [fear graph] peak felt fear between samples
    this.evoNotes = { fear: 0, aggression: 0 };              // [8.1] last announced gene-pool shift
    this.resetHeat();
    this.updateLight();
  }

  computeDish() {
    const P = CONFIG.PIXEL;
    const availW = this.w - (CONFIG.SIDE_COLUMNS * 2 + 20) / P;
    const top = CONFIG.TOP_MARGIN / P, bottom = CONFIG.BOTTOM_MARGIN / P;
    const availH = this.h - top - bottom;
    let r = Math.floor(Math.min(availW, availH) / 2) - 9;
    r = Math.max(r, Math.floor(Math.min(this.w, this.h - top - bottom) * 0.42)); // tiny screens: overlap the panels
    this.dish = { cx: Math.floor(this.w / 2), cy: Math.floor(top + availH / 2), r };
    // population cap scales with the dish area so small screens don't overcrowd
    this.maxPop = Math.round(U.clamp((Math.PI * r * r) / 105, 60, CONFIG.MAX_POP));
  }

  resize(w, h) {
    const old = this.dish;
    this.w = w; this.h = h;
    this.computeDish();
    const D = this.dish, s = D.r / old.r;
    const map = (p) => { if (p) { p.x = D.cx + (p.x - old.cx) * s; p.y = D.cy + (p.y - old.cy) * s; } };
    for (const list of [this.creatures, this.foods, this.plants, this.rocks, this.shelters, this.graves]) for (const e of list) map(e.pos);
    for (const c of this.creatures) { map(c.memory.home); map(c.memory.food); map(c.investigate); map(c.socialTarget); map(c.fearSource); }
    this.signals.length = 0;
    this.effects.length = 0;
    this.creatureGrid.resize(w, h);
    this.foodGrid.resize(w, h);
    this.resetHeat();
    this.spaceDirty = true;                                  // [8.3] the dish changed size: redo the flood fill
    this.bg = Sprites.background(w, h, this.dish);
  }

  seed() {
    for (let i = 0; i < CONFIG.START_CREATURES; i++) {
      const c = new Creature(this, Genome.founder(), this.dish.cx + U.rand(-4, 4), this.dish.cy + U.rand(-4, 4));
      this.creatures.push(c);
      if (i === 0) this.selected = c;
    }
    this.stats.maxGen = 1;
    // [8.1] remember where the gene pool started, so the graph and log can show how far it has moved
    this.stats.founder = { fear: this.creatures[0].g.fear, aggression: this.creatures[0].g.aggression };
    this.log(`Specimen ${this.creatures[0].label} detected. It is alone.`, 'milestone');
  }

  // ===========================================================
  // TICK
  // ===========================================================
  update() {
    this.tick++;
    this.updateLight();
    if (!this.sandbox) this.supply = Math.min(CONFIG.SUPPLY_MAX, this.supply + CONFIG.SUPPLY_REGEN);
    if (this.spaceDirty || this.tick % 30 === 0) this.updateCapacity();   // [8.3]

    // rebuild the spatial hashes
    this.creatureGrid.clear();
    for (const c of this.creatures) if (c.alive) this.creatureGrid.insert(c);
    this.foodGrid.clear();
    for (const f of this.foods) if (!f.eaten) this.foodGrid.insert(f);

    // environment
    if (U.chance(CONFIG.WILD_FOOD_CHANCE)) this.spawnWildFood();
    for (const p of this.plants) p.update(this);
    for (const f of this.foods) f.update();

    // agents
    for (const c of this.creatures) if (c.alive) c.update(this);
    if (this.births.length) { for (const b of this.births) this.creatures.push(b); this.births.length = 0; }
    this.cleanup();

    // visuals with a lifetime
    for (const g of this.graves) g.age++;
    for (const e of this.effects) e.update();
    for (const s of this.signals) s.age++;
    if (this.tick % 30 === 0) {
      this.graves = this.graves.filter((g) => g.age < g.life);
      this.updateStare();
    }
    this.effects = this.effects.filter((e) => !e.done);
    this.signals = this.signals.filter((s) => s.age < s.life);

    // slower bookkeeping
    if (this.tick % 60 === 0) { this.updateNests(); this.updateLanguage(); }
    if (this.tick % 90 === 0) this.computeGroups();
    if (this.tick % 30 === 0) this.updateHunger();                 // [8.2]
    if (this.tick % 10 === 0) this.sampleFelt();                   // [fear graph]
    if (this.tick % 600 === 0) this.updateEvolutionNotes();        // [8.1]
    if (this.tick % CONFIG.HISTORY_EVERY === 0) this.recordHistory();
    if (this.tick % CONFIG.TRAIT_SNAPSHOT_EVERY === 0) {
      this.traitSnapshots.push(this.traitMeans());
      if (this.traitSnapshots.length > 60) this.traitSnapshots.shift();
    }
    this.checkMilestones();
  }

  cleanup() {
    if (this.creatures.some((c) => !c.alive)) this.creatures = this.creatures.filter((c) => c.alive);
    if (this.foods.some((f) => f.eaten)) this.foods = this.foods.filter((f) => !f.eaten);
  }

  updateLight() {
    if (!CONFIG.NIGHT_ENABLED) { this.light = 1; this.darkness = 0; this.visionMult = 1; return; }
    const t = CONFIG.START_TIME + this.tick / CONFIG.DAY_LENGTH;
    this.day = Math.floor(t) + 1;
    this.timeOfDay = t % 1;
    this.light = 0.5 - 0.5 * Math.cos(this.timeOfDay * Math.PI * 2);
    this.darkness = U.clamp(1 - this.light * 1.7, 0, 1);
    this.visionMult = 1 - 0.35 * this.darkness;
  }

  clockString() {
    const mins = Math.floor(this.timeOfDay * 24 * 60);
    return `D${this.day} ${U.pad(Math.floor(mins / 60), 2)}:${U.pad(mins % 60, 2)}`;
  }

  // ===========================================================
  // LIFE & DEATH
  // ===========================================================
  reproduce(parent) {
    let genome, partner = null;
    if (CONFIG.REPRODUCTION_MODE === 'pair') {
      partner = parent.neighbours.find((o) => o.alive && o !== parent && o.canReproduce(this)
        && U.dist2(o.pos.x, o.pos.y, parent.pos.x, parent.pos.y) < 400);
      if (!partner) return;
      genome = Genome.crossover(parent.genome, partner.genome).mutate();
    } else {
      genome = parent.genome.mutate();
    }

    const a = U.rand(Math.PI * 2);
    const child = new Creature(this, genome, parent.pos.x + Math.cos(a) * 5, parent.pos.y + Math.sin(a) * 5, parent);
    const { lex, invented } = Language.inherit(parent.lexicon);
    child.lexicon = lex;
    child.trust = parent.trust * CONFIG.TRUST_INHERIT;                // culture passed down
    for (const k in parent.habit) child.habit[k] = parent.habit[k] * CONFIG.HABIT_INHERIT;
    if (parent.memory.home) child.memory.home = parent.memory.home.copy();
    // [8.4] part of the parent's acquired colour is passed on (a "maternal effect"), so a family
    //       that lives on berries stays pinkish even in its youngest members
    child.diet.berry = parent.diet.berry * CONFIG.LOOK_INHERIT;
    child.diet.hand = parent.diet.hand * CONFIG.LOOK_INHERIT;
    child.sleepTerm = parent.sleepTerm * CONFIG.LOOK_INHERIT;
    child.region = parent.region;
    if (this.space && this.space.pop && parent.region >= 0) this.space.pop[parent.region]++;

    for (const p of partner ? [parent, partner] : [parent]) {
      const share = partner ? 0.5 : 1;
      p.hunger = Math.min(1, p.hunger + CONFIG.REPRO_COST_HUNGER * share);
      p.energy = Math.max(0, p.energy - CONFIG.REPRO_COST_ENERGY * share);
      p.reproCooldown = CONFIG.REPRO_COOLDOWN * U.lerp(1.4, 0.6, p.g.fertility);
      p.children++;
      p.setEmote('heart', 50);
    }

    this.constrain(child);
    this.births.push(child);
    this.stats.born++;
    this.effects.push(new Effect('ring', child.pos.x, child.pos.y, { r0: 1, r1: 8, life: 24, color: PAL.pink }));
    SFX.birth(this.pan(child.pos.x));

    const pop = this.creatures.length + this.births.length;
    if (pop <= 12) this.log(`${parent.label} budded → ${child.label}`, 'birth');
    if (child.gen > this.stats.maxGen) {
      this.stats.maxGen = child.gen;
      if (child.gen <= 10 || child.gen % 5 === 0) this.log(`GENERATION ${child.gen} reached.`, 'milestone');
    }
    // new words are only announced while the colony is small
    if (pop < 25) {
      for (const m of invented) {
        const sym = child.lexicon[m];
        if (!this.creatures.some((c) => c.lexicon[m] === sym)) this.log(`${child.label} invented a new word {g:${sym}} for ${m}.`, 'lang');
      }
    }
  }

  onDeath(c) {
    this.stats.died++;
    this.stats.causes[c.causeOfDeath] = (this.stats.causes[c.causeOfDeath] || 0) + 1;
    this.graves.push(new Grave(c.pos.x, c.pos.y));
    SFX.death(this.pan(c.pos.x));
    // only close, awake witnesses notice; those who've seen death before react less.
    // Dying of old age is quiet; violent deaths are frightening.
    const violent = c.causeOfDeath === 'hunted' || c.causeOfDeath === 'wounded';
    for (const o of this.creatureGrid.query(c.pos.x, c.pos.y, CONFIG.WITNESS_RADIUS, [])) {
      if (o === c || !o.alive || o.state === STATE.SLEEP) continue;
      o.startle(this, 'death', violent ? 0.4 : 0.15, c.pos.x, c.pos.y, violent ? 1 : 0);
      if (o.g.sociability > 0.65 && U.chance(0.6)) o.setEmote('dots', 60);
    }
    const pop = this.creatures.filter((k) => k.alive).length;
    if (pop < 15 || c.causeOfDeath === 'hunted') {
      const how = { starved: 'starved', exhausted: 'died of exhaustion', 'old age': 'died of old age', hunted: 'was killed by YOU', wounded: 'was killed in a fight' };
      this.log(`${c.label} ${how[c.causeOfDeath] || 'died'}.`, c.causeOfDeath === 'hunted' ? 'warn' : 'death');
    }
  }

  checkMilestones() {
    const pop = this.creatures.length;
    if (pop > this.stats.peak) this.stats.peak = pop;
    for (const m of [2, 10, 25, 50, 100, 200, 300]) {
      if (pop >= m && !this.milestones.has('pop' + m)) {
        this.milestones.add('pop' + m);
        this.log(m === 2 ? 'It is no longer alone.' : `POPULATION ${m}.`, 'milestone');
      }
    }
    if (pop === 0 && this.tick > 10 && !this.extinct) {
      this.extinct = true;
      this.log('The colony is extinct.', 'warn');
    }
  }

  // ===========================================================
  // THE PLAYER
  // Called once per FRAME (not per tick): a fast-moving cursor is
  // a predator. Fearful creatures notice it earlier and get away;
  // the bold or slow ones get hurt. Chase them for long enough and
  // fear becomes common in the gene pool.
  applyCursor() {
    this.cursorFrame = (this.cursorFrame || 0) + 1;         
    const c = this.cursor;
    if (!c.inside || c.pressed || c.speed < CONFIG.CURSOR_THREAT_SPEED * 0.6) return;
    const fast = c.speed > CONFIG.CURSOR_THREAT_SPEED;
    for (const k of this.creatureGrid.query(c.x, c.y, CONFIG.SENSE_MAX, [])) {
      if (!k.alive) continue;
      const g = k.g;
      const d = U.dist(k.pos.x, k.pos.y, c.x, c.y);
      // creatures used to the cursor tolerate more movement before it reads as a threat
      const fam = k.habit.cursor;
      const reactR = k.sense * (0.35 + 0.85 * g.fear) * (1 - 0.3 * g.affinity) * (1 - 0.4 * fam);
      const threshold = CONFIG.CURSOR_THREAT_SPEED * (1.3 - 0.6 * g.fear) * (1 + 0.5 * fam);
      if (d < reactR && c.speed > threshold) {
        k.startle(this, 'cursor', (1 - d / reactR) * 0.22, c.x, c.y);
        if (U.chance(0.02)) k.trust = Math.max(-1, k.trust + CONFIG.TRUST_FROM_CHASE);
      }
      // [8.1]
      const touching = fast && !k.shelter && d < CONFIG.CURSOR_HARM_RADIUS + k.radius;
      const newContact = k.touchFrame !== this.cursorFrame - 1 || k.slipUntil === this.cursorFrame;
      if (touching && !(k.slipUntil > this.cursorFrame) && newContact) {
        const evade = CONFIG.EVADE_CHANCE * g.fear * (k.state === STATE.FLEE ? 1 : CONFIG.EVADE_UNAWARE);
        if (U.chance(evade)) {
          k.slipUntil = this.cursorFrame + CONFIG.EVADE_FRAMES;
          const sx = k.pos.x - c.x, sy = k.pos.y - c.y, sd = Math.hypot(sx, sy) || 1;
          k.vel.x += (-sy / sd) * 1.5 + (sx / sd) * 0.8;     // a sideways dart, away from the hand
          k.vel.y += (sx / sd) * 1.5 + (sy / sd) * 0.8;
          this.stats.evaded = (this.stats.evaded || 0) + 1;
          this.effects.push(new Effect('ring', k.pos.x, k.pos.y, { r0: 2, r1: 7, life: 10, color: '#ffffff' }));   // a little flash: it got away
        }
      }
      if (touching) k.touchFrame = this.cursorFrame;
      // shelters are safe: the cursor can't hurt anything inside one
      if (touching && !(k.slipUntil > this.cursorFrame)) {   
        // vigilant (high-fear) creatures flinch away and once fleeing they're much harder to catch
        const dodge = k.state === STATE.FLEE ? U.lerp(1, 0.15, g.fear) : U.lerp(1, 0.6, g.fear);
        const harm = CONFIG.CURSOR_HARM * Math.min(2, c.speed / CONFIG.CURSOR_THREAT_SPEED) * (1.25 - 0.5 * g.size) * dodge;
        k.health -= harm;
        k.energy = Math.max(0, k.energy - harm * 0.5);
        k.lastHarm = 'hunted';
        k.trust = Math.max(-1, k.trust - 0.01);
        k.habit.cursor = Math.max(0, k.habit.cursor - 0.03);   // getting hurt undoes getting used to you
        k.addFear(0.1, c.x, c.y, this);
        // [8.1] being caught is stressful: no budding until it wears off. `dodge` is how badly it failed
        //       to get away, so vigilant creatures that were already fleeing barely get stressed at all.
        //       This is the selection pressure: under chasing, the bold stop breeding and the fearful don't.
        k.stress = Math.min(1, k.stress + CONFIG.STRESS_FROM_CATCH * dodge);
        this.noteCatch(k);
        if (k.health <= 0) k.die(this, 'hunted');
      }
    }
  }

  // Called every frame: notices when the cursor enters the dish and narrates
  // how the colony sees it- first contact, or a return after generations away.
  trackCursorPresence() {
    const c = this.cursor;
    if (c.inside && !this._cursorWasInside) {
      const pop = this.creatures.length;
      let fam = 0;
      for (const k of this.creatures) fam += k.habit.cursor;
      fam = pop ? fam / pop : 0;
      const away = this.tick - (this.lastCursorTick || 0);
      const gens = this.stats.maxGen - (this.lastCursorGen || 1);
      if (pop && !this.milestones.has('firstContact')) {
        this.milestones.add('firstContact');
        this.log('First contact. It has never seen you before.', 'warn');
      } else if (pop >= 4 && fam < 0.2 && away > 60 * 60 && gens >= 2) {
        this.log(`You return after ${gens} generations. Most of them have never seen you.`, 'warn');
      }
    }
    if (c.inside) { this.lastCursorTick = this.tick; this.lastCursorGen = this.stats.maxGen; }
    this._cursorWasInside = c.inside;
  }

  startle(x, y) {
    this.effects.push(new Effect('ring', x, y, { r0: 2, r1: 55, life: 30, color: PAL.red }));
    this.effects.push(new Effect('ring', x, y, { r0: 1, r1: 30, life: 20, color: '#ffffff' }));
    SFX.startle();
    for (const k of this.creatureGrid.query(x, y, 55, [])) {
      if (!k.alive) continue;
      const d = U.dist(k.pos.x, k.pos.y, x, y), f = 1 - d / 55;
      k.startle(this, 'shock', 0.5 + 0.6 * f, x, y);
      k.trust = Math.max(-1, k.trust + CONFIG.TRUST_FROM_STARTLE * f);
      k.habit.cursor = Math.max(0, k.habit.cursor - 0.25 * f);   
      if (d < 14) {
        k.health -= 0.08; k.lastHarm = 'hunted';
        k.habit.shock = Math.max(0, k.habit.shock - 0.2);        // pain resets getting used to shocks
        k.stress = Math.min(1, k.stress + CONFIG.STRESS_FROM_SHOCK);   // [8.1] a direct hit is stressful too
        this.noteCatch(k);
        if (k.health <= 0) k.die(this, 'hunted');
      }
    }
  }

  // ===========================================================
  // SIGNALS
  // ===========================================================
  emitSignal(speaker, meaning, at) {
    if (speaker.signalCooldown > 0 || !speaker.alive) return;
    speaker.signalCooldown = CONFIG.SIGNAL_COOLDOWN * U.rand(0.7, 1.3);
    const sig = {
      x: speaker.pos.x, y: speaker.pos.y,
      tx: at ? at.x : speaker.pos.x, ty: at ? at.y : speaker.pos.y,   // what the signal is about
      symbol: speaker.lexicon[meaning], meaning, speaker: speaker.id, age: 0, life: 42,
      strength: at && at.strength !== undefined ? at.strength : 1,      // alarms weaken as they're relayed
    };
    this.signals.push(sig);
    speaker.bubble = { symbol: sig.symbol, t: 70 };
    this.stats.signals++;
    for (const h of this.creatureGrid.query(sig.x, sig.y, CONFIG.SIGNAL_RANGE, [])) if (h !== speaker) h.hear(sig, this);
    SFX.chirp(sig.symbol, speaker.g.voice, this.pan(sig.x));
  }

  updateLanguage() {
    this.language = Language.survey(this.creatures);
    if (this.creatures.length < 6) return;
    if (!this.spreading) this.spreading = new Set();
    for (const m of MEANINGS) {
      const words = this.language.words[m];
      const top = words[0];
      if (top && top.share >= 0.5) {
        const prev = this.dominantWords[m];
        if (prev !== undefined && prev !== top.symbol) this.log(`The colony now says {g:${top.symbol}} for ${m} (was {g:${prev}}).`, 'lang');
        this.dominantWords[m] = top.symbol;
      }
      // a rival word catching on = a dialect forming
      for (const w of words.slice(1)) {
        const key = m + w.symbol;
        if (w.share >= 0.15 && this.creatures.length >= 12 && !this.spreading.has(key)) {
          this.spreading.add(key);
          this.log(`A rival word {g:${w.symbol}} for ${m} is spreading (${Math.round(w.share * 100)}%).`, 'lang');
        } else if (w.share < 0.05) this.spreading.delete(key);
      }
    }
  }

  // ===========================================================
  // EMERGENT STRUCTURE
  // ===========================================================
  // GROUPS — union-find over "close enough" links
  computeGroups() {
    const cs = this.creatures, n = cs.length;
    const parent = new Int32Array(n);
    for (let i = 0; i < n; i++) { parent[i] = i; cs[i]._i = i; }
    const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
    const tmp = [];
    for (let i = 0; i < n; i++) {
      this.creatureGrid.query(cs[i].pos.x, cs[i].pos.y, CONFIG.GROUP_LINK, tmp);
      for (const o of tmp) {
        if (o._i === undefined || cs[o._i] !== o) continue;
        const a = find(i), b = find(o._i);
        if (a !== b) parent[a] = b;
      }
    }
    const size = new Map(), label = new Map();
    for (let i = 0; i < n; i++) {
      const r = find(i);
      size.set(r, (size.get(r) || 0) + 1);
      label.set(r, Math.min(label.has(r) ? label.get(r) : Infinity, cs[i].id));
    }
    let count = 0, loners = 0, largest = 0;
    for (const s of size.values()) { if (s >= 3) count++; if (s === 1) loners++; largest = Math.max(largest, s); }
    for (let i = 0; i < n; i++) {
      const r = find(i);
      cs[i].groupSize = size.get(r);
      cs[i].groupId = size.get(r) >= 3 ? label.get(r) : 0;
    }
    this.groups = { count, loners, largest };
  }

  // NESTS — if creatures keep sleeping in the same open spot, they build a nest there
  resetHeat() {
    this.heatCols = Math.ceil(this.w / CONFIG.NEST_CELL);
    this.heatRows = Math.ceil(this.h / CONFIG.NEST_CELL);
    const n = this.heatCols * this.heatRows;
    this.heat = new Float32Array(n);
    this.heatX = new Float32Array(n);
    this.heatY = new Float32Array(n);
  }

  addSleepHeat(x, y) {
    const cx = U.clamp(Math.floor(x / CONFIG.NEST_CELL), 0, this.heatCols - 1);
    const cy = U.clamp(Math.floor(y / CONFIG.NEST_CELL), 0, this.heatRows - 1);
    const i = cy * this.heatCols + cx;
    this.heat[i] += 1; this.heatX[i] += x; this.heatY[i] += y;
  }

  updateNests() {
    const nests = this.shelters.filter((s) => s.kind === 'nest').length;
    for (let i = 0; i < this.heat.length; i++) {
      if (nests < CONFIG.NEST_MAX && this.heat[i] > CONFIG.NEST_HEAT) {
        const x = this.heatX[i] / this.heat[i], y = this.heatY[i] / this.heat[i];
        if (this.inDish(x, y, 12) && !this.rockAt(x, y, 8) && !this.shelters.some((s) => U.dist2(s.pos.x, s.pos.y, x, y) < 900)) {
          this.shelters.push(new Shelter(x, y, 'nest'));
          this.effects.push(new Effect('ring', x, y, { r0: 2, r1: 20, life: 50, color: '#b6a6ff' }));
          this.log('The creatures have built a nest.', 'culture');
          if (!this.milestones.has('firstNest')) { this.milestones.add('firstNest'); this.log('Nobody told them how.', 'culture'); }
        }
        this.heat[i] = this.heatX[i] = this.heatY[i] = 0;
      }
      this.heat[i] *= 0.985; this.heatX[i] *= 0.985; this.heatY[i] *= 0.985;
    }
  }

  // collective staring
  updateStare() {
    const n = this.creatures.length;
    let staring = 0;
    for (const c of this.creatures) if (c.stareTicks > 0) staring++;
    this.stareFraction = n ? staring / n : 0;
    if (!this.watching && n >= 12 && this.stareFraction > 0.4) {
      this.watching = true;
      this.log('THEY ARE ALL LOOKING AT YOU.', 'warn');
      SFX.hum();
      if (typeof UI !== 'undefined') UI.glitch(400);
    } else if (this.watching && this.stareFraction < 0.1) this.watching = false;
  }

  traitMeans() {
    const m = { trust: 0, familiar: 0 };
    for (const [k] of TRAIT_DISPLAY) m[k] = 0;
    const n = this.creatures.length;
    if (!n) return m;
    for (const c of this.creatures) {
      for (const [k] of TRAIT_DISPLAY) m[k] += c.g[k];
      m.trust += c.trust;
      m.familiar += c.habit.cursor;
    }
    for (const k in m) m[k] /= n;
    return m;
  }

  recordHistory() {
    let fear = 0;
    for (const c of this.creatures) fear += c.g.fear;
    let hungry = 0, stressed = 0, aggr = 0;
    for (const c of this.creatures) {
      if (c.hunger > CONFIG.HUNGRY_LEVEL) hungry++;
      if (c.stress > CONFIG.STRESS_BLOCKS_REPRO) stressed++;
      aggr += c.g.aggression;
    }
    const n = this.creatures.length;
    this.history.push({
      t: this.tick, pop: this.creatures.length, food: this.foods.length,
      fear: this.creatures.length ? fear / this.creatures.length : 0, signals: this.stats.signals,
      felt: this._feltPeak,                                  // [fear graph] peak average felt fear in this window
      hungry: n ? hungry / n : 0, stressed, aggr: n ? aggr / n : 0, gen: this.stats.maxGen,   // [8.1] [8.2]
    });
    this._feltPeak = 0;
    if (this.history.length > CONFIG.HISTORY_MAX) this.history = this.history.filter((_, i) => i % 2 === 0);
  }

  sampleFelt() {
    const n = this.creatures.length;
    if (!n) return;
    let felt = 0;
    for (const c of this.creatures) felt += c.fear;
    this._feltPeak = Math.max(this._feltPeak, felt / n);
  }

  // ===========================================================
  // [8.1] CHASE STRESS — bookkeeping
  // ===========================================================
  noteCatch(k) {
    this.stats.caught = (this.stats.caught || 0) + 1;
    if (!this.milestones.has('firstCatch')) {
      this.milestones.add('firstCatch');
      this.log(`You caught ${k.label}. Shaken creatures can't bud until they calm down.`, 'warn');
    }
  }

  // The log says so when the gene pool has clearly moved away from the founder, so the player can
  // connect what they did (chasing, feeding) with what the colony is inheriting.
  updateEvolutionNotes() {
    const n = this.creatures.length;
    if (n < 10) return;
    const founder = this.stats.founder || { fear: 0.45, aggression: 0.3 };
    const m = this.traitMeans();
    const say = {
      fear: [(v) => `Fear is being inherited: the FEAR gene is now ${v} (the founder had ${founder.fear.toFixed(2)}).`,
        (v) => `They are losing their fear: the FEAR gene is down to ${v}.`],
      aggression: [(v) => `Aggression is spreading through the gene pool (${v}).`,
        (v) => `The colony is growing gentler: AGGRESSION ${v}.`],
    };
    for (const k of ['fear', 'aggression']) {
      const step = Math.trunc((m[k] - founder[k]) / 0.05);        // 0.05 steps away from the founder
      const prev = this.evoNotes[k];
      if (Math.abs(step) >= 2 && step !== prev && (Math.sign(step) !== Math.sign(prev) || Math.abs(step) > Math.abs(prev))) {
        this.evoNotes[k] = step;
        this.log(say[k][step > 0 ? 0 : 1](m[k].toFixed(2)), k === 'fear' && step > 0 ? 'warn' : 'culture');
      }
    }
  }

  // ===========================================================
  // [8.2] COLONY HUNGER WARNING
  // Starvation causes most deaths and crashes used to come out of nowhere.
  // Every half second: how many are hungry, how many are already starving
  // (losing health). The HUD turns amber, then red, early enough to act.
  // ===========================================================
  updateHunger() {
    const F = this.famine, n = this.creatures.length;
    let hungry = 0, starving = 0, sum = 0;
    for (const c of this.creatures) {
      sum += c.hunger;
      if (c.hunger > CONFIG.HUNGRY_LEVEL) hungry++;
      if (c.hunger >= 0.95) starving++;
    }
    F.n = n; F.hungry = hungry; F.starving = starving; F.mean = n ? sum / n : 0;
    let level = 0;
    if (n && starving && starving / n >= CONFIG.STARVE_WARN) level = 2;
    else if (n && hungry && hungry / n >= CONFIG.HUNGER_WARN) level = 1;
    // only stand down after it has been calmer for a couple of seconds (no flickering)
    if (level >= F.level) F.calm = 0;
    else if (++F.calm < 4) level = F.level;
    else F.calm = 0;
    if (level > F.level) {
      if (level === 2) this.log(`THEY ARE STARVING: ${starving} of ${n} are losing health.`, 'warn');
      else if (this.tick - F.lastLog > 60 * 20) {
        this.log(n === 1 ? 'Your specimen is getting hungry.' : `The colony is going hungry (${hungry} of ${n}). Food is running out.`, 'warn');
      }
      F.lastLog = this.tick;
      SFX.alarm(level);
      if (typeof UI !== 'undefined') UI.glitch(level === 2 ? 220 : 90);
    } else if (level === 0 && F.level > 0 && n) this.log('The colony has eaten.', 'milestone');
    F.level = level;
  }

  // ===========================================================
  // [8.3] SPACE-BASED CAPACITY
  // The dish is rasterised into small cells. A cell is open if a body fits
  // there (inside the glass and clear of every rock by SPACE_MARGIN). A flood
  // fill (breadth-first search) labels each connected open area. An area holds
  // creatures in proportion to its size, so walling part of the dish off with
  // rocks really does shrink, or split, the habitat. The flood fill only re-runs
  // when rocks change; every half second we just recount who lives where.
  // ===========================================================
  updateCapacity() {
    const C = CONFIG.SPACE_CELL, D = this.dish, M = CONFIG.SPACE_MARGIN;
    if (this.spaceDirty || !this.space) {
      const x0 = D.cx - D.r, y0 = D.cy - D.r;
      const cols = Math.ceil((2 * D.r) / C), rows = cols, n = cols * rows;
      const open = new Uint8Array(n), inside = new Uint8Array(n), label = new Int32Array(n).fill(-1);
      let dishCells = 0;
      for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++) {
          const px = x0 + (i + 0.5) * C, py = y0 + (j + 0.5) * C;
          if (!this.inDish(px, py, M + 2)) continue;
          dishCells++;
          inside[j * cols + i] = 1;
          if (!this.rockAt(px, py, M)) open[j * cols + i] = 1;
        }
      }
      // flood fill: give every connected open area its own label (4-neighbour BFS with a flat queue)
      const sizes = [], queue = new Int32Array(n);
      for (let s = 0; s < n; s++) {
        if (!open[s] || label[s] >= 0) continue;
        const id = sizes.length;
        let head = 0, tail = 0;
        queue[tail++] = s; label[s] = id;
        while (head < tail) {
          const k = queue[head++], i = k % cols;
          if (i > 0 && open[k - 1] && label[k - 1] < 0) { label[k - 1] = id; queue[tail++] = k - 1; }
          if (i < cols - 1 && open[k + 1] && label[k + 1] < 0) { label[k + 1] = id; queue[tail++] = k + 1; }
          if (k >= cols && open[k - cols] && label[k - cols] < 0) { label[k - cols] = id; queue[tail++] = k - cols; }
          if (k + cols < n && open[k + cols] && label[k + cols] < 0) { label[k + cols] = id; queue[tail++] = k + cols; }
        }
        sizes.push(tail);
      }
      // each area's share of the dish → its share of the population cap
      const caps = sizes.map((sz) => Math.max(1, Math.floor((this.maxPop * sz) / Math.max(1, dishCells))));
      this.space = { x0, y0, cols, rows, label, inside, sizes, caps, dishCells, pop: new Array(sizes.length).fill(0), img: null };
      this.spaceDirty = false;
    }

    // who lives where (creatures can't cross between areas; a rock dropped on one squeezes it aside)
    const S = this.space;
    S.pop.fill(0);
    for (const c of this.creatures) {
      if (!c.alive) continue;
      c.region = this.regionAt(c.pos.x, c.pos.y);
      if (c.region >= 0) S.pop[c.region]++;
    }
    // what the colony can actually use = the areas it lives in
    let used = 0, cap = 0, areas = 0, full = false;
    for (let r = 0; r < S.sizes.length; r++) {
      if (!S.pop[r]) continue;
      used += S.sizes[r]; cap += S.caps[r]; areas++;
      if (S.pop[r] >= S.caps[r]) full = true;
    }
    if (!areas && S.sizes.length) {                     
      const big = S.sizes.indexOf(Math.max(...S.sizes));
      used = S.sizes[big]; cap = S.caps[big];
    }
    this.spaceFrac = used / Math.max(1, S.dishCells);
    this.capacity = Math.min(cap || this.maxPop, this.maxPop);
    if (areas > this.occupiedAreas && areas >= 2) {
      this.log(`The rocks have cut the colony into ${areas} separate areas. Each can only hold so many.`, 'culture');
    }
    this.occupiedAreas = Math.max(1, areas);
    if (full && !this.dishFull) this.log('No room left in their part of the dish: budding has stopped.', 'milestone');
    else if (this.dishFull && !full) this.log('There is room again.', 'milestone');
    this.dishFull = full;
  }

  // which flood-filled area a point belongs to (-1 = none). A body pressed against a rock or the rim
  // can sit on a closed cell, so the nearest open cell within two cells counts.
  regionAt(x, y) {
    const S = this.space;
    if (!S) return -1;
    const C = CONFIG.SPACE_CELL;
    const i = Math.floor((x - S.x0) / C), j = Math.floor((y - S.y0) / C);
    for (let r = 0; r <= 2; r++) {
      for (let dj = -r; dj <= r; dj++) {
        for (let di = -r; di <= r; di++) {
          const ii = i + di, jj = j + dj;
          if (ii < 0 || jj < 0 || ii >= S.cols || jj >= S.rows) continue;
          const l = S.label[jj * S.cols + ii];
          if (l >= 0) return l;
        }
      }
    }
    return -1;
  }

  hasRoom(c) {
    const S = this.space;
    if (!S || c.region === undefined || c.region < 0) return true;
    return S.pop[c.region] < S.caps[c.region];
  }
  crowding(c) {
    const S = this.space;
    if (!S || c.region === undefined || c.region < 0) return this.creatures.length / this.capacity;
    return Math.min(1, S.pop[c.region] / S.caps[c.region]);
  }

  // ROCK tool (and in the G debug view): blocked cells red, separate areas in different tints
  drawSpace(ctx) {
    if (this.spaceDirty) this.updateCapacity();              // rocks placed while paused show up at once
    const S = this.space;
    if (!S) return;
    if (!S.img) {
      S.img = U.makeCanvas(S.cols, S.rows);
      const g = S.img.getContext('2d'), img = g.createImageData(S.cols, S.rows);
      const many = S.sizes.length > 1;
      for (let k = 0; k < S.label.length; k++) {
        if (!S.inside[k]) continue;
        const l = S.label[k];
        let col;
        if (l < 0) col = [224, 20, 15, 90];
        else if (!many) continue;
        else col = [...U.hsl((l * 0.618 + 0.5) % 1, 0.7, 0.55), 38];
        img.data.set(col, k * 4);
      }
      g.putImageData(img, 0, 0);
    }
    const C = CONFIG.SPACE_CELL;
    ctx.drawImage(S.img, S.x0, S.y0, S.cols * C, S.rows * C);
  }

  // ===========================================================
  // PLACEMENT & QUERIES
  // ===========================================================
  inDish(x, y, margin = 0) {
    const D = this.dish, r = D.r - margin;
    return U.dist2(x, y, D.cx, D.cy) <= r * r;
  }
  rockAt(x, y, margin = 0) {
    return this.rocks.some((r) => U.dist2(x, y, r.pos.x, r.pos.y) < (r.r + margin) * (r.r + margin));
  }
  shelterAt(x, y) {
    for (const s of this.shelters) if (U.dist2(x, y, s.pos.x, s.pos.y) < s.r * s.r) return s;
    return null;
  }
  nearestShelter(x, y, maxD) {
    let best = null, bd = maxD * maxD;
    for (const s of this.shelters) { const d = U.dist2(x, y, s.pos.x, s.pos.y); if (d < bd) { bd = d; best = s; } }
    return best;
  }
  pan(x) { return U.clamp((x - this.dish.cx) / this.dish.r, -1, 1) * 0.7; }

  // keep a creature inside the dish and out of rocks
  constrain(c) {
    const D = this.dish;
    const dx = c.pos.x - D.cx, dy = c.pos.y - D.cy, d = Math.hypot(dx, dy);
    const maxD = D.r - c.radius - 2;
    if (d > maxD) {
      c.pos.x = D.cx + (dx / d) * maxD;
      c.pos.y = D.cy + (dy / d) * maxD;
      const radial = (c.vel.x * dx + c.vel.y * dy) / d;
      if (radial > 0) { c.vel.x -= (dx / d) * radial * 1.5; c.vel.y -= (dy / d) * radial * 1.5; }
    }
    for (const r of this.rocks) {
      const rx = c.pos.x - r.pos.x, ry = c.pos.y - r.pos.y, rd = Math.hypot(rx, ry) || 0.01;
      const min = r.r + c.radius - 1;
      if (rd < min) { c.pos.x = r.pos.x + (rx / rd) * min; c.pos.y = r.pos.y + (ry / rd) * min; }
    }
  }

  canPlace(type, x, y) {
    if (!this.inDish(x, y, 6)) return false;
    const near = (list, d) => list.some((o) => U.dist2(o.pos.x, o.pos.y, x, y) < d * d);
    switch (type) {
      case 'food': return !this.rockAt(x, y, 1);
      case 'plant': return !this.rockAt(x, y, 4) && !near(this.plants, 10);
      case 'rock': return !this.rockAt(x, y, 6) && !near(this.shelters, 14) && !near(this.plants, 8);
      case 'shelter': return !this.rockAt(x, y, 12) && !near(this.shelters, 30) && this.inDish(x, y, 16);
      default: return true;
    }
  }

  addFood(x, y, kind = 'pellet', opts = {}) {
    const f = new Food(x, y, kind, { ...opts, tick: this.tick });
    this.foods.push(f);
    return f;
  }
  addPlant(x, y) { const p = new Plant(x, y); this.plants.push(p); return p; }
  addRock(x, y, r) { const k = new Rock(x, y, r); this.rocks.push(k); this.spaceDirty = true; return k; }   // [8.3] re-run the flood fill
  addShelter(x, y, kind = 'user') { const s = new Shelter(x, y, kind); this.shelters.push(s); return s; }

  spawnWildFood() {
    if (this.foods.length > 250) return;
    for (let i = 0; i < 8; i++) {
      const a = U.rand(Math.PI * 2), d = Math.sqrt(Math.random()) * (this.dish.r - 10);
      const x = this.dish.cx + Math.cos(a) * d, y = this.dish.cy + Math.sin(a) * d;
      if (!this.rockAt(x, y, 2)) { this.addFood(x, y, 'pellet'); return; }
    }
  }

  onFoodEaten(food) {
    if (food.plant) food.plant.berries = Math.max(0, food.plant.berries - 1);
  }

  eraseNear(x, y) {
    let best = null, bd = Infinity, list = null;
    const consider = (arr, reach) => {
      for (const o of arr) {
        const d = U.dist(o.pos.x, o.pos.y, x, y);
        if (d < reach(o) && d < bd) { bd = d; best = o; list = arr; }
      }
    };
    consider(this.foods, () => 5);
    consider(this.plants, () => 7);
    consider(this.rocks, (o) => o.r + 2);
    consider(this.shelters, () => 10);
    if (!best) return false;
    if (list === this.foods) best.eaten = true;
    else list.splice(list.indexOf(best), 1);
    if (list === this.rocks) this.spaceDirty = true;           // [8.3] a removed rock can reconnect areas
    this.effects.push(new Effect('ring', best.pos.x, best.pos.y, { r0: 1, r1: 6, life: 14, color: '#9d9d9d' }));
    return true;
  }

  // select a creature and briefly "ping" it so it's easy to spot
  select(c) {
    this.selected = c;
    if (c && c.alive) this.effects.push(new Effect('ring', c.pos.x, c.pos.y, { r0: 14, r1: 4, life: 22, color: '#ffffff' }));
  }

  // <-/-> spectating: step through the living creatures in order of birth
  cycleSelection(dir) {
    const list = this.creatures.filter((c) => c.alive).sort((a, b) => a.id - b.id);
    if (!list.length) { this.selected = null; return; }
    let i = this.selected ? list.indexOf(this.selected) : -1;
    if (i < 0) {                                         // nothing (or a dead one) selected -> nearest id
      const id = this.selected ? this.selected.id : 0;
      i = list.findIndex((c) => c.id > id);
      if (i < 0) i = 0;
      if (dir < 0) i = (i - 1 + list.length) % list.length;
    } else i = (i + dir + list.length) % list.length;
    this.select(list[i]);
  }

  creatureAt(x, y, reach = 8) {
    let best = null, bd = reach * reach;
    for (const c of this.creatures) {
      if (!c.alive) continue;
      const d = U.dist2(c.pos.x, c.pos.y, x, y);
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  }

  log(msg, kind = '') { if (this.onLog) this.onLog(msg, kind, this.clockString()); }

  // ===========================================================
  // DRAW
  // ===========================================================
  draw(pg, opts) {
    const ctx = pg.drawingContext;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.bg, 0, 0);
    const dark = this.darkness;

    if (opts.debug) this.drawHeat(ctx);
    if (opts.space) this.drawSpace(ctx);                     // [8.3]
    for (const s of this.shelters) s.draw(ctx, 0);
    for (const p of this.plants) p.draw(ctx, dark);
    for (const r of this.rocks) r.draw(ctx);
    for (const g of this.graves) g.draw(ctx);

    const living = this.creatures.filter((c) => c.alive).sort((a, b) => a.pos.y - b.pos.y);
    for (const c of living) c.draw(ctx, this, opts.frame);

    // night falls over the dish…
    if (dark > 0.01) {
      ctx.fillStyle = `rgba(3,2,18,${dark * 0.62})`;
      ctx.fillRect(0, 0, this.w, this.h);
      ctx.globalAlpha = dark;                      // …but the old terminals keep glowing
      for (const s of this.shelters) if (s.kind === 'user') s.draw(ctx, 1);
      ctx.globalAlpha = 1;
    }
    // food glows (drawn after the dark so it shines)
    for (const f of this.foods) if (!f.eaten) f.draw(ctx, this.tick, dark);

    // signals: expanding rings
    for (const s of this.signals) {
      const t = s.age / s.life;
      ctx.globalAlpha = (1 - t) * 0.8;
      Sprites.pixelCircle(ctx, s.x, s.y, 3 + t * CONFIG.SIGNAL_RANGE * 0.45, PAL.cyan);
    }
    ctx.globalAlpha = 1;
    for (const e of this.effects) e.draw(ctx);

    for (const c of living) c.drawOverlay(ctx, this, opts);
    if (opts.debug) this.drawDebug(ctx, living);
    if (opts.preview) opts.preview(ctx);
  }

  drawHeat(ctx) {
    const C = CONFIG.NEST_CELL;
    for (let i = 0; i < this.heat.length; i++) {
      if (this.heat[i] < 30) continue;
      const x = (i % this.heatCols) * C, y = Math.floor(i / this.heatCols) * C;
      ctx.fillStyle = `rgba(182,166,255,${Math.min(0.35, this.heat[i] / CONFIG.NEST_HEAT * 0.35)})`;
      ctx.fillRect(x, y, C, C);
    }
  }

  drawDebug(ctx, living) {
    for (const c of living) {
      Sprites.pixelLine(ctx, c.pos.x, c.pos.y, c.pos.x + c.vel.x * 10, c.pos.y + c.vel.y * 10, 'rgba(111,216,242,0.6)');
    }
    const s = this.selected;
    if (s && s.alive) {
      ctx.globalAlpha = 0.5;
      Sprites.pixelCircle(ctx, s.pos.x, s.pos.y, s.sense * this.visionMult, PAL.amber);
      Sprites.pixelCircle(ctx, s.pos.x, s.pos.y, CONFIG.SIGNAL_RANGE, PAL.cyan);
      ctx.globalAlpha = 1;
      if (s.target) Sprites.pixelLine(ctx, s.pos.x, s.pos.y, s.target.pos.x, s.target.pos.y, PAL.amber);
      if (s.memory.home) Sprites.pixelLine(ctx, s.pos.x, s.pos.y, s.memory.home.x, s.memory.home.y, '#b6a6ff');
      if (s.fearSource && s.fear > 0.1) Sprites.pixelLine(ctx, s.pos.x, s.pos.y, s.fearSource.x, s.fearSource.y, PAL.red);
      for (const o of s.neighbours) if (o.alive) Sprites.px(ctx, Math.round(o.pos.x), Math.round(o.pos.y) + 6, 1, 1, PAL.amber);
    }
  }

  // ===========================================================
  // SAVE / LOAD
  // ===========================================================
  serialize() {
    return {
      v: 1, savedAt: Date.now(), tick: this.tick, nextId: this.nextId, supply: this.supply, sandbox: this.sandbox,
      dish: { ...this.dish }, stats: this.stats, history: this.history, traitSnapshots: this.traitSnapshots,
      milestones: [...this.milestones], dominantWords: this.dominantWords,
      creatures: this.creatures.filter((c) => c.alive).map((c) => c.toJSON()),
      foods: this.foods.filter((f) => !f.eaten).map((f) => f.toJSON()),
      plants: this.plants.map((p) => p.toJSON()),
      rocks: this.rocks.map((r) => r.toJSON()),
      shelters: this.shelters.map((s) => s.toJSON()),
    };
  }

  deserialize(d) {
    this.reset();
    const D = this.dish, s = D.r / d.dish.r;
    const mx = (x) => D.cx + (x - d.dish.cx) * s, my = (y) => D.cy + (y - d.dish.cy) * s;
    this.tick = d.tick;
    this.supply = d.supply;
    this.sandbox = !!d.sandbox;
    Object.assign(this.stats, d.stats);
    this.history = d.history || [];
    this.traitSnapshots = d.traitSnapshots || [];
    this.milestones = new Set(d.milestones || []);
    this.dominantWords = d.dominantWords || {};
    for (const p of d.plants) this.addPlant(mx(p.x), my(p.y)).age = p.age;
    for (const r of d.rocks) this.rocks.push(new Rock(mx(r.x), my(r.y), r.r, r.seed));
    for (const sh of d.shelters) this.shelters.push(new Shelter(mx(sh.x), my(sh.y), sh.kind, sh.seed));
    for (const f of d.foods) {
      const food = this.addFood(mx(f.x), my(f.y), f.kind);
      food.age = f.age;
      if (f.kind === 'berry') {                       // re-attach berries to the nearest plant
        const p = this.plants.find((pl) => U.dist2(pl.pos.x, pl.pos.y, food.pos.x, food.pos.y) < 256);
        if (p) { food.plant = p; p.berries++; }
      }
    }
    let maxId = 0;
    for (const o of d.creatures) {
      const c = Creature.fromJSON(this, o, mx, my);
      this.creatures.push(c);
      maxId = Math.max(maxId, c.id);
    }
    this.nextId = Math.max(d.nextId, maxId + 1);
    this.spaceDirty = true;                                   // [8.3]
    this.updateCapacity();
    this.updateLight();
    this.computeGroups();
    this.updateLanguage();
  }
}
