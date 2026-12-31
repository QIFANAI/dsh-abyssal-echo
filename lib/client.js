/* dsh-abyssal-echo — Web Client half.
 * Registers:
 *   shell.overlay    → floating launcher pill (bottom-right) + fullscreen iframe overlay (same-origin /abyssal-echo/screen)
 *   settings.section → 「深渊回响 · 作战大屏」settings page (live/replay data-source switch, session follow, privacy, sound, motion, launcher, hotkey, blackbox, 2nd screen ticket)
 * The overlay iframe runs the single-file WebGL2 command deck; closing it unmounts the iframe (rAF + SSE stop immediately).
 */
window.__ModuleLoader__.load({
  id: 'dsh-abyssal-echo',
  factory: function (require) {
    var React = require('react');
    var h = React.createElement;
    var VERSION = '1.0.0';
    var DEFAULTS = { enabled: true, dataSource: 'live', follow: 'auto', privacy: 'standard', sound: false, motion: 'full', launcher: true, hotkey: true, blackbox: true };

    /* ---------- base url resolution (web root, prefix proxy, Desktop dsh-app:// and file://) ---------- */
    function baseUrl() {
      var loc = window.location;
      try {
        if (loc.protocol === 'dsh-app:') return loc.origin + '/';
        if (loc.protocol === 'http:' || loc.protocol === 'https:') {
          var p = loc.pathname || '/';
          if (p !== '/' && /\/$/.test(p)) return loc.origin + p;
          return loc.origin + '/';
        }
      } catch (e) { /* ignore */ }
      return './';
    }
    function pluginUrl(path) { return baseUrl() + 'abyssal-echo/' + path; }

    /* ---------- tiny shared store ---------- */
    var store = {
      settings: null, sessions: [], serverVersion: '', dshVersion: '', offline: false,
      overlayOpen: false, overlayKey: 0, lastError: '', listeners: [],
    };
    function emit() { store.listeners.slice().forEach(function (fn) { try { fn() } catch (e) { /* ignore */ } }) }
    function useStore() {
      var t = React.useState(0);
      React.useEffect(function () {
        var fn = function () { t[1](Date.now()) };
        store.listeners.push(fn);
        return function () { var i = store.listeners.indexOf(fn); if (i >= 0) store.listeners.splice(i, 1) };
      }, []);
      return store;
    }
    function fetchJson(path, opts) {
      opts = opts || {}; opts.cache = 'no-store'; opts.credentials = 'same-origin';
      opts.headers = Object.assign({ 'accept': 'application/json' }, opts.headers || {});
      return fetch(pluginUrl(path), opts).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      });
    }
    function loadSettings() {
      return fetchJson('api/state').then(function (j) {
        if (j && j.settings) {
          store.settings = j.settings; store.sessions = j.sessions || []; store.serverVersion = j.version || '';
          store.dshVersion = j.dshVersion || ''; store.offline = false; store.lastError = '';
          emit();
        }
        return j;
      }).catch(function (e) {
        store.offline = true; store.lastError = String((e && e.message) || e); emit(); return null;
      });
    }
    function postSettings(patch) {
      return fetchJson('api/settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(patch || {}) })
        .then(function (j) {
          if (j && j.settings) { store.settings = j.settings; store.offline = false; store.lastError = ''; emit(); }
          return j;
        });
    }
    function openOverlay() {
      if (store.overlayOpen) return;
      store.overlayOpen = true; store.overlayKey += 1; emit();
      try { document.documentElement.classList.add('ae-overlay-open'); } catch (e) { /* ignore */ }
    }
    function closeOverlay() {
      if (!store.overlayOpen) return;
      store.overlayOpen = false; emit();
      try { document.documentElement.classList.remove('ae-overlay-open'); } catch (e) { /* ignore */ }
      loadSettings();
    }
    function toggleOverlay() { if (store.overlayOpen) closeOverlay(); else openOverlay(); }
    function screenSrc() { return pluginUrl('screen?embed=1&v=' + VERSION + '&t=' + Date.now()); }

    /* ---------- styles ---------- */
    var CSS = [
      '.ae-launcher{position:fixed;right:22px;bottom:22px;z-index:2147483100;display:inline-flex;align-items:center;gap:9px;height:44px;padding:0 15px 0 12px;border-radius:999px;border:1px solid rgba(94,231,255,.42);background:linear-gradient(135deg,rgba(6,26,44,.96),rgba(10,18,40,.96));color:#e9fbff;font-family:system-ui,-apple-system,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;font-size:13px;font-weight:600;letter-spacing:.06em;cursor:pointer;box-shadow:0 8px 28px rgba(0,8,18,.55),0 0 0 1px rgba(94,231,255,.1),0 0 24px rgba(60,190,255,.22);transition:transform .18s ease,box-shadow .18s ease,border-color .18s ease}',
      '.ae-launcher:hover{transform:translateY(-2px);border-color:rgba(124,240,255,.8);box-shadow:0 12px 34px rgba(0,8,18,.62),0 0 34px rgba(60,200,255,.4)}',
      '.ae-launcher:active{transform:translateY(0)}',
      '.ae-launcher svg{width:26px;height:26px;flex:none;filter:drop-shadow(0 0 6px rgba(94,231,255,.55))}',
      '.ae-launcher-txt{display:flex;flex-direction:column;align-items:flex-start;line-height:1.12}',
      '.ae-launcher-txt b{font-size:12.5px;letter-spacing:.1em}',
      '.ae-launcher-txt span{font-family:ui-monospace,Consolas,monospace;font-size:8px;font-weight:500;letter-spacing:.14em;color:#7fd8f2;opacity:.9}',
      '.ae-launcher-dot{width:7px;height:7px;border-radius:50%;background:#5af2c4;box-shadow:0 0 8px #5af2c4;animation:aePulse 2s infinite}',
      '.ae-launcher-dot.off{background:#8fb6c9;box-shadow:none}',
      '.ae-launcher-dot.replay{background:#ffc06b;box-shadow:0 0 8px #ffc06b}',
      '@keyframes aePulse{0%,100%{opacity:1}50%{opacity:.45}}',
      '.ae-overlay{position:fixed;inset:0;z-index:2147483200;background:#02070d}',
      '.ae-overlay iframe{position:absolute;inset:0;width:100%;height:100%;border:0;display:block;background:#02070d}',
      '.ae-overlay-x{position:absolute;top:8px;right:8px;z-index:5;width:34px;height:34px;border-radius:9px;border:1px solid rgba(255,111,145,.4);background:rgba(20,8,14,.78);color:#ffd5de;font-size:15px;line-height:1;cursor:pointer;opacity:.55;transition:opacity .18s ease,background .18s ease}',
      '.ae-overlay-x:hover{opacity:1;background:rgba(70,18,32,.92)}',
      'html.ae-overlay-open body{overflow:hidden!important}',
      /* settings page */
      '.ae-set{max-width:820px;margin:0 auto;padding:8px 4px 40px;color:var(--dsw-alias-label-primary,#e8f2fa);font-size:13px;line-height:1.6}',
      '.ae-set-hero{position:relative;overflow:hidden;border-radius:16px;padding:22px 24px;margin-bottom:16px;border:1px solid rgba(94,231,255,.22);background:radial-gradient(120% 140% at 0% 0%,rgba(24,92,140,.5),rgba(7,22,40,.85) 55%,rgba(5,12,24,.92))}',
      '.ae-set-hero h2{margin:0 0 4px;font-size:20px;letter-spacing:.08em;color:#f2fcff}',
      '.ae-set-hero .en{font-family:ui-monospace,Consolas,monospace;font-size:9px;letter-spacing:.22em;color:#7fd8f2;margin-bottom:10px}',
      '.ae-set-hero p{margin:0;color:var(--dsw-alias-label-secondary,#a9c2d6);max-width:640px}',
      '.ae-set-chips{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px}',
      '.ae-chip{display:inline-flex;align-items:center;gap:6px;height:26px;padding:0 10px;border-radius:999px;border:1px solid rgba(110,190,240,.2);background:rgba(4,14,26,.55);font-family:ui-monospace,Consolas,monospace;font-size:10px;letter-spacing:.06em;color:#bfe2f5}',
      '.ae-chip i{width:6px;height:6px;border-radius:50%;background:#5be8ff;box-shadow:0 0 8px #5be8ff}',
      '.ae-chip.live{border-color:rgba(90,242,196,.36);color:#9ff5dc}.ae-chip.live i{background:#5af2c4;box-shadow:0 0 8px #5af2c4}',
      '.ae-chip.replay{border-color:rgba(255,192,107,.36);color:#ffd79b}.ae-chip.replay i{background:#ffc06b;box-shadow:0 0 8px #ffc06b}',
      '.ae-set-group{margin-top:16px}',
      '.ae-set-group>h3{margin:0 0 8px 2px;font-size:11px;font-weight:600;letter-spacing:.14em;color:var(--dsw-alias-label-secondary,#93b0c6);text-transform:uppercase}',
      '.ae-panel{border-radius:14px;border:1px solid rgba(120,170,215,.16);background:rgba(9,20,34,.42);overflow:hidden}',
      '.ae-row{display:flex;align-items:center;justify-content:space-between;gap:18px;padding:13px 16px;border-top:1px solid rgba(120,170,215,.1)}',
      '.ae-row:first-child{border-top:0}',
      '.ae-row-main{min-width:0;flex:1}',
      '.ae-row-label{font-size:13.5px;font-weight:600;color:var(--dsw-alias-label-primary,#e8f2fa);display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
      '.ae-row-hint{margin:3px 0 0;font-size:12px;color:var(--dsw-alias-label-secondary,#93aec4)}',
      '.ae-badge{font-family:ui-monospace,Consolas,monospace;font-size:9px;letter-spacing:.1em;padding:1px 6px;border-radius:5px;border:1px solid rgba(94,231,255,.35);color:#8fe8ff;background:rgba(94,231,255,.08)}',
      '.ae-seg{display:inline-flex;padding:3px;border-radius:10px;border:1px solid rgba(112,190,240,.18);background:rgba(4,14,26,.6);flex:none}',
      '.ae-seg button{height:28px;padding:0 12px;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary,#9db8cc);font-size:12px;font-weight:600;cursor:pointer;white-space:nowrap;transition:all .16s ease}',
      '.ae-seg button:hover{color:#eafaff}',
      '.ae-seg button.on{background:linear-gradient(160deg,rgba(52,164,220,.5),rgba(44,92,210,.42));color:#f4fdff;box-shadow:0 2px 10px rgba(20,120,200,.28),inset 0 1px 0 rgba(255,255,255,.14)}',
      '.ae-seg button:disabled{opacity:.5;cursor:default}',
      '.ae-switch{position:relative;flex:none;width:44px;height:24px;border-radius:999px;border:1px solid rgba(120,180,225,.25);background:rgba(4,14,26,.7);cursor:pointer;transition:all .18s ease;padding:0}',
      '.ae-switch i{position:absolute;top:2px;left:2px;width:18px;height:18px;border-radius:50%;background:#84a3ba;transition:all .18s ease}',
      '.ae-switch.on{border-color:rgba(94,231,255,.55);background:rgba(30,130,180,.5)}',
      '.ae-switch.on i{left:22px;background:#eafcff;box-shadow:0 0 10px rgba(94,231,255,.8)}',
      '.ae-select{height:32px;min-width:170px;max-width:260px;border-radius:9px;border:1px solid rgba(112,190,240,.22);background:rgba(4,14,26,.7);color:#e8f6ff;font-size:12px;padding:0 8px;flex:none}',
      '.ae-tools{display:flex;flex-wrap:wrap;gap:8px;padding:13px 16px}',
      '.ae-btn{height:34px;padding:0 14px;border-radius:9px;border:1px solid rgba(112,190,240,.22);background:rgba(6,18,32,.62);color:#d7effc;font-size:12.5px;font-weight:600;cursor:pointer;transition:all .16s ease}',
      '.ae-btn:hover{border-color:rgba(94,231,255,.5);background:rgba(14,44,66,.8)}',
      '.ae-btn.primary{border-color:rgba(94,231,255,.55);background:linear-gradient(160deg,rgba(38,144,200,.62),rgba(36,78,190,.55));color:#f4fdff}',
      '.ae-btn:disabled{opacity:.5;cursor:default}',
      '.ae-ticket{margin:0 16px 14px;padding:10px 12px;border-radius:10px;border:1px dashed rgba(94,231,255,.32);background:rgba(4,14,26,.5);font-size:12px;color:#b8dcee;word-break:break-all}',
      '.ae-ticket code{font-family:ui-monospace,Consolas,monospace;font-size:11px;color:#9beaff}',
      '.ae-ticket a{color:#7fe6ff;font-weight:600;margin-left:8px}',
      '.ae-msg{padding:8px 16px 12px;font-size:12px;color:var(--dsw-alias-label-secondary,#93aec4)}',
      '.ae-msg.err{color:#ff8fa8}',
      /* dark fallback for launcher icon */
      '.ae-ico{display:inline-block;vertical-align:middle}',
    ].join('\n');
    function ensureStyle() {
      var id = 'abyssal-echo-client-css';
      var el = document.getElementById(id);
      if (!el) { el = document.createElement('style'); el.id = id; el.textContent = CSS; document.head.appendChild(el); }
    }

    var WHALE = h('svg', { viewBox: '0 0 64 64', fill: 'none', 'aria-hidden': 'true' },
      h('defs', null, h('linearGradient', { id: 'aeLg', x1: '10', y1: '20', x2: '54', y2: '48', gradientUnits: 'userSpaceOnUse' },
        h('stop', { stopColor: '#d9f7ff' }), h('stop', { offset: '.5', stopColor: '#5ee7ff' }), h('stop', { offset: '1', stopColor: '#8a7dff' }))),
      h('circle', { cx: '32', cy: '32', r: '26', stroke: '#5be8ff', strokeOpacity: '.3' }),
      h('path', { d: 'M8 36c7-8 15-9 22.6-2.6 3.2 2.8 6 3.4 10.4 1.2-1.1 5.6-5 9.4-11.4 9.8-8 .5-15-2.6-21.6-8.4Z', fill: 'url(#aeLg)' }),
      h('path', { d: 'M41.5 35c3.8-5.4 8.8-8.6 14.5-9.6-2.3 5.4-5.4 9.4-10 11.8-1.2-1.2-2.6-2-4.5-2.2Z', fill: '#7edcff', opacity: '.9' }),
      h('circle', { cx: '20', cy: '37.2', r: '1.7', fill: '#04121e' }));

    /* ---------- slot: launcher + overlay ---------- */
    function OverlayRoot() {
      useStore();
      var s = store.settings || DEFAULTS;
      var enabled = s.enabled !== false;
      var hotkey = s.hotkey !== false;
      React.useEffect(function () {
        function onKey(ev) {
          var k = ev.key || '';
          if (enabled && hotkey && (ev.ctrlKey || ev.metaKey) && ev.shiftKey && (k === 'B' || k === 'b' || ev.code === 'KeyB')) {
            if (ev.repeat) return;
            ev.preventDefault(); ev.stopPropagation();
            toggleOverlay();
            return;
          }
          if (store.overlayOpen && k === 'Escape' && !ev.ctrlKey && !ev.metaKey) { closeOverlay(); }
        }
        window.addEventListener('keydown', onKey, true);
        function onMsg(ev) {
          var d = ev && ev.data;
          if (!d || typeof d !== 'object' || d.ae !== 1) return;
          if (d.type === 'exit') closeOverlay();
        }
        window.addEventListener('message', onMsg);
        return function () { window.removeEventListener('keydown', onKey, true); window.removeEventListener('message', onMsg); };
      }, [enabled, hotkey]);
      React.useEffect(function () { loadSettings(); var t = setInterval(function () { if (!document.hidden && !store.overlayOpen) loadSettings(); }, 20000); return function () { clearInterval(t); }; }, []);
      var out = [];
      if (enabled && s.launcher !== false && !store.overlayOpen) {
        var mode = s.dataSource === 'replay' ? 'replay' : 'live';
        out.push(h('button', {
          key: 'launcher', type: 'button', className: 'ae-launcher', onClick: openOverlay,
          title: '打开深渊回响 · Agent 作战大屏（Ctrl/⌘ + Shift + B）', 'aria-label': '打开深渊回响 Agent 作战大屏',
        },
          WHALE,
          h('span', { className: 'ae-launcher-txt' }, h('b', null, '深渊回响'), h('span', null, mode === 'live' ? 'LIVE · 作战大屏' : 'REPLAY · 作战大屏')),
          h('span', { className: 'ae-launcher-dot' + (mode === 'replay' ? ' replay' : (store.offline ? ' off' : '')) })
        ));
      }
      if (store.overlayOpen) {
        out.push(h('div', { key: 'overlay', className: 'ae-overlay', role: 'dialog', 'aria-label': '深渊回响 Agent 作战大屏' },
          h('iframe', { key: store.overlayKey, className: 'ae-frame', src: screenSrc(), title: 'ABYSSAL ECHO · Agent Command Deck', allow: 'fullscreen; autoplay; encrypted-media' }),
          h('button', { type: 'button', className: 'ae-overlay-x', title: '关闭大屏 (Esc)', onClick: closeOverlay }, '✕')
        ));
      }
      return h(React.Fragment, null, out);
    }

    /* ---------- settings controls ---------- */
    function Seg(props) {
      return h('div', { className: 'ae-seg', role: 'group', 'aria-label': props.label },
        props.options.map(function (o) {
          var on = o.id === props.value;
          return h('button', { key: o.id, type: 'button', className: on ? 'on' : '', 'aria-pressed': on ? 'true' : 'false', disabled: !!props.disabled, onClick: function () { if (!on && !props.disabled) props.onChange(o.id); } }, o.label);
        }));
    }
    function Switch(props) {
      var on = !!props.checked;
      return h('button', { type: 'button', role: 'switch', 'aria-checked': on ? 'true' : 'false', 'aria-label': props.label, className: 'ae-switch' + (on ? ' on' : ''), disabled: !!props.disabled, onClick: function () { if (!props.disabled) props.onChange(!on); } }, h('i', null));
    }
    function SettingsPage() {
      useStore();
      var msg = React.useState('');
      var setMsg = msg[1];
      var ticket = React.useState(null);
      var tk = ticket[0], setTk = ticket[1];
      var busy = React.useState('');
      var bz = busy[0], setBz = busy[1];
      React.useEffect(function () { loadSettings(); }, []);
      var s = store.settings;
      function save(patch, note) {
        setBz('saving');
        postSettings(patch).then(function (j) {
          setBz('');
          if (j && j.ok) { setMsg((note || '已保存') + ' · ' + new Date().toLocaleTimeString()); loadSettings(); }
          else setMsg('保存失败：' + ((j && j.error) || 'unknown'));
        }, function (e) { setBz(''); setMsg('保存失败：' + String((e && e.message) || e)); });
      }
      function seg(key, options, label, disabled) {
        return h(Seg, { label: label, options: options, value: s[key], disabled: disabled, onChange: function (v) { var p = {}; p[key] = v; save(p); } });
      }
      function sw(key, label) {
        return h(Switch, { label: label, checked: s[key] !== false && !!s[key], onChange: function (v) { var p = {}; p[key] = v; save(p); } });
      }
      var hero = h('div', { className: 'ae-set-hero', key: 'hero' },
        h('div', { className: 'en' }, 'ABYSSAL ECHO · DSH AGENT COMMAND DECK'),
        h('h2', null, '深渊回响 · Agent 作战大屏'),
        h('p', null, '把 DSH 里看不见的 Agent 运行，变成一片可环绕、可下潜、可复盘的深海声呐场。主鲸是主代理，五位队友是子代理；工具调用化作声呐脉冲，结果化作回波，交付凝成记忆珍珠。'),
        h('div', { className: 'ae-set-chips' },
          h('span', { className: 'ae-chip' }, h('i', null), '插件 v' + (store.serverVersion || VERSION)),
          h('span', { className: 'ae-chip' }, 'DSH ' + (store.dshVersion || '0.4')),
          h('span', { className: 'ae-chip ' + (s ? (s.dataSource === 'replay' ? 'replay' : 'live') : '') }, h('i', null), s ? (s.dataSource === 'replay' ? '当前：离线回放演示' : '当前：实时接入会话数据') : '读取中…'),
          h('span', { className: 'ae-chip' }, '实时根会话 ' + (store.sessions || []).length + ' 个'),
          store.offline ? h('span', { className: 'ae-chip', style: { borderColor: 'rgba(255,111,145,.5)', color: '#ffb3c4' } }, 'Host 未响应') : null
        )
      );
      var loading = !s;
      var body;
      if (loading) {
        body = [hero, h('div', { className: 'ae-panel', key: 'load' }, h('div', { className: 'ae-msg' }, store.offline ? '读取插件设置失败：' + (store.lastError || 'Host 未响应') : '正在读取插件设置…'))];
      } else {
        var selectedFollow = s.follow || 'auto';
        var followOptions = [{ id: 'auto', label: '自动跟随最近活跃会话' }];
        var seen = {};
        (store.sessions || []).forEach(function (x) {
          if (seen[x.id]) return; seen[x.id] = 1;
          followOptions.push({ id: x.id, label: (x.title || x.id) + (x.live ? '' : '（已关闭）') });
        });
        if (selectedFollow !== 'auto' && !seen[selectedFollow]) followOptions.push({ id: selectedFollow, label: '指定会话 ' + String(selectedFollow).slice(0, 18) });
        body = [
          hero,
          h('section', { className: 'ae-set-group', key: 'g1' },
            h('h3', null, '数据接入'),
            h('div', { className: 'ae-panel' },
              h('div', { className: 'ae-row', 'data-field': 'dataSource' },
                h('div', { className: 'ae-row-main' },
                  h('div', { className: 'ae-row-label' }, '接入会话实时数据', h('span', { className: 'ae-badge' }, '核心开关')),
                  h('p', { className: 'ae-row-hint' }, '实时接入：只读订阅 DSH 会话事件（回合 / 步骤 / 工具调用与结果 / 授权 / 压缩 / 任务板 / 交付…），没有真实事件就没有脉冲。离线回放：播放内置 150 秒完整演示剧本，不读取任何会话。')
                ),
                seg('dataSource', [{ id: 'live', label: '实时接入' }, { id: 'replay', label: '离线回放' }], '数据源')
              ),
              h('div', { className: 'ae-row', 'data-field': 'follow' },
                h('div', { className: 'ae-row-main' },
                  h('div', { className: 'ae-row-label' }, '跟随哪个会话'),
                  h('p', { className: 'ae-row-hint' }, '自动跟随：接入当前最活跃的根会话，切换会话时大屏自动跟过去。也可以在这里锁定某个具体会话。')
                ),
                h('select', { className: 'ae-select', value: selectedFollow, disabled: s.dataSource !== 'live', onChange: function (ev) { save({ follow: ev.target.value }); } },
                  followOptions.map(function (o) { return h('option', { key: o.id, value: o.id }, o.label); }))
              ),
              h('div', { className: 'ae-row', 'data-field': 'privacy' },
                h('div', { className: 'ae-row-main' },
                  h('div', { className: 'ae-row-label' }, '隐私模式'),
                  h('p', { className: 'ae-row-hint' }, '标准：只传输工具名 + ≤32 字摘要（绝不读取 / 转发 / 落盘对话正文）。隐身：所有摘要替换为事件类型名，适合投屏、直播与公共演示。')
                ),
                seg('privacy', [{ id: 'standard', label: '标准摘要' }, { id: 'ghost', label: '隐身' }], '隐私模式')
              )
            )
          ),
          h('section', { className: 'ae-set-group', key: 'g2' },
            h('h3', null, '入口与外观'),
            h('div', { className: 'ae-panel' },
              h('div', { className: 'ae-row' },
                h('div', { className: 'ae-row-main' }, h('div', { className: 'ae-row-label' }, '悬浮入口按钮'), h('p', { className: 'ae-row-hint' }, '在 DSH 窗口右下角显示「深渊回响」悬浮按钮，点击即全屏打开大屏。')),
                sw('launcher', '悬浮入口按钮')
              ),
              h('div', { className: 'ae-row' },
                h('div', { className: 'ae-row-main' }, h('div', { className: 'ae-row-label' }, '全局快捷键'), h('p', { className: 'ae-row-hint' }, 'Ctrl + Shift + B（macOS 为 ⌘ + Shift + B）随时打开 / 关闭大屏覆盖层。')),
                sw('hotkey', '全局快捷键')
              ),
              h('div', { className: 'ae-row' },
                h('div', { className: 'ae-row-main' }, h('div', { className: 'ae-row-label' }, '环境音效'), h('p', { className: 'ae-row-hint' }, '大屏内的深海环境音与事件音（浏览器需要一次点击 / 按键才能起音；大屏内 M 键可随时切换）。')),
                save && seg('sound', [{ id: false, label: '关' }, { id: true, label: '开' }], '环境音效')
              ),
              h('div', { className: 'ae-row' },
                h('div', { className: 'ae-row-main' }, h('div', { className: 'ae-row-label' }, '动效档位'), h('p', { className: 'ae-row-hint' }, '完整：全部实时动效（推荐独立显卡或较新集显）。减少动态：关闭 CSS 动画与过渡。')),
                seg('motion', [{ id: 'full', label: '完整' }, { id: 'reduce', label: '减少动态' }], '动效档位')
              ),
              h('div', { className: 'ae-row' },
                h('div', { className: 'ae-row-main' }, h('div', { className: 'ae-row-label' }, '黑匣子落盘'), h('p', { className: 'ae-row-hint' }, '把只读事件元数据（已脱敏摘要，不含正文）环形写入 ~/.dsh/abyssal-echo/blackbox/<session>.jsonl，单文件 8MB 自动轮转。')),
                sw('blackbox', '黑匣子落盘')
              )
            )
          ),
          h('section', { className: 'ae-set-group', key: 'g3' },
            h('h3', null, '工具'),
            h('div', { className: 'ae-panel' },
              h('div', { className: 'ae-tools' },
                h('button', { type: 'button', className: 'ae-btn primary', onClick: function () { openOverlay(); } }, '▶ 打开作战大屏'),
                h('button', {
                  type: 'button', className: 'ae-btn', disabled: bz === 'ticket' || s.dataSource === 'replay',
                  onClick: function () {
                    setBz('ticket'); setTk(null);
                    fetchJson('api/ticket', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({}) })
                      .then(function (j) { setBz(''); if (j && j.ok) { setTk(j); try { if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(j.url); } catch (e) { /* ignore */ } setMsg('第二屏链接已生成（5 分钟内一次性有效，已尝试复制到剪贴板）'); } else setMsg('生成失败：' + ((j && j.error) || 'unknown')); },
                        function (e) { setBz(''); setMsg('生成失败：' + String((e && e.message) || e)); });
                  }
                }, bz === 'ticket' ? '生成中…' : '🖥 生成第二屏链接'),
                h('button', { type: 'button', className: 'ae-btn', disabled: bz === 'saving', onClick: function () { save(DEFAULTS, '已恢复默认设置'); } }, '恢复默认'),
                h('button', { type: 'button', className: 'ae-btn', onClick: function () { loadSettings(); setMsg('已刷新 · ' + new Date().toLocaleTimeString()); } }, '刷新状态')
              ),
              tk ? h('div', { className: 'ae-ticket' }, h('div', null, '在系统浏览器（第二块屏 / 电视 / 投屏）打开此一次性链接，5 分钟内有效：'), h('code', null, tk.url), h('a', { href: tk.url, target: '_blank', rel: 'noopener noreferrer' }, '立即打开 ↗')) : null,
              h('div', { className: 'ae-msg' + (store.offline ? ' err' : '') }, msg[0] || (s.dataSource === 'live' ? '实时数据来源：DSH 会话事件（只读）。当前实时根会话：' + (store.sessions || []).filter(function (x) { return x.live; }).length + ' 个。' : '离线回放：播放 150 秒完整演示剧本，不读取任何会话数据。'))
            )
          )
        ];
      }
      return h('div', { className: 'ae-set', 'data-ae-settings': '1' }, body);
    }

    return {
      inject: ['slots'],
      apply: function (ctx) {
        try { ensureStyle(); } catch (e) { /* ignore */ }
        try {
          if (typeof ctx.effect === 'function') {
            ctx.effect(function () {
              return function () {
                var el = document.getElementById('abyssal-echo-client-css');
                if (el && el.parentNode) el.parentNode.removeChild(el);
              };
            }, 'abyssal-echo: client styles');
          }
        } catch (e) { /* ignore */ }
        try {
          ctx.slots.inject('shell.overlay', function () {
            return ctx.slots.register({ name: 'shell.overlay', id: 'abyssal-echo-launcher', order: 9998 }, OverlayRoot);
          });
        } catch (e) { if (window.console) console.warn('[abyssal-echo] shell.overlay registration failed', e); }
        try {
          ctx.slots.inject('settings.section', function () {
            return ctx.slots.register({ name: 'settings.section', id: 'abyssal-echo', order: 26, label: function () { return '深渊回响 · 作战大屏'; } }, SettingsPage);
          });
        } catch (e) { if (window.console) console.warn('[abyssal-echo] settings.section registration failed', e); }
        loadSettings();
      },
    };
  },
});
