// Модуль управления постоянными расходами (OPEX) в Мобильном кабинете директора:
// - Локальный мгновенный пересчёт воронки прибыли по всем периодам (7d..180d)
// - Приватный режим (только в Кабинете) или двусторонняя синхронизация с SmartPrice HUB
// - Сохранение строго владельцем через Edge Function director-access (action: 'save_opex')

export const DEFAULT_OPEX = {
  rent: 0,
  payroll: 0,
  utilities: 0,
  taxes: 0,
  other: 0,
  default_acquiring_pct: 0,
  target_margin_pct: 25,
  net_writeoffs_with_postings: false,
  sync_to_hub: false,
  updated_at: '',
  updated_by: '',
};

function round2(v) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

function round1(v) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 10) / 10 : 0;
}

function num(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

export function normalizeOpex(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    rent: Math.max(0, Math.round(num(src.rent, 0))),
    payroll: Math.max(0, Math.round(num(src.payroll, 0))),
    utilities: Math.max(0, Math.round(num(src.utilities, 0))),
    taxes: Math.max(0, Math.round(num(src.taxes, 0))),
    other: Math.max(0, Math.round(num(src.other, 0))),
    default_acquiring_pct: Math.max(0, Math.min(15, round2(num(src.default_acquiring_pct, 0)))),
    target_margin_pct: Math.max(5, Math.min(90, round2(num(src.target_margin_pct, 25)))),
    net_writeoffs_with_postings: Boolean(src.net_writeoffs_with_postings),
    sync_to_hub: Boolean(src.sync_to_hub),
    updated_at: typeof src.updated_at === 'string' ? src.updated_at : '',
    updated_by: typeof src.updated_by === 'string' ? src.updated_by : '',
  };
}

export function calcOpexMonthTotal(cfg) {
  const c = normalizeOpex(cfg);
  return c.rent + c.payroll + c.utilities + c.taxes + c.other;
}

export function computeFinanceWithOpex(fin, periodDays, opexRaw) {
  if (!fin || typeof fin !== 'object' || fin.profit_hidden) return fin;
  if (!opexRaw || typeof opexRaw !== 'object' || !opexRaw.updated_at) return fin;

  const opex = normalizeOpex(opexRaw);
  const days = Math.max(1, Math.min(366, Number(periodDays) || 30));
  const netRev = num(fin.net_revenue, 0);
  const grossProfit = fin.gross_profit !== null && fin.gross_profit !== undefined ? num(fin.gross_profit, 0) : null;

  // 1. Постоянные расходы пропорционально длине периода
  const monthTotal = calcOpexMonthTotal(opex);
  const opexPeriod = round2(monthTotal * (days / 30));

  // 2. Потери (списания с опциональным зачётом оприходований)
  let lossesTotal = Math.max(0, num(fin.losses_total, 0));
  if (fin.writeoffs_sum !== undefined && fin.writeoffs_sum !== null) {
    const wSum = Math.max(0, num(fin.writeoffs_sum, 0));
    const pSum = Math.max(0, num(fin.postings_sum, 0));
    lossesTotal = opex.net_writeoffs_with_postings ? round2(Math.max(0, wSum - pSum)) : round2(wSum);
  }

  // 3. Эквайринг (приоритет реальной комиссии 1С; если 0 — расчёт по ставке %)
  const hasRealCommField = fin.real_acquiring_commission !== undefined && fin.real_acquiring_commission !== null;
  const realComm = hasRealCommField ? Math.max(0, num(fin.real_acquiring_commission, 0)) : 0;
  let acquiring = hasRealCommField ? realComm : Math.max(0, num(fin.acquiring_commission, 0));

  if (realComm <= 0) {
    if (opex.default_acquiring_pct > 0) {
      const banks = Array.isArray(fin.banks) ? fin.banks : [];
      let nonCashNet = 0;
      if (banks.length > 0) {
        for (const b of banks) {
          const code = String(b?.code || '').toLowerCase();
          const name = String(b?.name || '').toLowerCase();
          const isCash = code === 'cash' || /(^|[^а-яё])нал(ич|\b)|cash/.test(name);
          if (!isCash) nonCashNet += Math.max(0, num(b?.amount, 0) - num(b?.refunds, 0));
        }
      } else {
        nonCashNet = Math.max(0, num(fin.non_cash_sales, 0));
      }
      acquiring = round2(nonCashNet * (opex.default_acquiring_pct / 100));
    } else if (hasRealCommField) {
      acquiring = 0;
    }
  }

  const netProfit = grossProfit !== null
    ? round2(grossProfit - lossesTotal - acquiring - opexPeriod)
    : null;
  const netMarginPct = (netProfit !== null && netRev > 0)
    ? round1((netProfit / netRev) * 100)
    : null;

  return {
    ...fin,
    losses_total: lossesTotal,
    acquiring_commission: acquiring,
    opex_total: opexPeriod,
    opex_month_total: monthTotal,
    net_profit: netProfit,
    net_margin_pct: netMarginPct,
    opex_private: opex.updated_by === 'cabinet' && !opex.sync_to_hub,
  };
}

export function applyOpexToPayload(payload, store) {
  if (!payload || typeof payload !== 'object') return payload;
  if (!store || !store.can_view_profit || !store.opex_config || !store.opex_config.updated_at) {
    return payload;
  }
  const days = payload.meta?.days || 30;
  return {
    ...payload,
    finance: computeFinanceWithOpex(payload.finance, days, store.opex_config),
  };
}

export function formatOpexSettingsSummary(store, fmtShortMoney) {
  if (store?.is_all_stores) {
    return 'Выберите магазин в шапке для настройки';
  }
  const cfg = store?.opex_config;
  if (!cfg || !cfg.updated_at) {
    return 'Указать аренду, ФОТ и налоги';
  }
  const monthTotal = calcOpexMonthTotal(cfg);
  const mode = cfg.sync_to_hub ? 'Синхр. с Хабом' : 'Только в кабинете';
  if (monthTotal <= 0 && Number(cfg.default_acquiring_pct || 0) <= 0) {
    return `0 ₸/мес · ${mode}`;
  }
  const parts = [];
  if (monthTotal > 0) parts.push(`${fmtShortMoney(monthTotal)}/мес`);
  if (Number(cfg.default_acquiring_pct || 0) > 0) parts.push(`экв. ${cfg.default_acquiring_pct}%`);
  parts.push(mode);
  return parts.join(' · ');
}

const SVG_LOCK_MINI =
  '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="18" height="11" x="3" y="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>';

const SVG_SYNC_MINI =
  '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/></svg>';

export function createOpexSheetController({
  callEdge,
  getActiveStore,
  getActiveRawPayload,
  onSaved,
  onRequireSingleStore,
  showToast,
  setNotice,
  fmtMoney,
  fmtPct,
}) {
  const $ = (id) => document.getElementById(id);

  function parseMoneyInput(el) {
    if (!el) return 0;
    const raw = String(el.value || '').replace(/[^\d]/g, '');
    const n = Number(raw);
    return Number.isFinite(n) ? Math.max(0, Math.min(500_000_000, n)) : 0;
  }

  function parseFloatInput(el, def, min, max) {
    if (!el) return def;
    const raw = String(el.value || '').replace(',', '.').replace(/[^0-9.]/g, '');
    if (raw === '') return def;
    const n = Number(raw);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : def;
  }

  function formatSpacedInt(n) {
    const v = Math.max(0, Math.round(Number(n) || 0));
    return v > 0 ? v.toLocaleString('ru-RU') : '';
  }

  function readDraftFromForm() {
    return {
      rent: parseMoneyInput($('opexRentInp')),
      payroll: parseMoneyInput($('opexPayrollInp')),
      utilities: parseMoneyInput($('opexUtilitiesInp')),
      taxes: parseMoneyInput($('opexTaxesInp')),
      other: parseMoneyInput($('opexOtherInp')),
      default_acquiring_pct: parseFloatInput($('opexAcqPctInp'), 0, 0, 15),
      target_margin_pct: parseFloatInput($('opexTargetMarginInp'), 25, 5, 90),
      net_writeoffs_with_postings: Boolean($('opexNetWriteoffsInp')?.checked),
      sync_to_hub: Boolean($('opexSyncToHubInp')?.checked),
      updated_at: new Date().toISOString(),
      updated_by: 'cabinet',
    };
  }

  function updatePrivacyBanner(syncOn) {
    const box = $('opexPrivacyHint');
    if (!box) return;
    box.className = 'opex-mode-note ' + (syncOn ? 'is-sync' : 'is-private');
    box.innerHTML = syncOn
      ? `${SVG_SYNC_MINI}<span><strong>Двусторонний обмен:</strong> расходы синхронизируются со SmartPrice HUB на ПК 1С при ближайшем обмене.</span>`
      : `${SVG_LOCK_MINI}<span><strong>Приватный режим:</strong> расходы хранятся и считаются только в личном Кабинете директора и не видны на ПК магазина.</span>`;
  }

  function updateLivePreview() {
    const draft = readDraftFromForm();
    const monthTotal = calcOpexMonthTotal(draft);
    const rawPayload = getActiveRawPayload();
    const days = rawPayload?.meta?.days || 30;
    const opexPeriod = round2(monthTotal * (days / 30));

    const monthEl = $('opexPreviewMonth');
    const periodLblEl = $('opexPreviewPeriodLbl');
    const periodValEl = $('opexPreviewPeriod');
    const netEl = $('opexPreviewNetProfit');
    const marginEl = $('opexPreviewNetMargin');

    if (monthEl) monthEl.textContent = fmtMoney(monthTotal);
    if (periodLblEl) periodLblEl.textContent = `За ${days} дн.`;
    if (periodValEl) periodValEl.textContent = fmtMoney(opexPeriod);

    if (rawPayload?.finance && !rawPayload.finance.profit_hidden) {
      const sim = computeFinanceWithOpex(rawPayload.finance, days, draft);
      if (netEl) {
        netEl.textContent = sim.net_profit !== null ? fmtMoney(sim.net_profit) : '—';
        netEl.className = 'opex-prev-val ' + (sim.net_profit !== null ? (sim.net_profit >= 0 ? 'pos' : 'neg') : '');
      }
      if (marginEl) {
        marginEl.textContent = sim.net_margin_pct !== null ? `Рентаб. ${fmtPct(sim.net_margin_pct)}` : 'После всех затрат';
      }
    } else {
      if (netEl) { netEl.textContent = '—'; netEl.className = 'opex-prev-val'; }
      if (marginEl) marginEl.textContent = 'Нет среза продаж';
    }

    updatePrivacyBanner(draft.sync_to_hub);
  }

  function open() {
    const st = getActiveStore();
    if (!st) return;
    if (st.is_all_stores) {
      showToast('Выберите конкретный магазин в шапке для настройки расходов');
      if (typeof onRequireSingleStore === 'function') onRequireSingleStore();
      return;
    }
    if (st.role !== 'owner') {
      showToast('Редактировать расходы может только владелец магазина');
      return;
    }
    if (String(st.store_id || '').startsWith('pending:')) {
      showToast('Дождитесь первого снимка из SmartPrice HUB');
      return;
    }

    setNotice('opexModalNotice', '', false);
    const cfg = normalizeOpex(st.opex_config);

    const storeLbl = $('opexModalStoreName');
    if (storeLbl) storeLbl.textContent = st.store_name || 'Магазин';

    if ($('opexRentInp')) $('opexRentInp').value = formatSpacedInt(cfg.rent);
    if ($('opexPayrollInp')) $('opexPayrollInp').value = formatSpacedInt(cfg.payroll);
    if ($('opexUtilitiesInp')) $('opexUtilitiesInp').value = formatSpacedInt(cfg.utilities);
    if ($('opexTaxesInp')) $('opexTaxesInp').value = formatSpacedInt(cfg.taxes);
    if ($('opexOtherInp')) $('opexOtherInp').value = formatSpacedInt(cfg.other);
    if ($('opexAcqPctInp')) $('opexAcqPctInp').value = cfg.default_acquiring_pct > 0 ? String(cfg.default_acquiring_pct) : '';
    if ($('opexTargetMarginInp')) $('opexTargetMarginInp').value = String(cfg.target_margin_pct || 25);
    if ($('opexNetWriteoffsInp')) $('opexNetWriteoffsInp').checked = Boolean(cfg.net_writeoffs_with_postings);
    // Приватный режим по умолчанию для новых настроек; если ранее уже синхронизировалось — сохраняем выбор
    if ($('opexSyncToHubInp')) $('opexSyncToHubInp').checked = Boolean(st.opex_config?.updated_at ? cfg.sync_to_hub : false);

    updateLivePreview();
    $('modalOpex')?.classList.remove('hidden');
  }

  function close() {
    $('modalOpex')?.classList.add('hidden');
  }

  function bind() {
    $('btnCloseOpex')?.addEventListener('click', close);
    $('modalOpex')?.addEventListener('click', (e) => {
      if (e.target === $('modalOpex')) close();
    });

    const moneyIds = ['opexRentInp', 'opexPayrollInp', 'opexUtilitiesInp', 'opexTaxesInp', 'opexOtherInp'];
    for (const id of moneyIds) {
      const el = $(id);
      if (!el) continue;
      el.addEventListener('input', () => {
        const digits = String(el.value || '').replace(/[^\d]/g, '').slice(0, 9);
        const formatted = digits ? Number(digits).toLocaleString('ru-RU') : '';
        el.value = formatted;
        updateLivePreview();
      });
    }

    for (const id of ['opexAcqPctInp', 'opexTargetMarginInp', 'opexNetWriteoffsInp', 'opexSyncToHubInp']) {
      const el = $(id);
      if (!el) continue;
      el.addEventListener('input', updateLivePreview);
      el.addEventListener('change', updateLivePreview);
    }

    $('formOpexSettings')?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const st = getActiveStore();
      if (!st || st.role !== 'owner') return;
      setNotice('opexModalNotice', '', false);
      const btn = $('btnSaveOpex');
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Сохраняю...';
      }
      try {
        const draft = readDraftFromForm();
        const res = await callEdge('director-access', {
          action: 'save_opex',
          hub_id: st.hub_id,
          store_id: st.store_id,
          opex_config: draft,
        }, true);
        st.opex_config = res.opex_config || draft;
        close();
        if (typeof onSaved === 'function') onSaved(st);
        showToast('Расходы сохранены · прибыль пересчитана');
      } catch (err) {
        setNotice('opexModalNotice', err?.message || 'Не удалось сохранить расходы.', true);
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.textContent = 'Сохранить и пересчитать';
        }
      }
    });
  }

  return { open, close, bind, updateLivePreview };
}
