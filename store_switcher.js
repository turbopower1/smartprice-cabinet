// Модуль мульти-магазинного режима «Все магазины» и хелперы переключателя в шапке.
// Консолидация выполняется на клиенте по уже загруженным снимкам (0 доп. нагрузки на 1С и Supabase).

import { applyOpexToPayload, calcOpexMonthTotal } from './opex_sheet.js?v=1.0.1';

export const ALL_STORES_ID = '__all__';

const PERIOD_ORDER = ['7d', '14d', '30d', '90d', '180d'];
const ERROR_COUNT_KEYS = [
  'selling_at_loss',
  'zero_cost',
  'price_anomaly',
  'negative_stock',
  'duplicate_barcode',
  'no_barcode',
  'zero_price',
];

function num(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function round1(v) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 10) / 10 : 0;
}

function round2(v) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

function inferBankKey(b) {
  const rawCode = String(b?.code || b?.key || '').trim().toLowerCase();
  const rawName = String(b?.name || b?.label || '').trim();
  const hay = `${rawCode} ${rawName}`.toLowerCase();
  if (rawCode && ['kaspi', 'halyk', 'cash', 'bcc', 'freedom', 'jusan', 'forte', 'bereke', 'eurasian', 'bonus', 'other'].includes(rawCode)) {
    return rawCode;
  }
  if (/kaspi|каспи/.test(hay)) return 'kaspi';
  if (/halyk|халык|народн/.test(hay)) return 'halyk';
  if (/\bbcc\b|бцк|центркредит|centercredit/.test(hay)) return 'bcc';
  if (/freedom|фридом/.test(hay)) return 'freedom';
  if (/jusan|жусан|alatau/.test(hay)) return 'jusan';
  if (/forte|форте/.test(hay)) return 'forte';
  if (/bereke|береке/.test(hay)) return 'bereke';
  if (/eurasian|евраз/.test(hay)) return 'eurasian';
  if (/бонус|bonus|сертиф/.test(hay)) return 'bonus';
  if ((!rawName && !b?.terminals_count) || (!/безнал|non[- ]?cash/.test(hay) && /(^|[^а-яё])нал(ич|\b)|cash/.test(hay))) {
    return 'cash';
  }
  return rawCode || 'other';
}

function getSharedPayload(st) {
  const snaps = st?.snapshots || {};
  if (snaps['30d']?.payload && (snaps['30d'].payload.errors || snaps['30d'].payload.stock)) {
    return snaps['30d'].payload;
  }
  for (const key of ['30d', '90d', '180d', '14d', '7d']) {
    const p = snaps[key]?.payload;
    if (p && (p.errors || p.stock)) return p;
  }
  for (const key of ['30d', '14d', '7d', '90d', '180d']) {
    if (snaps[key]?.payload) return snaps[key].payload;
  }
  return null;
}

export function getStoreQuickRevenue(store) {
  const snaps = store?.snapshots || {};
  for (const key of ['30d', '90d', '14d', '7d', '180d']) {
    const fin = snaps[key]?.payload?.finance;
    if (fin && fin.net_revenue !== undefined && fin.net_revenue !== null) {
      return num(fin.net_revenue, 0);
    }
  }
  return null;
}

export function getAllStoresMonthOpexTotal(stores) {
  let sum = 0;
  let configured = 0;
  for (const st of stores || []) {
    if (st?.opex_config && st.opex_config.updated_at) {
      configured++;
      sum += calcOpexMonthTotal(st.opex_config);
    }
  }
  return { sum, configured };
}

function mergeBanksList(banksLists) {
  const map = new Map();
  for (const list of banksLists) {
    if (!Array.isArray(list)) continue;
    for (const b of list) {
      const key = inferBankKey(b);
      const amt = Math.max(0, num(b?.amount ?? b?.sales, 0));
      const ref = Math.max(0, num(b?.refunds, 0));
      const terms = Math.max(0, Math.round(num(b?.terminals_count, 0)));
      const cur = map.get(key) || {
        code: key,
        name: String(b?.name || b?.label || '').trim(),
        color: String(b?.color || '').trim(),
        amount: 0,
        refunds: 0,
        terminals_count: 0,
        share_pct: 0,
      };
      cur.amount = round2(cur.amount + amt);
      cur.refunds = round2(cur.refunds + ref);
      cur.terminals_count += terms;
      if (!cur.name && b?.name) cur.name = String(b.name).trim();
      if (!cur.color && b?.color) cur.color = String(b.color).trim();
      map.set(key, cur);
    }
  }
  const out = Array.from(map.values()).sort((a, b) => b.amount - a.amount);
  const totalAmt = out.reduce((acc, b) => acc + b.amount, 0);
  for (const b of out) {
    b.share_pct = totalAmt > 0 ? round1((b.amount / totalAmt) * 100) : 0;
  }
  return out;
}

function mergeProductsList(prodLists, limit = 20) {
  const map = new Map();
  for (const list of prodLists) {
    if (!Array.isArray(list)) continue;
    for (const pr of list) {
      const name = String(pr?.name || '').trim();
      if (!name) continue;
      const key = name.toLowerCase();
      const cur = map.get(key) || {
        name,
        unit: String(pr?.unit || 'шт').trim() || 'шт',
        qty: 0,
        revenue: 0,
      };
      cur.qty = round2(cur.qty + num(pr?.qty, 0));
      cur.revenue = round2(cur.revenue + num(pr?.revenue, 0));
      map.set(key, cur);
    }
  }
  return Array.from(map.values())
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, limit);
}

function mergeDailySeries(entries) {
  const byDate = new Map();
  for (const { daily } of entries) {
    if (!Array.isArray(daily)) continue;
    for (const d of daily) {
      const dt = String(d?.date || '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dt)) continue;
      const cur = byDate.get(dt) || {
        date: dt,
        revenue: 0,
        gross: 0,
        discounts: 0,
        cogs: 0,
        _hasCogs: false,
        qty: 0,
        checks: 0,
      };
      cur.revenue = round2(cur.revenue + num(d.revenue, 0));
      cur.gross = round2(cur.gross + num(d.gross ?? d.revenue, 0));
      cur.discounts = round2(cur.discounts + num(d.discounts, 0));
      if (d.cogs !== null && d.cogs !== undefined && num(d.cogs, 0) > 0) {
        cur.cogs = round2(cur.cogs + num(d.cogs, 0));
        cur._hasCogs = true;
      }
      cur.qty = round2(cur.qty + num(d.qty, 0));
      cur.checks += Math.round(num(d.checks, 0));
      byDate.set(dt, cur);
    }
  }
  return Array.from(byDate.values())
    .sort((a, b) => a.date.localeCompare(b.date))
    .map(({ _hasCogs, cogs, ...rest }) => ({
      ...rest,
      cogs: _hasCogs ? cogs : null,
    }));
}

function mergeShiftsAcrossStores(stores, consolidatedDailyMap) {
  const byDate = new Map();

  for (const st of stores) {
    const storeName = String(st?.store_name || 'Магазин').trim();
    const snaps = st?.snapshots || {};
    const storeShifts = new Map();
    for (const key of ['30d', '180d', '90d', '14d', '7d']) {
      const sh = snaps[key]?.payload?.shifts;
      if (!sh) continue;
      if (Array.isArray(sh.items)) {
        for (const it of sh.items) {
          const dt = String(it?.shift_date || '').slice(0, 10);
          if (/^\d{4}-\d{2}-\d{2}$/.test(dt) && it.available && !storeShifts.has(dt)) {
            storeShifts.set(dt, it);
          }
        }
      }
      if (sh.latest && sh.latest.shift_date && sh.latest.available) {
        const dt = String(sh.latest.shift_date).slice(0, 10);
        if (/^\d{4}-\d{2}-\d{2}$/.test(dt) && !storeShifts.has(dt)) {
          storeShifts.set(dt, sh.latest);
        }
      }
    }

    for (const [dt, sh] of storeShifts.entries()) {
      const cur = byDate.get(dt) || {
        shift_date: dt,
        available: true,
        net_revenue: 0,
        checks_count: 0,
        cash_amount: 0,
        non_cash_amount: 0,
        _banksLists: [],
        _cashiers: [],
        _prodLists: [],
      };
      cur.net_revenue = round2(cur.net_revenue + num(sh.net_revenue, 0));
      cur.checks_count += Math.round(num(sh.checks_count, 0));

      let cashAmt = num(sh.cash_amount ?? sh.cash_sales, 0);
      let nonCashAmt = num(sh.non_cash_amount ?? sh.non_cash_sales, 0);
      const banks = Array.isArray(sh.banks) ? sh.banks : [];
      if (cashAmt === 0 && nonCashAmt === 0 && banks.length > 0) {
        for (const b of banks) {
          const amt = num(b?.amount ?? b?.sales, 0);
          if (inferBankKey(b) === 'cash') cashAmt += amt;
          else nonCashAmt += amt;
        }
      }
      cur.cash_amount = round2(cur.cash_amount + cashAmt);
      cur.non_cash_amount = round2(cur.non_cash_amount + nonCashAmt);
      if (banks.length) cur._banksLists.push(banks);

      if (Array.isArray(sh.cashiers)) {
        for (const c of sh.cashiers) {
          cur._cashiers.push({
            ...c,
            name: `${String(c?.name || 'Кассир').trim()} · ${storeName}`,
          });
        }
      }
      if (Array.isArray(sh.top_products)) {
        cur._prodLists.push(sh.top_products);
      }
      byDate.set(dt, cur);
    }
  }

  const items = Array.from(byDate.values())
    .sort((a, b) => b.shift_date.localeCompare(a.shift_date))
    .slice(0, 35)
    .map((cur) => {
      const banks = mergeBanksList(cur._banksLists);
      const totPay = cur.cash_amount + cur.non_cash_amount;
      const nonCashPct = totPay > 0 ? round1((cur.non_cash_amount / totPay) * 100) : 0;
      const avgCheck = cur.checks_count > 0 ? round2(cur.net_revenue / cur.checks_count) : 0;

      // Сравнение с днём 7 дней назад
      let prevWeekDeltaPct = null;
      const m = cur.shift_date.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (m) {
        const prevDt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) - 7)).toISOString().slice(0, 10);
        const prevShift = byDate.get(prevDt);
        const prevDay = consolidatedDailyMap.get(prevDt);
        const prevRev = prevShift ? prevShift.net_revenue : (prevDay ? prevDay.revenue : 0);
        if (prevRev > 0) {
          prevWeekDeltaPct = round1(((cur.net_revenue - prevRev) / prevRev) * 100);
        }
      }

      const cashiers = cur._cashiers.sort((a, b) => num(b.revenue, 0) - num(a.revenue, 0)).slice(0, 25);
      const topProducts = mergeProductsList(cur._prodLists, 20);

      return {
        shift_date: cur.shift_date,
        available: true,
        net_revenue: cur.net_revenue,
        checks_count: cur.checks_count,
        avg_check: avgCheck,
        cash_amount: cur.cash_amount,
        non_cash_amount: cur.non_cash_amount,
        non_cash_pct: nonCashPct,
        prev_week_delta_pct: prevWeekDeltaPct,
        banks,
        cashiers,
        top_products: topProducts,
      };
    });

  const history = items.map((it) => ({
    shift_date: it.shift_date,
    net_revenue: it.net_revenue,
    checks_count: it.checks_count,
  }));

  return {
    latest: items[0] || null,
    items,
    history,
  };
}

function mergeErrorsAndStock(stores, consolidated30dCogs) {
  let critCount = 0;
  let impCount = 0;
  let hygCount = 0;
  let critImpact = 0;
  const counts = {};
  for (const k of ERROR_COUNT_KEYS) counts[k] = 0;
  let healthWeightSum = 0;
  let healthWeightedVal = 0;
  const errItemsByType = new Map();

  let totalSku = 0;
  let stockBuyVal = 0;
  let stockRetailVal = 0;
  let deadCount = 0;
  let deadVal = 0;
  let slaPending = 0;
  let slaOverdue = 0;
  let tsdDocs = 0;
  let tsdLines = 0;
  let negStock = 0;
  let noBarcode = 0;
  let turnoverWeightSum = 0;
  let turnoverWeightedVal = 0;

  const warehouses = [];
  const lowHot = [];
  const deadTop = [];

  let errorSourceCount = 0;
  for (const st of stores) {
    const shared = getSharedPayload(st);
    if (shared && shared.errors && typeof shared.errors === 'object' && Object.keys(shared.errors).length > 0) {
      errorSourceCount += 1;
    }
  }

  for (const st of stores) {
    const storeName = String(st?.store_name || 'Магазин').trim();
    const shared = getSharedPayload(st);
    if (!shared) continue;

    const hasErrors = Boolean(shared.errors && typeof shared.errors === 'object' && Object.keys(shared.errors).length > 0);
    const e = hasErrors ? shared.errors : null;
    const s = shared.stock || {};

    // Errors (учитываем строго те магазины, у которых есть свой блок errors — без 3x дубля на одной базе 1С)
    if (e) {
      critCount += Math.round(num(e.critical_count, 0));
      impCount += Math.round(num(e.important_count, 0));
      hygCount += Math.round(num(e.hygiene_count, 0));
      critImpact = round2(critImpact + num(e.critical_impact_kzt, 0));
      if (e.counts && typeof e.counts === 'object') {
        for (const k of ERROR_COUNT_KEYS) {
          counts[k] += Math.round(num(e.counts[k], 0));
        }
      }
      if (e.health_score !== undefined && e.health_score !== null && Number.isFinite(Number(e.health_score))) {
        const w = Math.max(1, num(s.total_sku, 1));
        healthWeightSum += w;
        healthWeightedVal += num(e.health_score, 0) * w;
      }
      if (Array.isArray(e.top_items)) {
        for (const it of e.top_items) {
          const t = String(it?.type || 'other');
          if (!errItemsByType.has(t)) errItemsByType.set(t, []);
          errItemsByType.get(t).push({
            ...it,
            ...(errorSourceCount >= 2 ? { store_name: storeName } : {}),
          });
        }
      }
    }

    // Stock (по-магазинные показатели суммируем; общебазовые счётчики ТСД/SLA/Без ШК не дублируем по дочерним магазинам)
    const skuCnt = Math.round(num(s.total_sku, 0));
    const buyVal = num(s.stock_buy_value, 0);
    const retVal = num(s.total_stock_value ?? s.stock_retail_value, 0);
    totalSku += skuCnt;
    stockBuyVal = round2(stockBuyVal + buyVal);
    stockRetailVal = round2(stockRetailVal + retVal);
    deadCount += Math.round(num(s.dead_stock_count, 0));
    deadVal = round2(deadVal + num(s.dead_stock_total_value, 0));
    negStock += Math.round(num(s.negative_stock, 0));
    if (!s.base_wide_shared) {
      slaPending += Math.round(num(s.price_sla_pending, 0));
      slaOverdue += Math.round(num(s.price_sla_overdue, 0));
      tsdDocs += Math.round(num(s.tsd_docs, 0));
      tsdLines += Math.round(num(s.tsd_lines, 0));
      noBarcode += Math.round(num(s.no_barcode, 0));
    }

    if (num(s.turnover_days, 0) > 0) {
      const tw = Math.max(1, buyVal || retVal || 1);
      turnoverWeightSum += tw;
      turnoverWeightedVal += num(s.turnover_days, 0) * tw;
    }

    if (Array.isArray(s.warehouses_stock)) {
      for (const w of s.warehouses_stock) {
        const shopRaw = String(w?.shop_name || '').trim();
        const shopLabel = shopRaw && shopRaw.toLowerCase() !== storeName.toLowerCase()
          ? `${storeName} · ${shopRaw}`
          : storeName;
        warehouses.push({
          ...w,
          shop_name: shopLabel,
        });
      }
    }

    if (Array.isArray(s.low_stock_hot)) {
      for (const it of s.low_stock_hot) {
        lowHot.push({
          ...it,
          store_name: storeName,
        });
      }
    }

    if (Array.isArray(s.dead_stock_top)) {
      for (const it of s.dead_stock_top) {
        deadTop.push({
          ...it,
          store_name: storeName,
        });
      }
    }
  }

  // Собираем сбалансированный список top_items (до 15 самых важных по каждому типу ошибки)
  const mergedTopItems = [];
  for (const list of errItemsByType.values()) {
    list.sort((a, b) => num(b.impact_kzt, 0) - num(a.impact_kzt, 0));
    mergedTopItems.push(...list.slice(0, 15));
  }
  mergedTopItems.sort((a, b) => num(b.impact_kzt, 0) - num(a.impact_kzt, 0));

  const healthScore = healthWeightSum > 0 ? Math.round(healthWeightedVal / healthWeightSum) : 100;

  let turnoverDays = null;
  if (stockBuyVal > 0 && consolidated30dCogs > 0) {
    turnoverDays = round1(stockBuyVal / (consolidated30dCogs / 30));
  } else if (turnoverWeightSum > 0) {
    turnoverDays = round1(turnoverWeightedVal / turnoverWeightSum);
  }

  warehouses.sort((a, b) => num(b.retail_value, 0) - num(a.retail_value, 0));

  lowHot.sort((a, b) => {
    const aNeg = num(a.stock, 0) <= 0 ? 0 : 1;
    const bNeg = num(b.stock, 0) <= 0 ? 0 : 1;
    if (aNeg !== bNeg) return aNeg - bNeg;
    const aDays = Number.isFinite(Number(a.days_left)) ? Number(a.days_left) : 9999;
    const bDays = Number.isFinite(Number(b.days_left)) ? Number(b.days_left) : 9999;
    return aDays - bDays;
  });

  deadTop.sort((a, b) => num(b.frozen_value, 0) - num(a.frozen_value, 0));

  return {
    errors: {
      health_score: healthScore,
      critical_count: critCount,
      important_count: impCount,
      hygiene_count: hygCount,
      critical_impact_kzt: critImpact,
      counts,
      top_items: mergedTopItems,
    },
    stock: {
      total_sku: totalSku,
      turnover_days: turnoverDays,
      stock_buy_value: stockBuyVal,
      total_stock_value: stockRetailVal,
      stock_retail_value: stockRetailVal,
      dead_stock_count: deadCount,
      dead_stock_total_value: deadVal,
      price_sla_pending: slaPending,
      price_sla_overdue: slaOverdue,
      tsd_docs: tsdDocs,
      tsd_lines: tsdLines,
      negative_stock: negStock,
      no_barcode: noBarcode,
      warehouses_stock: warehouses,
      low_stock_hot: lowHot.slice(0, 20),
      dead_stock_top: deadTop.slice(0, 20),
    },
  };
}

export function buildAllStoresVirtualStore(stores) {
  const list = Array.isArray(stores) ? stores : [];
  if (list.length === 0) return null;

  const canViewProfit = list.every((s) => Boolean(s.can_view_profit));
  const ultraActive = list.every((s) => Boolean(s.ultra_active));
  const hasOwner = list.some((s) => s.role === 'owner');
  const latestSync = list
    .map((s) => s.last_sync_at || '')
    .filter(Boolean)
    .sort((a, b) => String(b).localeCompare(String(a)))[0] || '';

  const snapshots = {};
  let consolidated30dCogs = 0;

  for (const pKey of PERIOD_ORDER) {
    const contributors = [];
    for (const st of list) {
      const wrap = st?.snapshots?.[pKey];
      if (!wrap || !wrap.payload) continue;
      // Применяем OPEX конкретного магазина ДО суммирования, чтобы чистая прибыль была точной
      const effectivePayload = applyOpexToPayload(wrap.payload, st);
      contributors.push({ store: st, wrap, payload: effectivePayload });
    }
    if (contributors.length === 0) continue;

    let anyProfitHidden = !canViewProfit;
    let netRev = 0;
    let grossRev = 0;
    let discounts = 0;
    let refunds = 0;
    let checks = 0;
    let cashSales = 0;
    let nonCashSales = 0;

    let cogs = 0;
    let grossProfit = 0;
    let losses = 0;
    let acquiring = 0;
    let opexTotal = 0;
    let opexMonth = 0;
    let netProfit = 0;
    let opexPrivateAny = false;

    let purchased = 0;
    let soldCost = 0;

    const banksLists = [];
    const dailyEntries = [];
    const catMap = new Map();
    const cashiers = [];
    const storesComp = [];
    let periodDays = Number(pKey.replace(/\D/g, '')) || 30;
    let latestGen = '';

    for (const { store: st, wrap, payload } of contributors) {
      const f = payload.finance || {};
      const storeName = String(st.store_name || 'Магазин').trim();
      if (payload.meta?.days) periodDays = Number(payload.meta.days) || periodDays;
      if (wrap.generated_at && wrap.generated_at > latestGen) latestGen = wrap.generated_at;

      if (f.profit_hidden) anyProfitHidden = true;

      const sNetRev = num(f.net_revenue, 0);
      const sChecks = Math.round(num(f.checks_count, 0));
      netRev = round2(netRev + sNetRev);
      grossRev = round2(grossRev + num(f.gross_revenue ?? f.net_revenue, 0));
      discounts = round2(discounts + num(f.discounts, 0));
      refunds = round2(refunds + num(f.refunds, 0));
      checks += sChecks;

      // Разбивка нал/безнал (с фолбэком по банкам, если явные поля не заполнены)
      let sCash = num(f.cash_sales, 0);
      let sNonCash = num(f.non_cash_sales, 0);
      const sBanks = Array.isArray(f.banks) ? f.banks : [];
      if (sCash === 0 && sNonCash === 0 && sBanks.length > 0) {
        for (const b of sBanks) {
          const amt = Math.max(0, num(b?.amount ?? b?.sales, 0));
          if (inferBankKey(b) === 'cash') sCash += amt;
          else sNonCash += amt;
        }
      }
      cashSales = round2(cashSales + sCash);
      nonCashSales = round2(nonCashSales + sNonCash);

      if (!anyProfitHidden) {
        cogs = round2(cogs + num(f.cost_of_goods, 0));
        grossProfit = round2(grossProfit + num(f.gross_profit, 0));
        losses = round2(losses + num(f.losses_total, 0));
        acquiring = round2(acquiring + num(f.acquiring_commission, 0));
        opexTotal = round2(opexTotal + num(f.opex_total, 0));
        opexMonth = round2(opexMonth + num(f.opex_month_total, 0));
        netProfit = round2(netProfit + num(f.net_profit, 0));
        if (f.opex_private) opexPrivateAny = true;
      }

      if (f.buy_sell) {
        purchased = round2(purchased + num(f.buy_sell.purchased, 0));
        soldCost = round2(soldCost + num(f.buy_sell.sold_cost, 0));
      }

      if (sBanks.length) banksLists.push(sBanks);
      if (Array.isArray(f.daily)) dailyEntries.push({ daily: f.daily });

      if (Array.isArray(f.categories)) {
        for (const c of f.categories) {
          const name = String(c?.name || '').trim();
          if (!name) continue;
          const key = name.toLowerCase();
          const cur = catMap.get(key) || {
            name,
            revenue: 0,
            profit: 0,
            _hasProfit: false,
            _prodLists: [],
          };
          cur.revenue = round2(cur.revenue + num(c.revenue, 0));
          if (!anyProfitHidden && c.profit !== null && c.profit !== undefined && Number.isFinite(Number(c.profit))) {
            cur.profit = round2(cur.profit + num(c.profit, 0));
            cur._hasProfit = true;
          }
          if (Array.isArray(c.top_products) && c.top_products.length) {
            cur._prodLists.push(c.top_products);
          }
          catMap.set(key, cur);
        }
      }

      if (Array.isArray(f.cashiers)) {
        for (const c of f.cashiers) {
          cashiers.push({
            ...c,
            name: `${String(c?.name || 'Кассир').trim()} · ${storeName}`,
          });
        }
      }

      const sharedStock = getSharedPayload(st)?.stock || {};
      storesComp.push({
        store_id: st.store_id,
        name: storeName,
        revenue: sNetRev,
        checks_count: sChecks,
        buy_value: num(sharedStock.stock_buy_value, 0),
        retail_value: num(sharedStock.total_stock_value ?? sharedStock.stock_retail_value, 0),
        net_profit: !anyProfitHidden ? num(f.net_profit, 0) : null,
      });
    }

    const mergedBanks = mergeBanksList(banksLists);
    const mergedDaily = mergeDailySeries(dailyEntries);

    const avgCheck = checks > 0 ? round2(netRev / checks) : 0;
    const grossSumForDisc = netRev + discounts;
    const discPct = grossSumForDisc > 0 ? round1((discounts / grossSumForDisc) * 100) : 0;
    const payTotal = cashSales + nonCashSales;
    const nonCashPct = payTotal > 0 ? round1((nonCashSales / payTotal) * 100) : 0;

    const grossMarginPct = !anyProfitHidden && netRev > 0 ? round1((grossProfit / netRev) * 100) : null;
    const netMarginPct = !anyProfitHidden && netRev > 0 ? round1((netProfit / netRev) * 100) : null;

    if (pKey === '30d' && !anyProfitHidden && cogs > 0) {
      consolidated30dCogs = cogs;
    }

    const bvsRatio = soldCost > 0 ? purchased / soldCost : (purchased > 0 ? 2 : 1);
    const bvsStatus = bvsRatio > 1.15 ? 'overstock' : (bvsRatio < 0.85 ? 'destock' : 'balanced');

    const categories = Array.from(catMap.values())
      .map((c) => {
        const prof = !anyProfitHidden && c._hasProfit ? c.profit : null;
        const mPct = prof !== null && c.revenue > 0 ? round1((prof / c.revenue) * 100) : null;
        return {
          name: c.name,
          revenue: c.revenue,
          profit: prof,
          margin_pct: mPct,
          top_products: mergeProductsList(c._prodLists, 10),
        };
      })
      .sort((a, b) => {
        if (!anyProfitHidden && a.profit !== null && b.profit !== null) {
          return b.profit - a.profit;
        }
        return b.revenue - a.revenue;
      })
      .slice(0, 25);

    cashiers.sort((a, b) => num(b.revenue, 0) - num(a.revenue, 0));
    storesComp.sort((a, b) => num(b.revenue, 0) - num(a.revenue, 0));

    snapshots[pKey] = {
      hash: `all:${pKey}:${latestGen}`,
      generated_at: latestGen || latestSync,
      updated_at: latestGen || latestSync,
      payload: {
        meta: {
          days: periodDays,
          store_name: 'Все магазины',
          stores_count: list.length,
        },
        finance: {
          profit_hidden: anyProfitHidden,
          net_revenue: netRev,
          gross_revenue: grossRev,
          discounts,
          refunds,
          checks_count: checks,
          avg_check: avgCheck,
          discount_pct: discPct,
          cash_sales: cashSales,
          non_cash_sales: nonCashSales,
          non_cash_pct: nonCashPct,
          cost_of_goods: anyProfitHidden ? null : cogs,
          gross_profit: anyProfitHidden ? null : grossProfit,
          gross_margin_pct: grossMarginPct,
          losses_total: anyProfitHidden ? null : losses,
          acquiring_commission: anyProfitHidden ? null : acquiring,
          opex_total: anyProfitHidden ? null : opexTotal,
          opex_month_total: anyProfitHidden ? null : opexMonth,
          net_profit: anyProfitHidden ? null : netProfit,
          net_margin_pct: netMarginPct,
          opex_private: opexPrivateAny,
          daily: mergedDaily,
          banks: mergedBanks,
          buy_sell: {
            purchased,
            sold_cost: soldCost,
            status: bvsStatus,
          },
          categories,
          cashiers: cashiers.slice(0, 25),
          stores_comparison: storesComp,
        },
      },
    };
  }

  // Прикрепляем консолидированные shifts, errors и stock к основному снимку (30d или первый доступный)
  const primaryPeriod = snapshots['30d'] ? '30d' : Object.keys(snapshots)[0];
  if (primaryPeriod && snapshots[primaryPeriod]?.payload) {
    const dailyMap = new Map();
    for (const k of ['180d', '90d', '30d', '14d', '7d']) {
      const arr = snapshots[k]?.payload?.finance?.daily;
      if (!Array.isArray(arr)) continue;
      for (const d of arr) dailyMap.set(d.date, d);
    }
    const { errors, stock } = mergeErrorsAndStock(list, consolidated30dCogs);
    const shifts = mergeShiftsAcrossStores(list, dailyMap);
    snapshots[primaryPeriod].payload.errors = errors;
    snapshots[primaryPeriod].payload.stock = stock;
    snapshots[primaryPeriod].payload.shifts = shifts;
  }

  return {
    is_all_stores: true,
    store_id: ALL_STORES_ID,
    hub_id: list[0]?.hub_id || '',
    store_name: 'Все магазины',
    stores_count: list.length,
    role: hasOwner ? 'owner' : (list[0]?.role || 'manager'),
    can_view_profit: canViewProfit,
    ultra_active: ultraActive,
    last_sync_at: latestSync,
    // opex_config намеренно null: OPEX каждого магазина уже учтён до суммирования!
    opex_config: null,
    snapshots,
  };
}
