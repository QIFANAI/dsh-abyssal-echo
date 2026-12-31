/* =====================================================================
   ABYSSAL ECHO v4 · COMMAND INTERFACE
   DOM HUD, camera/selection logic, 2D light overlay, waterfall, timeline.
   ===================================================================== */
(function () {
  'use strict';
  const D = window.EchoData;
  const { AGENTS, AGENT_IDS, SUB_IDS, FAM, FAM_KEYS, TOOL_FAM, TASK_DEFS, TASK_SHORT, DELIVERABLES, EV, CALLS, CALL_BY_ID,
    BEATS, WORLD, VIEW_BASE, CAM_PRESETS, sim, DURATION,
    pad2, clamp, lerp, easeOut, easeInOut, smooth, frac, hash, fmtInt, fmtK, fmtClock, fmtEventTime, rgba, mixRgb, hexToRgb, escapeHtml,
    pressureAt, compactionEnv, agentWorld, agentWorldAt, whaleMotion, taskWorld, taskBase, ANCHOR_SPEC, agentPhase, currentPhase, energyOf } = D;
  const $ = s => document.querySelector(s);
  const $$ = s => Array.from(document.querySelectorAll(s));
  const TAU = Math.PI * 2;
  let stage = null;
  let FX = { cv: null, ctx: null, W: 0, H: 0, dpr: 0 };
  let WF = { cv: null, ctx: null, W: 0, H: 0, dpr: 0, hits: [] };
  const S = () => D.getState();

  const SVG_GLYPH = {
    kun: '<svg viewBox="0 0 24 24" fill="none"><path d="M12 19C11.4 14.6 8.8 10.6 3.6 7.2c3 3.8 3.8 6.4 3.6 8.8 2.3-1 4.1.3 4.8 3z" fill="currentColor"/><path d="M12 19c.6-4.4 3.2-8.4 8.4-11.8-3 3.8-3.8 6.4-3.6 8.8-2.3-1-4.1.3-4.8 3z" fill="currentColor" opacity=".72"/><circle cx="12" cy="7" r="1.5" fill="currentColor" opacity=".8"/></svg>',
    surveyor: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="6.5"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg>',
    architect: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M12 3l7 4v10l-7 4-7-4V7z"/><path d="M12 3v18M5 7l14 10M19 7L5 17" opacity=".5"/></svg>',
    builder: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M12 2.8l7.6 4.4v9.6L12 21.2l-7.6-4.4V7.2z"/><circle cx="12" cy="12" r="3"/></svg>',
    auditor: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M3 13c2.5 0 2.5-4 5-4s2.5 6 5 6 2.5-6 5-6 2.5 4 4 4"/><path d="M4 18h16" opacity=".45"/></svg>',
    scribe: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M5 4h11l3 3v13H5z"/><path d="M8 9h8M8 12.5h8M8 16h5"/></svg>',
  };
  const STATE_CN = { pending: '待命', in_progress: '进行中', completed: '已完成' };
  const TOOL_CN = { read:'读取', grep:'检查', glob:'扫描', bash:'执行', pwsh:'执行', write:'写入', edit:'编辑', web_search:'检索', web_fetch:'检索', team_task:'派单', send_message:'传讯', todo_write:'规划', subagent_spawn:'入列', subagent_fork:'入列', wait_agent:'等待', deliver:'交付', deliverables:'交付' };
  const MODES = {
    sonar: {
      cn: '全景声呐', en: 'SONAR ARRAY', tag: 'SECTOR 07 · HADAL ZONE · 360° LIVE',
      legends: [['', '#5be8ff', '声呐脉冲 = tool/call'], ['', '#5af2c4', '回波 = tool/result'], ['', '#a595ff', '鲸歌 = team/message'], ['', '#ffc06b', '琥珀声障 = approval']],
    },
    chart: {
      cn: '任务海图', en: 'TASK CHART', tag: 'TACTICAL BATHYMETRY · 8 NODES · DEPENDENCY FLOW',
      legends: [['sq', '#5be8ff', '节点 = team/task'], ['dash', '#a595ff', '弧线 = 依赖 / 数据流'], ['', '#ffc06b', '辉光 = 进行中'], ['', '#5af2c4', '完成 = 已交付']],
    },
    formation: {
      cn: '鲸群编队', en: 'POD FORMATION', tag: 'POD V-WING · 6 UNITS · BIOSONAR LINK',
      legends: [['', '#a8ebff', '鲸 = 代理单元'], ['dash', '#5be8ff', '光丝 = 派单 / 归属'], ['', '#ff86ad', '鲸歌 = team/message'], ['', '#ffc06b', '环 = 锁定单元']],
    },
  };
  const CROWN_OFFSETS = [[-1.26, 0.56, 0.30], [-0.43, 0.86, 0.06], [0.43, 0.86, 0.06], [1.26, 0.56, 0.30]];

  const UI = {
    cards: {}, rows: {}, buoys: [], segs: [], tags: {}, nodes: {}, beats: [],
    cache: {}, lastBB: -1, lastJobKey: '', chartSel: null, hoverAgent: null, hoverTask: null, hoverBuoy: -1, hoverHit: null,
    focusCardFor: null, chartCardKey: '', chartCardId: null, chartCardH: 0, tagSize: {}, nodeSize: { w: 168, m: 40, h: 40 },
    tagPos: {}, taskAnchor: {}, buoyHits: [], lastView: null, lastPhaseKey: '', lastPhaseSub: '', lastAlertKey: '', lastAlertClass: '',
    drag: null, pointers: new Map(), pinch: null, dragging: false, wfHover: null, tlDrag: false, coachDone: false, introOpen: false,
    introTimers: [], zen: false, lastSoundApplied: null, lastCamActive: '', cardHeightDirty: true,
  };
  function shortAgentPhase(st, id, t) {
    const ag = st.agents[id], ap = agentPhase(st, id, t);
    if (ap.key === 'tool') { const c = ag.call && CALL_BY_ID[ag.call]; return c ? ('调用 ' + (TOOL_CN[c.tool] || c.tool)) : '调用工具'; }
    return ap.txt;
  }

  function txt(el, s) { if (!el) return; if (el.__t !== s) { el.__t = s; el.textContent = s; } }
  function html(el, s) { if (!el) return; if (el.__h !== s) { el.__h = s; el.innerHTML = s; } }
  function cls(el, s) { if (el && el.__cls !== s) { el.__cls = s; el.className = s; } }
  function cssVar(el, name, val) { if (el && el['__v' + name] !== val) { el['__v' + name] = val; el.style.setProperty(name, val); } }

  /* ============================== SOUND ============================== */
  const Sound = {
    ac: null, master: null, amb: null, on: false,
    ensure() {
      if (this.ac) return;
      try {
        const AC = window.AudioContext || window.webkitAudioContext; this.ac = new AC();
        this.master = this.ac.createGain(); this.master.gain.value = 0.0001; this.master.connect(this.ac.destination);
        // deep-sea ambient drone: 3 detuned oscillators + very soft filtered noise
        const ac = this.ac, bus = ac.createGain(); bus.gain.value = 1; bus.connect(this.master);
        [[42, 'sine', 0.16], [63.4, 'sine', 0.085], [84.7, 'triangle', 0.035]].forEach(([f, type, vol]) => {
          const o = ac.createOscillator(), gg = ac.createGain(); o.type = type; o.frequency.value = f; gg.gain.value = vol; o.connect(gg); gg.connect(bus); o.start();
          const lfo = ac.createOscillator(), lg = ac.createGain(); lfo.frequency.value = 0.045 + Math.random() * 0.03; lg.gain.value = vol * 0.35; lfo.connect(lg); lg.connect(gg.gain); lfo.start();
        });
        const len = ac.sampleRate * 3, buf = ac.createBuffer(1, len, ac.sampleRate), data = buf.getChannelData(0);
        for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * 0.35;
        const ns = ac.createBufferSource(); ns.buffer = buf; ns.loop = true; const nf = ac.createBiquadFilter(); nf.type = 'lowpass'; nf.frequency.value = 190; const ng = ac.createGain(); ng.gain.value = 0.12;
        ns.connect(nf); nf.connect(ng); ng.connect(bus); ns.start();
        this.amb = bus;
      } catch (e) { this.ac = null; }
    },
    tone(freq, dur, type, vol, slideTo, delay) {
      if (!this.ac) return; const ac = this.ac, t0 = ac.currentTime + (delay || 0), o = ac.createOscillator(), g = ac.createGain();
      o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t0);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
      g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t0 + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g); g.connect(this.master); o.start(t0); o.stop(t0 + dur + 0.05);
    },
    noise(dur, vol) {
      if (!this.ac) return; const ac = this.ac, len = Math.floor(ac.sampleRate * dur), buf = ac.createBuffer(1, len, ac.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const s = ac.createBufferSource(); s.buffer = buf; const g = ac.createGain(); g.gain.value = vol; const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 420;
      s.connect(f); f.connect(g); g.connect(this.master); s.start();
    },
    setEnabled(v) {
      this.on = !!v; this.ensure(); if (!this.ac) return;
      if (this.ac.state === 'suspended') this.ac.resume().catch(() => { });
      const t0 = this.ac.currentTime;
      this.master.gain.cancelScheduledValues(t0);
      this.master.gain.setTargetAtTime(v ? 0.22 : 0.0001, t0, v ? 0.5 : 0.18);
    },
    onEvent(e) {
      if (!this.on || !this.ac) return;
      try {
        const F = { READ: 560, EXEC: 370, WRITE: 470, WEB: 720, TEAM: 620, AGENT: 830, OUT: 690 };
        switch (e.type) {
          case 'tool/call': { const f = F[TOOL_FAM[e.tool] || 'EXEC']; this.tone(f, 0.55, 'sine', 0.12, f * 0.72); this.tone(f * 2, 0.28, 'sine', 0.034, f * 1.4, 0.06); break; }
          case 'tool/result': if (e.ok) { this.tone(784, 0.32, 'sine', 0.075, 1175); this.tone(1175, 0.42, 'sine', 0.04, 1568, 0.05); } else { this.tone(142, 0.7, 'sawtooth', 0.10, 62); this.noise(0.5, 0.10); } break;
          case 'spawn': this.tone(196, 0.9, 'sine', 0.085, 540); this.tone(392, 1.1, 'sine', 0.03, 720, 0.12); break;
          case 'message': this.tone(392, 0.45, 'sine', 0.06, 560); this.tone(560, 0.65, 'sine', 0.05, 330, 0.22); break;
          case 'approval/asked': this.tone(740, 0.22, 'triangle', 0.075); this.tone(740, 0.22, 'triangle', 0.06, null, 0.3); break;
          case 'approval/decided': this.tone(e.allow ? 660 : 220, 0.5, 'triangle', 0.07, e.allow ? 990 : 130); break;
          case 'compaction/start': this.tone(86, 2.6, 'sine', 0.16, 44); this.noise(2.6, 0.08); break;
          case 'compaction/end': this.tone(220, 0.9, 'sine', 0.07, 520); break;
          case 'deliverables/presented': [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => this.tone(f, 1.25, 'sine', 0.065, null, i * 0.11)); break;
          case 'turn/start': this.tone(65, 1.0, 'sine', 0.10, 98); this.noise(0.6, 0.04); break;
          case 'turn/end': this.tone(294, 1.0, 'sine', 0.055, 196); break;
          default: break;
        }
      } catch (err) { }
    },
  };

  /* ============================== DOM BUILD ============================== */
  function buildTaskRows() {
    const tl = $('#taskList'); if (!tl) return; tl.innerHTML = ''; UI.rows = {};
    for (const d of TASK_DEFS) {
      const row = document.createElement('button'); row.type = 'button'; row.className = 't-row pending'; row.dataset.task = d.id;
      row.style.setProperty('--oc', AGENTS[d.owner].color);
      row.title = d.id + ' · ' + d.title + ' — 点击在海图中定位';
      row.innerHTML = '<span class="t-id">' + d.id + '</span><span class="t-orb"></span><span class="t-title">' + escapeHtml(d.title) + '</span><span class="t-owner">' + AGENTS[d.owner].cn + '</span>';
      row.addEventListener('click', () => selectTask(d.id));
      row.addEventListener('pointerenter', () => { UI.hoverTask = d.id; if (sim.view === 'chart') { const n = UI.nodes[d.id]; if (n) n.__hoverByRow = true; } });
      row.addEventListener('pointerleave', () => { if (UI.hoverTask === d.id) UI.hoverTask = null; });
      if (d.hidden) row.style.display = 'none';
      tl.appendChild(row); UI.rows[d.id] = row;
    }
  }
  function buildChartNodes() {
    const cl = $('#chartLayer'); if (!cl) return; cl.innerHTML = ''; UI.nodes = {};
    for (const d of TASK_DEFS) {
      const a = AGENTS[d.owner], el = document.createElement('button'); el.type = 'button'; el.className = 'task-node pending'; el.dataset.task = d.id; el.style.setProperty('--oc', a.color);
      el.title = d.id + ' · ' + d.title + ' — 点击查看任务详情';
      el.innerHTML = '<span class="tn-mark">' + d.id + '</span><span class="tn-copy"><b>' + escapeHtml(TASK_SHORT[d.id] || d.short || '') + '</b><em>' + a.cn + ' · 待命</em></span>';
      el.addEventListener('pointerdown', ev => { ev.stopPropagation(); });
      el.addEventListener('pointerenter', () => { UI.hoverTask = d.id; });
      el.addEventListener('pointerleave', () => { if (UI.hoverTask === d.id) UI.hoverTask = null; });
      el.addEventListener('click', ev => { ev.stopPropagation(); hideCoach(); selectTask(d.id); });
      if (d.hidden) { el.classList.add('offscreen'); el.style.display = 'none'; }
      cl.appendChild(el);
      UI.nodes[d.id] = { el, copyEm: el.querySelector('.tn-copy em') };
    }
    measureUI();
  }
  function buildDOM() {
    // formation cards
    const fl = $('#formationList'); fl.innerHTML = '';
    for (const id of AGENT_IDS) {
      const a = AGENTS[id], el = document.createElement('button'); el.type = 'button';
      el.className = 'a-card' + (id === 'kun' ? ' root' : ''); el.dataset.id = id; el.style.setProperty('--ac', a.color);
      el.title = a.cn + ' ' + a.en + ' · ' + a.roleCn + ' — 点击锁定镜头 / 再次点击解除 · 双击进入编队视角';
      el.innerHTML = '<span class="a-rail"></span><span class="a-glyph">' + SVG_GLYPH[id] + '</span>' +
        '<span class="a-main"><span class="a-line1"><b class="a-cn">' + a.cn + '</b><span class="a-en">' + a.en + '</span><span class="a-role">' + a.role + '</span></span>' +
        '<span class="a-line2"><span class="a-phase"><i></i><b class="ph-txt">未入列</b></span><span class="a-last">' + escapeHtml(a.desc) + '</span></span></span>' +
        '<span class="a-nums"><b class="a-tok">—</b><span class="a-tools">—</span></span><span class="a-bar"><i></i></span>';
      el.addEventListener('click', () => onCardClick(id));
      el.addEventListener('dblclick', ev => { ev.preventDefault(); onCardDblClick(id); });
      el.addEventListener('pointerenter', () => { sim.hoverAgent = id; UI.hoverAgent = id; });
      el.addEventListener('pointerleave', () => { if (sim.hoverAgent === id) sim.hoverAgent = null; if (UI.hoverAgent === id) UI.hoverAgent = null; });
      fl.appendChild(el);
      UI.cards[id] = { el, ph: el.querySelector('.a-phase'), phTxt: el.querySelector('.ph-txt'), last: el.querySelector('.a-last'), tok: el.querySelector('.a-tok'), tools: el.querySelector('.a-tools'), bar: el.querySelector('.a-bar i') };
    }
    // tasks
    buildTaskRows();
    // pressure segments
    const seg = $('#prSegs'); seg.innerHTML = ''; UI.segs = [];
    for (let i = 0; i < 40; i++) { const s = document.createElement('i'); seg.appendChild(s); UI.segs.push(s); }
    // deliverables
    const bl = $('#buoyList'); bl.innerHTML = ''; UI.buoys = [];
    DELIVERABLES.forEach((d, i) => {
      const el = document.createElement('button'); el.type = 'button'; el.className = 'bu-item'; el.title = d.name + ' · ' + d.meta + ' — 点击跳回交付时刻';
      el.innerHTML = '<span class="b-idx">' + pad2(i + 1) + '</span><span class="b-copy"><b class="b-name">' + escapeHtml(d.name) + '</b><span class="b-meta">queued · 等待交付</span></span><i class="b-led"></i>';
      el.addEventListener('click', () => jumpDelivery());
      bl.appendChild(el); UI.buoys.push({ el, meta: el.querySelector('.b-meta'), name: el.querySelector('.b-name') });
    });
    // timeline marks
    const marks = $('#tlMarks'); marks.innerHTML = ''; UI.beats = [];
    BEATS.forEach(b => {
      const m = document.createElement('div'); m.className = 'tl-mark'; m.style.left = (b.t / DURATION * 100) + '%';
      m.innerHTML = '<span>' + b.label + '</span>'; marks.appendChild(m); UI.beats.push(m);
    });
    // tags (stage labels)
    const nl = $('#nodesLayer'); nl.innerHTML = '';
    for (const id of AGENT_IDS) {
      const a = AGENTS[id], el = document.createElement('button'); el.type = 'button'; el.className = 'a-tag hide'; el.dataset.agent = id; el.style.setProperty('--ac', a.color);
      el.title = a.cn + ' ' + a.en + ' · ' + a.roleCn + ' — 点击锁定 / 再次点击解除';
      el.innerHTML = '<span class="at-dot"></span><span class="at-name">' + a.cn + '</span><span class="at-sep">·</span><span class="at-act">未入列</span>';
      el.addEventListener('pointerdown', ev => { ev.stopPropagation(); });
      el.addEventListener('pointerenter', () => { UI.hoverAgent = id; sim.hoverAgent = id; });
      el.addEventListener('pointerleave', () => { if (UI.hoverAgent === id) UI.hoverAgent = null; if (sim.hoverAgent === id) sim.hoverAgent = null; });
      el.addEventListener('click', ev => { ev.stopPropagation(); hideCoach(); toggleFocusAgent(id); });
      el.addEventListener('dblclick', ev => { ev.stopPropagation(); ev.preventDefault(); });
      nl.appendChild(el);
      UI.tags[id] = { el, act: el.querySelector('.at-act'), dot: el.querySelector('.at-dot') };
    }
    // chart nodes
    buildChartNodes();
    // focus / chart card delegation
    $('#focusCard').addEventListener('pointerdown', ev => ev.stopPropagation());
    $('#focusCard').addEventListener('click', ev => { if (ev.target.closest('#focusClose')) { ev.stopPropagation(); clearAllSelections(); } });
    $('#chartCard').addEventListener('pointerdown', ev => ev.stopPropagation());
    $('#chartCard').addEventListener('click', ev => {
      ev.stopPropagation();
      if (ev.target.closest('#ccClose')) { clearChartSelection(); return; }
      if (ev.target.closest('#ccSeek')) { const d = TASK_DEFS.find(x => x.id === UI.chartSel); if (d) seekTo(Math.max(0, d.start - 1.2)); }
    });
    UI.chartCardH = 0;
  }

  function measureUI() {
    for (const id of AGENT_IDS) { const tag = UI.tags[id]; if (!tag) continue; UI.tagSize[id] = { w: tag.el.offsetWidth || 146, h: tag.el.offsetHeight || 30 }; }
    const first = UI.nodes.T1;
    if (first) { UI.nodeSize = { w: first.el.offsetWidth || 168, h: first.el.offsetHeight || 40, m: first.el.querySelector('.tn-mark').offsetWidth || 40 }; }
    UI.chartCardH = 0;
  }

  function legendHTML(view) {
    return (MODES[view].legends || []).map(l => '<div class="lg"><i class="' + l[0] + '" style="--lc:' + l[1] + '"></i>' + l[2] + '</div>').join('');
  }
  function syncViewUI() {
    const v = sim.view, m = MODES[v];
    $('#app').dataset.view = v;
    $$('#views button').forEach(b => b.classList.toggle('on', b.dataset.view === v));
    txt($('#stageMode'), m.cn); txt($('#stageModeEn'), m.en); txt($('#stageTag'), m.tag);
    html($('#stageLegends'), legendHTML(v));
    $('#nodesLayer').classList.toggle('swap', v === 'chart');
    $('#chartLayer').classList.toggle('swap', v !== 'chart');
    refreshCameraDock();
  }
  function refreshCameraDock() {
    const list = CAM_PRESETS[sim.view] || [];
    $('#camPresets').innerHTML = list.map(p => '<button type="button" class="cam-btn cam-preset" data-preset="' + p.id + '" title="' + p.label + ' 机位">' + p.label + '</button>').join('');
    UI.lastCamActive = '';
  }
  function updateCameraDock() {
    if (!stage || !stage.ok) return;
    const info = stage.cameraInfo();
    const active = info.preset && info.preset !== 'focus' ? info.preset : '';
    const key = sim.view + '|' + active + '|' + stage.auto;
    if (UI.lastCamActive !== key) {
      UI.lastCamActive = key;
      $$('#camPresets .cam-preset').forEach(b => b.classList.toggle('on', b.dataset.preset === active));
      $('#camAuto').classList.toggle('on', stage.auto);
    }
    const yaw = ((info.yaw % 360) + 360) % 360, pit = info.pitch;
    const baseD = VIEW_BASE[sim.view].dist, zoom = baseD / Math.max(0.01, info.dist);
    txt($('#camRead'), 'CAM · YAW ' + String(Math.round(yaw)).padStart(3, '0') + '° · PITCH ' + String(Math.round(pit)).padStart(2, '0') + '° · ' + zoom.toFixed(2) + '×');
  }

  /* ============================== ACTIONS ============================== */
  function hideCoach() { if (UI.coachDone) return; UI.coachDone = true; const c = $('#coach'); if (c) c.classList.add('gone'); }
  function clearHoverState() {
    UI.hoverAgent = null; UI.hoverHit = null; UI.hoverBuoy = -1; UI.hoverTask = null;
    if (sim) sim.hoverAgent = null;
    const tip = $('#hoverTip'); if (tip) tip.classList.remove('on');
  }
  function setView(v, opts) {
    if (!MODES[v]) return;
    if (sim.view === v) { syncViewUI(); return; }
    sim.view = v; sim.focus = null; UI.chartSel = null; clearHoverState();
    if (stage && stage.ok) stage.setMode(v);
    $('#app').dataset.view = v;
    syncViewUI();
  }
  function focusAgentById(id) {
    if (!AGENTS[id]) return;
    if (id !== 'kun' && sim.t < AGENTS[id].spawn) return;
    if (sim.view === 'chart') setView('formation');
    UI.chartSel = null; UI.hoverTask = null;
    sim.focus = id;
    if (stage && stage.ok) stage.focusAgent(id);
    clearHoverState();
  }
  function clearFocusOnly(resetCam) {
    sim.focus = null;
    if (stage && stage.ok) { if (resetCam) stage.clearFocus(); else stage.focus = null; }
  }
  function clearChartSelection() {
    UI.chartSel = null;
    if (stage && stage.ok) stage.clearFocus();
  }
  function clearAllSelections() {
    UI.chartSel = null; sim.focus = null; UI.hoverTask = null;
    if (stage && stage.ok) stage.clearFocus();
    clearHoverState();
  }
  function toggleFocusAgent(id) {
    if (sim.focus === id) { clearAllSelections(); return; }
    focusAgentById(id);
  }
  function onCardClick(id) {
    hideCoach();
    if (!AGENTS[id]) return;
    if (sim.t < AGENTS[id].spawn) seekTo(AGENTS[id].spawn + 0.25);
    if (sim.view === 'chart') { setView('formation'); sim.focus = null; focusAgentById(id); return; }
    toggleFocusAgent(id);
  }
  function onCardDblClick(id) {
    hideCoach();
    if (!AGENTS[id]) return;
    if (sim.t < AGENTS[id].spawn) seekTo(AGENTS[id].spawn + 0.25);
    if (sim.view !== 'formation') { setView('formation'); sim.focus = null; }
    focusAgentById(id);
  }
  function selectTask(id) {
    if (!WORLD.task[id]) return;
    hideCoach();
    if (sim.view !== 'chart') setView('chart');
    sim.focus = null; UI.chartSel = id; UI.hoverTask = null;
    if (stage && stage.ok) stage.focusTask(id);
  }
  function applyPresetUI(id) {
    if (!stage || !stage.ok) return;
    const p = (CAM_PRESETS[sim.view] || []).find(x => x.id === id); if (!p) return;
    hideCoach(); clearHoverState();
    UI.chartSel = null;
    let focusId = null;
    if (sim.view === 'formation' && id === 'kun') focusId = 'kun';
    sim.focus = focusId;
    stage.applyPreset(id, focusId);
  }
  function resetAll() {
    sim.focus = null; UI.chartSel = null; UI.hoverTask = null; clearHoverState();
    if (stage && stage.ok) stage.resetCamera();
  }
  function jumpDelivery() { if (D.live) return; seekTo(112.8); }
  function seekTo(t) {
    if (D.live) return sim.t;
    t = clamp(Number(t) || 0, 0, DURATION - 0.001);
    D.resetStateTo(t); sim.t = t;
    UI.lastBB = -1; UI.chartCardKey = ''; UI.lastPhaseKey = ''; UI.lastJobKey = '';
    // Keep timeline scrubbing logical: a locked teammate cannot exist before it joins, and a task cannot be inspected before it is created.
    if (sim.focus && sim.focus !== 'kun' && t < AGENTS[sim.focus].spawn) { sim.focus = null; if (stage && stage.ok) stage.clearFocus(); }
    if (UI.chartSel) { const d = TASK_DEFS.find(x => x.id === UI.chartSel); if (d && t < d.created) { UI.chartSel = null; if (sim.view === 'chart' && stage && stage.ok) stage.clearFocus(); } }
  }
  function togglePlay() {
    if (UI.introOpen) { dismissIntro(true); return; }
    sim.playing = !sim.playing;
  }
  function jumpBeat(dir) {
    if (D.live) return;
    let target = 0;
    const lead = 1.3;
    if (dir > 0) {
      const n = BEATS.find(b => b.t > sim.t + 0.5);
      if (n) { target = Math.max(0, n.t - lead); if (target <= sim.t + 0.25) target = Math.min(DURATION - 0.02, n.t); }
    } else {
      const cand = BEATS.map(b => Math.max(0, b.t - lead)).filter(x => x < sim.t - 0.35);
      target = cand.length ? cand[cand.length - 1] : 0;
    }
    seekTo(target);
  }
  function cycleView() { const vs = ['sonar', 'chart', 'formation']; setView(vs[(vs.indexOf(sim.view) + 1) % 3]); }
  function toggleZen() {
    UI.zen = !UI.zen; $('#app').classList.toggle('zen', UI.zen);
    UI.cardHeightDirty = true;
    setTimeout(() => { if (stage && stage.ok) stage.resize(false); measureUI(); UI.chartCardH = 0; }, 60);
  }

  /* ============================== LABELS & CARDS ============================== */
  function getHudObstacles() {
    const sr = $('#stage').getBoundingClientRect(), out = [];
    const sels = ['#phaseRibbon', '#stageAlert.on', '#stageLegends', '.stage-tl', '#focusCard', '#chartCard', '.cam-dock', '#coach:not(.gone)', '.stage-bl'];
    for (const sel of sels) {
      document.querySelectorAll(sel).forEach(el => {
        if (el.hidden) return;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.05) return;
        const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return;
        out.push({ x1: r.left - sr.left - 7, y1: r.top - sr.top - 7, x2: r.right - sr.left + 7, y2: r.bottom - sr.top + 7 });
      });
    }
    return out;
  }
  function resolveTagOverlaps(arr, W, H, minY, maxY, obstacles) {
    arr.sort((a, b) => b.pri - a.pri);
    const fixBounds = it => { it.x = clamp(it.x, it.w / 2 + 8, W - it.w / 2 - 8); it.y = clamp(it.y, minY + it.h / 2, maxY - it.h / 2); };
    const obs = obstacles || [];
    const pairOverlap = (A, B) => ({ ox: (A.w + B.w) / 2 + 7 - Math.abs(A.x - B.x), oy: (A.h + B.h) / 2 + 4 - Math.abs(A.y - B.y) });
    for (let iter = 0; iter < 14; iter++) {
      let moved = false;
      for (const it of arr) {
        for (const R of obs) {
          const ox = Math.min(it.x + it.w / 2, R.x2) - Math.max(it.x - it.w / 2, R.x1);
          const oy = Math.min(it.y + it.h / 2, R.y2) - Math.max(it.y - it.h / 2, R.y1);
          if (ox > 0.5 && oy > 0.5) {
            moved = true;
            if (ox < oy) { const s = it.x >= (R.x1 + R.x2) / 2 ? 1 : -1; it.x += s * (ox + 1.5); }
            else { const s = it.y >= (R.y1 + R.y2) / 2 ? 1 : -1; it.y += s * (oy + 1.5); }
            fixBounds(it);
          }
        }
      }
      for (let i = 0; i < arr.length; i++) for (let j = i + 1; j < arr.length; j++) {
        const A = arr[i], B = arr[j]; const p = pairOverlap(A, B);
        if (p.ox > 0.5 && p.oy > 0.5) {
          moved = true;
          if (p.ox < p.oy) B.x += (B.x >= A.x ? 1 : -1) * (p.ox + 1); else B.y += (B.y >= A.y ? 1 : -1) * (p.oy + 1);
          fixBounds(B);
        }
      }
      if (!moved) break;
    }
    // absolute guarantee: anything that still cannot find a clean spot fades out instead of stacking.
    const blocked = [];
    for (const it of arr) {
      let bad = false;
      for (const R of obs) {
        const ox = Math.min(it.x + it.w / 2, R.x2) - Math.max(it.x - it.w / 2, R.x1);
        const oy = Math.min(it.y + it.h / 2, R.y2) - Math.max(it.y - it.h / 2, R.y1);
        if (ox > 3 && oy > 3) { bad = true; break; }
      }
      if (!bad) for (const B of blocked) { const p = pairOverlap(it, B); if (p.ox > 3 && p.oy > 3) { bad = true; break; } }
      it.hiddenByCollision = bad; if (bad) blocked.push(it);
    }
    return arr;
  }
  function updateLabels(st, t, ph) {
    if (!stage || !stage.ok) return;
    const view = sim.view, W = stage.W, H = stage.H;
    if (W < 20 || H < 20) return;
    // ---- tags: single-line glass capsules; hidden while a unit is locked (focus card owns that space) ----
    const obstacles = getHudObstacles();
    const tagsHidden = !!sim.focus || view === 'chart';
    if (tagsHidden) {
      for (const id of AGENT_IDS) { const tag = UI.tags[id]; if (tag) cls(tag.el, 'a-tag hide'); delete UI.tagPos[id]; }
    } else if (view === 'sonar') {
      const center = stage.project(whaleMotion(t).center), arr = [];
      const kt = UI.tags.kun; if (kt) { cls(kt.el, 'a-tag hide'); delete UI.tagPos.kun; }
      for (const id of SUB_IDS) {
        const tag = UI.tags[id]; if (!tag) continue;
        if (t < AGENTS[id].spawn) { cls(tag.el, 'a-tag hide'); delete UI.tagPos[id]; continue; }
        const p = stage.project(agentWorldAt(id, t)); if (!p.visible || p.x < -20 || p.x > W + 20 || p.y < -20 || p.y > H + 20) { cls(tag.el, 'a-tag hide'); delete UI.tagPos[id]; continue; }
        const dx = p.x - center.x, dy = p.y - center.y, l = Math.hypot(dx, dy) || 1;
        const ux = l > 8 ? dx / l : 0, uy = l > 8 ? dy / l : -1;
        const sz = UI.tagSize[id] || { w: 146, h: 30 };
        const x = p.x + ux * (sz.w * 0.5 + 26), y = p.y + uy * (sz.h * 0.5 + 20);
        arr.push({ id, x, y, w: sz.w, h: sz.h, ax: p.x, ay: p.y, pri: UI.hoverAgent === id ? 2 : 0 });
      }
      resolveTagOverlaps(arr, W, H, 8, H - 8, obstacles);
      for (const it of arr) {
        const tag = UI.tags[it.id];
        if (it.hiddenByCollision) { cls(tag.el, 'a-tag hide'); delete UI.tagPos[it.id]; continue; }
        UI.tagPos[it.id] = { x: it.x, y: it.y, ax: it.ax, ay: it.ay };
        tag.el.style.transform = 'translate3d(' + Math.round(it.x - it.w / 2) + 'px,' + Math.round(it.y - it.h / 2) + 'px,0)';
        cls(tag.el, 'a-tag' + (UI.hoverAgent === it.id ? ' hover' : ''));
      }
    } else {
      const center = stage.project([0, 0.05, 0]), arr = [];
      for (const id of AGENT_IDS) {
        const tag = UI.tags[id]; if (!tag) continue;
        if (t < AGENTS[id].spawn) { cls(tag.el, 'a-tag hide'); delete UI.tagPos[id]; continue; }
        const fw = WORLD.formation[id], p = stage.project([fw.pos[0], fw.pos[1] + 0.22, fw.pos[2]]);
        if (!p.visible || p.x < -20 || p.x > W + 20 || p.y < -20 || p.y > H + 20) { cls(tag.el, 'a-tag hide'); delete UI.tagPos[id]; continue; }
        const sz = UI.tagSize[id] || { w: 146, h: 30 };
        let ux = 0, uy = -1;
        if (id !== 'kun') { const dx = p.x - center.x, dy = p.y - center.y, l = Math.hypot(dx, dy) || 1; ux = dx / l; uy = dy / l; }
        const x = p.x + ux * (sz.w * 0.36 + 22), y = p.y + uy * (sz.h * 0.5 + 32);
        arr.push({ id, x, y, w: sz.w, h: sz.h, ax: p.x, ay: p.y, pri: UI.hoverAgent === id ? 2 : 0 });
      }
      resolveTagOverlaps(arr, W, H, 8, H - 8, obstacles);
      for (const it of arr) {
        const tag = UI.tags[it.id];
        if (it.hiddenByCollision) { cls(tag.el, 'a-tag hide'); delete UI.tagPos[it.id]; continue; }
        UI.tagPos[it.id] = { x: it.x, y: it.y, ax: it.ax, ay: it.ay };
        tag.el.style.transform = 'translate3d(' + Math.round(it.x - it.w / 2) + 'px,' + Math.round(it.y - it.h / 2) + 'px,0)';
        cls(tag.el, 'a-tag' + (UI.hoverAgent === it.id ? ' hover' : ''));
      }
    }
    // ---- chart nodes ----
    if (view === 'chart') {
      UI.taskAnchor = {};
      const nw = UI.nodeSize.w, mw = UI.nodeSize.m, mh = UI.nodeSize.h;
      for (const d of TASK_DEFS) {
        const node = UI.nodes[d.id]; if (!node) continue;
        const ts = st.tasks[d.id], state = ts ? ts.state : 'pending';
        if (d.hidden || state === 'deleted') { cls(node.el, 'task-node offscreen'); if (node.el.style.display !== 'none') node.el.style.display = 'none'; continue; }
        if (node.el.style.display === 'none') node.el.style.display = '';
        const dkey = d.owner + '|' + (d.title || '');
        if (node.__def !== dkey) { node.__def = dkey; const bb = node.el.querySelector('.tn-copy b'); if (bb) bb.textContent = TASK_SHORT[d.id] || d.short || ''; node.el.title = d.id + ' · ' + d.title + ' — 点击查看任务详情'; node.el.style.setProperty('--oc', AGENTS[d.owner].color); }
        const p = stage.project(taskWorld(d.id));
        const off = !p.visible || p.x < -30 || p.x > W + 30 || p.y < 84 || p.y > H - 36;
        const flip = !off && ((p.x + (nw - mw / 2) > W - 12) || (W < 1000 && (d.id === 'T2' || d.id === 'T3')));
        const sel = UI.chartSel === d.id, hov = UI.hoverTask === d.id;
        const dim = !!(UI.chartSel && !sel && !hov);
        const c = 'task-node ' + (state === 'completed' ? 'done' : state === 'in_progress' ? 'active' : 'pending') + (sel ? ' sel' : '') + (hov ? ' hover' : '') + (dim ? ' dim' : '') + (flip ? ' flip' : '') + (off ? ' offscreen' : '');
        cls(node.el, c);
        if (!off) {
          const left = flip ? p.x - (nw - mw / 2) : p.x - mw / 2, top = p.y - mh / 2;
          node.el.style.transform = 'translate3d(' + Math.round(left) + 'px,' + Math.round(top) + 'px,0)';
          UI.taskAnchor[d.id] = { x: p.x, y: p.y };
        }
        if (node.copyEm) txt(node.copyEm, AGENTS[d.owner].cn + ' · ' + STATE_CN[state] + (ts && ts.rev ? ' · r' + ts.rev : ''));
      }
    } else UI.taskAnchor = {};
    // ---- focus card ----
    const fc = $('#focusCard');
    const wantFocus = sim.focus && sim.view !== 'chart' && AGENTS[sim.focus];
    if (!wantFocus) { fc.hidden = true; UI.focusCardFor = null; }
    else {
      const id = sim.focus, a = AGENTS[id];
      if (UI.focusCardFor !== id) {
        UI.focusCardFor = id; fc.hidden = false; fc.style.setProperty('--ac', a.color);
        fc.innerHTML = '<button type="button" class="fc-close" id="focusClose" title="解除锁定 (Esc)">✕</button>' +
          '<div class="fc-kicker"><span>UNIT LOCKED</span><i>单元锁定</i><em>' + a.role + ' · ' + a.roleCn + '</em></div>' +
          '<div class="fc-head"><span class="fc-icon">' + SVG_GLYPH[id] + '</span><div><b>' + a.cn + '</b><span>' + a.en + '</span></div><em class="fc-state" id="fcState">—</em></div>' +
          '<p>' + escapeHtml(a.desc) + '</p>' +
          '<div class="fc-stats"><div><span>TOKENS</span><b id="fcTok">—</b></div><div><span>TOOLS</span><b id="fcTools">—</b></div><div><span>TASK</span><b id="fcTask">—</b></div></div>' +
          '<div class="fc-last" id="fcLast">—</div>';
        UI.focusCardFor = id;
      }
      const ag = st.agents[id], ap = agentPhase(st, id, t);
      const stEl = $('#fcState'); if (stEl) { txt(stEl, ap.txt); cssVar(stEl, '--pc', ap.color); }
      txt($('#fcTok'), id === 'kun' ? fmtK(ag.tokens) : fmtK(ag.tokens));
      txt($('#fcTools'), String(ag.tools));
      let taskTxt = '—'; for (const d of TASK_DEFS) if (!d.hidden && d.owner === id && st.tasks[d.id] && st.tasks[d.id].state === 'in_progress') { taskTxt = d.id; break; }
      if (taskTxt === '—') for (const d of TASK_DEFS) if (!d.hidden && d.owner === id && st.tasks[d.id] && st.tasks[d.id].state !== 'deleted') taskTxt = d.id;
      txt($('#fcTask'), taskTxt);
      txt($('#fcLast'), (t >= a.spawn ? (ag.lastAct || a.desc) : ('等待入列 · ' + a.desc)));
    }
    // ---- chart card ----
    const cc = $('#chartCard');
    const selDef = UI.chartSel ? TASK_DEFS.find(x => x.id === UI.chartSel) : null;
    const wantChart = sim.view === 'chart' && UI.chartSel && selDef && !selDef.hidden && WORLD.task[UI.chartSel] && UI.taskAnchor[UI.chartSel];
    if (!wantChart) { cc.hidden = true; if (!UI.chartSel) { UI.chartCardKey = ''; UI.chartCardId = null; UI.chartCardH = 0; } }
    else {
      const d = selDef, ts = st.tasks[d.id], state = ts ? ts.state : 'pending', rev = ts ? ts.rev : 0, isLive = !!D.live;
      const key = d.id + '|' + state + '|' + rev + '|' + d.title + '|' + d.owner + '|' + d.desc;
      if (UI.chartCardKey !== key) {
        UI.chartCardKey = key; UI.chartCardId = d.id; cc.hidden = false; cc.style.setProperty('--oc', AGENTS[d.owner].color);
        cc.innerHTML = '<button type="button" class="cc-close" id="ccClose" title="关闭 (Esc)">✕</button>' +
          '<div class="cc-top"><span class="cc-id">' + d.id + '</span><span class="cc-state ' + (state === 'completed' ? 'done' : state === 'in_progress' ? 'active' : '') + '" id="ccState">' + STATE_CN[state] + '</span><em>' + (isLive ? 'LIVE / TASK · REV ' : 'TEAM / TASK · REV ') + rev + '</em></div>' +
          '<h3>' + escapeHtml(d.title) + '</h3><p>' + escapeHtml(d.desc) + '</p>' +
          '<div class="cc-grid"><div><span>OWNER · 归属</span><b>' + AGENTS[d.owner].cn + ' ' + AGENTS[d.owner].en + '</b></div><div><span>DEPS · 依赖</span><b>' + (d.deps.length ? d.deps.join(' · ') : '无 · 起点') + '</b></div>' +
          '<div><span>' + (isLive ? 'SOURCE · 来源' : 'WINDOW · 时段') + '</span><b>' + (isLive ? 'DSH 实时事件' : fmtClock(d.start) + ' – ' + fmtClock(d.end)) + '</b></div><div><span>REV · 修订</span><b>rev ' + rev + ' · ' + STATE_CN[state] + '</b></div></div>' +
          '<div class="cc-progress"><i id="ccBar"></i></div><div class="cc-foot"><span id="ccNote">—</span>' + (isLive ? '' : '<button type="button" class="cc-seek" id="ccSeek">跳至任务开始 →</button>') + '</div>';
        UI.chartCardH = cc.offsetHeight || 228;
      }
      let prog = 0; if (state === 'completed') prog = 1; else if (state === 'in_progress') prog = isLive ? clamp(0.32 + 0.12 * Math.sin(t * 1.7), 0.12, 0.6) : clamp((t - d.start) / Math.max(0.1, d.end - d.start), 0, 1);
      const bar = $('#ccBar'); if (bar) bar.style.width = (prog * 100).toFixed(1) + '%';
      const note = $('#ccNote');
      if (note) txt(note, isLive ? (state === 'completed' ? ('已完成 · rev ' + rev + ' · 实时同步') : state === 'in_progress' ? ('进行中 · rev ' + rev + ' · 实时同步') : ('待认领 · 依赖 ' + ((d.deps || []).join(' / ') || '—'))) : (state === 'completed' ? ('已完成 · 耗时 ' + Math.max(0.1, d.end - d.start).toFixed(1) + 's') : state === 'in_progress' ? ('进行中 ' + Math.round(prog * 100) + '% · 预计 ' + fmtClock(d.end) + ' 完成') : ('等待依赖 ' + ((d.deps || []).join(' / ') || '—'))));
      const a = UI.taskAnchor[d.id];
      if (a) {
        const cw = cc.offsetWidth || 306, ch = UI.chartCardH || cc.offsetHeight || 228;
        let left = a.x + 48, nL = a.x, nR = a.x;
        const nEl = UI.nodes[d.id] && UI.nodes[d.id].el;
        if (nEl) { const nr = nEl.getBoundingClientRect(), sr = $('#stage').getBoundingClientRect(); nL = nr.left - sr.left; nR = nr.right - sr.left; }
        left = nR + 18; if (left + cw > W - 12) left = nL - cw - 18;
        left = clamp(left, 12, Math.max(12, W - cw - 12));
        const top = clamp(a.y - ch * 0.40, 86, Math.max(86, H - ch - 56));
        cc.style.left = Math.round(left) + 'px'; cc.style.top = Math.round(top) + 'px';
      }
    }
  }
  /* ============================== 2D LIGHT OVERLAY ============================== */
  function quadPt(A, C, B, u) { const a = 1 - u; return { x: a * a * A.x + 2 * a * u * C.x + u * u * B.x, y: a * a * A.y + 2 * a * u * C.y + u * u * B.y }; }
  function drawAim(ctx, x, y, r, rot, rgb, a, lw) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
    for (let k = 0; k < 4; k++) { ctx.beginPath(); ctx.arc(0, 0, r, k * Math.PI / 2 + 0.18, k * Math.PI / 2 + 0.95); ctx.strokeStyle = rgba(rgb, a); ctx.lineWidth = lw; ctx.stroke(); }
    ctx.beginPath(); ctx.moveTo(-r - 5, 0); ctx.lineTo(-r + 4, 0); ctx.moveTo(r - 4, 0); ctx.lineTo(r + 5, 0); ctx.moveTo(0, -r - 5); ctx.lineTo(0, -r + 4); ctx.moveTo(0, r - 4); ctx.lineTo(0, r + 5);
    ctx.strokeStyle = rgba(rgb, a * 0.65); ctx.lineWidth = 1; ctx.stroke(); ctx.restore();
  }
  function pingWorld(c) {
    const f = FAM[c.fam], jitter = (hash(c.idx * 3.7 + 1.3) - 0.5) * 26;
    const ang = (f.bearing + jitter - 90) * Math.PI / 180, k = hash(c.idx * 9.1 + 3.3);
    const R = 2.05 + 0.28 * k;
    return [Math.cos(ang) * R, 0.28 + 0.82 * k, Math.sin(ang) * R];
  }
  function polyPathAt(pts, u) {
    u = clamp(u, 0, 1);
    const x = u * (pts.length - 1), i = Math.min(pts.length - 2, Math.floor(x)), f = x - i;
    const a = pts[i], b = pts[i + 1];
    return { x: lerp(a.x, b.x, f), y: lerp(a.y, b.y, f) };
  }
  function drawGlowDot(ctx, x, y, r, rgb, a) {
    if (a <= 0.012) return;
    const gr = ctx.createRadialGradient(x, y, 0, x, y, r * 3.2);
    gr.addColorStop(0, rgba(mixRgb(rgb, [255, 255, 255], 0.55), Math.min(1, a)));
    gr.addColorStop(0.22, rgba(rgb, 0.85 * a));
    gr.addColorStop(0.55, rgba(rgb, 0.25 * a));
    gr.addColorStop(1, rgba(rgb, 0));
    ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(x, y, r * 3.2, 0, TAU); ctx.fill();
    ctx.fillStyle = rgba([245, 252, 255], Math.min(1, a)); ctx.beginPath(); ctx.arc(x, y, Math.max(1, r * 0.42), 0, TAU); ctx.fill();
  }
  function drawStarGlow(ctx, x, y, r, rgb, a) {
    if (a <= 0.012) return;
    const hw = r * 2.6, gh = ctx.createLinearGradient(x - hw, y, x + hw, y);
    gh.addColorStop(0, rgba(rgb, 0)); gh.addColorStop(0.5, rgba(mixRgb(rgb, [255, 255, 255], 0.6), a)); gh.addColorStop(1, rgba(rgb, 0));
    ctx.fillStyle = gh; ctx.fillRect(x - hw, y - Math.max(0.6, r * 0.06), hw * 2, Math.max(1.2, r * 0.12));
    const gv = ctx.createLinearGradient(x, y - r * 2.0, x, y + r * 2.0);
    gv.addColorStop(0, rgba(rgb, 0)); gv.addColorStop(0.5, rgba(mixRgb(rgb, [255, 255, 255], 0.6), a * 0.85)); gv.addColorStop(1, rgba(rgb, 0));
    ctx.fillStyle = gv; ctx.fillRect(x - Math.max(0.5, r * 0.055), y - r * 2.0, Math.max(1, r * 0.11), r * 4.0);
  }
  /* Luminous flow ribbon: three bloom strokes + travelling beads. The visual language that ties everything to the whale. */
  function drawFlowLine(ctx, pts, rgb, alpha, lw, heads, t, speed, bright) {
    if (!pts || pts.length < 2 || alpha <= 0.012) return;
    const trace = () => { ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y); for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y); };
    trace(); ctx.strokeStyle = rgba(rgb, 0.028 * alpha); ctx.lineWidth = lw * 7; ctx.stroke();
    trace(); ctx.strokeStyle = rgba(rgb, 0.10 * alpha); ctx.lineWidth = lw * 2.6; ctx.stroke();
    const a = pts[0], b = pts[pts.length - 1], lg = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
    lg.addColorStop(0, rgba(rgb, 0.08 * alpha)); lg.addColorStop(0.48, rgba(mixRgb(rgb, [235, 250, 255], 0.42), 0.64 * alpha * bright)); lg.addColorStop(1, rgba(rgb, 0.14 * alpha));
    trace(); ctx.strokeStyle = lg; ctx.lineWidth = lw; ctx.stroke();
    for (let k = 0; k < heads; k++) {
      const u = frac(t * speed + k / heads), pt = polyPathAt(pts, u), env = Math.sin(Math.PI * u);
      if (env < 0.05) continue;
      const tr = polyPathAt(pts, Math.max(0, u - 0.035));
      ctx.beginPath(); ctx.moveTo(tr.x, tr.y); ctx.lineTo(pt.x, pt.y); ctx.strokeStyle = rgba(mixRgb(rgb, [255, 255, 255], 0.35), 0.55 * alpha * env); ctx.lineWidth = lw * 2.2; ctx.stroke();
      drawGlowDot(ctx, pt.x, pt.y, Math.max(1.2, lw * 1.5), rgb, 0.70 * alpha * env * bright);
    }
  }
  /* True perspective ring in the XZ plane, so sigils and halos sit in the 3D world instead of floating like UI glyphs. */
  function drawWorldRing(ctx, center, radius, rgb, alpha, start, span, lw) {
    if (alpha <= 0.012) return;
    const pts = [], N = 44;
    for (let i = 0; i <= N; i++) { const a = start + span * i / N; pts.push(stage.project([center[0] + Math.cos(a) * radius, center[1], center[2] + Math.sin(a) * radius])); }
    ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y); for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.lineCap = 'round';
    ctx.strokeStyle = rgba(rgb, 0.085 * alpha); ctx.lineWidth = lw * 4.6; ctx.stroke();
    ctx.strokeStyle = rgba(rgb, 0.30 * alpha); ctx.lineWidth = lw * 1.8; ctx.stroke();
    ctx.strokeStyle = rgba(mixRgb(rgb, [255, 255, 255], 0.45), 0.80 * alpha); ctx.lineWidth = lw; ctx.stroke();
    drawGlowDot(ctx, pts[N].x, pts[N].y, Math.max(1.2, lw * 1.35), rgb, 0.65 * alpha);
    drawGlowDot(ctx, pts[N - 3].x, pts[N - 3].y, Math.max(0.9, lw * 0.8), rgb, 0.34 * alpha);
  }
  function drawBubbles(ctx, W, H, t, comp, cx, cy) {
    if (comp <= 0.01) return;
    const rad = Math.max(180, W * 0.28);
    const aura = ctx.createRadialGradient(cx, cy, 18, cx, cy, rad);
    aura.addColorStop(0, 'rgba(160,240,255,' + (comp * 0.11).toFixed(3) + ')');
    aura.addColorStop(0.55, 'rgba(80,170,255,' + (comp * 0.04).toFixed(3) + ')');
    aura.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = aura; ctx.beginPath(); ctx.arc(cx, cy, rad, 0, TAU); ctx.fill();
    for (let i = 0; i < 30; i++) {
      const ph = frac(t * 0.30 + hash(i * 7.13 + 2));
      const bx = cx + (hash(i * 1.91 + 3) - 0.5) * W * 0.42 + Math.sin(ph * 5.5 + i) * 18;
      const by = cy + 72 + (hash(i * 2.63 + 4) - 0.5) * H * 0.34 - ph * H * 0.45;
      const r = 1.8 + hash(i * 5.37) * 6.4, a = comp * Math.sin(Math.PI * ph) * 0.86;
      if (a <= 0.015) continue;
      const bg = ctx.createRadialGradient(bx, by, 0, bx, by, r * 2.3);
      bg.addColorStop(0, rgba([185, 246, 255], a * 0.34)); bg.addColorStop(0.5, rgba([100, 200, 255], a * 0.11)); bg.addColorStop(1, rgba([80, 160, 255], 0));
      ctx.fillStyle = bg; ctx.beginPath(); ctx.arc(bx, by, r * 2.3, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(bx, by, r, 0, TAU); ctx.strokeStyle = rgba([190, 246, 255], a); ctx.lineWidth = 1.15; ctx.stroke();
      ctx.fillStyle = rgba([255, 255, 255], a * 0.75); ctx.beginPath(); ctx.arc(bx - r * 0.3, by - r * 0.32, Math.max(0.6, r * 0.16), 0, TAU); ctx.fill();
    }
  }
  function drawTargetPillar(ctx, T, F, rgb, t, idx, env) {
    if (!T.visible || env <= 0.012) return;
    if (F.visible) {
      const lg = ctx.createLinearGradient(T.x, T.y, F.x, F.y);
      lg.addColorStop(0, rgba(rgb, 0.55 * env)); lg.addColorStop(0.5, rgba(rgb, 0.18 * env)); lg.addColorStop(1, rgba(rgb, 0.03 * env));
      ctx.strokeStyle = rgba(rgb, 0.12 * env); ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(T.x, T.y); ctx.lineTo(F.x, F.y); ctx.stroke();
      ctx.strokeStyle = lg; ctx.lineWidth = 1.5; ctx.stroke();
      for (let k = 0; k < 2; k++) {
        const ph = frac(t * 0.8 + k * 0.5 + idx * 0.17), rr = 8 + ph * 28;
        ctx.beginPath(); ctx.ellipse(F.x, F.y, rr, rr * 0.42, 0, 0, TAU); ctx.strokeStyle = rgba(rgb, (1 - ph) * 0.5 * env); ctx.lineWidth = 1.2; ctx.stroke();
      }
    }
    drawAim(ctx, T.x, T.y, 15 + 2.2 * Math.sin(t * 4 + idx), t * 0.9 + idx * 0.6, rgb, 0.82 * env, 1.15);
    drawStarGlow(ctx, T.x, T.y, 8 + 2 * Math.sin(t * 3.2 + idx), rgb, 0.62 * env);
    ctx.beginPath(); ctx.arc(T.x, T.y, 6.5, 0, TAU); ctx.strokeStyle = rgba(rgb, 0.35 * env); ctx.lineWidth = 1; ctx.stroke();
    drawGlowDot(ctx, T.x, T.y, 2.2, rgb, 0.78 * env);
  }
  function drawErrorFlash(ctx, W, H, t) {
    let k = 0; for (const c of CALLS) if (!c.ok && t >= c.t1 && t - c.t1 < 0.95) k = Math.max(k, 1 - (t - c.t1) / 0.95);
    if (k <= 0) return;
    ctx.save(); ctx.globalCompositeOperation = 'source-over';
    const gr = ctx.createRadialGradient(W / 2, H / 2, H * 0.26, W / 2, H / 2, H * 0.84);
    gr.addColorStop(0, 'rgba(255,60,100,0)'); gr.addColorStop(1, 'rgba(255,60,100,' + (0.22 * k).toFixed(3) + ')');
    ctx.fillStyle = gr; ctx.fillRect(0, 0, W, H); ctx.restore();
  }
  function drawFX(t, st, ph) {
    const ctx = FX.ctx; if (!ctx) return;
    const W = FX.W, H = FX.H; ctx.clearRect(0, 0, W, H);
    UI.buoyHits = [];
    if (!stage || !stage.ok) return;
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    if (sim.view === 'sonar') drawSonarFX(ctx, W, H, t, st, ph);
    else if (sim.view === 'chart') drawChartFX(ctx, W, H, t, st, ph);
    else drawFormationFX(ctx, W, H, t, st, ph);
    drawErrorFlash(ctx, W, H, t);
    ctx.restore();
  }

  function drawSonarFX(ctx, W, H, t, st, ph) {
    const wm = whaleMotion(t), WC = wm.center;
    const wc = stage.project(WC);
    /* v6: every route terminates on the whale's real skin — resolved from the same pose matrix the renderer used. */
    const HS = stage.surfaceWorld('sonar', null, 'heart'), RS = stage.surfaceWorld('sonar', null, 'relay');
    const heart = stage.project(HS || WC), relay = stage.project(RS || WC);
    const anchorP = {};
    for (const id of SUB_IDS) anchorP[id] = stage.project(stage.surfaceWorld('sonar', null, id) || WC);
    const comp = compactionEnv(t);
    if (wc.visible) {
      const pulse = 0.5 + 0.5 * Math.sin(t * 0.85), rad = Math.max(170, W * 0.285) * (1 + 0.03 * pulse + 0.08 * comp);
      const gr = ctx.createRadialGradient(wc.x, wc.y, 4, wc.x, wc.y, rad);
      gr.addColorStop(0, 'rgba(68,182,255,' + (0.12 + 0.05 * comp).toFixed(3) + ')');
      gr.addColorStop(0.40, 'rgba(48,128,235,.058)');
      gr.addColorStop(0.72, 'rgba(124,92,255,.036)');
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(wc.x, wc.y, rad, 0, TAU); ctx.fill();
    }
    // dome azimuth ticks — only 8, tiny numerals at cardinals
    const R0 = WORLD.domeRadius * Math.cos(-0.07), yTick = WORLD.floorY + 0.075;
    ctx.font = '7px "Cascadia Mono", Consolas, monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (let deg = 0; deg < 360; deg += 45) {
      const a = deg * Math.PI / 180;
      const p0 = stage.project([Math.sin(a) * R0, yTick, Math.cos(a) * R0]);
      const p1 = stage.project([Math.sin(a) * (R0 + 0.16), yTick, Math.cos(a) * (R0 + 0.16)]);
      if (!p0.visible || !p1.visible) continue;
      ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.strokeStyle = rgba([150, 195, 228], 0.26); ctx.lineWidth = 1; ctx.stroke();
      if (deg % 90 === 0) { const p2 = stage.project([Math.sin(a) * (R0 + 0.31), yTick, Math.cos(a) * (R0 + 0.31)]); if (p2.visible && p2.x > 40 && p2.x < W - 40 && p2.y > 60 && p2.y < H - 60) { ctx.fillStyle = rgba([150, 195, 228], 0.30); ctx.fillText(String(deg).padStart(3, '0') + '°', p2.x, p2.y); } }
    }
    // active tool + approval state
    let latest = null;
    for (const c of CALLS) if (t >= c.t0 && t < c.t1 && (!latest || c.t0 > latest.t0)) latest = c;
    const activeAgent = latest ? latest.agent : null;
    const ap = st.approval; let gate = null;
    if (ap) {
      if (ap.status === 'pending') gate = { rgb: [255, 192, 107], env: 1, pending: true, agent: ap.agent, age: t - ap.t };
      else if (ap.decidedT && t - ap.decidedT < 1.9) gate = { rgb: ap.status === 'allow' ? [90, 242, 196] : [255, 111, 145], env: clamp(1 - (t - ap.decidedT) / 1.9, 0, 1), pending: false, agent: ap.agent, age: t - ap.decidedT };
    }
    /* surface helpers: points are sampled on the whale's skin via (u, th) interpolation */
    const surfPt = (u, th) => { const w = stage.surfaceWorld('sonar', null, { u: u, th: th }); return w ? stage.project(w) : wc; };
    const skinArc = (aId, bId, bulge, N) => {
      const A = ANCHOR_SPEC[aId], B = ANCHOR_SPEC[bId], pts = [];
      for (let i = 0; i <= N; i++) { const f = i / N, u = lerp(A.u, B.u, f), th = lerp(A.th, B.th, f) + Math.sin(Math.PI * f) * bulge; pts.push(surfPt(u, th)); }
      return pts;
    };
    const rippleAt = (x, y, rgb, age, dur, r0, r1, lw) => {
      if (age < 0 || age > dur) return;
      for (let kk = 0; kk < 2; kk++) {
        const p2 = clamp((age / dur) * 1.25 - kk * 0.22, 0, 1); if (p2 <= 0 || p2 >= 1) continue;
        const rr = lerp(r0, r1, easeOut(p2));
        ctx.beginPath(); ctx.ellipse(x, y, rr, rr * 0.58, 0, 0, TAU); ctx.strokeStyle = rgba(rgb, Math.pow(1 - p2, 1.6) * 0.80); ctx.lineWidth = lw * (1 - kk * 0.35); ctx.stroke();
      }
    };
    // --- agents: each teammate is tethered to its own anchor on the whale's flank / spine ---
    for (const id of SUB_IDS) {
      if (t < AGENTS[id].spawn) continue;
      const apos = agentWorldAt(id, t), p = stage.project(apos);
      if (!p.visible || p.x < -30 || p.x > W + 30 || p.y < -30 || p.y > H + 30) continue;
      const rgb = AGENTS[id].rgb, anchor = anchorP[id], phaseA = agentPhase(st, id, t), hov = UI.hoverAgent === id;
      const isActive = activeAgent === id, approving = !!(gate && gate.agent === id && gate.pending), thinking = phaseA.key === 'think';
      const age = t - AGENTS[id].spawn;
      const tCol = approving ? gate.rgb : rgb;
      const focusDim = sim.focus && sim.focus !== id ? 0.42 : 1;
      const tEnv = (approving ? 1 : isActive ? 1 : thinking ? 0.72 : 0.46) * focusDim;
      // persistent skin circuit: anchor → whale relay, alive along the back of the whale
      const arc = skinArc(id, 'relay', 0.08, 10);
      drawFlowLine(ctx, arc, tCol, 0.20 * focusDim, 1.0, 1, t, 0.16, 0.55);
      // tether: whale-skin anchor ↔ teammate node
      const tc = { x: (anchor.x + p.x) / 2 + (p.x < anchor.x ? -18 : 18), y: Math.min(anchor.y, p.y) - 34 - Math.abs(p.x - anchor.x) * 0.035 };
      const tpts = []; for (let i = 0; i <= 22; i++) tpts.push(quadPt(anchor, tc, p, i / 22));
      drawFlowLine(ctx, tpts, tCol, tEnv, 1.05, (isActive || approving) ? 3 : 1, t, isActive ? 0.36 : 0.10, (isActive || approving) ? 1.0 : 0.55);
      // landing blossom on the skin: a tight glow + two or three motes drifting off the anchor
      drawGlowDot(ctx, anchor.x, anchor.y, 2.0, tCol, (isActive || approving) ? 0.9 : 0.52 * focusDim);
      for (let k = 0; k < 3; k++) {
        const a0 = t * (0.5 + k * 0.17) + k * 2.1 + id.length, rr = 5 + k * 2.2 + 2 * Math.sin(t * 1.8 + k);
        drawGlowDot(ctx, anchor.x + Math.cos(a0) * rr, anchor.y + Math.sin(a0 * 1.3) * rr * 0.6 - (k + 1) * 2.2, 1.05, tCol, (isActive || approving ? 0.6 : 0.24) * focusDim);
      }
      if (approving) rippleAt(anchor.x, anchor.y, gate.rgb, ((t - st.approval.t) % 1.2), 1.2, 5, 21, 1.4);
      // spawn: a comet leaves the whale's skin and settles as the new unit
      if (age < 1.25) { const u = easeOut(clamp(age / 0.85, 0, 1)), pt = polyPathAt(tpts, u); drawStarGlow(ctx, pt.x, pt.y, 9, rgb, (1 - u * 0.5) * (1 - age / 1.25)); drawGlowDot(ctx, pt.x, pt.y, 3.6, rgb, 1 - age / 1.25); }
      // leader to the single-line tag
      const tag = UI.tagPos[id];
      if (tag) {
        const lc = { x: (p.x + tag.x) / 2 + (tag.y > p.y ? 10 : -10), y: (p.y + tag.y) / 2 + (tag.x > p.x ? 8 : -8) };
        const ex = p.x + (tag.x - p.x) * 0.72, ey = p.y + (tag.y - p.y) * 0.72;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.quadraticCurveTo(lc.x, lc.y, ex, ey);
        const lg = ctx.createLinearGradient(p.x, p.y, ex, ey); lg.addColorStop(0, rgba(rgb, 0.55)); lg.addColorStop(1, rgba(rgb, 0.06));
        ctx.strokeStyle = lg; ctx.lineWidth = 1; ctx.stroke();
        ctx.fillStyle = rgba(rgb, 0.82); ctx.beginPath(); ctx.arc(ex, ey, 1.7, 0, TAU); ctx.fill();
      }
      // beacon
      const r = hov ? 15 : 11.5;
      const hg = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 2.6); hg.addColorStop(0, rgba(rgb, 0.30)); hg.addColorStop(0.42, rgba(rgb, 0.10)); hg.addColorStop(1, rgba(rgb, 0));
      ctx.fillStyle = hg; ctx.beginPath(); ctx.arc(p.x, p.y, r * 2.6, 0, TAU); ctx.fill();
      for (let k = 0; k < 3; k++) { const a0 = t * (k % 2 ? 0.52 : -0.66) * (isActive ? 1.45 : 1) + k * 2.094; ctx.beginPath(); ctx.arc(p.x, p.y, r, a0, a0 + 1.15); ctx.strokeStyle = rgba(mixRgb(rgb, [255, 255, 255], 0.22), (hov || isActive) ? 0.95 : 0.68); ctx.lineWidth = (hov || isActive) ? 1.7 : 1.2; ctx.stroke(); }
      ctx.fillStyle = rgba(mixRgb(rgb, [255, 255, 255], 0.45), 0.95); ctx.beginPath(); ctx.arc(p.x, p.y, 2.2, 0, TAU); ctx.fill();
      if (isActive || thinking || approving) {
        const pr = r + 5 + 2 * Math.sin(t * 3.1 + id.length);
        ctx.beginPath(); ctx.arc(p.x, p.y, pr, 0, TAU); ctx.strokeStyle = rgba(tCol, 0.24 + 0.18 * Math.sin(t * 3.1 + id.length)); ctx.lineWidth = 1; ctx.stroke();
      }
      if (isActive) drawStarGlow(ctx, p.x, p.y, r * 0.72, rgb, 0.75);
      if (approving) {
        for (let k = 0; k < 2; k++) { ctx.beginPath(); ctx.arc(p.x, p.y, r + 7 + k * 4 + 1.5 * Math.sin(t * 2.5 + k), 0, TAU); ctx.setLineDash(k ? [2, 5] : []); ctx.strokeStyle = rgba(gate.rgb, 0.55 - k * 0.15); ctx.lineWidth = 1.2; ctx.stroke(); }
        ctx.setLineDash([]);
      }
      if (age >= 0 && age < 1.8) {
        const kk = age / 1.8;
        ctx.beginPath(); ctx.arc(p.x, p.y, 12 + 58 * easeOut(kk), 0, TAU); ctx.strokeStyle = rgba(rgb, (1 - kk) * 0.62); ctx.lineWidth = 1.5; ctx.stroke();
        ctx.beginPath(); ctx.arc(p.x, p.y, 7 + 30 * easeOut(kk), 0, TAU); ctx.strokeStyle = rgba(rgb, (1 - kk) * 0.32); ctx.lineWidth = 1; ctx.stroke();
      }
      if (hov) drawStarGlow(ctx, p.x, p.y, r * 0.72, rgb, 0.55);
    }
    // --- authorization sound-barrier: a luminous gate ring around the whale ---
    if (gate) {
      const gateW = [WC[0], WC[1] + 0.24, WC[2]];
      const spans = [[t * 0.35, 1.25], [t * 0.35 + 2.15, 0.9], [t * 0.35 + 4.0, 1.45]];
      const scaleOut = gate.pending ? 1 : 1 + 0.10 * clamp(gate.age / 1.9, 0, 1);
      for (let ring = 0; ring < 2; ring++) {
        const alpha = gate.env * (ring ? 0.36 : 0.86);
        for (const sp of spans) drawWorldRing(ctx, [gateW[0], gateW[1] + ring * 0.06, gateW[2]], (1.95 + ring * 0.17) * scaleOut, gate.rgb, alpha, sp[0] * (ring ? -0.7 : 1) + ring, sp[1], ring ? 1.1 : 1.7);
      }
      for (let k = 0; k < 5; k++) {
        const a = t * (gate.pending ? 0.42 : 0.8) + k * TAU / 5;
        const pt = stage.project([gateW[0] + Math.cos(a) * 1.95 * scaleOut, gateW[1] + 0.03 * Math.sin(t * 2 + k), gateW[2] + Math.sin(a) * 1.95 * scaleOut]);
        if (pt.visible) drawGlowDot(ctx, pt.x, pt.y, 2.2, gate.rgb, gate.env * 0.8);
      }
      if (gate.pending) { const k = (t * 0.55) % 1; drawWorldRing(ctx, gateW, 1.95 + k * 1.0, gate.rgb, (1 - k) * 0.22, t * 0.35, TAU, 1.0); }
    }
    // --- tool calls: teammate → skin anchor → along the back → relay → target; echo returns to the heart ---
    let drawn = 0;
    for (let ci = CALLS.length - 1; ci >= 0 && drawn < 2; ci--) {
      const c = CALLS[ci], age0 = t - c.t0, age1 = t - c.t1;
      if (age0 < -0.05 || age1 > 1.35) continue;
      if (age1 > 0 && age0 > 4.2) continue;
      const isLatest = latest === c, rgb = FAM[c.fam].rgb, active = age1 < 0;
      const env = active ? easeOut(clamp(age0 / 0.32, 0, 1)) : clamp(1 - age1 / 1.35, 0, 1);
      if (env <= 0.012) continue;
      const TW = pingWorld(c), T = stage.project(TW), F = stage.project([TW[0], WORLD.floorY + 0.025, TW[2]]);
      if (!T.visible) continue;
      const byKun = c.agent === 'kun';   // the root agent's own calls are emitted straight from the relay on its back
      const A = byKun ? relay : (anchorP[c.agent] || relay), R = relay;
      const arc = byKun ? null : skinArc(c.agent, 'relay', 0.08, 12);
      const nodeP = byKun ? null : stage.project(agentWorldAt(c.agent, t));
      const tpts = (() => {
        if (!nodeP || !nodeP.visible) return null;
        const tc = { x: (A.x + nodeP.x) / 2 + (nodeP.x < A.x ? -18 : 18), y: Math.min(A.y, nodeP.y) - 34 - Math.abs(nodeP.x - A.x) * 0.035 };
        const arr = []; for (let i = 0; i <= 22; i++) arr.push(quadPt(A, tc, nodeP, i / 22)); return arr;
      })();
      const cB = { x: (R.x + T.x) / 2 + (R.x < T.x ? 10 : -10), y: Math.min(R.y, T.y) - 46 };
      const beam = []; for (let i = 0; i <= 22; i++) beam.push(quadPt(R, cB, T, i / 22));
      if (active) {
        // 1 · dispatch: a bead runs from the teammate node to its anchor on the skin
        if (tpts && age0 < 0.56) {
          const u = 1 - easeOut(clamp(age0 / 0.38, 0, 1)) * 0.98, dp = polyPathAt(tpts, u);
          drawGlowDot(ctx, dp.x, dp.y, 4.0, rgb, 0.95 * env); drawStarGlow(ctx, dp.x, dp.y, 12, rgb, 0.55 * env);
        }
        // 2 · the signal travels along the whale's back to the relay
        if (arc) {
          drawFlowLine(ctx, arc, rgb, env * (isLatest ? 0.95 : 0.55), isLatest ? 1.5 : 1.1, isLatest ? 2 : 1, t, 0.5, isLatest ? 1 : 0.6);
          if (age0 >= 0.30 && age0 < 1.05) {
            const a2 = easeOut(clamp((age0 - 0.30) / 0.34, 0, 1)), bp = polyPathAt(arc, a2 * 0.985);
            const decay = clamp(1 - Math.max(0, age0 - 0.64) / 0.35, 0, 1);
            drawGlowDot(ctx, bp.x, bp.y, 3.2, rgb, decay * env); drawStarGlow(ctx, bp.x, bp.y, 9, rgb, 0.55 * decay * env);
          }
          rippleAt(A.x, A.y, rgb, age0 - 0.38, 0.55, 3.5, 16, 1.3);
        }
        // 3 · relay burst on the back, then the pulse leaves for the target
        const arr = Math.exp(-Math.pow((age0 - 0.64) / 0.10, 2));
        drawGlowDot(ctx, R.x, R.y, 2.4 + 2.2 * arr + 1.0 * Math.sin(t * 5.2), rgb, (0.42 + 0.55 * arr) * env);
        drawStarGlow(ctx, R.x, R.y, 8 + 9 * arr, rgb, (0.32 + 0.25 * arr) * env);
        if (isLatest && age0 >= 0.58) {
          const rk = clamp((age0 - 0.64) / 0.34, 0, 1);
          if (rk > 0 && rk < 1) { ctx.beginPath(); ctx.arc(R.x, R.y, 7 + 22 * easeOut(rk), 0, TAU); ctx.strokeStyle = rgba(rgb, (1 - rk) * 0.62 * env); ctx.lineWidth = 1.4; ctx.stroke(); }
        }
        drawFlowLine(ctx, beam, rgb, env * (isLatest ? 0.95 : 0.5), isLatest ? 1.35 : 1.0, isLatest ? 4 : 2, t, 0.85, isLatest ? 1 : 0.55);
        if (age0 > 0.60) {
          const k = clamp((age0 - 0.60) / Math.max(0.25, c.t1 - c.t0 - 0.6), 0, 1), hp = polyPathAt(beam, Math.min(0.985, easeOut(k)));
          drawGlowDot(ctx, hp.x, hp.y, 4.2, rgb, 0.95 * env); drawStarGlow(ctx, hp.x, hp.y, 13, rgb, 0.55 * env);
        }
        drawTargetPillar(ctx, T, F, rgb, t, c.idx, env * (isLatest ? 1 : 0.62));
      } else {
        const kc = clamp(age1 / 1.35, 0, 1), er = c.ok ? [90, 242, 196] : [255, 111, 145];
        // echo returns from the target to the whale's heart — landing on the skin, never in mid-water
        const cE = { x: (T.x + heart.x) / 2 + (T.x > heart.x ? -10 : 10), y: Math.min(T.y, heart.y) - 44 };
        const ep = []; for (let i = 0; i <= 24; i++) ep.push(quadPt(T, cE, heart, i / 24));
        drawFlowLine(ctx, ep, er, env * 0.92, 1.15, 2, t, 0.6, 1);
        const hu = easeOut(clamp(age1 / 0.62, 0, 1)), arrived = age1 >= 0.62, decay = arrived ? clamp(1 - (age1 - 0.62) / 0.62, 0, 1) : 1;
        if (!arrived) { const hd = polyPathAt(ep, hu * 0.995); drawGlowDot(ctx, hd.x, hd.y, 4.5, er, env); drawStarGlow(ctx, hd.x, hd.y, 14, er, env * 0.58); }
        else {
          rippleAt(heart.x, heart.y, er, age1 - 0.62, 0.52, 4, 22, 1.5);
          rippleAt(heart.x, heart.y, er, age1 - 0.72, 0.58, 3, 15, 1.0);
          drawStarGlow(ctx, heart.x, heart.y, 8 + 7 * decay, er, 0.66 * decay);
          drawGlowDot(ctx, heart.x, heart.y, 2.6, er, 0.95 * decay);
          for (let k = 0; k < 4; k++) { const a0 = k * 1.7 + c.idx, rr = 6 + (1 - decay) * 16 + k * 2; drawGlowDot(ctx, heart.x + Math.cos(a0 + t * 0.6) * rr, heart.y - 4 - Math.sin(age1 * 3 + k) * rr * 0.5, 1.15, er, decay * 0.55); }
        }
        for (let k = 0; k < 2; k++) {
          const ph2 = clamp(kc * 1.25 - k * 0.25, 0, 1); if (ph2 <= 0 || ph2 >= 1) continue;
          const rr = 6 + 50 * easeOut(ph2);
          if (F.visible) { ctx.beginPath(); ctx.ellipse(F.x, F.y, rr, rr * 0.44, 0, 0, TAU); ctx.strokeStyle = rgba(er, (1 - ph2) * 0.68 * env); ctx.lineWidth = 1.6; ctx.stroke(); }
          ctx.beginPath(); ctx.arc(T.x, T.y, rr * 0.42, 0, TAU); ctx.strokeStyle = rgba(er, (1 - ph2) * 0.3 * env); ctx.lineWidth = 1; ctx.stroke();
        }
        if (c.ok) { ctx.beginPath(); ctx.arc(T.x, T.y, 10 + 5 * easeOut(kc), 0, TAU); ctx.strokeStyle = rgba(er, 0.82 * env); ctx.lineWidth = 1.5; ctx.stroke(); }
        else { const s = 8 + 3.5 * Math.sin(kc * Math.PI); ctx.strokeStyle = rgba(er, 0.9 * env); ctx.lineWidth = 2.2; ctx.beginPath(); ctx.moveTo(T.x - s, T.y - s); ctx.lineTo(T.x + s, T.y + s); ctx.moveTo(T.x + s, T.y - s); ctx.lineTo(T.x - s, T.y + s); ctx.stroke(); }
      }
      drawn++;
    }
    // --- messages: short arcs that leave one skin anchor and land on another ---
    let msgsShown = 0;
    for (let mi = st.msgs.length - 1; mi >= 0 && msgsShown < 2; mi--) {
      const m = st.msgs[mi], age = t - m.t; if (age < 0 || age > 1.9 || m.from === 'user' || m.to === 'user') continue;
      const OF = stage.surfaceWorld('sonar', null, m.from === 'kun' ? 'relay' : m.from), TF = stage.surfaceWorld('sonar', null, m.to === 'kun' ? 'relay' : m.to);
      if (!OF || !TF) continue;
      const O = stage.project(OF), T = stage.project(TF); if (!O.visible || !T.visible) continue;
      const env = smooth(0, 0.22, age) * (1 - smooth(1.1, 1.9, age)); if (env <= 0.012) continue;
      const ctrl = { x: (O.x + T.x) / 2 + (O.x < T.x ? -14 : 14), y: Math.min(O.y, T.y) - 30 - Math.abs(T.x - O.x) * 0.04 };
      const rgb = m.from === 'kun' || m.to === 'kun' ? [152, 176, 255] : [255, 134, 173];
      const pts = []; for (let i = 0; i <= 22; i++) pts.push(quadPt(O, ctrl, T, i / 22));
      drawFlowLine(ctx, pts, rgb, env * 0.82, 1.05, 2, t, 0.42, 0.8);
      drawGlowDot(ctx, O.x, O.y, 1.9, rgb, env * 0.7); drawGlowDot(ctx, T.x, T.y, 1.9, rgb, env * 0.7);
      msgsShown++;
    }
    // --- deliverables: four memory pearls leave the whale's flank and rise into a crown around it ---
    const mint = [90, 242, 196];
    const dBase = D.deliveryStart(st);
    for (let i = 0; i < CROWN_OFFSETS.length; i++) {
      if (st.live && !st.deliveredAt) break;
      const start = dBase + i * 0.24, appear = clamp((t - start) / 0.72, 0, 1); if (appear <= 0) continue;
      const e = easeOut(appear), off = CROWN_OFFSETS[i];
      const finalW = [WC[0] + off[0] + Math.sin(t * 0.28 + i * 1.45) * 0.035, WC[1] + off[1] + Math.sin(t * 0.8 + i * 1.2) * 0.025, WC[2] + off[2] + Math.cos(t * 0.26 + i * 0.9) * 0.03];
      const floorW = [finalW[0], WORLD.floorY + 0.035, finalW[2]];
      const curW = [lerp(floorW[0], finalW[0], e), lerp(floorW[1], finalW[1], e) + Math.sin(e * Math.PI) * 0.22, lerp(floorW[2], finalW[2], e)];
      const top = stage.project(curW), base = stage.project(floorW);
      if (!top.visible) continue;
      const hov = UI.hoverBuoy === i;
      const ORIGIN = [{ u: 0.86, th: 0.50 }, { u: 0.80, th: 0.66 }, { u: 0.74, th: 0.82 }, { u: 0.68, th: 0.98 }][i];
      const OS = stage.surfaceWorld('sonar', null, ORIGIN), op = OS ? stage.project(OS) : heart;
      if (appear > 0.35) {
        const tc = { x: (op.x + top.x) / 2 + (i < 2 ? -14 : 14), y: Math.min(op.y, top.y) - 26 };
        const tp = []; for (let k = 0; k <= 16; k++) tp.push(quadPt(op, tc, top, k / 16));
        drawFlowLine(ctx, tp, mint, e * 0.68, 0.9, 1, t, 0.18, 0.85);
        if (appear < 1) { const bp = polyPathAt(tp, easeOut(appear)); drawGlowDot(ctx, bp.x, bp.y, 4, mint, 0.9 * (1 - appear * 0.4)); drawStarGlow(ctx, bp.x, bp.y, 10, mint, 0.5); }
        drawGlowDot(ctx, op.x, op.y, 2.2, mint, 0.8 * e);
      }
      if (base.visible) {
        const lg = ctx.createLinearGradient(base.x, base.y, top.x, top.y); lg.addColorStop(0, rgba(mint, 0.36 * e)); lg.addColorStop(1, rgba(mint, 0.06 * e));
        ctx.strokeStyle = lg; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(base.x, base.y); ctx.lineTo(top.x, top.y); ctx.stroke();
        const er = 13 + 5 * e;
        ctx.beginPath(); ctx.ellipse(base.x, base.y, er, er * 0.4, 0, 0, TAU); ctx.strokeStyle = rgba(mint, 0.34 * e + 0.1 * Math.sin(t * 2 + i)); ctx.lineWidth = 1.2; ctx.stroke();
      }
      const pulse = 0.5 + 0.5 * Math.sin(t * 2.2 + i * 1.3), r = (16 + 3 * pulse + (hov ? 5 : 0)) * e;
      const hg = ctx.createRadialGradient(top.x, top.y, 0, top.x, top.y, r * 2.4);
      hg.addColorStop(0, rgba([210, 255, 245], 0.85 * e)); hg.addColorStop(0.22, rgba(mint, 0.62 * e)); hg.addColorStop(0.55, rgba(mint, 0.16 * e)); hg.addColorStop(1, rgba(mint, 0));
      ctx.fillStyle = hg; ctx.beginPath(); ctx.arc(top.x, top.y, r * 2.4, 0, TAU); ctx.fill();
      for (let k = 0; k < 2; k++) { const a0 = t * (k ? -0.7 : 0.55) + i * 1.3 + k * 2.2; ctx.beginPath(); ctx.arc(top.x, top.y, r * 0.92 + k * 4.5, a0, a0 + 1.25); ctx.strokeStyle = rgba(mixRgb(mint, [255, 255, 255], 0.3), (k ? 0.5 : 0.9) * e); ctx.lineWidth = k ? 1 : 1.5; ctx.stroke(); }
      ctx.beginPath(); ctx.arc(top.x, top.y, 4.6 * e, 0, TAU); ctx.fillStyle = rgba([232, 255, 250], 0.95 * e); ctx.fill();
      ctx.font = '7.5px "Cascadia Mono", Consolas, monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = rgba([200, 255, 242], 0.85 * e); ctx.fillText(pad2(i + 1), top.x, top.y + r + 11);
      const ph2 = frac(t * 0.62 + i * 0.25); ctx.beginPath(); ctx.arc(top.x, top.y, (10 + ph2 * 20) * e, 0, TAU); ctx.strokeStyle = rgba(mint, (1 - ph2) * 0.32 * e); ctx.lineWidth = 1; ctx.stroke();
      UI.buoyHits.push({ x: top.x, y: top.y, r: 27, i });
    }
    // 4/4 completion wave: once the last pearl settles, a mint ripple leaves the whale's heart and body
    {
      const doneT = dBase + 0.85, k = clamp((t - doneT) / 1.7, 0, 1);
      if (k > 0 && k < 1) {
        drawWorldRing(ctx, [WC[0], WC[1] + 0.12, WC[2]], 1.65 + k * 1.35, mint, (1 - k) * 0.55, t * 0.4, TAU, 1.7);
        drawWorldRing(ctx, [WC[0], WC[1] - 0.02, WC[2]], 1.85 + k * 1.15, mint, (1 - k) * 0.32, t * 0.4 + 2.4, 1.4, 1.1);
        if (wc.visible) drawStarGlow(ctx, wc.x, wc.y, 36 * (1 - k * 0.5), mint, (1 - k) * 0.36);
        rippleAt(heart.x, heart.y, mint, t - doneT, 1.5, 6, 48, 1.8);
      }
    }
    // --- compaction: rising rings + luminous bubbles ---
    if (comp > 0.01) {
      const prog = clamp((t - D.COMPACT_FROM) / D.COMPACT_DUR, 0, 1);
      for (let k = 0; k < 3; k++) {
        const phase = clamp(prog * 1.1 + k * 0.26 - 0.08, 0, 1); if (phase <= 0.02 || phase >= 0.98) continue;
        const alpha = comp * (1 - phase) * 0.55, y = WC[1] - 0.06 + phase * 1.95, rad = 0.95 + phase * 1.25;
        drawWorldRing(ctx, [WC[0], y, WC[2]], rad, [160, 235, 255], alpha, t * 0.55 + k * 1.7, 1.55, 1.35);
        drawWorldRing(ctx, [WC[0], y, WC[2]], rad, [160, 235, 255], alpha * 0.7, t * 0.55 + k * 1.7 + 2.6, 1.2, 1.0);
      }
      if (wc.visible) drawBubbles(ctx, W, H, t, comp, wc.x, wc.y);
    }
  }
  function drawChartFX(ctx, W, H, t, st, ph) {
    // pedestals
    for (const d of TASK_DEFS) {
      if (d.hidden) continue;
      const ts = st.tasks[d.id], state = ts ? ts.state : 'deleted', rgb = hexToRgb(AGENTS[d.owner].color), base = taskBase(d.id);
      const pB = stage.project([base[0], WORLD.floorY + 0.025, base[2]]), pA = stage.project(taskWorld(d.id));
      if (!pB.visible || !pA.visible) continue;
      const col = state === 'completed' ? [90, 242, 196] : rgb, alpha = state === 'completed' ? 0.42 : state === 'in_progress' ? 0.65 : 0.24;
      ctx.beginPath(); ctx.ellipse(pB.x, pB.y, 16, 6, 0, 0, TAU); ctx.strokeStyle = rgba(col, alpha * 0.55); ctx.lineWidth = 1.2; ctx.stroke();
      if (state !== 'pending') { ctx.beginPath(); ctx.ellipse(pB.x, pB.y, 9, 3.2, 0, 0, TAU); ctx.strokeStyle = rgba(col, alpha * 0.75); ctx.lineWidth = 1; ctx.stroke(); }
      const lg = ctx.createLinearGradient(pB.x, pB.y, pA.x, pA.y); lg.addColorStop(0, rgba(col, alpha * 0.34)); lg.addColorStop(0.6, rgba(col, alpha * 0.18)); lg.addColorStop(1, rgba(col, alpha * 0.05));
      ctx.strokeStyle = lg; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(pB.x, pB.y); ctx.lineTo(pA.x, pA.y); ctx.stroke();
    }
    // dependency arcs
    let ei = 0;
    for (const d of TASK_DEFS) {
      if (d.hidden) continue;
      const tgt = st.tasks[d.id], tState = tgt ? tgt.state : 'pending';
      for (const dep of d.deps) {
        if (TASK_DEFS.some(x => x.id === dep && x.hidden)) continue;
        ei++;
        const src = st.tasks[dep], sState = src ? src.state : 'pending', A = taskBase(dep), B = taskBase(d.id);
        const dx = B[0] - A[0], dz = B[1] - A[1], len = Math.hypot(dx, dz) || 1;
        const side = (hash(ei * 4.17 + d.id.charCodeAt(1)) - 0.5) * 0.5;
        const mid = [(A[0] + B[0]) / 2 + (-dz / len) * side, WORLD.floorY + 0.55 + len * 0.16, (A[1] + B[1]) / 2 + (dx / len) * side];
        const pts = [];
        for (let i = 0; i <= 28; i++) {
          const u = i / 28, a = (1 - u) * (1 - u), b = 2 * (1 - u) * u, c2 = u * u;
          pts.push(stage.project([a * A[0] + b * mid[0] + c2 * B[0], a * (WORLD.floorY + 0.04) + b * mid[1] + c2 * (WORLD.floorY + 0.04), a * A[1] + b * mid[2] + c2 * B[1]]));
        }
        const col = tState === 'completed' ? [90, 242, 196] : tState === 'in_progress' ? hexToRgb(AGENTS[d.owner].color) : [76, 150, 210];
        let alpha = tState === 'completed' ? 0.44 : tState === 'in_progress' ? 0.72 : 0.25; if (sState === 'pending') alpha *= 0.55;
        ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y); for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
        ctx.strokeStyle = rgba(col, 0.11 * alpha); ctx.lineWidth = 8; ctx.stroke();
        ctx.strokeStyle = rgba(col, 0.30 * alpha); ctx.lineWidth = 3.4; ctx.stroke();
        ctx.strokeStyle = rgba(mixRgb(col, [232, 248, 255], 0.25), alpha); ctx.lineWidth = 1.2; ctx.stroke();
        if (sState !== 'pending' || tState !== 'pending') {
          for (let k = 0; k < 2; k++) {
            const u = frac(t * 0.22 + k * 0.5 + ei * 0.17);
            const idx = Math.min(pts.length - 2, Math.floor(u * 28)), f = u * 28 - idx;
            const x = lerp(pts[idx].x, pts[idx + 1].x, f), y = lerp(pts[idx].y, pts[idx + 1].y, f);
            ctx.fillStyle = rgba(mixRgb(col, [255, 255, 255], 0.5), alpha * (1 - Math.abs(u - 0.5) * 0.35)); ctx.beginPath(); ctx.arc(x, y, 2.1, 0, TAU); ctx.fill();
          }
        }
        const pa = pts[pts.length - 1], pb = pts[pts.length - 4], ang = Math.atan2(pa.y - pb.y, pa.x - pb.x);
        ctx.fillStyle = rgba(col, alpha * 0.82); ctx.beginPath(); ctx.moveTo(pa.x, pa.y); ctx.lineTo(pa.x - Math.cos(ang - 0.45) * 8, pa.y - Math.sin(ang - 0.45) * 8); ctx.lineTo(pa.x - Math.cos(ang + 0.45) * 8, pa.y - Math.sin(ang + 0.45) * 8); ctx.closePath(); ctx.fill();
      }
    }
    // node halos
    for (const d of TASK_DEFS) {
      if (d.hidden) continue;
      const a = UI.taskAnchor[d.id]; if (!a) continue;
      const ts = st.tasks[d.id], state = ts ? ts.state : 'pending', rgb = state === 'completed' ? [90, 242, 196] : hexToRgb(AGENTS[d.owner].color), sel = UI.chartSel === d.id;
      const r = state === 'in_progress' ? 25 + 2.2 * Math.sin(t * 2.8) : 22;
      if (state !== 'pending' || sel) {
        ctx.beginPath();
        for (let k = 0; k < 3; k++) { const a0 = t * (sel ? 0.65 : 0.3) + k * 2.094; ctx.moveTo(a.x + Math.cos(a0) * (r + 5), a.y + Math.sin(a0) * (r + 5)); ctx.arc(a.x, a.y, r + 5, a0, a0 + (sel ? 1.25 : 0.72)); }
        ctx.strokeStyle = rgba(mixRgb(rgb, [255, 255, 255], 0.25), sel ? 0.9 : state === 'in_progress' ? 0.72 : 0.36); ctx.lineWidth = sel ? 1.7 : 1.2; ctx.stroke();
      }
      if (sel) { ctx.beginPath(); ctx.arc(a.x, a.y, r + 12, 0, TAU); ctx.strokeStyle = rgba(rgb, 0.2); ctx.lineWidth = 1; ctx.stroke(); }
    }
  }

  function drawFormationFX(ctx, W, H, t, st, ph) {
    const rootW = WORLD.formation.kun.pos;
    const relay = stage.project(stage.surfaceWorld('formation', 'kun', 'relay') || [rootW[0], rootW[1] + 0.2, rootW[2]]);
    const centerP = stage.project([0, 0.05, 0]);
    const comp = compactionEnv(t);
    /* v6: a thread lands on a real anchor on each whale's skin (and leaves from a real anchor on the root whale). */
    const proj = id => {
      const w = stage.surfaceWorld('formation', id, id);
      if (w) return stage.project(w);
      const f = WORLD.formation[id]; return stage.project([f.pos[0], f.pos[1] + 0.16, f.pos[2]]);
    };
    const nodeP = id => { const f = WORLD.formation[id]; return stage.project([f.pos[0], f.pos[1] + 0.16, f.pos[2]]); };
    let latest = null; for (const c of CALLS) if (t >= c.t0 && t < c.t1 && (!latest || c.t0 > latest.t0)) latest = c;
    // ownership threads: living ribbons flowing from the root whale's skin to each teammate's skin
    for (const id of SUB_IDS) {
      if (t < AGENTS[id].spawn) continue;
      const T = proj(id); if (!T.visible) continue;
      const OW = stage.surfaceWorld('formation', 'kun', id), O = OW ? stage.project(OW) : relay;
      if (!O.visible) continue;
      const fw = WORLD.formation[id], rgb = AGENTS[id].rgb, sel = sim.focus === id, isActive = latest && latest.agent === id;
      const focusedOther = sim.focus && sim.focus !== id, dim = focusedOther ? 0.36 : 1;
      const age = t - AGENTS[id].spawn, appear = clamp(age / 0.85, 0, 1);
      const ctrl = { x: (O.x + T.x) / 2 + (T.x < O.x ? -18 : 18), y: Math.min(O.y, T.y) - 38 - Math.abs(T.x - O.x) * 0.05 };
      const pts = []; for (let i = 0; i <= 18; i++) pts.push(quadPt(O, ctrl, T, i / 18));
      drawFlowLine(ctx, pts, rgb, appear * dim * (sel ? 1 : (isActive ? 0.95 : 0.62)), 1.05, (isActive || sel) ? 3 : 2, t, isActive ? 0.36 : 0.10, (isActive || sel) ? 1 : 0.55);
      // skin blossoms at both ends: thread origin on the root whale, landing on the teammate
      drawGlowDot(ctx, O.x, O.y, 1.9, rgb, appear * dim * 0.62); drawGlowDot(ctx, T.x, T.y, 2.1, rgb, appear * dim * 0.78);
      for (let k = 0; k < 2; k++) {
        const a0 = t * 0.7 + k * 2.2 + id.length, rr = 4 + k * 2;
        drawGlowDot(ctx, T.x + Math.cos(a0) * rr, T.y - 2 + Math.sin(a0) * rr * 0.6, 1.0, rgb, appear * dim * (isActive ? 0.6 : 0.26));
      }
      if (age < 1.35) {
        const u = easeOut(clamp(age / 0.85, 0, 1)), pt = polyPathAt(pts, u);
        drawStarGlow(ctx, pt.x, pt.y, 9, rgb, (1 - u * 0.4) * (1 - age / 1.35)); drawGlowDot(ctx, pt.x, pt.y, 3.4, rgb, 1 - age / 1.35);
      }
      if (age >= 0 && age < 1.8) {
        const kk = age / 1.8, rad = 0.80 * fw.scale + 0.62 * easeOut(kk);
        drawWorldRing(ctx, [fw.pos[0], WORLD.floorY + 0.04, fw.pos[2]], rad, rgb, (1 - kk) * 0.50 * dim, 0, TAU, 1.4);
      }
      const np = nodeP(id);
      if ((isActive || sel) && np.visible) drawAim(ctx, np.x, np.y, 16 + 2 * Math.sin(t * 3.6 + id.length), t * 0.7 + id.length, rgb, sel ? 0.82 : 0.62, 1.15);
    }
    // locked whale: a perspective halo orbits the chosen unit
    if (sim.focus && WORLD.formation[sim.focus]) {
      const fw = WORLD.formation[sim.focus], rgb = sim.focus === 'kun' ? [110, 220, 255] : AGENTS[sim.focus].rgb, R = 1.52 * fw.scale;
      for (let k = 0; k < 2; k++) drawWorldRing(ctx, [fw.pos[0], fw.pos[1] - 0.06 - k * 0.05, fw.pos[2]], R * (1 + k * 0.1), rgb, 0.62 - k * 0.24, t * (0.5 - k * 0.2) + k * 2.1, 1.45, 1.5 + k * 0.3);
    }
    // messages: short arcs between skin anchors, at most two live
    let msgsShown = 0;
    for (let mi = st.msgs.length - 1; mi >= 0 && msgsShown < 2; mi--) {
      const m = st.msgs[mi], age = t - m.t; if (age < 0 || age > 1.9 || m.from === 'user' || m.to === 'user') continue;
      if (!WORLD.formation[m.from] || !WORLD.formation[m.to]) continue;
      const OW = stage.surfaceWorld('formation', m.from, m.from === 'kun' ? 'relay' : m.from), TW = stage.surfaceWorld('formation', m.to, m.to === 'kun' ? 'relay' : m.to);
      if (!OW || !TW) continue;
      const O = stage.project(OW), T = stage.project(TW); if (!O.visible || !T.visible) continue;
      const env = smooth(0, 0.22, age) * (1 - smooth(1.1, 1.9, age)); if (env <= 0.012) continue;
      const ctrl = { x: (O.x + T.x) / 2 + (O.x < T.x ? -14 : 14), y: Math.min(O.y, T.y) - 34 - Math.abs(T.x - O.x) * 0.06 };
      const rgb = m.from === 'kun' || m.to === 'kun' ? [152, 176, 255] : [255, 134, 173];
      const pts = []; for (let i = 0; i <= 22; i++) pts.push(quadPt(O, ctrl, T, i / 22));
      drawFlowLine(ctx, pts, rgb, env * 0.80, 1.05, 2, t, 0.42, 0.8);
      drawGlowDot(ctx, O.x, O.y, 1.9, rgb, env * 0.7); drawGlowDot(ctx, T.x, T.y, 1.9, rgb, env * 0.7);
      msgsShown++;
    }
    // compaction: rings + bubbles rise through the pod
    if (comp > 0.01) {
      const prog = clamp((t - D.COMPACT_FROM) / D.COMPACT_DUR, 0, 1);
      for (let k = 0; k < 3; k++) {
        const phase = clamp(prog * 1.05 + k * 0.25 - 0.06, 0, 1); if (phase <= 0.02 || phase >= 0.98) continue;
        const alpha = comp * (1 - phase) * 0.42, y = WORLD.floorY + 0.08 + phase * 2.0, rad = 0.9 + phase * 1.9;
        drawWorldRing(ctx, [rootW[0], y, rootW[2]], rad, [160, 235, 255], alpha, t * 0.5 + k * 1.7, 1.5, 1.3);
      }
      if (centerP.visible) drawBubbles(ctx, W, H, t, comp, centerP.x, centerP.y);
    }
  }
  /* ============================== WATERFALL ============================== */
  function rr(g, x, y, w, h, r) { r = Math.min(r, w / 2, h / 2); g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
  function fitWaterfall() {
    const wrap = document.querySelector('.wf-wrap'); if (!wrap || !WF.cv) return;
    const w = wrap.clientWidth, h = wrap.clientHeight; if (w < 10 || h < 6) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.6);
    const pw = Math.round(w * dpr), ph = Math.round(h * dpr);
    if (WF.cv.width !== pw || WF.cv.height !== ph) { WF.cv.width = pw; WF.cv.height = ph; WF.W = w; WF.H = h; WF.dpr = dpr; WF.ctx.setTransform(dpr, 0, 0, dpr, 0, 0); }
    else if (WF.W !== w || WF.H !== h) { WF.W = w; WF.H = h; WF.ctx.setTransform(dpr, 0, 0, dpr, 0, 0); }
  }
  function drawWaterfall(t, st) {
    const g = WF.ctx, W = WF.W, H = WF.H; if (!g || W < 20 || H < 10) { WF.hits = []; return; }
    g.clearRect(0, 0, W, H);
    const left = 49, right = 12, top = 13, bottom = 5, rowH = (H - top - bottom) / FAM_KEYS.length, WIN = 24;
    const xOf = tm => left + ((tm - (t - WIN)) / WIN) * (W - left - right);
    g.font = '8px "Cascadia Mono", Consolas, monospace'; g.textBaseline = 'middle';
    // time grid
    for (let k = 0; k <= 4; k++) {
      const tm = t - WIN + k * 6, x = xOf(tm); if (x < left + 1) continue;
      g.beginPath(); g.moveTo(x, top - 3); g.lineTo(x, H - bottom); g.strokeStyle = 'rgba(110,170,210,.075)'; g.lineWidth = 1; g.stroke();
      g.fillStyle = k === 4 ? 'rgba(150,215,245,.62)' : 'rgba(115,150,180,.48)'; g.textAlign = k === 4 ? 'right' : 'center';
      g.fillText(k === 4 ? 'NOW' : '-' + (24 - k * 6) + 's', k === 4 ? Math.min(W - right, x + 14) : x, top - 5);
    }
    // lanes
    FAM_KEYS.forEach((fk, ri) => {
      const cy = top + rowH * ri + rowH / 2, rgb = FAM[fk].rgb;
      g.beginPath(); g.moveTo(left, cy); g.lineTo(W - right, cy); g.strokeStyle = 'rgba(110,165,205,.055)'; g.lineWidth = 1; g.stroke();
      g.fillStyle = rgba(mixRgb(rgb, [180, 210, 230], 0.25), 0.82); g.textAlign = 'left'; g.fillText(fk, 2, cy);
    });
    // calls
    const hits = []; const activeCalls = [];
    for (const c of CALLS) {
      if (c.t1 < t - WIN || c.t0 > t) continue;
      if (t < c.t0) continue;
      const ri = FAM_KEYS.indexOf(c.fam), rgb = FAM[c.fam].rgb, cy = top + rowH * ri + rowH / 2;
      const barH = Math.max(5, Math.min(11, rowH - 5)), y = cy - barH / 2;
      const x0 = Math.max(left, xOf(c.t0)), xEndFull = Math.min(W - right, xOf(c.t1)), xNow = Math.min(W - right, xOf(Math.min(c.t1, t)));
      const x1 = Math.max(x0 + 1.5, xNow); if (xEndFull <= left) continue;
      const active = c.t0 <= t && t < c.t1;
      // full duration ghost
      rr(g, x0, y, Math.max(1.5, xEndFull - x0), barH, barH / 2); g.fillStyle = rgba(rgb, 0.12); g.fill(); g.strokeStyle = rgba(rgb, 0.22); g.lineWidth = 0.7; g.stroke();
      // solid progressed portion
      rr(g, x0, y, x1 - x0, barH, barH / 2);
      g.save(); if (active) { g.shadowColor = rgba(rgb, 0.8); g.shadowBlur = 8; }
      g.fillStyle = active ? rgba(mixRgb(rgb, [255, 255, 255], 0.18), 0.92) : c.ok ? rgba(rgb, 0.62) : rgba([255, 111, 145], 0.74); g.fill();
      g.restore();
      if (!c.ok) { g.strokeStyle = 'rgba(255,140,166,.9)'; g.lineWidth = 1; rr(g, x0, y, Math.max(2, x1 - x0), barH, barH / 2); g.stroke(); }
      if (active) {
        g.fillStyle = 'rgba(235,252,255,.9)'; g.beginPath(); g.arc(x1, cy, 2.4, 0, TAU); g.fill();
        activeCalls.push(c);
      }
      if (UI.wfHover && UI.wfHover === c) {
        g.strokeStyle = 'rgba(225,248,255,.85)'; g.lineWidth = 1.1; rr(g, x0 - 1.5, y - 1.5, Math.max(2, x1 - x0) + 3, barH + 3, (barH + 3) / 2); g.stroke();
      }
      hits.push({ x: x0, y: y - 2, w: Math.max(6, x1 - x0), h: barH + 4, call: c });
    }
    // now line
    const xn = xOf(t);
    if (xn >= left && xn <= W - right) {
      g.beginPath(); g.moveTo(xn, top - 2); g.lineTo(xn, H - bottom); g.strokeStyle = 'rgba(205,242,255,.32)'; g.lineWidth = 1; g.stroke();
      g.fillStyle = 'rgba(220,250,255,.9)'; g.beginPath(); g.moveTo(xn, top - 4); g.lineTo(xn - 3, top - 8); g.lineTo(xn + 3, top - 8); g.closePath(); g.fill();
    }
    WF.hits = hits;
  }

  /* ============================== PRESSURE GAUGE ============================== */
  function pressureColor(p) {
    const cy = [94, 231, 255], am = [255, 192, 107], ro = [255, 111, 145];
    if (p <= 62) return cy; if (p <= 84) return mixRgb(cy, am, (p - 62) / 22); return mixRgb(am, ro, clamp((p - 84) / 16, 0, 1));
  }
  function drawGauge(p) {
    const cv = $('#gauge'), g = cv.getContext('2d'); if (!g) return;
    g.setTransform(2, 0, 0, 2, 0, 0); g.clearRect(0, 0, 140, 140);
    const cx = 70, cy = 70, R = 53, a0 = Math.PI * 0.75, span = Math.PI * 1.5;
    g.lineCap = 'round';
    g.beginPath(); g.arc(cx, cy, R, a0, a0 + span); g.strokeStyle = 'rgba(112,158,195,.15)'; g.lineWidth = 7; g.stroke();
    // ticks
    for (let k = 0; k <= 30; k++) {
      const a = a0 + span * k / 30, major = k % 5 === 0;
      const r1 = R + 5.5, r2 = R + (major ? 10.5 : 8);
      g.beginPath(); g.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); g.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2);
      g.strokeStyle = major ? 'rgba(155,205,235,.55)' : 'rgba(130,175,210,.26)'; g.lineWidth = major ? 1.1 : 0.8; g.stroke();
    }
    // inner guide
    g.beginPath(); g.arc(cx, cy, R - 9, a0, a0 + span); g.strokeStyle = 'rgba(112,158,195,.12)'; g.lineWidth = 0.8; g.stroke();
    // colored arcs
    const N = 64, pp = clamp(p, 0, 100);
    g.lineCap = 'butt';
    for (let i = 0; i < N; i++) {
      const k0 = i / N, k1 = (i + 1) / N; if (k0 * 100 >= pp) break;
      const aa = a0 + span * k0, ab = a0 + span * Math.min(k1, pp / 100);
      const col = pressureColor((k0 + 0.01) * 100);
      g.beginPath(); g.arc(cx, cy, R, aa + 0.016, ab - 0.012); g.strokeStyle = rgba(col, 0.92); g.lineWidth = 7; g.stroke();
    }
    // head
    const ha = a0 + span * pp / 100, hx = cx + Math.cos(ha) * R, hy = cy + Math.sin(ha) * R, hc = pressureColor(pp);
    g.save(); g.shadowColor = rgba(hc, 0.9); g.shadowBlur = 9; g.fillStyle = '#f0fdff'; g.beginPath(); g.arc(hx, hy, 2.6, 0, TAU); g.fill(); g.restore();
    g.beginPath(); g.arc(hx, hy, 5.2, 0, TAU); g.strokeStyle = rgba(hc, 0.5); g.lineWidth = 1; g.stroke();
    // subtle pulse when critical
    if (p >= 88) { g.beginPath(); g.arc(cx, cy, R + 15, a0, a0 + span); g.strokeStyle = 'rgba(255,111,145,.20)'; g.lineWidth = 1; g.stroke(); }
  }

  /* ============================== HUD ============================== */
  function describeEvent(e) {
    switch (e.type) {
      case 'turn/start': return { key: 'turn/start', color: '#a8ebff', msg: '回合开始 · T' + pad2(e.turn) };
      case 'turn/end': return { key: 'turn/end', color: e.reason === 'completed' ? '#5af2c4' : '#ff6f91', msg: '回合结束 · reason=' + e.reason };
      case 'step/start': return { key: 'step/start', color: '#a8ebff', msg: 'T' + pad2(e.turn) + '·S' + pad2(e.step) + ' 模型步进' };
      case 'tool/call': return { key: 'tool/call', color: FAM[TOOL_FAM[e.tool] || 'EXEC'].color, msg: e.tool + ' · ' + e.label };
      case 'tool/result': return { key: 'tool/result', color: e.ok ? '#5af2c4' : '#ff6f91', msg: (e.ok ? '✓ ' : '✗ ') + e.tool + ' · ' + e.dur.toFixed(1) + 's' + (e.ok ? '' : ' · exit 1') };
      case 'spawn': return { key: 'subagent/descriptor', color: AGENTS[e.agent].color, msg: '+ ' + AGENTS[e.agent].cn + ' ' + AGENTS[e.agent].en + ' 加入编队' };
      case 'task': return { key: 'team/task', color: e.state === 'completed' ? '#5af2c4' : e.state === 'in_progress' ? AGENTS[e.owner].color : '#8fb6c9', msg: e.id + ' ' + e.state + ' · ' + e.owner + ' · rev ' + e.rev };
      case 'message': return { key: 'team/message', color: '#a595ff', msg: (AGENTS[e.from] ? AGENTS[e.from].cn : '用户') + ' → ' + (AGENTS[e.to] ? AGENTS[e.to].cn : '用户') + ' · ' + e.text };
      case 'usage': return { key: 'token-meter', color: '#6f93ad', msg: '+' + fmtK(e.in + e.cache) + ' in (' + fmtK(e.cache) + ' cache) / +' + fmtK(e.out) + ' out' };
      case 'approval/asked': return { key: 'approval/asked', color: '#ffc06b', msg: e.agent + ' · ' + e.text };
      case 'approval/decided': return { key: 'approval/decided', color: e.allow ? '#5af2c4' : '#ff6f91', msg: (e.allow ? 'allow' : 'deny') + ' · ' + e.text };
      case 'compaction/start': return { key: 'compaction/start', color: '#b9f1ff', msg: 'context ' + e.from + '% → 压缩中' };
      case 'compaction/end': return { key: 'compaction/end', color: '#b9f1ff', msg: e.summary };
      case 'deliverables/presented': return { key: 'deliverables/presented', color: '#5af2c4', msg: (e.items ? e.items.length : 0) + ' 项交付浮标点亮' };
      case 'job/registered': return { key: 'job/registered', color: '#ffd66b', msg: e.label };
      case 'job/settled': return { key: 'job/settled', color: '#5af2c4', msg: e.label + ' · settled' };
      case 'llm/retry': return { key: 'llm/retry', color: '#ffc06b', msg: e.text };
      case 'llm/retry-started': return { key: 'llm/retry-started', color: '#ffc06b', msg: '重试请求已发出' };
      default: return { key: e.type, color: '#8fb6c9', msg: '' };
    }
  }
  function phaseProgress(st, t, ph) {
    switch (ph.key) {
      case 'tool': { let act = null; for (const c of CALLS) if (c.t0 <= t && t < c.t1 && (!act || c.t0 > act.t0)) act = c; if (!act) return 0; { const span = isFinite(act.t1) ? Math.max(0.05, act.t1 - act.t0) : Math.max(1.4, t - act.t0 + 0.9); return clamp((t - act.t0) / span, 0, 0.92); } }
      case 'approval': return -1;
      case 'decision': return 1;
      case 'compact': { const c0 = D.live && st.compaction ? st.compaction.t : D.COMPACT_FROM; const cd = D.live && st.compaction ? Math.max(0.4, st.compaction.dur) : D.COMPACT_DUR; return clamp((t - c0) / cd, 0, 1); }
      case 'anomaly': { let bad = null; for (const c of CALLS) if (!c.ok && t >= c.t1 && t < c.t1 + 2.15 && (!bad || c.t1 > bad.t1)) bad = c; return bad ? clamp((t - bad.t1) / 2.15, 0, 1) : 0; }
      case 'delivery': return clamp((t - D.deliveryStart(st)) / 6.0, 0, 1);
      case 'think': return clamp((t - st.stepStart) / 3.2, 0, 1);
      default: return 0;
    }
  }
  function updateHUD(t, st, ph) {
    const app = $('#app');
    const playing = sim.playing && !UI.introOpen;
    if (app.__playing !== playing) { app.__playing = playing; app.classList.toggle('playing', playing); }
    if (app.dataset.phase !== ph.key) app.dataset.phase = ph.key;
    // mission title
    const mt = $('#missionTitle');
    if (D.live) {
      const full = D.MISSION || 'LIVE 遥测 · 等待会话事件';
      html(mt, escapeHtml(full) + (st.turnActive ? '<span class="cursor"></span>' : ''));
    } else if (t < 2.6) html(mt, '<span class="wait-txt">等待任务输入</span><span class="cursor"></span>');
    else {
      const full = D.MISSION, n = Math.floor(clamp((t - 2.75) / 1.9, 0, 1) * full.length);
      html(mt, n < full.length ? escapeHtml(full.slice(0, n)) + '<span class="cursor"></span>' : escapeHtml(full));
    }
    // phase pill
    const key = ph.key + '|' + ph.sub;
    const ribbon = $('#phaseRibbon');
    if (UI.lastPhaseKey !== key) {
      UI.lastPhaseKey = key;
      cssVar(ribbon, '--phc', ph.color);
      txt($('#phGlyph'), ph.glyph); txt($('#phaseMain'), ph.main); txt($('#phaseEn'), ph.en); txt($('#phaseSub'), ph.sub);
      ribbon.classList.toggle('alert', ph.key === 'anomaly');
      ribbon.classList.toggle('amber', ph.key === 'approval');
      ribbon.classList.toggle('indeterminate', ph.key === 'approval');
    }
    if (ph.key !== 'approval') { const pct = Math.round(phaseProgress(st, t, ph) * 100); const bar = $('#phaseBar'); if (bar.__w !== pct) { bar.__w = pct; bar.style.width = pct + '%'; } }
    // v5 declutter: the phase capsule + the scene itself (gate ring, red echo, bubbles) carry every state.
    // No secondary banner is stacked below it; anomaly detail is folded into the capsule sub-line.
    let alert = null;
    const alertEl = $('#stageAlert'), akey = alert ? alert.cls + '|' + alert.title + '|' + alert.text : '';
    if (UI.lastAlertKey !== akey) {
      UI.lastAlertKey = akey;
      if (alert) { txt($('#alertTitle'), alert.title); txt($('#alertText'), alert.text); cls(alertEl, 'stage-alert on ' + alert.cls); }
      else cls(alertEl, 'stage-alert');
    }
    // stage meta
    const elapsed = st.turnActive ? Math.max(0, t - st.turnStart) : (st.doneAt && st.turnStart ? clamp(st.doneAt - st.turnStart, 0, 86400) : 0);
    txt($('#stageTurn'), '回合 T' + pad2(st.turn || 0) + ' · 步骤 S' + pad2(st.step || 0));
    txt($('#stageElapsed'), fmtClock(elapsed));
    // formation cards
    let online = 0, busy = 0;
    for (const id of AGENT_IDS) {
      const a = AGENTS[id], c = UI.cards[id], ag = st.agents[id], ap = agentPhase(st, id, t), spawned = t >= a.spawn;
      if (spawned) online++; if (ap.key === 'tool' || ap.key === 'think' || ap.key === 'approval') busy++;
      const sel = sim.focus === id, dim = sim.focus && sim.focus !== id && sim.view !== 'chart', hov = sim.hoverAgent === id;
      const ck = (spawned ? '' : 'unspawned ') + (sel ? 'sel ' : '') + (dim ? 'dimmed ' : '') + (hov ? 'hover ' : '') + (ap.key === 'tool' || ap.key === 'think' ? 'working' : '');
      if (c.__ck !== ck) { c.__ck = ck; cls(c.el, 'a-card' + (id === 'kun' ? ' root' : '') + (ck ? ' ' + ck.trim() : '')); }
      txt(c.phTxt, ap.txt); cssVar(c.ph, '--phc', ap.color);
      c.ph.classList.toggle('working', ap.key === 'tool' || ap.key === 'think');
      txt(c.last, spawned ? (ag.lastAct || a.desc) : ('等待派单 · ' + a.desc));
      txt(c.tok, spawned ? fmtK(ag.tokens) : '—');
      txt(c.tools, spawned ? (ag.tools + ' call' + (ag.tools === 1 ? '' : 's')) : '—');
      let prog = 0; if (ag.call && CALL_BY_ID[ag.call]) { const cc = CALL_BY_ID[ag.call]; const span = isFinite(cc.t1) ? Math.max(0.05, cc.t1 - cc.t0) : Math.max(1.4, t - cc.t0 + 0.9); prog = clamp((t - cc.t0) / span, 0, 0.92); }
      const pw = Math.round(prog * 100); if (c.bar.__w !== pw) { c.bar.__w = pw; c.bar.style.width = pw + '%'; }
      // stage tag copy
      const tag = UI.tags[id];
      if (tag) {
        txt(tag.act, spawned ? shortAgentPhase(st, id, t) : '未入列');
        cssVar(tag.el, '--pc', ap.color);
      }
    }
    txt($('#formationMeta'), online + ' 单元 · ' + (busy ? busy + ' 作战中' : '静默待命'));
    // task rows
    let done = 0, active = 0, totalTasks = 0;
    for (const d of TASK_DEFS) {
      const ts = st.tasks[d.id], stt = ts ? ts.state : 'pending', row = UI.rows[d.id];
      if (!row) continue;
      if (d.hidden || stt === 'deleted') { if (row.style.display !== 'none') row.style.display = 'none'; continue; }
      totalTasks++;
      if (row.style.display === 'none') row.style.display = '';
      const dkey = d.title + '|' + d.owner;
      if (row.__def !== dkey) { row.__def = dkey; const tt = row.querySelector('.t-title'), to = row.querySelector('.t-owner'); if (tt) tt.textContent = d.title; if (to) to.textContent = AGENTS[d.owner].cn; row.style.setProperty('--oc', AGENTS[d.owner].color); row.title = d.id + ' · ' + d.title + ' — 点击在海图中定位'; }
      if (stt === 'completed') done++; else if (stt === 'in_progress') active++;
      const c = 't-row ' + (stt === 'completed' ? 'done' : stt === 'in_progress' ? 'active' : 'pending') + (UI.chartSel === d.id ? ' sel' : '');
      cls(row, c);
    }
    txt($('#taskMeta'), done + '/' + totalTasks + ' 完成 · ' + active + ' 进行中');
    // pressure
    const p = pressureAt(t), depth = 9200 + p * 19, pct = Math.round(p);
    txt($('#depthVal'), '−' + fmtInt(depth));
    txt($('#pressurePct'), pct + '%');
    const cw = (D.liveInfo && D.liveInfo.ctxWindow) || 128000;
    txt($('#ctxTokens'), fmtK(cw * p / 100) + ' / ' + (cw >= 1000000 ? (cw / 1000000).toFixed(cw % 1000000 ? 1 : 0) + 'M' : Math.round(cw / 1000) + 'k'));
    const pbody = document.querySelector('.pressure-body');
    if (pbody) { pbody.classList.toggle('warn', p >= 68 && p < 88); pbody.classList.toggle('danger', p >= 88); }
    txt($('#depthZone'), p >= 88 ? 'HADAL · 临界' : p >= 68 ? 'HADAL · 高压' : 'HADAL · 稳态');
    txt($('#depthSub'), '上下文 ' + pct + '%' + (p >= 88 ? ' · 即将减压' : ''));
    const fill = Math.round(p / 100 * 40), bucket = Math.floor(p / 15);
    if (UI.cache.seg !== fill + '|' + bucket) {
      UI.cache.seg = fill + '|' + bucket;
      UI.segs.forEach((s, i) => {
        if (i < fill) { const col = pressureColor(i / 40 * 100); s.style.background = rgba(col, 0.32 + 0.68 * (i / Math.max(1, fill))); s.style.boxShadow = i >= fill - 1 ? '0 0 8px ' + rgba(col, 0.7) : 'none'; }
        else { s.style.background = ''; s.style.boxShadow = 'none'; }
      });
    }
    const tk = st.tokens, tot = tk.in + tk.cache + tk.out;
    html($('#tokIn'), fmtK(tk.in + tk.cache) + '<small> tok</small>');
    html($('#tokOut'), fmtK(tk.out) + '<small> tok</small>');
    const hit = (tk.in + tk.cache) > 0 ? tk.cache / (tk.in + tk.cache) * 100 : 0;
    html($('#tokHit'), hit.toFixed(1) + '<small>%</small>');
    const cost = (tk.in * 2 + tk.cache * 0.5 + tk.out * 8) / 1e6;
    html($('#tokCost'), '¥' + cost.toFixed(2) + '<small> ≈</small>');
    const hb = Math.round(hit) + '%'; if (UI.cache.hb !== hb) { UI.cache.hb = hb; $('#hitBar').style.width = hb; }
    txt($('#compactCnt'), String(st.compactions));
    txt($('#compactLast'), st.lastCompact ? ('上次 ' + fmtClock(st.lastCompact.t) + ' · 释放 ' + (st.lastCompact.from - st.lastCompact.to) + '%') : '尚未触发');
    txt($('#pressureMeta'), tot ? fmtK(tot) + ' TOK' : 'IDLE');
    // buoys
    const delivered = !!(st.deliveredAt && t >= st.deliveredAt);
    txt($('#buoyMeta'), (delivered ? DELIVERABLES.length : 0) + ' / ' + DELIVERABLES.length);
    txt($('#deliverFoot'), delivered ? 'ECHO LINK · ' + DELIVERABLES.length + ' 枚浮标已点亮' : (st.deliveredAt ? '浮标升起中 · 记忆珍珠入列' : '声呐值守 · 等待交付'));
    UI.buoys.forEach((b, i) => {
      const on = delivered && t >= st.deliveredAt + i * 0.22;
      if (b.__on !== on) { b.__on = on; b.el.classList.toggle('on', !!on); }
      txt(b.meta, on ? DELIVERABLES[i].meta : (delivered ? 'queued · 即将点亮' : 'queued · 等待交付'));
    });
    // jobs
    const jobsKey = st.jobs.map(j => j.id + ':' + j.state + ':' + (j.t2 || '')).join('|');
    if (UI.lastJobKey !== jobsKey) {
      UI.lastJobKey = jobsKey;
      const jl = $('#jobList');
      if (!st.jobs.length) jl.innerHTML = '<div class="job-item"><i></i><span>暂无深潜器 · 等待 job/registered</span><span class="j-meta">IDLE</span></div>';
      else jl.innerHTML = st.jobs.map(j => '<div class="job-item ' + (j.state === 'running' ? 'run' : '') + '"><i></i><span>' + escapeHtml(j.label) + '</span><span class="j-meta">' + (j.state === 'running' ? 'RUNNING' : 'SETTLED · ' + fmtClock(j.t2)) + '</span></div>').join('');
    }
    // deck metadata + blackbox
    const upTo = EV.slice(0, st.applied);
    let errs = 0, callsUpTo = 0;
    for (const c of CALLS) { if (c.t0 <= t) callsUpTo++; if (c.t1 <= t && !c.ok) errs++; }
    txt($('#wfMeta'), callsUpTo + ' CALLS · ' + errs + ' ERR · ' + st.messages + ' MSG');
    txt($('#bbMeta'), 'EVENTS ' + upTo.length + ' · SEQ ' + String(upTo.length).padStart(4, '0'));
    if (UI.lastBB !== upTo.length) {
      UI.lastBB = upTo.length;
      const last = upTo.slice(-6); UI.bbEvents = last;
      const box = $('#blackbox');
      box.innerHTML = last.map((e, idx) => { const d = describeEvent(e); return '<div class="bb-line' + (idx === last.length - 1 ? ' new' : '') + '" data-i="' + idx + '" title="点击回放到该事件"><span class="bb-t">' + fmtEventTime(e.t) + '</span><span class="bb-k" style="color:' + d.color + '">' + d.key + '</span><span class="bb-m">' + escapeHtml(d.msg) + '</span></div>'; }).join('');
    }
    // transport
    txt($('#btnSpeed'), sim.speed + '×');
    if (D.live) {
      html($('#timeNow'), fmtClock(t) + ' <span>· LIVE</span>');
      $('#tlFill').style.width = '0%'; $('#tlHead').style.left = '100%';
      UI.beats.forEach(m => { if (m.style.display !== 'none') m.style.display = 'none'; });
    } else {
      html($('#timeNow'), fmtClock(t) + ' <span>/ ' + fmtClock(DURATION) + '</span>');
      const pctT = t / DURATION * 100;
      $('#tlFill').style.width = pctT + '%'; $('#tlHead').style.left = pctT + '%';
      UI.beats.forEach((m, i) => { const d = t >= BEATS[i].t; if (m.__done !== d) { m.__done = d; m.classList.toggle('done', d); } });
    }
  }

  /* ============================== CODEX ============================== */
  const CODEX = {
    why() {
      return '<div class="cx-hero">北冥有鱼，其名为鲲。<br>每一道回波，都是真的。</div>' +
        '<p>「深渊回响」把 DSH 里看不见的 Agent 运行，变成一片<em>可环绕、可下潜、可复盘</em>的深海声呐场。主鲸是主代理，五位队友由五色鱼群与光丝系在它身边；工具调用经鲸背中继射向目标，结果化作回波回到鲸心，交付物则凝成环绕主鲸的记忆珍珠。</p>' +
        '<h4>主题隐喻 · THE METAPHOR</h4><div class="cx-grid">' +
        '<div class="cx-card"><b>鲲 KUN = 主代理 ROOT</b><span>主鲸沿 150 秒周期椭圆缓慢巡游，呼吸节律对应模型步进。37,440 个三角面的实体网格、菲涅尔虹彩玻璃壳与 GPU 连续游动时钟，加上环绕体侧的五色鱼群，让它真正成为整片声呐场的核心。</span></div>' +
        '<div class="cx-card"><b>鲸群 POD = 子代理 / 队友</b><span>五位队友各有一个固定在主鲸皮肤上的锚点（脊背 → 两侧上腹），能量光丝与专属鱼群光流都从这里长出；入列时由彗星自该锚点沿光丝送达。编队视图里可逐头锁定，其余压暗。</span></div>' +
        '<div class="cx-card"><b>声呐脉冲 = tool/call</b><span>完整因果链：队友节点 → 自己的鲸体锚点（落点亮起同色星尘）→ 沿鲸背表皮的光路传至声呐中继 → 鲸背中继起爆并射向穹顶目标。每一步都有脉冲与局部表皮响应，悬空的交汇点不再出现。</span></div>' +
        '<div class="cx-card"><b>回波 = tool/result</b><span>成功时薄荷色回波从目标返航，落在鲸心锚点并在体表激起同色粒子涟漪；失败时转为赤红裂波与镜头微震。回波流与黑匣子同步记录。</span></div>' +
        '<div class="cx-card"><b>琥珀声障 = approval</b><span>等待授权时，一圈琥珀色三维声障环围绕主鲸缓缓转动，求助队友的节点与光丝同步转为琥珀；通过 / 拒绝时整环张开为薄荷或珊瑚色并消散。</span></div>' +
        '<div class="cx-card"><b>记忆珍珠 = deliverables</b><span>四件交付物从主鲸身侧依次脱离、沿光丝沉入海底化为浮标，再回到鲸的上方组成四枚环绕的记忆珍珠；点选珍珠可回放交付时刻。</span></div>' +
        '</div>' +
        '<h4>这一版为什么更高级</h4><ul>' +
        '<li><em>真三维</em>：WebGL2 原生渲染，深度相机、真实法线与菲涅尔边缘光；不是 Canvas2D 平面投影。鲸可以有体积地被环绕、俯视、侧掠、贴近。</li>' +
        '<li><em>会游动的连续体</em>：躯干波动、尾鳍摆动与胸鳍划水都由顶点着色器连续积分，相位不受 UI 状态切换影响；能量只改变光与速度感，不制造「鬼畜」跳变。</li>' +
        '<li><em>会呼吸的声呐剧场</em>：极光水幕、斜射体积光柱、从穹顶垂下的投影光锥、820 颗螺旋尾迹粒子、4,938 颗体表星尘、920 颗五色鱼群、980 颗海雪与心跳式声压波，全部随鲸的巡游与阶段能量变化。</li>' +
        '<li><em>对象之间的因果</em>：队友—光丝—主鲸—声呐中继—目标—回波—鲸心构成闭环；授权、异常、减压上浮与交付都直接作用在主鲸与环境上，而不是孤立地播放特效。</li>' +
        '<li><em>所见即所锚</em>：7 个鲸体锚点（5 位队友 + 中继 + 鲸心）由与渲染完全相同的模型矩阵和顶点变形计算，随鲸巡游、俯仰、起伏而滑动。锚点处会在体表着色器点亮一小片同色星尘，并喷出真实点粒子火花——落点永远在鲸身上。</li>' +
        '<li><em>三块底座各有形态</em>：声呐是液态声压池（域扭曲焦散、心跳压力波、旋转扫描扇、刻度环）；海图是测深海床（有向噪声地形、浮雕光影、等深线、洋流、扫描扇）；编队是潮池花冠（六瓣涡流与花冠边，六座按队友色点亮的鲸位光垫，以及从池心流向每头鲸的洋电流道）——没有任何方格网。</li>' +
        '<li><em>三层交互</em>：相机自由（拖拽 / 缩放 / 平移 / 惯性 / 聚焦）、对象锁定（鲸、节点、浮标、记忆珍珠、任务、交付物）、时间线回放；每一层都遵循同一套物理与信息逻辑，并对 1920 / 1440 / 1366 分辨率做避让。</li>' +
        '</ul>' +
        '<p class="cx-note">这是「回放概念稿」：事件脚本严格按 DSH 0.4 的事件名与载荷形状编写，用于验证视觉、交互与信息映射，并非已经接入实时会话。接入真实 DSH 时，同一套渲染器与状态机可以直接消费 Host 推送的事件。</p>';
    },
    map() {
      const rows = [
        ['session/title', '顶部任务名逐字写入', '任务身份'],
        ['turn/start → turn/end', '声呐基准充能 / 收束，阶段胶囊切换', '回合生命周期'],
        ['step/start', '鲸体呼吸与扫描带流速加快，步骤计数 +1', '模型步进'],
        ['tool/call', '光束由队友经鲸背中继射向目标；回波流同步亮条', '工具开始'],
        ['tool/result', '回波从目标返航汇入鲸心：成功薄荷 / 失败珊瑚 + 镜头微震', '工具结果'],
        ['approval/asked · decided', '琥珀三维声障环围鲸；队友节点转琥珀；通过 / 拒绝后变色消散（信息只由阶段胶囊承载，不叠第二条横幅）', '人在回路'],
        ['subagent/descriptor · spawn', '彗星自鲸身沿光丝入列，节点涟漪与新 fish stream 出现', '子代理 / 队友加入'],
        ['team/task', '任务海图节点状态、归属色与依赖弧光', '任务板'],
        ['team/message · send_message', '从发送方鲸体锚点起飞、落在接收方鲸体锚点的鲸歌光弧 + 行进光点（最多同时 2 条）；黑匣子记录摘要', '协作通信'],
        ['compaction/start → end', '鲸体上浮并放大 3.5%、气泡与三维升环、鱼群随之上涌，压力表 92% → 34%', '上下文压缩'],
        ['deliverables/presented', '四枚记忆珍珠依次从鲸身脱离、沉落为浮标，再升成环鲸珍珠冠并触发 4/4 薄荷声波', '交付物'],
        ['job/registered · settled', '后台深潜器 RUNNING → SETTLED', '后台作业'],
        ['llm/retry · retry-started', '阶段提示与黑匣子记录 429 退避', '模型重试'],
        ['token-meter / usage', '输入、缓存、输出与估算费用分别累计', '用量计量'],
        ['turn/end', '「交付完成」阶段收束，鲸群减速，浮标保持点亮', '回合结束'],
      ];
      let h = '<p>画面上的每一个元素都要能回答「你对应哪条事件？」。下表是渲染器的<em>唯一数据契约</em>，也是将来写 Host 半片时的待办清单。</p>' +
        '<table><thead><tr><th style="width:34%">DSH 0.4 事件</th><th>画面动作</th><th style="width:18%">语义</th></tr></thead><tbody>';
      for (const r of rows) h += '<tr><td>' + r[0] + '</td><td>' + (r[1] || '') + '</td><td>' + (r[2] || '') + '</td></tr>';
      h += '</tbody></table>' +
        '<h4>派生指标 · 只算不猜</h4><ul>' +
        '<li><em>耐压壳 / 深度</em>：上下文压力 = 已用上下文 ÷ 128k 窗口，对应 9,200→11,000m 深度刻度。</li>' +
        '<li><em>TOKENS / 缓存 / 费用</em>：输入、缓存读与输出分开累计；价格表可配置，界面永远带「≈」。</li>' +
        '<li><em>阶段 / 谁在忙</em>：完全由进行中的 tool/call、pending approval、compaction 与 turnActive 推导，不新增假事件。</li></ul>' +
        '<h4>隐私红线 · 默认即生效</h4><ul><li>真实接入时不读取、不转发、不落盘对话正文；工具调用只显示工具名 + 摘要。</li><li>assistant 流仅用于节律与帧数，不把 token 正文送进渲染层。</li><li>投屏 / 直播时可开启「隐身模式」，把所有摘要替换成事件类型。</li></ul>';
      return h;
    },
    arch() {
      return '<h4>一个包，两半：Host + Client</h4>' +
        '<div class="cx-arch">DSH Host  (Node · 随 DSH 进程启动)\n' +
        ' ├─ ctx.on(\'session/event\', { global:true })      ← turn / step / tool / approval / team / compaction …\n' +
        ' ├─ ctx.on(\'agent/status\' | \'agent/created\' | \'agent/disposed\')\n' +
        ' ▼\n' +
        'Telemetry Hub   4,096 环形缓冲 · seq 幂等 · 摘要 ≤ 32 字 · 不存正文\n' +
        ' ├─ SSE  GET /abyssal-echo/stream?sinceSeq=…    120ms 合并 / 15s 心跳 / 断线续传\n' +
        ' └─ GET  /abyssal-echo/api/state               首帧快照（重连即对齐）\n' +
        '        ▼ 同源 fetch stream\n' +
        'Client 渲染层   WebGL2 · 全息鲸 / 声呐穹顶 / 泛光后期 · 单文件 0 依赖\n' +
        ' ├─ DSH 内全屏覆盖层（顶栏入口 / Ctrl+Shift+B）        ← 主入口\n' +
        ' ├─ /abyssal-echo/screen?ticket=…（系统浏览器）       ← 第二屏 / 电视 / 投屏\n' +
        ' └─ 黑匣子 ~/.dsh/abyssal-echo/blackbox/*.jsonl     ← 可选 · 环形 8MB · 可回放</div>' +
        '<h4>渲染管线 · v6</h4><ul>' +
        '<li><em>场景</em>：程序化放样鲸体（37,440 三角面）→ 顶点着色器连续游动与胸鳍 / 尾鳍变形 → 前后壳虹彩玻璃渲染 → 骨骼 / 经线 / 腹褶 → 4,938 颗体表星尘 + 820 颗螺旋尾迹 + 920 颗五色鱼群 + 980 颗海雪 → 8 个鲸体锚点的同色表皮辉光与 208 颗锚点火花。</li>' +
        '<li><em>环境</em>：极光水幕 + 远山海脊 + 斜射光柱 + 体积投影光锥；三套程序化底座（声呐：焦散声压池；海图：浮雕海床 + 等深线；编队：潮池花冠 + 六鲸位光垫与洋电流道）；克制的穹顶经纬与四个倾斜光环。</li>' +
        '<li><em>后期</em>：HDR RGBA16F 场景 → 阈值提取 → 半分辨率双通道高斯泛光 → ACES 色调映射 + 轻微色散 + 扫描线 / 颗粒 / 暗角。</li>' +
        '<li><em>动态品质与无障碍</em>：DPR 上限 1.6；prefers-reduced-motion 下自动漂移默认关闭；DOM 标签按 HUD 障碍物与彼此碰撞实时避让，聚焦时隐藏全部标签、由详情卡接管。</li></ul>' +
        '<h4>三种打开方式</h4><ul>' +
        '<li><em>覆盖层</em>：DSH 桌面端内一键全屏，零延迟；退出即恢复，不打断会话。</li>' +
        '<li><em>大屏模式</em>：Host 生成一次性 ticket，通过真实 HTTP origin 打开给第二块屏；校验 Host / Origin，5 分钟过期。</li>' +
        '<li><em>黑匣子回放</em>：只回放事件元数据，支持 1×/2×/4× 与关键节拍跳转。</li></ul>' +
        '<p class="cx-note">当前仓库交付的是单文件交互概念演示（此 HTML）。它不包含真实 Host 订阅；接入真实会话时按上面的 Host / Client 边界实现，界面与状态机无需推倒重来。</p>';
    },
    play() {
      return '<h4>交互速查 · CONTROLS</h4>' +
        '<div class="key-grid">' +
        '<div class="key-row"><kbd>拖拽</kbd><span>环绕视角（带惯性）；右键 / Shift + 拖拽平移</span></div>' +
        '<div class="key-row"><kbd>滚轮</kbd><span>以光标为锚点下潜缩放；双指捏合同理</span></div>' +
        '<div class="key-row"><kbd>点击</kbd><span>鲸体 / 浮标 / 标签锁定单元 → 镜头飞行 + 详情卡</span></div>' +
        '<div class="key-row"><kbd>双击</kbd><span>复位当前视角并解除锁定</span></div>' +
        '<div class="key-row"><kbd>SPACE</kbd><span>播放 / 暂停；← → 每次跳 2 秒</span></div>' +
        '<div class="key-row"><kbd>1 2 3</kbd><span>全景声呐 / 任务海图 / 鲸群编队；V 循环</span></div>' +
        '<div class="key-row"><kbd>Q / E</kbd><span>键盘旋转视角；+ / − 缩放；R 复位</span></div>' +
        '<div class="key-row"><kbd>A</kbd><span>自动缓速漂移开关（拖拽时自动让位）</span></div>' +
        '<div class="key-row"><kbd>I</kbd><span>打开 / 关闭作战手册；M 音效；F 全屏</span></div>' +
        '<div class="key-row"><kbd>H</kbd><span>沉浸模式：收起左右仪表盘与底部回波流</span></div>' +
        '<div class="key-row"><kbd>ESC</kbd><span>优先收起手册 → 解除锁定 / 取消海图选中</span></div>' +
        '<div class="key-row"><kbd>时间轴</kbd><span>拖拽 / 点击跳转；悬停预览时刻；关键节拍可一键跳转</span></div>' +
        '</div>' +
        '<h4>推荐体验路线</h4><ul>' +
        '<li><em>01 全景声呐</em>：先拖拽绕到鲸的正面，再滚轮推近看体表星尘、腹褶与眼睛；停留数秒看主鲸沿椭圆缓慢巡游、五色鱼群绕身，注意每位队友的光丝都长在鲸背 / 体侧的小片同色星尘上；挑一次工具调用（如 38–40s 设计师的检索），看脉冲从节点落到鲸体、沿背脊滑到中继再射向目标，回波从目标飞回鲸心。</li>' +
        '<li><em>02 任务海图</em>：按 2 切到海图，拖拽环绕 / 滚轮缩放；点击节点或左侧任务行，镜头只做克制的推近以保留整张海图，详情卡避开选中的节点；点「跳至任务开始」复盘该任务。</li>' +
        '<li><em>03 鲸群编队</em>：按 3 看六头星鲸与潮池底座上的六座鲸位光垫；能量光丝从主鲸体表的锚点出发，落在每位队友体表的锚点上并带行进光点；点击任意小鲸锁定，其余压暗，锁定的鲸被透视光环环绕。</li>' +
        '<li><em>04 回放事件</em>：50.6s 看琥珀声障环围鲸与队友转琥珀；67.0s 看赤红回波与镜头微震；74.0s 看鲸体上浮、升环与气泡；112.4s 看四枚记忆珍珠从鲸身脱离、沉落并回环成冠。</li></ul>' +
        '<h4>真实接入时的避坑清单</h4><ul>' +
        '<li><em>数据诚实</em>：没有对应事件就保持待命；稀疏事件用呼吸、扫掠与浮游粒子撑住节奏，不用随机假事件填满画面。</li>' +
        '<li><em>事件表会演进</em>：钉住 engines.dsh；未知事件类型降级忽略，解析做字段容错与幂等 seq。</li>' +
        '<li><em>Electron Origin</em>：window.open 会被丢给系统浏览器；大屏模式必须拿真实 HTTP origin + 一次性 ticket，别硬编码端口。</li>' +
        '<li><em>SSE 不是轮询</em>：120ms 合并 + 15s 心跳 + sinceSeq 续传；重连后超过 8s 的旧脉冲丢弃，避免全屏「诈尸」。</li>' +
        '<li><em>性能预算</em>：DPR 上限 1.6、粒子上限、泛光半分辨率；隐藏页面立即停帧；持续低帧自动降采样。</li>' +
        '<li><em>成本别瞎写</em>：余额接口不稳定，按可配置价目表估算并标「≈」；token 原文精确显示，缓存命中单独拆出。</li></ul>' +
        '<p class="cx-note">操作被锁定 / 拖动时不响应，因为相机正在执行一次「镜头飞行」。再点一次高亮单元、按 ESC、或双击画面都能回到自由视角。</p>';
    },
  };
  function switchCodex(tab) {
    $$('#cxTabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
    $('#cxBody').innerHTML = (CODEX[tab] || CODEX.why)(); $('#cxBody').scrollTop = 0;
  }
  function openCodex(tab) { document.body.classList.add('codex-open'); switchCodex(tab || 'why'); }
  function closeCodex() { document.body.classList.remove('codex-open'); }
  function toggleCodex() { document.body.classList.contains('codex-open') ? closeCodex() : openCodex('why'); }

  /* ============================== STAGE INPUT ============================== */
  function initFx() { FX.cv = $('#fx'); FX.ctx = FX.cv.getContext('2d'); WF.cv = $('#waterfall'); WF.ctx = WF.cv.getContext('2d'); }
  function fitFx() {
    if (!FX.cv || !stage) return;
    const W = stage.W, H = stage.H; if (W < 20 || H < 20) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.6), pw = Math.round(W * dpr), ph = Math.round(H * dpr);
    if (FX.cv.width !== pw || FX.cv.height !== ph) { FX.cv.width = pw; FX.cv.height = ph; FX.ctx.setTransform(dpr, 0, 0, dpr, 0, 0); }
    FX.W = W; FX.H = H; FX.dpr = dpr;
  }
  function showHoverTip(htmlStr, cx, cy) {
    const tip = $('#hoverTip'); if (!tip) return;
    if (tip.__h !== htmlStr) { tip.__h = htmlStr; tip.innerHTML = htmlStr; }
    tip.classList.add('on');
    tip.style.left = clamp(cx, 160, window.innerWidth - 160) + 'px';
    tip.style.top = clamp(cy - 14, 64, window.innerHeight - 10) + 'px';
  }
  function hideHoverTip() { const tip = $('#hoverTip'); if (tip) tip.classList.remove('on'); }
  function detectStageHit(x, y) {
    if (!stage || !stage.ok) return null;
    if (sim.view === 'sonar') {
      const b = UI.buoyHits.find(h => Math.hypot(h.x - x, h.y - y) <= h.r);
      if (b) return { type: 'buoy', i: b.i };
      const id = stage.hitSonarNode(x, y); if (id) return { type: 'agent', id };
      const w = stage.hitWhale(x, y); if (w) return { type: 'whale', id: w };
    } else if (sim.view === 'formation') {
      const id = stage.hitWhale(x, y); if (id) return { type: 'agent', id };
    }
    return null;
  }
  function setStageHover(hit, ev) {
    const stEl = $('#stage');
    if (!hit) { clearStageHover(false); return; }
    const aid = hit.id || null;
    UI.hoverHit = hit; UI.hoverHitAgent = aid; UI.hoverAgent = aid; sim.hoverAgent = aid;
    UI.hoverBuoy = hit.type === 'buoy' ? hit.i : -1;
    if (stEl) stEl.style.cursor = 'pointer';
    let h = '';
    if (hit.type === 'agent' || hit.type === 'whale') {
      const id = hit.id, a = AGENTS[id], ap = agentPhase(S(), id, sim.t);
      h = '<b>' + a.cn + ' ' + a.en + '</b><i> · ' + ap.txt + ' · 点击' + (sim.focus === id ? '解除锁定' : '锁定镜头') + '</i>';
    } else if (hit.type === 'buoy') {
      h = '<b>交付浮标 ' + pad2(hit.i + 1) + '</b><i> · ' + DELIVERABLES[hit.i].short + ' · 点击回放交付</i>';
    }
    showHoverTip(h, ev.clientX, ev.clientY);
  }
  function clearStageHover(keepAgent) {
    const id = UI.hoverHitAgent;
    UI.hoverHit = null; UI.hoverHitAgent = null; UI.hoverBuoy = -1;
    if (!keepAgent && id) { if (sim.hoverAgent === id) sim.hoverAgent = null; if (UI.hoverAgent === id) UI.hoverAgent = null; }
    hideHoverTip();
    const s = $('#stage'); if (s && !UI.dragging) s.style.cursor = '';
  }
  function handleStageClick(x, y) {
    hideCoach();
    const hit = detectStageHit(x, y);
    if (hit) {
      if (hit.type === 'buoy') { jumpDelivery(); return; }
      toggleFocusAgent(hit.id); return;
    }
    if (sim.view === 'chart') {
      if (UI.chartSel) clearChartSelection();
    } else if (sim.focus) clearAllSelections();
    clearStageHover(false);
  }
  function bindStage() {
    const el = $('#stage');
    const pos = ev => { const r = el.getBoundingClientRect(); return { x: ev.clientX - r.left, y: ev.clientY - r.top }; };
    const uiTarget = t => !!(t && t.closest && t.closest('button, .focus-card, .chart-card, .cam-dock, .coach'));
    const touches = new Map();
    UI.drag = null; UI.pinch = null;
    function updatePinch() {
      const pts = Array.from(touches.values()); if (pts.length < 2) { UI.pinch = null; return false; }
      const a = pts[0], b = pts[1], d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      if (UI.pinch && d > 12 && UI.pinch.dist > 12 && stage && stage.ok) {
        stage.zoomAt(mx, my, UI.pinch.dist / d); stage.panBy(mx - UI.pinch.mx, my - UI.pinch.my);
      }
      UI.pinch = { dist: d, mx, my };
      return true;
    }
    function finishDrag(p) {
      const d = UI.drag; if (!d) return;
      UI.drag = null; if (stage && stage.ok) stage.endDrag();
      el.classList.remove('dragging', 'panning'); UI.dragging = false;
      if (!d.moved && d.button === 0 && p) handleStageClick(p.x, p.y);
    }
    el.addEventListener('contextmenu', ev => ev.preventDefault());
    el.addEventListener('pointerdown', ev => {
      if (uiTarget(ev.target)) return;
      if (ev.button === 2) ev.preventDefault();
      const p = pos(ev);
      if (ev.pointerType === 'touch') {
        touches.set(ev.pointerId, { x: p.x, y: p.y }); try { el.setPointerCapture(ev.pointerId); } catch (e) { }
        if (touches.size === 1) { UI.drag = { id: ev.pointerId, sx: p.x, sy: p.y, lx: p.x, ly: p.y, moved: false, pan: false, button: 0 }; if (stage && stage.ok) stage.beginDrag(false); }
        else if (touches.size === 2) { UI.pinch = null; updatePinch(); if (UI.drag) UI.drag.moved = true; UI.dragging = true; hideCoach(); clearStageHover(false); }
        return;
      }
      if (UI.drag) return;
      const pan = ev.button === 1 || ev.button === 2 || ev.shiftKey || ev.ctrlKey;
      UI.drag = { id: ev.pointerId, sx: p.x, sy: p.y, lx: p.x, ly: p.y, moved: false, pan, button: ev.button };
      try { el.setPointerCapture(ev.pointerId); } catch (e) { }
      if (stage && stage.ok) stage.beginDrag(pan);
    });
    el.addEventListener('pointermove', ev => {
      const p = pos(ev);
      if (ev.pointerType === 'touch' && touches.has(ev.pointerId)) {
        touches.set(ev.pointerId, { x: p.x, y: p.y });
        if (touches.size >= 2) { if (updatePinch()) { hideCoach(); return; } }
      }
      if (UI.drag && ev.pointerId === UI.drag.id) {
        const dx = p.x - UI.drag.lx, dy = p.y - UI.drag.ly;
        if (!UI.drag.moved && Math.hypot(p.x - UI.drag.sx, p.y - UI.drag.sy) > 5) {
          UI.drag.moved = true; UI.dragging = true; el.classList.add(UI.drag.pan ? 'panning' : 'dragging'); hideCoach(); clearStageHover(false);
        }
        if (UI.drag.moved && stage && stage.ok) {
          if (UI.drag.pan) stage.panBy(dx, dy); else stage.orbitBy(dx, dy);
          stage.lastDragT = performance.now();
        }
        UI.drag.lx = p.x; UI.drag.ly = p.y; return;
      }
      if (ev.pointerType === 'touch') return;
      if (uiTarget(ev.target)) { if (UI.hoverHit) clearStageHover(true); else hideHoverTip(); return; }
      if (UI.dragging) return;
      setStageHover(detectStageHit(p.x, p.y), ev);
    });
    el.addEventListener('pointerup', ev => {
      if (ev.pointerType === 'touch' && touches.has(ev.pointerId)) {
        touches.delete(ev.pointerId);
        if (touches.size >= 2) { UI.pinch = null; updatePinch(); return; }
        if (touches.size === 1) {
          UI.pinch = null; const ent = Array.from(touches.entries())[0];
          UI.drag = { id: ent[0], sx: ent[1].x, sy: ent[1].y, lx: ent[1].x, ly: ent[1].y, moved: true, pan: false, button: 0 };
          if (stage && stage.ok) stage.beginDrag(false); return;
        }
        UI.pinch = null; if (UI.drag) finishDrag({ x: UI.drag.lx, y: UI.drag.ly });
        return;
      }
      if (UI.drag && ev.pointerId === UI.drag.id) finishDrag(pos(ev));
    });
    el.addEventListener('pointercancel', ev => {
      if (ev.pointerType === 'touch') touches.delete(ev.pointerId);
      UI.pinch = null;
      if (UI.drag && ev.pointerId === UI.drag.id) { UI.drag.moved = true; finishDrag(null); }
    });
    el.addEventListener('pointerleave', () => { if (!UI.drag && !UI.dragging) clearStageHover(false); });
    el.addEventListener('dblclick', ev => { if (uiTarget(ev.target)) return; resetAll(); });
    el.addEventListener('wheel', ev => {
      if (uiTarget(ev.target)) return;
      ev.preventDefault();
      const p = pos(ev);
      if (stage && stage.ok) { const k = Math.exp(clamp(ev.deltaY, -180, 180) * (ev.ctrlKey ? 0.0038 : 0.0011)); stage.zoomAt(p.x, p.y, k); hideCoach(); }
      clearStageHover(true);
    }, { passive: false });
    window.addEventListener('blur', () => { if (UI.drag) { UI.drag.moved = true; finishDrag(null); } touches.clear(); UI.pinch = null; });
  }

  /* ============================== UI BINDINGS ============================== */
  function bindUI() {
    // header
    $$('#views button').forEach(b => b.addEventListener('click', () => { hideCoach(); setView(b.dataset.view); }));
    $('#btnCodex').addEventListener('click', toggleCodex);
    $('#btnFull').addEventListener('click', () => { if (document.fullscreenElement) document.exitFullscreen().catch(() => { }); else document.documentElement.requestFullscreen().catch(() => { }); });
    $('#btnZen').addEventListener('click', toggleZen);
    $('#btnSound').addEventListener('click', () => { sim.sound = !sim.sound; Sound.setEnabled(sim.sound); $('#btnSound').classList.toggle('on', sim.sound); });
    // camera dock
    $('#camDock').addEventListener('pointerdown', ev => ev.stopPropagation());
    $('#camDock').addEventListener('click', ev => {
      const b = ev.target.closest('button'); if (!b) return; ev.stopPropagation(); hideCoach();
      if (b.classList.contains('cam-preset')) applyPresetUI(b.dataset.preset);
      else if (b.id === 'camAuto') { if (stage && stage.ok) { stage.setAuto(!stage.auto); $('#camAuto').classList.toggle('on', stage.auto); UI.lastCamActive = ''; } }
      else if (b.id === 'camReset') resetAll();
      else if (b.id === 'camZoomIn') { if (stage && stage.ok) stage.keyZoom(0.82); }
      else if (b.id === 'camZoomOut') { if (stage && stage.ok) stage.keyZoom(1.22); }
    });
    $('#coach').addEventListener('pointerdown', ev => ev.stopPropagation());
    $('#coachClose').addEventListener('click', ev => { ev.stopPropagation(); hideCoach(); });
    // codex
    $('#cxClose').addEventListener('click', closeCodex);
    $('#codexMask').addEventListener('click', closeCodex);
    $$('#cxTabs button').forEach(b => b.addEventListener('click', () => switchCodex(b.dataset.tab)));
    // intro
    $('#introSkip').addEventListener('click', ev => { ev.stopPropagation(); dismissIntro(false); });
    $('#intro').addEventListener('click', () => { if (UI.introOpen) dismissIntro(false); });
    // transport
    $('#btnPlay').addEventListener('click', togglePlay);
    $('#btnPrev').addEventListener('click', () => { hideCoach(); jumpBeat(-1); });
    $('#btnNext').addEventListener('click', () => { hideCoach(); jumpBeat(1); });
    $('#btnSpeed').addEventListener('click', () => { sim.speed = sim.speed === 1 ? 2 : sim.speed === 2 ? 4 : 1; });
    bindTimeline(); bindWaterfall(); bindBlackbox(); bindStage();
    window.addEventListener('keydown', onKey);
    let rzT = 0;
    window.addEventListener('resize', () => { clearTimeout(rzT); rzT = setTimeout(() => { measureUI(); UI.chartCardH = 0; if (stage && stage.ok) stage.resize(false); }, 70); });
    if (window.ResizeObserver) {
      let roT = 0; const ro = new ResizeObserver(() => { clearTimeout(roT); roT = setTimeout(() => { measureUI(); UI.chartCardH = 0; }, 90); });
      ro.observe($('#stage')); const wrap = document.querySelector('.wf-wrap'); if (wrap) ro.observe(wrap);
    }
  }
  function bindTimeline() {
    const tl = $('#timeline'), rail = tl.querySelector('.tl-rail'), hover = $('#tlHover'), tip = $('#tlTip');
    const kOf = ev => { const r = rail.getBoundingClientRect(); return clamp((ev.clientX - r.left) / Math.max(1, r.width), 0, 1); };
    const show = (ev, k, visible) => {
      const time = k * DURATION, beat = BEATS.find(b => Math.abs(b.t - time) < 1.7);
      if (tip) {
        if (visible) {
          const h = '<b>' + fmtClock(time) + '</b>' + (beat ? ' · ' + beat.label : '');
          if (tip.__h !== h) { tip.__h = h; tip.innerHTML = h; }
          tip.classList.add('on'); tip.style.left = clamp(ev.clientX, 70, window.innerWidth - 70) + 'px'; tip.style.top = (tl.getBoundingClientRect().top - 4) + 'px';
        } else tip.classList.remove('on');
      }
      if (hover) { hover.style.left = (k * 100) + '%'; hover.style.opacity = visible ? '1' : '0'; }
    };
    tl.addEventListener('pointerdown', ev => { ev.preventDefault(); ev.stopPropagation(); UI.tlDrag = true; try { tl.setPointerCapture(ev.pointerId); } catch (e) { } const k = kOf(ev); seekTo(k * DURATION); show(ev, k, true); hideCoach(); });
    tl.addEventListener('pointermove', ev => { const k = kOf(ev); if (UI.tlDrag) seekTo(k * DURATION); show(ev, k, true); });
    const end = ev => { if (!UI.tlDrag) return; UI.tlDrag = false; show(ev, kOf(ev), false); };
    tl.addEventListener('pointerup', end); tl.addEventListener('pointercancel', () => { UI.tlDrag = false; if (hover) hover.style.opacity = '0'; if (tip) tip.classList.remove('on'); });
    tl.addEventListener('pointerleave', () => { if (!UI.tlDrag) { if (hover) hover.style.opacity = '0'; if (tip) tip.classList.remove('on'); } });
  }
  function bindWaterfall() {
    if (!WF.cv) return;
    WF.cv.addEventListener('pointermove', ev => {
      const r = WF.cv.getBoundingClientRect(), x = ev.clientX - r.left, y = ev.clientY - r.top;
      const hit = WF.hits.find(h => x >= h.x - 3 && x <= h.x + h.w + 3 && y >= h.y - 3 && y <= h.y + h.h + 3);
      UI.wfHover = hit ? hit.call : null;
      const tip = $('#wfTip');
      if (!tip) return;
      if (hit) {
        const c = hit.call, a = AGENTS[c.agent];
        const h = '<b>' + fmtClock(c.t0) + '–' + fmtClock(c.t1) + '</b> · ' + a.cn + ' · ' + escapeHtml(c.tool) + ' · ' + escapeHtml(c.label) + (c.ok ? '' : ' · 异常');
        if (tip.__h !== h) { tip.__h = h; tip.innerHTML = h; }
        tip.classList.add('on');
        tip.style.left = clamp(x + 10, 4, Math.max(4, WF.W - 300)) + 'px';
        tip.style.top = clamp(y - 26, 2, Math.max(2, WF.H - 24)) + 'px';
      } else tip.classList.remove('on');
    });
    WF.cv.addEventListener('pointerleave', () => { UI.wfHover = null; const t = $('#wfTip'); if (t) t.classList.remove('on'); });
    WF.cv.addEventListener('click', ev => { if (UI.wfHover) { seekTo(Math.max(0, UI.wfHover.t0 - 0.05)); hideCoach(); } });
  }
  function bindBlackbox() {
    const bb = $('#blackbox');
    bb.addEventListener('click', ev => {
      const line = ev.target.closest('.bb-line'); if (!line) return;
      const idx = Number(line.dataset.i), e = UI.bbEvents && UI.bbEvents[idx];
      if (e) { seekTo(Math.max(0, e.t - 0.15)); hideCoach(); }
    });
  }
  function onKey(ev) {
    if (ev.target && /INPUT|TEXTAREA|SELECT/.test(ev.target.tagName)) return;
    const k = ev.key;
    if (UI.introOpen && (k === ' ' || k === 'Enter' || k === 'Escape')) { ev.preventDefault(); dismissIntro(true); return; }
    if (k === ' ') { ev.preventDefault(); togglePlay(); }
    else if (k === 'ArrowRight') { ev.preventDefault(); seekTo(sim.t + 2); }
    else if (k === 'ArrowLeft') { ev.preventDefault(); seekTo(sim.t - 2); }
    else if (k === 'v' || k === 'V') cycleView();
    else if (k === '1') setView('sonar'); else if (k === '2') setView('chart'); else if (k === '3') setView('formation');
    else if (k === 'r' || k === 'R') { resetAll(); }
    else if (k === 'a' || k === 'A') { if (stage && stage.ok) { stage.setAuto(!stage.auto); $('#camAuto').classList.toggle('on', stage.auto); UI.lastCamActive = ''; } }
    else if (k === 'q' || k === 'Q') { if (stage && stage.ok) stage.keyOrbit(0.16, 0); }
    else if (k === 'e' || k === 'E') { if (stage && stage.ok) stage.keyOrbit(-0.16, 0); }
    else if (k === '+' || k === '=') { if (stage && stage.ok) stage.keyZoom(0.86); }
    else if (k === '-' || k === '_') { if (stage && stage.ok) stage.keyZoom(1.16); }
    else if (k === 'i' || k === 'I') toggleCodex();
    else if (k === 'm' || k === 'M') $('#btnSound').click();
    else if (k === 'f' || k === 'F') $('#btnFull').click();
    else if (k === 'h' || k === 'H') toggleZen();
    else if (k === 'Escape') { if (document.body.classList.contains('codex-open')) closeCodex(); else if (sim.focus || UI.chartSel) clearAllSelections(); else if (window.AeLive && typeof window.AeLive.requestExit === 'function' && window.AeLive.requestExit()) { } else hideCoach(); }
  }

  /* ============================== INTRO / FILM ============================== */
  function hideIntroHard() {
    UI.introOpen = false; UI.introTimers.forEach(clearTimeout); UI.introTimers = [];
    const el = $('#intro'); if (!el) return;
    el.classList.remove('on', 'out'); el.style.display = 'none'; el.style.opacity = '';
  }
  function showIntro() {
    UI.introOpen = true; sim.playing = false;
    const el = $('#intro'); el.style.display = ''; el.style.opacity = ''; el.classList.remove('out'); el.classList.add('on');
    const ms = (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) ? 1200 : 2900;
    UI.introTimers.push(setTimeout(() => { el.classList.add('out'); }, ms));
    UI.introTimers.push(setTimeout(() => { dismissIntro(true); }, ms + 680));
  }
  function dismissIntro(instant) {
    if (!UI.introOpen) return;
    UI.introOpen = false; UI.introTimers.forEach(clearTimeout); UI.introTimers = [];
    const el = $('#intro');
    if (instant) { el.classList.remove('on', 'out'); el.style.display = 'none'; sim.playing = !sim.film; _lastMs = 0; return; }
    el.classList.add('out');
    UI.introTimers.push(setTimeout(() => { el.classList.remove('on', 'out'); el.style.display = 'none'; sim.playing = !sim.film; _lastMs = 0; }, 640));
  }
  function filmIntro(u) {
    const el = $('#intro'); if (!el) return;
    if (u == null || u < 0) { el.classList.remove('on', 'out'); el.style.display = 'none'; el.style.opacity = ''; return; }
    el.style.display = 'flex'; el.style.opacity = ''; el.classList.remove('out'); el.classList.add('on');
    const o = (a, b) => clamp((u - a) / (b - a), 0, 1), q = s => el.querySelector(s), out = 1 - o(1.85, 2.5);
    const set = (s, v) => { const n = q(s); if (n) n.style.opacity = String(v); };
    set('.i-pre', o(0.1, 0.7) * out); set('.i-cn', o(0.4, 1.2) * out); set('.i-en', o(0.8, 1.4) * out); set('.i-sub', o(1.1, 1.6) * out);
    const cnt = q('.i-cn'); if (cnt) cnt.style.transform = 'translateY(' + ((1 - easeOut(o(0.4, 1.4))) * 26).toFixed(2) + 'px)';
    const ft = q('.intro-foot'); if (ft) ft.style.opacity = String(o(1.2, 1.9) * out); const sk = q('.intro-skip'); if (sk) sk.style.opacity = '0';
    el.style.opacity = String(1 - o(1.95, 2.55));
  }
  function setOutro(a) {
    const el = $('#outro'); if (!el) return;
    if (a == null || a <= 0) { el.style.display = 'none'; el.style.opacity = '0'; return; }
    el.style.display = 'flex'; el.style.opacity = String(clamp(a, 0, 1));
  }
  function setFade(a) { const el = $('#filmfade'); if (el) el.style.opacity = String(clamp(a, 0, 1)); }

  /* ============================== DRAW LOOP / API ============================== */
  function drawAll(dt) {
    const st = S(), t = sim.t, ph = currentPhase(st, t);
    if (stage && stage.ok) stage.frame(dt || 0.016, t, sim, ph);
    fitFx();
    if (stage && stage.ok) { updateLabels(st, t, ph); drawFX(t, st, ph); }
    fitWaterfall(); drawWaterfall(t, st);
    drawGauge(pressureAt(t));
    updateHUD(t, st, ph);
    if (stage && stage.ok) updateCameraDock();
  }
  let _lastMs = 0;
  function loop(ms) {
    requestAnimationFrame(loop);
    const dt = _lastMs ? Math.min(0.05, Math.max(0.001, (ms - _lastMs) / 1000)) : 0.016; _lastMs = ms;
    if (sim.playing && !sim.film && !UI.introOpen) {
      const before = S().applied; let nt = sim.t + dt * sim.speed, wrapped = false;
      if (D.live) {
        D.advanceTo(nt); sim.t = nt;
      } else if (nt >= DURATION) {
        nt = nt % DURATION; D.resetStateTo(nt); wrapped = true;
        UI.lastBB = -1; UI.chartCardKey = ''; UI.lastPhaseKey = ''; UI.lastJobKey = '';
        if (sim.focus || UI.chartSel) { sim.focus = null; UI.chartSel = null; if (stage && stage.ok) stage.clearFocus(); }
        sim.t = nt;
      } else { D.advanceTo(nt); sim.t = nt; }
      if (sim.sound && !wrapped) { const n = S().applied; for (let i = before; i < n; i++) Sound.onEvent(EV[i]); }
    }
    drawAll(dt);
  }
  function setupAPI() {
    window.__ECHO__ = {
      duration: DURATION,
      seek(t) { hideIntroHard(); sim.playing = false; seekTo(clamp(Number(t) || 0, 0, DURATION - 0.001)); drawAll(0); return sim.t; },
      step(dt) {
        let nt = sim.t + (dt == null ? 1 / 30 : dt);
        if (nt >= DURATION) { nt = nt % DURATION; D.resetStateTo(nt); UI.lastBB = -1; UI.chartCardKey = ''; UI.lastPhaseKey = ''; UI.lastJobKey = ''; if (sim.focus || UI.chartSel) { sim.focus = null; UI.chartSel = null; if (stage && stage.ok) stage.clearFocus(); } }
        else D.advanceTo(nt);
        sim.t = nt; drawAll(0); return sim.t;
      },
      setView(v) { hideCoach(); setView(v); drawAll(0); },
      focus(id) { if (id) focusAgentById(id); else clearAllSelections(); drawAll(0); },
      selectTask(id) { selectTask(id); drawAll(0); },
      setPreset(id) { applyPresetUI(id); drawAll(0); },
      play() { hideIntroHard(); sim.playing = true; },
      pause() { sim.playing = false; },
      state() {
        const st = S(), ph = currentPhase(st, sim.t);
        return { t: sim.t, view: sim.view, phase: ph.key, turn: st.turn, step: st.step, focus: sim.focus, chartSel: UI.chartSel, tokens: st.tokens, calls: CALLS.filter(c => c.t0 <= sim.t).length, errors: st.errors, playing: sim.playing, introOpen: UI.introOpen, chartCard: !$('#chartCard').hidden, focusCard: !$('#focusCard').hidden };
      },
      getT() { return sim.t; },
      cam() { return Object.assign({ auto: stage && stage.auto, w: stage && stage.W, h: stage && stage.H, ok: !!(stage && stage.ok) }, stage && stage.ok ? stage.cameraInfo() : {}); },
      resetCam() { resetAll(); drawAll(0); },
      hits() { return { tags: Object.keys(UI.tagPos), nodes: Object.keys(UI.taskAnchor), buoys: UI.buoyHits.length, tagsPos: UI.tagPos, nodesPos: UI.taskAnchor }; },
      hit(x, y) { return stage && stage.ok ? { whale: stage.hitWhale(x, y), node: stage.hitSonarNode(x, y) } : null; },
      points() {
        const out = { whale: null, agents: {}, tasks: {}, formations: {} };
        if (!stage || !stage.ok) return out;
        out.whale = stage.project(whaleMotion(sim.t).center);
        out.anchors = { world: {}, screen: {}, agents: {} };
        for (const key of ['relay', 'heart']) { const w = stage.surfaceWorld('sonar', null, key); out.anchors.world[key] = w; out.anchors.screen[key] = w ? stage.project(w) : null; }
        for (const id of SUB_IDS) { const w = stage.surfaceWorld('sonar', null, id); out.anchors.world[id] = w; out.anchors.screen[id] = w ? stage.project(w) : null; }
        out.surface = (mode, whaleId, which) => { const w = stage.surfaceWorld(mode, whaleId, which); return w ? stage.project(w) : null; };
        for (const id of SUB_IDS) out.agents[id] = stage.project(agentWorldAt(id, sim.t));
        for (const d of TASK_DEFS) out.tasks[d.id] = stage.project(taskWorld(d.id));
        for (const id of AGENT_IDS) { const f = WORLD.formation[id]; out.formations[id] = stage.project([f.pos[0], f.pos[1] + 0.16, f.pos[2]]); }
        out.tags = UI.tagPos; out.nodes = UI.taskAnchor; out.buoys = UI.buoyHits.slice();
        out.waterfall = WF.hits.map(h => ({ x: h.x, y: h.y, w: h.w, h: h.h, t0: h.call.t0, t1: h.call.t1, agent: h.call.agent, tool: h.call.tool, ok: h.call.ok }));
        out.stage = { left: $('#stage').getBoundingClientRect().left, top: $('#stage').getBoundingClientRect().top, w: stage.W, h: stage.H };
        return out;
      },
      snapCam() { if (stage && stage.ok) { const c = stage.cams[stage.mode]; c.yaw = c.gyaw; c.pitch = c.gpitch; c.dist = c.gdist; c.tx = c.gtx; c.ty = c.gty; c.tz = c.gtz; drawAll(0); } },
      intro(on) { if (on) showIntro(); else hideIntroHard(); },
      filmIntro, outro: setOutro, fade: setFade,
      openCodex, closeCodex,
    };
  }
  function boot() {
    initFx();
    stage = new EchoGL($('#gl'));
    if (!stage.ok) { const fb = $('#glFallback'); if (fb) fb.classList.add('on'); console.warn('[ABYSSAL ECHO] WebGL2 init failed', stage.error); }
    const reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    if (stage.ok && reduceMotion) stage.setAuto(false);
    buildDOM();
    const params = new URLSearchParams(location.search);
    sim.film = params.get('film') === '1';
    if (sim.film) document.body.classList.add('film');
    if (params.get('view') && MODES[params.get('view')]) { sim.view = params.get('view'); if (stage.ok) stage.setMode(sim.view); }
    if (params.get('t') != null) sim.t = clamp(parseFloat(params.get('t')) || 0, 0, DURATION - 0.001);
    D.resetStateTo(sim.t);
    syncViewUI();
    measureUI();
    clearHoverState();
    bindUI();
    drawAll(0);
    setupAPI();
    requestAnimationFrame(loop);
    const aeMode = (window.AeLive && typeof window.AeLive.bootMode === 'function') ? window.AeLive.bootMode() : '';
    const liveBoot = aeMode === 'live';
    const skipIntro = liveBoot || sim.film || params.get('nointro') === '1' || params.has('t') || params.has('view');
    if (!skipIntro) { showIntro(); setTimeout(() => hideCoach(), 17500); }
    else { hideIntroHard(); sim.playing = !sim.film; _lastMs = 0; setTimeout(() => hideCoach(), 15000); }
    if (aeMode) {
      try {
        window.AeLive.start({
          rebuildTasks() { buildTaskRows(); buildChartNodes(); UI.chartCardKey = ''; },
          refreshDeliverables() {
            DELIVERABLES.forEach((d, i) => { const b = UI.buoys[i]; if (!b) return; txt(b.name, d.name); txt(b.meta, d.meta); b.el.title = d.name + ' · ' + d.meta; });
          },
          onLiveStart() {
            document.body.classList.add('live-mode');
            UI.lastBB = -1; UI.chartCardKey = ''; UI.lastPhaseKey = ''; UI.lastJobKey = '__live_reset__'; UI.lastAlertKey = '';
            if (sim.focus || UI.chartSel) { sim.focus = null; UI.chartSel = null; if (stage && stage.ok) stage.clearFocus(); }
          },
        });
      } catch (e) { if (window.console) console.warn('[ABYSSAL ECHO] live adapter attach failed', e); }
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
