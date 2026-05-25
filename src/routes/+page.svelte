<script lang="ts">
  import { onMount, onDestroy, tick } from 'svelte';

  // ── Constants ─────────────────────────────────────────────────
  const API_BASE  = '/api/v1';
  const AUTH_BASE = '/auth';
  const SESSION_KEY = 'nextops_session';
  const REFRESH_INTERVAL_KEY = 'nextops_refresh_interval';
  const TIME_RANGE_KEY       = 'nextops_time_range';
  const SETTINGS_PROFILES_KEY       = 'nextops_settings_profiles';
  const SETTINGS_ACTIVE_PROFILE_KEY = 'nextops_active_profile';

  const REFRESH_PRESETS = [
    { label: '關閉', value: 0 },
    { label: '5s',  value: 5 },
    { label: '15s', value: 15 },
    { label: '30s', value: 30 },
    { label: '1m',  value: 60 },
    { label: '5m',  value: 300 },
  ];
  const TIME_RANGE_PRESETS = [
    { label: '最近 5m',  value: '5m'  },
    { label: '最近 15m', value: '15m' },
    { label: '最近 30m', value: '30m' },
    { label: '最近 1h',  value: '1h'  },
    { label: '最近 3h',  value: '3h'  },
    { label: '最近 6h',  value: '6h'  },
    { label: '最近 12h', value: '12h' },
    { label: '最近 24h', value: '24h' },
    { label: '最近 7d',  value: '7d'  },
  ];
  const ROLE_ORDER  = ['viewer','operator','engineer','admin'] as const;
  const ROLE_LABELS: Record<string,string> = { viewer:'檢視員', operator:'操作員', engineer:'工程師', admin:'管理員' };
  const ROLE_COLORS: Record<string,string> = { viewer:'#64748b', operator:'#60a5fa', engineer:'#34d399', admin:'#f59e0b' };
  const AUTH_METHOD_LABELS: Record<string,string> = { local:'帳密登入', totp:'雙因素驗證 (TOTP)', ad:'Active Directory', gitlab:'GitLab OAuth' };
  const AUTH_METHOD_ICONS:  Record<string,string> = { local:'fa-key', totp:'fa-shield-alt', ad:'fa-sitemap', gitlab:'fa-gitlab' };
  const SCENARIO_COLORS: Record<string,string> = { normal:'#10b981', oom:'#ef4444', disk:'#f59e0b', network:'#8b5cf6', cascade:'#ec4899' };

  const THEMES = [
    { id:'dark',    label:'深藍夜',   group:'dark',  icon:'fa-moon',   preview:['#060b13','#080e19','#2563eb','#1e3a5f'] },
    { id:'navy',    label:'深海藍',   group:'dark',  icon:'fa-water',  preview:['#030d1a','#051120','#0ea5e9','#0c3654'] },
    { id:'forest',  label:'暗森林',   group:'dark',  icon:'fa-leaf',   preview:['#030d08','#051410','#10b981','#0d4a30'] },
    { id:'crimson', label:'暗赤焰',   group:'dark',  icon:'fa-fire',   preview:['#0d0305','#160408','#ef4444','#6b1220'] },
    { id:'purple',  label:'星雲紫',   group:'dark',  icon:'fa-star',   preview:['#07030d','#0e0619','#8b5cf6','#3b1a6b'] },
    { id:'slate',   label:'鋼鐵灰',   group:'mid',   icon:'fa-adjust', preview:['#1e2435','#252d42','#63b3ed','#3d4f72'] },
    { id:'amber',   label:'琥珀暮',   group:'mid',   icon:'fa-sun',    preview:['#1c1610','#251e14','#d97706','#5c3d12'] },
    { id:'rose',    label:'玫瑰暮',   group:'mid',   icon:'fa-heart',  preview:['#1e1218','#271720','#ec4899','#6b2040'] },
    { id:'azure',   label:'天青白',   group:'light', icon:'fa-cloud',  preview:['#f0f4fa','#e6edf7','#2563eb','#93b4d8'] },
    { id:'warm',    label:'暖米白',   group:'light', icon:'fa-coffee', preview:['#faf8f5','#f3ede3','#b45309','#c9a876'] },
    { id:'sage',    label:'鼠尾草',   group:'light', icon:'fa-seedling',preview:['#f0f7f4','#e3f0eb','#059669','#86c5ab'] },
  ];
  const FONT_SIZES = [
    { id:'sm', label:'小', size:'12px' },
    { id:'md', label:'中', size:'14px' },
    { id:'lg', label:'大', size:'16px' },
    { id:'xl', label:'特大', size:'18px' },
  ];
  const FONT_FAMILIES = [
    { id:'inter',  label:'Inter',       css:"'Inter','PingFang TC','Microsoft JhengHei',sans-serif" },
    { id:'noto',   label:'Noto Sans',   css:"'Noto Sans TC','Noto Sans',sans-serif" },
    { id:'system', label:'系統字體',    css:"-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif" },
    { id:'roboto', label:'Roboto',      css:"'Roboto','PingFang TC',sans-serif" },
    { id:'mono',   label:'Monospace',   css:"'Cascadia Code','Fira Code','Consolas',monospace" },
    { id:'serif',  label:'Serif',       css:"'Georgia','Times New Roman',serif" },
  ];
  const _ALIAS_ADJ  = ['swift','calm','bold','keen','pure','wise','bright','cool','deep','quiet','firm','warm'];
  const _ALIAS_NOUN = ['atlas','nova','echo','prism','delta','forge','wave','crest','peak','orbit','flux','arc'];

  // ── Reactive State ────────────────────────────────────────────
  let session:        any = $state(null);
  let authLoading:    boolean = $state(false);
  let loginMethod:    string  = $state('local');
  let loginError:     string|null = $state(null);
  let loginStep:      string  = $state('credentials');
  let loginChallenge: string|null = $state(null);
  let enabledMethods: any[]   = $state([]);

  let users:        any[]|null = $state(null);
  let authSettings: any|null   = $state(null);
  let openUserId:   string|null = $state(null);

  type View = 'dashboard'|'report'|'logs'|'audit'|'users'|'settings';
  let view: View = $state('dashboard');
  let prevView: View = $state('dashboard');

  let dashboardData: any  = $state(null);
  let reportData:    any  = $state(null);
  let logData:       any  = $state({ logs:[], total:0, hasMore:false, dataSource:'mock' });
  let auditData:     any  = $state(null);
  let configData:    any  = $state(null);
  let proxyData:     any  = $state(null);
  let scenarioData:  any[]|null = $state(null);

  let chatHistory:   any[] = $state([]);
  let chatLoading:   boolean = $state(false);
  let chatInputVal:  string  = $state('');

  let appLoading:   boolean = $state(true);
  let refreshing:   boolean = $state(false);
  let isRefreshing: boolean = $state(false);
  let showScenarioModal: boolean = $state(false);
  let scenarioSwitching: boolean = $state(false);

  let demoMode:  boolean = $state(false);
  let apiErrors: any[]   = $state([]);

  let currentTheme:      string = $state('dark');
  let currentFontSize:   string = $state('md');
  let currentFontFamily: string = $state('inter');

  let settingsTab:      string = $state('appearance');
  let settingsDraft:    any    = $state(null);
  let settingsProfiles: any[]  = $state([]);

  let logFilter:   any    = $state({ level:'', cluster:'' });
  let logPage:     number = $state(0);
  let currentCluster: any = $state(null);

  let refreshInterval:     number  = $state(60);
  let timeRange:           string  = $state('1h');
  let lastRefreshedAt:     Date|null = $state(null);
  let customIntervalInput: string  = $state('');

  let clockStr: string = $state('');
  let autoRefreshTimer: ReturnType<typeof setInterval>|null = null;
  let clockTimerHandle: ReturnType<typeof setInterval>|null = null;

  // new user drawer form fields
  let drawerDisplayName = $state('');
  let drawerEmail       = $state('');
  let drawerDepartment  = $state('');
  let drawerNote        = $state('');
  let drawerRole        = $state('viewer');
  let drawerEnabled     = $state(true);
  let drawerNewPw       = $state('');

  // proxy form
  let proxyHttps   = $state('');
  let proxyHttp    = $state('');
  let proxyNoProxy = $state('localhost,127.0.0.1');

  // settings proxy form
  let sProxyHttps   = $state('');
  let sProxyHttp    = $state('');
  let sProxyNoProxy = $state('localhost,127.0.0.1');
  let difyKeyInput  = $state('');
  let newProfileName = $state('');

  // Toast
  let toasts: any[] = $state([]);
  let _toastSeq = 0;
  let _errSeq   = 0;

  // ── Helpers ───────────────────────────────────────────────────
  function escHtml(s: string) {
    return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }
  function fmtTime(d: Date) {
    return d.toLocaleTimeString('zh-TW',{hour12:false,hour:'2-digit',minute:'2-digit',second:'2-digit'});
  }
  function metricColorClass(val: number, warn=70, crit=85) {
    if (val >= crit) return 'mv-red';
    if (val >= warn) return 'mv-yellow';
    return 'mv-green';
  }
  function levelCls(lvl: string) {
    const m: Record<string,string> = { INFO:'ll-INFO', WARN:'ll-WARN', ERROR:'ll-ERROR', CRITICAL:'ll-CRITICAL', DEBUG:'ll-DEBUG' };
    return m[lvl] || 'll-INFO';
  }
  function can(perm: string) {
    const role = session?.user?.role || 'viewer';
    const map: Record<string,string[]> = {
      viewer:   ['dashboard:read','logs:read'],
      operator: ['dashboard:read','logs:read','diagnostics:read','ai:chat'],
      engineer: ['dashboard:read','logs:read','diagnostics:read','audit:read','ai:chat','scenarios:read','scenarios:write'],
      admin:    ['dashboard:read','logs:read','diagnostics:read','audit:read','ai:chat','scenarios:read','scenarios:write','users:read','users:write','config:read','config:write','auth:read','auth:write'],
    };
    return (map[role]||[]).includes(perm);
  }
  function timeRangeLabel(val: string) {
    return TIME_RANGE_PRESETS.find(x=>x.value===val)?.label || val;
  }
  function _generateProfileAlias() {
    const d = new Date().toISOString().slice(0,10);
    const a = _ALIAS_ADJ[Math.floor(Math.random()*_ALIAS_ADJ.length)];
    const n = _ALIAS_NOUN[Math.floor(Math.random()*_ALIAS_NOUN.length)];
    return `${d}-${a}-${n}`;
  }

  // ── Toast ─────────────────────────────────────────────────────
  function showToast(msg: string, type: 'success'|'error'|'info'='info', ms=4000) {
    const id = ++_toastSeq;
    toasts = [...toasts, { id, msg, type }];
    setTimeout(() => { toasts = toasts.filter(t=>t.id!==id); }, ms);
  }

  // ── API Client ─────────────────────────────────────────────────
  function _authHeaders(): Record<string,string> {
    const h: Record<string,string> = { 'Content-Type':'application/json' };
    if (session?.token) h['X-Session-Token'] = session.token;
    return h;
  }
  const api = {
    async get(path: string) {
      const r = await fetch(`${API_BASE}${path}`, { headers: _authHeaders() });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    },
    async post(path: string, body: any) {
      const r = await fetch(`${API_BASE}${path}`, { method:'POST', headers:_authHeaders(), body:JSON.stringify(body) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    },
    async put(path: string, body: any) {
      const r = await fetch(`${API_BASE}${path}`, { method:'PUT', headers:_authHeaders(), body:JSON.stringify(body) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    },
    async del(path: string) {
      const r = await fetch(`${API_BASE}${path}`, { method:'DELETE', headers:_authHeaders() });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    },
  };
  const authApi = {
    async get(path: string) {
      const r = await fetch(`${AUTH_BASE}${path}`, { headers: _authHeaders() });
      return r.json();
    },
    async post(path: string, body: any) {
      const r = await fetch(`${AUTH_BASE}${path}`, { method:'POST', headers:_authHeaders(), body:JSON.stringify(body) });
      return r.json();
    },
    async patch(path: string, body: any) {
      const r = await fetch(`${AUTH_BASE}${path}`, { method:'PATCH', headers:_authHeaders(), body:JSON.stringify(body) });
      return r.json();
    },
    async del(path: string) {
      const r = await fetch(`${AUTH_BASE}${path}`, { method:'DELETE', headers:_authHeaders() });
      return r.json();
    },
  };

  // ── Session persistence ───────────────────────────────────────
  function saveSession(s: any) {
    try { localStorage.setItem(SESSION_KEY, JSON.stringify(s)); } catch {}
  }
  function restoreSession() {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      const s = JSON.parse(raw);
      if (s?.expiresAt && new Date(s.expiresAt) < new Date()) {
        localStorage.removeItem(SESSION_KEY); return null;
      }
      return s;
    } catch { localStorage.removeItem(SESSION_KEY); return null; }
  }
  function clearSession() {
    session = null;
    try { localStorage.removeItem(SESSION_KEY); } catch {}
  }

  // ── Theme / Font ──────────────────────────────────────────────
  function applyTheme(name: string) {
    currentTheme = name;
    document.documentElement.setAttribute('data-theme', name);
    try { localStorage.setItem('nextops_theme', name); } catch {}
  }
  function applyFontSize(id: string) {
    const def = FONT_SIZES.find(f=>f.id===id);
    if (!def) return;
    currentFontSize = id;
    document.documentElement.style.setProperty('--font-base', def.size);
    try { localStorage.setItem('nextops_font_size', id); } catch {}
  }
  function applyFontFamily(id: string) {
    const def = FONT_FAMILIES.find(f=>f.id===id);
    if (!def) return;
    currentFontFamily = id;
    document.documentElement.style.setProperty('--font-family', def.css);
    try { localStorage.setItem('nextops_font_family', id); } catch {}
  }
  function loadThemeFromStorage() {
    try {
      const s = localStorage.getItem('nextops_theme');
      if (s && THEMES.find(t=>t.id===s)) { applyTheme(s); return; }
    } catch {}
    applyTheme('dark');
  }
  function loadFontSizeFromStorage() {
    try {
      const s = localStorage.getItem('nextops_font_size');
      if (s && FONT_SIZES.find(f=>f.id===s)) { applyFontSize(s); return; }
    } catch {}
    applyFontSize('md');
  }
  function loadFontFamilyFromStorage() {
    try {
      const s = localStorage.getItem('nextops_font_family');
      if (s && FONT_FAMILIES.find(f=>f.id===s)) { applyFontFamily(s); return; }
    } catch {}
    applyFontFamily('inter');
  }

  // ── Profiles ──────────────────────────────────────────────────
  function loadSettingsProfiles() {
    try {
      const raw = localStorage.getItem(SETTINGS_PROFILES_KEY);
      if (raw) settingsProfiles = JSON.parse(raw);
    } catch { settingsProfiles = []; }
    if (!settingsProfiles.find((p:any)=>p.id==='__default__')) {
      settingsProfiles = [{ id:'__default__', name:'預設', isDefault:true, settings:{theme:'dark',fontSize:'md',fontFamily:'inter'}, createdAt: new Date().toISOString() }, ...settingsProfiles];
      saveProfilesToDisk();
    }
  }
  function saveProfilesToDisk() {
    try { localStorage.setItem(SETTINGS_PROFILES_KEY, JSON.stringify(settingsProfiles)); } catch {}
  }
  function getActiveProfileId() {
    try { return localStorage.getItem(SETTINGS_ACTIVE_PROFILE_KEY)||null; } catch { return null; }
  }
  function setActiveProfileId(id: string) {
    try { localStorage.setItem(SETTINGS_ACTIVE_PROFILE_KEY, id); } catch {}
  }
  function createProfile(name: string) {
    const id = 'p_'+Date.now();
    const p = { id, name:name||_generateProfileAlias(), isDefault:false, settings:{ theme:currentTheme, fontSize:currentFontSize, fontFamily:currentFontFamily }, createdAt:new Date().toISOString() };
    settingsProfiles = [...settingsProfiles, p];
    saveProfilesToDisk();
    setActiveProfileId(id);
    return p;
  }
  function applyProfile(id: string) {
    const p = settingsProfiles.find((x:any)=>x.id===id);
    if (!p) return;
    applyTheme(p.settings.theme);
    applyFontSize(p.settings.fontSize);
    applyFontFamily(p.settings.fontFamily);
    setActiveProfileId(id);
  }
  function deleteProfile(id: string) {
    if (id==='__default__') return;
    settingsProfiles = settingsProfiles.filter((p:any)=>p.id!==id);
    saveProfilesToDisk();
    if (getActiveProfileId()===id) try { localStorage.removeItem(SETTINGS_ACTIVE_PROFILE_KEY); } catch {}
  }
  function captureCurrentSettings() {
    return { theme:currentTheme, fontSize:currentFontSize, fontFamily:currentFontFamily };
  }

  // ── Refresh/TimeRange persistence ─────────────────────────────
  function loadRefreshSettings() {
    try {
      const ri = localStorage.getItem(REFRESH_INTERVAL_KEY);
      if (ri!=null) { const n=Number(ri); if(!isNaN(n)&&n>=0) refreshInterval=n; }
      const tr = localStorage.getItem(TIME_RANGE_KEY);
      if (tr && TIME_RANGE_PRESETS.some(p=>p.value===tr)) timeRange=tr;
    } catch {}
  }
  function saveRefreshSettings() {
    try {
      localStorage.setItem(REFRESH_INTERVAL_KEY, String(refreshInterval));
      localStorage.setItem(TIME_RANGE_KEY, timeRange);
    } catch {}
  }

  // ── Data Loaders ──────────────────────────────────────────────
  async function loadDashboard(isInitial=false) {
    if (isInitial) appLoading=true; else refreshing=true;
    isRefreshing = true;
    try {
      const params = new URLSearchParams({ timeRange });
      const res = await api.get(`/dashboard?${params}`);
      if (res.ok) {
        dashboardData = res.data;
        if (res.data?.dataError) addApiError(res.data.dataError.source, res.data.dataError.message);
        if (isInitial) { showToast('監控數據載入完畢','success'); loadScenarios(); }
      }
    } catch(e: any) {
      showToast('載入看板失敗：'+e.message,'error');
    } finally {
      appLoading=false; refreshing=false; isRefreshing=false;
      if (isInitial) lastRefreshedAt=new Date();
    }
  }
  async function loadReport(cluster: any) {
    view = 'report';
    reportData = null; chatHistory = [];
    try {
      const res = await api.post('/report', { clusterId:cluster.id });
      if (res.ok) reportData = res.data;
      else showToast('診斷報告載入失敗','error');
    } catch(e:any) { showToast('載入報告失敗：'+e.message,'error'); }
  }
  async function loadLogs(reset=false) {
    if (reset) { logPage=0; }
    try {
      const params = new URLSearchParams({ page:String(logPage), pageSize:'50', timeRange });
      if (logFilter.level)   params.set('level',   logFilter.level);
      if (logFilter.cluster) params.set('cluster', logFilter.cluster);
      const res = await api.get(`/logs?${params}`);
      if (res.ok) {
        if (reset) logData = res.data;
        else logData = { ...res.data, logs:[...(logData.logs||[]),...(res.data.logs||[])] };
      }
    } catch(e:any) { showToast('載入日誌失敗：'+e.message,'error'); }
  }
  async function loadAudit(clusterId: string) {
    auditData = null;
    try {
      const params = new URLSearchParams({ clusterId, timeRange });
      const res = await api.get(`/audit?${params}`);
      if (res.ok) auditData = res.data;
      else showToast('審計資料載入失敗','error');
    } catch(e:any) { showToast('審計載入失敗：'+e.message,'error'); }
  }
  async function loadConfig() {
    try {
      const res = await api.get('/config');
      if (res.ok) configData = res.data;
    } catch {}
  }
  async function loadDemoMode() {
    try {
      const res = await api.get('/demo');
      if (res.ok) demoMode = res.data.demoMode;
    } catch {}
  }
  async function loadProxyConfig() {
    try {
      const res = await api.get('/proxy');
      if (res.ok) {
        proxyData = res.data;
        proxyHttps   = res.data.httpsProxy||'';
        proxyHttp    = res.data.httpProxy||'';
        proxyNoProxy = res.data.noProxy||'localhost,127.0.0.1';
        sProxyHttps  = proxyHttps;
        sProxyHttp   = proxyHttp;
        sProxyNoProxy= proxyNoProxy;
      }
    } catch {}
  }
  async function loadScenarios() {
    try {
      const res = await api.get('/scenarios');
      if (res.ok) scenarioData = res.data;
    } catch {}
  }
  async function loadUsers() {
    try {
      const res = await authApi.get('/users');
      if (res.ok) users = res.data || [];
    } catch {}
  }
  async function loadAuthSettings() {
    try {
      const res = await authApi.get('/settings');
      if (res.ok) authSettings = res.data;
    } catch {}
  }
  async function loadEnabledMethods() {
    try {
      const res = await authApi.get('/methods');
      if (res.ok) enabledMethods = res.data || [];
    } catch {}
  }

  // ── API Error Banner ──────────────────────────────────────────
  function addApiError(source: string, message: string) {
    const id = ++_errSeq;
    apiErrors = [...apiErrors.filter((e:any)=>e.source!==source), {id,source,message,ts:new Date().toISOString()}];
  }

  // ── SVG Helpers ───────────────────────────────────────────────
  function svgDonut(pct: number, color='cyan') {
    const c = color==='cyan'?'#00d4ff':color==='blue'?'#3b82f6':'#ef4444';
    const r=36, cx=44, cy=44, circ=2*Math.PI*r;
    const dash=circ*(pct/100), gap=circ-dash;
    return `<svg width="88" height="88" viewBox="0 0 88 88"><circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="rgba(255,255,255,.07)" stroke-width="8"/><circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${c}" stroke-width="8" stroke-dasharray="${dash} ${gap}" stroke-dashoffset="${circ/4}" stroke-linecap="round" style="filter:drop-shadow(0 0 6px ${c}66)"/><text x="${cx}" y="${cy}" text-anchor="middle" dy=".35em" fill="#fff" font-weight="800" font-size="15">${Math.round(pct)}%</text></svg>`;
  }
  function barSparkline(data: number[]) {
    if (!data?.length) return '';
    const max = Math.max(...data,1);
    const bars = data.map(v=>{
      const h = Math.max(3, (v/max)*60);
      const cls = v>85?'bar-chart-bar--critical':v>70?'bar-chart-bar--alert':'';
      return `<div class="bar-chart-bar ${cls}" style="height:${h}px"></div>`;
    }).join('');
    return `<div class="bar-chart">${bars}</div>`;
  }
  function dsBadge(src: string) {
    if (!src) return '';
    const map: Record<string,any> = {
      prometheus:    { cls:'ds-badge--live',    icon:'fa-satellite-dish', label:'Prometheus' },
      elasticsearch: { cls:'ds-badge--live',    icon:'fa-database',       label:'ES' },
      dify:          { cls:'ds-badge--live',    icon:'fa-robot',          label:'Dify AI' },
      mock:          { cls:'ds-badge--mock',    icon:'fa-flask',          label:'Mock' },
      partial:       { cls:'ds-badge--partial', icon:'fa-code-branch',    label:'Partial' },
    };
    const d = map[src]||{ cls:'ds-badge--partial', icon:'fa-question', label:src };
    return `<span class="ds-badge ${d.cls}"><i class="fas ${d.icon}"></i>${d.label}</span>`;
  }

  // ── Chat ──────────────────────────────────────────────────────
  async function sendChat(msg: string) {
    if (!msg.trim()||chatLoading) return;
    chatHistory = [...chatHistory, { role:'user', content:msg }];
    chatHistory = [...chatHistory, { role:'assistant', content:'', loading:true }];
    chatLoading = true;
    chatInputVal = '';
    await tick();
    scrollChatToBottom();
    try {
      const context = reportData ? { clusterId:currentCluster?.id, report:reportData } : {};
      const res = await api.post('/ai/chat', { message:msg, history:chatHistory.filter((m:any)=>!m.loading).slice(-10), context });
      chatHistory = chatHistory.slice(0,-1);
      if (res.ok) chatHistory = [...chatHistory, { role:'assistant', content:res.data?.reply||'（無回應）' }];
      else chatHistory = [...chatHistory, { role:'assistant', content:'AI 服務暫時無法使用，請稍後再試。' }];
    } catch(e:any) {
      chatHistory = chatHistory.slice(0,-1);
      chatHistory = [...chatHistory, { role:'assistant', content:'連線失敗：'+e.message }];
    } finally {
      chatLoading = false;
      await tick();
      scrollChatToBottom();
    }
  }
  function scrollChatToBottom() {
    const el = document.getElementById('chat-messages');
    if (el) el.scrollTop = el.scrollHeight;
  }
  function renderMarkdown(text: string) {
    return text
      .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
      .replace(/```([\s\S]*?)```/g,'<pre><code>$1</code></pre>')
      .replace(/`([^`]+)`/g,'<code>$1</code>')
      .replace(/\*\*(.+?)\*\*/g,'<strong>$1</strong>')
      .replace(/\n/g,'<br>');
  }

  // ── Clock + AutoRefresh ───────────────────────────────────────
  function startClock() {
    if (clockTimerHandle) clearInterval(clockTimerHandle);
    clockStr = fmtTime(new Date());
    clockTimerHandle = setInterval(() => { clockStr = fmtTime(new Date()); }, 1000);
  }
  function startAutoRefresh() {
    if (autoRefreshTimer) { clearInterval(autoRefreshTimer); autoRefreshTimer=null; }
    if (!refreshInterval||refreshInterval<=0) return;
    autoRefreshTimer = setInterval(async () => {
      if (isRefreshing||refreshing||appLoading) return;
      if (view==='dashboard') await loadDashboard(false);
      else if (view==='logs') await loadLogs(false);
    }, refreshInterval*1000);
  }

  // ── Post-login boot ───────────────────────────────────────────
  async function postLoginBoot() {
    view='dashboard'; appLoading=true;
    await loadDemoMode();
    await loadDashboard(true);
    if (can('users:read')) { loadUsers(); loadAuthSettings(); }
    startClock();
    startAutoRefresh();
  }

  // ── Login handlers ────────────────────────────────────────────
  async function handleLogin() {
    const un = (document.getElementById('login-username') as HTMLInputElement)?.value?.trim();
    const pw = (document.getElementById('login-password') as HTMLInputElement)?.value;
    if ((loginMethod==='local'||loginMethod==='ad') && (!un||!pw)) { loginError='請填入帳號和密碼'; return; }
    authLoading=true; loginError=null;
    try {
      const res = await authApi.post('/login', { username:un, password:pw, method:loginMethod });
      if (res.ok) {
        if (res.requireTotp) {
          loginChallenge=res.challengeToken; loginStep='totp'; authLoading=false;
          await tick(); (document.getElementById('totp-code') as HTMLInputElement)?.focus();
        } else {
          session=res.session; loginStep='credentials';
          saveSession(res.session); authLoading=false;
          showToast(`歡迎回來，${res.session.user.displayName}！`,'success');
          await postLoginBoot();
        }
      } else { loginError=res.error||'帳號或密碼錯誤'; authLoading=false; }
    } catch(e:any) { loginError='無法連接驗證服務'; authLoading=false; }
  }
  async function handleTotpSubmit() {
    const code = ((document.getElementById('totp-code') as HTMLInputElement)?.value||'').replace(/\s/g,'');
    if (!/^\d{6}$/.test(code)) { loginError='請輸入 6 位數字驗證碼'; return; }
    authLoading=true; loginError=null;
    try {
      const res = await authApi.post('/totp', { challengeToken:loginChallenge, code });
      if (res.ok) {
        session=res.session; loginStep='credentials'; loginChallenge=null;
        saveSession(res.session); authLoading=false;
        showToast(`歡迎回來，${res.session.user.displayName}！`,'success');
        await postLoginBoot();
      } else {
        loginError=res.error||'驗證碼錯誤或已過期'; authLoading=false;
        const inp = document.getElementById('totp-code') as HTMLInputElement;
        if (inp) { inp.value=''; inp.focus(); }
      }
    } catch(e:any) { loginError='驗證服務暫時無法連線'; authLoading=false; }
  }
  async function handleGitLabLogin() {
    authLoading=true; loginError=null;
    try {
      const stateParam = Math.random().toString(36).slice(2);
      const popup = window.open(`/auth/gitlab?state=${stateParam}`,'gitlab_oauth','width=620,height=720');
      const handleMsg = async (ev: MessageEvent) => {
        if (ev.data?.type!=='gitlab_callback') return;
        window.removeEventListener('message',handleMsg);
        if (popup&&!popup.closed) popup.close();
        const cb = ev.data.payload;
        if (!cb) { loginError='GitLab 回調資料無效'; authLoading=false; return; }
        const cbRes = typeof cb==='string'?JSON.parse(cb):cb;
        if (cbRes.ok) {
          session=cbRes.session; saveSession(cbRes.session); authLoading=false;
          showToast(`歡迎回來，${cbRes.session.user.displayName}！`,'success');
          await postLoginBoot();
        } else { loginError=cbRes.error||'GitLab 登入失敗'; authLoading=false; }
      };
      window.addEventListener('message',handleMsg);
      const pollTimer = setInterval(()=>{ if(popup?.closed){ clearInterval(pollTimer); window.removeEventListener('message',handleMsg); if(authLoading){authLoading=false;loginError='授權視窗已關閉';} } },1000);
    } catch(e:any) { loginError='無法啟動 GitLab 授權流程'; authLoading=false; }
  }
  async function handleLogout() {
    try { await authApi.post('/logout',{}); } catch {}
    clearSession();
    dashboardData=null; reportData=null; auditData=null; users=null; chatHistory=[];
    logData={logs:[],total:0,hasMore:false,dataSource:'mock'}; scenarioData=null;
    view='dashboard'; prevView='dashboard'; settingsDraft=null; openUserId=null;
    if (autoRefreshTimer) { clearInterval(autoRefreshTimer); autoRefreshTimer=null; }
    if (clockTimerHandle) { clearInterval(clockTimerHandle); clockTimerHandle=null; }
    showToast('已安全登出','info');
  }

  // ── Nav handlers ──────────────────────────────────────────────
  async function handleNav(v: View) {
    if (v===view && v!=='dashboard') return;
    switch(v) {
      case 'dashboard': view='dashboard'; break;
      case 'logs': if(!can('logs:read')){showToast('權限不足','error');return;} view='logs'; await loadLogs(true); break;
      case 'audit': if(!can('audit:read')){showToast('權限不足','error');return;} view='audit'; auditData=null; break;
      case 'users': if(!can('users:read')){showToast('權限不足','error');return;} view='users'; await loadUsers(); break;
    }
  }
  async function handleOpenConfig() {
    prevView = (view!=='settings')?view:prevView;
    view='settings'; settingsTab='appearance';
    settingsDraft = captureCurrentSettings();
    if (!configData) await loadConfig();
    if (!proxyData) await loadProxyConfig();
  }

  // ── Demo toggle ───────────────────────────────────────────────
  async function toggleDemo() {
    try {
      const res = await api.post('/demo', { enabled:!demoMode });
      if (res.ok) {
        demoMode = res.data.demoMode;
        showToast(demoMode?'🎭 Demo 模式已開啟（使用模擬資料）':'📡 Demo 模式已關閉（使用真實資料）', demoMode?'info':'success');
        await loadDashboard(false);
      }
    } catch(e:any) { showToast('切換失敗：'+e.message,'error'); }
  }

  // ── Scenario ──────────────────────────────────────────────────
  async function activateScenario(id: string) {
    if (scenarioSwitching) return;
    scenarioSwitching=true;
    try {
      const res = await api.post('/scenarios/activate', { id });
      if (res.ok) {
        dashboardData = res.data.dashboard??dashboardData;
        scenarioData  = res.data.scenarios??scenarioData;
        showScenarioModal=false; reportData=null; auditData=null; chatHistory=[];
        const active=(scenarioData||[]).find((s:any)=>s.active);
        showToast(`場景已切換：${active?.label??id}`,'success');
      } else showToast('場景切換失敗：'+(res.error||'未知'),'error');
    } catch(e:any) { showToast('場景切換失敗：'+e.message,'error'); }
    finally { scenarioSwitching=false; }
  }

  // ── User management ───────────────────────────────────────────
  function openUser(uid: string) {
    const u = (users||[]).find((x:any)=>x.id===uid);
    if (!u) return;
    openUserId=uid;
    drawerDisplayName=u.displayName||'';
    drawerEmail=u.email||'';
    drawerDepartment=u.department||'';
    drawerNote=u.note||'';
    drawerRole=u.role||'viewer';
    drawerEnabled=u.enabled!==false;
    drawerNewPw='';
  }
  async function handleUpdateUser() {
    if (!openUserId||!drawerDisplayName.trim()) { showToast('顯示名稱不可為空','error'); return; }
    try {
      const res = await authApi.patch(`/users/${openUserId}`, { displayName:drawerDisplayName, email:drawerEmail, department:drawerDepartment, note:drawerNote, role:drawerRole, enabled:drawerEnabled });
      if (res.ok) {
        showToast('使用者資料已更新','success');
        const idx=(users||[]).findIndex((u:any)=>u.id===openUserId);
        if (idx>=0 && users) users = [...users.slice(0,idx), res.data||res, ...users.slice(idx+1)];
        if (session?.user?.id===openUserId) { session={...session,user:{...session.user,...(res.data||res)}}; saveSession(session); }
        openUserId=null;
      } else showToast('更新失敗：'+(res.error||'未知'),'error');
    } catch(e:any) { showToast('更新失敗：'+e.message,'error'); }
  }
  async function handleToggleAuthMethod(uid: string, type: string, enabled: boolean) {
    try {
      const res = await authApi.patch(`/users/${uid}/methods/${type}`, { enabled });
      if (res.ok) {
        const idx=(users||[]).findIndex((u:any)=>u.id===uid);
        if (idx>=0 && users) users = [...users.slice(0,idx), res.data||res, ...users.slice(idx+1)];
        if (openUserId===uid) { const u=(users||[]).find((x:any)=>x.id===uid); if(u){drawerDisplayName=u.displayName;} }
        showToast(`${AUTH_METHOD_LABELS[type]||type} ${enabled?'已啟用':'已停用'}`,'success');
      } else showToast('操作失敗','error');
    } catch(e:any) { showToast('無法修改驗證方式','error'); }
  }
  async function handleResetPassword() {
    if (!openUserId||!drawerNewPw||drawerNewPw.length<6) { showToast('密碼至少需要 6 個字元','error'); return; }
    try {
      const res = await authApi.post(`/users/${openUserId}/password`, { newPassword:drawerNewPw });
      if (res.ok) { showToast('密碼已重設','success'); drawerNewPw=''; }
      else showToast('密碼重設失敗：'+(res.error||''),'error');
    } catch(e:any) { showToast('密碼重設失敗','error'); }
  }
  async function handleDeleteUser(uid: string) {
    const u=(users||[]).find((x:any)=>x.id===uid);
    if (!u||!confirm(`確認要永久刪除使用者「${u.displayName}」(@${u.username})？\n此操作不可復原。`)) return;
    try {
      const res = await authApi.del(`/users/${uid}`);
      if (res.ok) { showToast(`使用者 @${u.username} 已刪除`,'success'); openUserId=null; users=(users||[]).filter((x:any)=>x.id!==uid); }
      else showToast('刪除失敗：'+(res.error||''),'error');
    } catch(e:any) { showToast('刪除使用者失敗','error'); }
  }
  async function handleCreateUser() {
    const username    = window.prompt('新使用者帳號（英數字）：');
    if (!username?.trim()) return;
    const displayName = window.prompt('顯示名稱：',username)||username;
    const email       = window.prompt('Email（選填）：','')||'';
    const password    = window.prompt('初始密碼（最少 6 字元）：');
    if (!password||password.length<6) { showToast('密碼至少 6 字元','error'); return; }
    try {
      const res = await authApi.post('/users', { username:username.trim(), displayName:displayName.trim(), email:email.trim(), password, role:'viewer', enabled:true });
      if (res.ok) { showToast(`使用者 @${username} 已建立`,'success'); await loadUsers(); }
      else showToast('建立失敗：'+(res.error||''),'error');
    } catch(e:any) { showToast('建立使用者失敗','error'); }
  }

  // ── Settings handlers ─────────────────────────────────────────
  function handleSaveSettings() {
    showToast('✅ 設定已儲存','success',2500); settingsDraft=null; view=prevView||'dashboard';
  }
  function handleDiscardSettings() {
    if (settingsDraft) { applyTheme(settingsDraft.theme); applyFontSize(settingsDraft.fontSize); applyFontFamily(settingsDraft.fontFamily); }
    settingsDraft=null; view=prevView||'dashboard'; showToast('已放棄設定變更','info',2000);
  }
  async function handleSettingsNav(tab: string) {
    settingsTab=tab;
    if (tab==='data'&&!configData) await loadConfig();
    if (tab==='proxy'&&!proxyData) await loadProxyConfig();
  }
  async function handleSaveProxy() {
    try {
      const res = await api.put('/proxy', { httpsProxy:sProxyHttps, httpProxy:sProxyHttp, noProxy:sProxyNoProxy });
      if (res.ok) { proxyData=res.data; showToast('✅ 代理設定已儲存','success',4000); }
      else showToast('代理設定儲存失敗：'+(res.error||''),'error');
    } catch(e:any) { showToast('代理設定儲存失敗','error'); }
  }
  async function handleToggleProxy() {
    const current = proxyData?.enabled??false;
    try {
      const res = await api.put('/proxy', { enabled:!current });
      if (res.ok) { proxyData=res.data; sProxyHttps=res.data.httpsProxy||''; sProxyHttp=res.data.httpProxy||''; sProxyNoProxy=res.data.noProxy||'localhost,127.0.0.1'; showToast(res.data.enabled?'🌐 代理已啟用':'代理已停用', res.data.enabled?'info':'success'); }
    } catch(e:any) { showToast('代理切換失敗','error'); }
  }
  async function handleResetProxy() {
    try {
      const res = await api.del('/proxy');
      if (res.ok) { proxyData=res.data; sProxyHttps=''; sProxyHttp=''; sProxyNoProxy='localhost,127.0.0.1'; showToast('代理設定已重置為預設值','info',3000); }
    } catch(e:any) { showToast('代理重置失敗','error'); }
  }
  async function handleSetDifyKey() {
    if (!difyKeyInput.trim()) { showToast('請輸入 Dify API Key','error'); return; }
    try {
      const res = await api.put('/ai/key', { key:difyKeyInput });
      if (res.ok&&res.data?.runtimeKeySet) { difyKeyInput=''; showToast('✅ Dify API Key 已套用','success',5000); await loadConfig(); }
      else showToast('API Key 套用失敗：'+(res.error||''),'error');
    } catch(e:any) { showToast('API Key 套用失敗','error'); }
  }
  async function handleClearDifyKey() {
    try {
      const res = await api.put('/ai/key', { key:'' });
      if (res.ok) { showToast('Dify API Key 已清除','info',4000); await loadConfig(); }
    } catch {}
  }
  async function handleRefreshConfig() { configData=null; await loadConfig(); showToast('配置資訊已重新載入','success'); }
  function handleCreateProfile() {
    const p = createProfile(newProfileName||_generateProfileAlias()); newProfileName='';
    showToast(`✅ 設定檔「${p.name}」已建立`,'success',3000);
  }
  function handleApplyProfile(id: string) {
    applyProfile(id);
    const p=settingsProfiles.find((x:any)=>x.id===id);
    showToast(`已套用設定檔「${p?.name||id}」`,'success',2500);
    settingsDraft=captureCurrentSettings();
  }

  // ── Toolbar ───────────────────────────────────────────────────
  async function handleSetRefreshInterval(sec: number) {
    refreshInterval=sec; customIntervalInput=''; saveRefreshSettings(); startAutoRefresh();
    showToast(sec===0?'自動刷新已關閉':`自動刷新：每 ${sec>=60?(sec/60)+'m':sec+'s'} 刷新一次`, sec===0?'info':'success');
  }
  async function handleSetCustomInterval() {
    const n=parseInt(customIntervalInput,10);
    if (isNaN(n)||n<1||n>3600) { showToast('請輸入 1–3600 之間的秒數','error'); return; }
    refreshInterval=n; customIntervalInput=''; saveRefreshSettings(); startAutoRefresh();
    showToast(`自動刷新：每 ${n}s 刷新一次`,'success');
  }
  async function handleSetTimeRange(val: string) {
    if (!TIME_RANGE_PRESETS.some(p=>p.value===val)) return;
    timeRange=val; saveRefreshSettings();
    if (view==='dashboard') await loadDashboard(false);
    else if (view==='logs') await loadLogs(true);
    showToast(`時間區段：${timeRangeLabel(val)}`,'info');
  }
  async function handleManualRefresh() {
    if (isRefreshing||refreshing||appLoading) return;
    if (view==='dashboard') await loadDashboard(false);
    else if (view==='logs') await loadLogs(false);
    else await loadDashboard(false);
    lastRefreshedAt=new Date();
  }

  // ── Keyboard ──────────────────────────────────────────────────
  function handleKeyDown(e: KeyboardEvent) {
    if (e.key!=='Escape') return;
    if (openUserId) openUserId=null;
    else if (showScenarioModal) showScenarioModal=false;
    else if (view==='settings') handleDiscardSettings();
  }

  // ── Derived ───────────────────────────────────────────────────
  let openUserObj = $derived((users||[]).find((u:any)=>u.id===openUserId));
  let isSelf = $derived(session?.user?.id===openUserId);
  let proxyOn = $derived(proxyData?.enabled===true);

  // ── onMount boot ─────────────────────────────────────────────
  onMount(async () => {
    loadThemeFromStorage();
    loadFontSizeFromStorage();
    loadFontFamilyFromStorage();
    loadSettingsProfiles();
    loadRefreshSettings();

    const saved = restoreSession();
    if (saved) {
      session = saved;
      try {
        const meRes = await authApi.get('/me');
        if (meRes.ok) { session={...saved,user:meRes.data?.user??saved.user}; saveSession(session); }
        else clearSession();
      } catch { /* keep optimistically */ }
    }

    await loadEnabledMethods();
    if (enabledMethods.length>0) loginMethod=enabledMethods[0].type||'local';

    if (session) {
      appLoading=true;
      await loadDemoMode();
      await loadDashboard(true);
      if (can('users:read')) { loadUsers(); loadAuthSettings(); }
      startClock();
      startAutoRefresh();
    } else {
      appLoading=false;
    }

    window.addEventListener('keydown', handleKeyDown);
  });
  onDestroy(() => {
    if (autoRefreshTimer) clearInterval(autoRefreshTimer);
    if (clockTimerHandle) clearInterval(clockTimerHandle);
    if (typeof window !== 'undefined') window.removeEventListener('keydown', handleKeyDown);
  });
</script>

<svelte:head>
  <title>NEXTOPS – 智能運維調度指揮中心</title>
</svelte:head>

<!-- ══════════════════════════════════════════════════════════
     LOGIN PAGE
     ══════════════════════════════════════════════════════════ -->
{#if !session}
<div class="login-page">
  <div class="login-card">
    <div class="login-logo">
      <div class="login-logo-icon"><i class="fas fa-shield-alt"></i></div>
      <div>
        <div class="login-logo-text">NEXTOPS</div>
        <div class="login-logo-sub">智能運維調度指揮中心</div>
      </div>
    </div>

    {#if loginStep === 'totp'}
      <!-- TOTP step -->
      <div class="animate-fade-in">
        <h2 class="login-title">雙因素驗證</h2>
        <p class="login-subtitle" style="display:flex;align-items:center;gap:.4rem">
          <i class="fas fa-mobile-alt"></i>
          請開啟 Google Authenticator 輸入目前的 6 位數驗證碼
        </p>
        {#if loginError}<div class="login-error"><i class="fas fa-exclamation-circle"></i> {loginError}</div>{/if}
        <form onsubmit={(e)=>{e.preventDefault();handleTotpSubmit();}}>
          <div style="display:flex;justify-content:center;margin:1.25rem 0">
            <input id="totp-code" class="totp-input" type="text" inputmode="numeric"
              pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code"
              placeholder="000000" autofocus disabled={authLoading} />
          </div>
          <button class="login-btn" type="submit" disabled={authLoading}>
            {#if authLoading}<span class="spinner" style="width:1rem;height:1rem;border-width:2px;display:inline-block"></span> 驗證中...
            {:else}<i class="fas fa-check-circle"></i> 確認驗證碼{/if}
          </button>
        </form>
        <button onclick={()=>{loginStep='credentials';loginChallenge=null;loginError=null;}}
          type="button" style="width:100%;margin-top:.75rem;background:none;border:none;color:#475569;font-size:.78rem;cursor:pointer;padding:.35rem">
          <i class="fas fa-arrow-left"></i> 返回登入
        </button>
      </div>
    {:else}
      <!-- Credentials step -->
      <h2 class="login-title">系統登入</h2>
      <p class="login-subtitle">混合資源調度指揮中心 — 請先驗證身份</p>

      {#if enabledMethods.length > 1}
      <div class="login-methods">
        {#each enabledMethods as m}
          <button class="login-method-tab {loginMethod===m.type?'active':''}"
            onclick={()=>{loginMethod=m.type;loginError=null;}}>
            <i class="fas {AUTH_METHOD_ICONS[m.type]||'fa-key'}"></i>
            {AUTH_METHOD_LABELS[m.type]||m.type}
          </button>
        {/each}
      </div>
      {/if}

      {#if loginError}<div class="login-error"><i class="fas fa-exclamation-circle"></i> {loginError}</div>{/if}

      {#if loginMethod === 'gitlab'}
        <div style="margin-top:.5rem">
          <button class="login-btn login-btn--gitlab" type="button"
            onclick={handleGitLabLogin} disabled={authLoading}>
            {#if authLoading}<span class="spinner" style="width:1rem;height:1rem;border-width:2px;display:inline-block"></span> 跳轉中...
            {:else}<i class="fab fa-gitlab"></i> 使用 GitLab 帳號登入{/if}
          </button>
          <p style="text-align:center;font-size:.72rem;color:#475569;margin-top:.75rem">將跳轉至 GitLab 進行 OAuth 2.0 授權</p>
        </div>
      {:else}
        <form onsubmit={(e)=>{e.preventDefault();handleLogin();}}>
          <div class="login-form-group">
            <label class="login-label" for="login-username">{loginMethod==='ad'?'AD 帳號':'帳號'}</label>
            <input id="login-username" class="login-input" type="text"
              autocomplete="username" placeholder={loginMethod==='ad'?'DOMAIN\\username 或 UPN':'輸入帳號'}
              disabled={authLoading} autofocus />
          </div>
          <div class="login-form-group">
            <label class="login-label" for="login-password">密碼</label>
            <div class="login-input-wrap">
              <input id="login-password" class="login-input" type="password"
                autocomplete="current-password" placeholder="輸入密碼"
                disabled={authLoading} />
            </div>
          </div>
          <button class="login-btn {loginMethod==='ad'?'login-btn--ad':''}" type="submit" disabled={authLoading}>
            {#if authLoading}<span class="spinner" style="width:1rem;height:1rem;border-width:2px;display:inline-block"></span> 登入中...
            {:else}<i class="fas {loginMethod==='ad'?'fa-sitemap':'fa-sign-in-alt'}"></i> {loginMethod==='ad'?'AD 登入':'登入'}{/if}
          </button>
        </form>
      {/if}

      {#if loginMethod==='local'||loginMethod==='ad'}
      <div class="login-demo-hint">
        <i class="fas fa-flask"></i>
        Demo 帳號：
        <code>admin</code>/<code>admin123</code> (管理員) &nbsp;·&nbsp;
        <code>alice</code>/<code>alice123</code> (工程師) &nbsp;·&nbsp;
        <code>carol</code>/<code>carol123</code> (檢視員)
      </div>
      {/if}
    {/if}

    <div class="login-footer">
      NEXTOPS v2.0 &nbsp;|&nbsp; <span>Powered by SvelteKit + Hono</span>
    </div>
  </div>
</div>

<!-- ══════════════════════════════════════════════════════════
     MAIN APP
     ══════════════════════════════════════════════════════════ -->
{:else if appLoading && !dashboardData}
  <div class="loading-screen">
    <div class="spinner"></div>
    <p class="loading-text">正在初始化監控系統數據...</p>
  </div>

{:else if view === 'settings'}
<!-- ──────────────────────────────────────── SETTINGS PAGE ───── -->
<div class="settings-page">
  <div class="settings-topbar">
    <button class="btn-secondary" onclick={()=>handleDiscardSettings()} style="padding:.45rem .9rem;font-size:.78rem">
      <i class="fas fa-arrow-left"></i> 返回主看板
    </button>
    <div class="settings-topbar-title">
      <i class="fas fa-cog"></i> 系統設定
    </div>
    <div style="margin-left:auto;display:flex;gap:.6rem">
      <button class="btn-secondary" onclick={handleDiscardSettings} style="font-size:.78rem;color:#f87171;border-color:rgba(239,68,68,.3)">
        <i class="fas fa-times"></i> 放棄設定
      </button>
      <button class="btn-primary" onclick={handleSaveSettings} style="font-size:.78rem">
        <i class="fas fa-save"></i> 儲存設定
      </button>
    </div>
  </div>

  <div class="settings-layout">
    <nav class="settings-nav">
      {#each [{id:'appearance',icon:'fa-palette',label:'外觀設定'},{id:'data',icon:'fa-plug',label:'資料源控制'},{id:'proxy',icon:'fa-network-wired',label:'代理伺服器'},{id:'profiles',icon:'fa-layer-group',label:'設定檔管理'}] as n}
        <div class="settings-nav-item {settingsTab===n.id?'active':''}" role="button" tabindex="0"
          onclick={()=>handleSettingsNav(n.id)} onkeydown={(e)=>{if(e.key==='Enter')handleSettingsNav(n.id);}}>
          <i class="fas {n.icon} s-nav-icon"></i> <span>{n.label}</span>
        </div>
      {/each}
    </nav>

    <div class="settings-content">
      {#if settingsTab==='appearance'}
      <div class="settings-section">
        <h2 class="settings-section-title"><i class="fas fa-palette"></i> 外觀設定</h2>
        <div class="settings-card">
          <div class="settings-card-header"><i class="fas fa-swatchbook"></i> 介面主題</div>
          {#each [{key:'dark',label:'深色系',icon:'fa-moon'},{key:'mid',label:'中間色系',icon:'fa-adjust'},{key:'light',label:'亮色系',icon:'fa-sun'}] as g}
            <div style="margin-bottom:1.5rem">
              <div class="settings-group-label"><i class="fas {g.icon}"></i> {g.label}</div>
              <div class="theme-grid">
                {#each THEMES.filter(t=>t.group===g.key) as t}
                  <div class="theme-swatch {currentTheme===t.id?'theme-swatch--active':''}" role="button" tabindex="0" title={t.label}
                    onclick={()=>{applyTheme(t.id);}} onkeydown={(e)=>{if(e.key==='Enter')applyTheme(t.id);}}>
                    <div class="theme-swatch-preview">
                      {#each t.preview as c,i}<div style="flex:{i===0?2:1};background:{c}"></div>{/each}
                    </div>
                    <div class="theme-swatch-label">
                      <i class="fas {t.icon}"></i> {t.label}
                      {#if currentTheme===t.id}<i class="fas fa-check" style="margin-left:auto;color:var(--accent-primary)"></i>{/if}
                    </div>
                  </div>
                {/each}
              </div>
            </div>
          {/each}
        </div>
        <div class="settings-card">
          <div class="settings-card-header"><i class="fas fa-text-height"></i> 字體大小
            <span style="margin-left:auto;font-size:.7rem;color:var(--text-muted)">
              目前：{FONT_SIZES.find(f=>f.id===currentFontSize)?.size??'14px'}
            </span>
          </div>
          <div class="font-size-picker">
            {#each FONT_SIZES as f}
              <button class="font-size-btn {currentFontSize===f.id?'font-size-btn--active':''}" onclick={()=>applyFontSize(f.id)}>{f.label}</button>
            {/each}
          </div>
        </div>
        <div class="settings-card">
          <div class="settings-card-header"><i class="fas fa-font"></i> 字型選擇
            <span style="margin-left:auto;font-size:.7rem;color:var(--text-muted)">
              目前：{FONT_FAMILIES.find(f=>f.id===currentFontFamily)?.label??'Inter'}
            </span>
          </div>
          <div class="font-family-picker">
            {#each FONT_FAMILIES as f}
              <button class="font-family-btn {currentFontFamily===f.id?'font-family-btn--active':''}"
                onclick={()=>applyFontFamily(f.id)} style="font-family:{f.css}">{f.label}</button>
            {/each}
          </div>
        </div>
      </div>

      {:else if settingsTab==='data'}
      <div class="settings-section">
        <h2 class="settings-section-title"><i class="fas fa-plug"></i> 資料源控制</h2>
        <div class="settings-card">
          <div class="settings-card-header"><i class="fas fa-sliders-h"></i> 資料模式</div>
          <div class="config-demo-card {demoMode?'config-demo-card--on':''}">
            <div style="display:flex;align-items:center;gap:.75rem;flex:1">
              <div class="config-demo-icon"><i class="fas fa-{demoMode?'flask':'satellite-dish'}"></i></div>
              <div>
                <div style="font-size:.82rem;font-weight:700;color:{demoMode?'#fbbf24':'var(--text-bright)'}">
                  Demo 模式 — {demoMode?'已開啟':'已關閉'}
                </div>
                <div style="font-size:.7rem;color:var(--text-muted);margin-top:.2rem">
                  {demoMode?'目前使用模擬資料；關閉後將呼叫真實 API':'目前呼叫真實 API；開啟後使用模擬資料'}
                </div>
              </div>
            </div>
            <button class="{demoMode?'btn-demo-active':'btn-secondary'}" onclick={toggleDemo} style="flex-shrink:0;min-width:6rem">
              <i class="fas fa-power-off"></i> {demoMode?'關閉':'開啟'}
            </button>
          </div>
        </div>
        {#if configData}
        <div class="settings-card">
          <div class="settings-card-header"><i class="fas fa-plug"></i> 資料源連線狀態
            <button class="btn-secondary" onclick={handleRefreshConfig} style="margin-left:auto;font-size:.7rem;padding:.3rem .7rem">
              <i class="fas fa-sync-alt"></i> 重新載入
            </button>
          </div>
          <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:.75rem">
            {#each [['Prometheus',configData.prometheusEnabled],['Elasticsearch',configData.esEnabled],['Dify AI',configData.aiEnabled]] as [label,on]}
              <div class="settings-status-chip">
                <p style="font-size:.6rem;color:var(--text-muted);text-transform:uppercase;letter-spacing:.08em;margin-bottom:.3rem">{label}</p>
                {#if on}<span style="color:#34d399;font-size:.72rem"><i class="fas fa-check-circle"></i> 已配置</span>
                {:else}<span style="color:#f87171;font-size:.72rem"><i class="fas fa-times-circle"></i> 未配置</span>{/if}
              </div>
            {/each}
          </div>
        </div>
        {#if configData.aiEnabled}
        <div class="settings-card">
          <div class="settings-card-header"><i class="fas fa-robot" style="color:#8b5cf6"></i> Dify API Key（執行時覆蓋）
            <span style="margin-left:auto;font-size:.68rem;color:{configData.difyApiKeySet?'#34d399':'#f87171'}">
              {configData.difyApiKeySet?'✓ 環境變數已設定':'⚠ 環境變數未設定'}
            </span>
          </div>
          <div style="display:flex;gap:.5rem">
            <input bind:value={difyKeyInput} class="form-input" type="password" placeholder="輸入 API Key 暫時覆蓋…" style="flex:1;font-family:monospace;font-size:.75rem" autocomplete="off"/>
            <button class="btn-secondary" onclick={handleSetDifyKey} style="flex-shrink:0">
              <i class="fas fa-key"></i> 套用
            </button>
            <button class="btn-secondary" onclick={handleClearDifyKey} style="flex-shrink:0;color:#f87171;border-color:rgba(239,68,68,.3)">
              <i class="fas fa-eraser"></i> 清除
            </button>
          </div>
          <p style="font-size:.65rem;color:var(--text-muted);margin-top:.4rem">⚡ 此欄位僅在記憶體中暫存，重啟後失效。</p>
        </div>
        {/if}
        {/if}
        <p style="font-size:.65rem;color:var(--text-muted);margin-top:.5rem;text-align:center">永久配置請更新 .dev.vars（本地）或 Cloudflare Secrets（生產）後重新部署。</p>
      </div>

      {:else if settingsTab==='proxy'}
      <div class="settings-section">
        <h2 class="settings-section-title"><i class="fas fa-network-wired"></i> 代理伺服器設定</h2>
        <div class="settings-card">
          <div class="settings-card-header">
            <i class="fas fa-toggle-on" style="color:{proxyOn?'#34d399':'var(--text-muted)'}"></i>
            代理開關
            <span style="margin-left:auto;font-size:.7rem;color:{proxyOn?'#34d399':'var(--text-muted)'}">
              {proxyOn?'● 已啟用':'○ 已停用（預設）'}
            </span>
          </div>
          <div class="proxy-config-card {proxyOn?'proxy-config-card--on':''}">
            <div style="display:flex;align-items:center;gap:.75rem;margin-bottom:.75rem">
              <div style="flex:1">
                <div style="font-size:.82rem;font-weight:600;color:{proxyOn?'#34d399':'var(--text-secondary)'}">
                  <i class="fas fa-{proxyOn?'check-circle':'circle'}" style="color:{proxyOn?'#34d399':'#475569'}"></i>
                  透過代理轉發 API 請求
                </div>
                <div style="font-size:.68rem;color:var(--text-muted);margin-top:.2rem">
                  停用時直接連線 Prometheus / ES / Dify；啟用後所有後端呼叫經代理轉發
                </div>
              </div>
              <button class="{proxyOn?'btn-demo-active':'btn-secondary'}" onclick={handleToggleProxy} style="flex-shrink:0;min-width:5.5rem">
                <i class="fas fa-power-off"></i> {proxyOn?'停用':'啟用'}
              </button>
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:.6rem;margin-bottom:.6rem">
              <div>
                <label style="font-size:.65rem;color:var(--text-muted);display:block;margin-bottom:.25rem">HTTPS 代理</label>
                <input bind:value={sProxyHttps} class="form-input" type="text" placeholder="https://proxy.corp.local:8080" style="font-size:.73rem;font-family:monospace"/>
              </div>
              <div>
                <label style="font-size:.65rem;color:var(--text-muted);display:block;margin-bottom:.25rem">HTTP 代理</label>
                <input bind:value={sProxyHttp} class="form-input" type="text" placeholder="http://proxy.corp.local:8080" style="font-size:.73rem;font-family:monospace"/>
              </div>
            </div>
            <div style="margin-bottom:.75rem">
              <label style="font-size:.65rem;color:var(--text-muted);display:block;margin-bottom:.25rem">不使用代理（No Proxy）— 逗號分隔主機名稱</label>
              <input bind:value={sProxyNoProxy} class="form-input" type="text" placeholder="localhost,127.0.0.1,10.0.0.0/8" style="font-size:.73rem;font-family:monospace"/>
            </div>
            <div style="display:flex;gap:.5rem">
              <button class="btn-secondary" onclick={handleSaveProxy} style="flex:1"><i class="fas fa-save"></i> 儲存代理設定</button>
              <button class="btn-secondary" onclick={handleResetProxy} style="color:#f87171;border-color:rgba(239,68,68,.3)"><i class="fas fa-undo"></i> 重置</button>
            </div>
            <p style="font-size:.63rem;color:var(--text-muted);margin-top:.5rem">⚡ 代理設定僅在記憶體中暫存；重啟後失效。如需永久設定請加入環境變數 HTTP_PROXY / HTTPS_PROXY。</p>
          </div>
        </div>
      </div>

      {:else if settingsTab==='profiles'}
      <div class="settings-section">
        <h2 class="settings-section-title"><i class="fas fa-layer-group"></i> 設定檔管理</h2>
        <div class="settings-card">
          <div class="settings-card-header"><i class="fas fa-plus-circle"></i> 儲存目前設定為新設定檔</div>
          <div style="display:flex;gap:.5rem;align-items:center">
            <input bind:value={newProfileName} class="form-input" type="text" placeholder="輸入名稱（留空則自動產生）…" style="flex:1;font-size:.8rem"/>
            <button class="btn-secondary" onclick={()=>{newProfileName=_generateProfileAlias();}} style="flex-shrink:0;font-size:.72rem;padding:.4rem .75rem" title="隨機產生別名">
              <i class="fas fa-dice"></i>
            </button>
            <button class="btn-primary" onclick={handleCreateProfile} style="flex-shrink:0;font-size:.78rem;white-space:nowrap">
              <i class="fas fa-save"></i> 儲存設定檔
            </button>
          </div>
          <p style="font-size:.65rem;color:var(--text-muted);margin-top:.4rem">
            目前設定（主題 <strong>{THEMES.find(t=>t.id===currentTheme)?.label||''}</strong>、
            字體 <strong>{FONT_SIZES.find(f=>f.id===currentFontSize)?.label||''}</strong>、
            字族 <strong>{FONT_FAMILIES.find(f=>f.id===currentFontFamily)?.label||''}</strong>）將被快照儲存。
          </p>
        </div>
        <div class="settings-card">
          <div class="settings-card-header"><i class="fas fa-list"></i> 已儲存的設定檔
            <span style="margin-left:auto;font-size:.7rem;color:var(--text-muted)">{settingsProfiles.length} 個</span>
          </div>
          {#if settingsProfiles.length > 0}
            <div class="profile-list">
              {#each settingsProfiles as p}
                {@const isActive = p.id===getActiveProfileId()}
                {@const isDefault = p.id==='__default__'}
                <div class="profile-item {isActive?'profile-item--active':''}">
                  <div style="flex:1;min-width:0">
                    <div style="display:flex;align-items:center;gap:.5rem;flex-wrap:wrap">
                      <span style="font-size:.82rem;font-weight:700;color:var(--text-bright)">{p.name}</span>
                      {#if isDefault}<span class="profile-item-badge profile-item-badge--default"><i class="fas fa-star"></i> 預設</span>{/if}
                      {#if isActive}<span class="profile-item-badge profile-item-badge--active"><i class="fas fa-check-circle"></i> 使用中</span>{/if}
                    </div>
                    <div style="font-size:.65rem;color:var(--text-muted);margin-top:.2rem">
                      {THEMES.find(t=>t.id===p.settings?.theme)?.label||''} · {FONT_SIZES.find(f=>f.id===p.settings?.fontSize)?.label||''} · {p.createdAt?.slice(0,10)||''}
                    </div>
                  </div>
                  <div style="display:flex;gap:.4rem;flex-shrink:0">
                    {#if !isActive}<button class="btn-secondary" onclick={()=>handleApplyProfile(p.id)} style="font-size:.72rem;padding:.3rem .7rem"><i class="fas fa-magic"></i> 套用</button>{/if}
                    {#if !isDefault}<button class="btn-secondary" onclick={()=>deleteProfile(p.id)} style="font-size:.72rem;padding:.3rem .7rem;color:#f87171;border-color:rgba(239,68,68,.3)"><i class="fas fa-trash"></i></button>{/if}
                  </div>
                </div>
              {/each}
            </div>
          {:else}
            <p style="color:var(--text-muted);font-size:.78rem;text-align:center;padding:1rem 0">尚無設定檔。請使用上方表單建立第一個設定檔。</p>
          {/if}
        </div>
      </div>
      {/if}
    </div><!-- /settings-content -->
  </div><!-- /settings-layout -->
</div><!-- /settings-page -->

{:else}
<!-- ──────────────────────────────────────── MAIN LAYOUT ───── -->
<div class="app-root">
  <!-- Sidebar -->
  <aside class="sidebar">
    <div class="sidebar-logo">
      <div class="sidebar-logo-icon"><i class="fas fa-shield-alt" style="font-size:1.1rem"></i></div>
      <span class="sidebar-logo-text">NEXTOPS</span>
    </div>
    <nav class="nav-section">
      {#each [
        {id:'dashboard',icon:'fa-th-large', label:'全球矩陣大盤',perm:'dashboard:read'},
        {id:'logs',     icon:'fa-stream',   label:'智能日誌流',  perm:'logs:read'},
        {id:'audit',    icon:'fa-chart-line',label:'效能審計',   perm:'audit:read'},
        {id:'users',    icon:'fa-users-cog',label:'帳戶管理',    perm:'users:read'},
      ].filter(n=>can(n.perm)) as n}
        <div class="nav-item {(view===n.id||(view==='report'&&n.id==='dashboard'))?'active':''}"
          role="button" tabindex="0" onclick={()=>handleNav(n.id as View)}
          onkeydown={(e)=>{if(e.key==='Enter')handleNav(n.id as View);}}>
          <i class="fas {n.icon} nav-icon"></i><span>{n.label}</span>
        </div>
      {/each}
    </nav>
    <div class="sidebar-footer">
      {#if can('config:read')}
        <div class="nav-item {view==='settings'?'active':''}" role="button" tabindex="0"
          style="justify-content:center;gap:.5rem;margin-bottom:.35rem"
          onclick={handleOpenConfig} onkeydown={(e)=>{if(e.key==='Enter')handleOpenConfig();}}>
          <i class="fas fa-cog" style="font-size:.8rem"></i>
          <span style="font-size:.78rem">系統設定</span>
        </div>
      {/if}
      <div class="sidebar-admin">
        <div class="sidebar-avatar">
          {(session?.user?.avatarInitials||session?.user?.username?.slice(0,2)||'??').toUpperCase()}
        </div>
        <div>
          <div style="font-size:.75rem;color:var(--text-secondary);font-weight:600">{session?.user?.displayName||'—'}</div>
          <div class="sidebar-admin-info">{ROLE_LABELS[session?.user?.role]||session?.user?.role}</div>
        </div>
        <button class="btn-secondary" onclick={handleLogout} style="margin-left:auto;padding:.3rem .5rem;font-size:.7rem" title="登出">
          <i class="fas fa-sign-out-alt"></i>
        </button>
      </div>
    </div>
  </aside>

  <!-- Main area -->
  <div class="main-area">
    <!-- Error Banner -->
    {#if apiErrors.length > 0}
    <div class="error-banner">
      {#each apiErrors as err}
        <div class="error-banner-item">
          <i class="fas fa-exclamation-triangle error-banner-icon"></i>
          <span class="error-banner-source">{err.source}</span>
          <span class="error-banner-sep">›</span>
          <span class="error-banner-msg">{err.message}</span>
          <button class="error-banner-dismiss" onclick={()=>{apiErrors=apiErrors.filter((e:any)=>e.id!==err.id);}} title="關閉">×</button>
        </div>
      {/each}
    </div>
    {/if}

    <!-- ── DASHBOARD ─────────────────────────────────────────── -->
    {#if view === 'dashboard'}
    <div style="flex:1;overflow:hidden;display:flex;flex-direction:column">
      <header class="main-header">
        <div style="display:flex;align-items:center;gap:.875rem;flex-wrap:wrap">
          <h2 class="header-title">全球 <span>矩陣大盤</span></h2>
          {#if dashboardData?.dataSource}{@html dsBadge(dashboardData.dataSource)}{/if}
          {#if demoMode}<button class="btn-demo-active" onclick={toggleDemo} title="點擊關閉 Demo 模式">
            <span class="demo-mode-pulse"></span>
            <i class="fas fa-flask"></i> Demo 模式
          </button>{/if}
        </div>
        <div style="display:flex;align-items:center;gap:.65rem;flex-wrap:wrap">
          <span class="header-time" id="live-clock">{clockStr}</span>
          <div class="header-divider"></div>
          {#if can('scenarios:write')}
          <button class="btn-secondary" onclick={async()=>{showScenarioModal=true;if(!scenarioData)await loadScenarios();}} title="切換 Demo 場景">
            <i class="fas fa-theater-masks"></i> 場景
          </button>
          {/if}
          <button class="btn-primary" onclick={async()=>{await loadDashboard(false);showToast('一鍵點檢完成','success');}} title="一鍵點檢" disabled={isRefreshing}>
            <i class="fas fa-search-plus"></i> 一鍵點檢
          </button>
        </div>
      </header>

      <!-- Dashboard Toolbar -->
      <div class="dashboard-toolbar">
        <div class="toolbar-group">
          <span class="toolbar-icon"><i class="fas fa-history"></i></span>
          <select class="toolbar-select" value={timeRange} onchange={(e)=>handleSetTimeRange((e.target as HTMLSelectElement).value)}>
            {#each TIME_RANGE_PRESETS as p}<option value={p.value}>{p.label}</option>{/each}
          </select>
        </div>
        <div class="toolbar-divider"></div>
        <div class="toolbar-group">
          <span class="toolbar-icon"><i class="fas fa-sync-alt"></i></span>
          <select class="toolbar-select" value={String(refreshInterval)} onchange={(e)=>handleSetRefreshInterval(Number((e.target as HTMLSelectElement).value))}>
            {#each REFRESH_PRESETS as p}<option value={String(p.value)}>{p.label}</option>{/each}
          </select>
          <span class="toolbar-hint">自訂(s):</span>
          <input class="toolbar-custom-input" type="number" min="1" max="3600" placeholder="秒"
            bind:value={customIntervalInput}
            onkeydown={(e)=>{if(e.key==='Enter')handleSetCustomInterval();}}/>
          <button class="toolbar-btn-apply" onclick={handleSetCustomInterval}>套用</button>
        </div>
        <div class="toolbar-group toolbar-group--right">
          {#if lastRefreshedAt}
            <span class="toolbar-status-text">更新於 {fmtTime(lastRefreshedAt)}</span>
          {/if}
          <button class="toolbar-refresh-btn {isRefreshing?'toolbar-refresh-btn--spinning':''}"
            onclick={handleManualRefresh} disabled={isRefreshing}>
            <i class="fas fa-redo {isRefreshing?'spin-anim':''}"></i>
            {isRefreshing?'刷新中...':'手動刷新'}
          </button>
        </div>
      </div>

      <!-- Dashboard Content -->
      <div style="flex:1;overflow-y:auto;padding:1.5rem">
        {#if !dashboardData}
          <div class="loading-screen"><div class="spinner"></div><p class="loading-text">載入中...</p></div>
        {:else}
          <!-- KPI Cards -->
          <div class="kpi-grid">
            {#each (dashboardData.kpi||[]) as kpi}
            <div class="glass-card kpi-card">
              <p class="kpi-title {kpi.status==='critical'?'kpi-title--warn':''}">{kpi.label}</p>
              <div class="kpi-donut-wrap">
                {@html svgDonut(kpi.value, kpi.status==='critical'?'red':kpi.status==='warning'?'blue':'cyan')}
              </div>
              {#if kpi.sparkline}<div style="margin-top:.75rem">{@html barSparkline(kpi.sparkline)}</div>{/if}
            </div>
            {/each}
          </div>

          <!-- Cluster Grid -->
          <div class="cluster-grid">
            {#each (dashboardData.clusters||[]) as cluster, i}
            {@const statusCls = cluster.status==='critical'?'glass-card--critical':cluster.status==='warning'?'glass-card--warning':''}
            <div class="glass-card env-card {statusCls}">
              {#if cluster.alerts > 0}
              <button class="badge-alert" onclick={()=>loadReport(cluster)} title="查看診斷報告">
                <i class="fas fa-exclamation-triangle"></i> {cluster.alerts} 個告警
              </button>
              {/if}
              <p class="env-card-name">{cluster.name}</p>
              <p class="env-card-type">{cluster.type||'Kubernetes'}</p>
              <table class="resource-table">
                <thead><tr>
                  <th>資源</th><th>使用率</th><th>可用</th><th>總量</th>
                </tr></thead>
                <tbody>
                  {#each (cluster.resources||[]) as r}
                  <tr>
                    <td><span class="metric-label">
                      <i class="fas fa-microchip {r.type==='node'?'icon-node':'icon-k8s'}"></i>{r.name}
                    </span></td>
                    <td><span class="metric-val {metricColorClass(r.usagePct)}">{r.usagePct}%</span></td>
                    <td><span class="metric-val mv-blue">{r.available}</span></td>
                    <td><span class="metric-val" style="color:#475569">{r.total}</span></td>
                  </tr>
                  {/each}
                </tbody>
              </table>
              {#if can('diagnostics:read')}
              <div style="display:flex;gap:.5rem;margin-top:.875rem">
                <button class="btn-secondary" style="flex:1;font-size:.72rem" onclick={()=>loadReport(cluster)}>
                  <i class="fas fa-stethoscope"></i> 智能診斷
                </button>
                {#if can('audit:read')}
                <button class="btn-secondary" style="font-size:.72rem" onclick={async()=>{currentCluster=cluster;view='audit';await loadAudit(cluster.id);}}>
                  <i class="fas fa-chart-line"></i>
                </button>
                {/if}
              </div>
              {/if}
            </div>
            {/each}
          </div>
        {/if}
      </div>
    </div>

    <!-- ── REPORT ─────────────────────────────────────────────── -->
    {:else if view === 'report'}
    <div style="flex:1;overflow:hidden;display:flex;flex-direction:column">
      <div class="report-header">
        <button class="report-back" onclick={()=>{view='dashboard';reportData=null;chatHistory=[];}} title="返回">
          <i class="fas fa-arrow-left"></i>
        </button>
        <div>
          <h2 class="header-title" style="font-size:1.1rem">智能 <span>診斷分析報告</span></h2>
          {#if reportData?.clusterName}<p style="font-size:.72rem;color:#475569;margin-top:.15rem">{reportData.clusterName}</p>{/if}
        </div>
        {#if reportData?.dataSource}<div style="margin-left:auto">{@html dsBadge(reportData.dataSource)}</div>{/if}
      </div>

      {#if !reportData}
        <div class="loading-screen"><div class="spinner"></div><p class="loading-text">AI 診斷分析中...</p></div>
      {:else}
      <div style="flex:1;overflow:hidden;display:flex">
        <!-- Left: Report content -->
        <div style="flex:1;overflow-y:auto;padding:1.5rem">
          <!-- RCA Card -->
          <div class="rca-card glass-card animate-fade-in" style="margin-bottom:1.5rem">
            <p class="rca-title"><i class="fas fa-brain" style="color:#3b82f6;margin-right:.5rem"></i>{reportData.title||'診斷報告'}</p>
            <div class="rca-body">{@html renderMarkdown(reportData.summary||reportData.rca||'')}</div>
            {#if reportData.confidence!=null}
            <span class="rca-confidence"><i class="fas fa-chart-bar"></i> 置信度 {Math.round(reportData.confidence*100)}%</span>
            {/if}
          </div>

          <!-- Recommendations -->
          <div class="glass-card" style="padding:1.5rem;margin-bottom:1.5rem">
            <div style="display:flex;align-items:center;gap:.5rem;margin-bottom:.875rem">
              <i class="fas fa-bolt" style="color:#10b981"></i>
              <span style="font-size:.7rem;font-weight:700;color:#10b981;text-transform:uppercase;letter-spacing:.12em">推薦處置建議</span>
              <span style="font-size:.68rem;color:#475569;font-weight:400">（點擊可向 AI 詢問詳情）</span>
            </div>
            <div style="display:flex;flex-direction:column;gap:.35rem">
              {#each (reportData.recommendations||reportData.remediation||[]) as rec, ri}
              <div class="remedy-item" role="button" tabindex="0"
                onclick={()=>sendChat(`請詳細說明建議 ${ri+1}：${typeof rec==='string'?rec:rec.text||''}`)}
                onkeydown={(e)=>{if(e.key==='Enter')sendChat(`請詳細說明建議 ${ri+1}：${typeof rec==='string'?rec:rec.text||''}`);}}>
                <span class="remedy-num">{String(ri+1).padStart(2,'0')}.</span>
                <span class="remedy-text">{typeof rec==='string'?rec:rec.text||rec.description||''}</span>
              </div>
              {/each}
            </div>
          </div>

          <!-- Drill chart if available -->
          {#if reportData.drillDown?.data?.length}
          <div class="glass-card" style="padding:1.5rem">
            <div style="font-size:.72rem;font-weight:700;color:#94a3b8;text-transform:uppercase;letter-spacing:.1em;margin-bottom:.875rem">
              <i class="fas fa-chart-area" style="margin-right:.35rem"></i>異常指標趨勢
            </div>
            <div class="drill-chart-wrap">
              <div class="drill-chart-bars">
                {#each (reportData.drillDown.data||[]) as v}
                  {@const max=Math.max(...(reportData.drillDown.data||[1]),1)}
                  {@const h=Math.max(2,(v/max)*112)}
                  <div class="drill-bar {v/max>0.8?'drill-bar--alert':'drill-bar--normal'}" style="height:{h}px"></div>
                {/each}
              </div>
              <div class="drill-chart-footer">
                <span>{reportData.drillDown.startLabel||'Start'}</span>
                <span style="color:#94a3b8">{reportData.drillDown.metric||''}</span>
                <span>{reportData.drillDown.peakLabel||'Peak'}</span>
              </div>
            </div>
          </div>
          {/if}
        </div>

        <!-- Right: Chat panel -->
        {#if can('ai:chat')}
        <div class="chat-panel">
          <div class="chat-header">
            <div class="chat-avatar"><i class="fas fa-robot"></i></div>
            <div>
              <div class="chat-bot-name">Dify AI</div>
              <div class="chat-status">
                <span class="chat-status-dot"></span>
                <span class="chat-status-text">智能助理</span>
              </div>
            </div>
            <button class="btn-secondary" style="margin-left:auto;padding:.2rem .5rem;font-size:.68rem"
              onclick={()=>{chatHistory=[];showToast('對話記錄已清除','info');}}>
              <i class="fas fa-trash-alt"></i>
            </button>
          </div>
          <div class="chat-messages" id="chat-messages">
            {#if chatHistory.length===0}
            <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;height:100%;gap:.5rem;color:#475569;text-align:center;padding:1.5rem">
              <i class="fas fa-robot" style="font-size:2rem;opacity:.3"></i>
              <p style="font-size:.75rem">針對此診斷報告向 AI 詢問問題</p>
            </div>
            {/if}
            {#each chatHistory as msg}
              <div class="chat-msg {msg.role==='user'?'chat-msg--user':'chat-msg--ai'}">
                <div class="chat-bubble {msg.role==='user'?'chat-bubble--user':'chat-bubble--ai'}">
                  {#if msg.loading}
                    <div class="chat-typing"><span></span><span></span><span></span></div>
                  {:else}
                    {@html renderMarkdown(msg.content||'')}
                  {/if}
                </div>
              </div>
            {/each}
          </div>
          <div class="chat-suggestions">
            {#each ['根本原因是什麼？','如何修復此問題？','影響範圍評估','預防措施建議'] as s}
              <button class="chat-suggestion" onclick={()=>sendChat(s)} disabled={chatLoading}>{s}</button>
            {/each}
          </div>
          <div class="chat-input-area">
            <div class="chat-input-wrap">
              <input class="chat-input" type="text" placeholder="輸入問題…" bind:value={chatInputVal}
                disabled={chatLoading}
                onkeydown={(e)=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();sendChat(chatInputVal);}}}/>
              <button class="chat-send" onclick={()=>sendChat(chatInputVal)} disabled={chatLoading||!chatInputVal.trim()}>
                <i class="fas fa-paper-plane"></i>
              </button>
            </div>
          </div>
        </div>
        {/if}
      </div>
      {/if}
    </div>

    <!-- ── LOGS ───────────────────────────────────────────────── -->
    {:else if view === 'logs'}
    <div style="flex:1;overflow:hidden;display:flex;flex-direction:column">
      <header class="main-header">
        <div style="display:flex;align-items:center;gap:.875rem;flex-wrap:wrap">
          <h2 class="header-title">智能 <span>日誌流</span></h2>
          <span style="background:rgba(37,99,235,.15);color:#60a5fa;font-size:.7rem;padding:.2rem .6rem;border-radius:999px;border:1px solid rgba(37,99,235,.25)">
            共 {logData.total} 條
          </span>
          {#if logData.dataSource}{@html dsBadge(logData.dataSource)}{/if}
        </div>
        <div class="log-toolbar">
          <select class="form-select" value={logFilter.level} onchange={(e)=>{logFilter={...logFilter,level:(e.target as HTMLSelectElement).value};loadLogs(true);}}>
            {#each ['','INFO','WARN','ERROR','CRITICAL','DEBUG'] as l}<option value={l}>{l||'全部級別'}</option>{/each}
          </select>
          <select class="form-select" value={logFilter.cluster} onchange={(e)=>{logFilter={...logFilter,cluster:(e.target as HTMLSelectElement).value};loadLogs(true);}}>
            <option value="">全部叢集</option>
            {#each (dashboardData?.clusters||[]) as c}<option value={c.name}>{c.name}</option>{/each}
          </select>
          <button class="btn-primary" onclick={()=>{loadLogs(true);showToast('日誌刷新中...','info',1500);}}><i class="fas fa-sync-alt"></i> 刷新</button>
          <button class="btn-secondary" onclick={()=>{
            const logs=logData.logs||[];
            if(!logs.length){showToast('沒有可匯出的日誌','info');return;}
            const header='timestamp,level,cluster,service,message,anomalyScore';
            const rows=logs.map((l:any)=>[l.timestamp,l.level,l.cluster,l.service,`"${String(l.message).replace(/"/g,'""')}"`,l.anomalyScore??0].join(','));
            const csv=[header,...rows].join('\n');
            const blob=new Blob([csv],{type:'text/csv;charset=utf-8;'});
            const url=URL.createObjectURL(blob);
            const a=document.createElement('a');a.href=url;a.download=`nextops-logs-${new Date().toISOString().slice(0,10)}.csv`;a.click();URL.revokeObjectURL(url);
            showToast(`已匯出 ${logs.length} 條日誌為 CSV`,'success');
          }}><i class="fas fa-download"></i> 匯出</button>
        </div>
      </header>
      <div style="flex:1;overflow-y:auto;padding:1.5rem">
        <div class="glass-card" style="padding:0;overflow:hidden">
          <div class="log-row" style="background:rgba(14,20,31,.95);font-size:.62rem;color:#475569;font-weight:700;text-transform:uppercase;letter-spacing:.1em;border-bottom:1px solid rgba(30,58,95,.4);">
            <span>時間</span><span>級別</span><span>叢集</span><span>服務</span><span>消息</span><span>異常分</span>
          </div>
          {#if (logData.logs||[]).length===0}
            <div class="log-row" style="justify-content:center;color:#475569;padding:3rem 0;grid-column:1/-1">
              <i class="fas fa-inbox" style="margin-right:.5rem"></i>暫無日誌數據
            </div>
          {:else}
            {#each (logData.logs||[]) as l}
            <div class="log-row">
              <span class="log-time">{(()=>{try{return new Date(l.timestamp).toLocaleTimeString('zh-TW',{hour12:false});}catch{return l.timestamp??'--';}})()}</span>
              <span class="log-level {levelCls(l.level)}">{l.level}</span>
              <span class="log-cluster">{l.cluster}</span>
              <span class="log-svc">{l.service}</span>
              <span class="log-msg" title={l.message}>{l.message}</span>
              {#if (l.anomalyScore??0)>0.7}
                <span class="log-anomaly"><i class="fas fa-exclamation-triangle"></i> {Math.round(l.anomalyScore*100)}%</span>
              {:else}<span></span>{/if}
            </div>
            {/each}
          {/if}
        </div>
        {#if logData.hasMore}
        <div style="display:flex;justify-content:center;margin-top:1rem">
          <button class="btn-secondary" onclick={async()=>{logPage++;try{const params=new URLSearchParams({page:String(logPage),pageSize:'50'});if(logFilter.level)params.set('level',logFilter.level);if(logFilter.cluster)params.set('cluster',logFilter.cluster);const res=await api.get(`/logs?${params}`);if(res.ok)logData={...res.data,logs:[...(logData.logs||[]),...(res.data.logs||[])]};} catch{showToast('載入更多日誌失敗','error');logPage--;}}}>
            <i class="fas fa-chevron-down"></i> 載入更多
          </button>
        </div>
        {/if}
      </div>
    </div>

    <!-- ── AUDIT ──────────────────────────────────────────────── -->
    {:else if view === 'audit'}
    <div style="flex:1;overflow:hidden;display:flex;flex-direction:column">
      <header class="main-header">
        <h2 class="header-title">效能 <span>審計</span></h2>
        {#if auditData}
        <div style="display:flex;gap:.5rem;align-items:center">
          {@html dsBadge(auditData.dataSource||'mock')}
          <button class="btn-secondary" onclick={()=>{if(currentCluster)loadAudit(currentCluster.id);}} title="重新載入">
            <i class="fas fa-sync-alt"></i> 刷新
          </button>
        </div>
        {/if}
      </header>
      <div style="flex:1;overflow:hidden;display:flex">
        <!-- Cluster list -->
        <div style="width:200px;flex-shrink:0;border-right:1px solid rgba(30,58,95,.3);overflow-y:auto">
          <p style="font-size:.62rem;color:#475569;text-transform:uppercase;letter-spacing:.1em;padding:.875rem .875rem .35rem">選擇叢集</p>
          <div class="audit-cluster-list">
            {#each (dashboardData?.clusters||[]) as cluster}
            <div class="audit-cluster-item {currentCluster?.id===cluster.id?'active':''}" role="button" tabindex="0"
              onclick={()=>{currentCluster=cluster;loadAudit(cluster.id);}}
              onkeydown={(e)=>{if(e.key==='Enter'){currentCluster=cluster;loadAudit(cluster.id);}}}>
              <i class="fas fa-server" style="font-size:.75rem;opacity:.7"></i>
              <span>{cluster.name}</span>
              {#if cluster.alerts>0}<span style="margin-left:auto;background:rgba(239,68,68,.2);color:#f87171;font-size:.58rem;padding:.1rem .35rem;border-radius:999px">{cluster.alerts}</span>{/if}
            </div>
            {/each}
          </div>
        </div>
        <!-- Metrics area -->
        <div style="flex:1;overflow-y:auto;padding:1.5rem">
          {#if !currentCluster}
            <div class="empty-state"><i class="fas fa-chart-line"></i><p>請選擇左側叢集查看審計報告</p></div>
          {:else if !auditData}
            <div class="loading-screen"><div class="spinner"></div><p class="loading-text">載入審計數據...</p></div>
          {:else}
            <div class="glass-card" style="padding:1.5rem;margin-bottom:1.5rem;display:flex;align-items:center;gap:1.5rem">
              <div style="position:relative;flex-shrink:0">
                {@html svgDonut(auditData.score, auditData.score>=90?'cyan':auditData.score>=75?'blue':'red')}
              </div>
              <div>
                <p style="font-size:.78rem;color:#94a3b8;margin-bottom:.25rem">整體健康評分</p>
                <p style="font-size:1.1rem;font-weight:800;color:#fff">{currentCluster?.name}</p>
                <p style="font-size:.7rem;color:#475569;margin-top:.25rem">
                  評估週期：過去 7 天 · 最後更新：{new Date(auditData.generatedAt).toLocaleString('zh-TW')}
                </p>
              </div>
              {#if can('diagnostics:read')}
              <button class="btn-primary" style="margin-left:auto" onclick={()=>loadReport(currentCluster)}>
                <i class="fas fa-file-alt"></i> AI 報告
              </button>
              {/if}
            </div>
            <div class="audit-metrics-grid">
              {#each (auditData.metrics||[]) as m}
              <div class="audit-metric-card animate-fade-in">
                <p class="audit-metric-name">{m.name}</p>
                <div style="display:flex;align-items:flex-end;gap:.4rem">
                  <span class="audit-metric-value ams-{m.status}">{m.value}</span>
                  <span class="audit-metric-unit">{m.unit}</span>
                  <i class="fas fa-{m.trend==='up'?'arrow-up':m.trend==='down'?'arrow-down':'minus'}"
                    style="color:{m.trend==='up'&&m.status!=='good'?'#ef4444':m.trend==='down'&&m.status==='good'?'#34d399':'#94a3b8'};font-size:.7rem;margin-bottom:.2rem"></i>
                </div>
                <p class="audit-metric-base">基準值: {m.baseline} {m.unit}</p>
              </div>
              {/each}
            </div>
          {/if}
        </div>
      </div>
    </div>

    <!-- ── USERS ──────────────────────────────────────────────── -->
    {:else if view === 'users'}
    <div style="flex:1;overflow:hidden;display:flex;flex-direction:column">
      <header class="main-header">
        <div style="display:flex;align-items:center;gap:.875rem">
          <h2 class="header-title">帳戶 <span>管理</span></h2>
          {#if users}<span style="background:rgba(37,99,235,.15);color:#60a5fa;font-size:.7rem;padding:.2rem .6rem;border-radius:999px;border:1px solid rgba(37,99,235,.25)">
            共 {users.length} 位使用者
          </span>{/if}
        </div>
        <div style="display:flex;gap:.5rem">
          <button class="btn-secondary" onclick={loadUsers}><i class="fas fa-sync-alt"></i> 刷新</button>
          {#if can('users:write')}<button class="btn-primary" onclick={handleCreateUser}><i class="fas fa-user-plus"></i> 新增使用者</button>{/if}
        </div>
      </header>
      <div style="flex:1;overflow-y:auto;padding:1.5rem">
        {#if users===null}
          <div class="loading-screen"><div class="spinner"></div><p class="loading-text">載入使用者列表...</p></div>
        {:else}
        <div class="glass-card" style="padding:0;overflow:hidden">
          <table class="user-table">
            <thead><tr><th>使用者</th><th>角色</th><th>Email</th><th>驗證方式</th><th>最後登入</th><th style="width:3rem"></th></tr></thead>
            <tbody>
              {#if users.length===0}
              <tr><td colspan="6" class="empty-state"><i class="fas fa-users" style="font-size:2rem;opacity:.3;margin-bottom:.5rem"></i><p>尚無使用者</p></td></tr>
              {:else}
              {#each users as u}
              <tr onclick={()=>openUser(u.id)} style="cursor:pointer">
                <td>
                  <div style="display:flex;align-items:center;gap:.6rem">
                    <span class="user-status-dot user-status-dot--{u.enabled?'active':'disabled'}"></span>
                    <div class="user-avatar">{(u.avatarInitials||u.username?.slice(0,2)||'??').toUpperCase()}</div>
                    <div>
                      <div style="font-size:.8rem;color:#e2e8f0;font-weight:600">{u.displayName}</div>
                      <div style="font-size:.68rem;color:#475569">@{u.username}</div>
                    </div>
                  </div>
                </td>
                <td><span class="role-badge role-badge--{u.role}"><i class="fas fa-circle" style="font-size:.35rem"></i>{ROLE_LABELS[u.role]||u.role}</span></td>
                <td style="font-size:.72rem;color:#94a3b8">{u.email||'—'}</td>
                <td>
                  <div style="display:flex;gap:.3rem;flex-wrap:wrap">
                    {#each (u.authMethods||[]) as m}
                    <span class="auth-pill auth-pill--{m.enabled?'on':'off'}" title={AUTH_METHOD_LABELS[m.type]||m.type}>
                      <i class="fas {AUTH_METHOD_ICONS[m.type]||'fa-key'}" style="font-size:.55rem"></i>{m.type.toUpperCase()}
                    </span>
                    {/each}
                  </div>
                </td>
                <td>{u.lastLoginAt?new Date(u.lastLoginAt).toLocaleString('zh-TW',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}):'—'}</td>
                <td>
                  <button class="btn-secondary" style="padding:.2rem .5rem;font-size:.65rem" onclick={(e)=>{e.stopPropagation();openUser(u.id);}} title="編輯">
                    <i class="fas fa-edit"></i>
                  </button>
                </td>
              </tr>
              {/each}
              {/if}
            </tbody>
          </table>
        </div>
        {/if}
      </div>
    </div>
    {/if}
  </div><!-- /main-area -->
</div><!-- /app-root -->

<!-- ── Scenario Modal ────────────────────────────────────────── -->
{#if showScenarioModal}
<div class="modal-overlay" onclick={(e)=>{if(e.target===e.currentTarget)showScenarioModal=false;}} role="dialog" aria-modal="true">
  <div class="modal-box" style="max-width:640px" onclick={(e)=>e.stopPropagation()}>
    <div class="modal-title">
      <i class="fas fa-theater-masks" style="color:#8b5cf6"></i> Demo 場景切換
      <span style="margin-left:auto;font-size:.7rem;color:#475569;font-weight:400">選擇一個場景模擬不同的叢集故障狀態</span>
    </div>
    {#if scenarioSwitching}
    <div style="display:flex;align-items:center;gap:.5rem;color:#60a5fa;font-size:.78rem;margin-bottom:.75rem">
      <div class="spinner" style="width:1rem;height:1rem;border-width:2px"></div>
      <span>場景切換中，請稍候...</span>
    </div>
    {/if}
    {#if (scenarioData||[]).find((s:any)=>s.active)}
    {@const active=(scenarioData||[]).find((s:any)=>s.active)}
    <div style="font-size:.72rem;color:#94a3b8;margin-bottom:.875rem">
      <i class="fas fa-circle" style="color:{SCENARIO_COLORS[active.id]||'#60a5fa'};font-size:.5rem;vertical-align:middle"></i>
      當前場景：<strong style="color:#e2e8f0">{active.label}</strong>
    </div>
    {/if}
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:.75rem">
      {#if !scenarioData}
        <p style="color:#475569;grid-column:1/-1;text-align:center;padding:2rem">載入場景中...</p>
      {:else}
        {#each scenarioData as s}
        {@const col=SCENARIO_COLORS[s.id]||s.color||'#60a5fa'}
        {@const isActive=s.active}
        <div class="glass-card animate-fade-in" role="button" tabindex="0"
          style="padding:1rem;cursor:{scenarioSwitching?'not-allowed':'pointer'};border:1px solid {isActive?col:'rgba(30,58,95,.4)'};box-shadow:{isActive?`0 0 12px ${col}44`:'none'};opacity:{scenarioSwitching&&!isActive?'.55':'1'};transition:border .2s,box-shadow .2s"
          onclick={()=>activateScenario(s.id)}
          onkeydown={(e)=>{if(e.key==='Enter')activateScenario(s.id);}}>
          <div style="display:flex;align-items:center;gap:.6rem;margin-bottom:.5rem">
            <span style="font-size:1.2rem">{s.icon||'📋'}</span>
            <strong style="color:#e2e8f0;font-size:.85rem">{s.label}</strong>
            {#if isActive}<span style="margin-left:auto;font-size:.62rem;padding:.15rem .5rem;border-radius:999px;background:{col}22;color:{col};border:1px solid {col}55">● 使用中</span>{/if}
          </div>
          <p style="font-size:.72rem;color:#94a3b8;line-height:1.4">{s.description}</p>
          <div style="margin-top:.5rem;font-size:.65rem;color:{s.alertCount>0?'#f87171':'#34d399'}">
            <i class="fas fa-{s.alertCount>0?'exclamation-triangle':'check-circle'}"></i>
            {s.alertCount>0?`${s.alertCount} 個活躍告警`:'無告警'}
          </div>
        </div>
        {/each}
      {/if}
    </div>
    <div style="display:flex;justify-content:flex-end;margin-top:1.25rem">
      <button class="btn-secondary" onclick={()=>showScenarioModal=false}><i class="fas fa-times"></i> 關閉</button>
    </div>
  </div>
</div>
{/if}

<!-- ── User Drawer ────────────────────────────────────────────── -->
{#if openUserId && openUserObj}
<div class="drawer-overlay" onclick={()=>openUserId=null}></div>
<div class="user-drawer" role="dialog" aria-label="使用者設定">
  <div class="user-drawer-header">
    <div style="display:flex;align-items:center;gap:.75rem">
      <div class="user-avatar" style="width:2.2rem;height:2.2rem;font-size:.75rem">
        {(openUserObj.avatarInitials||openUserObj.username?.slice(0,2)||'??').toUpperCase()}
      </div>
      <div>
        <div style="font-size:.9rem;color:#e2e8f0;font-weight:700">
          {openUserObj.displayName}
          {#if isSelf}<span style="font-size:.6rem;color:#60a5fa;margin-left:.4rem">(自己)</span>{/if}
        </div>
        <div style="font-size:.68rem;color:#475569">@{openUserObj.username}</div>
      </div>
    </div>
    <button class="btn-secondary" onclick={()=>openUserId=null} style="padding:.3rem .6rem" title="關閉">
      <i class="fas fa-times"></i>
    </button>
  </div>
  <div class="user-drawer-body">
    <!-- Basic info -->
    <p style="font-size:.62rem;color:#475569;text-transform:uppercase;letter-spacing:.1em;margin-bottom:.75rem">基本資料</p>
    <div class="form-group"><label class="form-label">顯示名稱</label>
      <input class="form-input" bind:value={drawerDisplayName}/></div>
    <div class="form-group"><label class="form-label">Email</label>
      <input class="form-input" type="email" bind:value={drawerEmail}/></div>
    <div class="form-group"><label class="form-label">部門</label>
      <input class="form-input" bind:value={drawerDepartment} placeholder="選填"/></div>
    <div class="form-group"><label class="form-label">備注</label>
      <input class="form-input" bind:value={drawerNote} placeholder="選填"/></div>
    <div class="form-group">
      <label class="form-label">角色</label>
      <select class="form-select" bind:value={drawerRole} style="width:100%">
        {#each ROLE_ORDER as r}<option value={r}>{ROLE_LABELS[r]}</option>{/each}
      </select>
    </div>
    <div class="form-group" style="display:flex;align-items:center;gap:.75rem;margin-top:.5rem">
      <label class="form-label" style="margin:0">帳號狀態</label>
      <label class="toggle-switch">
        <input type="checkbox" bind:checked={drawerEnabled}/>
        <span class="toggle-track"><span class="toggle-thumb"></span></span>
      </label>
      <span style="font-size:.72rem;color:{drawerEnabled?'#34d399':'#f87171'}">{drawerEnabled?'啟用':'停用'}</span>
    </div>

    <!-- Auth methods -->
    <p style="font-size:.62rem;color:#475569;text-transform:uppercase;letter-spacing:.1em;margin:1.25rem 0 .75rem">驗證方式</p>
    {#each ['local','totp','ad','gitlab'] as type}
    {@const m=(openUserObj.authMethods||[]).find((x:any)=>x.type===type)}
    {@const on=m?.enabled||false}
    <div class="method-toggle-card {on?'method-toggle-card--active':''}">
      <div style="display:flex;align-items:center;gap:.6rem;flex:1">
        <i class="fas {AUTH_METHOD_ICONS[type]||'fa-key'}" style="color:{on?'#60a5fa':'#334155'};width:1rem;text-align:center"></i>
        <div>
          <div style="font-size:.78rem;color:#cbd5e1;font-weight:600">{AUTH_METHOD_LABELS[type]||type}</div>
          <div style="font-size:.65rem;color:{on?'#34d399':'#475569'}">{on?'已啟用':'已停用'}</div>
        </div>
      </div>
      <label class="toggle-switch">
        <input type="checkbox" checked={on} onchange={(e)=>handleToggleAuthMethod(openUserId!, type, (e.target as HTMLInputElement).checked)}/>
        <span class="toggle-track"><span class="toggle-thumb"></span></span>
      </label>
    </div>
    {/each}

    <!-- Password reset -->
    <p style="font-size:.62rem;color:#475569;text-transform:uppercase;letter-spacing:.1em;margin:1.25rem 0 .75rem">重設密碼</p>
    <div class="form-group">
      <input class="form-input" type="password" placeholder="輸入新密碼（留空則不修改）" bind:value={drawerNewPw} autocomplete="new-password"/>
    </div>
    <button class="btn-secondary" style="width:100%;font-size:.75rem" onclick={handleResetPassword}>
      <i class="fas fa-key"></i> 確認修改密碼
    </button>

    <!-- Activity info -->
    <div style="font-size:.68rem;color:#334155;border-top:1px solid rgba(30,58,95,.3);padding-top:.75rem;margin-top:1rem;display:flex;flex-direction:column;gap:.25rem">
      <span>建立時間：{new Date(openUserObj.createdAt).toLocaleString('zh-TW')}</span>
      <span>最後登入：{openUserObj.lastLoginAt?new Date(openUserObj.lastLoginAt).toLocaleString('zh-TW'):'從未登入'}</span>
      {#if openUserObj.lastLoginMethod}<span>登入方式：{AUTH_METHOD_LABELS[openUserObj.lastLoginMethod]||openUserObj.lastLoginMethod}</span>{/if}
    </div>

    <!-- Danger zone -->
    {#if !isSelf && can('users:write')}
    <div class="danger-zone">
      <p style="font-size:.72rem;color:#f87171;font-weight:600;margin-bottom:.5rem">
        <i class="fas fa-exclamation-triangle"></i> 危險操作
      </p>
      <button class="btn-danger" style="width:100%;font-size:.75rem" onclick={()=>handleDeleteUser(openUserId!)}>
        <i class="fas fa-user-minus"></i> 刪除使用者
      </button>
    </div>
    {/if}
  </div>
  <div class="user-drawer-footer">
    <button class="btn-secondary" onclick={()=>openUserId=null}><i class="fas fa-times"></i> 取消</button>
    <button class="btn-primary" onclick={handleUpdateUser}><i class="fas fa-save"></i> 儲存變更</button>
  </div>
</div>
{/if}

{/if}<!-- /session check -->

<!-- Toast container -->
<div class="toast-container">
  {#each toasts as t (t.id)}
  <div class="toast toast--{t.type}">
    <i class="fas {t.type==='success'?'fa-check-circle':t.type==='error'?'fa-exclamation-circle':'fa-info-circle'}"
       style="color:{t.type==='success'?'#34d399':t.type==='error'?'#f87171':'#60a5fa'};flex-shrink:0"></i>
    <span style="flex:1">{t.msg}</span>
    <button onclick={()=>{toasts=toasts.filter(x=>x.id!==t.id);}} style="background:none;border:none;color:#475569;cursor:pointer;padding:.1rem .3rem;font-size:.9rem">×</button>
  </div>
  {/each}
</div>

<style>
  :global(html), :global(body) {
    margin: 0; padding: 0;
    height: 100%; overflow: hidden;
  }
</style>
