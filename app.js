import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import {
  createPinController,
  hasPin,
  getPinConfig,
  wasPinPromptHandled,
  clearPinForUser,
  setPinAutoLock,
  getPinAutoLockLabel,
  isSessionUnlocked,
  markSessionUnlocked,
  clearSessionUnlocked,
} from './pin_lock.js?v=1.0.1';
import {
  AI_PROVIDERS,
  AI_QUICK_PROMPTS,
  loadAiConfig,
  saveAiConfig,
  clearAiConfig,
  buildStoreAiContext,
  renderSummaryTab,
} from './ai_summary.js?v=1.0.2';
import {
  infoBtn,
  initDirectorInfoTooltips,
  closeDirectorInfoTooltip,
} from './info_tooltips.js?v=1.0.2';
import {
  applyOpexToPayload,
  formatOpexSettingsSummary,
  createOpexSheetController,
} from './opex_sheet.js?v=1.0.1';
import {
  ALL_STORES_ID,
  buildAllStoresVirtualStore,
  getStoreQuickRevenue,
  getAllStoresMonthOpexTotal,
} from './store_switcher.js?v=1.0.1';

// Публичный шлюз Smart Price API (прокси Cloudflare -> Supabase; секретов в клиенте нет — вся защита на RLS и Edge Functions)
const SUPABASE_URL = 'https://api.smartpricekz.com';
const SUPABASE_ANON_KEY = 'sb_publishable_a2JDGNSpDHIpVQ0iBKZcSw_r21oid80';

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    storageKey: 'sb-aiaqovlpfkdzgvwibvtv-auth-token',
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
  },
});

const CASHIER_COLORS = [
  ['rgba(16,185,129,0.16)', '#10b981'],
  ['rgba(56,189,248,0.16)', '#38bdf8'],
  ['rgba(168,85,247,0.16)', '#a855f7'],
  ['rgba(245,158,11,0.16)', '#f59e0b'],
  ['rgba(244,63,94,0.16)', '#f43f5e'],
  ['rgba(20,184,166,0.16)', '#14b8a6'],
  ['rgba(99,102,241,0.16)', '#6366f1'],
  ['rgba(236,72,153,0.16)', '#ec4899'],
];

const ERROR_TYPE_LABELS = {
  all: 'Все',
  selling_at_loss: 'В минус',
  zero_cost: 'Без закупа',
  price_anomaly: 'Аномалии',
  negative_stock: 'Минусы',
  duplicate_barcode: 'Дубли ШК',
  no_barcode: 'Без ШК',
  zero_price: 'Цена 0 ₸',
};

const state = {
  session: null,
  user: null,
  stores: [],
  activeStoreIdx: 0,
  activePeriod: '30d',
  activeTab: 'finance',
  activeErrFilter: 'all',
  expandedCats: new Set(),
  insightAnswer: '',
  pendingEmail: '',
  pendingDeepCode: '',
  resendTimer: null,
  deferredInstallPrompt: null,
  pinLockActiveOnBoot: false,
  pendingBootView: null,
  customDateOpen: false,
  customDateFrom: '',
  customDateTo: '',
  selectedShiftDate: '',
  inspectDayDate: '',
  savedShiftsExpanded: false,
  aiMessages: [],
  aiBusy: false,
  aiError: '',
  bootstrapInFlight: null,
  lastManualRefreshAt: 0,
  storeMenuOpen: false,
  allStoreCache: null,
  allStoreCacheVersion: -1,
  storesDataVersion: 0,
};

let pinCtrl = null;

function currentUserId() {
  return state.session?.user?.id || state.user?.id || '';
}

function renderPinSettingsBlock() {
  const uid = currentUserId();
  const cfg = getPinConfig(uid);
  const chip = $('pinStatusChip');
  const offWrap = $('pinSettingsOff');
  const onWrap = $('pinSettingsOn');
  const sel = $('pinAutoLockSelect');
  if (!chip || !offWrap || !onWrap) return;
  if (cfg) {
    const sec = typeof cfg.autoLockSec === 'number' ? cfg.autoLockSec : 60;
    chip.textContent = `Включён · ${getPinAutoLockLabel(sec)}`;
    chip.classList.add('is-on');
    offWrap.classList.add('hidden');
    onWrap.classList.remove('hidden');
    if (sel) sel.value = String(sec);
  } else {
    chip.textContent = 'Выключен';
    chip.classList.remove('is-on');
    offWrap.classList.remove('hidden');
    onWrap.classList.add('hidden');
  }
}

const $ = (id) => document.getElementById(id);

function esc(v) {
  return String(v == null ? '' : v)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtMoney(v) {
  if (v === null || v === undefined || !Number.isFinite(Number(v))) return '—';
  const n = Math.round(Number(v));
  const sign = n < 0 ? '−' : '';
  return sign + Math.abs(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' ₸';
}

function fmtShortMoney(v) {
  if (v === null || v === undefined || !Number.isFinite(Number(v))) return '—';
  const n = Number(v);
  const abs = Math.abs(n);
  const sign = n < 0 ? '−' : '';
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(2).replace('.', ',')} млн ₸`;
  if (abs >= 100_000) return `${sign}${Math.round(abs / 1_000)} тыс ₸`;
  return fmtMoney(n);
}

function fmtPct(v) {
  if (v === null || v === undefined || !Number.isFinite(Number(v))) return '—';
  return `${Number(v).toFixed(1).replace('.', ',')}%`;
}

function fmtMetricChip(val, prefix = '') {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return '—';
  const n = Number(val);
  const cls = n > 0 ? 'is-pos' : (n < 0 ? 'is-neg' : 'is-zero');
  return `<span class="metric-chip ${cls}">${esc(prefix + fmtPct(n))}</span>`;
}

function fmtInt(v) {
  const n = Math.round(Number(v) || 0);
  return n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

function fmtQty(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '0';
  const abs = Math.abs(n);
  const sign = n < 0 ? '−' : '';
  if (Math.abs(abs - Math.round(abs)) < 0.005) {
    return sign + Math.round(abs).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  }
  const fixed = abs.toFixed(2).replace(/\.?0+$/, '');
  const [intPart, decPart] = fixed.split('.');
  const intFmt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return decPart ? `${sign}${intFmt},${decPart}` : `${sign}${intFmt}`;
}

function fmtDateShort(iso) {
  if (!iso) return 'нет снимков';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

function fmtYmd(ymd) {
  const m = String(ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : String(ymd || '—');
}

function localizeError(err, fallback = 'Произошла ошибка. Попробуйте ещё раз.') {
  const raw = String(err?.message || err?.error_description || err || '').trim();
  const code = String(err?.code || '').trim().toLowerCase();
  if (!raw) return fallback;
  // Если сообщение уже на русском (есть кириллица) — возвращаем как есть
  if (/[А-Яа-яЁё]/.test(raw)) return raw;

  const low = raw.toLowerCase();
  if (
    code === 'signup_disabled' ||
    code === 'otp_disabled' ||
    code === 'user_not_found' ||
    low.includes('signups not allowed') ||
    low.includes('signup is disabled') ||
    low.includes('user not found') ||
    low.includes('not allowed for otp')
  ) {
    return 'Эта почта ещё не подключена. Сначала укажите её в SmartPrice HUB («Статистика → Телефон») и получите код, либо попросите владельца выдать доступ.';
  }
  const waitMatch = raw.match(/after\s+(\d+)\s+seconds?/i);
  if (waitMatch || code === 'over_email_send_rate_limit' || low.includes('security purposes')) {
    return waitMatch
      ? `Повторный запрос возможен через ${waitMatch[1]} сек.`
      : 'Слишком частая отправка писем. Подождите минуту и попробуйте снова.';
  }
  if (low.includes('email rate limit') || low.includes('rate limit') || low.includes('too many requests')) {
    return 'Превышен лимит отправки писем. Подождите несколько минут и попробуйте снова.';
  }
  if (
    code === 'otp_expired' ||
    low.includes('token has expired') ||
    low.includes('otp expired') ||
    low.includes('invalid token') ||
    low.includes('invalid login credentials')
  ) {
    return 'Неверный или просроченный код из письма. Запросите новый.';
  }
  if (low.includes('unable to validate email') || low.includes('invalid email') || low.includes('invalid format')) {
    return 'Укажите корректный Email.';
  }
  if (low.includes('email logins are disabled') || low.includes('provider is not enabled')) {
    return 'Вход по Email временно отключён на сервере.';
  }
  if (low.includes('jwt') || low.includes('session') || low.includes('unauthorized') || low.includes('not authenticated')) {
    return 'Сессия истекла. Войдите заново по коду из письма.';
  }
  if (
    low.includes('failed to fetch') ||
    low.includes('networkerror') ||
    low.includes('load failed') ||
    low.includes('network request failed') ||
    low.includes('aborted')
  ) {
    return 'Нет связи с сервером. Проверьте интернет и попробуйте снова.';
  }
  if (low.includes('error sending') || low.includes('smtp') || low.includes('mailer')) {
    return 'Не удалось отправить письмо с кодом. Попробуйте через минуту или проверьте почтовый сервер.';
  }
  return fallback;
}

function showToast(msg) {
  const el = $('toastFloat');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.add('hidden'), 2600);
}

function setNotice(elId, msg, isErr) {
  const el = $(elId);
  if (!el) return;
  if (!msg) {
    el.classList.add('hidden');
    el.textContent = '';
    return;
  }
  el.className = 'toast-inline ' + (isErr ? 'err' : 'ok');
  el.textContent = msg;
  el.classList.remove('hidden');
}

function showView(name) {
  for (const v of ['viewSplash', 'viewAuth', 'viewPair', 'viewMain']) {
    $(v).classList.toggle('hidden', v !== name);
  }
  const amb = $('authAmbientBg');
  if (amb) amb.classList.toggle('hidden', name === 'viewMain');
}

const SVG_SUN = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>';
const SVG_MOON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>';
const SVG_LOCK = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;color:var(--text-muted);" aria-hidden="true"><rect width="18" height="11" x="3" y="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>';
const SVG_STORE_ICO = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m2 7 4.41-4.41A2 2 0 0 1 7.83 2h8.34a2 2 0 0 1 1.42.59L22 7"/><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><path d="M15 22v-4a2 2 0 0 0-2-2h-2a2 2 0 0 0-2 2v4"/><path d="M2 7h20"/></svg>';
const SVG_ALL_STORES_ICO = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>';
const SVG_CHECK_MINI = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>';
const SVG_PLUS_MINI = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>';

// === ТЕМА ===
function applyTheme(theme) {
  const t = theme === 'light' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', t);
  localStorage.setItem('sp_dir_theme', t);
  const ico = t === 'light' ? SVG_MOON : SVG_SUN;
  $('btnAuthTheme').innerHTML = ico;
  $('btnMainTheme').innerHTML = ico;
  $('metaThemeColor').setAttribute('content', t === 'light' ? '#f3f7f5' : '#0b1110');
}

function toggleTheme() {
  const cur = document.documentElement.getAttribute('data-theme') || 'dark';
  applyTheme(cur === 'dark' ? 'light' : 'dark');
}

// === PWA ПОДСКАЗКА ===
function setupPwaHints() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
  const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  if (isStandalone || localStorage.getItem('sp_pwa_dismissed') === '1') return;

  const ua = navigator.userAgent || '';
  const isIOS = /iPhone|iPad|iPod/i.test(ua);

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    state.deferredInstallPrompt = e;
    $('pwaInstallText').innerHTML = '<strong>Установить иконку Smart Price</strong> на рабочий стол телефона.';
    $('btnPwaInstallNow').classList.remove('hidden');
    $('pwaInstallBanner').classList.remove('hidden');
  });

  if (isIOS) {
    const html = '<strong>На экран iPhone:</strong> нажмите «Поделиться» (↑) внизу Safari → «На экран „Домой“».';
    $('pwaInstallText').innerHTML = html;
    $('pwaInstallBanner').classList.remove('hidden');
    $('pwaAuthHint').innerHTML = html;
    $('pwaAuthHint').classList.remove('hidden');
  }
}

// === EDGE FUNCTION HELPER ===
async function callEdge(fnName, body, requireAuth = true) {
  const headers = {
    apikey: SUPABASE_ANON_KEY,
    'Content-Type': 'application/json',
  };
  if (requireAuth) {
    const { data } = await supabase.auth.getSession();
    const token = data?.session?.access_token;
    if (!token) throw new Error('Требуется вход в аккаунт.');
    headers.Authorization = `Bearer ${token}`;
  } else {
    headers.Authorization = `Bearer ${SUPABASE_ANON_KEY}`;
  }
  const resp = await fetch(`${SUPABASE_URL}/functions/v1/${fnName}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok || json.ok === false) {
    throw new Error(json.error || `Ошибка сервера (${resp.status})`);
  }
  return json;
}

// === ЛОКАЛЬНЫЙ КЭШ СНИМКОВ НА ТЕЛЕФОНЕ (iPhone + Android, 0 мс старт + офлайн + 99% экономия трафика) ===
const CABINET_CACHE_PREFIX = 'sp_dir_cache_v1_';

function loadCabinetCache(uid) {
  if (!uid) return null;
  try {
    const raw = localStorage.getItem(CABINET_CACHE_PREFIX + uid);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.stores)) return null;
    return parsed;
  } catch (_) {
    return null;
  }
}

function saveCabinetCache(uid, user, stores) {
  if (!uid || !Array.isArray(stores)) return;
  try {
    localStorage.setItem(
      CABINET_CACHE_PREFIX + uid,
      JSON.stringify({ savedAt: Date.now(), user: user || null, stores })
    );
  } catch (_) {
    // Например, приватный режим Safari или переполнение квоты — игнорируем без сбоя
  }
}

function clearCabinetCache(uid) {
  if (!uid) return;
  try { localStorage.removeItem(CABINET_CACHE_PREFIX + uid); } catch (_) {}
}

function buildKnownHashes(stores) {
  const out = {};
  for (const st of stores || []) {
    if (!st?.store_id || !st.snapshots) continue;
    for (const [pKey, sn] of Object.entries(st.snapshots)) {
      if (sn && typeof sn.hash === 'string' && sn.hash && sn.payload) {
        out[`${st.store_id}:${pKey}`] = sn.hash;
      }
    }
  }
  return out;
}

function mergeIncomingStores(prevStores, nextStores) {
  const prevById = new Map((prevStores || []).map((s) => [s.store_id, s]));
  return (nextStores || []).map((st) => {
    const prev = prevById.get(st.store_id);
    const mergedSnaps = {};
    for (const [pKey, sn] of Object.entries(st.snapshots || {})) {
      if (sn && sn.unchanged && prev?.snapshots?.[pKey]?.payload) {
        mergedSnaps[pKey] = {
          hash: sn.hash || prev.snapshots[pKey].hash,
          payload: prev.snapshots[pKey].payload,
          generated_at: sn.generated_at || prev.snapshots[pKey].generated_at,
          updated_at: sn.updated_at || prev.snapshots[pKey].updated_at,
        };
      } else if (sn && sn.payload) {
        mergedSnaps[pKey] = sn;
      }
    }
    return { ...st, snapshots: mergedSnaps };
  });
}

function extractParentBaseKey(st, payload) {
  const hub = String(st?.hub_id || '').trim().toUpperCase();
  const metaParent = String(payload?.meta?.parent_base_id || '').trim();
  const rawBase = String(st?.base_id || payload?.meta?.base_id || 'default').trim();
  const baseKey = metaParent || rawBase.split('__sh_')[0] || 'default';
  return `${hub}:${baseKey}`;
}

function sharedPayloadFor(st, fallbackPayload) {
  const snaps = st?.snapshots || {};
  let baseShared = null;
  if (snaps['30d']?.payload && (snaps['30d'].payload.errors || snaps['30d'].payload.stock)) {
    baseShared = snaps['30d'].payload;
  } else {
    for (const key of ['30d', '90d', '180d', '14d', '7d']) {
      const p = snaps[key]?.payload;
      if (p && (p.errors || p.stock)) {
        baseShared = p;
        break;
      }
    }
  }
  baseShared = baseShared || fallbackPayload || {};
  // Если в мульти-магазинной базе 1С блок «Ошибки 1С» прикреплён только к 1-му магазину (без 3x дубля),
  // подтягиваем его бесшовно с соседнего магазина той же базы 1С.
  if (!baseShared.errors && st && !st.is_all_stores && state.stores.length >= 2) {
    const myKey = extractParentBaseKey(st, baseShared);
    for (const sib of state.stores) {
      if (!sib || sib.store_id === st.store_id) continue;
      const sibP = sib.snapshots?.['30d']?.payload || Object.values(sib.snapshots || {}).find((x) => x?.payload?.errors)?.payload;
      if (sibP?.errors && extractParentBaseKey(sib, sibP) === myKey) {
        return { ...baseShared, errors: sibP.errors };
      }
    }
  }
  return baseShared;
}

// === ЗАГРУЗКА МАГАЗИНОВ И СНИМКОВ ===
async function bootstrapCabinet(silent = false, opts = {}) {
  if (state.bootstrapInFlight) {
    return state.bootstrapInFlight;
  }
  const deferShow = Boolean(opts?.deferShow);
  const refreshBtn = $('btnRefreshData');
  if (!silent && refreshBtn) {
    refreshBtn.classList.add('is-spinning');
    refreshBtn.disabled = true;
  }

  const run = (async () => {
    const uid = currentUserId();
    let hadCache = state.stores.length > 0;

    // 1. Мгновенный рендер из локального кэша (0 мс на iPhone и Android)
    if (!hadCache && uid) {
      const cached = loadCabinetCache(uid);
      if (cached && cached.stores.length > 0) {
        state.user = cached.user || { id: uid, email: state.session?.user?.email || '' };
        state.stores = cached.stores;
        invalidateAllStoreCache();
        hadCache = true;
        $('accountEmailLabel').textContent = state.user.email || '';
        $('pairUserEmail').textContent = state.user.email || '';
        renderPinSettingsBlock();

        state.activeStoreIdx = resolveStoreSelection(state.stores);

        if (!state.pendingDeepCode) {
          renderMain();
          if (deferShow) {
            state.pendingBootView = 'viewMain';
            if (typeof opts?.onReady === 'function') opts.onReady();
          } else {
            showView('viewMain');
          }
        }
      }
    }

    try {
      const knownHashes = buildKnownHashes(state.stores);
      const data = await callEdge('director-access', {
        action: 'bootstrap',
        known_hashes: knownHashes,
      }, true);
      state.user = data.user || { id: uid, email: state.session?.user?.email || '' };
      const incomingStores = Array.isArray(data.stores) ? data.stores : [];
      state.stores = mergeIncomingStores(state.stores, incomingStores);
      invalidateAllStoreCache();
      saveCabinetCache(currentUserId(), state.user, state.stores);
      if (!silent) {
        state.lastManualRefreshAt = Date.now();
        if (data.cache_stats) {
          if (data.cache_stats.miss > 0) showToast('Данные обновлены');
          else if (data.cache_stats.hit > 0) showToast('Данные актуальны');
        }
      }

      $('accountEmailLabel').textContent = state.user.email || '';
      $('pairUserEmail').textContent = state.user.email || '';
      renderPinSettingsBlock();

      state.activeStoreIdx = resolveStoreSelection(state.stores);

      if (state.stores.length === 0) {
        $('btnPairBack').classList.add('hidden');
        if (state.pendingDeepCode) {
          $('pairCodeInput').value = state.pendingDeepCode;
        }
        if (deferShow) {
          state.pendingBootView = 'viewPair';
        } else {
          showView('viewPair');
        }
        return;
      }

      // Если открыли по QR-ссылке с кодом нового магазина — открываем привязку
      if (state.pendingDeepCode) {
        $('pairCodeInput').value = state.pendingDeepCode;
        $('btnPairBack').classList.remove('hidden');
        if (deferShow) {
          state.pendingBootView = 'viewPair';
        } else {
          showView('viewPair');
        }
        return;
      }

      renderMain();
      if (deferShow) {
        state.pendingBootView = 'viewMain';
      } else {
        showView('viewMain');
        // После первого успешного входа предлагаем установить ПИН-код (или пропустить)
        const activeUid = currentUserId();
        if (activeUid && pinCtrl && !hasPin(activeUid) && !wasPinPromptHandled(activeUid) && !pinCtrl.isActive()) {
          pinCtrl.promptOnboardingSetup();
        }
      }
    } catch (e) {
      if (/сессия|авторизац/i.test(localizeError(e))) {
        pinCtrl?.cancelIfOpen();
        state.pendingBootView = null;
        showView('viewAuth');
        setNotice('authNotice', localizeError(e, 'Сессия истекла. Войдите заново.'), true);
      } else if (hadCache) {
        showToast('Офлайн · показан сохранённый снимок');
      } else {
        showToast(localizeError(e, 'Ошибка загрузки данных'));
      }
    } finally {
      state.bootstrapInFlight = null;
      if (refreshBtn) {
        refreshBtn.classList.remove('is-spinning');
        refreshBtn.disabled = false;
      }
    }
  })();

  state.bootstrapInFlight = run;
  return run;
}

function invalidateAllStoreCache() {
  state.storesDataVersion += 1;
  state.allStoreCache = null;
  state.allStoreCacheVersion = -1;
}

function getAllStoresObject() {
  if (state.stores.length < 2) return null;
  if (state.allStoreCache && state.allStoreCacheVersion === state.storesDataVersion) {
    return state.allStoreCache;
  }
  state.allStoreCache = buildAllStoresVirtualStore(state.stores);
  state.allStoreCacheVersion = state.storesDataVersion;
  return state.allStoreCache;
}

function resolveStoreSelection(stores) {
  const list = Array.isArray(stores) ? stores : [];
  if (list.length === 0) return 0;
  if (list.length === 1) {
    localStorage.setItem('sp_dir_store_count', '1');
    return 0;
  }
  const prevCount = Number(localStorage.getItem('sp_dir_store_count') || '0');
  const defaultInit = localStorage.getItem('sp_dir_all_default_v1') === '1';
  const savedId = localStorage.getItem('sp_dir_store_id');
  localStorage.setItem('sp_dir_store_count', String(list.length));
  localStorage.setItem('sp_dir_all_default_v1', '1');
  if (!defaultInit || prevCount < 2 || !savedId || savedId === ALL_STORES_ID) {
    return -1;
  }
  const foundIdx = list.findIndex((s) => s.store_id === savedId);
  return foundIdx >= 0 ? foundIdx : -1;
}

function activeStore() {
  if (state.stores.length >= 2 && state.activeStoreIdx === -1) {
    return getAllStoresObject();
  }
  return state.stores[state.activeStoreIdx] || state.stores[0] || null;
}

function closeStoreSwitcher() {
  state.storeMenuOpen = false;
  $('storeSwitcherMenu')?.classList.add('hidden');
  const btn = $('btnStoreSwitcher');
  if (btn) {
    btn.classList.remove('is-open');
    btn.setAttribute('aria-expanded', 'false');
  }
}

function openStoreSwitcher() {
  const menu = $('storeSwitcherMenu');
  const btn = $('btnStoreSwitcher');
  if (!menu || !btn) return;
  closeDirectorInfoTooltip();
  state.storeMenuOpen = true;
  menu.classList.remove('hidden');
  btn.classList.add('is-open');
  btn.setAttribute('aria-expanded', 'true');
}

function toggleStoreSwitcher() {
  if (state.storeMenuOpen) closeStoreSwitcher();
  else openStoreSwitcher();
}

function openPairAddStore() {
  closeStoreSwitcher();
  $('modalStores')?.classList.add('hidden');
  $('pairCodeInput').value = '';
  setNotice('pairNotice', '', false);
  $('btnPairBack').classList.remove('hidden');
  showView('viewPair');
}

function selectStoreById(storeId) {
  if (storeId === ALL_STORES_ID && state.stores.length >= 2) {
    state.activeStoreIdx = -1;
  } else {
    const idx = state.stores.findIndex((s) => s.store_id === storeId);
    if (idx < 0) return;
    state.activeStoreIdx = idx;
  }
  state.expandedCats.clear();
  state.insightAnswer = '';
  state.aiMessages = [];
  state.aiError = '';
  state.customDateFrom = '';
  state.customDateTo = '';
  state.customDateOpen = false;
  state.selectedShiftDate = '';
  state.inspectDayDate = '';
  closeStoreSwitcher();
  $('modalStores')?.classList.add('hidden');
  renderMain();
}

function renderStoreSwitcher(st) {
  const wrap = $('storeSwitcherWrap');
  const icoEl = $('storeSwitcherIcon');
  const nameEl = $('storeSwitcherName');
  const cntEl = $('storeSwitcherCount');
  const menu = $('storeSwitcherMenu');
  if (!wrap || !nameEl || !cntEl || !menu) return;

  const isMulti = state.stores.length >= 2;
  // Если подключён только 1 магазин — вообще скрываем выбор магазина в шапке
  wrap.classList.toggle('hidden', !isMulti);
  if (!isMulti) {
    closeStoreSwitcher();
    return;
  }

  if (icoEl) icoEl.innerHTML = st.is_all_stores ? SVG_ALL_STORES_ICO : SVG_STORE_ICO;
  nameEl.textContent = st.store_name || 'Магазин';
  cntEl.textContent = String(state.stores.length);

  const itemsHtml = [];
  if (isMulti) {
    const allSt = getAllStoresObject();
    const allRev = getStoreQuickRevenue(allSt);
    const allActive = Boolean(st.is_all_stores);
    itemsHtml.push(`
      <button type="button" class="store-switcher-item ${allActive ? 'is-active' : ''}" role="option" aria-selected="${allActive ? 'true' : 'false'}" data-switcher-store="${ALL_STORES_ID}">
        <span class="store-switcher-item-left">
          <span class="store-switcher-item-ico">${SVG_ALL_STORES_ICO}</span>
          <span class="store-switcher-item-main">
            <span class="store-switcher-item-name">Все магазины</span>
            <span class="store-switcher-item-meta">Общий итог · ${esc(fmtDateShort(allSt?.last_sync_at))}</span>
          </span>
        </span>
        <span class="store-switcher-item-right">
          ${allRev !== null ? `<span class="store-switcher-item-rev">${esc(fmtShortMoney(allRev))}</span>` : ''}
          ${allActive ? `<span class="store-switcher-check">${SVG_CHECK_MINI}</span>` : ''}
        </span>
      </button>
      <div class="store-switcher-divider"></div>
    `);
  }

  for (const s of state.stores) {
    const isSel = !st.is_all_stores && s.store_id === st.store_id;
    const rev = getStoreQuickRevenue(s);
    const roleTag = s.role === 'owner' ? '' : `${s.role === 'partner' ? 'Партнёр' : 'Управляющий'} · `;
    itemsHtml.push(`
      <button type="button" class="store-switcher-item ${isSel ? 'is-active' : ''}" role="option" aria-selected="${isSel ? 'true' : 'false'}" data-switcher-store="${esc(s.store_id)}">
        <span class="store-switcher-item-left">
          <span class="store-switcher-item-ico">${SVG_STORE_ICO}</span>
          <span class="store-switcher-item-main">
            <span class="store-switcher-item-name">${esc(s.store_name || 'Магазин')}</span>
            <span class="store-switcher-item-meta">${esc(roleTag)}${esc(fmtDateShort(s.last_sync_at))}</span>
          </span>
        </span>
        <span class="store-switcher-item-right">
          ${rev !== null ? `<span class="store-switcher-item-rev">${esc(fmtShortMoney(rev))}</span>` : ''}
          ${isSel ? `<span class="store-switcher-check">${SVG_CHECK_MINI}</span>` : ''}
        </span>
      </button>
    `);
  }

  itemsHtml.push(`
    <div class="store-switcher-foot">
      <button type="button" class="store-switcher-add-btn" id="btnSwitcherAddStore">
        ${SVG_PLUS_MINI}
        <span>Подключить ещё магазин</span>
      </button>
    </div>
  `);

  menu.innerHTML = itemsHtml.join('');
  menu.querySelectorAll('[data-switcher-store]').forEach((btn) => {
    btn.onclick = () => selectStoreById(btn.dataset.switcherStore);
  });
  const addBtn = $('btnSwitcherAddStore');
  if (addBtn) addBtn.onclick = openPairAddStore;
}

function activeSnapshot() {
  const st = activeStore();
  if (!st || !st.snapshots) return null;
  if (st.snapshots[state.activePeriod]) return st.snapshots[state.activePeriod];
  const fallbackKey = Object.keys(st.snapshots)[0];
  if (fallbackKey) {
    state.activePeriod = fallbackKey;
    return st.snapshots[fallbackKey];
  }
  return null;
}

function getCashierPalette(idx, isAlert = false) {
  if (isAlert) return ['rgba(244,63,94,0.18)', '#f43f5e'];
  return CASHIER_COLORS[idx % CASHIER_COLORS.length];
}

function userIconSvg(idx, isAlert = false) {
  const [bg, fg] = getCashierPalette(idx, isAlert);
  return `<span class="user-ico-badge" style="background:${bg};color:${fg};">
    <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="12" cy="8" r="4"/><path d="M5 20a7 7 0 0 1 14 0"/>
    </svg>
  </span>`;
}

function renderBankFillBars(banks, isShift = false) {
  const list = Array.isArray(banks) ? banks : [];
  if (!list.length) return '';
  const maxShare = Math.max(1, ...list.map((b) => Math.max(0, Number(b.share_pct) || 0)));
  return `<div class="fill-bar-list">${list.map((b) => {
    const vis = resolveBankVisual(b);
    const share = Math.max(0, Number(b.share_pct) || 0);
    const fillPct = Math.max(6, Math.min(92, (share / maxShare) * 86));
    let meta = '';
    if (isShift) {
      meta = b.refunds > 0
        ? `Возвраты ${fmtMoney(b.refunds)}`
        : (vis.key === 'cash' ? 'Касса' : 'За смену');
    } else {
      meta = `${b.terminals_count ? `${b.terminals_count} терм.` : 'Касса'}${b.refunds > 0 ? ` · возвраты ${fmtMoney(b.refunds)}` : ''}`;
    }
    return `
      <div class="fill-bar-row">
        <div class="fill-bar-bg" style="width:${fillPct.toFixed(1)}%;background:${vis.color};"></div>
        <div class="fill-bar-left">
          ${vis.iconHtml}
          <div class="fill-bar-main">
            <div class="fill-bar-name">${esc(vis.label)}</div>
            <div class="fill-bar-meta">${esc(meta)}</div>
          </div>
        </div>
        <div class="fill-bar-right">
          <div class="fill-bar-amt">${esc(fmtMoney(b.amount))}</div>
          <div class="fill-bar-sub-right" style="color:${vis.color};">${esc(fmtPct(share))}</div>
        </div>
      </div>`;
  }).join('')}</div>`;
}

function renderBuySellFillBars(bvs) {
  const purchased = Math.max(0, Number(bvs?.purchased) || 0);
  const soldCost = Math.max(0, Number(bvs?.sold_cost) || 0);
  const total = purchased + soldCost;
  const maxVal = Math.max(1, purchased, soldCost);
  const buyShare = total > 0 ? (purchased / total) * 100 : 0;
  const sellShare = total > 0 ? (soldCost / total) * 100 : 0;
  const buyFill = purchased > 0 ? Math.max(8, Math.min(92, (purchased / maxVal) * 86)) : 0;
  const sellFill = soldCost > 0 ? Math.max(8, Math.min(92, (soldCost / maxVal) * 86)) : 0;
  const diff = purchased - soldCost;
  const diffCls = diff > 0 ? 'warn' : (diff < 0 ? 'pos' : '');
  const diffPrefix = diff > 0 ? '+' : (diff < 0 ? '−' : '');

  const buyIco = `<span class="user-ico-badge" style="background:rgba(56,189,248,0.16);color:#38bdf8;">
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 20h14"/>
    </svg>
  </span>`;
  const sellIco = `<span class="user-ico-badge" style="background:rgba(16,185,129,0.16);color:#10b981;">
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M12 21V9"/><path d="m17 14-5-5-5 5"/><path d="M5 4h14"/>
    </svg>
  </span>`;

  return `
    <div class="fill-bar-list">
      <div class="fill-bar-row">
        <div class="fill-bar-bg" style="width:${buyFill.toFixed(1)}%;background:#38bdf8;"></div>
        <div class="fill-bar-left">
          ${buyIco}
          <div class="fill-bar-main">
            <div class="fill-bar-name">Закуплено</div>
            <div class="fill-bar-meta">Приходы от поставщиков</div>
          </div>
        </div>
        <div class="fill-bar-right">
          <div class="fill-bar-amt">${esc(fmtMoney(purchased))}</div>
          <div class="fill-bar-sub-right" style="color:#38bdf8;">${esc(fmtPct(buyShare))}</div>
        </div>
      </div>
      <div class="fill-bar-row">
        <div class="fill-bar-bg" style="width:${sellFill.toFixed(1)}%;background:#10b981;"></div>
        <div class="fill-bar-left">
          ${sellIco}
          <div class="fill-bar-main">
            <div class="fill-bar-name">Продано</div>
            <div class="fill-bar-meta">Себестоимость продаж</div>
          </div>
        </div>
        <div class="fill-bar-right">
          <div class="fill-bar-amt">${esc(fmtMoney(soldCost))}</div>
          <div class="fill-bar-sub-right" style="color:#10b981;">${esc(fmtPct(sellShare))}</div>
        </div>
      </div>
    </div>
    ${total > 0 ? `<div class="bvs-diff-foot"><span>Изменение склада за период</span><strong class="${diffCls}">${diffPrefix}${esc(fmtMoney(Math.abs(diff)))}</strong></div>` : ''}`;
}

function renderCashierFillBars(cashiers, showStatus = true) {
  const list = Array.isArray(cashiers) ? cashiers : [];
  if (!list.length) return '';
  const totalRev = list.reduce((acc, c) => acc + Math.max(0, Number(c.revenue) || 0), 0);
  const maxRev = Math.max(1, ...list.map((c) => Math.max(0, Number(c.revenue) || 0)));
  return `<div class="fill-bar-list">${list.map((c, idx) => {
    const isAlert = c.status === 'alert';
    const [, fg] = getCashierPalette(idx, isAlert);
    const rev = Math.max(0, Number(c.revenue) || 0);
    const sharePct = totalRev > 0 ? (rev / totalRev) * 100 : 0;
    const fillPct = Math.max(8, Math.min(92, (rev / maxRev) * 86));
    const discHtml = Number(c.discount_pct) > 0
      ? (isAlert
          ? ` · <span style="color:var(--danger);font-weight:700;">скидки ${esc(fmtPct(c.discount_pct))}</span>`
          : ` · скидки ${esc(fmtPct(c.discount_pct))}`)
      : '';
    return `
      <div class="fill-bar-row ${isAlert ? 'is-alert' : ''}">
        <div class="fill-bar-bg" style="width:${fillPct.toFixed(1)}%;background:${fg};"></div>
        <div class="fill-bar-left">
          ${userIconSvg(idx, isAlert)}
          <div class="fill-bar-main">
            <div class="fill-bar-name">${esc(c.name)}</div>
            <div class="fill-bar-meta">${fmtInt(c.checks_count)} чек. · ср. ${esc(fmtMoney(c.avg_check))}${discHtml}</div>
          </div>
        </div>
        <div class="fill-bar-right">
          <div class="fill-bar-amt">${esc(fmtMoney(rev))}</div>
          <div class="fill-bar-sub-right">
            <span style="color:${fg};">${esc(fmtPct(sharePct))}</span>
            ${showStatus ? `<span class="pill ${isAlert ? 'bad' : 'ok'}" style="padding:1px 6px;font-size:10px;">${isAlert ? 'Внимание' : 'Норма'}</span>` : ''}
          </div>
        </div>
      </div>`;
  }).join('')}</div>`;
}

// Цвета и логотипы способов оплаты 1-в-1 как в SmartPrice HUB
const HUB_BANK_SPECS = {
  kaspi:    { label: 'Kaspi',          color: '#F14635', img: './img/banks/kaspi.png' },
  halyk:    { label: 'Halyk Bank',     color: '#18B87A', img: './img/banks/halyk.png' },
  cash:     { label: 'Наличные',       color: '#0F766E', svg: 'cash' },
  bcc:      { label: 'БЦК',            color: '#D29E54', img: './img/banks/bcc.png' },
  freedom:  { label: 'Freedom Bank',   color: '#50AE3D', img: './img/banks/freedom.png' },
  jusan:    { label: 'Jusan Bank',     color: '#F97316', svg: 'jusan' },
  forte:    { label: 'ForteBank',      color: '#9333EA', svg: 'forte' },
  bereke:   { label: 'Bereke Bank',    color: '#0284C7', svg: 'bereke' },
  eurasian: { label: 'Евразийский',    color: '#0D9488', svg: 'card' },
  bonus:    { label: 'Бонусы',         color: '#D97706', svg: 'card' },
  other:    { label: 'Безнал / Карты', color: '#64748B', svg: 'card' },
};

function resolveBankVisual(b) {
  const rawName = String(b?.name || b?.label || '').trim();
  const rawCode = String(b?.code || b?.key || '').trim().toLowerCase();
  const hay = `${rawCode} ${rawName}`.toLowerCase();
  let key = 'other';
  if (rawCode && HUB_BANK_SPECS[rawCode]) key = rawCode;
  else if (/kaspi|каспи/.test(hay)) key = 'kaspi';
  else if (/halyk|халык|народн/.test(hay)) key = 'halyk';
  else if (/\bbcc\b|бцк|центркредит|centercredit/.test(hay)) key = 'bcc';
  else if (/freedom|фридом/.test(hay)) key = 'freedom';
  else if (/jusan|жусан|alatau/.test(hay)) key = 'jusan';
  else if (/forte|форте/.test(hay)) key = 'forte';
  else if (/bereke|береке/.test(hay)) key = 'bereke';
  else if (/eurasian|евраз/.test(hay)) key = 'eurasian';
  else if (/бонус|bonus|сертиф/.test(hay)) key = 'bonus';
  else if ((!rawName && !b?.terminals_count) || (!/безнал|non[- ]?cash/.test(hay) && /(^|[^а-яё])нал(ич|\b)|cash/.test(hay))) key = 'cash';

  const spec = HUB_BANK_SPECS[key] || HUB_BANK_SPECS.other;
  const label = rawName || spec.label;
  const rawColor = String(b?.color || '').trim();
  const useSpecColor = key === 'cash' || key === 'halyk' || key === 'kaspi';
  const color = useSpecColor ? spec.color : (/^#[0-9a-f]{3,8}$/i.test(rawColor) ? rawColor : spec.color);

  let iconHtml = '';
  if (spec.img) {
    iconHtml = `<span class="bank-mini-ico"><img src="${spec.img}" alt="${esc(label)}" loading="lazy"></span>`;
  } else if (spec.svg === 'cash') {
    iconHtml = `<span class="bank-mini-ico"><svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true"><rect width="32" height="32" rx="8" fill="#0F766E"/><g transform="translate(5.2 5.2) scale(0.9)" stroke="#FFFFFF" stroke-width="2.35" stroke-linecap="round" stroke-linejoin="round" fill="none"><line x1="12" y1="2" x2="12" y2="22"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></g></svg></span>`;
  } else if (spec.svg === 'jusan') {
    iconHtml = `<span class="bank-mini-ico"><svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true"><rect width="32" height="32" rx="8" fill="#F97316"/><circle cx="16" cy="13.5" r="4.2" fill="#FFFFFF"/><path d="M7.5 21.5c2.6-2.2 5.5-3.2 8.5-3.2s5.9 1 8.5 3.2" stroke="#FFFFFF" stroke-width="2.3" stroke-linecap="round" fill="none"/></svg></span>`;
  } else if (spec.svg === 'forte') {
    iconHtml = `<span class="bank-mini-ico"><svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true"><rect width="32" height="32" rx="8" fill="#9333EA"/><rect x="14" y="7.5" width="4" height="6" rx="2" fill="#FFFFFF"/><rect x="14" y="18.5" width="4" height="6" rx="2" fill="#FFFFFF"/><rect x="7.5" y="14" width="6" height="4" rx="2" fill="#FFFFFF"/><rect x="18.5" y="14" width="6" height="4" rx="2" fill="#FFFFFF"/></svg></span>`;
  } else if (spec.svg === 'bereke') {
    iconHtml = `<span class="bank-mini-ico"><svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true"><rect width="32" height="32" rx="8" fill="#0284C7"/><circle cx="16" cy="16" r="6.5" stroke="#FFFFFF" stroke-width="2.2" fill="none"/><circle cx="16" cy="16" r="2.2" fill="#FFFFFF"/></svg></span>`;
  } else {
    iconHtml = `<span class="bank-mini-ico"><svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true"><rect width="32" height="32" rx="8" fill="${color}"/><rect x="6.5" y="10" width="19" height="12" rx="2.5" stroke="#FFFFFF" stroke-width="2" fill="none"/><line x1="6.5" y1="14.2" x2="25.5" y2="14.2" stroke="#FFFFFF" stroke-width="2"/></svg></span>`;
  }
  return { key, label, color, iconHtml };
}

// === СБОР ДНЕВНОГО КЭША (ДО 6 МЕС) И СОХРАНЁННЫХ СМЕН ПО МАГАЗИНУ ===
function getStoreDailySeries(st) {
  const snaps = st?.snapshots || {};
  const byDate = new Map();
  // Идём от самого узкого к самому широкому, чтобы широкий (180d) дополнил историю, а свежий 30d обновил последние дни
  for (const key of ['180d', '90d', '30d', '14d', '7d']) {
    const arr = snaps[key]?.payload?.finance?.daily;
    if (!Array.isArray(arr)) continue;
    for (const d of arr) {
      const dt = String(d?.date || '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dt)) continue;
      byDate.set(dt, {
        date: dt,
        revenue: Number(d.revenue) || 0,
        gross: Number(d.gross ?? d.revenue) || 0,
        discounts: Number(d.discounts) || 0,
        cogs: d.cogs !== null && d.cogs !== undefined ? Number(d.cogs) : null,
        qty: Number(d.qty) || 0,
        checks: Number(d.checks) || 0,
      });
    }
  }
  const list = Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
  // Жёсткий предел — не более 185 дней (6 мес)
  return list.slice(-185);
}

function getStoreCostRatio(st) {
  const snaps = st?.snapshots || {};
  for (const key of ['30d', '90d', '180d', '14d', '7d']) {
    const fin = snaps[key]?.payload?.finance;
    if (fin && !fin.profit_hidden && fin.cost_of_goods !== null && fin.cost_of_goods !== undefined && Number(fin.net_revenue) > 0) {
      const ratio = Number(fin.cost_of_goods) / Number(fin.net_revenue);
      if (ratio > 0.05 && ratio < 1.2) return ratio;
    }
  }
  return null;
}

function getStoreShiftsData(st) {
  const snaps = st?.snapshots || {};
  const fullByDate = new Map();
  const histByDate = new Map();

  for (const key of ['30d', '180d', '90d', '14d', '7d']) {
    const sh = snaps[key]?.payload?.shifts;
    if (!sh) continue;
    if (Array.isArray(sh.items)) {
      for (const it of sh.items) {
        const dt = String(it?.shift_date || '').slice(0, 10);
        if (/^\d{4}-\d{2}-\d{2}$/.test(dt) && !fullByDate.has(dt)) {
          fullByDate.set(dt, it);
        }
      }
    }
    if (sh.latest && sh.latest.shift_date) {
      const dt = String(sh.latest.shift_date).slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(dt) && !fullByDate.has(dt)) {
        fullByDate.set(dt, sh.latest);
      }
    }
    if (Array.isArray(sh.history)) {
      for (const h of sh.history) {
        const dt = String(h?.shift_date || '').slice(0, 10);
        if (/^\d{4}-\d{2}-\d{2}$/.test(dt) && !histByDate.has(dt)) {
          histByDate.set(dt, h);
        }
      }
    }
  }

  const dailyList = getStoreDailySeries(st);
  const dailyByDate = new Map(dailyList.map((d) => [d.date, d]));

  const dateSet = new Set([...fullByDate.keys(), ...dailyByDate.keys()]);
  const allDatesDesc = Array.from(dateSet).sort((a, b) => b.localeCompare(a));

  // Последняя непустая смена по умолчанию
  let defaultDate = '';
  for (const dt of allDatesDesc) {
    const f = fullByDate.get(dt);
    if (f && f.available && (Number(f.net_revenue) > 0 || Number(f.checks_count) > 0)) {
      defaultDate = dt;
      break;
    }
  }
  if (!defaultDate) {
    for (const dt of allDatesDesc) {
      const d = dailyByDate.get(dt);
      if (d && d.revenue > 0) {
        defaultDate = dt;
        break;
      }
    }
  }
  if (!defaultDate && allDatesDesc.length > 0) defaultDate = allDatesDesc[0];

  const savedShiftsList = Array.from(fullByDate.values())
    .sort((a, b) => String(b.shift_date || '').localeCompare(String(a.shift_date || '')));

  return { fullByDate, dailyByDate, histByDate, allDatesDesc, defaultDate, savedShiftsList, dailyList };
}

function addDaysYmd(ymd, delta) {
  const m = String(ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return '';
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + delta));
  return dt.toISOString().slice(0, 10);
}

function syncCustomDateControls(st) {
  const bar = $('customDateBar');
  const toggleBtn = $('btnCustomDateToggle');
  const inpFrom = $('customDateFrom');
  const inpTo = $('customDateTo');
  if (!bar || !toggleBtn || !inpFrom || !inpTo) return;

  const isCustomActive = Boolean(state.customDateFrom && state.customDateTo);
  const daily = getStoreDailySeries(st);
  const minD = daily.length ? daily[0].date : '';
  const maxD = daily.length ? daily[daily.length - 1].date : '';

  if (minD) {
    inpFrom.min = minD;
    inpTo.min = minD;
  }
  if (maxD) {
    inpFrom.max = maxD;
    inpTo.max = maxD;
  }
  if (state.customDateFrom) inpFrom.value = state.customDateFrom;
  if (state.customDateTo) inpTo.value = state.customDateTo;

  const showBar = state.customDateOpen && state.activeTab === 'finance';
  bar.classList.toggle('hidden', !showBar);
  toggleBtn.classList.toggle('active', isCustomActive || showBar);
  toggleBtn.classList.toggle('dim', daily.length === 0);
}

// === РЕНДЕР ОСНОВНОГО КАБИНЕТА ===
function renderMain() {
  closeDirectorInfoTooltip();
  const st = activeStore();
  if (!st) return;

  localStorage.setItem('sp_dir_store_id', st.store_id);
  const syncLabel = st.last_sync_at ? `Обновлено: ${fmtDateShort(st.last_sync_at)}` : 'Ожидает первый снимок Хаба';
  $('topStoreSync').textContent = syncLabel;
  $('storeStatusDot').className = 'store-dot' + (st.ultra_active ? '' : ' warn');
  renderStoreSwitcher(st);
  $('ultraExpiredBanner').classList.toggle('hidden', st.ultra_active);
  $('btnManageAccess').classList.toggle('hidden', st.role !== 'owner');
  $('btnOpenOpexSettings')?.classList.toggle('hidden', st.role !== 'owner');
  const opexSub = $('opexSettingsRowSub');
  if (opexSub) {
    if (st.is_all_stores) {
      const { sum, configured } = getAllStoresMonthOpexTotal(state.stores);
      opexSub.textContent = configured > 0
        ? `${fmtShortMoney(sum)}/мес · по магазинам`
        : 'Настраивается по каждому магазину';
    } else {
      opexSub.textContent = formatOpexSettingsSummary(st, fmtShortMoney);
    }
  }

  const snaps = st.snapshots || {};
  const showPeriodBar = state.activeTab === 'finance' || state.activeTab === 'insights';
  $('periodStrip').classList.toggle('hidden', !showPeriodBar);
  const isCustomActive = Boolean(state.customDateFrom && state.customDateTo && state.activeTab === 'finance');
  document.querySelectorAll('#periodStrip .period-pill[data-period]').forEach((btn) => {
    const p = btn.dataset.period;
    btn.classList.toggle('active', !isCustomActive && p === state.activePeriod);
    btn.classList.toggle('dim', !snaps[p]);
  });
  syncCustomDateControls(st);

  const snapWrap = activeSnapshot();
  const rawPayload = snapWrap?.payload || null;
  const payload = applyOpexToPayload(rawPayload, st);
  const shared = applyOpexToPayload(sharedPayloadFor(st, rawPayload), st);

  document.querySelectorAll('.bottom-nav .nav-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === state.activeTab);
  });

  const box = $('tabContent');
  if (!payload) {
    box.innerHTML = `
      <div class="card empty-box">
        <strong>Магазин подключён!</strong><br>
        SmartPrice HUB в магазине готовит и отправляет первый снимок аналитики. Нажмите кнопку <strong>↻</strong> через 10–15 секунд.
      </div>`;
    return;
  }

  if (state.activeTab === 'finance') box.innerHTML = renderFinanceTab(payload, st);
  else if (state.activeTab === 'shifts') box.innerHTML = renderShiftsTab(payload, st);
  else if (state.activeTab === 'errors') box.innerHTML = renderErrorsTab(shared);
  else if (state.activeTab === 'stock') box.innerHTML = renderStockTab(shared);
  else {
    box.innerHTML = renderSummaryTab({
      payload,
      shared,
      store: st,
      aiConfig: loadAiConfig(currentUserId()),
      aiMessages: state.aiMessages,
      aiBusy: state.aiBusy,
      aiError: state.aiError,
      helpers: { esc, fmtMoney, fmtShortMoney, fmtPct, fmtInt, fmtQty, fmtMetricChip, userIconSvg },
    });
  }

  wireTabInteractions(payload, shared);
}

function renderCustomDateFinance(st, profitHidden) {
  const allDaily = getStoreDailySeries(st);
  const from = state.customDateFrom;
  const to = state.customDateTo;
  const slice = allDaily.filter((d) => d.date >= from && d.date <= to);

  if (slice.length === 0) {
    return `
      <div class="card empty-box">
        <strong>Нет продаж за период ${esc(fmtYmd(from))} — ${esc(fmtYmd(to))}</strong><br>
        Попробуйте выбрать другой диапазон в пределах доступного кэша (${allDaily.length ? `${esc(fmtYmd(allDaily[0].date))} — ${esc(fmtYmd(allDaily[allDaily.length - 1].date))}` : 'до 6 мес'}).
      </div>`;
  }

  const netRev = slice.reduce((a, d) => a + d.revenue, 0);
  const discounts = slice.reduce((a, d) => a + d.discounts, 0);
  const qtyTotal = slice.reduce((a, d) => a + d.qty, 0);
  const grossTotal = netRev + discounts;
  const discPct = grossTotal > 0 ? (discounts / grossTotal) * 100 : 0;

  const exactCogs = slice.reduce((a, d) => a + (Number(d.cogs) > 0 ? Number(d.cogs) : 0), 0);
  const costRatio = getStoreCostRatio(st);
  let cogs = null;
  let cogsEstimated = false;
  if (!profitHidden && netRev > 0) {
    if (exactCogs > 0) {
      cogs = exactCogs;
    } else if (costRatio !== null) {
      cogs = netRev * costRatio;
      cogsEstimated = true;
    }
  }
  const grossProfit = cogs !== null ? netRev - cogs : null;
  const grossMarginPct = grossProfit !== null && netRev > 0 ? (grossProfit / netRev) * 100 : null;

  // Сравнение с предыдущим отрезком такой же длительности (внутри кэша 6 мес)
  const spanDays = Math.max(1, Math.round((new Date(to) - new Date(from)) / 86400000) + 1);
  const prevTo = addDaysYmd(from, -1);
  const prevFrom = addDaysYmd(prevTo, -(spanDays - 1));
  const prevSlice = allDaily.filter((d) => d.date >= prevFrom && d.date <= prevTo);
  const prevRev = prevSlice.reduce((a, d) => a + d.revenue, 0);
  const deltaPct = prevSlice.length > 0 && prevRev > 0 ? ((netRev - prevRev) / prevRev) * 100 : null;

  const bars = slice.slice(-60);
  const maxBar = Math.max(1, ...bars.map((d) => d.revenue));
  const inspected = slice.find((d) => d.date === state.inspectDayDate) || slice[slice.length - 1];
  const avgPerDay = slice.length > 0 ? netRev / slice.length : 0;

  const rangeTitle = from === to ? fmtYmd(from) : `${fmtYmd(from)} — ${fmtYmd(to)}`;
  const daysRows = [...slice].reverse().slice(0, 31);

  return `
    <div class="card hero-card">
      <div class="card-head">
        <span class="card-title">Срез · ${esc(rangeTitle)}</span>
        ${deltaPct !== null ? `<span class="pill ${deltaPct >= 0 ? 'ok' : 'bad'}">${deltaPct >= 0 ? '+' : ''}${esc(fmtPct(deltaPct))} к пред. ${spanDays} дн.</span>` : `<span class="pill ok">${slice.length} дн.</span>`}
      </div>
      <div class="hero-money">${esc(fmtMoney(netRev))}</div>
      <div class="hero-sub">В среднем ${esc(fmtShortMoney(avgPerDay))}/день · продано ${fmtInt(qtyTotal)} ед.${discPct >= 0.1 ? ` · скидки ${esc(fmtPct(discPct))}` : ''}</div>
      ${bars.length > 1 ? `
        <div class="spark-bars" style="margin-top:8px;">${bars.map((d) => {
          const h = Math.max(8, Math.round((d.revenue / maxBar) * 100));
          const isSel = inspected && d.date === inspected.date;
          return `<button type="button" class="spark-col ${isSel ? 'is-active' : ''}" style="height:${h}%" data-inspect-day="${esc(d.date)}" title="${esc(fmtYmd(d.date))}: ${esc(fmtMoney(d.revenue))}"></button>`;
        }).join('')}</div>
        <div class="spark-meta-row">
          <div class="spark-day-info">
            <span class="spark-day-date">${esc(fmtYmd(inspected.date))}</span>
            <span class="spark-day-val">${esc(fmtMoney(inspected.revenue))}</span>
          </div>
          <button type="button" class="spark-open-btn" data-jump-shift="${esc(inspected.date)}">Открыть день ›</button>
        </div>` : ''}
    </div>

    ${!profitHidden && grossProfit !== null ? `
      <div class="kpi-grid-2">
        <div class="kpi-box">
          <span class="kpi-lbl">Себестоимость</span>
          <span class="kpi-val">${esc(fmtShortMoney(cogs))}</span>
          <span class="kpi-sub">${cogsEstimated ? 'По ценам каталога' : 'Прямая из 1С'}</span>
        </div>
        <div class="kpi-box">
          <span class="kpi-lbl">Валовая прибыль</span>
          <span class="kpi-val ${grossProfit >= 0 ? 'pos' : 'neg'}">${esc(fmtShortMoney(grossProfit))}</span>
          <span class="kpi-sub">Маржа ${fmtMetricChip(grossMarginPct)}</span>
        </div>
      </div>` : ''}

    <div class="cache-slice-note">
      <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>
      <span>Мгновенный срез по дневному кэшу (до 6 мес, 0 нагрузки на 1С). Детализация по банкам, кассирам и категориям — в стандартных периодах (7 дн — 6 мес) и во вкладке «Смены».</span>
    </div>

    <div class="card">
      <div class="card-head">
        <span class="card-title">По дням (${slice.length})</span>
      </div>
      <div>
        ${daysRows.map((d) => `
          <button type="button" class="shift-hist-btn" data-jump-shift="${esc(d.date)}">
            <div class="store-comp-main">
              <div class="store-comp-name">${esc(fmtYmd(d.date))}</div>
              <div class="store-comp-meta">Продано ${fmtInt(d.qty)} ед.${d.discounts > 0 ? ` · скидки ${esc(fmtMoney(d.discounts))}` : ''}</div>
            </div>
            <div class="shift-hist-right">
              <span class="wf-amt pos">${esc(fmtMoney(d.revenue))}</span>
              <span class="shift-chevron">›</span>
            </div>
          </button>`).join('')}
      </div>
    </div>
  `;
}

function renderFinanceTab(p, st) {
  const f = p.finance || {};
  const profitHidden = Boolean(f.profit_hidden || !st.can_view_profit);

  if (state.customDateFrom && state.customDateTo) {
    return renderCustomDateFinance(st, profitHidden);
  }

  const daily = Array.isArray(f.daily) ? f.daily : [];
  const sparkBars = daily.slice(-45);
  const maxDaily = Math.max(1, ...sparkBars.map((d) => Number(d.revenue) || 0));
  const inspected = sparkBars.find((d) => d.date === state.inspectDayDate) || sparkBars[sparkBars.length - 1];

  const sparkHtml = sparkBars.length > 1
    ? `<div class="spark-bars" style="margin-top:8px;">${sparkBars.map((d) => {
        const h = Math.max(8, Math.round(((Number(d.revenue) || 0) / maxDaily) * 100));
        const isSel = inspected && d.date === inspected.date;
        return `<button type="button" class="spark-col ${isSel ? 'is-active' : ''}" style="height:${h}%" data-inspect-day="${esc(d.date)}" title="${esc(fmtYmd(d.date))}: ${esc(fmtMoney(d.revenue))}"></button>`;
      }).join('')}</div>
      <div class="spark-meta-row">
        <div class="spark-day-info">
          <span class="spark-day-date">${esc(fmtYmd(inspected.date))}</span>
          <span class="spark-day-val">${esc(fmtMoney(inspected.revenue))}</span>
        </div>
        <button type="button" class="spark-open-btn" data-jump-shift="${esc(inspected.date)}">Открыть день ›</button>
      </div>`
    : '';

  const banks = Array.isArray(f.banks) ? f.banks : [];
  const banksHtml = banks.length
    ? renderBankFillBars(banks, false)
    : '<div class="empty-box" style="padding:10px 0;">Нет разбивки по оплатам за выбранный период.</div>';

  const cashiers = Array.isArray(f.cashiers) ? f.cashiers : [];
  const cashiersHtml = cashiers.length
    ? renderCashierFillBars(cashiers, true)
    : '<div class="empty-box" style="padding:10px 0;">Нет данных по кассирам за этот период.</div>';

  const cats = Array.isArray(f.categories) ? f.categories : [];
  const catsHtml = cats.length
    ? cats.map((c, idx) => {
        const key = `cat_${idx}`;
        const open = state.expandedCats.has(key);
        const prods = Array.isArray(c.top_products) ? c.top_products : [];
        return `
          <div class="cat-card">
            <button type="button" class="cat-head" ${prods.length ? `data-cat-toggle="${key}"` : 'style="cursor:default;"'}>
              <div style="min-width:0; flex:1;">
                <div class="row-title">${esc(c.name)}</div>
                <div class="row-sub">Выручка ${fmtShortMoney(c.revenue)}${!profitHidden && c.margin_pct !== null ? ` · маржа <span class="txt-metric ${Number(c.margin_pct) > 0 ? 'is-pos' : (Number(c.margin_pct) < 0 ? 'is-neg' : '')}">${esc(fmtPct(c.margin_pct))}</span>` : ''}</div>
              </div>
              <div style="text-align:right; flex-shrink:0;">
                <div class="row-money" style="color:${!profitHidden && c.profit !== null ? (Number(c.profit) >= 0 ? 'var(--accent)' : 'var(--danger)') : 'var(--text)'};">
                  ${!profitHidden && c.profit !== null ? fmtShortMoney(c.profit) : fmtShortMoney(c.revenue)}
                </div>
                ${prods.length ? `<div class="row-pct">${open ? '▲ свернуть' : `▼ ТОП-${prods.length}`}</div>` : ''}
              </div>
            </button>
            ${open && prods.length ? `
              <div class="cat-body">
                ${prods.map((pr) => `
                  <div class="cat-prod">
                    <div class="cat-prod-main">
                      <div class="cat-prod-name">${esc(pr.name)}</div>
                      <div class="cat-prod-sub">Продано: ${esc(fmtQty(pr.qty))} ${esc(pr.unit)}</div>
                    </div>
                    <span class="cat-prod-val">${esc(fmtMoney(pr.revenue))}</span>
                  </div>`).join('')}
              </div>` : ''}
          </div>`;
      }).join('')
    : '<div class="empty-box" style="padding:10px 0;">Категории появятся после обновления среза продаж.</div>';

  const bvs = f.buy_sell || {};
  const buySellHtml = renderBuySellFillBars(bvs);

  const netRevVal = Number(f.net_revenue) || 0;
  const cogsVal = Math.max(0, Number(f.cost_of_goods) || 0);
  const grossProfitVal = Number(f.gross_profit) || 0;
  const lossesVal = Math.max(0, Number(f.losses_total) || 0);
  const opexAllVal = Math.max(0, (Number(f.opex_total) || 0) + (Number(f.acquiring_commission) || 0));
  const netProfitVal = Number(f.net_profit) || 0;
  const cogsSharePct = netRevVal > 0 ? (cogsVal / netRevVal) * 100 : null;

  return `
    <div class="card hero-card">
      <div class="card-head">
        <span class="card-title"><span>Чистая выручка (${p.meta?.days || 30} дн.)</span>${infoBtn('fin_net_rev', 'Пояснение: Чистая выручка')}</span>
        <span class="pill ok">${fmtInt(f.checks_count)} чеков</span>
      </div>
      <div class="hero-money">${esc(fmtMoney(f.net_revenue))}</div>
      <div class="hero-sub">Средний чек: <strong>${esc(fmtMoney(f.avg_check))}</strong> · Скидки: ${esc(fmtPct(f.discount_pct))}</div>
      ${sparkHtml}
    </div>

    ${profitHidden ? `
      <div class="card" style="font-size:12.5px; color:var(--text-sec); display:flex; align-items:center; gap:9px;">
        ${SVG_LOCK}
        <span>Показатели себестоимости и чистой прибыли скрыты владельцем для вашей роли.</span>
      </div>
    ` : `
      <div class="kpi-grid-2">
        <div class="kpi-box">
          <span class="kpi-lbl"><span>Валовая прибыль</span>${infoBtn('fin_gross_profit', 'Пояснение: Валовая прибыль')}</span>
          <span class="kpi-val ${grossProfitVal >= 0 ? 'pos' : 'neg'}">${esc(fmtShortMoney(f.gross_profit))}</span>
          <span class="kpi-sub">Маржа ${fmtMetricChip(f.gross_margin_pct)}</span>
        </div>
        <div class="kpi-box">
          <span class="kpi-lbl"><span>Чистая прибыль</span>${infoBtn('fin_net_profit', 'Пояснение: Чистая прибыль')}</span>
          <span class="kpi-val ${netProfitVal >= 0 ? 'pos' : 'neg'}">${esc(fmtShortMoney(f.net_profit))}</span>
          <span class="kpi-sub">Рентаб. ${fmtMetricChip(f.net_margin_pct)}</span>
        </div>
      </div>

      <div class="card">
        <div class="card-head"><span class="card-title"><span>Воронка прибыли</span>${infoBtn('fin_waterfall', 'Пояснение: Воронка прибыли')}</span></div>
        <div class="wf-steps">
          <div class="wf-step">
            <div class="wf-step-left">
              <span class="wf-op is-start" aria-hidden="true"></span>
              <div class="wf-step-info">
                <div class="wf-step-title">Чистая выручка</div>
                <div class="wf-step-sub">Итог продаж за ${p.meta?.days || 30} дн.</div>
              </div>
            </div>
            <div class="wf-step-amt">${esc(fmtMoney(netRevVal))}</div>
          </div>
          <div class="wf-step">
            <div class="wf-step-left">
              <span class="wf-op is-minus" aria-hidden="true">−</span>
              <div class="wf-step-info">
                <div class="wf-step-title">Себестоимость товара</div>
                <div class="wf-step-sub">${cogsSharePct !== null ? `${esc(fmtPct(cogsSharePct))} от выручки` : 'Закуп проданного'}</div>
              </div>
            </div>
            <div class="wf-step-amt muted">${esc(fmtMoney(cogsVal))}</div>
          </div>
          <div class="wf-step is-subtotal">
            <div class="wf-step-left">
              <span class="wf-op is-eq" aria-hidden="true">=</span>
              <div class="wf-step-info">
                <div class="wf-step-title">Валовая прибыль</div>
                <div class="wf-step-sub">Маржа <span class="txt-metric ${Number(f.gross_margin_pct) > 0 ? 'is-pos' : (Number(f.gross_margin_pct) < 0 ? 'is-neg' : '')}">${esc(fmtPct(f.gross_margin_pct))}</span></div>
              </div>
            </div>
            <div class="wf-step-amt ${grossProfitVal >= 0 ? 'pos' : 'neg'}">${esc(fmtMoney(grossProfitVal))}</div>
          </div>
          <div class="wf-step">
            <div class="wf-step-left">
              <span class="wf-op is-minus" aria-hidden="true">−</span>
              <div class="wf-step-info">
                <div class="wf-step-title">Списания и потери</div>
                <div class="wf-step-sub">Акты списания и ревизий</div>
              </div>
            </div>
            <div class="wf-step-amt ${lossesVal > 0 ? 'muted' : 'zero'}">${esc(fmtMoney(lossesVal))}</div>
          </div>
          <div class="wf-step ${st.role === 'owner' ? 'is-clickable' : ''}" ${st.role === 'owner' ? 'id="btnWfEditOpex" role="button" tabindex="0"' : ''}>
            <div class="wf-step-left">
              <span class="wf-op is-minus" aria-hidden="true">−</span>
              <div class="wf-step-info">
                <div class="wf-step-title">Аренда, ФОТ, эквайринг${st.role === 'owner' ? ' <span class="wf-edit-cue">›</span>' : ''}</div>
                <div class="wf-step-sub">${f.opex_private ? 'Приватный режим · только в кабинете' : 'Постоянные расходы и банки'}</div>
              </div>
            </div>
            <div class="wf-step-amt ${opexAllVal > 0 ? 'muted' : 'zero'}">${esc(fmtMoney(opexAllVal))}</div>
          </div>
          <div class="wf-step is-net ${netProfitVal < 0 ? 'is-loss' : ''}">
            <div class="wf-step-left">
              <span class="wf-op is-eq" aria-hidden="true">=</span>
              <div class="wf-step-info">
                <div class="wf-step-title">Чистая прибыль</div>
                <div class="wf-step-sub">Рентабельность <span class="txt-metric ${Number(f.net_margin_pct) > 0 ? 'is-pos' : (Number(f.net_margin_pct) < 0 ? 'is-neg' : '')}">${esc(fmtPct(f.net_margin_pct))}</span></div>
              </div>
            </div>
            <div class="wf-step-amt ${netProfitVal >= 0 ? 'pos' : 'neg'}">${esc(fmtMoney(netProfitVal))}</div>
          </div>
        </div>
      </div>
    `}

    <div class="card">
      <div class="card-head">
        <span class="card-title"><span>Способы оплаты</span>${infoBtn('fin_payments', 'Пояснение: Способы оплаты')}</span>
        <span class="pill ok">Безнал ${esc(fmtPct(f.non_cash_pct))}</span>
      </div>
      ${banksHtml}
    </div>

    ${Array.isArray(f.stores_comparison) && f.stores_comparison.length >= 2 ? `
      <div class="card">
        <div class="card-head">
          <span class="card-title">${st.is_all_stores ? 'Магазины сети' : 'Магазины базы'}</span>
          <span class="pill">${f.stores_comparison.length}</span>
        </div>
        <div>
          ${f.stores_comparison.map((sc) => sc.store_id ? `
            <button type="button" class="store-comp-row is-clickable" data-switch-store="${esc(sc.store_id)}">
              <div class="store-comp-main">
                <div class="store-comp-name">${esc(sc.name)}</div>
                <div class="store-comp-meta">${fmtInt(sc.checks_count)} чек.${sc.buy_value > 0 ? ` · ост. ${esc(fmtShortMoney(sc.buy_value))}` : ''}</div>
              </div>
              <div class="store-comp-right">
                <span class="wf-amt pos">${esc(fmtShortMoney(sc.revenue))}</span>
                <span class="shift-chevron">›</span>
              </div>
            </button>` : `
            <div class="store-comp-row">
              <div class="store-comp-main">
                <div class="store-comp-name">${esc(sc.name)}</div>
                <div class="store-comp-meta">${fmtInt(sc.checks_count)} чек.${sc.buy_value > 0 ? ` · ост. ${esc(fmtShortMoney(sc.buy_value))}` : ''}</div>
              </div>
              <div class="wf-amt pos">${esc(fmtShortMoney(sc.revenue))}</div>
            </div>`).join('')}
        </div>
      </div>` : ''}

    <div class="card">
      <div class="card-head">
        <span class="card-title"><span>Закупки и продажи</span>${infoBtn('fin_buy_sell', 'Пояснение: Закупки и продажи')}</span>
        <span class="pill ${bvs.status === 'overstock' ? 'warn' : 'ok'}">${bvs.status === 'overstock' ? 'Затоваривание' : (bvs.status === 'destock' ? 'Распродажа' : 'Баланс')}</span>
      </div>
      ${buySellHtml}
    </div>

    <div class="card">
      <div class="card-head">
        <span class="card-title"><span>Прибыль по категориям</span>${infoBtn('fin_categories', 'Пояснение: Прибыль по категориям')}</span>
        <span class="pill">${cats.length} кат.</span>
      </div>
      <div style="display:flex; flex-direction:column; gap:8px;">${catsHtml}</div>
    </div>

    <div class="card">
      <div class="card-head">
        <span class="card-title"><span>Контроль кассиров</span>${infoBtn('fin_cashiers', 'Пояснение: Контроль кассиров')}</span>
        <span class="pill">${cashiers.length}</span>
      </div>
      <div>${cashiersHtml}</div>
    </div>
  `;
}

function renderShiftsTab(p, st) {
  const sData = getStoreShiftsData(st);
  const profitHidden = Boolean(p.finance?.profit_hidden || !st?.can_view_profit);

  if (sData.allDatesDesc.length === 0) {
    return `
      <div class="card empty-box">
        <strong>Данных по сменам пока нет.</strong><br>
        Откройте вкладку «Смены» в SmartPrice HUB хотя бы один раз — и смены начнут автоматически появляться здесь.
      </div>`;
  }

  let selDate = state.selectedShiftDate;
  if (!selDate || (!sData.fullByDate.has(selDate) && !sData.dailyByDate.has(selDate))) {
    selDate = sData.defaultDate;
    state.selectedShiftDate = selDate;
  }

  const minDate = sData.allDatesDesc[sData.allDatesDesc.length - 1] || selDate;
  const maxDate = sData.allDatesDesc[0] || selDate;
  const curIdx = sData.allDatesDesc.indexOf(selDate);
  const prevDate = curIdx >= 0 && curIdx < sData.allDatesDesc.length - 1 ? sData.allDatesDesc[curIdx + 1] : '';
  const nextDate = curIdx > 0 ? sData.allDatesDesc[curIdx - 1] : '';

  const navBarHtml = `
    <div class="shift-nav-bar">
      <button type="button" class="shift-nav-btn" id="btnShiftPrev" ${prevDate ? `data-pick-shift-date="${esc(prevDate)}"` : 'disabled'} aria-label="Предыдущий день">‹</button>
      <label class="shift-date-pill" title="Выбрать дату смены (до 6 мес)">
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>
        <span>${esc(fmtYmd(selDate))}</span>
        <input type="date" id="shiftDatePicker" class="shift-date-native" value="${esc(selDate)}" min="${esc(minDate)}" max="${esc(maxDate)}">
      </label>
      <button type="button" class="shift-nav-btn" id="btnShiftNext" ${nextDate ? `data-pick-shift-date="${esc(nextDate)}"` : 'disabled'} aria-label="Следующий день">›</button>
    </div>`;

  const sh = sData.fullByDate.get(selDate) || null;
  const dayRec = sData.dailyByDate.get(selDate) || null;
  let bodyHtml = '';

  if (sh && sh.available) {
    const banks = Array.isArray(sh.banks) ? sh.banks : [];
    const cashiers = Array.isArray(sh.cashiers) ? sh.cashiers : [];
    const topProds = Array.isArray(sh.top_products) ? sh.top_products : [];
    let cashAmt = Number(sh.cash_amount ?? sh.cash_sales) || 0;
    let nonCashAmt = Number(sh.non_cash_amount ?? sh.non_cash_sales) || 0;
    if (cashAmt === 0 && nonCashAmt === 0 && banks.length > 0) {
      for (const b of banks) {
        const vis = resolveBankVisual(b);
        const amt = Number(b.amount ?? b.sales) || 0;
        if (vis.key === 'cash') cashAmt += amt;
        else nonCashAmt += amt;
      }
    }
    const totPay = cashAmt + nonCashAmt;
    const nonCashPct = Number(sh.non_cash_pct) || (totPay > 0 ? (nonCashAmt / totPay) * 100 : 0);
    const cashPct = Math.max(0, 100 - nonCashPct);

    bodyHtml = `
      <div class="card hero-card">
        <div class="card-head">
          <span class="card-title"><span>Смена за ${esc(fmtYmd(sh.shift_date))}</span>${infoBtn('shift_summary', 'Пояснение: Отчёт по смене')}</span>
          ${sh.prev_week_delta_pct !== null && sh.prev_week_delta_pct !== undefined ? `<span class="pill ${sh.prev_week_delta_pct >= 0 ? 'ok' : 'bad'}">${sh.prev_week_delta_pct >= 0 ? '+' : ''}${esc(fmtPct(sh.prev_week_delta_pct))} к прошл. нед.</span>` : '<span class="pill ok">Полный отчёт</span>'}
        </div>
        <div class="hero-money">${esc(fmtMoney(sh.net_revenue))}</div>
        <div class="hero-sub">${fmtInt(sh.checks_count)} чеков · ср. чек ${esc(fmtMoney(sh.avg_check))}</div>
      </div>

      <div class="kpi-grid-2">
        <div class="kpi-box">
          <span class="kpi-lbl">Наличные</span>
          <span class="kpi-val">${esc(fmtMoney(cashAmt))}</span>
          <span class="kpi-sub">${esc(fmtPct(cashPct))} смены</span>
        </div>
        <div class="kpi-box">
          <span class="kpi-lbl">Безналичные</span>
          <span class="kpi-val pos">${esc(fmtMoney(nonCashAmt))}</span>
          <span class="kpi-sub">${esc(fmtPct(nonCashPct))} смены</span>
        </div>
      </div>

      ${banks.length ? `
        <div class="card">
          <div class="card-head"><span class="card-title">Оплаты смены</span></div>
          ${renderBankFillBars(banks, true)}
        </div>` : ''}

      ${cashiers.length ? `
        <div class="card">
          <div class="card-head">
            <span class="card-title">Кассиры смены</span>
            <span class="pill">${cashiers.length}</span>
          </div>
          ${renderCashierFillBars(cashiers, false)}
        </div>` : ''}

      ${topProds.length ? `
        <div class="card">
          <div class="card-head"><span class="card-title">ТОП товаров смены</span></div>
          <div>
            ${topProds.map((pr, i) => `
              <div class="item-2line">
                <div class="item-2line-main">
                  <div class="item-2line-title">${i + 1}. ${esc(pr.name)}</div>
                  <div class="item-2line-sub">Продано: <span class="txt-strong">${esc(fmtQty(pr.qty))} ${esc(pr.unit)}</span></div>
                </div>
                <div class="item-2line-right">
                  <span class="wf-amt">${esc(fmtMoney(pr.revenue))}</span>
                </div>
              </div>`).join('')}
          </div>
        </div>` : ''}`;
  } else if (dayRec) {
    const prevWeekDay = sData.dailyByDate.get(addDaysYmd(selDate, -7));
    const pwDelta = prevWeekDay && prevWeekDay.revenue > 0 ? ((dayRec.revenue - prevWeekDay.revenue) / prevWeekDay.revenue) * 100 : null;
    const costRatio = getStoreCostRatio(st);
    const estProfit = !profitHidden && costRatio !== null && dayRec.revenue > 0 ? dayRec.revenue * (1 - costRatio) : null;
    const estMargin = estProfit !== null && dayRec.revenue > 0 ? (estProfit / dayRec.revenue) * 100 : null;
    bodyHtml = `
      <div class="card hero-card">
        <div class="card-head">
          <span class="card-title">Итог дня · ${esc(fmtYmd(selDate))}</span>
          ${pwDelta !== null ? `<span class="pill ${pwDelta >= 0 ? 'ok' : 'bad'}">${pwDelta >= 0 ? '+' : ''}${esc(fmtPct(pwDelta))} к прошл. нед.</span>` : '<span class="pill">Из кэша 6 мес</span>'}
        </div>
        <div class="hero-money">${esc(fmtMoney(dayRec.revenue))}</div>
        <div class="hero-sub">Продано ${fmtInt(dayRec.qty)} ед.${dayRec.discounts > 0 ? ` · скидки ${esc(fmtMoney(dayRec.discounts))}` : ''}</div>
      </div>

      ${estProfit !== null ? `
        <div class="kpi-grid-2">
          <div class="kpi-box">
            <span class="kpi-lbl">Скидки за день</span>
            <span class="kpi-val">${esc(fmtMoney(dayRec.discounts))}</span>
            <span class="kpi-sub">По чекам ККМ</span>
          </div>
          <div class="kpi-box">
            <span class="kpi-lbl">Расч. прибыль</span>
            <span class="kpi-val ${estProfit >= 0 ? 'pos' : 'neg'}">${esc(fmtShortMoney(estProfit))}</span>
            <span class="kpi-sub">Маржа ${fmtMetricChip(estMargin, '~')}</span>
          </div>
        </div>` : ''}

      <div class="cache-slice-note">
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>
        <span>Показан дневной итог из 6-месячного кэша. Подробный отчёт смены (банки, кассиры и ТОП товаров) хранится по сменам, сформированным в Хабе.</span>
      </div>`;
  } else {
    bodyHtml = `
      <div class="card empty-box">
        За <strong>${esc(fmtYmd(selDate))}</strong> данных о продажах нет. Выберите другую дату стрелками выше или из списка ниже.
      </div>`;
  }

  const visibleSavedShifts = sData.savedShiftsList.filter((h) => Number(h.net_revenue) > 0 || Number(h.checks_count) > 0);
  const displaySavedList = visibleSavedShifts.length > 0 ? visibleSavedShifts : sData.savedShiftsList;

  const savedOpen = Boolean(state.savedShiftsExpanded);
  const savedHtml = displaySavedList.length > 0 ? `
    <div class="card">
      <button type="button" class="collapse-head-btn" id="btnToggleSavedShifts" aria-expanded="${savedOpen ? 'true' : 'false'}">
        <span class="card-title">Сохранённые смены</span>
        <span class="collapse-head-right">
          <span class="pill ok">${displaySavedList.length}</span>
          <svg class="collapse-chevron ${savedOpen ? 'is-open' : ''}" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>
        </span>
      </button>
      ${savedOpen ? `<div>
        ${displaySavedList.map((h) => {
          const isCur = h.shift_date === selDate;
          return `
            <button type="button" class="shift-hist-btn ${isCur ? 'is-active' : ''}" data-pick-shift-date="${esc(h.shift_date)}">
              <div class="store-comp-main">
                <div class="store-comp-name">${esc(fmtYmd(h.shift_date))}</div>
                <div class="store-comp-meta">${fmtInt(h.checks_count)} чек.${h.cashiers?.length ? ` · ${h.cashiers.length} касс.` : ''}</div>
              </div>
              <div class="shift-hist-right">
                <span class="wf-amt ${Number(h.net_revenue) > 0 ? 'pos' : ''}">${esc(fmtMoney(h.net_revenue))}</span>
                <span class="shift-chevron">›</span>
              </div>
            </button>`;
        }).join('')}
      </div>` : ''}
    </div>` : '';

  return navBarHtml + bodyHtml + savedHtml;
}

function formatErrorDetailLine(it) {
  let raw = String(it?.detail || '').trim();
  if (!raw) return '';
  // Для минусовых остатков detail часто полностью дублирует остаток и сумму из строк 1–2
  if (it.type === 'negative_stock' && /^Остаток\s+-?[\d.,\s]+/i.test(raw)) {
    return 'Пересчитать на ТСД и провести оприходование в 1С';
  }
  if (it.type === 'price_anomaly' && /^Огромная сумма остатка/i.test(raw)) {
    return 'Огромная сумма остатка — проверьте кол-во или цену в 1С';
  }
  // Приводим английские запятые в суммах (9,824,260 -> 9 824 260) и точки в дробях к аккуратному виду
  raw = raw.replace(/(\d),(?=\d{3}\b)/g, '$1 ').replace(/(\d)\.(\d{1,3})\b/g, '$1,$2');
  return raw;
}

function renderErrorsTab(p) {
  const e = p.errors || {};
  const score = Math.max(0, Math.min(100, Math.round(Number(e.health_score) || 0)));
  const ringColor = score >= 75 ? 'var(--accent)' : (score >= 45 ? 'var(--warn)' : 'var(--danger)');
  const dash = 2 * Math.PI * 30;
  const offset = dash * (1 - score / 100);
  const counts = e.counts || {};
  const items = Array.isArray(e.top_items) ? e.top_items : [];
  const chipKeys = ['all', 'selling_at_loss', 'zero_cost', 'price_anomaly', 'negative_stock', 'duplicate_barcode', 'no_barcode', 'zero_price'];

  const totalMainCount = chipKeys.slice(1).reduce((acc, k) => acc + Number(counts[k] || 0), 0) || items.length;
  const filteredRaw = state.activeErrFilter === 'all'
    ? [...items].sort((a, b) => (Number(b.impact_kzt) || 0) - (Number(a.impact_kzt) || 0)).slice(0, 25)
    : items.filter((x) => x.type === state.activeErrFilter);
  const totalForActive = state.activeErrFilter === 'all'
    ? totalMainCount
    : (Number(counts[state.activeErrFilter] || 0) || filteredRaw.length);
  const shownLabel = totalForActive > filteredRaw.length
    ? `ТОП-${filteredRaw.length} из ${fmtInt(totalForActive)}`
    : fmtInt(filteredRaw.length);

  return `
    <div class="card">
      <div class="purity-box">
        <div class="ring-wrap">
          <svg viewBox="0 0 74 74" width="74" height="74" style="transform:rotate(-90deg);">
            <circle cx="37" cy="37" r="30" fill="none" stroke="var(--surface-soft)" stroke-width="7"/>
            <circle cx="37" cy="37" r="30" fill="none" stroke="${ringColor}" stroke-width="7" stroke-linecap="round"
              stroke-dasharray="${dash.toFixed(1)}" stroke-dashoffset="${offset.toFixed(1)}"/>
          </svg>
          <div class="ring-val" style="color:${ringColor};">${score}<small>из 100</small></div>
        </div>
        <div style="flex:1; min-width:0;">
          <div class="purity-title-row"><span>Индекс чистоты базы 1С</span>${infoBtn('err_purity', 'Пояснение: Индекс чистоты базы 1С')}</div>
          <div style="font-size:12px; color:var(--text-sec); margin-top:2px;">
            Критично: <strong style="color:var(--danger);">${fmtInt(e.critical_count)}</strong> ·
            Касса: <strong style="color:var(--warn);">${fmtInt(e.important_count)}</strong> ·
            Гигиена: <strong>${fmtInt(e.hygiene_count)}</strong>
          </div>
          <div style="font-size:12px; color:var(--danger); font-weight:800; margin-top:4px;">
            Риск по остаткам: ${esc(fmtShortMoney(e.critical_impact_kzt))}
          </div>
        </div>
      </div>
    </div>

    <div class="chips-scroll">
      ${chipKeys.map((k) => {
        const cnt = k === 'all' ? totalMainCount : Number(counts[k] || 0);
        return `<button type="button" class="chip-btn ${state.activeErrFilter === k ? 'active' : ''}" data-err-filter="${k}">${esc(ERROR_TYPE_LABELS[k] || k)} · ${fmtInt(cnt)}</button>`;
      }).join('')}
    </div>

    <div class="card">
      <div class="card-head">
        <span class="card-title">Приоритетные ошибки</span>
        <span class="pill bad">${esc(shownLabel)}</span>
      </div>
      ${filteredRaw.length ? filteredRaw.map((it) => {
        const detailLine = formatErrorDetailLine(it);
        const isCrit = it.severity === 'critical';
        const stockVal = Number(it.stock) || 0;
        return `
          <div class="err-item" data-copy-name="${esc(it.name)}">
            <div class="err-item-top">
              <span class="err-name">${esc(it.name)}</span>
              ${it.impact_kzt > 0 ? `<span class="err-impact">${esc(fmtMoney(it.impact_kzt))}</span>` : ''}
            </div>
            <div class="err-meta-row">
              <span class="err-type-tag ${isCrit ? 'is-crit' : 'is-imp'}">${esc(ERROR_TYPE_LABELS[it.type] || it.type)}</span>
              ${it.store_name ? `<span class="item-store-tag">${esc(it.store_name)}</span>` : ''}
              <span class="err-stock-line">Остаток: <strong class="${stockVal < 0 ? 'is-neg' : ''}">${esc(fmtQty(stockVal))} ${esc(it.unit)}</strong></span>
            </div>
            ${detailLine ? `<div class="err-detail">${esc(detailLine)}</div>` : ''}
          </div>`;
      }).join('') : '<div class="empty-box" style="padding:12px 0;">Ошибок по этому фильтру не найдено.</div>'}
    </div>
  `;
}

function renderStockTab(p) {
  const s = p.stock || {};
  const deadTop = Array.isArray(s.dead_stock_top) ? s.dead_stock_top : [];
  const lowHot = Array.isArray(s.low_stock_hot) ? s.low_stock_hot : [];

  return `
    <div class="kpi-grid-2">
      <div class="kpi-box">
        <span class="kpi-lbl"><span>Товаров в базе</span>${infoBtn('ops_sku_turnover', 'Пояснение: Товаров в базе')}</span>
        <span class="kpi-val">${fmtInt(s.total_sku)}</span>
        <span class="kpi-sub">Оборач. ${s.turnover_days ? `${s.turnover_days} дн.` : '—'}</span>
      </div>
      <div class="kpi-box">
        <span class="kpi-lbl"><span>Остаток в закупе</span>${infoBtn('ops_stock_value', 'Пояснение: Остаток в закупе')}</span>
        <span class="kpi-val pos">${esc(fmtShortMoney(s.stock_buy_value || s.total_stock_value))}</span>
        <span class="kpi-sub">Розница ${esc(fmtShortMoney(s.total_stock_value))}</span>
      </div>
      <div class="kpi-box">
        <span class="kpi-lbl"><span>Неликвиды</span>${infoBtn('ops_dead_stock', 'Пояснение: Неликвиды')}</span>
        <span class="kpi-val neg">${esc(fmtShortMoney(s.dead_stock_total_value))}</span>
        <span class="kpi-sub">${fmtInt(s.dead_stock_count)} позиций</span>
      </div>
      <div class="kpi-box">
        <span class="kpi-lbl"><span>Очередь ценников</span>${infoBtn('ops_price_sla', 'Пояснение: Очередь ценников')}</span>
        <span class="kpi-val ${s.price_sla_overdue > 0 ? 'neg' : 'pos'}">${fmtInt(s.price_sla_pending)}</span>
        <span class="kpi-sub">Просрочено >1ч: ${fmtInt(s.price_sla_overdue)}</span>
      </div>
    </div>

    ${Array.isArray(s.warehouses_stock) && s.warehouses_stock.length > 0 ? `
      <div class="card">
        <div class="card-head">
          <span class="card-title"><span>Оценка остатков по складам</span>${infoBtn('ops_warehouses_stock', 'Пояснение: Оценка остатков по складам')}</span>
          <span class="pill ok">${s.warehouses_stock.length} скл.</span>
        </div>
        <div>
          ${s.warehouses_stock.map((w) => `
            <div class="item-2line">
              <div class="item-2line-main">
                <div class="item-2line-title">${esc(w.warehouse_name)}</div>
                <div class="item-2line-sub">${w.shop_name ? `${esc(w.shop_name)} · ` : ''}${fmtInt(w.sku_count)} поз.</div>
                ${w.negative_sku_count > 0 ? `<div class="item-2line-sub"><span class="txt-neg">Минусов: ${fmtInt(w.negative_sku_count)}</span></div>` : ''}
              </div>
              <div class="item-2line-right">
                <span class="wf-amt pos">${esc(fmtShortMoney(w.retail_value))}</span>
                ${w.buy_value > 0 ? `<span class="item-2line-sub">закуп ${esc(fmtShortMoney(w.buy_value))}</span>` : ''}
              </div>
            </div>`).join('')}
        </div>
      </div>` : ''}

    <div class="card">
      <div class="card-head">
        <span class="card-title"><span>Срочно заканчиваются хиты</span>${infoBtn('ops_low_hot', 'Пояснение: Срочно заканчиваются хиты')}</span>
        <span class="pill warn">${lowHot.length}</span>
      </div>
      ${lowHot.length ? `<div>${lowHot.map((it) => {
        const stockVal = Number(it.stock) || 0;
        const daysVal = Number(it.days_left);
        let rightBadge = '';
        if (stockVal < 0) {
          rightBadge = '<span class="pill bad">В минусе</span>';
        } else if (stockVal === 0 || !Number.isFinite(daysVal) || daysVal <= 0) {
          rightBadge = '<span class="pill bad">0 дн.</span>';
        } else {
          rightBadge = `<span class="wf-amt ${daysVal <= 3 ? 'neg' : ''}">≈ ${esc(fmtQty(daysVal))} дн.</span>`;
        }
        return `
          <div class="item-2line">
            <div class="item-2line-main">
              <div class="item-2line-title">${esc(it.name)}</div>
              <div class="item-2line-sub">${it.store_name ? `${esc(it.store_name)} · ` : ''}Остаток: <span class="${stockVal <= 0 ? 'txt-neg' : 'txt-strong'}">${esc(fmtQty(stockVal))} ${esc(it.unit)}</span></div>
            </div>
            <div class="item-2line-right">${rightBadge}</div>
          </div>`;
      }).join('')}</div>` : '<div class="empty-box" style="padding:10px 0;">По всем хитам продаж запас в норме.</div>'}
    </div>

    <div class="card">
      <div class="card-head">
        <span class="card-title"><span>ТОП замороженных неликвидов</span>${infoBtn('ops_dead_top', 'Пояснение: ТОП замороженных неликвидов')}</span>
        <span class="pill bad">${deadTop.length}</span>
      </div>
      ${deadTop.length ? `<div>${deadTop.map((it) => `
        <div class="item-2line">
          <div class="item-2line-main">
            <div class="item-2line-title">${esc(it.name)}</div>
            <div class="item-2line-sub">${it.store_name ? `${esc(it.store_name)} · ` : ''}Остаток: <span class="txt-strong">${esc(fmtQty(it.stock))} ${esc(it.unit)}</span></div>
          </div>
          <div class="item-2line-right">
            <span class="wf-amt neg">${esc(fmtMoney(it.frozen_value))}</span>
          </div>
        </div>`).join('')}</div>` : '<div class="empty-box" style="padding:10px 0;">Неликвиды не зафиксированы.</div>'}
    </div>

    <div class="card">
      <div class="card-head"><span class="card-title"><span>Работа ТСД и гигиена</span>${infoBtn('ops_tsd_hygiene', 'Пояснение: Работа ТСД и гигиена')}</span></div>
      <div class="wf-row"><span class="wf-name">Документов с ТСД</span><span class="wf-amt">${fmtInt(s.tsd_docs)} (${fmtInt(s.tsd_lines)} стр.)</span></div>
      <div class="wf-row"><span class="wf-name">Отрицательные остатки</span><span class="wf-amt ${s.negative_stock > 0 ? 'neg' : ''}">${fmtInt(s.negative_stock)}</span></div>
      <div class="wf-row"><span class="wf-name">Без штрихкода</span><span class="wf-amt">${fmtInt(s.no_barcode)}</span></div>
    </div>
  `;
}

function renderAiSettingsRow() {
  const sub = $('aiSettingsRowSub');
  if (!sub) return;
  const cfg = loadAiConfig(currentUserId());
  if (cfg && AI_PROVIDERS[cfg.provider]) {
    sub.textContent = `${AI_PROVIDERS[cfg.provider].name} · ${cfg.model}`;
  } else {
    sub.textContent = 'Свой ключ Gemini / Groq / DeepSeek';
  }
}

function populateAiModelOptions(providerId, preferredModel = '') {
  const prov = AI_PROVIDERS[providerId] || AI_PROVIDERS.gemini;
  const sel = $('aiModelSelect');
  if (sel) {
    sel.innerHTML = prov.models
      .map((m) => `<option value="${esc(m.id)}">${esc(m.label)}</option>`)
      .join('');
    const hasPref = preferredModel && prov.models.some((m) => m.id === preferredModel);
    sel.value = hasPref ? preferredModel : prov.defaultModel;
  }
  const link = $('aiKeyHelpLink');
  if (link) {
    link.href = prov.keyUrl;
    link.textContent = `${prov.freeBadge ? `${prov.freeBadge} · ` : ''}Получить ключ ↗`;
  }
  const inp = $('aiKeyInput');
  if (inp) inp.placeholder = prov.placeholder || 'API-ключ...';
}

function openAiSettingsModal() {
  setNotice('aiModalNotice', '', false);
  const provSel = $('aiProviderSelect');
  if (provSel) {
    provSel.innerHTML = Object.values(AI_PROVIDERS)
      .map((p) => `<option value="${esc(p.id)}">${esc(p.name)}${p.freeBadge ? ` (${p.freeBadge})` : ''}</option>`)
      .join('');
  }
  const saved = loadAiConfig(currentUserId());
  const provId = saved?.provider || 'gemini';
  if (provSel) provSel.value = provId;
  populateAiModelOptions(provId, saved?.model || '');
  const inp = $('aiKeyInput');
  if (inp) {
    inp.value = saved?.apiKey || '';
    inp.type = 'password';
  }
  $('btnAiClearKey')?.classList.toggle('hidden', !saved);
  $('modalAiSettings').classList.remove('hidden');
}

async function askDirectorAi(questionText, payload, sharedP) {
  const q = String(questionText || '').trim();
  if (!q || state.aiBusy) return;
  const uid = currentUserId();
  const cfg = loadAiConfig(uid);
  if (!cfg) {
    openAiSettingsModal();
    return;
  }
  const st = activeStore();
  if (!st) return;

  state.aiError = '';
  state.aiBusy = true;
  const historyForApi = state.aiMessages.slice(-6).map((m) => ({ role: m.role, content: m.content }));
  state.aiMessages.push({ role: 'user', content: q });
  if (state.aiMessages.length > 10) state.aiMessages = state.aiMessages.slice(-10);
  renderMain();

  try {
    const contextText = buildStoreAiContext(payload, sharedP, st, {
      fmtMoney,
      fmtShortMoney,
      fmtPct,
      fmtInt,
      fmtQty,
    });
    const res = await callEdge('director-ai', {
      action: 'ask',
      hub_id: st.hub_id,
      provider: cfg.provider,
      model: cfg.model,
      api_key: cfg.apiKey,
      question: q,
      context_text: contextText,
      history: historyForApi,
    }, true);
    state.aiMessages.push({
      role: 'assistant',
      content: String(res.answer || '').trim(),
      model: `${AI_PROVIDERS[cfg.provider]?.shortName || cfg.provider} · ${cfg.model}`,
    });
    if (state.aiMessages.length > 10) state.aiMessages = state.aiMessages.slice(-10);
  } catch (err) {
    state.aiError = localizeError(err, 'Не удалось получить ответ от AI-аналитика.');
  } finally {
    state.aiBusy = false;
    renderMain();
  }
}

function wireTabInteractions(payload, sharedP = null) {
  document.querySelectorAll('[data-cat-toggle]').forEach((btn) => {
    btn.onclick = () => {
      const k = btn.dataset.catToggle;
      if (state.expandedCats.has(k)) state.expandedCats.delete(k);
      else state.expandedCats.add(k);
      renderMain();
    };
  });
  document.querySelectorAll('[data-err-filter]').forEach((btn) => {
    btn.onclick = () => {
      state.activeErrFilter = btn.dataset.errFilter;
      renderMain();
    };
  });
  document.querySelectorAll('[data-copy-name]').forEach((el) => {
    el.onclick = () => {
      const name = el.dataset.copyName || '';
      if (!name) return;
      navigator.clipboard?.writeText(name).then(() => showToast(`Скопировано: ${name}`)).catch(() => {});
    };
  });
  document.querySelectorAll('[data-summary-nav-tab]').forEach((btn) => {
    btn.onclick = () => {
      const tab = btn.dataset.summaryNavTab;
      const ef = btn.dataset.summaryErrFilter || '';
      if (!tab) return;
      if (ef) state.activeErrFilter = ef;
      state.activeTab = tab;
      renderMain();
      window.scrollTo({ top: 0, behavior: 'instant' });
    };
  });
  for (const id of ['btnSummarySetupAi', 'btnSummaryAiBadge', 'btnSummaryEditAi']) {
    const el = $(id);
    if (el) el.onclick = openAiSettingsModal;
  }
  document.querySelectorAll('[data-switch-store]').forEach((btn) => {
    btn.onclick = () => {
      const targetId = btn.dataset.switchStore || '';
      if (!targetId) return;
      selectStoreById(targetId);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    };
  });
  const wfOpexBtn = $('btnWfEditOpex');
  if (wfOpexBtn) {
    wfOpexBtn.onclick = () => opexCtrl?.open();
    wfOpexBtn.onkeydown = (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        opexCtrl?.open();
      }
    };
  }
  document.querySelectorAll('[data-ai-quick]').forEach((btn) => {
    btn.onclick = () => {
      const item = AI_QUICK_PROMPTS.find((q) => q.id === btn.dataset.aiQuick);
      if (item) askDirectorAi(item.prompt, payload, sharedP);
    };
  });
  const aiForm = $('formAiAsk');
  if (aiForm) {
    aiForm.onsubmit = (ev) => {
      ev.preventDefault();
      const inp = $('aiQuestionInput');
      const txt = inp ? inp.value.trim() : '';
      if (!txt) return;
      if (inp) inp.value = '';
      askDirectorAi(txt, payload, sharedP);
    };
  }
  document.querySelectorAll('[data-ai-copy]').forEach((btn) => {
    btn.onclick = () => {
      const idx = Number(btn.dataset.aiCopy);
      const msg = state.aiMessages[idx];
      if (!msg?.content) return;
      navigator.clipboard?.writeText(msg.content).then(() => showToast('Ответ скопирован')).catch(() => {});
    };
  });
  const clearAiBtn = $('btnAiClearChat');
  if (clearAiBtn) {
    clearAiBtn.onclick = () => {
      state.aiMessages = [];
      state.aiError = '';
      renderMain();
    };
  }
  document.querySelectorAll('[data-inspect-day]').forEach((btn) => {
    btn.onclick = () => {
      state.inspectDayDate = btn.dataset.inspectDay || '';
      renderMain();
    };
  });
  document.querySelectorAll('[data-jump-shift]').forEach((btn) => {
    btn.onclick = () => {
      const dt = btn.dataset.jumpShift || '';
      if (!dt) return;
      state.selectedShiftDate = dt;
      state.activeTab = 'shifts';
      renderMain();
      window.scrollTo({ top: 0, behavior: 'instant' });
    };
  });
  document.querySelectorAll('[data-pick-shift-date]').forEach((btn) => {
    btn.onclick = () => {
      const dt = btn.dataset.pickShiftDate || '';
      if (!dt) return;
      state.selectedShiftDate = dt;
      renderMain();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    };
  });
  const toggleSavedBtn = $('btnToggleSavedShifts');
  if (toggleSavedBtn) {
    toggleSavedBtn.onclick = () => {
      state.savedShiftsExpanded = !state.savedShiftsExpanded;
      renderMain();
    };
  }
  const shiftPicker = $('shiftDatePicker');
  if (shiftPicker) {
    shiftPicker.onchange = () => {
      if (shiftPicker.value) {
        state.selectedShiftDate = shiftPicker.value;
        renderMain();
      }
    };
  }
}

// === УПРАВЛЕНИЕ ДОСТУПОМ (ВЛАДЕЛЕЦ) ===
async function openAccessModal() {
  const st = activeStore();
  if (!st || st.role !== 'owner') return;
  if (st.is_all_stores) {
    showToast('Выберите конкретный магазин в шапке для управления доступом');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    setTimeout(openStoreSwitcher, 0);
    return;
  }
  setNotice('accessNotice', '', false);
  $('modalAccess').classList.remove('hidden');
  await refreshMembersList();
}

async function refreshMembersList() {
  const st = activeStore();
  if (!st) return;
  const wrap = $('membersListWrap');
  wrap.innerHTML = '<div style="font-size:12.5px; color:var(--text-muted);">Загрузка списка доступов...</div>';
  try {
    const data = await callEdge('director-access', { action: 'list_members', hub_id: st.hub_id }, true);
    const list = data.members || [];
    wrap.innerHTML = list.map((m) => `
      <div class="member-row">
        <div class="member-top">
          <strong style="font-size:13px; word-break:break-all;">${esc(m.email)}</strong>
          <span class="pill ${m.role === 'owner' ? 'ok' : ''}">${m.role === 'owner' ? 'Владелец' : (m.role === 'partner' ? 'Партнёр' : 'Управляющий')}</span>
        </div>
        <div class="member-actions">
          <span style="font-size:11.5px; color:var(--text-muted); display:inline-flex; align-items:center; gap:6px;">
            <span class="member-dot ${m.joined ? 'is-ok' : 'is-wait'}"></span>
            ${m.joined ? 'Активен' : 'Ожидает входа'} · ${m.can_view_profit ? 'Видит прибыль' : 'Без прибыли'}
          </span>
          ${m.role !== 'owner' ? `
            <div style="display:flex; gap:8px;">
              <button type="button" class="link-btn" data-toggle-profit="${esc(m.id)}" data-cur="${m.can_view_profit ? '1' : '0'}">${m.can_view_profit ? 'Скрыть прибыль' : 'Открыть прибыль'}</button>
              <button type="button" class="link-btn danger" data-revoke-member="${esc(m.id)}">Отключить</button>
            </div>` : ''}
        </div>
      </div>`).join('');

    wrap.querySelectorAll('[data-toggle-profit]').forEach((btn) => {
      btn.onclick = async () => {
        try {
          await callEdge('director-access', {
            action: 'update_member',
            hub_id: st.hub_id,
            member_id: btn.dataset.toggleProfit,
            can_view_profit: btn.dataset.cur !== '1',
          }, true);
          await refreshMembersList();
          showToast('Права обновлены');
        } catch (e) {
          setNotice('accessNotice', localizeError(e, 'Не удалось обновить права.'), true);
        }
      };
    });

    wrap.querySelectorAll('[data-revoke-member]').forEach((btn) => {
      btn.onclick = async () => {
        try {
          await callEdge('director-access', {
            action: 'revoke_member',
            hub_id: st.hub_id,
            member_id: btn.dataset.revokeMember,
          }, true);
          await refreshMembersList();
          showToast('Доступ отключён');
        } catch (e) {
          setNotice('accessNotice', localizeError(e, 'Не удалось отключить доступ.'), true);
        }
      };
    });
  } catch (e) {
    setNotice('accessNotice', localizeError(e, 'Не удалось загрузить список доступов.'), true);
  }
}

// === ОБРАБОТЧИКИ СОБЫТИЙ ===
function startResendCooldown() {
  clearInterval(state.resendTimer);
  let left = 60;
  const btn = $('btnResendOtp');
  const tick = () => {
    if (left <= 0) {
      btn.disabled = false;
      btn.textContent = 'Отправить код повторно';
      clearInterval(state.resendTimer);
    } else {
      btn.disabled = true;
      btn.textContent = `Отправить повторно (${left} с)`;
      left--;
    }
  };
  tick();
  state.resendTimer = setInterval(tick, 1000);
}

function bindEvents() {
  $('btnAuthTheme').onclick = toggleTheme;
  $('btnMainTheme').onclick = toggleTheme;

  $('formSendOtp').onsubmit = async (ev) => {
    ev.preventDefault();
    setNotice('authNotice', '', false);
    const email = $('authEmailInput').value.trim().toLowerCase();
    if (!email) return;
    $('btnSendOtp').disabled = true;
    $('btnSendOtpText').textContent = 'Отправка...';
    try {
      const { error } = await supabase.auth.signInWithOtp({
        email,
        options: { shouldCreateUser: false },
      });
      if (error) throw error;
      state.pendingEmail = email;
      $('otpTargetEmail').textContent = email;
      $('formSendOtp').classList.add('hidden');
      $('formVerifyOtp').classList.remove('hidden');
      $('authOtpInput').value = '';
      $('authOtpInput').focus();
      startResendCooldown();
      setNotice('authNotice', 'Письмо с кодом отправлено (проверьте «Входящие» и «Спам»).', false);
    } catch (e) {
      setNotice('authNotice', localizeError(e, 'Не удалось отправить код'), true);
    } finally {
      $('btnSendOtp').disabled = false;
      $('btnSendOtpText').textContent = 'Получить код';
    }
  };

  $('btnChangeEmail').onclick = () => {
    $('formVerifyOtp').classList.add('hidden');
    $('formSendOtp').classList.remove('hidden');
    setNotice('authNotice', '', false);
  };

  $('btnResendOtp').onclick = async () => {
    if (!state.pendingEmail) return;
    try {
      const { error } = await supabase.auth.signInWithOtp({
        email: state.pendingEmail,
        options: { shouldCreateUser: false },
      });
      if (error) throw error;
      startResendCooldown();
      setNotice('authNotice', 'Новый код отправлен на почту.', false);
    } catch (e) {
      setNotice('authNotice', localizeError(e, 'Не удалось повторно отправить код'), true);
    }
  };

  $('formVerifyOtp').onsubmit = async (ev) => {
    ev.preventDefault();
    setNotice('authNotice', '', false);
    const token = $('authOtpInput').value.replace(/\D/g, '').slice(0, 8);
    if (token.length < 6) {
      setNotice('authNotice', 'Введите код из письма (минимум 6 цифр).', true);
      return;
    }
    $('btnVerifyOtp').disabled = true;
    $('btnVerifyOtpText').textContent = 'Проверка...';
    try {
      const { data, error } = await supabase.auth.verifyOtp({
        email: state.pendingEmail,
        token,
        type: 'email',
      });
      if (error) throw error;
      state.session = data.session;
      await bootstrapCabinet();
    } catch (e) {
      setNotice('authNotice', localizeError(e, 'Неверный или просроченный код'), true);
    } finally {
      $('btnVerifyOtp').disabled = false;
      $('btnVerifyOtpText').textContent = 'Войти';
    }
  };

  $('formRedeemCode').onsubmit = async (ev) => {
    ev.preventDefault();
    setNotice('pairNotice', '', false);
    const code = $('pairCodeInput').value.trim();
    if (!code) return;
    $('btnRedeemCode').disabled = true;
    $('btnRedeemCodeText').textContent = 'Подключение...';
    try {
      const res = await callEdge('director-pair', { action: 'redeem_code', code }, true);
      state.pendingDeepCode = '';
      // Очищаем ?code= из URL после успешной активации
      try { window.history.replaceState({}, '', window.location.pathname); } catch (_) {}
      showToast(`Магазин «${res.company_name || 'Smart Price'}» подключён!`);
      await bootstrapCabinet();
    } catch (e) {
      setNotice('pairNotice', localizeError(e, 'Не удалось подключить магазин'), true);
    } finally {
      $('btnRedeemCode').disabled = false;
      $('btnRedeemCodeText').textContent = 'Подключить магазин';
    }
  };

  $('btnPairBack').onclick = () => {
    state.pendingDeepCode = '';
    showView('viewMain');
  };

  const doLogout = async () => {
    const uid = currentUserId();
    clearPinForUser(uid, true);
    clearCabinetCache(uid);
    pinCtrl?.cancelIfOpen();
    await supabase.auth.signOut();
    closeStoreSwitcher();
    state.session = null;
    state.user = null;
    state.stores = [];
    invalidateAllStoreCache();
    state.pendingBootView = null;
    state.lastManualRefreshAt = 0;
    try {
      localStorage.removeItem('sp_dir_store_id');
      localStorage.removeItem('sp_dir_store_count');
      localStorage.removeItem('sp_dir_all_default_v1');
    } catch (_) {}
    $('modalStores').classList.add('hidden');
    $('modalAccess').classList.add('hidden');
    $('formVerifyOtp').classList.add('hidden');
    $('formSendOtp').classList.remove('hidden');
    showView('viewAuth');
  };
  $('btnPairLogout').onclick = doLogout;
  $('btnMainLogout').onclick = doLogout;

  pinCtrl = createPinController({
    onForceLogout: doLogout,
    onToast: showToast,
    onPinStateChanged: renderPinSettingsBlock,
    getUserId: currentUserId,
    getUserEmail: () => state.user?.email || state.session?.user?.email || '',
  });

  $('btnPinEnable').onclick = () => {
    $('modalStores').classList.add('hidden');
    pinCtrl.openSetup();
  };
  $('btnPinChange').onclick = () => {
    $('modalStores').classList.add('hidden');
    pinCtrl.openChange();
  };
  $('btnPinDisable').onclick = () => {
    $('modalStores').classList.add('hidden');
    pinCtrl.openDisable();
  };
  $('pinAutoLockSelect').onchange = (ev) => {
    const sec = Number(ev.target.value);
    setPinAutoLock(currentUserId(), sec);
    renderPinSettingsBlock();
    showToast(`Автоблокировка: ${getPinAutoLockLabel(sec).toLowerCase()}`);
  };

  document.querySelectorAll('#periodStrip .period-pill[data-period]').forEach((btn) => {
    btn.onclick = () => {
      const p = btn.dataset.period;
      const st = activeStore();
      if (!st?.snapshots?.[p]) {
        showToast('Для этого периода снимок ещё не формировался в Хабе');
        return;
      }
      state.activePeriod = p;
      state.customDateFrom = '';
      state.customDateTo = '';
      state.customDateOpen = false;
      state.inspectDayDate = '';
      state.insightAnswer = '';
      renderMain();
    };
  });

  const applyCustomDates = (fromRaw, toRaw) => {
    const st = activeStore();
    const daily = getStoreDailySeries(st);
    if (daily.length === 0) {
      showToast('Обновите снимок в Хабе, чтобы загрузить дневной кэш (до 6 мес)');
      return;
    }
    const minD = daily[0].date;
    const maxD = daily[daily.length - 1].date;
    let f = String(fromRaw || minD).slice(0, 10);
    let t = String(toRaw || maxD).slice(0, 10);
    if (f < minD) f = minD;
    if (t > maxD) t = maxD;
    if (f > t) { const tmp = f; f = t; t = tmp; }
    state.customDateFrom = f;
    state.customDateTo = t;
    state.inspectDayDate = '';
    if (state.activeTab !== 'finance') state.activeTab = 'finance';
    renderMain();
  };

  $('btnCustomDateToggle').onclick = () => {
    const st = activeStore();
    const daily = getStoreDailySeries(st);
    if (daily.length === 0) {
      showToast('Дневной кэш появится после обновления снимка в Хабе');
      return;
    }
    state.customDateOpen = !state.customDateOpen;
    if (state.customDateOpen && (!state.customDateFrom || !state.customDateTo)) {
      const maxD = daily[daily.length - 1].date;
      const minD = daily[0].date;
      const weekAgo = addDaysYmd(maxD, -6);
      state.customDateFrom = weekAgo < minD ? minD : weekAgo;
      state.customDateTo = maxD;
    }
    if (state.customDateOpen && state.activeTab !== 'finance') state.activeTab = 'finance';
    renderMain();
  };

  $('customDateFrom').onchange = () => applyCustomDates($('customDateFrom').value, $('customDateTo').value || $('customDateFrom').value);
  $('customDateTo').onchange = () => applyCustomDates($('customDateFrom').value || $('customDateTo').value, $('customDateTo').value);

  document.querySelectorAll('[data-date-preset]').forEach((btn) => {
    btn.onclick = () => {
      const st = activeStore();
      const daily = getStoreDailySeries(st);
      if (!daily.length) return;
      const minD = daily[0].date;
      const maxD = daily[daily.length - 1].date;
      const preset = btn.dataset.datePreset;
      if (preset === 'last_day') {
        applyCustomDates(maxD, maxD);
      } else if (preset === 'this_month') {
        const mStart = maxD.slice(0, 8) + '01';
        applyCustomDates(mStart < minD ? minD : mStart, maxD);
      } else if (preset === 'prev_month') {
        const [y, m] = maxD.split('-').map(Number);
        const pmFirst = new Date(Date.UTC(y, m - 2, 1));
        const pmLast = new Date(Date.UTC(y, m - 1, 0));
        const pf = pmFirst.toISOString().slice(0, 10);
        const pt = pmLast.toISOString().slice(0, 10);
        applyCustomDates(pf < minD ? minD : pf, pt > maxD ? maxD : pt);
      }
    };
  });

  $('btnCustomDateClear').onclick = () => {
    state.customDateFrom = '';
    state.customDateTo = '';
    state.customDateOpen = false;
    state.inspectDayDate = '';
    renderMain();
  };

  document.querySelectorAll('.bottom-nav .nav-btn').forEach((btn) => {
    btn.onclick = () => {
      closeStoreSwitcher();
      state.activeTab = btn.dataset.tab;
      renderMain();
      window.scrollTo({ top: 0, behavior: 'instant' });
    };
  });

  const REFRESH_COOLDOWN_MS = 15_000;
  $('btnRefreshData').onclick = () => {
    if (state.bootstrapInFlight) return;
    const elapsed = Date.now() - (state.lastManualRefreshAt || 0);
    if (elapsed < REFRESH_COOLDOWN_MS) {
      const left = Math.max(1, Math.ceil((REFRESH_COOLDOWN_MS - elapsed) / 1000));
      showToast(`Данные только что проверены (повтор через ${left} сек)`);
      return;
    }
    bootstrapCabinet(false);
  };

  $('btnOpenSettings').onclick = () => {
    closeStoreSwitcher();
    const wrap = $('storesListWrap');
    const curSt = activeStore();
    const optsHtml = [];
    if (state.stores.length >= 2) {
      const isAll = Boolean(curSt?.is_all_stores);
      const allSt = getAllStoresObject();
      optsHtml.push(`
        <button type="button" class="store-opt ${isAll ? 'active' : ''}" data-pick-store-id="${ALL_STORES_ID}">
          <div style="min-width:0;">
            <div style="font-size:14px; font-weight:800;">Все магазины</div>
            <div style="font-size:11.5px; color:var(--text-muted);">Сводка · ${fmtDateShort(allSt?.last_sync_at)}</div>
          </div>
          ${isAll ? '<span class="pill ok">Активен</span>' : ''}
        </button>`);
    }
    for (const s of state.stores) {
      const isSel = !curSt?.is_all_stores && s.store_id === curSt?.store_id;
      optsHtml.push(`
        <button type="button" class="store-opt ${isSel ? 'active' : ''}" data-pick-store-id="${esc(s.store_id)}">
          <div style="min-width:0;">
            <div style="font-size:14px; font-weight:800;">${esc(s.store_name)}</div>
            <div style="font-size:11.5px; color:var(--text-muted);">${s.role === 'owner' ? 'Владелец' : (s.role === 'partner' ? 'Партнёр' : 'Управляющий')} · ${fmtDateShort(s.last_sync_at)}</div>
          </div>
          ${isSel ? '<span class="pill ok">Активен</span>' : ''}
        </button>`);
    }
    wrap.innerHTML = optsHtml.join('');

    wrap.querySelectorAll('[data-pick-store-id]').forEach((b) => {
      b.onclick = () => selectStoreById(b.dataset.pickStoreId);
    });
    renderAiSettingsRow();
    const opexSub = $('opexSettingsRowSub');
    if (opexSub && curSt) {
      if (curSt.is_all_stores) {
        const { sum, configured } = getAllStoresMonthOpexTotal(state.stores);
        opexSub.textContent = configured > 0
          ? `${fmtShortMoney(sum)}/мес · по магазинам`
          : 'Настраивается по каждому магазину';
      } else {
        opexSub.textContent = formatOpexSettingsSummary(curSt, fmtShortMoney);
      }
    }
    $('btnOpenOpexSettings')?.classList.toggle('hidden', !curSt || curSt.role !== 'owner');
    renderPinSettingsBlock();
    $('modalStores').classList.remove('hidden');
  };

  $('btnStoreSwitcher').onclick = (e) => {
    e.stopPropagation();
    toggleStoreSwitcher();
  };
  document.addEventListener('click', (e) => {
    if (!state.storeMenuOpen) return;
    const wrap = $('storeSwitcherWrap');
    if (wrap && !wrap.contains(e.target)) {
      closeStoreSwitcher();
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.storeMenuOpen) {
      closeStoreSwitcher();
    }
  });

  $('btnCloseStores').onclick = () => $('modalStores').classList.add('hidden');
  $('btnOpenOpexSettings').onclick = () => {
    $('modalStores').classList.add('hidden');
    opexCtrl?.open();
  };
  $('btnAddStoreOpen').onclick = openPairAddStore;

  $('btnManageAccess').onclick = () => {
    $('modalStores').classList.add('hidden');
    openAccessModal();
  };
  $('btnCloseAccess').onclick = () => $('modalAccess').classList.add('hidden');

  $('btnOpenAiSettings').onclick = () => {
    $('modalStores').classList.add('hidden');
    openAiSettingsModal();
  };
  $('btnCloseAiSettings').onclick = () => $('modalAiSettings').classList.add('hidden');
  $('aiProviderSelect').onchange = () => {
    populateAiModelOptions($('aiProviderSelect').value);
    setNotice('aiModalNotice', '', false);
  };
  $('btnAiToggleEye').onclick = () => {
    const inp = $('aiKeyInput');
    if (inp) inp.type = inp.type === 'password' ? 'text' : 'password';
  };
  $('formAiSettings').onsubmit = async (ev) => {
    ev.preventDefault();
    setNotice('aiModalNotice', '', false);
    const provider = $('aiProviderSelect').value;
    const model = $('aiModelSelect').value;
    const apiKey = $('aiKeyInput').value.trim();
    if (apiKey.length < 10) {
      setNotice('aiModalNotice', 'Введите корректный API-ключ.', true);
      return;
    }
    const btn = $('btnAiSaveTest');
    btn.disabled = true;
    btn.textContent = 'Проверяю ключ...';
    try {
      const st = activeStore();
      await callEdge('director-ai', {
        action: 'test',
        hub_id: st?.hub_id || '',
        provider,
        model,
        api_key: apiKey,
      }, true);
      saveAiConfig(currentUserId(), { provider, model, apiKey });
      state.aiError = '';
      renderAiSettingsRow();
      $('modalAiSettings').classList.add('hidden');
      showToast(`AI подключён (${AI_PROVIDERS[provider]?.shortName || provider})`);
      renderMain();
    } catch (err) {
      setNotice('aiModalNotice', localizeError(err, 'Ключ не прошёл проверку.'), true);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Сохранить и проверить';
    }
  };
  $('btnAiClearKey').onclick = () => {
    clearAiConfig(currentUserId());
    state.aiMessages = [];
    state.aiError = '';
    renderAiSettingsRow();
    $('modalAiSettings').classList.add('hidden');
    showToast('Ключ AI удалён с этого устройства');
    renderMain();
  };

  $('formInviteMember').onsubmit = async (ev) => {
    ev.preventDefault();
    setNotice('accessNotice', '', false);
    const st = activeStore();
    if (!st) return;
    const email = $('inviteEmailInput').value.trim().toLowerCase();
    const role = $('inviteRoleSelect').value;
    const can_view_profit = $('inviteCanProfit').checked;
    $('btnInviteSubmit').disabled = true;
    try {
      await callEdge('director-access', {
        action: 'invite_member',
        hub_id: st.hub_id,
        email,
        role,
        can_view_profit,
      }, true);
      $('inviteEmailInput').value = '';
      setNotice('accessNotice', `Доступ для ${email} выдан. Сотрудник просто входит по своей почте.`, false);
      await refreshMembersList();
    } catch (e) {
      setNotice('accessNotice', localizeError(e, 'Не удалось выдать доступ.'), true);
    } finally {
      $('btnInviteSubmit').disabled = false;
    }
  };

  $('btnPwaInstallClose').onclick = () => {
    localStorage.setItem('sp_pwa_dismissed', '1');
    $('pwaInstallBanner').classList.add('hidden');
  };

  $('btnPwaInstallNow').onclick = async () => {
    if (!state.deferredInstallPrompt) return;
    state.deferredInstallPrompt.prompt();
    await state.deferredInstallPrompt.userChoice;
    state.deferredInstallPrompt = null;
    $('pwaInstallBanner').classList.add('hidden');
  };
}

// === СТАРТ ===
// Полный цикл анимации пути товара (3.6 сек: Газель -> Сканер -> Полки -> Касса ₸) + мягкий переход
const SPLASH_MIN_MS = 3700;
function waitMinSplash() {
  const started = Number(window.__spBootAt) || Date.now();
  const left = Math.max(0, SPLASH_MIN_MS - (Date.now() - started));
  return left > 0 ? new Promise((r) => setTimeout(r, left)) : Promise.resolve();
}

async function finishSplashAndShow(viewName) {
  const splash = $('viewSplash');
  if (splash && !splash.classList.contains('hidden')) {
    splash.classList.add('is-fading');
    await new Promise((r) => setTimeout(r, 220));
  }
  showView(viewName);
  if (splash) splash.classList.remove('is-fading');
}

let opexCtrl = null;

async function init() {
  applyTheme(localStorage.getItem('sp_dir_theme') || 'dark');
  initDirectorInfoTooltips();
  opexCtrl = createOpexSheetController({
    callEdge,
    getActiveStore: activeStore,
    getActiveRawPayload: () => activeSnapshot()?.payload || null,
    onSaved: () => {
      invalidateAllStoreCache();
      saveCabinetCache(currentUserId(), state.user, state.stores);
      renderMain();
    },
    onRequireSingleStore: () => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      setTimeout(openStoreSwitcher, 0);
    },
    showToast,
    setNotice,
    fmtMoney,
    fmtPct,
  });
  opexCtrl.bind();
  setupPwaHints();
  bindEvents();

  const params = new URLSearchParams(window.location.search);
  const urlCode = (params.get('code') || '').trim();
  const urlEmail = (params.get('email') || '').trim().toLowerCase();
  if (urlCode) state.pendingDeepCode = urlCode;
  if (urlEmail) $('authEmailInput').value = urlEmail;

  const splashPromise = waitMinSplash();
  const { data } = await supabase.auth.getSession();
  state.session = data?.session || null;
  if (state.session) {
    const uid = currentUserId();
    if (hasPin(uid) && !isSessionUnlocked(uid)) {
      clearSessionUnlocked();
      state.pendingBootView = null;
      const loadPromise = bootstrapCabinet(true, { deferShow: true });
      await splashPromise;
      const res = await pinCtrl.requireUnlock();
      if (res?.ok) {
        await loadPromise;
        if (state.pendingBootView) {
          showView(state.pendingBootView);
          state.pendingBootView = null;
        } else if (state.session) {
          await bootstrapCabinet(false);
        }
      }
    } else {
      if (hasPin(uid)) markSessionUnlocked(uid);
      state.pendingBootView = null;
      let resolveReady;
      const readyPromise = new Promise((r) => { resolveReady = r; });
      const loadPromise = bootstrapCabinet(true, { deferShow: true, onReady: resolveReady });
      loadPromise.finally(resolveReady);
      await Promise.all([splashPromise, readyPromise]);
      let targetView = state.pendingBootView;
      if (!targetView) {
        await loadPromise;
        targetView = state.pendingBootView || (state.stores.length > 0 ? 'viewMain' : 'viewPair');
      }
      state.pendingBootView = null;
      await finishSplashAndShow(targetView);
      if (targetView === 'viewMain' && pinCtrl && !hasPin(uid) && !wasPinPromptHandled(uid) && !pinCtrl.isActive()) {
        pinCtrl.promptOnboardingSetup();
      }
    }
  } else {
    await splashPromise;
    await finishSplashAndShow('viewAuth');
  }
}

init();
