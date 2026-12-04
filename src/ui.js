// =============================================================
// ui.js — the retro terminal around the dish (plain HTML/CSS).
// Reads from the world every few frames and never changes the
// simulation except through the buttons.
// =============================================================

const LENS_INFO = {
  NONE: { label: 'OFF', tip: 'No overlay — just the dish.', legend: '' },
  DIALECT: {
    label: 'DIALECT',
    tip: 'Who speaks the same language.',
    legend: 'DIALECT — the bar under each creature is coloured by its whole vocabulary (same colour = same language). The symbol above is its word for FOOD.',
  },
  GROUPS: {
    label: 'GROUPS',
    tip: 'Who is in contact with whom.',
    legend: 'GROUPS — each colour is one connected group (3+ creatures close together). Grey = on its own.',
  },
  ATTITUDE: {
    label: 'ATTITUDE',
    tip: 'How each creature feels about you.',
    legend: 'ATTITUDE — how each creature feels about YOU: green = drawn to you, red = afraid. Mixes genes (attraction, fear) with experience (trust).',
  },
};

const TRAIT_TIPS = {
  curiosity: 'Explores more, investigates strange signals, comes closer to a still cursor.',
  sociability: 'Flocks with others, shares food calls, copies words more readily.',
  fear: 'Vigilance: notices threats sooner and sprints/dodges better — but is spooked more easily.',
  aggression: 'Wins food contests and shoves others. Two aggressive ones hurt each other.',
  speed: 'Moves faster but gets hungrier.',
  affinity: 'Inborn attraction to the player (inherited).',
  sense: 'How far it can see and hear.',
  fertility: 'How soon it can reproduce again.',
  trust: 'LEARNED, not genetic: rises when you feed them, falls when you chase or shock them. Partly passed to children and spread between neighbours.',
  familiar: 'LEARNED: how used they are to your cursor. Grows with calm exposure, fades when you are away, halves each generation. Low = your arrival is a shock.',
};

const UI = {
  overlayOpen: false,

  init(world) {
    this.world = world;
    const $ = (id) => document.getElementById(id);
    this.el = {
      pop: $('s-pop'), gen: $('s-gen'), unknown: $('s-unknown'),
      born: $('s-born'), died: $('s-died'), groups: $('s-groups'), loners: $('s-loners'), largest: $('s-largest'), nests: $('s-nests'),
      food: $('s-food'), plants: $('s-plants'), rocks: $('s-rocks'), shelters: $('s-shelters'), light: $('s-light'), causes: $('s-causes'),
      supplyBar: $('supply-bar'), supplyNum: $('supply-num'),
      sent: $('s-sent'), understood: $('s-understood'), dialects: $('s-dialects'), agree: $('s-agree'),
      lexicon: $('lexicon'), inspect: $('inspect'), log: $('log'), graph: $('graph'),
      traits: $('traits'), clock: $('clock'), status: $('status'), tooltip: $('tooltip'), hovertip: $('hovertip'),
      overlay: $('overlay'), tools: $('tools'), timectl: $('timectl'), sys: $('sys'), stage: $('stage'),
      lensbar: $('lensbar'), legend: $('lens-legend'), selCount: $('sel-count'), toolbar: $('toolbar'),
      // [fear graph] [8.1] [8.2] [8.3] new read-outs
      fearGraph: $('fear-graph'), fearLegend: $('fear-legend'), fearHi: $('fear-hi'), fearLo: $('fear-lo'), alert: $('alert'),
      stressed: $('s-stressed'), fights: $('s-fights'), hungerBar: $('hunger-bar'), hungerNum: $('hunger-num'),
      space: $('s-space'), capacity: $('s-capacity'),
    };
    this.glyphURLs = GLYPHS.map((_, i) => Sprites.glyphURL(i, PAL.cyan));
    this.buildToolbar();
    this.buildLensBar();
    this.buildTraits();
    this.initHoverTips();
    $('sel-prev').onclick = (e) => { e.stopPropagation(); world.cycleSelection(-1); this.refreshInspector(world); };
    $('sel-next').onclick = (e) => { e.stopPropagation(); world.cycleSelection(1); this.refreshInspector(world); };
    world.onLog = (msg, kind, time) => this.log(msg, kind, time);
  },

  // hover explanations: any element with data-tip="…"
  initHoverTips() {
    const tip = this.el.hovertip;
    let current = null;
    document.addEventListener('mouseover', (e) => {
      const t = e.target.closest && e.target.closest('[data-tip]');
      if (t === current) return;
      current = t;
      if (t) { tip.textContent = t.dataset.tip; tip.style.display = 'block'; }
      else tip.style.display = 'none';
    });
    document.addEventListener('mousemove', (e) => {
      if (!current) return;
      const w = tip.offsetWidth, h = tip.offsetHeight;
      let x = e.clientX + 16, y = e.clientY + 18;
      if (x + w > window.innerWidth - 8) x = e.clientX - w - 12;
      if (y + h > window.innerHeight - 8) y = e.clientY - h - 12;
      tip.style.left = x + 'px';
      tip.style.top = y + 'px';
    });
  },

  // toolbar
  buildToolbar() {
    const mk = (parent, html, onClick, tip) => {
      const b = document.createElement('button');
      b.innerHTML = html;
      b.addEventListener('click', (e) => { e.stopPropagation(); onClick(); b.blur(); });
      if (tip) b.dataset.tip = tip;
      parent.appendChild(b);
      return b;
    };

    // live SUPPLY meter the "money" every tool costs
    const meter = document.createElement('div');
    meter.className = 'supplymeter';
    meter.dataset.tip = 'SUPPLY — your caretaker budget. Every tool (except observe & erase) spends some; it refills slowly by itself. [X] = unlimited sandbox.';
    meter.innerHTML = '<label>SUPPLY</label><span class="bar amber"><i></i></span><b>100</b>';
    this.el.tools.appendChild(meter);
    this.supplyMeter = { bar: meter.querySelector('i'), num: meter.querySelector('b'), el: meter };

    this.toolButtons = {};
    for (const t of TOOLS) {
      const cost = CONFIG.COST[t.id];
      const badge = cost ? `<span class="c">◆${cost}</span>` : '';
      const tip = `${t.label} [${t.key}] — ${t.hint}${cost ? `  Costs ◆${cost} supply.` : '  Free.'}`;
      this.toolButtons[t.id] = mk(this.el.tools, `<span class="k">${t.key}</span>${t.label}${badge}`, () => Tools.set(t.id), tip);
    }
    this.pauseBtn = mk(this.el.timectl, 'PAUSE', () => togglePause(), 'Pause / play [Space]');
    this.speedButtons = {};
    for (const s of [1, 2, 4, 8]) this.speedButtons[s] = mk(this.el.timectl, `${s}x`, () => setSpeed(s), `Simulation speed ${s}× [+ / −]`);
    this.soundBtn = mk(this.el.sys, 'SOUND', () => toggleSound(), 'Hear their calls [M]');
    mk(this.el.sys, 'SAVE', () => saveGame(), 'Save this dish in the browser [S]');
    mk(this.el.sys, 'LOAD', () => loadGame(), 'Load the saved dish [L]');
    mk(this.el.sys, '?', () => this.showHelp(), 'Help [H]');
    this.onToolChange(Tools.current);
  },

  // the lens is picked directly; its legend stays up while active
  buildLensBar() {
    this.lensButtons = {};
    const label = document.createElement('span');
    label.className = 'lbl';
    label.textContent = 'LENS';
    label.dataset.tip = 'Lenses colour the creatures by something hidden. [V] cycles through them.';
    this.el.lensbar.appendChild(label);
    for (const name of LENSES) {
      const b = document.createElement('button');
      b.textContent = LENS_INFO[name].label;
      b.dataset.tip = `${LENS_INFO[name].label} — ${LENS_INFO[name].tip}`;
      b.addEventListener('click', (e) => { e.stopPropagation(); setLens(name); b.blur(); });
      this.el.lensbar.appendChild(b);
      this.lensButtons[name] = b;
    }
    this.onLensChange('NONE');
  },

  onLensChange(name) {
    for (const k in this.lensButtons) this.lensButtons[k].classList.toggle('on', k === name);
    const legend = LENS_INFO[name].legend;
    this.el.legend.textContent = legend;
    this.el.legend.style.display = legend ? 'block' : 'none';
  },

  onToolChange(id) {
    for (const k in this.toolButtons) this.toolButtons[k].classList.toggle('on', k === id);
    const t = TOOLS.find((x) => x.id === id);
    this.tip(t ? `${t.label}: ${t.hint}` : '');
  },

  // short-lived hint above the toolbar (after picking a tool)
  tip(text) {
    this.el.tooltip.textContent = text;
    this.el.tooltip.style.display = text ? 'block' : 'none';
    clearTimeout(this._tipTimer);
    if (text) this._tipTimer = setTimeout(() => { this.el.tooltip.style.display = 'none'; }, 4000);
  },

  // floating "−12" where you spent supply
  floatCost(x, y, cost, world) {
    if (world.sandbox || !cost) return;
    this.floater(x, y, `−${cost}`, 'amber');
  },

  floater(x, y, text, cls) {
    const d = document.createElement('div');
    d.className = `floater ${cls}`;
    d.textContent = text;
    d.style.left = x * CONFIG.PIXEL + 'px';
    d.style.top = y * CONFIG.PIXEL - 18 + 'px';
    document.getElementById('app').appendChild(d);
    setTimeout(() => d.remove(), 900);
  },

  flashSupply(x, y) {
    if (x !== undefined) this.floater(x, y, 'NOT ENOUGH SUPPLY', 'red');
    this.supplyMeter.el.classList.add('flash');
    setTimeout(() => this.supplyMeter.el.classList.remove('flash'), 600);
  },

  glitch(ms = 120) {
    this.el.stage.classList.add('glitch');
    setTimeout(() => this.el.stage.classList.remove('glitch'), ms);
  },

  // ---------------------------------------------------------
  // gene pool rows
  // ---------------------------------------------------------
  buildTraits() {
    this.traitEls = {};
    const rows = [...TRAIT_DISPLAY, ['trust', 'TRUST (learned)'], ['familiar', 'USED TO YOU']];
    for (const [k, label] of rows) {
      const row = document.createElement('div');
      row.className = 'trait';
      row.dataset.tip = `${label} — ${TRAIT_TIPS[k] || ''}`;
      const cls = k === 'fear' || k === 'aggression' ? 'red' : k === 'trust' ? 'green' : k === 'familiar' ? 'cyan' : '';
      row.innerHTML = `<span>${label}</span><span class="bar ${cls}"><i></i>${k === 'trust' ? '<b class="mark" style="left:50%"></b>' : ''}</span><span class="v">—</span><span class="t"></span>`;
      this.el.traits.appendChild(row);
      this.traitEls[k] = { bar: row.querySelector('i'), v: row.querySelector('.v'), t: row.querySelector('.t') };
    }
  },

  // ---------------------------------------------------------
  // refresh everything (called every few frames)
  // ---------------------------------------------------------
  refresh(world, st) {
    const E = this.el, S = world.stats, pop = world.creatures.length;
    E.pop.textContent = pop;
    E.gen.textContent = S.maxGen;
    E.unknown.textContent = S.unknown;
    E.born.textContent = S.born;
    E.died.textContent = S.died;
    E.groups.textContent = world.groups.count;
    E.loners.textContent = world.groups.loners;
    E.largest.textContent = world.groups.largest;
    E.nests.textContent = world.shelters.filter((s) => s.kind === 'nest').length;

    E.food.textContent = world.foods.length;
    E.plants.textContent = world.plants.length;
    E.rocks.textContent = world.rocks.length;
    E.shelters.textContent = world.shelters.filter((s) => s.kind === 'user').length;
    E.light.textContent = world.darkness < 0.05 ? 'DAY' : world.darkness < 0.5 ? 'DUSK' : 'NIGHT';
    const causes = Object.entries(S.causes).sort((a, b) => b[1] - a[1]);
    E.causes.textContent = causes.length ? `${causes[0][0].toUpperCase()}·${causes[0][1]}` : '—';
    const supplyPct = world.sandbox ? '100%' : `${(world.supply / CONFIG.SUPPLY_MAX) * 100}%`;
    const supplyTxt = world.sandbox ? '∞' : Math.floor(world.supply);
    E.supplyBar.style.width = supplyPct;
    E.supplyNum.textContent = supplyTxt;
    this.supplyMeter.bar.style.width = supplyPct;
    this.supplyMeter.num.textContent = supplyTxt;
    E.toolbar.classList.toggle('sandbox', world.sandbox);
    for (const t of TOOLS) this.toolButtons[t.id].classList.toggle('cant', !Tools.afford(world, t.id));
    this.refreshColonyState(world);   // [8.1] [8.2] [8.3]

    E.clock.textContent = `DAY ${world.day} · ${world.clockString().split(' ')[1]}`;
    E.status.textContent = st.paused ? '❚❚ PAUSED' : `● OBSERVING ${st.speed > 1 ? '×' + st.speed : ''}`;
    E.status.classList.toggle('paused', st.paused);
    this.pauseBtn.textContent = st.paused ? 'PLAY' : 'PAUSE';
    this.pauseBtn.classList.toggle('on', st.paused);
    for (const s in this.speedButtons) this.speedButtons[s].classList.toggle('on', +s === st.speed);
    this.soundBtn.textContent = `SOUND: ${SFX.on ? 'ON' : 'OFF'}`;
    this.soundBtn.classList.toggle('on', SFX.on);

    this.refreshTraits(world);
    this.refreshLanguage(world);
    this.refreshInspector(world);
    this.drawGraph(world);
    this.drawFearGraph(world);        // [fear graph]

    // the deeper the experiment goes, the less stable the terminal feels
    const unease = 0.002 + world.stats.maxGen * 0.0003 + world.stareFraction * 0.04;
    if (pop > 0 && Math.random() < unease) this.glitch(80 + Math.random() * 120);
  },

  // [8.1] [8.2] [8.3] stress, fights, hunger warning, space and capacity
  refreshColonyState(world) {
    const E = this.el, F = world.famine, pop = world.creatures.length;
    let stressed = 0;
    for (const c of world.creatures) if (c.stress > CONFIG.STRESS_BLOCKS_REPRO) stressed++;
    E.stressed.textContent = stressed;
    E.stressed.className = stressed ? 'cyan' : '';
    E.fights.textContent = world.stats.fights;

    // [8.2] hunger meter + banner over the dish
    E.hungerBar.style.width = `${pop ? (F.hungry / pop) * 100 : 0}%`;
    E.hungerNum.textContent = `${F.hungry}/${pop}`;
    E.hungerNum.className = F.level === 2 ? 'red' : F.level === 1 ? 'amber' : '';
    if (F.level && pop) {
      const msg = F.level === 2
        ? `⚠ STARVING — ${F.starving} of ${pop} are losing health · FOOD IN DISH ${world.foods.length} · [2] FOOD  [3] PLANT`
        : pop === 1
          ? '⚠ YOUR SPECIMEN IS HUNGRY · [2] FOOD'
          : `⚠ COLONY HUNGRY — ${F.hungry} of ${pop} need food · FOOD IN DISH ${world.foods.length} · [2] FOOD  [3] PLANT`;
      E.alert.textContent = msg;
      E.alert.className = `show lvl${F.level}`;
    } else E.alert.className = '';

    // [8.3] reachable space and how many it can hold
    E.space.textContent = `${Math.round(world.spaceFrac * 100)}%${world.occupiedAreas > 1 ? ` ·${world.occupiedAreas}` : ''}`;
    E.capacity.textContent = `${pop}/${world.capacity}`;
    E.capacity.className = world.dishFull ? 'red' : pop > world.capacity * 0.85 ? 'amber' : '';
  },

  refreshTraits(world) {
    const now = world.traitMeans();
    const snaps = world.traitSnapshots;
    const past = snaps.length > 6 ? snaps[snaps.length - 7] : snaps[0];
    for (const k in this.traitEls) {
      const el = this.traitEls[k];
      const v = now[k];
      if (!world.creatures.length) { el.bar.style.width = '0%'; el.v.textContent = '—'; el.t.textContent = ''; continue; }
      if (k === 'trust') {
        const pct = Math.abs(v) * 50;
        el.bar.style.left = v >= 0 ? '50%' : `${50 - pct}%`;
        el.bar.style.width = `${pct}%`;
        el.v.textContent = (v >= 0 ? '+' : '') + v.toFixed(2);
      } else {
        el.bar.style.width = `${v * 100}%`;
        el.v.textContent = v.toFixed(2);
      }
      const diff = past ? v - past[k] : 0;
      el.t.textContent = diff > 0.015 ? '▲' : diff < -0.015 ? '▼' : '';
      el.t.className = 't ' + (diff > 0 ? 'up' : 'down');
    }
  },

  glyphImg(i) { return `<img class="glyph" src="${this.glyphURLs[i]}" alt="symbol ${i}">`; },

  refreshLanguage(world) {
    const S = world.stats, L = world.language;
    this.el.sent.textContent = S.signals;
    const heard = S.understood + S.unknown;
    this.el.understood.textContent = heard ? `${Math.round((S.understood / heard) * 100)}%` : '—';
    this.el.dialects.textContent = world.creatures.length ? L.dialects : 0;
    this.el.agree.textContent = world.creatures.length ? `${Math.round(L.agreement * 100)}%` : '—';
    let html = '';
    for (const m of MEANINGS) {
      const words = (L.words[m] || []).slice(0, 3);
      html += `<div class="lex-row"><span>${m}</span><span class="lex-words">${words.map((w, i) =>
        `<span class="word ${i === 0 ? 'top' : ''}">${this.glyphImg(w.symbol)}<small>${Math.round(w.share * 100)}%</small></span>`).join('')}</span></div>`;
    }
    html += `<div class="lex-note">Meanings are what the code intends. The symbols are theirs.</div>`;
    this.el.lexicon.innerHTML = html;
  },

  refreshInspector(world) {
    const c = world.selected;
    const living = world.creatures.filter((k) => k.alive).sort((p, q) => p.id - q.id);
    const idx = c ? living.indexOf(c) : -1;
    this.el.selCount.textContent = living.length ? `${idx >= 0 ? idx + 1 : '–'}/${living.length}` : '0/0';
    if (!c) {
      this.el.inspect.innerHTML = '<p class="dim">No specimen selected.<br>[←] [→] step through every creature,<br>or right-click / [1] OBSERVE + click one.</p>';
      return;
    }
    if (!c.portraitURL) c.portraitURL = Sprites.portrait(c.sprite);
    const g = c.g;
    const bar = (v, cls = '') => `<span class="bar ${cls}"><i style="width:${U.clamp(v, 0, 1) * 100}%"></i></span>`;
    const row = (label, v, cls, tip) => `<div class="mini" data-tip="${tip || label} ${v.toFixed(2)}"><span>${label}</span>${bar(v, cls)}</div>`;
    const SHORT = { curiosity: 'CURIOUS', sociability: 'SOCIAL', fear: 'FEAR', aggression: 'AGGRESS', speed: 'SPEED', affinity: 'ATTRACT', sense: 'PERCEPT', fertility: 'FERTILE' };
    const ageS = Math.floor(c.age / 60);
    const status = c.alive
      ? `NOW: ${STATE_LABEL[c.state]} · ${c.mood}`
      : `<span class="red">DECEASED — ${c.causeOfDeath}</span>`;
    const trustPct = Math.abs(c.trust) * 50;
    const lex = MEANINGS.map((m) => `<span>${m.slice(0, 4)} ${this.glyphImg(c.lexicon[m])}</span>`).join('');
    const h = c.habit;
    // [8.1] a stressed creature says so (and for how long it can't bud)
    const stressSecs = Math.ceil((c.stress - CONFIG.STRESS_BLOCKS_REPRO) / (CONFIG.STRESS_DECAY * (c.shelter ? 3 : 1)) / 60);
    const stressLine = c.alive && c.stress > CONFIG.STRESS_BLOCKS_REPRO
      ? `<div class="meta cyan">STRESSED — CAN'T BUD FOR ~${stressSecs}s</div>` : '';
    // [8.4] what it has lived through (this is what tints its body)
    const looks = `
      <div class="sub" data-tip="Its colour = its hue gene, pulled part of the way toward its environment: berries → pink, pellets from your hand → gold, sleeping in your terminals → screen-green. Children start with part of their parent's record.">LIVED <small class="dim">(shifts its colour)</small></div>
      <div class="grid2">
        ${row('BERRIES', c.diet.berry, 'pink', 'Share of recent meals that were berries —')}${row('HAND-FED', c.diet.hand, 'amber', 'Share of recent meals from your hand —')}
        ${row('TERMINAL', c.sleepTerm, 'green', 'How much of its sleep is spent in your terminals —')}${row('STRESS', c.stress, 'cyan', 'Stress from being caught (no budding while it lasts) —')}
      </div>
      <div class="meta">MEALS ${c.meals}${c.trust < CONFIG.DISTRUST_AVOID ? ' · <span class="red">REFUSES YOUR FOOD</span>' : ''}</div>`;
    this.el.inspect.innerHTML = `
      <img class="portrait" src="${c.portraitURL}" alt="">
      <div class="name">${c.name} <span class="red">#${U.pad(c.id)}</span></div>
      <div class="meta">GEN ${c.gen} · AGE ${Math.floor(ageS / 60)}:${U.pad(ageS % 60, 2)} · ${c.parentId ? 'CHILD OF #' + U.pad(c.parentId) : 'FOUNDER'} · ${c.children} OFFSPRING</div>
      <div class="meta">${status}</div>${stressLine}
      <div class="sub">NEEDS</div>
      <div class="grid2">
        ${row('HUNGER', c.hunger, 'amber')}${row('ENERGY', c.energy, 'cyan')}
        ${row('HEALTH', c.health, 'green')}${row('FEAR', c.fear, 'red', 'FEAR right now (not the gene)')}
      </div>
      <div class="sub">GENES</div>
      <div class="grid2">${TRAIT_DISPLAY.map(([k, label]) => row(SHORT[k], g[k], k === 'fear' || k === 'aggression' ? 'red' : '', `${label} gene —`)).join('')}</div>
      <div class="sub">LEARNED</div>
      <div class="row" data-tip="${TRAIT_TIPS.trust}"><span>TRUST</span><span class="bar green"><i style="left:${c.trust >= 0 ? 50 : 50 - trustPct}%;width:${trustPct}%"></i><b class="mark" style="left:50%"></b></span><span>${(c.trust >= 0 ? '+' : '') + c.trust.toFixed(2)}</span></div>
      <div class="usedto">USED TO:</div>
      <div class="grid2">
        ${row('YOU', h.cursor, 'cyan', 'Used to your cursor —')}${row('DEATH', h.death, 'cyan', 'Used to seeing others die —')}
        ${row('ALARMS', h.alarm, 'cyan', 'Used to danger calls (cry-wolf effect) —')}${row('SHOCKS', h.shock, 'cyan', 'Used to your STARTLE shock-waves —')}
      </div>
      ${looks}
      <div class="lexline">${lex}</div>
      <div class="meta">HOME ${c.memory.home ? 'KNOWN' : '—'} · WORDS COPIED ${c.wordsLearned} · GROUP ${c.groupSize}</div>`;
  },

  drawGraph(world) {
    const cv = this.el.graph, ctx = cv.getContext('2d');
    const W = cv.width, H = cv.height;
    ctx.fillStyle = '#050505';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#151515';
    for (let y = 0; y < H; y += 10) ctx.fillRect(0, y, W, 1);
    const hist = world.history;
    if (hist.length < 2) return;
    const n = Math.min(W, hist.length);
    const sample = (i) => hist[Math.floor((i / (n - 1)) * (hist.length - 1))];
    let maxV = 10;
    for (const h of hist) maxV = Math.max(maxV, h.pop, h.food);
    const plot = (key, color, scale) => {
      ctx.fillStyle = color;
      let prev = null;
      for (let i = 0; i < n; i++) {
        const x = Math.floor((i / (n - 1)) * (W - 1));
        const y = H - 1 - Math.round(scale(sample(i)[key]) * (H - 2));
        if (prev !== null) {
          const y0 = Math.min(prev, y), y1 = Math.max(prev, y);
          ctx.fillRect(x, y0, 1, Math.max(1, y1 - y0));
        } else ctx.fillRect(x, y, 1, 1);
        prev = y;
      }
    };
    plot('food', '#7a5f1f', (v) => v / maxV);
    // [fear graph] fear moved to its own graph below (drawFearGraph): plotted here on the pop/food
    // panel with a fixed 0–1 scale it was a flat line that hid any evolution
    plot('pop', PAL.white, (v) => v / maxV);
  },

  // [fear graph] Fear has two meanings in PETRI, so it gets two scales:
  //   top band    = the inherited FEAR GENE (colony mean). The axis zooms to the data (never tighter
  //                 than ±0.05) so evolution over generations is visible; dashed line = the founder.
  //   bottom band = FELT fear right now, 0–100% (peak per 2-second sample), so panic shows as spikes.
  drawFearGraph(world) {
    const cv = this.el.fearGraph, ctx = cv.getContext('2d');
    const W = cv.width, H = cv.height;
    const TOP = 21, GAP = 1, BOT = H - TOP - GAP;              // band heights (px)
    ctx.fillStyle = '#050505';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#1c1c1c';
    ctx.fillRect(0, TOP, W, GAP);
    const hist = world.history;
    const founder = world.stats.founder ? world.stats.founder.fear : 0.45;
    if (hist.length < 2) { this.el.fearLegend.innerHTML = 'FEAR <span class="sw red"></span>GENE <span class="sw pink"></span>FELT'; this.el.fearHi.textContent = this.el.fearLo.textContent = ''; return; }
    const n = Math.min(W, hist.length);
    const sample = (i) => hist[Math.floor((i / (n - 1)) * (hist.length - 1))];
    // zoomed gene axis that always includes the founder's value
    let lo = founder, hi = founder;
    for (const h of hist) if (h.pop) { lo = Math.min(lo, h.fear); hi = Math.max(hi, h.fear); }
    const mid = (lo + hi) / 2, half = Math.max(0.05, (hi - lo) / 2 + 0.015);
    lo = Math.max(0, mid - half); hi = Math.min(1, mid + half);
    const gy = (v) => TOP - 2 - Math.round(((v - lo) / (hi - lo || 1)) * (TOP - 4));
    // founder baseline (dashed)
    ctx.fillStyle = '#5a5a5a';
    for (let x = 0; x < W; x += 4) ctx.fillRect(x, gy(founder), 2, 1);
    // felt fear: bars from the bottom of the lower band
    ctx.fillStyle = 'rgba(255,122,168,0.75)';
    for (let i = 0; i < n; i++) {
      const h = sample(i);
      const v = U.clamp(h.felt || 0, 0, 1);
      const bh = Math.round(v * BOT);
      if (bh > 0) ctx.fillRect(Math.floor((i / (n - 1)) * (W - 1)), H - bh, 1, bh);
    }
    // gene line (skipped while the dish is empty)
    ctx.fillStyle = PAL.red;
    let prev = null;
    for (let i = 0; i < n; i++) {
      const h = sample(i);
      if (!h.pop) { prev = null; continue; }
      const x = Math.floor((i / (n - 1)) * (W - 1)), y = gy(h.fear);
      if (prev !== null) ctx.fillRect(x, Math.min(prev, y), 1, Math.max(1, Math.abs(y - prev)));
      else ctx.fillRect(x, y, 1, 1);
      prev = y;
    }
    // legend with the actual numbers (the zoomed axis would be misleading without them)
    const last = hist[hist.length - 1];
    const now = world.creatures.length ? world.traitMeans().fear : last.fear;
    const d = now - founder;
    const arrow = d > 0.015 ? '<span class="up">▲</span>' : d < -0.015 ? '<span class="down">▼</span>' : '';
    let felt = 0;
    for (const c of world.creatures) felt += c.fear;
    felt = world.creatures.length ? felt / world.creatures.length : 0;
    this.el.fearLegend.innerHTML =
      `FEAR <span class="sw red"></span>GENE ${now.toFixed(2)}${arrow}<small>WAS ${founder.toFixed(2)}</small> <span class="sw pink"></span>FELT ${Math.round(felt * 100)}%`;
    this.el.fearHi.textContent = hi.toFixed(2);           // the zoomed axis, labelled
    this.el.fearLo.textContent = lo.toFixed(2);
  },

  // event log
  log(msg, kind, time) {
    const p = document.createElement('p');
    p.className = kind || '';
    const html = msg.replace(/\{g:(\d+)\}/g, (_, n) => this.glyphImg(+n));
    p.innerHTML = `<span class="t">${time}</span>${html}`;
    this.el.log.prepend(p);
    while (this.el.log.children.length > 120) this.el.log.lastChild.remove();
  },

  // overlays
  _open(html) {
    this.el.overlay.onclick = null;
    this.el.overlay.innerHTML = `<div class="box">${html}</div>`;
    this.el.overlay.classList.add('show');
    this.overlayOpen = true;
  },

  hideOverlay() {
    this.el.overlay.classList.remove('show');
    this.overlayOpen = false;
    clearTimeout(this._typeTimer);
  },

  showBoot(saveInfo) {
    const resume = saveInfo
      ? `<button id="btn-resume">RESUME SAVED DISH · POP ${saveInfo.pop} · GEN ${saveInfo.gen}</button>` : '';
    this._open(`
      <h1>PETRI</h1>
      <div class="body">
        <pre id="boot-text"></pre>
        <div class="btns"><button id="btn-new">NEW DISH</button>${resume}</div>
        <div class="cta">CLICK TO BEGIN</div>
      </div>`);
    document.getElementById('btn-new').onclick = (e) => { e.stopPropagation(); startGame(false); };
    if (saveInfo) document.getElementById('btn-resume').onclick = (e) => { e.stopPropagation(); startGame(true); };
    this.el.overlay.onclick = () => startGame(false);           // "click to begin" anywhere
    const lines = [
      'PETRI v0.6 — AN ARTIFICIAL LIFE EXPERIMENT',
      '',
      '> preparing culture medium ........... OK',
      `> calibrating dish (r = ${this.world.dish.r}px) ...... OK`,
      '> seeding specimen 0001 .............. OK',
      '> 1 LIFEFORM DETECTED.',
      '> IT IS HUNGRY.',
      '',
      'You do not control the creature.',
      'You control its world.',
      '',
      '[2] FOOD to feed it · [1] OBSERVE to watch · [H] help',
    ];
    const pre = document.getElementById('boot-text');
    let i = 0;
    const type = () => {
      if (i >= lines.length || !this.overlayOpen) return;
      pre.textContent += lines[i++] + '\n';
      this._typeTimer = setTimeout(type, i < 3 ? 220 : 160);
    };
    type();
  },

  showHelp() {
    this._open(`
      <h1>HOW TO CARE FOR THEM</h1>
      <div class="body">
        <div class="keys">
          <span>1 – 7</span><span>Tools: observe, food, plant, rock, shelter, startle, erase</span>
          <span>CLICK / DRAG</span><span>Use the tool inside the dish (◆ = supply cost)</span>
          <span>RIGHT-CLICK</span><span>Inspect a creature with any tool</span>
          <span>← / →</span><span>Spectate: step through every specimen (works while paused)</span>
          <span>SPACE</span><span>Pause / play</span>
          <span>+ / −</span><span>Simulation speed (1× 2× 4× 8×)</span>
          <span>V</span><span>Cycle lenses (or click them at the top)</span>
          <span>G</span><span>Debug view: velocities, senses, nest heat</span>
          <span>M</span><span>Sound on/off</span>
          <span>S / L</span><span>Save / load the dish (browser storage)</span>
          <span>X</span><span>Unlimited supply (sandbox)</span>
          <span>TAB</span><span>Hide the interface</span>
        </div>
        <p class="dim">You never control a creature. Everything you do changes the world they evolve in.
        They have never seen your cursor before — the first time is a shock, but if you stay calm they
        get used to you. Stay away for generations and you become a stranger again.
        Chase them and the fearful survive. Feed them under a still cursor and the curious thrive.
        Hover anything in the interface for an explanation.</p>
        <p class="dim">Fearful creatures that are already running can slip out from under the cursor; the ones you do catch are too stressed to bud for a while, so chasing breeds a more fearful colony.
        Scattered food is shared peacefully; fights break out only when food is scarce. A banner warns you when the
        colony goes hungry. Rocks can wall off space, and each area only holds so many. Their colour comes from their
        genes and their environment: what they eat and where they sleep.</p>
        <div class="btns"><button id="btn-close">BACK TO THE DISH</button></div>
      </div>`);
    document.getElementById('btn-close').onclick = () => this.hideOverlay();
  },

  showExtinct(world) {
    const S = world.stats;
    const causes = Object.entries(S.causes).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(' · ');
    this._open(`
      <h1>SPECIMEN LINE TERMINATED</h1>
      <div class="body">
        <pre>The colony is extinct.

GENERATIONS ....... ${S.maxGen}
PEAK POPULATION ... ${S.peak}
BORN / DIED ....... ${S.born} / ${S.died}
SIGNALS SENT ...... ${S.signals}
DAYS SURVIVED ..... ${world.day}
CAUSES ............ ${causes || '—'}</pre>
        <div class="btns"><button id="btn-new">NEW DISH</button><button id="btn-load">LOAD SAVE</button><button id="btn-stay">KEEP LOOKING</button></div>
      </div>`);
    document.getElementById('btn-new').onclick = () => startGame(false);
    document.getElementById('btn-load').onclick = () => startGame(true);
    document.getElementById('btn-stay').onclick = () => { world.extinctAcknowledged = true; this.hideOverlay(); };
  },
};
