// Модуль локальной защиты по 4-значному ПИН-коду (PBKDF2-SHA-256 + защита от перебора + автоблокировка)

const STORAGE_KEY = 'sp_dir_pin_v1';
const PROMPT_PREFIX = 'sp_dir_pin_prompt_';
const SESSION_UNLOCK_KEY = 'sp_dir_pin_unlocked_v1';
const PIN_LEN = 4;
const PBKDF2_ITERATIONS = 120000;
const SOFT_LOCK_ATTEMPTS = 5;
const HARD_RESET_ATTEMPTS = 10;
const SOFT_LOCK_MS = 30 * 1000;

function bytesToB64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function b64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function timingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function derivePinHash(pin, saltBytes, userId) {
  const enc = new TextEncoder();
  const material = enc.encode(`${pin}:${userId || 'anon'}:smartprice-dir-pin`);
  if (window.crypto?.subtle) {
    const baseKey = await window.crypto.subtle.importKey('raw', material, 'PBKDF2', false, ['deriveBits']);
    const bits = await window.crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt: saltBytes, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
      baseKey,
      256
    );
    return 'pbkdf2:' + bytesToB64(new Uint8Array(bits));
  }
  // Запасной вариант (только если открыто не по HTTPS)
  let h = 2166136261;
  const raw = `${bytesToB64(saltBytes)}:${pin}:${userId || ''}`;
  for (let i = 0; i < raw.length; i++) {
    h ^= raw.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return 'fnv:' + (h >>> 0).toString(16);
}

function readRecord() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const obj = JSON.parse(raw);
    if (!obj || typeof obj !== 'object' || !obj.hash || !obj.salt) return null;
    return obj;
  } catch (_) {
    return null;
  }
}

function writeRecord(rec) {
  try {
    if (!rec) {
      localStorage.removeItem(STORAGE_KEY);
    } else {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(rec));
    }
  } catch (_) {}
}

export function getPinConfig(userId) {
  const rec = readRecord();
  if (!rec) return null;
  if (userId && rec.userId && rec.userId !== userId) return null;
  return rec;
}

export function hasPin(userId) {
  return Boolean(getPinConfig(userId));
}

export function wasPinPromptHandled(userId) {
  if (!userId) return false;
  try {
    return localStorage.getItem(PROMPT_PREFIX + userId) === '1';
  } catch (_) {
    return false;
  }
}

export function markPinPromptHandled(userId) {
  if (!userId) return;
  try {
    localStorage.setItem(PROMPT_PREFIX + userId, '1');
  } catch (_) {}
}

export function markSessionUnlocked(userId) {
  if (!userId) return;
  try {
    sessionStorage.setItem(SESSION_UNLOCK_KEY, JSON.stringify({ uid: userId, at: Date.now() }));
  } catch (_) {}
}

export function clearSessionUnlocked() {
  try {
    sessionStorage.removeItem(SESSION_UNLOCK_KEY);
  } catch (_) {}
}

export function isSessionUnlocked(userId) {
  if (!userId) return false;
  try {
    const raw = sessionStorage.getItem(SESSION_UNLOCK_KEY);
    if (!raw) return false;
    const obj = JSON.parse(raw);
    if (!obj || obj.uid !== userId) return false;
    const navEntry = window.performance?.getEntriesByType?.('navigation')?.[0];
    const isReload = navEntry ? navEntry.type === 'reload' : (window.performance?.navigation?.type === 1);
    if (isReload) return true;
    const rec = getPinConfig(userId);
    const limitSec = rec && typeof rec.autoLockSec === 'number' ? rec.autoLockSec : 60;
    if (limitSec < 0) return true;
    const elapsedSec = (Date.now() - (Number(obj.at) || 0)) / 1000;
    return elapsedSec >= 0 && elapsedSec < Math.max(15, limitSec);
  } catch (_) {
    return false;
  }
}

export function clearPinForUser(userId, clearPrompt = false) {
  const rec = readRecord();
  if (!rec || !userId || !rec.userId || rec.userId === userId) {
    writeRecord(null);
  }
  clearSessionUnlocked();
  if (clearPrompt && userId) {
    try { localStorage.removeItem(PROMPT_PREFIX + userId); } catch (_) {}
  }
}

export async function savePin(userId, pin, autoLockSec = 60) {
  const salt = new Uint8Array(16);
  if (window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(salt);
  } else {
    for (let i = 0; i < salt.length; i++) salt[i] = Math.floor(Math.random() * 256);
  }
  const existing = getPinConfig(userId);
  const hash = await derivePinHash(pin, salt, userId);
  writeRecord({
    userId: userId || '',
    salt: bytesToB64(salt),
    hash,
    autoLockSec: existing && typeof existing.autoLockSec === 'number' ? existing.autoLockSec : autoLockSec,
    failedAttempts: 0,
    lockoutUntil: 0,
    updatedAt: new Date().toISOString(),
  });
  markPinPromptHandled(userId);
  markSessionUnlocked(userId);
}

export function setPinAutoLock(userId, seconds) {
  const rec = getPinConfig(userId);
  if (!rec) return;
  rec.autoLockSec = Number(seconds);
  writeRecord(rec);
}

export function getPinAutoLockLabel(seconds) {
  const s = Number(seconds);
  if (s === 0) return 'Сразу при сворачивании';
  if (s === 60) return 'Через 1 мин';
  if (s === 300) return 'Через 5 мин';
  return 'Только при запуске';
}

export async function verifyPin(userId, pin) {
  const rec = getPinConfig(userId);
  if (!rec) return { ok: true };
  const now = Date.now();
  if (rec.lockoutUntil && now < rec.lockoutUntil) {
    return { ok: false, lockedUntil: rec.lockoutUntil, attempts: rec.failedAttempts || 0 };
  }
  const saltBytes = b64ToBytes(rec.salt);
  const candidate = await derivePinHash(pin, saltBytes, rec.userId || userId);
  if (timingSafeEqual(candidate, rec.hash)) {
    rec.failedAttempts = 0;
    rec.lockoutUntil = 0;
    writeRecord(rec);
    return { ok: true };
  }
  const attempts = (rec.failedAttempts || 0) + 1;
  rec.failedAttempts = attempts;
  if (attempts >= HARD_RESET_ATTEMPTS) {
    rec.lockoutUntil = now + SOFT_LOCK_MS * 2;
    writeRecord(rec);
    return { ok: false, forceRelogin: true, attempts, lockedUntil: rec.lockoutUntil };
  }
  if (attempts % SOFT_LOCK_ATTEMPTS === 0) {
    rec.lockoutUntil = now + SOFT_LOCK_MS;
  }
  writeRecord(rec);
  return { ok: false, attempts, lockedUntil: rec.lockoutUntil || 0 };
}

// === UI-КОНТРОЛЛЕР ЭКРАНА ПИН-КОДА ===
export function createPinController({
  onForceLogout,
  onToast,
  onPinStateChanged,
  getUserId,
  getUserEmail,
}) {
  const view = document.getElementById('viewPin');
  const titleEl = document.getElementById('pinTitle');
  const subEl = document.getElementById('pinSubtitle');
  const dotsEl = document.getElementById('pinDots');
  const errEl = document.getElementById('pinError');
  const btnClose = document.getElementById('btnPinClose');
  const btnLeft = document.getElementById('btnPinLeft');
  const btnBack = document.getElementById('btnPinBackspace');
  const ambBg = document.getElementById('authAmbientBg');
  const resetModal = document.getElementById('modalPinReset');
  const btnResetConfirm = document.getElementById('btnPinResetConfirm');
  const btnResetClose = document.getElementById('btnClosePinReset');

  let mode = null; // 'unlock' | 'setup_onboarding' | 'setup' | 'change' | 'disable'
  let step = 0;    // setup: 0=new, 1=confirm; change: 0=current, 1=new, 2=confirm
  let digits = '';
  let draftPin = '';
  let busy = false;
  let resolveFlow = null;
  let lockTimer = null;
  let hiddenAt = 0;

  function vibrate(pattern) {
    try { navigator.vibrate?.(pattern); } catch (_) {}
  }

  function setError(msg) {
    if (!errEl) return;
    errEl.textContent = msg || '';
    errEl.classList.toggle('is-visible', Boolean(msg));
  }

  function renderDots(isError = false, isSuccess = false) {
    if (!dotsEl) return;
    const dots = dotsEl.querySelectorAll('.pin-dot');
    dots.forEach((d, idx) => {
      d.classList.toggle('filled', idx < digits.length);
      d.classList.toggle('is-error', isError);
      d.classList.toggle('is-success', isSuccess);
    });
    if (isError) {
      dotsEl.classList.remove('pin-shake');
      void dotsEl.offsetWidth;
      dotsEl.classList.add('pin-shake');
    }
  }

  function updateHeader() {
    const email = getUserEmail?.() || '';
    const isOnboarding = mode === 'setup_onboarding';
    const isUnlock = mode === 'unlock';
    const canClose = mode === 'setup' || mode === 'change' || mode === 'disable';

    if (btnClose) btnClose.classList.toggle('hidden', !canClose);

    if (isUnlock) {
      titleEl.textContent = 'Введите ПИН-код';
      subEl.textContent = email || 'Доступ к кабинету руководителя';
      btnLeft.textContent = 'Забыли?';
      btnLeft.classList.remove('is-empty');
    } else if (isOnboarding || mode === 'setup') {
      if (step === 0) {
        titleEl.textContent = 'Установите ПИН-код';
        subEl.textContent = isOnboarding
          ? 'Для быстрого и защищённого входа в кабинет'
          : 'Придумайте 4-значный код защиты';
      } else {
        titleEl.textContent = 'Повторите ПИН-код';
        subEl.textContent = 'Введите 4 цифры ещё раз для подтверждения';
      }
      if (isOnboarding) {
        btnLeft.textContent = step === 0 ? 'Пропустить' : 'Назад';
        btnLeft.classList.remove('is-empty');
      } else {
        btnLeft.textContent = step === 0 ? '' : 'Назад';
        btnLeft.classList.toggle('is-empty', step === 0);
      }
    } else if (mode === 'change') {
      if (step === 0) {
        titleEl.textContent = 'Текущий ПИН-код';
        subEl.textContent = 'Подтвердите действующий код';
        btnLeft.textContent = 'Забыли?';
        btnLeft.classList.remove('is-empty');
      } else if (step === 1) {
        titleEl.textContent = 'Новый ПИН-код';
        subEl.textContent = 'Придумайте 4 новые цифры';
        btnLeft.textContent = '';
        btnLeft.classList.add('is-empty');
      } else {
        titleEl.textContent = 'Повторите ПИН-код';
        subEl.textContent = 'Введите новый код ещё раз';
        btnLeft.textContent = 'Назад';
        btnLeft.classList.remove('is-empty');
      }
    } else if (mode === 'disable') {
      titleEl.textContent = 'Отключить ПИН-код';
      subEl.textContent = 'Введите текущий ПИН-код для подтверждения';
      btnLeft.textContent = 'Забыли?';
      btnLeft.classList.remove('is-empty');
    }
  }

  function startCooldownCountdown(untilTs) {
    clearInterval(lockTimer);
    const tick = () => {
      const left = Math.ceil((untilTs - Date.now()) / 1000);
      if (left <= 0) {
        clearInterval(lockTimer);
        lockTimer = null;
        setError('');
      } else {
        setError(`Слишком много попыток. Подождите ${left} сек.`);
      }
    };
    tick();
    lockTimer = setInterval(tick, 500);
  }

  function finish(result) {
    clearInterval(lockTimer);
    lockTimer = null;
    const prevResolve = resolveFlow;
    resolveFlow = null;
    mode = null;
    digits = '';
    draftPin = '';
    busy = false;
    setError('');
    renderDots(false, false);
    view.classList.add('hidden');
    if (resetModal) resetModal.classList.add('hidden');
    // Показываем ambient-фон только если viewMain скрыт
    const mainEl = document.getElementById('viewMain');
    if (ambBg && mainEl && !mainEl.classList.contains('hidden')) {
      ambBg.classList.add('hidden');
    }
    if (prevResolve) prevResolve(result);
  }

  function openFlow(nextMode) {
    // Если уже открыт такой же режим — не переоткрываем
    if (mode === nextMode && !view.classList.contains('hidden')) {
      return new Promise((res) => {
        const prev = resolveFlow;
        resolveFlow = (val) => {
          if (prev) prev(val);
          res(val);
        };
      });
    }
    clearInterval(lockTimer);
    lockTimer = null;
    mode = nextMode;
    step = 0;
    digits = '';
    draftPin = '';
    busy = false;
    setError('');
    updateHeader();
    renderDots(false, false);
    if (ambBg) ambBg.classList.remove('hidden');
    view.classList.remove('hidden');

    const uid = getUserId?.() || '';
    const rec = getPinConfig(uid);
    if ((nextMode === 'unlock' || nextMode === 'disable' || nextMode === 'change') && rec?.lockoutUntil > Date.now()) {
      startCooldownCountdown(rec.lockoutUntil);
    }

    return new Promise((resolve) => {
      resolveFlow = resolve;
    });
  }

  async function handleCompletePin() {
    if (busy) return;
    busy = true;
    const entered = digits;
    const uid = getUserId?.() || '';

    try {
      if (mode === 'unlock') {
        const res = await verifyPin(uid, entered);
        if (res.ok) {
          markSessionUnlocked(uid);
          renderDots(false, true);
          setError('');
          await new Promise((r) => setTimeout(r, 150));
          finish({ ok: true, action: 'unlocked' });
          return;
        }
        vibrate([30, 45, 30]);
        renderDots(true, false);
        if (res.forceRelogin) {
          setError('Превышен лимит попыток — войдите заново по коду с почты.');
          if (resetModal) resetModal.classList.remove('hidden');
        } else if (res.lockedUntil && res.lockedUntil > Date.now()) {
          startCooldownCountdown(res.lockedUntil);
        } else {
          const leftToCooldown = SOFT_LOCK_ATTEMPTS - (res.attempts % SOFT_LOCK_ATTEMPTS);
          setError(`Неверный ПИН-код (осталось попыток: ${leftToCooldown})`);
        }
        await new Promise((r) => setTimeout(r, 360));
        digits = '';
        renderDots(false, false);
        return;
      }

      if (mode === 'setup_onboarding' || mode === 'setup') {
        if (step === 0) {
          draftPin = entered;
          await new Promise((r) => setTimeout(r, 130));
          step = 1;
          digits = '';
          setError('');
          updateHeader();
          renderDots(false, false);
          return;
        }
        if (entered !== draftPin) {
          vibrate([30, 45, 30]);
          renderDots(true, false);
          setError('ПИН-коды не совпадают. Введите заново.');
          await new Promise((r) => setTimeout(r, 420));
          step = 0;
          draftPin = '';
          digits = '';
          updateHeader();
          renderDots(false, false);
          return;
        }
        await savePin(uid, entered, 60);
        renderDots(false, true);
        setError('');
        await new Promise((r) => setTimeout(r, 180));
        onPinStateChanged?.();
        onToast?.('ПИН-код установлен');
        finish({ ok: true, action: 'saved' });
        return;
      }

      if (mode === 'change') {
        if (step === 0) {
          const res = await verifyPin(uid, entered);
          if (!res.ok) {
            vibrate([30, 45, 30]);
            renderDots(true, false);
            if (res.lockedUntil && res.lockedUntil > Date.now()) {
              startCooldownCountdown(res.lockedUntil);
            } else {
              setError('Неверный текущий ПИН-код');
            }
            await new Promise((r) => setTimeout(r, 360));
            digits = '';
            renderDots(false, false);
            return;
          }
          renderDots(false, true);
          await new Promise((r) => setTimeout(r, 150));
          step = 1;
          digits = '';
          setError('');
          updateHeader();
          renderDots(false, false);
          return;
        }
        if (step === 1) {
          draftPin = entered;
          await new Promise((r) => setTimeout(r, 130));
          step = 2;
          digits = '';
          setError('');
          updateHeader();
          renderDots(false, false);
          return;
        }
        if (entered !== draftPin) {
          vibrate([30, 45, 30]);
          renderDots(true, false);
          setError('ПИН-коды не совпадают. Попробуйте ещё раз.');
          await new Promise((r) => setTimeout(r, 420));
          step = 1;
          draftPin = '';
          digits = '';
          updateHeader();
          renderDots(false, false);
          return;
        }
        await savePin(uid, entered);
        renderDots(false, true);
        await new Promise((r) => setTimeout(r, 180));
        onPinStateChanged?.();
        onToast?.('ПИН-код обновлён');
        finish({ ok: true, action: 'changed' });
        return;
      }

      if (mode === 'disable') {
        const res = await verifyPin(uid, entered);
        if (!res.ok) {
          vibrate([30, 45, 30]);
          renderDots(true, false);
          if (res.lockedUntil && res.lockedUntil > Date.now()) {
            startCooldownCountdown(res.lockedUntil);
          } else {
            setError('Неверный ПИН-код');
          }
          await new Promise((r) => setTimeout(r, 360));
          digits = '';
          renderDots(false, false);
          return;
        }
        clearPinForUser(uid, false);
        markPinPromptHandled(uid);
        renderDots(false, true);
        await new Promise((r) => setTimeout(r, 160));
        onPinStateChanged?.();
        onToast?.('Вход по ПИН-коду отключён');
        finish({ ok: true, action: 'disabled' });
      }
    } finally {
      busy = false;
    }
  }

  function pushDigit(d) {
    if (!mode || busy || digits.length >= PIN_LEN) return;
    const uid = getUserId?.() || '';
    const rec = getPinConfig(uid);
    if ((mode === 'unlock' || mode === 'disable' || (mode === 'change' && step === 0)) && rec?.lockoutUntil > Date.now()) {
      vibrate(20);
      return;
    }
    vibrate(10);
    digits += d;
    if (digits.length === 1 && !lockTimer) setError('');
    renderDots(false, false);
    if (digits.length === PIN_LEN) {
      handleCompletePin();
    }
  }

  function popDigit() {
    if (!mode || busy || digits.length === 0) return;
    vibrate(8);
    digits = digits.slice(0, -1);
    renderDots(false, false);
  }

  // Клавиатура на экране
  view.querySelectorAll('[data-pin-digit]').forEach((btn) => {
    btn.addEventListener('click', () => pushDigit(btn.dataset.pinDigit));
  });

  if (btnBack) btnBack.addEventListener('click', popDigit);

  if (btnClose) {
    btnClose.addEventListener('click', () => {
      if (mode === 'setup' || mode === 'change' || mode === 'disable') {
        finish({ ok: false, action: 'closed' });
      }
    });
  }

  if (btnLeft) {
    btnLeft.addEventListener('click', () => {
      if (!mode || busy) return;
      if (mode === 'setup_onboarding' && step === 0) {
        markPinPromptHandled(getUserId?.() || '');
        onPinStateChanged?.();
        finish({ ok: false, action: 'skipped' });
        return;
      }
      if ((mode === 'setup_onboarding' || mode === 'setup') && step === 1) {
        step = 0;
        draftPin = '';
        digits = '';
        setError('');
        updateHeader();
        renderDots(false, false);
        return;
      }
      if (mode === 'change' && step === 2) {
        step = 1;
        draftPin = '';
        digits = '';
        setError('');
        updateHeader();
        renderDots(false, false);
        return;
      }
      if (mode === 'unlock' || mode === 'disable' || (mode === 'change' && step === 0)) {
        if (resetModal) resetModal.classList.remove('hidden');
      }
    });
  }

  if (btnResetClose) {
    btnResetClose.addEventListener('click', () => resetModal?.classList.add('hidden'));
  }

  if (btnResetConfirm) {
    btnResetConfirm.addEventListener('click', async () => {
      const uid = getUserId?.() || '';
      clearPinForUser(uid, true);
      resetModal?.classList.add('hidden');
      finish({ ok: false, action: 'reset_logout' });
      await onForceLogout?.();
    });
  }

  // Поддержка физической клавиатуры (ПК / планшет)
  document.addEventListener('keydown', (ev) => {
    if (!mode || view.classList.contains('hidden')) return;
    if (resetModal && !resetModal.classList.contains('hidden')) {
      if (ev.key === 'Escape') resetModal.classList.add('hidden');
      return;
    }
    if (/^[0-9]$/.test(ev.key)) {
      ev.preventDefault();
      pushDigit(ev.key);
    } else if (ev.key === 'Backspace') {
      ev.preventDefault();
      popDigit();
    } else if (ev.key === 'Escape' && (mode === 'setup' || mode === 'change' || mode === 'disable')) {
      ev.preventDefault();
      finish({ ok: false, action: 'closed' });
    }
  });

  // Автоблокировка при сворачивании PWA
  document.addEventListener('visibilitychange', () => {
    const uid = getUserId?.() || '';
    const rec = getPinConfig(uid);
    if (!rec) return;
    if (document.hidden) {
      hiddenAt = Date.now();
      return;
    }
    if (!hiddenAt) return;
    const elapsedSec = (Date.now() - hiddenAt) / 1000;
    hiddenAt = 0;
    const limitSec = typeof rec.autoLockSec === 'number' ? rec.autoLockSec : 60;
    // -1 = «Только при запуске»
    if (limitSec >= 0 && elapsedSec >= limitSec && !mode) {
      const mainEl = document.getElementById('viewMain');
      const pairEl = document.getElementById('viewPair');
      const isSignedInView = (mainEl && !mainEl.classList.contains('hidden')) || (pairEl && !pairEl.classList.contains('hidden'));
      if (isSignedInView) {
        clearSessionUnlocked();
        openFlow('unlock');
      }
    }
  });

  // Обновляем метку разблокировки перед обновлением страницы (если экран НЕ заблокирован),
  // чтобы pull-to-refresh / F5 не просили ПИН заново, но F5 на экране замка его не обходил
  window.addEventListener('beforeunload', () => {
    const uid = getUserId?.() || '';
    if (!uid || mode || !hasPin(uid)) return;
    if (isSessionUnlocked(uid)) {
      markSessionUnlocked(uid);
    }
  });

  return {
    isActive: () => Boolean(mode && !view.classList.contains('hidden')),
    requireUnlock: () => openFlow('unlock'),
    promptOnboardingSetup: () => openFlow('setup_onboarding'),
    openSetup: () => openFlow('setup'),
    openChange: () => openFlow('change'),
    openDisable: () => openFlow('disable'),
    cancelIfOpen: () => { if (mode) finish({ ok: false, action: 'cancelled' }); },
  };
}
