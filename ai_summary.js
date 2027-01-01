// Модуль вкладки «Сводка» (Executive Brief) и BYOK AI-аналитика для Мобильного кабинета.
// Ключ API хранится строго локально на телефоне директора и никогда не сохраняется на сервере.

export const AI_PROVIDERS = {
  gemini: {
    id: 'gemini',
    name: 'Google Gemini',
    shortName: 'Gemini',
    freeBadge: 'Бесплатно',
    defaultModel: 'gemini-3.5-flash-lite',
    models: [
      { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite (быстрая, бесплатно)' },
      { id: 'gemini-3.6-flash', label: 'Gemini 3.6 Flash (умнее)' },
      { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash (стабильная)' },
      { id: 'gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash-Lite (лёгкая)' },
    ],
    keyUrl: 'https://aistudio.google.com/apikey',
    keyUrlLabel: 'Получить бесплатный ключ в Google AI Studio',
    placeholder: 'AIzaSy...',
  },
  groq: {
    id: 'groq',
    name: 'Groq',
    shortName: 'Groq',
    freeBadge: 'Бесплатно',
    defaultModel: 'llama-3.3-70b-versatile',
    models: [
      { id: 'llama-3.3-70b-versatile', label: 'Llama 3.3 70B (мощная, бесплатно)' },
      { id: 'qwen/qwen3-32b', label: 'Qwen 3 32B (отличный русский)' },
      { id: 'llama-3.1-8b-instant', label: 'Llama 3.1 8B (мгновенная)' },
    ],
    keyUrl: 'https://console.groq.com/keys',
    keyUrlLabel: 'Получить бесплатный ключ в Groq Console',
    placeholder: 'gsk_...',
  },
  deepseek: {
    id: 'deepseek',
    name: 'DeepSeek',
    shortName: 'DeepSeek',
    freeBadge: '',
    defaultModel: 'deepseek-chat',
    models: [
      { id: 'deepseek-chat', label: 'DeepSeek V3 (быстрая и точная)' },
      { id: 'deepseek-reasoner', label: 'DeepSeek R1 (глубокий анализ)' },
    ],
    keyUrl: 'https://platform.deepseek.com/api_keys',
    keyUrlLabel: 'Открыть DeepSeek Platform',
    placeholder: 'sk-...',
  },
  openrouter: {
    id: 'openrouter',
    name: 'OpenRouter',
    shortName: 'OpenRouter',
    freeBadge: 'Есть :free',
    defaultModel: 'google/gemini-2.5-flash',
    models: [
      { id: 'google/gemini-2.5-flash', label: 'Google Gemini 2.5 Flash' },
      { id: 'meta-llama/llama-3.3-70b-instruct:free', label: 'Llama 3.3 70B (:free)' },
      { id: 'qwen/qwen3-32b:free', label: 'Qwen 3 32B (:free)' },
      { id: 'deepseek/deepseek-chat', label: 'DeepSeek V3' },
      { id: 'openai/gpt-4o-mini', label: 'OpenAI GPT-4o mini' },
    ],
    keyUrl: 'https://openrouter.ai/keys',
    keyUrlLabel: 'Открыть OpenRouter Keys',
    placeholder: 'sk-or-v1-...',
  },
  openai: {
    id: 'openai',
    name: 'OpenAI (ChatGPT)',
    shortName: 'OpenAI',
    freeBadge: '',
    defaultModel: 'gpt-4o-mini',
    models: [
      { id: 'gpt-4o-mini', label: 'GPT-4o mini (быстрая)' },
      { id: 'gpt-4.1-mini', label: 'GPT-4.1 mini (точная)' },
      { id: 'gpt-4.1', label: 'GPT-4.1 (флагман)' },
    ],
    keyUrl: 'https://platform.openai.com/api-keys',
    keyUrlLabel: 'Открыть OpenAI Platform',
    placeholder: 'sk-proj-...',
  },
};

export const AI_QUICK_PROMPTS = [
  { id: 'urgent', label: 'Что срочно исправить?', prompt: 'Проанализируй риски, ошибки 1С, минусы и просрочки. Назови 3–5 самых срочных проблем и в каком порядке их решать.' },
  { id: 'margin', label: 'Как поднять маржу?', prompt: 'Разбери прибыль и маржинальность по категориям. Где мы недозарабатываем и какие конкретные шаги помогут поднять чистую прибыль?' },
  { id: 'stock', label: 'Закуп и остатки', prompt: 'Оцени баланс закупок и продаж, оборачиваемость склада, неликвиды и заканчивающиеся хиты. Что нужно срочно заказать, а что распродать?' },
  { id: 'week', label: 'План на неделю', prompt: 'Составь короткий практический план для управляющего магазином на ближайшую неделю на основе текущих цифр.' },
];

function aiStorageKey(userId) {
  return `sp_dir_ai_cfg_v1_${userId || 'anon'}`;
}

export function loadAiConfig(userId) {
  if (!userId) return null;
  try {
    const raw = localStorage.getItem(aiStorageKey(userId));
    if (!raw) return null;
    const obj = JSON.parse(raw);
    if (!obj || typeof obj !== 'object' || !obj.apiKey || !AI_PROVIDERS[obj.provider]) return null;
    const prov = AI_PROVIDERS[obj.provider];
    return {
      provider: prov.id,
      model: String(obj.model || prov.defaultModel),
      apiKey: String(obj.apiKey).trim(),
    };
  } catch {
    return null;
  }
}

export function saveAiConfig(userId, cfg) {
  if (!userId) return;
  try {
    localStorage.setItem(aiStorageKey(userId), JSON.stringify({
      provider: cfg.provider,
      model: cfg.model,
      apiKey: String(cfg.apiKey || '').trim(),
      savedAt: Date.now(),
    }));
  } catch {
    // ignore quota errors
  }
}

export function clearAiConfig(userId) {
  if (!userId) return;
  try {
    localStorage.removeItem(aiStorageKey(userId));
  } catch {
    // ignore
  }
}

function escHtml(v) {
  return String(v == null ? '' : v)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderSafeAiMarkdown(md) {
  const lines = String(md || '').replace(/\r\n/g, '\n').split('\n');
  const out = [];
  let inList = false;

  const formatInline = (text) =>
    escHtml(text)
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/`([^`]+)`/g, '<code class="ai-md-code">$1</code>');

  const closeList = () => {
    if (inList) {
      out.push('</ul>');
      inList = false;
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      closeList();
      continue;
    }
    if (/^#{1,4}\s+/.test(line)) {
      closeList();
      out.push(`<div class="ai-md-h">${formatInline(line.replace(/^#{1,4}\s+/, ''))}</div>`);
      continue;
    }
    if (/^([-*•]|\d+[.)])\s+/.test(line)) {
      if (!inList) {
        out.push('<ul class="ai-md-list">');
        inList = true;
      }
      out.push(`<li>${formatInline(line.replace(/^([-*•]|\d+[.)])\s+/, ''))}</li>`);
      continue;
    }
    closeList();
    out.push(`<p class="ai-md-p">${formatInline(line)}</p>`);
  }
  closeList();
  return out.join('');
}

export function buildStoreAiContext(p, shared, st, helpers) {
  const { fmtMoney, fmtShortMoney, fmtPct, fmtInt, fmtQty } = helpers;
  const f = p?.finance || {};
  const src = shared || p || {};
  const e = src.errors || p?.errors || {};
  const s = src.stock || p?.stock || {};
  const profitHidden = Boolean(f.profit_hidden || !st?.can_view_profit);

  const lines = [
    `Магазин: ${st?.store_name || p?.meta?.store_name || 'Магазин'}`,
    `Период среза: ${p?.meta?.days || 30} дн.`,
    `Чистая выручка: ${fmtMoney(f.net_revenue)}, чеков: ${fmtInt(f.checks_count)}, средний чек: ${fmtMoney(f.avg_check)}, скидки: ${fmtPct(f.discount_pct)}, безнал: ${fmtPct(f.non_cash_pct)}`,
  ];

  if (!profitHidden) {
    lines.push(
      `Себестоимость: ${fmtMoney(f.cost_of_goods)}, валовая прибыль: ${fmtMoney(f.gross_profit)} (маржа ${fmtPct(f.gross_margin_pct)})`,
      `Списания/потери: ${fmtMoney(f.losses_total)}, аренда/ФОТ/эквайринг: ${fmtMoney((Number(f.opex_total) || 0) + (Number(f.acquiring_commission) || 0))}`,
      `Чистая прибыль: ${fmtMoney(f.net_profit)} (рентабельность ${fmtPct(f.net_margin_pct)})`,
    );
  } else {
    lines.push('Примечание: себестоимость и прибыль скрыты для данной роли.');
  }

  const bvs = f.buy_sell || {};
  if (bvs.purchased || bvs.sold_cost) {
    lines.push(`Закупки и продажи (в закупе): закуплено ${fmtShortMoney(bvs.purchased)}, продано ${fmtShortMoney(bvs.sold_cost)}, статус: ${bvs.status || 'balanced'}`);
  }

  const banks = Array.isArray(f.banks) ? f.banks : [];
  if (banks.length) {
    lines.push('Оплаты: ' + banks.slice(0, 6).map((b) => `${b.name || b.code}: ${fmtShortMoney(b.amount)} (${fmtPct(b.share_pct)})`).join('; '));
  }

  const storesComp = Array.isArray(f.stores_comparison) ? f.stores_comparison : [];
  if (storesComp.length >= 2) {
    lines.push('По магазинам: ' + storesComp.map((sc) => `${sc.name}: выручка ${fmtShortMoney(sc.revenue)} (${fmtInt(sc.checks_count)} чек.${!profitHidden && sc.net_profit !== null && sc.net_profit !== undefined ? `, чист. прибыль ${fmtShortMoney(sc.net_profit)}` : ''})`).join('; '));
  }

  const cats = Array.isArray(f.categories) ? f.categories.slice(0, 10) : [];
  if (cats.length) {
    lines.push('ТОП-10 категорий:');
    cats.forEach((c, i) => {
      const mStr = !profitHidden && c.margin_pct !== null ? `, прибыль ${fmtShortMoney(c.profit)}, маржа ${fmtPct(c.margin_pct)}` : '';
      lines.push(`${i + 1}. ${c.name}: выручка ${fmtShortMoney(c.revenue)}${mStr}`);
    });
  }

  const cashiers = Array.isArray(f.cashiers) ? f.cashiers.slice(0, 8) : [];
  if (cashiers.length) {
    lines.push('Кассиры: ' + cashiers.map((c) => `${c.name} — ${fmtShortMoney(c.revenue)} (${fmtInt(c.checks_count)} чек., скидки ${fmtPct(c.discount_pct)}, статус: ${c.status})`).join('; '));
  }

  lines.push(
    `Качество базы 1С: индекс ${Math.round(Number(e.health_score) || 0)}/100, критично: ${fmtInt(e.critical_count)} (риск ${fmtShortMoney(e.critical_impact_kzt)}), важно: ${fmtInt(e.important_count)}, гигиена: ${fmtInt(e.hygiene_count)}`,
  );
  const lossItems = (Array.isArray(e.top_items) ? e.top_items : []).filter((x) => x.type === 'selling_at_loss').slice(0, 6);
  if (lossItems.length) {
    lines.push('Примеры продаж в минус: ' + lossItems.map((x) => `${x.name} (${x.detail})`).join('; '));
  }

  lines.push(
    `Склад: товаров ${fmtInt(s.total_sku)}, оборачиваемость ${s.turnover_days ? `${fmtQty(s.turnover_days)} дн.` : '—'}, остаток в закупе ${fmtShortMoney(s.stock_buy_value)}, в рознице ${fmtShortMoney(s.stock_retail_value)}`,
    `Неликвиды: ${fmtShortMoney(s.dead_stock_total_value)} (${fmtInt(s.dead_stock_count)} поз.), минусовых остатков: ${fmtInt(s.negative_stock)}, просрочено ценников >1ч: ${fmtInt(s.price_sla_overdue)}`,
  );

  const lowHot = Array.isArray(s.low_stock_hot) ? s.low_stock_hot.slice(0, 6) : [];
  if (lowHot.length) {
    lines.push('Заканчиваются хиты: ' + lowHot.map((x) => `${x.name} (ост. ${fmtQty(x.stock)} ${x.unit})`).join('; '));
  }

  const deadTop = Array.isArray(s.dead_stock_top) ? s.dead_stock_top.slice(0, 5) : [];
  if (deadTop.length) {
    lines.push('ТОП неликвидов: ' + deadTop.map((x) => `${x.name} (${fmtQty(x.stock)} ${x.unit} на ${fmtMoney(x.frozen_value)})`).join('; '));
  }

  return lines.join('\n');
}

const ICO_ALERT = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 9v4M12 17h.01"/><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/></svg>';
const ICO_BOX = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5M12 22V12"/></svg>';
const ICO_USERS = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>';
const ICO_SCALE = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m16 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"/><path d="m2 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"/><path d="M7 21h10M12 3v18M3 7h2c2 0 5-1 7-2 2 1 5 2 7 2h2"/></svg>';
const ICO_TAG = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2H2v10l9.29 9.29c.94.94 2.48.94 3.42 0l6.58-6.58c.94-.94.94-2.48 0-3.42L12 2Z"/><path d="M7 7h.01"/></svg>';
const ICO_CHECK = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
const ICO_SPARK = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z"/></svg>';
const ICO_SEND = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>';
const ICO_COPY = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>';

export function renderSummaryTab({ payload, shared, store, aiConfig, aiMessages, aiBusy, aiError, helpers }) {
  const { esc, fmtMoney, fmtShortMoney, fmtPct, fmtInt, fmtMetricChip, userIconSvg } = helpers;
  const p = payload || {};
  const src = shared || p;
  const f = p.finance || {};
  const e = src.errors || p.errors || {};
  const s = src.stock || p.stock || {};
  const profitHidden = Boolean(f.profit_hidden || !store?.can_view_profit);

  const days = Number(p.meta?.days) || 30;
  const healthScore = Math.max(0, Math.min(100, Math.round(Number(e.health_score) || 0)));
  const errCounts = e.counts || {};
  const lossCount = Number(errCounts.selling_at_loss) || 0;
  const zeroCostCount = Number(errCounts.zero_cost) || 0;
  const critCount = Number(e.critical_count) || 0;
  const netProfitVal = Number(f.net_profit) || 0;

  const cashiers = Array.isArray(f.cashiers) ? f.cashiers : [];
  const cashierAlerts = cashiers.filter((c) => c.status === 'alert');
  const lowHot = Array.isArray(s.low_stock_hot) ? s.low_stock_hot : [];
  const negHotCount = lowHot.filter((x) => Number(x.stock) <= 0).length;
  const urgentHotCount = lowHot.filter((x) => Number(x.stock) <= 0 || (Number.isFinite(Number(x.days_left)) && Number(x.days_left) <= 3)).length;
  const bvs = f.buy_sell || {};

  // Сигналы внимания (реальные, с 1-тап переходом)
  const signals = [];
  if (lossCount > 0) {
    signals.push({
      tone: 'danger',
      icon: ICO_ALERT,
      title: `Продажа в минус · ${fmtInt(lossCount)} поз.`,
      sub: e.critical_impact_kzt > 0 ? `Риск до ${fmtShortMoney(e.critical_impact_kzt)} · проверить цены` : 'Розничная цена ниже закупочной',
      tab: 'errors',
      errFilter: 'selling_at_loss',
    });
  }
  if (cashierAlerts.length > 0) {
    signals.push({
      tone: 'danger',
      icon: ICO_USERS,
      title: `Аномалия скидок · ${cashierAlerts.length} касс.`,
      sub: cashierAlerts.slice(0, 2).map((a) => `${a.name} (${fmtPct(a.discount_pct)})`).join(', '),
      tab: 'finance',
    });
  }
  if (urgentHotCount > 0) {
    signals.push({
      tone: negHotCount > 0 ? 'danger' : 'warn',
      icon: ICO_BOX,
      title: `Заканчиваются хиты · ${fmtInt(urgentHotCount)} поз.`,
      sub: negHotCount > 0 ? `Из них в минусе: ${fmtInt(negHotCount)} поз. · нужен заказ` : 'Остаток менее 3 дней продаж',
      tab: 'stock',
    });
  }
  if (zeroCostCount > 0) {
    signals.push({
      tone: 'warn',
      icon: ICO_ALERT,
      title: `Нет цены закупа · ${fmtInt(zeroCostCount)} поз.`,
      sub: 'Искажает расчёт себестоимости и маржи',
      tab: 'errors',
      errFilter: 'zero_cost',
    });
  }
  if (Number(s.dead_stock_total_value) > 0 && Number(s.dead_stock_count) > 0) {
    signals.push({
      tone: 'warn',
      icon: ICO_BOX,
      title: `Неликвиды · ${fmtShortMoney(s.dead_stock_total_value)}`,
      sub: `Заморожено в ${fmtInt(s.dead_stock_count)} позициях без продаж`,
      tab: 'stock',
    });
  }
  if (bvs.status === 'overstock' || bvs.status === 'destock') {
    signals.push({
      tone: 'warn',
      icon: ICO_SCALE,
      title: bvs.status === 'overstock' ? 'Затоваривание склада' : 'Распродажа запасов',
      sub: `Закуплено ${fmtShortMoney(bvs.purchased)} · продано ${fmtShortMoney(bvs.sold_cost)}`,
      tab: 'finance',
    });
  }
  if (Number(s.price_sla_overdue) > 0) {
    signals.push({
      tone: 'warn',
      icon: ICO_TAG,
      title: `Просрочены ценники · ${fmtInt(s.price_sla_overdue)} шт.`,
      sub: 'В очереди печати более 1 часа',
      tab: 'stock',
    });
  }

  const dangerSignals = signals.filter((x) => x.tone === 'danger').length;
  let pulseTone = 'ok';
  let pulseText = 'Всё стабильно';
  if ((!profitHidden && netProfitVal < 0) || dangerSignals >= 2 || healthScore < 45 || cashierAlerts.length > 0) {
    pulseTone = 'bad';
    pulseText = 'Требует внимания';
  } else if (signals.length > 0 || healthScore < 75) {
    pulseTone = 'warn';
    pulseText = 'Есть риски';
  }

  const healthCls = healthScore >= 75 ? 'pos' : (healthScore >= 45 ? 'warn' : 'neg');

  // ТОП-10 категорий по прибыли (или по выручке, если прибыль скрыта)
  const cats = (Array.isArray(f.categories) ? f.categories : []).slice(0, 10);
  const maxCatMetric = Math.max(
    1,
    ...cats.map((c) => Math.max(0, !profitHidden && c.profit !== null ? Number(c.profit) : Number(c.revenue) || 0)),
  );

  const catsHtml = cats.length
    ? `<div class="fill-bar-list">${cats.map((c, idx) => {
        const val = !profitHidden && c.profit !== null ? Number(c.profit) : (Number(c.revenue) || 0);
        const fillPct = Math.max(8, Math.min(92, (Math.max(0, val) / maxCatMetric) * 86));
        const isNeg = val < 0;
        const barColor = isNeg ? '#f43f5e' : '#10b981';
        const marginHtml = !profitHidden && c.margin_pct !== null
          ? ` · маржа <span class="txt-metric ${Number(c.margin_pct) > 0 ? 'is-pos' : (Number(c.margin_pct) < 0 ? 'is-neg' : '')}">${esc(fmtPct(c.margin_pct))}</span>`
          : '';
        return `
          <div class="fill-bar-row">
            <div class="fill-bar-bg" style="width:${fillPct.toFixed(1)}%;background:${barColor};"></div>
            <div class="fill-bar-left">
              <span class="rank-badge ${idx < 3 ? 'is-top' : ''}">${idx + 1}</span>
              <div class="fill-bar-main">
                <div class="fill-bar-name">${esc(c.name)}</div>
                <div class="fill-bar-meta">Выручка ${esc(fmtShortMoney(c.revenue))}${marginHtml}</div>
              </div>
            </div>
            <div class="fill-bar-right">
              <div class="fill-bar-amt ${!profitHidden && c.profit !== null ? (isNeg ? 'neg' : 'pos') : ''}">${esc(fmtShortMoney(val))}</div>
              <div class="fill-bar-sub-right" style="color:var(--text-muted);font-weight:600;">${!profitHidden && c.profit !== null ? 'прибыль' : 'выручка'}</div>
            </div>
          </div>`;
      }).join('')}</div>`
    : '<div class="empty-box" style="padding:10px 0;">Категории появятся после обновления среза продаж.</div>';

  // Лидер на кассе
  const totalCashRev = cashiers.reduce((acc, c) => acc + Math.max(0, Number(c.revenue) || 0), 0);
  const topCashier = cashiers.length
    ? [...cashiers].sort((a, b) => (Number(b.revenue) || 0) - (Number(a.revenue) || 0))[0]
    : null;
  const topCashShare = topCashier && totalCashRev > 0 ? (Math.max(0, Number(topCashier.revenue) || 0) / totalCashRev) * 100 : 0;

  // AI-блок
  const prov = aiConfig ? AI_PROVIDERS[aiConfig.provider] : null;
  const msgs = Array.isArray(aiMessages) ? aiMessages : [];

  const aiBodyHtml = !prov
    ? `
      <div class="ai-setup-box">
        <div class="ai-setup-desc">
          Подключите свой ключ <strong>Google Gemini</strong> или <strong>Groq</strong> (бесплатно, без банковской карты — 30 сек) либо <strong>DeepSeek / OpenRouter / OpenAI</strong>, чтобы задавать любые вопросы по цифрам магазина.
        </div>
        <button type="button" class="btn-primary ai-setup-btn" id="btnSummarySetupAi">
          ${ICO_SPARK}
          <span>Подключить AI-ключ</span>
        </button>
      </div>`
    : `
      <div class="ai-quick-grid">
        ${AI_QUICK_PROMPTS.map((q) => `
          <button type="button" class="ai-quick-btn" data-ai-quick="${esc(q.id)}" ${aiBusy ? 'disabled' : ''}>
            <span>${esc(q.label)}</span>
          </button>`).join('')}
      </div>

      ${aiError ? `<div class="toast-inline err">${esc(aiError)}</div>` : ''}

      ${msgs.length > 0 ? `
        <div class="ai-chat-feed" id="aiChatFeed">
          ${msgs.map((m, idx) => m.role === 'user'
            ? `<div class="ai-msg-user">${esc(m.content)}</div>`
            : `<div class="ai-msg-bot">
                <div class="ai-msg-bot-body">${renderSafeAiMarkdown(m.content)}</div>
                <div class="ai-msg-bot-foot" style="justify-content:flex-end;">
                  <button type="button" class="ai-copy-btn" data-ai-copy="${idx}">${ICO_COPY}<span>Копировать</span></button>
                </div>
              </div>`).join('')}
        </div>` : `
        <div class="ai-empty-hint">
          Выберите быстрый разбор выше или задайте любой вопрос по выручке, марже, остаткам и кассирам.
        </div>`}

      ${aiBusy ? `
        <div class="ai-thinking">
          <span class="ai-dot-pulse"></span>
          <span>Анализирую цифры магазина...</span>
        </div>` : ''}

      <form id="formAiAsk" class="ai-input-row">
        <input type="text" id="aiQuestionInput" class="ai-input" placeholder="Задайте вопрос по магазину..." maxlength="500" autocomplete="off" ${aiBusy ? 'disabled' : ''}>
        <button type="submit" class="ai-send-btn" id="btnAiSend" aria-label="Отправить" ${aiBusy ? 'disabled' : ''}>${ICO_SEND}</button>
      </form>

      ${msgs.length > 0 && !aiBusy ? `
        <div class="ai-chat-actions">
          <button type="button" class="link-btn" id="btnAiClearChat">Очистить диалог</button>
          <button type="button" class="link-btn" id="btnSummaryEditAi">Настройки AI</button>
        </div>` : ''}
    `;

  return `
    <!-- 1. ПУЛЬС МАГАЗИНА -->
    <div class="card hero-card">
      <div class="card-head">
        <span class="card-title">${store?.is_all_stores ? 'Пульс сети' : 'Пульс магазина'} · ${days} дн.</span>
        <span class="pill ${pulseTone}">${pulseText}</span>
      </div>
      <div class="pulse-grid">
        <div class="pulse-cell">
          <span class="pulse-lbl">Выручка</span>
          <span class="pulse-val">${esc(fmtShortMoney(f.net_revenue))}</span>
          <span class="pulse-sub">${fmtInt(f.checks_count)} чек.</span>
        </div>
        ${!profitHidden ? `
          <div class="pulse-cell">
            <span class="pulse-lbl">Чистая прибыль</span>
            <span class="pulse-val ${netProfitVal >= 0 ? 'pos' : 'neg'}">${esc(fmtShortMoney(f.net_profit))}</span>
            <span class="pulse-sub">Рентаб. ${fmtMetricChip(f.net_margin_pct)}</span>
          </div>` : `
          <div class="pulse-cell">
            <span class="pulse-lbl">Средний чек</span>
            <span class="pulse-val">${esc(fmtMoney(f.avg_check))}</span>
            <span class="pulse-sub">Безнал ${esc(fmtPct(f.non_cash_pct))}</span>
          </div>`}
        <div class="pulse-cell">
          <span class="pulse-lbl">Чистота 1С</span>
          <span class="pulse-val ${healthCls}">${healthScore}<small> / 100</small></span>
          <span class="pulse-sub">Критично: ${fmtInt(critCount)}</span>
        </div>
        <div class="pulse-cell">
          <span class="pulse-lbl">Неликвиды</span>
          <span class="pulse-val ${Number(s.dead_stock_total_value) > 0 ? 'neg' : 'pos'}">${esc(fmtShortMoney(s.dead_stock_total_value))}</span>
          <span class="pulse-sub">${fmtInt(s.dead_stock_count)} поз.</span>
        </div>
      </div>
    </div>

    <!-- 2. ТРЕБУЕТ ВНИМАНИЯ (КЛИКАБЕЛЬНЫЕ СИГНАЛЫ) -->
    <div class="card">
      <div class="card-head">
        <span class="card-title">Требует внимания</span>
        <span class="pill ${dangerSignals > 0 ? 'bad' : (signals.length > 0 ? 'warn' : 'ok')}">${signals.length > 0 ? signals.length : 'Норма'}</span>
      </div>
      <div class="sig-list">
        ${signals.length > 0 ? signals.map((sg) => `
          <button type="button" class="sig-row is-${sg.tone}" data-summary-nav-tab="${esc(sg.tab)}" ${sg.errFilter ? `data-summary-err-filter="${esc(sg.errFilter)}"` : ''}>
            <span class="sig-ico">${sg.icon}</span>
            <span class="sig-main">
              <span class="sig-title">${esc(sg.title)}</span>
              <span class="sig-sub">${esc(sg.sub)}</span>
            </span>
            <span class="shift-chevron">›</span>
          </button>`).join('') : `
          <div class="sig-row is-ok is-static">
            <span class="sig-ico">${ICO_CHECK}</span>
            <span class="sig-main">
              <span class="sig-title">Критичных отклонений нет</span>
              <span class="sig-sub">Основные финансовые и складские показатели в норме</span>
            </span>
          </div>`}
      </div>
    </div>

    <!-- 3. ЛИДЕРЫ ПЕРИОДА: ТОП-10 КАТЕГОРИЙ + ЛИДЕР КАССЫ -->
    <div class="card">
      <div class="card-head">
        <span class="card-title">Лидеры · ТОП-${cats.length || 10} категорий</span>
        <span class="pill ok">${!profitHidden ? 'По прибыли' : 'По выручке'}</span>
      </div>
      ${catsHtml}
      ${topCashier ? `
        <div class="leader-cashier-box">
          <div class="leader-cashier-lbl">Лидер на кассе</div>
          <div class="leader-cashier-row">
            ${userIconSvg(0, topCashier.status === 'alert')}
            <div class="fill-bar-main" style="flex:1;">
              <div class="fill-bar-name">${esc(topCashier.name)}</div>
              <div class="fill-bar-meta">${fmtInt(topCashier.checks_count)} чек. · ср. ${esc(fmtMoney(topCashier.avg_check))}</div>
            </div>
            <div class="fill-bar-right">
              <div class="fill-bar-amt pos">${esc(fmtShortMoney(topCashier.revenue))}</div>
              <div class="fill-bar-sub-right" style="color:var(--accent);">${esc(fmtPct(topCashShare))} выручки</div>
            </div>
          </div>
        </div>` : ''}
    </div>

    <!-- 4. AI-АНАЛИТИК (BYOK — СВОЙ КЛЮЧ) -->
    <div class="card ai-card">
      <div class="card-head">
        <span class="card-title ai-title-wrap">${ICO_SPARK}<span>AI-аналитик</span></span>
        ${prov
          ? `<button type="button" class="pill ok ai-status-btn" id="btnSummaryAiBadge" title="Настройки AI">Активен</button>`
          : `<button type="button" class="pill ai-status-btn" id="btnSummaryAiBadge">Подключить</button>`}
      </div>
      ${aiBodyHtml}
    </div>
  `;
}
