// Информационные подсказки (i) и советы для Кабинета руководителя (единый стиль со SmartPrice HUB)

const INFO_SVG =
  '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<circle cx="12" cy="12" r="10"/>' +
  '<line x1="12" y1="16" x2="12" y2="12"/>' +
  '<line x1="12" y1="8" x2="12.01" y2="8"/>' +
  '</svg>';

const FORMULA_SVG =
  '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M18 7V4H6l6 8-6 8h12v-3"/>' +
  '</svg>';

const ADVICE_SVG =
  '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/>' +
  '<path d="M9 18h6"/>' +
  '<path d="M10 22h4"/>' +
  '</svg>';

const CABINET_INFO_TEXTS = {
  fin_net_rev: {
    title: 'Чистая выручка',
    text: 'Итоговые розничные продажи за вычетом возвратов за выбранный период. Нажмите на столбик графика, чтобы посмотреть день и перейти к смене.',
    formula: 'Продажи ККМ − Возвраты',
    advice: 'Если выручка просела, сначала посмотрите количество чеков и средний чек. Так сразу станет ясно, стало меньше покупателей или снизилась сумма покупки.',
  },
  fin_gross_profit: {
    title: 'Валовая прибыль',
    text: 'Торговый доход магазина до вычета постоянных и операционных расходов. Рабочий ориентир для продуктовой розницы: 22–30%.',
    formula: 'Чистая выручка − Себестоимость',
    advice: 'При марже ниже 22% проверьте вкладку «Ошибки» и самые продаваемые категории. Часто 5–10 ходовых позиций тянут вниз всю прибыль.',
  },
  fin_net_profit: {
    title: 'Чистая прибыль',
    text: 'Итоговый финансовый результат после покрытия всех расходов и списаний. Рентабельность показывает чистую прибыль с каждых 100 ₸ выручки.',
    formula: 'Валовая прибыль − Аренда, ФОТ, банки и потери',
    advice: 'Оценивайте не только сумму в тенге, но и рентабельность (%). Рост выручки при падающей рентабельности означает работу вхолостую.',
  },
  fin_waterfall: {
    title: 'Воронка прибыли',
    text: 'Пошаговый расчёт от чистой выручки до итоговой прибыли бизнеса. Постоянные расходы задаются в SmartPrice HUB и пересчитываются под любой период.',
    formula: 'Выручка − Себестоимость = Валовая − Потери и расходы = Чистая',
    advice: 'Обновляйте аренду, ФОТ и налоги раз в квартал в SmartPrice HUB, чтобы чистая прибыль в телефоне совпадала с фактическим остатком денег.',
  },
  fin_payments: {
    title: 'Способы оплаты',
    text: 'Структура выручки по наличным и банковским терминалам (Kaspi, Halyk, БЦК и др.) с учётом возвратов.',
    advice: 'Сверяйте безналичные по банкам с поступлениями на счёт в банке раз в неделю, а при росте доли карт и QR закладывайте комиссию эквайринга в розничную наценку.',
  },
  fin_buy_sell: {
    title: 'Закупки и продажи',
    text: 'Сопоставление суммы приходов от поставщиков с себестоимостью проданных товаров за период. Разница показывает изменение склада в закупочных ценах.',
    advice: 'Если склад растёт 2–3 недели подряд без сезонного спроса, временно ограничьте закуп медленных категорий и заказывайте по оборачиваемости.',
  },
  fin_categories: {
    title: 'Прибыль по категориям',
    text: 'Вклад каждой товарной группы в прибыль и реальную маржинальность. Нажмите на категорию, чтобы раскрыть ТОП товаров.',
    advice: 'По самым прибыльным категориям не допускайте пустых полок. По группам с низкой маржой пересмотрите наценку на 2–3% или сократите глубину закупа.',
  },
  fin_cashiers: {
    title: 'Контроль кассиров',
    text: 'Персональные показатели по каждому сотруднику: выручка, количество чеков, средний чек и ручные скидки.',
    advice: 'В первую очередь проверяйте кассиров с ручными скидками выше 1,5% или частыми возвратами. Выборочная проверка 2–3 чеков в 1С быстро наводит порядок.',
  },
  shift_summary: {
    title: 'Отчёт по смене',
    text: 'Итоги работы магазина за выбранную дату: чистая выручка, наличные и безналичные оплаты, кассиры и ТОП товаров. Доступна история до 6 месяцев.',
    advice: 'Сравнивайте смену с тем же днём прошлой недели. Резкое падение в привычный пиковый день часто указывает на пустые полки по ходовым позициям.',
  },
  ops_sku_turnover: {
    title: 'Товаров в базе',
    text: 'Количество позиций в каталоге 1С и средняя оборачиваемость товарного запаса (за сколько дней распродаётся склад).',
    formula: 'Оборачиваемость = Остаток в закупе / Себестоимость в день',
    advice: 'Старайтесь держать оборачиваемость продуктовой розницы в пределах 25–45 дней. Более высокий срок говорит о затоваривании.',
  },
  ops_stock_value: {
    title: 'Остаток в закупе',
    text: 'Оценка актуальных товарных остатков на момент последнего обмена с 1С в закупочных и розничных ценах. Всегда показывает текущий срез склада.',
    advice: 'Старайтесь держать запас в пределах 30–45 дней продаж в закупе. Избыточный склад замораживает деньги, нужные на ходовой товар.',
  },
  ops_dead_stock: {
    title: 'Неликвиды',
    text: 'Товары с положительным остатком и нулевыми продажами за период. Это оборотные средства, замороженные на полках.',
    advice: 'Разделите список на три действия: вернуть поставщику, поставить на распродажу со скидкой 15–20% или вывести позицию из дальнейшего заказа.',
  },
  ops_price_sla: {
    title: 'Очередь ценников',
    text: 'Позиции, по которым в 1С изменилась розничная цена, но обновлённый ценник ещё не распечатан.',
    advice: 'Печатайте очередь ценников сразу после переоценки. Расхождение цены на полке и кассе снижает доверие покупателей и создаёт возвраты.',
  },
  ops_warehouses_stock: {
    title: 'Оценка остатков по складам',
    text: 'Распределение товарного запаса по каждому складу и отделу магазина в розничных и закупочных ценах с числом минусовых позиций.',
    advice: 'Контролируйте минусовые позиции по каждому отделу отдельно. Так проще найти конкретный склад, где пропустили приход или допустили пересорт.',
  },
  ops_low_hot: {
    title: 'Срочно заканчиваются хиты',
    text: 'Ходовые товары с высоким спросом, запаса которых хватит на минимальное количество дней.',
    advice: 'Позиции с запасом меньше 3 дней заказывайте сегодня в первую очередь. Пустая полка по хиту сразу срезает дневную выручку.',
  },
  ops_dead_top: {
    title: 'ТОП замороженных неликвидов',
    text: 'Самые крупные по сумме позиции, которые лежат на складе без единой продажи за выбранный период.',
    advice: 'Начните разбор с первых 5–10 строк списка: в них заморожена основная часть денег, которую быстрее всего вернуть в оборот.',
  },
  ops_tsd_hygiene: {
    title: 'Работа ТСД и гигиена',
    text: 'Сводка по документам с терминалов сбора данных и базовым ошибкам каталога 1С.',
    items: [
      ['Документов с ТСД', 'приёмки, заказы, перемещения, реализации и ревизии за период'],
      ['Отрицательные остатки', 'признак непроведённого прихода или пересорта'],
      ['Без штрихкода', 'позиции в наличии без ШК, замедляющие кассу и ТСД'],
    ],
    advice: 'Раз в неделю отправляйте минусы на пересчёт с ТСД и поручайте оператору привязать недостающие штрихкоды на приёмке.',
  },
  err_purity: {
    title: 'Индекс чистоты базы 1С',
    text: 'Интегральная оценка качества учёта (от 0 до 100) на основе критичных, кассовых и справочных ошибок.',
    advice: 'Держите индекс выше 80 и в первую очередь закрывайте красные ошибки (продажа в минус, нулевой закуп, минусы). Они сильнее всего искажают прибыль.',
  },
};

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function infoBtn(key, label = 'Пояснение') {
  return `<button type="button" class="sp-info-btn" data-info-key="${esc(key)}" aria-label="${esc(label)}" aria-expanded="false">${INFO_SVG}</button>`;
}

let popEl = null;
let activeBtn = null;
let pinned = false;
let openTimer = null;
let closeTimer = null;
let inited = false;

function ensurePopover() {
  if (popEl) return popEl;
  popEl = document.createElement('div');
  popEl.id = 'dirInfoTooltip';
  popEl.className = 'sp-info-tooltip';
  popEl.setAttribute('role', 'tooltip');
  popEl.setAttribute('aria-hidden', 'true');
  popEl.addEventListener('mouseenter', () => clearTimeout(closeTimer));
  popEl.addEventListener('mouseleave', () => {
    if (!pinned) scheduleClose(150);
  });
  popEl.addEventListener('click', (e) => e.stopPropagation());
  document.body.appendChild(popEl);
  return popEl;
}

function renderContent(item) {
  let html = `<div class="sp-info-tt-head"><span>${esc(item.title)}</span></div>`;
  if (item.text) html += `<div class="sp-info-tt-body">${esc(item.text)}</div>`;
  if (item.formula) {
    html += `<div class="sp-info-tt-formula"><span class="sp-info-tt-ico" aria-label="Формула">${FORMULA_SVG}</span><code>${esc(item.formula)}</code></div>`;
  }
  if (Array.isArray(item.items) && item.items.length) {
    html += '<div class="sp-info-tt-list">' + item.items.map(([k, v]) =>
      `<div class="sp-info-tt-row"><strong>${esc(k)}:</strong> ${esc(v)}</div>`
    ).join('') + '</div>';
  }
  if (item.advice) {
    html += `<div class="sp-info-tt-advice"><span class="sp-info-tt-ico is-advice" aria-label="Совет">${ADVICE_SVG}</span><span class="sp-info-tt-atxt">${esc(item.advice)}</span></div>`;
  }
  if (item.tip) html += `<div class="sp-info-tt-tip">${esc(item.tip)}</div>`;
  return html;
}

function positionPopover(btn) {
  const el = ensurePopover();
  const rect = btn.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const pad = 12;
  const gap = 10;

  el.style.left = '-9999px';
  el.style.top = '-9999px';
  el.classList.add('measuring');

  const tw = el.offsetWidth;
  const th = el.offsetHeight;

  const btnCenterX = rect.left + rect.width / 2;
  let left = Math.round(btnCenterX - tw / 2);
  left = Math.max(pad, Math.min(left, vw - tw - pad));

  const spaceBelow = vh - rect.bottom - gap - pad;
  const spaceAbove = rect.top - gap - pad;
  let placeAbove = false;
  let top;

  if (spaceBelow >= th || spaceBelow >= spaceAbove) {
    top = Math.round(rect.bottom + gap);
    if (top + th > vh - pad) top = Math.max(pad, vh - th - pad);
  } else {
    placeAbove = true;
    top = Math.round(rect.top - th - gap);
    if (top < pad) top = pad;
  }

  const arrowX = Math.max(16, Math.min(tw - 16, Math.round(btnCenterX - left)));
  el.style.setProperty('--sp-tt-arrow-x', `${arrowX}px`);
  el.classList.toggle('is-above', placeAbove);
  el.classList.toggle('is-below', !placeAbove);
  el.style.left = `${left}px`;
  el.style.top = `${top}px`;
  el.classList.remove('measuring');
}

function openFor(btn, pin) {
  clearTimeout(openTimer);
  clearTimeout(closeTimer);
  const key = btn.getAttribute('data-info-key');
  const data = CABINET_INFO_TEXTS[key];
  if (!data) return;

  if (activeBtn && activeBtn !== btn) {
    activeBtn.classList.remove('active');
    activeBtn.setAttribute('aria-expanded', 'false');
  }
  activeBtn = btn;
  pinned = Boolean(pin);
  btn.classList.add('active');
  btn.setAttribute('aria-expanded', 'true');

  const el = ensurePopover();
  el.innerHTML = renderContent(data);
  positionPopover(btn);
  el.classList.add('open');
  el.setAttribute('aria-hidden', 'false');
}

export function closeDirectorInfoTooltip() {
  clearTimeout(openTimer);
  clearTimeout(closeTimer);
  pinned = false;
  if (activeBtn) {
    activeBtn.classList.remove('active');
    activeBtn.setAttribute('aria-expanded', 'false');
    activeBtn = null;
  }
  if (popEl) {
    popEl.classList.remove('open');
    popEl.setAttribute('aria-hidden', 'true');
  }
}

function scheduleClose(ms) {
  clearTimeout(openTimer);
  clearTimeout(closeTimer);
  closeTimer = setTimeout(closeDirectorInfoTooltip, ms);
}

export function initDirectorInfoTooltips() {
  if (inited) return;
  inited = true;

  const canHover = window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches;

  if (canHover) {
    document.addEventListener('mouseover', (e) => {
      const btn = e.target && e.target.closest ? e.target.closest('.sp-info-btn[data-info-key]') : null;
      if (!btn) return;
      clearTimeout(closeTimer);
      if (pinned && activeBtn === btn) return;
      clearTimeout(openTimer);
      openTimer = setTimeout(() => openFor(btn, false), 110);
    });
    document.addEventListener('mouseout', (e) => {
      const btn = e.target && e.target.closest ? e.target.closest('.sp-info-btn[data-info-key]') : null;
      if (!btn) return;
      if (e.relatedTarget && btn.contains(e.relatedTarget)) return;
      clearTimeout(openTimer);
      if (!pinned) scheduleClose(160);
    });
  }

  document.addEventListener('click', (e) => {
    const btn = e.target && e.target.closest ? e.target.closest('.sp-info-btn[data-info-key]') : null;
    if (btn) {
      e.preventDefault();
      e.stopPropagation();
      if (pinned && activeBtn === btn && popEl && popEl.classList.contains('open')) {
        closeDirectorInfoTooltip();
      } else {
        openFor(btn, true);
      }
      return;
    }
    if (activeBtn && !(e.target && e.target.closest && e.target.closest('#dirInfoTooltip'))) {
      closeDirectorInfoTooltip();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && activeBtn) closeDirectorInfoTooltip();
  });

  document.addEventListener('scroll', () => {
    if (activeBtn) closeDirectorInfoTooltip();
  }, true);

  window.addEventListener('resize', () => {
    if (activeBtn && popEl && popEl.classList.contains('open')) {
      positionPopover(activeBtn);
    }
  });
}
