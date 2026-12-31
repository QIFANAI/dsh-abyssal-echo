/* =====================================================================
   ABYSSAL ECHO v7 · LIVE ADAPTER + EMBED CHROME (plugin screen side)
   ---------------------------------------------------------------------
   Loaded between engine.js and ui.js. Active only when the Host injected
   window.__AE_BOOT__ (i.e. the page is served by /abyssal-echo/screen).
   With boot.mode === 'replay' the original 150s REPLAY theatre plays untouched;
   with boot.mode === 'live' this adapter consumes the Host Telemetry Hub:
     snapshot  GET  {api}/state   -> rebuild every world object
     stream    GET  {api}/stream  -> SSE-ish fetch stream (120ms batches, sinceSeq)
   and feeds real DSH 0.4 session events into the same state machine
   (EchoData.applyEvent) the replay script uses.  No event -> no pulse.
   ===================================================================== */
(function () {
  'use strict';
  var boot = window.__AE_BOOT__ || null;
  var D = window.EchoData;
  if (!boot || !D) {
    window.AeLive = { ready: false, bootMode: function () { return ''; }, requestExit: function () { return false; } };
    return;
  }
  var API = String(boot.api || '/abyssal-echo/api');
  var TOKEN = boot.token || '';
  var EMBED = !!boot.embed;
  var MODE = boot.mode === 'live' ? 'live' : 'replay';
  var LIVE = {
    active: false, sid: boot.sid || '', follow: boot.follow || 'auto', settings: {},
    lastSeq: 0, lastT: 0, localSeq: 0, sessions: [], snap: null,
    hooks: null, abort: null, retryTimer: 0, retryMs: 1000, connected: false,
    switching: false, closing: false, tasksDirty: false, delivDirty: false, status: '',
  };

  function headers() { var h = {}; if (TOKEN) h['x-ae-token'] = TOKEN; return h; }
  function fetchJson(path, opts) {
    opts = opts || {};
    opts.headers = Object.assign({ 'accept': 'application/json' }, headers(), opts.headers || {});
    opts.cache = 'no-store';
    if (!TOKEN) opts.credentials = 'same-origin';
    return fetch(API + path, opts).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
  }
  function shortSid(s) { return String(s || '').replace(/^session-/, '').slice(0, 8).toUpperCase(); }
  function shortTitle(t) {
    var s = String(t || '').replace(/\s+/g, ' ').trim();
    return s.length > 8 ? s.slice(0, 8) + '…' : (s || '任务');
  }
  function famOf(tool) {
    if (D.TOOL_FAM[tool]) return D.TOOL_FAM[tool];
    var n = String(tool || '').toLowerCase();
    if (n.indexOf('subagent') === 0) return 'AGENT';
    if (n.indexOf('web') === 0) return 'WEB';
    if (n.indexOf('team') === 0 || n.indexOf('message') >= 0 || n.indexOf('todo') >= 0 || n.indexOf('ask_user') >= 0 || n.indexOf('wait_agent') >= 0) return 'TEAM';
    if (n.indexOf('deliver') === 0 || n.indexOf('present') >= 0) return 'OUT';
    if (n.indexOf('read') >= 0 || n.indexOf('grep') >= 0 || n.indexOf('glob') >= 0 || n.indexOf('skill') === 0 || n.indexOf('cordis') === 0) return 'READ';
    if (n.indexOf('write') >= 0 || n.indexOf('edit') >= 0 || n.indexOf('patch') >= 0) return 'WRITE';
    return 'EXEC';
  }
  function pushPressure(t, raw) {
    var pct = Math.max(0, Math.min(100, Math.round((Number(raw) || 0) * 10) / 10));
    D.liveInfo.pressure = pct;
    var K = D.CTX_KEYS;
    var tt = Math.max(Number(t) || 0, K[K.length - 1][0] + 0.001);
    K.push([tt, pct]);
    if (K.length > 96) K.splice(0, K.length - 96);
  }

  /* ------------------------------------------------------------ world reset */
  function applyPlaceholders() {
    D.live = true;
    for (var i = 0; i < D.SUB_IDS.length; i++) {
      var sid = D.SUB_IDS[i];
      D.AGENTS[sid].spawn = Infinity;
      D.AGENTS[sid].desc = '子代理 · 等待派单';
      D.AGENTS[sid].lastAct = '';
    }
    D.AGENTS.kun.spawn = 0;
    D.AGENTS.kun.desc = '主代理 · 当前会话';
    for (var k = 0; k < D.TASK_DEFS.length; k++) {
      var d = D.TASK_DEFS[k];
      d.hidden = true; d.title = '待命'; d.short = '待命'; d.owner = 'kun'; d.deps = []; d.desc = ''; d.created = 0; d.start = 0; d.end = 0; d._s = 0;
      D.TASK_SHORT[d.id] = '待命';
    }
    for (var j = 0; j < D.DELIVERABLES.length; j++) D.DELIVERABLES[j] = { name: '—', meta: '待命', short: '—' };
  }
  function resetWorld() {
    D.live = true;
    D.EV.length = 0; D.CALLS.length = 0;
    for (var k in D.CALL_BY_ID) { if (Object.prototype.hasOwnProperty.call(D.CALL_BY_ID, k)) delete D.CALL_BY_ID[k]; }
    LIVE.localSeq = 0; LIVE.lastT = 0; LIVE.tasksDirty = false; LIVE.delivDirty = false;
    applyPlaceholders();
    D.CTX_KEYS.length = 0; D.CTX_KEYS.push([0, 0]);
    D.liveInfo.pressure = 0; D.liveInfo.ctxWindow = 128000;
    D.setMission(''); D.setModelName('DeepSeek');
    D.resetStateTo(0);
    D.sim.playing = true; D.sim.speed = 1; D.sim.film = false;
    if (LIVE.hooks) { LIVE.hooks.rebuildTasks(); LIVE.hooks.refreshDeliverables(); }
  }

  /* ------------------------------------------------------------ echo ingest */
  function ingest(e, silent) {
    if (!e || !e.type) return;
    var t = Number(e.t) || 0;
    if (e.type === 'meta') {
      if (e.title != null && e.title !== '') D.setMission(String(e.title).slice(0, 120));
      if (e.model) D.setModelName(String(e.model).slice(0, 48));
      if (e.contextWindow) D.liveInfo.ctxWindow = Number(e.contextWindow) || 128000;
      if (e.sid) { D.liveInfo.session = e.sid; D.setSessionId(shortSid(e.sid)); }
      return;
    }
    if (e.type === 'label') {
      var la = D.AGENTS[e.agent];
      if (la) { la.desc = e.desc || ('子代理 · ' + (e.label || '入列')); if (la.spawned) la.lastAct = '入列 · ' + la.desc; }
      return;
    }
    if (e.type === 'pressure') { pushPressure(t, e.pct); return; }

    if (e.type === 'spawn') {
      var ag = D.AGENTS[e.agent];
      if (!ag) return;
      if (e.label) ag.desc = '子代理 · ' + e.label;
      ag.spawn = Math.min(Number(ag.spawn), t);
    } else if (e.type === 'tool/call') {
      if (!D.CALL_BY_ID[e.id]) {
        var c = { id: e.id, idx: ++LIVE.localSeq, t0: t, t1: Infinity, agent: e.agent, tool: e.tool, fam: famOf(e.tool), label: e.label || e.tool, ok: true };
        D.CALLS.push(c); D.CALL_BY_ID[e.id] = c;
      }
    } else if (e.type === 'tool/result') {
      var c2 = D.CALL_BY_ID[e.id];
      if (!c2) {
        c2 = { id: e.id, idx: ++LIVE.localSeq, t0: Math.max(0, t - (Number(e.dur) || 0.3)), t1: t, agent: e.agent, tool: e.tool, fam: famOf(e.tool), label: e.label || e.tool, ok: e.ok !== false };
        D.CALLS.push(c2); D.CALL_BY_ID[e.id] = c2;
      }
      c2.t1 = Math.max(c2.t0 + 0.02, t); c2.ok = e.ok !== false;
      if (D.CALLS.length > 600) { D.CALLS.splice(0, 200); }
    } else if (e.type === 'task') {
      var def = null;
      for (var i = 0; i < D.TASK_DEFS.length; i++) if (D.TASK_DEFS[i].id === e.id) def = D.TASK_DEFS[i];
      if (def) {
        if (e.state === 'deleted' || !e.title) { def.hidden = true; def._s = 0; }
        else {
          def.hidden = false; def.title = e.title; def.short = e.short || shortTitle(e.title); D.TASK_SHORT[def.id] = def.short;
          def.owner = D.AGENTS[e.owner] ? e.owner : 'kun';
          def.deps = Array.isArray(e.deps) ? e.deps : [];
          def.desc = e.desc || '';
          if (def.created === 0) def.created = t;
          if (e.state === 'in_progress' && !def._s) def._s = t;
          def.start = def._s || t; def.end = t;
        }
        LIVE.tasksDirty = true;
      }
    } else if (e.type === 'deliverables/presented') {
      var items = (e.items && e.items.length) ? e.items : [];
      for (var j = 0; j < 4; j++) {
        var it = items[j] || { name: '—', meta: '—', short: '—' };
        D.DELIVERABLES[j] = { name: it.name || '—', meta: it.meta || '交付物', short: it.short || '—' };
      }
      LIVE.delivDirty = true;
    } else if (e.type === 'turn/end') {
      /* close dangling live calls of the ending unit softly so it never stays stuck in TOOL CALL */
      for (var q = 0; q < D.CALLS.length; q++) { var cc = D.CALLS[q]; if (!isFinite(cc.t1) && (!e.agent || cc.agent === e.agent)) { cc.t1 = Math.max(cc.t0 + 0.02, t); cc.ok = true; } }
    }

    var m = {};
    for (var key in e) if (Object.prototype.hasOwnProperty.call(e, key)) m[key] = e[key];
    m.t = Math.max(t, LIVE.lastT + 0.0005);
    LIVE.lastT = m.t;
    D.EV.push(m);
    if (D.EV.length > 6000) { var cut = 1500; D.EV.splice(0, cut); var stt = D.getState(); if (stt.applied >= cut) stt.applied -= cut; else stt.applied = 0; }
    if (!silent) {
      if (LIVE.tasksDirty && LIVE.hooks) { LIVE.tasksDirty = false; LIVE.hooks.rebuildTasks(); }
      if (LIVE.delivDirty && LIVE.hooks) { LIVE.delivDirty = false; LIVE.hooks.refreshDeliverables(); }
    }
  }

  /* ------------------------------------------------------------ snapshot */
  function applySnapshot(snap) {
    resetWorld();
    if (!snap) {
      LIVE.snap = null; LIVE.lastSeq = 0;
      D.setMission('LIVE 遥测 · 等待会话事件'); D.setModelName('DeepSeek · 待命');
      D.sim.t = 0; D.advanceTo(0);
      setStatus('idle'); updateChrome();
      return;
    }
    LIVE.snap = snap; LIVE.sid = snap.sid || LIVE.sid;
    D.liveInfo.liveSince = snap.liveSince || 0; D.liveInfo.session = snap.sid || '';
    D.setSessionId(shortSid(snap.sid));
    if (snap.contextWindow) D.liveInfo.ctxWindow = Number(snap.contextWindow) || 128000;
    if (snap.title) D.setMission(String(snap.title).slice(0, 120));
    else D.setMission('LIVE · ' + shortSid(snap.sid));
    if (snap.model) D.setModelName(String(snap.model).slice(0, 48));
    var evs = snap.echoEvents || [];
    for (var i = 0; i < evs.length; i++) ingest(evs[i], true);
    LIVE.tasksDirty = false; LIVE.delivDirty = false;
    if (LIVE.hooks) { LIVE.hooks.rebuildTasks(); LIVE.hooks.refreshDeliverables(); }
    LIVE.lastSeq = Number(snap.seq) || 0;
    D.sim.t = Math.max(Number(snap.nowT) || 0, LIVE.lastT);
    D.advanceTo(D.sim.t);
    setStatus('live'); updateChrome();
  }

  /* ------------------------------------------------------------ transport */
  function scheduleRetry(ms, fn) {
    if (LIVE.retryTimer) clearTimeout(LIVE.retryTimer);
    LIVE.retryTimer = setTimeout(function () { LIVE.retryTimer = 0; if (!LIVE.closing) fn(); }, ms);
  }
  function closeStream() {
    if (LIVE.abort) { try { LIVE.abort.abort(); } catch (e) { /* ignore */ } LIVE.abort = null; }
    LIVE.connected = false;
  }
  function refresh() {
    setStatus('connecting');
    var q = '/state' + (TOKEN ? '' : ('?sid=' + encodeURIComponent(LIVE.sid || '') + '&follow=' + encodeURIComponent(LIVE.follow || 'auto')));
    return fetchJson(q).then(function (st) {
      LIVE.settings = st.settings || {};
      LIVE.sessions = st.sessions || [];
      if (!TOKEN) { if (st.follow) LIVE.follow = st.follow; if (st.sid) LIVE.sid = st.sid; }
      applySnapshot(st.snap || null);
      openStream();
    }).catch(function () {
      setStatus('offline');
      scheduleRetry(LIVE.retryMs, refresh);
      LIVE.retryMs = Math.min(8000, LIVE.retryMs * 2);
    });
  }
  function switchTo(sid) {
    if (LIVE.switching || !sid) return;
    LIVE.switching = true; closeStream();
    LIVE.sid = sid; LIVE.lastSeq = 0;
    var q = '/state' + (TOKEN ? '' : ('?sid=' + encodeURIComponent(sid) + '&follow=' + encodeURIComponent(LIVE.follow || 'auto')));
    fetchJson(q).then(function (st) {
      LIVE.settings = st.settings || {}; LIVE.sessions = st.sessions || [];
      applySnapshot(st.snap || null);
      LIVE.switching = false; openStream();
    }).catch(function () {
      LIVE.switching = false; scheduleRetry(1500, refresh);
    });
  }
  function handleFrame(frame) {
    var lines = frame.split(/\r?\n/);
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      if (line.indexOf('data:') !== 0) continue;
      var msg; try { msg = JSON.parse(line.slice(5).trim()); } catch (e) { continue; }
      if (msg.type === 'echo') {
        if (typeof msg.seq === 'number') { if (msg.seq <= LIVE.lastSeq) continue; LIVE.lastSeq = msg.seq; }
        if (LIVE.sid && msg.sid === LIVE.sid) ingest(msg.e, false);
      } else if (msg.type === 'focus') {
        if (!TOKEN && LIVE.follow === 'auto' && msg.sid && msg.sid !== LIVE.sid) switchTo(msg.sid);
      } else if (msg.type === 'settings') {
        var ns = msg.settings || {};
        if ((ns.dataSource && ns.dataSource !== MODE) || (!TOKEN && ns.follow && ns.follow !== LIVE.follow)) { try { location.reload(); } catch (e) { /* ignore */ } }
        LIVE.settings = ns;
      } else if (msg.type === 'gap') {
        if (!LIVE.switching) refresh();
      }
    }
  }
  function openStream() {
    closeStream();
    if (LIVE.closing) return;
    var ctl = new AbortController(); LIVE.abort = ctl;
    var q = '/stream?sinceSeq=' + LIVE.lastSeq + (TOKEN ? '' : ('&sid=' + encodeURIComponent(LIVE.sid || '')));
    var h = headers(); h['accept'] = 'text/event-stream';
    var opts = { headers: h, signal: ctl.signal, cache: 'no-store' };
    if (!TOKEN) opts.credentials = 'same-origin';
    fetch(API + q, opts).then(function (res) {
      if (!res.ok || !res.body) throw new Error('stream HTTP ' + res.status);
      LIVE.connected = true; LIVE.retryMs = 1000; setStatus('live');
      var reader = res.body.getReader(), dec = new TextDecoder(), buf = '';
      function pump() {
        return reader.read().then(function (r) {
          if (r.done) throw new Error('stream end');
          buf += dec.decode(r.value, { stream: true });
          var idx;
          while ((idx = buf.indexOf('\n\n')) >= 0) {
            var frame = buf.slice(0, idx); buf = buf.slice(idx + 2);
            if (frame) handleFrame(frame);
          }
          return pump();
        });
      }
      return pump();
    }).catch(function () {
      if (ctl.signal.aborted || LIVE.closing) return;
      LIVE.connected = false; setStatus('reconnect');
      scheduleRetry(LIVE.retryMs, refresh);
      LIVE.retryMs = Math.min(8000, LIVE.retryMs * 2);
    });
  }

  /* ------------------------------------------------------------ embed chrome */
  var TAGS = {
    replay: ['REPLAY', '演示回放'],
    live: ['LIVE', '实时接入'],
    connecting: ['SYNC', '连接中…'],
    reconnect: ['SYNC', '重连中…'],
    offline: ['OFFLINE', '连接中断'],
    idle: ['LIVE', '等待会话'],
  };
  function setStatus(s) { LIVE.status = s; if (MODE === 'live') paintMeta(); updateChrome(); }
  function $(s) { return document.querySelector(s); }
  function postSettings(patch) {
    if (TOKEN) return Promise.reject(new Error('read-only screen'));
    return fetchJson('/settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(patch) });
  }
  function paintMeta() {
    try {
      var ms = document.getElementById('mSession');
      if (ms) ms.textContent = 'SESSION ' + (D.liveInfo.session ? shortSid(D.liveInfo.session) : 'LIVE');
      var mw = document.getElementById('mWork'); if (mw) mw.textContent = 'DSH · 实时会话';
      var mc = document.querySelector('.model-chip b'); if (mc && D.MODEL_NAME) mc.textContent = D.MODEL_NAME;
      var me = document.querySelector('.model-chip em'); if (me) me.textContent = 'LIVE';
      var sl = document.getElementById('stageLink'); if (sl) sl.textContent = 'ECHO LINK · LIVE · DSH';
    } catch (e) { /* cosmetic only */ }
  }
  function updateChrome() {
    if (MODE === 'live') paintMeta();
    if (!EMBED) return;
    var mode = MODE === 'live' ? (LIVE.status || 'connecting') : 'replay';
    var tag = TAGS[mode] || TAGS.replay;
    var el = $('#aeTag');
    if (el) { el.className = 'ae-tag ae-' + mode; el.innerHTML = '<i></i><b>' + tag[0] + '</b><em>' + tag[1] + '</em>'; }
    var sb = $('#aeSwitchBtn'); if (sb) sb.textContent = MODE === 'live' ? '切到回放' : '接入实时';
    var btn = $('#aeSessionBtn');
    if (btn) {
      btn.style.display = MODE === 'live' && !TOKEN ? '' : 'none';
      var cur = null;
      for (var i = 0; i < LIVE.sessions.length; i++) if (LIVE.sessions[i].id === LIVE.sid) cur = LIVE.sessions[i];
      var txt = LIVE.follow === 'auto' ? '会话 · 自动跟随' : ('会话 · ' + (cur && cur.title ? String(cur.title).slice(0, 10) : shortSid(LIVE.sid)));
      btn.textContent = txt + ' ▾';
    }
  }
  function closeMenu() { var m = $('#aeMenu'); if (m) m.hidden = true; }
  function openMenu(anchor) {
    var m = $('#aeMenu'); if (!m) return;
    var items = [];
    items.push({ id: 'auto', title: '自动跟随当前会话', sub: '最近活跃的根会话', sel: LIVE.follow === 'auto' });
    items.push({ id: '__head', head: '实时根会话' });
    for (var i = 0; i < LIVE.sessions.length; i++) {
      var s = LIVE.sessions[i];
      items.push({ id: s.id, title: s.title || ('会话 ' + shortSid(s.id)), sub: shortSid(s.id) + ' · ' + (s.events || 0) + ' 事件 · ' + relTime(s.updatedAt), sel: LIVE.follow === s.id });
    }
    m.innerHTML = items.map(function (it) {
      if (it.head) return '<div class="ae-menu-head">' + it.head + '</div>';
      return '<button type="button" class="ae-menu-item' + (it.sel ? ' sel' : '') + '" data-follow="' + esc(it.id) + '"><b>' + esc(it.title) + '</b><span>' + esc(it.sub) + '</span></button>';
    }).join('');
    m.hidden = false;
    var btns = m.querySelectorAll('button[data-follow]');
    for (var j = 0; j < btns.length; j++) {
      btns[j].addEventListener('click', function (ev) {
        ev.stopPropagation();
        var v = this.getAttribute('data-follow');
        postSettings({ follow: v }).then(function () { location.reload(); }, function () { closeMenu(); });
      });
    }
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function relTime(ts) {
    var d = Date.now() - (Number(ts) || 0);
    if (d < 0) d = 0;
    if (d < 60000) return '刚刚';
    if (d < 3600000) return Math.round(d / 60000) + ' 分钟前';
    if (d < 86400000) return Math.round(d / 3600000) + ' 小时前';
    return Math.round(d / 86400000) + ' 天前';
  }
  function renderEmbed() {
    if (!EMBED) return;
    document.body.classList.add('ae-embed');
    var host = document.querySelector('.topbar .top-right');
    if (!host) return;
    var ctl = document.createElement('div');
    ctl.className = 'ae-ctl'; ctl.id = 'aeCtl';
    ctl.innerHTML = '<span class="ae-tag" id="aeTag"></span>' +
      '<button type="button" class="ae-btn" id="aeSessionBtn" title="选择接入哪个会话">会话 · 自动跟随 ▾</button>' +
      '<button type="button" class="ae-btn ae-switch" id="aeSwitchBtn" title="切换实时接入 / 回放演示">' + (MODE === 'live' ? '切到回放' : '接入实时') + '</button>' +
      '<button type="button" class="ae-btn ae-exit" id="aeExitBtn" title="退出大屏 (Esc)">✕ 退出</button>';
    host.insertBefore(ctl, host.firstChild);
    var menu = document.createElement('div'); menu.className = 'ae-menu'; menu.id = 'aeMenu'; menu.hidden = true; document.body.appendChild(menu);
    $('#aeExitBtn').addEventListener('click', function () { requestExit(); });
    $('#aeSwitchBtn').addEventListener('click', function () {
      var target = MODE === 'live' ? 'replay' : 'live';
      this.disabled = true; this.textContent = '切换中…';
      postSettings({ dataSource: target }).then(function () { location.reload(); }, function () { this.disabled = false; });
    });
    $('#aeSessionBtn').addEventListener('click', function (ev) {
      ev.stopPropagation();
      var m = $('#aeMenu'); if (!m.hidden) { m.hidden = true; return; }
      if (!LIVE.sessions.length) { fetchJson('/state' + (TOKEN ? '' : '?follow=' + encodeURIComponent(LIVE.follow || 'auto'))).then(function (st) { LIVE.sessions = st.sessions || []; openMenu(); }, function () { }); }
      else openMenu();
    });
    document.addEventListener('click', closeMenu);
    if (MODE === 'live') {
      var fl = document.querySelector('.t-left');
      if (fl) fl.innerHTML = '<span class="t-live"><i></i>ECHO LINK</span><span class="t-sep">/</span><span>LIVE</span><span class="t-sep">/</span><span id="aeLiveClock">REAL-TIME</span>';
      var stp = $('#statusPill');
      if (stp) { stp.title = 'DSH 实时会话事件流'; stp.innerHTML = '<i></i><div><b>LIVE</b><span>实时接入</span></div>'; }
      var sub = document.querySelector('.m-sub .m-mode'); if (sub) sub.textContent = 'LIVE TELEMETRY';
    }
    updateChrome();
  }
  function requestExit() {
    if (!EMBED) return false;
    try { window.parent.postMessage({ ae: 1, type: 'exit' }, '*'); } catch (e) { /* ignore */ }
    return true;
  }

  /* ------------------------------------------------------------ public */
  function start(hooks) {
    LIVE.hooks = hooks || null;
    renderEmbed();
    if (boot.sound) { var sb = document.getElementById('btnSound'); if (sb && !sb.classList.contains('on')) { try { sb.click(); } catch (e) { /* ignore */ } } }
    if (boot.motion === 'reduce') { try { document.documentElement.classList.add('ae-reduce'); } catch (e) { /* ignore */ } }
    if (MODE !== 'live') return;             // replay: the untouched 150s theatre keeps playing
    LIVE.active = true;
    applyPlaceholders();
    if (LIVE.hooks) LIVE.hooks.onLiveStart();
    resetWorld();
    D.sim.t = 0.001; D.advanceTo(D.sim.t);
    refresh();
  }
  window.addEventListener('pagehide', function () { LIVE.closing = true; closeStream(); });
  window.AeLive = {
    ready: true,
    bootMode: function () { return MODE; },
    start: start,
    requestExit: requestExit,
    status: function () { return { mode: MODE, status: LIVE.status, sid: LIVE.sid, follow: LIVE.follow, lastSeq: LIVE.lastSeq, connected: LIVE.connected, sessions: LIVE.sessions.length, events: D.EV.length, boot: boot }; },
    _ingest: ingest,
  };
})();
