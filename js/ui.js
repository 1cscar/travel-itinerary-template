/**
 * UI Renderers — Klook Card Layout × Trip.com Palette
 * Uses crisp uniform SVG icons via window.TravelIcons.
 */
(function (global) {
  'use strict';

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function ico(name, size = 14) {
    return global.TravelIcons ? global.TravelIcons.svg(name, size) : '';
  }

  function getRate(state) {
    const meta = state.trip.meta || {};
    const localCur = meta.localCurrency || 'JPY';
    const homeCur = state.homeCurrency || meta.homeCurrency || 'TWD';
    if (localCur === homeCur) return 1;
    const rates = (state.fx && state.fx.rates) || {};
    return rates[homeCur] || 0.215;
  }

  function costStackHtml(minVal, maxVal, costDisplay, state) {
    const meta = state.trip.meta || {};
    const localCur = meta.localCurrency || 'JPY';
    const homeCur = state.homeCurrency || meta.homeCurrency || 'TWD';
    const rate = getRate(state);
    const minN = Number(minVal || 0);
    const maxN = Number(maxVal || minN);
    const formatted = global.TravelServices.formatCostWithHome(minVal, maxVal, localCur, homeCur, rate);
    if (!formatted) {
      return costDisplay && costDisplay !== '—'
        ? `<span class="cost-pill muted">${esc(costDisplay)}</span>`
        : '';
    }
    return `
      <span class="cost-pill">${esc(formatted.localStr)}</span>
      ${formatted.homeStr ? `<span class="cost-home" data-fx-min="${minN}" data-fx-max="${maxN}">${esc(formatted.homeStr)}</span>` : ''}
    `;
  }

  function renderDayRibbonHtml(state) {
    const trip = state.trip || {};
    const days = trip.days || [];
    const activeDay = days.find((d) => d.dayNumber === state.activeDayNumber) || days[0];
    if (!activeDay) return '';
    return days.map((d) => {
      const isActive = d.dayNumber === activeDay.dayNumber;
      const isSwappable = Boolean(d.swappableWithDay);
      return `
        <button type="button" class="day-pill ${isActive ? 'is-active' : ''}" data-action="select-day" data-day="${d.dayNumber}">
          <span class="dp-top">D${d.dayNumber}${isSwappable ? ico('swap', 10) : ''}</span>
          <span class="dp-date">${esc(d.dateLabel)}</span>
          <span class="dp-wd">${esc((d.weekday || '').split('・')[0])}</span>
        </button>
      `;
    }).join('');
  }

  function renderInlineWeatherStrip(day, state) {
    const wKey = day.weatherCoords
      ? `${Number(day.weatherCoords.lat).toFixed(2)},${Number(day.weatherCoords.lng).toFixed(2)}`
      : 'default';
    const w = state.weatherByKey[wKey];
    const dayForecast = w && w.byDate && day.date ? w.byDate[day.date] : null;
    if (dayForecast) {
      const info = global.TravelServices.getWmoInfo(dayForecast.weatherCode);
      const wIconName = global.TravelIcons ? global.TravelIcons.wmoToIconName(dayForecast.weatherCode) : 'sun';
      return `
        <button type="button" class="day-weather-mini" data-action="open-weather-modal" title="查看 ${esc(day.dateLabel)} 權威氣象預報">
          <span class="dw-icon">${ico(wIconName, 20)}</span>
          <span class="dw-meta">
            <strong>${Math.round(dayForecast.tempMin)}–${Math.round(dayForecast.tempMax)}°C ${esc(info.label)}</strong>
            <small>${esc(dayForecast.agency || 'JMA')} · ${esc(day.dateLabel)}預報</small>
          </span>
        </button>
      `;
    }
    return `
      <button type="button" class="day-weather-mini" data-action="open-weather-modal" title="查看旅遊期間官方預報發布狀態">
        <span class="dw-icon">${ico('cloudSun', 20)}</span>
        <span class="dw-meta">
          <strong>預報尚未發布</strong>
          <small>${esc(day.dateLabel)} JMA／ECMWF</small>
        </span>
      </button>
    `;
  }

  function renderDayHeaderBanner(day, state) {
    const swap = day.swappableWithDay;
    const swapHtml = swap
      ? `<div class="day-swap-banner">
          <span>${ico('swap', 14)} 晴天優先給富士山（可與 D${swap.dayNumber} 對調）</span>
          <button type="button" class="btn-chip accent" data-action="open-swap-modal">
            ${ico('swap', 12)} 對調 D${swap.dayNumber}
          </button>
        </div>`
      : '';

    const notesHtml = (day.dayNotes && day.dayNotes.length)
      ? `<details class="day-notes-toggle">
          <summary>${ico('info', 13)} 當日重點提醒（${day.dayNotes.length}）</summary>
          <div class="day-notes-box">
            ${day.dayNotes.map((n) => `<div class="day-note-line">• ${esc(n)}</div>`).join('')}
          </div>
        </details>`
      : '';

    const weatherSummary = renderInlineWeatherStrip(day, state);

    return `
      <div class="day-hero-card">
        <div class="day-hero-top">
          <div>
            <div class="day-hero-badge">Day ${day.dayNumber} · ${esc(day.dateLabel)}（${esc(day.weekday || '')}）</div>
            <h2 class="day-hero-title">${esc(day.title)}</h2>
            <div class="day-hero-area">
              <span>${ico('pin', 12)} ${esc(day.area || '')}</span>
              ${day.sunsetTime ? `<span>${ico('sunset', 12)} 日落 ${esc(day.sunsetTime)}</span>` : ''}
            </div>
          </div>
          ${weatherSummary}
        </div>
        ${swapHtml}
        ${notesHtml}
      </div>
    `;
  }

  function renderStopCard(stop, seqNumber, day, state, { showTransitAbove = false, prevStop = null, legIndex = -1 } = {}) {
    const cat = (global.CATEGORY_META && global.CATEGORY_META[stop.category]) || { iconName: 'pin', color: '#3264FF', softBg: '#EDF3FF', label: '行程' };
    const isExpanded = state.expandedStops.has(stop.id);
    const isSelected = state.selectedStopId === stop.id;
    const isDone = state.completedStops.has(stop.id);

    let transitRowHtml = '';
    if (showTransitAbove && stop.transitFromPrev) {
      transitRowHtml = renderTransitConnector(stop.transitFromPrev, prevStop, stop, legIndex, state);
    }

    const tagsHtml = (stop.tags || []).slice(0, 2).map((t) => {
      const warn = /現金|訂位|護照|休|排隊|開賣|搶/.test(t);
      return `<span class="tag-pill ${warn ? 'is-warn' : ''}">${esc(t)}</span>`;
    }).join('');

    const priceHtml = costStackHtml(stop.costLocalMin, stop.costLocalMax, stop.costDisplay, state);
    const detailHtml = isExpanded ? renderStopExpandedBody(stop, day, state, prevStop) : '';

    return `
      ${transitRowHtml}
      <article class="stop-card ${isExpanded ? 'is-expanded' : ''} ${isSelected ? 'is-selected' : ''} ${isDone ? 'is-done' : ''}" data-stop-id="${esc(stop.id)}" data-day="${day.dayNumber}">
        <div class="stop-row" data-action="toggle-stop" data-stop-id="${esc(stop.id)}">
          <button type="button" class="stop-check ${isDone ? 'checked' : ''}" data-action="toggle-done" data-stop-id="${esc(stop.id)}" aria-label="標記已完成" title="標記已完成">
            ${isDone ? ico('check', 12) : ''}
          </button>
          <div class="stop-time-col">
            <span class="stop-time">${esc(stop.time)}</span>
            <span class="stop-seq" style="background:${cat.color}">${seqNumber}</span>
          </div>
          <div class="stop-main-col">
            <div class="stop-title-row">
              <div class="stop-title-line">
                <span class="stop-cat-pill" style="background:${cat.softBg};color:${cat.color}" title="${esc(cat.label)}">
                  ${ico(cat.iconName, 13)}
                </span>
                <span class="stop-title">${esc(stop.title)}</span>
              </div>
              ${priceHtml ? `<div class="stop-price-col">${priceHtml}</div>` : ''}
            </div>
            <div class="stop-sub-line">
              ${stop.area ? `<span class="stop-area">${ico('pin', 11)} ${esc(stop.area)}</span>` : ''}
            </div>
            ${tagsHtml ? `<div class="stop-tags">${tagsHtml}</div>` : ''}
          </div>
          <div class="stop-chevron" aria-hidden="true">${ico(isExpanded ? 'chevronUp' : 'chevronDown', 15)}</div>
        </div>
        ${detailHtml}
      </article>
    `;
  }

  function renderStopExpandedBody(stop, day, state, prevStop) {
    const provider = state.mapProvider;
    const applePlaceUrl = global.TravelServices.buildPlaceMapUrl('apple', stop, state.mapLayerType);
    const googlePlaceUrl = global.TravelServices.buildPlaceMapUrl('google', stop, state.mapLayerType);

    let transitBtnsHtml = '';
    if (prevStop && stop.transitFromPrev) {
      const tr = stop.transitFromPrev;
      const isTransit = global.TravelServices.isTransitLeg(tr);
      const googleDirUrl = global.TravelServices.buildDirectionsMapUrl('google', prevStop, stop, tr.mode, state.mapLayerType);
      const appleDirUrl = global.TravelServices.buildDirectionsMapUrl('apple', prevStop, stop, tr.mode, state.mapLayerType);
      const gLabel = isTransit ? `${ico('train', 13)} Google 一鍵轉乘` : (tr.mode === 'walk' ? `${ico('walk', 13)} Google 步行` : `${ico('taxi', 13)} Google 路線`);
      const aLabel = isTransit ? `${ico('apple', 13)} Apple 轉乘` : `${ico('apple', 13)} Apple 路線`;
      transitBtnsHtml = `
        <a class="btn-sm ${provider === 'google' ? 'primary' : ''}" href="${esc(googleDirUrl)}" target="_blank" rel="noopener noreferrer">${gLabel}</a>
        <a class="btn-sm ${provider === 'apple' ? 'primary' : ''}" href="${esc(appleDirUrl)}" target="_blank" rel="noopener noreferrer">${aLabel}</a>
      `;
    }

    const backupHtml = stop.backupOption
      ? `<div class="detail-backup-box">
          <div class="detail-backup-head">${ico('swap', 13)} 備案選項：<strong>${esc(stop.backupOption.title)}</strong></div>
          <div class="detail-backup-note">${esc(stop.backupOption.note || '')}</div>
          ${Number.isFinite(stop.backupOption.lat) ? `
            <div class="detail-actions">
              <a class="btn-xs" href="${esc(global.TravelServices.buildPlaceMapUrl('apple', stop.backupOption, state.mapLayerType))}" target="_blank" rel="noopener noreferrer">${ico('apple', 12)} Apple 地圖</a>
              <a class="btn-xs" href="${esc(global.TravelServices.buildPlaceMapUrl('google', stop.backupOption, state.mapLayerType))}" target="_blank" rel="noopener noreferrer">${ico('pin', 12)} Google 地圖</a>
            </div>
          ` : ''}
        </div>`
      : '';

    return `
      <div class="stop-detail-body">
        ${stop.localName ? `<div class="detail-row"><span class="dl">當地名</span><span class="dv">${esc(stop.localName)}</span></div>` : ''}
        ${stop.address ? `<div class="detail-row"><span class="dl">地址</span><span class="dv">${esc(stop.address)} <button type="button" class="btn-inline-copy" data-action="copy-text" data-text="${esc(stop.localAddress || stop.address)}">${ico('copy', 11)} 複製</button></span></div>` : ''}
        ${stop.openingHours ? `<div class="detail-row"><span class="dl">營業</span><span class="dv">${esc(stop.openingHours)}${stop.closedDays ? `（公休：${esc(stop.closedDays)}）` : ''}</span></div>` : ''}
        ${stop.costDisplay ? `<div class="detail-row"><span class="dl">預估</span><span class="dv">${esc(stop.costDisplay)}</span></div>` : ''}
        ${stop.notes ? `<div class="detail-notes">${esc(stop.notes)}</div>` : ''}
        ${backupHtml}
        <div class="detail-actions">
          ${stop.bookingUrl ? `<a class="btn-sm ${stop.bookingProvider === 'Klook' ? 'btn-klook' : 'primary'}" href="${esc(stop.bookingUrl)}" target="_blank" rel="noopener noreferrer">${ico('ticket', 13)} ${esc(stop.bookingProvider || '訂票')}預訂 ${ico('externalLink', 11)}</a>` : ''}
          ${transitBtnsHtml}
          <a class="btn-sm ${!stop.bookingUrl && !transitBtnsHtml && provider === 'apple' ? 'primary' : ''}" href="${esc(applePlaceUrl)}" target="_blank" rel="noopener noreferrer">
            ${ico('apple', 13)} Apple 地圖
          </a>
          <a class="btn-sm ${!stop.bookingUrl && !transitBtnsHtml && provider === 'google' ? 'primary' : ''}" href="${esc(googlePlaceUrl)}" target="_blank" rel="noopener noreferrer">
            ${ico('pin', 13)} Google 地圖
          </a>
          <button type="button" class="btn-sm" data-action="show-taxi-card" data-stop-id="${esc(stop.id)}" data-day="${day.dayNumber}">
            ${ico('taxi', 13)} 大字卡
          </button>
        </div>
      </div>
    `;
  }

  function renderTransitConnector(transit, prevStop, nextStop, legIndex, state) {
    const legKey = `${prevStop ? prevStop.id : 'start'}__${nextStop.id}`;
    const isExpanded = state.expandedLegs.has(legKey);
    const modeIconName = (global.MODE_ICONS && global.MODE_ICONS[transit.mode]) || 'train';
    const meta = state.trip.meta || {};
    const homeCur = state.homeCurrency || meta.homeCurrency || 'TWD';
    const rate = getRate(state);
    const fareHome = transit.fareLocal > 0 && rate > 0
      ? ` <span class="cost-home" data-fx-min="${transit.fareLocal}" data-fx-max="${transit.fareLocal}">(≈ ${global.TravelServices.formatCurrency(Math.round(transit.fareLocal * rate), homeCur)})</span>`
      : '';
    const provider = state.mapProvider;
    const isTransit = global.TravelServices.isTransitLeg(transit);
    const googleDirUrl = global.TravelServices.buildDirectionsMapUrl('google', prevStop, nextStop, transit.mode, state.mapLayerType);
    const appleDirUrl = global.TravelServices.buildDirectionsMapUrl('apple', prevStop, nextStop, transit.mode, state.mapLayerType);

    return `
      <div class="transit-connector ${isExpanded ? 'is-expanded' : ''}" data-leg-key="${esc(legKey)}">
        <button type="button" class="transit-row" data-action="toggle-leg" data-leg-key="${esc(legKey)}" data-leg-index="${legIndex}">
          <span class="transit-mode">${ico(modeIconName, 14)}</span>
          <span class="transit-summary">${esc(transit.summary || '前往下一站')}</span>
          <span class="transit-meta">
            ${transit.totalMinsText ? `<span>${esc(transit.totalMinsText)}</span>` : ''}
            ${transit.fareDisplay && transit.fareDisplay !== '—' ? `<span class="transit-fare">${esc(transit.fareDisplay)}${fareHome}</span>` : ''}
          </span>
          <span class="transit-chevron">${ico(isExpanded ? 'chevronUp' : 'chevronDown', 13)}</span>
        </button>
        ${isExpanded ? `
          <div class="transit-detail-body">
            ${transit.details ? `<p class="transit-detail-text"><strong>詳細轉乘：</strong>${esc(transit.details)}</p>` : ''}
            ${transit.alternatives ? `<p class="transit-alt-text"><strong>替代方案：</strong>${esc(transit.alternatives)}</p>` : ''}
            <div class="transit-badges-row">
              ${transit.rideMins ? `<span class="mini-badge">乘車 ${transit.rideMins} 分</span>` : ''}
              ${transit.walkMins ? `<span class="mini-badge">步行 ${transit.walkMins} 分</span>` : ''}
              ${transit.icCard ? `<span class="mini-badge ic">${ico('creditCard', 11)} 可刷 ${esc((state.trip.meta.icCard || 'IC 卡').split('（')[0])}</span>` : ''}
            </div>
            <div class="detail-actions">
              <a class="btn-sm ${provider === 'google' ? 'primary' : ''}" href="${esc(googleDirUrl)}" target="_blank" rel="noopener noreferrer">${isTransit ? `${ico('train', 13)} Google 一鍵轉乘` : `${ico('walk', 13)} Google 步行導航`}</a>
              <a class="btn-sm ${provider === 'apple' ? 'primary' : ''}" href="${esc(appleDirUrl)}" target="_blank" rel="noopener noreferrer">${isTransit ? `${ico('apple', 13)} Apple 轉乘` : `${ico('apple', 13)} Apple 步行`}</a>
            </div>
          </div>
        ` : ''}
      </div>
    `;
  }

  function filterStops(stops, state) {
    const q = (state.searchQuery || '').trim().toLowerCase();
    const tag = state.activeTagFilter;
    return stops.filter((s) => {
      if (tag && tag !== 'all') {
        const hasTag = (s.tags || []).some((t) => t.includes(tag));
        if (!hasTag) return false;
      }
      if (!q) return true;
      const hay = [
        s.title, s.localName, s.area, s.address, s.notes,
        ...(s.tags || []),
        s.transitFromPrev && s.transitFromPrev.summary,
        s.transitFromPrev && s.transitFromPrev.details
      ].filter(Boolean).join(' ').toLowerCase();
      return hay.includes(q);
    });
  }

  function renderItineraryListHtml(state) {
    const trip = state.trip;
    const days = trip.days || [];
    const activeDay = days.find((d) => d.dayNumber === state.activeDayNumber) || days[0];
    if (!activeDay) return '<div class="empty-box">尚無行程資料</div>';

    if (state.viewMode === 'timeline') {
      const stops = filterStops(activeDay.stops || [], state);
      if (stops.length === 0) {
        return '<div class="empty-box">找不到符合篩選條件的行程項目</div>';
      }
      const isFiltered = Boolean(state.searchQuery.trim() || state.activeTagFilter !== 'all');
      return stops.map((stop) => {
        const origIdx = activeDay.stops.findIndex((x) => x.id === stop.id);
        const prevStop = origIdx > 0 ? activeDay.stops[origIdx - 1] : null;
        return renderStopCard(stop, origIdx + 1, activeDay, state, {
          showTransitAbove: !isFiltered && origIdx > 0,
          prevStop,
          legIndex: origIdx - 1
        });
      }).join('');
    }
    if (state.viewMode === 'area') {
      const stops = filterStops(activeDay.stops || [], state);
      const groups = new Map();
      stops.forEach((s) => {
        const key = s.area || '其他區域';
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(s);
      });
      return Array.from(groups.entries()).map(([areaName, groupStops]) => `
        <div class="group-section">
          <div class="group-header">
            <span class="group-header-title">${ico('pin', 14)} ${esc(areaName)}</span>
            <span class="group-count">${groupStops.length} 站</span>
          </div>
          ${groupStops.map((s) => {
            const origIdx = activeDay.stops.findIndex((x) => x.id === s.id);
            const prevStop = origIdx > 0 ? activeDay.stops[origIdx - 1] : null;
            return renderStopCard(s, origIdx + 1, activeDay, state, { prevStop });
          }).join('')}
        </div>
      `).join('') || '<div class="empty-box">沒有符合條件的地點</div>';
    }
    if (state.viewMode === 'transit') {
      const stops = activeDay.stops || [];
      const legs = [];
      for (let i = 1; i < stops.length; i++) {
        if (stops[i].transitFromPrev) {
          legs.push({ prev: stops[i - 1], next: stops[i], legIndex: i - 1 });
        }
      }
      return legs.length
        ? `<div class="group-section">
            <div class="group-header">
              <span class="group-header-title">${ico('train', 14)} 第 ${activeDay.dayNumber} 天轉乘路線</span>
              <span class="group-count">${legs.length} 段</span>
            </div>
            ${legs.map(({ prev, next, legIndex }) => `
              <div class="transit-only-card">
                <div class="transit-only-route">
                  <span class="seq-mini">${legIndex + 1}</span> ${esc(prev.time)} ${esc(prev.title)}
                  <span>→</span>
                  <span class="seq-mini">${legIndex + 2}</span> ${esc(next.time)} ${esc(next.title)}
                </div>
                ${renderTransitConnector(next.transitFromPrev, prev, next, legIndex, state)}
              </div>
            `).join('')}
          </div>`
        : '<div class="empty-box">此日尚無轉乘段落資料</div>';
    }
    if (state.viewMode === 'food') {
      const allDaysToggle = state.foodScopeAllDays;
      const scopeHtml = `
        <div class="scope-toggle-bar">
          <span>顯示範圍：</span>
          <button type="button" class="filter-chip ${!allDaysToggle ? 'is-active' : ''}" data-action="set-food-scope" data-all="false">Day ${activeDay.dayNumber}</button>
          <button type="button" class="filter-chip ${allDaysToggle ? 'is-active' : ''}" data-action="set-food-scope" data-all="true">全部 ${days.length} 天</button>
        </div>
      `;
      const targetDays = allDaysToggle ? days : [activeDay];
      const foodItems = [];
      targetDays.forEach((d) => {
        (d.stops || []).forEach((s, idx) => {
          if (s.category === 'food' || /午餐|晚餐|早餐|燒肉|烏龍麵|咖哩|沾麵|壽司|餐廳/.test(s.title)) {
            const prevStop = idx > 0 ? d.stops[idx - 1] : null;
            foodItems.push({ day: d, stop: s, seq: idx + 1, prevStop });
          }
        });
      });
      return scopeHtml + (foodItems.length
        ? foodItems.map(({ day, stop, seq, prevStop }) => `
            <div class="food-day-wrap">
              ${allDaysToggle ? `<div class="food-day-badge">D${day.dayNumber} ${esc(day.dateLabel)}（${esc(day.weekday)}）</div>` : ''}
              ${renderStopCard(stop, seq, day, state, { prevStop })}
            </div>
          `).join('')
        : '<div class="empty-box">此範圍尚無餐廳資訊</div>');
    }
    if (state.viewMode === 'category') {
      const stops = filterStops(activeDay.stops || [], state);
      const groups = new Map();
      stops.forEach((s) => {
        const meta = (global.CATEGORY_META && global.CATEGORY_META[s.category]) || { iconName: 'pin', label: '其他' };
        if (!groups.has(meta.label)) groups.set(meta.label, { meta, items: [] });
        groups.get(meta.label).items.push(s);
      });
      return Array.from(groups.values()).map(({ meta, items }) => `
        <div class="group-section">
          <div class="group-header">
            <span class="group-header-title">${ico(meta.iconName, 14)} ${esc(meta.label)}</span>
            <span class="group-count">${items.length}</span>
          </div>
          ${items.map((s) => {
            const origIdx = activeDay.stops.findIndex((x) => x.id === s.id);
            const prevStop = origIdx > 0 ? activeDay.stops[origIdx - 1] : null;
            return renderStopCard(s, origIdx + 1, activeDay, state, { prevStop });
          }).join('')}
        </div>
      `).join('');
    }
    return '';
  }

  function renderItineraryPanel(state) {
    const trip = state.trip;
    const days = trip.days || [];
    const activeDay = days.find((d) => d.dayNumber === state.activeDayNumber) || days[0];
    if (!activeDay) return '<div class="empty-box">尚無行程資料</div>';

    const dayRibbonHtml = renderDayRibbonHtml(state);

    const sortModes = [
      { id: 'timeline', icon: 'clock', label: '時間線' },
      { id: 'area', icon: 'pin', label: '區域' },
      { id: 'transit', icon: 'train', label: '交通' },
      { id: 'food', icon: 'utensils', label: '餐廳' },
      { id: 'category', icon: 'tag', label: '類別' }
    ];
    const sortBarHtml = sortModes.map((m) => `
      <button type="button" class="sort-chip ${state.viewMode === m.id ? 'is-active' : ''}" data-action="set-view-mode" data-mode="${m.id}">
        ${ico(m.icon, 13)} ${m.label}
      </button>
    `).join('');

    const tagFilters = [
      { id: 'all', label: '全部' },
      { id: '訂位', label: '需訂位' },
      { id: '現金', label: '只收現金' },
      { id: '退稅', label: '可退稅' },
      { id: '日落', label: '看日落' }
    ];
    const tagBarHtml = tagFilters.map((tf) => `
      <button type="button" class="filter-chip ${state.activeTagFilter === tf.id ? 'is-active' : ''}" data-action="set-tag-filter" data-tag="${tf.id}">
        ${tf.label}
      </button>
    `).join('');

    const bodyHtml = renderItineraryListHtml(state);

    return `
      <div class="day-ribbon-wrap">
        <div class="day-ribbon">${dayRibbonHtml}</div>
      </div>
      ${renderDayHeaderBanner(activeDay, state)}
      <div class="hierarchy-controls">
        <div class="sort-bar">${sortBarHtml}</div>
        <div class="search-filter-row">
          <div class="search-box">
            <span class="search-ico">${ico('search', 14)}</span>
            <input type="search" id="itinerarySearchInput" placeholder="搜尋景點、餐廳..." value="${esc(state.searchQuery)}" />
          </div>
          <div class="expand-collapse-btns">
            <button type="button" class="btn-xs" data-action="expand-all-day">展開</button>
            <button type="button" class="btn-xs" data-action="collapse-all-day">收合</button>
          </div>
        </div>
        <div class="filter-bar">${tagBarHtml}</div>
      </div>
      <div class="itinerary-list" id="itineraryListContainer">
        ${bodyHtml}
      </div>
    `;
  }

  function renderInfoPanel(state) {
    const trip = state.trip;
    const flights = trip.flights || [];
    const hotels = trip.accommodations || [];
    const meta = trip.meta || {};

    const flightsHtml = flights.map((f) => {
      const dirLabel = f.direction === 'outbound' ? '去程航班' : '回程航班';
      return `
        <div class="boarding-card">
          <div class="bc-head">
            <span class="bc-dir">${ico('plane', 14)} ${dirLabel}</span>
            <span class="bc-date">${esc(f.dateLabel || f.date)}</span>
          </div>
          <div class="bc-body">
            <div class="bc-route">
              <div class="bc-port">
                <div class="bc-code">${esc(f.departureCode || 'DEP')}</div>
                <div class="bc-name">${esc(f.departureAirport)}</div>
                <div class="bc-time">${esc(f.departureTime || '--:--')}</div>
                <div class="bc-term">${esc(f.departureTerminal || '')}</div>
              </div>
              <div class="bc-plane">
                <div class="bc-flightno">${esc(f.airline || '')} ${esc(f.flightNumber || '')}</div>
                <div class="bc-flight-line"><span class="bc-dash"></span>${ico('plane', 15)}<span class="bc-dash"></span></div>
              </div>
              <div class="bc-port right">
                <div class="bc-code">${esc(f.arrivalCode || 'ARR')}</div>
                <div class="bc-name">${esc(f.arrivalAirport)}</div>
                <div class="bc-time">${esc(f.arrivalTime || '--:--')}</div>
                <div class="bc-term">${esc(f.arrivalTerminal || '')}</div>
              </div>
            </div>
            ${f.checkInNote ? `<div class="bc-note">${esc(f.checkInNote)}</div>` : ''}
            ${f.baggageNote ? `<div class="bc-sub">${esc(f.baggageNote)} · 訂位代號：${esc(f.bookingRef || '待補')}</div>` : ''}
          </div>
        </div>
      `;
    }).join('');

    const hotelsHtml = hotels.map((h) => {
      const appleUrl = global.TravelServices.buildPlaceMapUrl('apple', h, state.mapLayerType);
      const googleUrl = global.TravelServices.buildPlaceMapUrl('google', h, state.mapLayerType);
      return `
        <div class="info-card">
          <div class="ic-head">
            <div>
              <div class="ic-badge">${ico('hotel', 12)} 住宿飯店 · ${h.nights || ''} 晚</div>
              <h3 class="ic-title">${esc(h.name)}</h3>
              ${h.localName ? `<div class="ic-local">${esc(h.localName)}</div>` : ''}
            </div>
          </div>
          <div class="ic-grid">
            <div><span class="lbl">入住</span><strong>${esc(h.checkInDate)} ${esc(h.checkInTime)}</strong></div>
            <div><span class="lbl">退房</span><strong>${esc(h.checkOutDate)} ${esc(h.checkOutTime)}</strong></div>
          </div>
          <div class="ic-row">${ico('pin', 13)} <span>${esc(h.address)}</span></div>
          ${h.nearestStation ? `<div class="ic-row">${ico('train', 13)} <span>${esc(h.nearestStation)}</span></div>` : ''}
          ${(h.notes || []).length ? `<ul class="ic-notes">${h.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}
          <div class="detail-actions">
            <a class="btn-sm ${state.mapProvider === 'apple' ? 'primary' : ''}" href="${esc(appleUrl)}" target="_blank" rel="noopener noreferrer">${ico('apple', 13)} Apple 地圖</a>
            <a class="btn-sm ${state.mapProvider === 'google' ? 'primary' : ''}" href="${esc(googleUrl)}" target="_blank" rel="noopener noreferrer">${ico('pin', 13)} Google 地圖</a>
            <button type="button" class="btn-sm" data-action="show-hotel-taxi-card">${ico('taxi', 13)} 大字卡</button>
          </div>
        </div>
      `;
    }).join('');

    const notesHtml = (meta.generalNotes || []).map((n) => `<li>${esc(n)}</li>`).join('');
    const emergencyHtml = (meta.emergencyInfo || []).map((e) => `
      <div class="emg-item"><span>${esc(e.label)}</span><strong>${esc(e.value)}</strong></div>
    `).join('');

    return `
      <div class="panel-scroll-inner">
        <h3 class="section-heading">${ico('plane', 16)} 航班與機票資訊</h3>
        ${flightsHtml || '<div class="empty-box">尚無航班資料</div>'}

        <h3 class="section-heading">${ico('hotel', 16)} 住宿地點資訊</h3>
        ${hotelsHtml || '<div class="empty-box">尚無住宿資料</div>'}

        <h3 class="section-heading">${ico('creditCard', 16)} 交通卡與行前備註</h3>
        <div class="info-card">
          ${meta.icCard ? `<div class="ic-card-pill">${ico('creditCard', 14)} ${esc(meta.icCard)}</div>` : ''}
          <ul class="ic-notes">${notesHtml}</ul>
        </div>

        ${emergencyHtml ? `<h3 class="section-heading">${ico('phone', 16)} 當地緊急聯絡</h3><div class="emg-grid">${emergencyHtml}</div>` : ''}
      </div>
    `;
  }

  function renderChecklistsPanel(state) {
    const trip = state.trip;
    const bookings = trip.bookingsChecklist || [];
    const unscheduled = trip.unscheduledSpots || [];

    const statusCycle = { pending: '待搶票/訂位', open: '已開賣快訂', booked: '已訂好' };

    const bookingsHtml = bookings.map((b) => {
      const currentStatus = state.bookingStatuses[b.id] || b.status || 'pending';
      const prov = b.provider || (/klook\.com/i.test(b.link || '') ? 'Klook' : '官網');
      const isKlook = prov === 'Klook';
      const jumpLabel = b.relatedStopId
        ? `前往 Day ${b.relatedDay}・該地點行程`
        : (b.relatedDay ? `前往 Day ${b.relatedDay} 行程` : '');
      return `
        <div class="booking-card status-${esc(currentStatus)}">
          <div class="bk-top">
            <span class="bk-date">${esc(b.date || '')}</span>
            <button type="button" class="bk-status-btn status-${esc(currentStatus)}" data-action="cycle-booking-status" data-booking-id="${esc(b.id)}">
              ${esc(statusCycle[currentStatus] || '待訂')} ↻
            </button>
          </div>
          <h4 class="bk-title">${esc(b.title)}</h4>
          ${b.openTimeNote ? `<div class="bk-open">${ico('bell', 13)} ${esc(b.openTimeNote)}</div>` : ''}
          ${b.detail ? `<p class="bk-detail">${esc(b.detail)}</p>` : ''}
          <div class="detail-actions">
            ${b.relatedDay ? `<button type="button" class="btn-xs primary" data-action="jump-to-stop" data-day="${b.relatedDay}" data-stop-id="${esc(b.relatedStopId || '')}">${ico('pin', 11)} ${esc(jumpLabel)}</button>` : ''}
            ${b.link ? `<a class="btn-xs ${isKlook ? 'btn-klook' : ''}" href="${esc(b.link)}" target="_blank" rel="noopener noreferrer">${isKlook ? 'Klook 訂票/訂位' : `前往 ${esc(prov)}`} ${ico('externalLink', 11)}</a>` : ''}
            ${b.fallbackLink ? `<a class="btn-xs" href="${esc(b.fallbackLink)}" target="_blank" rel="noopener noreferrer">備用訂票 ${ico('externalLink', 11)}</a>` : ''}
          </div>
        </div>
      `;
    }).join('');

    const unscheduledHtml = unscheduled.map((u) => `
      <div class="backup-spot-card">
        <div class="bs-head">
          <h4>${esc(u.title)}</h4>
          <span class="bs-area">${ico('pin', 12)} ${esc(u.area || '待確認')}</span>
        </div>
        <div class="bs-row"><strong>原因：</strong>${esc(u.reason || '')}</div>
        ${u.replacementFor ? `<div class="bs-row"><strong>可替換：</strong>${esc(u.replacementFor)}</div>` : ''}
        ${u.notes ? `<div class="bs-note">${esc(u.notes)}</div>` : ''}
        <div class="detail-actions">
          ${Number.isFinite(u.lat) && Number.isFinite(u.lng)
            ? `<a class="btn-xs" href="${esc(global.TravelServices.buildPlaceMapUrl('apple', u, state.mapLayerType))}" target="_blank" rel="noopener noreferrer">${ico('apple', 12)} Apple 地圖</a>
               <a class="btn-xs" href="${esc(global.TravelServices.buildPlaceMapUrl('google', u, state.mapLayerType))}" target="_blank" rel="noopener noreferrer">${ico('pin', 12)} Google 地圖</a>`
            : ''}
        </div>
      </div>
    `).join('');

    return `
      <div class="panel-scroll-inner">
        <h3 class="section-heading">${ico('ticket', 16)} 行前必訂清單</h3>
        <div class="checklist-stack">${bookingsHtml || '<div class="empty-box">無待訂清單</div>'}</div>

        <h3 class="section-heading">${ico('bookmark', 16)} 沒排進去的備案名單</h3>
        <div class="checklist-stack">${unscheduledHtml || '<div class="empty-box">無備案景點</div>'}</div>
      </div>
    `;
  }

  function renderBudgetPanel(state) {
    const trip = state.trip;
    const meta = trip.meta || {};
    const localCur = meta.localCurrency || 'JPY';
    const homeCur = state.homeCurrency || meta.homeCurrency || 'TWD';
    const rate = getRate(state);
    const travelers = state.travelers || meta.travelers || 1;

    const cats = {
      transport: { icon: 'train', label: '大眾運輸交通', min: 0, max: 0 },
      food: { icon: 'utensils', label: '餐廳與美食', min: 0, max: 0 },
      ticket: { icon: 'ticket', label: '門票與景點', min: 0, max: 0 },
      shopping: { icon: 'shoppingBag', label: '逛街採買（已標示）', min: 0, max: 0 },
      hotel: { icon: 'hotel', label: '住宿費用（已標示）', min: 0, max: 0 },
      other: { icon: 'sparkles', label: '其他', min: 0, max: 0 }
    };

    const perDayTotals = (trip.days || []).map((d) => {
      let dMin = 0;
      let dMax = 0;
      (d.stops || []).forEach((s) => {
        const sMin = Number(s.costLocalMin || 0);
        const sMax = Number(s.costLocalMax || sMin);
        dMin += sMin;
        dMax += sMax;
        const cKey = cats[s.costCategory] ? s.costCategory : 'other';
        cats[cKey].min += sMin;
        cats[cKey].max += sMax;
      });
      return { day: d, min: dMin, max: dMax };
    });

    const totalMin = perDayTotals.reduce((a, b) => a + b.min, 0) * travelers;
    const totalMax = perDayTotals.reduce((a, b) => a + b.max, 0) * travelers;
    const grandHomeMin = Math.round(totalMin * rate);
    const grandHomeMax = Math.round(totalMax * rate);

    const catRows = Object.entries(cats)
      .filter(([, v]) => v.max > 0)
      .map(([, v]) => {
        const cMin = v.min * travelers;
        const cMax = v.max * travelers;
        const pct = totalMax > 0 ? Math.round((cMax / totalMax) * 100) : 0;
        const homeStr = `≈ ${global.TravelServices.formatCurrency(Math.round(cMin * rate), homeCur)}–${global.TravelServices.formatCurrency(Math.round(cMax * rate), homeCur).replace(/^[^\d]+/, '')}`;
        return `
          <div class="budget-cat-row">
            <div class="bcr-head">
              <span class="bcr-head-lbl">${ico(v.icon, 14)} ${v.label}</span>
              <span><strong>${global.TravelServices.formatCurrency(cMin, localCur)}–${global.TravelServices.formatCurrency(cMax, localCur).replace(/^[^\d]+/, '')}</strong> <small>${homeStr}</small></span>
            </div>
            <div class="bcr-bar-bg"><div class="bcr-bar-fill" style="width:${Math.max(4, pct)}%"></div></div>
          </div>
        `;
      }).join('');

    const dayRows = perDayTotals.map(({ day, min, max }) => {
      const m1 = min * travelers;
      const m2 = max * travelers;
      const avgHome = Math.round(((m1 + m2) / 2) * rate);
      return `
        <button type="button" class="budget-day-row" data-action="jump-to-day" data-day="${day.dayNumber}">
          <span><strong>D${day.dayNumber}</strong> ${esc(day.dateLabel)} ${esc(day.title)}</span>
          <span class="bdr-amt">
            <strong>${global.TravelServices.formatCurrency(m1, localCur)}${m2 > m1 ? '–' + global.TravelServices.formatCurrency(m2, localCur).replace(/^[^\d]+/, '') : ''}</strong>
            <small>≈ ${global.TravelServices.formatCurrency(avgHome, homeCur)}</small>
          </span>
        </button>
      `;
    }).join('');

    return `
      <div class="panel-scroll-inner">
        <div class="budget-summary-hero">
          <div class="bsh-top">
            <div>
              <div class="bsh-label">預估已知總花費（即時匯率連動）</div>
              <div class="bsh-main">
                ${global.TravelServices.formatCurrency(totalMin, localCur)} – ${global.TravelServices.formatCurrency(totalMax, localCur)}
              </div>
              <div class="bsh-home">
                ≈ ${global.TravelServices.formatCurrency(grandHomeMin, homeCur)} – ${global.TravelServices.formatCurrency(grandHomeMax, homeCur)}
                <span class="bsh-rate">（1 ${localCur} ≈ ${rate.toFixed(4)} ${homeCur}）</span>
              </div>
            </div>
            <div class="traveler-stepper">
              <span class="ts-lbl">人數</span>
              <div class="ts-ctrl">
                <button type="button" data-action="change-travelers" data-delta="-1">−</button>
                <strong>${travelers}</strong>
                <button type="button" data-action="change-travelers" data-delta="1">+</button>
              </div>
            </div>
          </div>
          <div class="bsh-actions">
            <button type="button" class="btn-sm primary" data-action="open-fx-modal">${ico('currency', 14)} 換匯＆退稅試算</button>
          </div>
        </div>

        <h3 class="section-heading">${ico('wallet', 16)} 花費類別佔比</h3>
        <div class="info-card">${catRows || '<div class="empty-box">尚無花費數據</div>'}</div>

        <h3 class="section-heading">${ico('calendar', 16)} 每日預估花費</h3>
        <div class="budget-day-list">${dayRows}</div>
      </div>
    `;
  }

  function renderMapSideDrawer(state) {
    const trip = state.trip;
    const days = trip.days || [];
    const activeDay = days.find((d) => d.dayNumber === state.activeDayNumber) || days[0];
    if (!activeDay) return '';

    const stops = activeDay.stops || [];
    const provider = state.mapProvider;

    if (typeof state.selectedLegIndex === 'number' && stops[state.selectedLegIndex] && stops[state.selectedLegIndex + 1]) {
      const from = stops[state.selectedLegIndex];
      const to = stops[state.selectedLegIndex + 1];
      const tr = to.transitFromPrev || {};
      const modeIconName = (global.MODE_ICONS && global.MODE_ICONS[tr.mode]) || 'train';
      const isTransit = global.TravelServices.isTransitLeg(tr);
      const googleDirUrl = global.TravelServices.buildDirectionsMapUrl('google', from, to, tr.mode, state.mapLayerType);
      const appleDirUrl = global.TravelServices.buildDirectionsMapUrl('apple', from, to, tr.mode, state.mapLayerType);
      const rate = getRate(state);
      const homeCur = state.homeCurrency || trip.meta.homeCurrency || 'TWD';
      const fareHome = tr.fareLocal > 0
        ? `<span class="cost-home" data-fx-min="${tr.fareLocal}" data-fx-max="${tr.fareLocal}">(≈ ${global.TravelServices.formatCurrency(Math.round(tr.fareLocal * rate), homeCur)})</span>`
        : '';

      return `
        <div class="msd-inner is-transit">
          <div class="msd-header">
            <span class="mfc-badge transit">${ico(modeIconName, 13)} 轉乘 · 第 ${state.selectedLegIndex + 1} → ${state.selectedLegIndex + 2} 站</span>
            <button type="button" class="mfc-close" data-action="close-map-overlay" aria-label="關閉側邊欄">${ico('close', 14)}</button>
          </div>

          <div class="msd-scroll">
            <h3 class="msd-title">${esc(from.title)} → ${esc(to.title)}</h3>
            <div class="msd-route-box">
              <div class="msd-route-summary">${esc(tr.summary || '')}</div>
              <div class="mfc-meta-pills">
                ${tr.totalMinsText ? `<span>${ico('clock', 12)} ${esc(tr.totalMinsText)}</span>` : ''}
                ${tr.fareDisplay && tr.fareDisplay !== '—' ? `<span>${esc(tr.fareDisplay)} ${fareHome}</span>` : ''}
              </div>
            </div>

            ${tr.details ? `<div class="msd-section"><div class="msd-label">轉乘步驟</div><p class="msd-text">${esc(tr.details)}</p></div>` : ''}
            ${tr.alternatives ? `<div class="msd-section"><div class="msd-label">替代方案</div><p class="msd-text">${esc(tr.alternatives)}</p></div>` : ''}

            <div class="transit-badges-row">
              ${tr.rideMins ? `<span class="mini-badge">乘車 ${tr.rideMins} 分</span>` : ''}
              ${tr.walkMins ? `<span class="mini-badge">步行 ${tr.walkMins} 分</span>` : ''}
              ${tr.icCard ? `<span class="mini-badge ic">${ico('creditCard', 11)} 可刷 ${esc((trip.meta.icCard || 'IC 卡').split('（')[0])}</span>` : ''}
            </div>

            <div class="msd-actions-grid">
              <a class="btn-sm ${provider === 'google' ? 'primary' : ''}" href="${esc(googleDirUrl)}" target="_blank" rel="noopener noreferrer">${isTransit ? `${ico('train', 13)} Google 一鍵轉乘` : `${ico('walk', 13)} Google 步行`}</a>
              <a class="btn-sm ${provider === 'apple' ? 'primary' : ''}" href="${esc(appleDirUrl)}" target="_blank" rel="noopener noreferrer">${isTransit ? `${ico('apple', 13)} Apple 轉乘` : `${ico('apple', 13)} Apple 步行`}</a>
              <button type="button" class="btn-sm" data-action="select-stop" data-stop-id="${esc(from.id)}">第 ${state.selectedLegIndex + 1} 站</button>
              <button type="button" class="btn-sm" data-action="select-stop" data-stop-id="${esc(to.id)}">第 ${state.selectedLegIndex + 2} 站</button>
            </div>
          </div>
        </div>
      `;
    }

    if (state.selectedStopId) {
      const idx = stops.findIndex((s) => s.id === state.selectedStopId);
      if (idx >= 0) {
        const stop = stops[idx];
        const cat = (global.CATEGORY_META && global.CATEGORY_META[stop.category]) || { iconName: 'pin', color: '#3264FF', label: '行程' };
        const applePlaceUrl = global.TravelServices.buildPlaceMapUrl('apple', stop, state.mapLayerType);
        const googlePlaceUrl = global.TravelServices.buildPlaceMapUrl('google', stop, state.mapLayerType);
        const prevStop = idx > 0 ? stops[idx - 1] : null;
        const nextStop = idx < stops.length - 1 ? stops[idx + 1] : null;
        const isDone = state.completedStops.has(stop.id);
        const priceHtml = costStackHtml(stop.costLocalMin, stop.costLocalMax, stop.costDisplay, state);

        let transitBtnsHtml = '';
        if (prevStop && stop.transitFromPrev) {
          const tr = stop.transitFromPrev;
          const isTransit = global.TravelServices.isTransitLeg(tr);
          const googleDirUrl = global.TravelServices.buildDirectionsMapUrl('google', prevStop, stop, tr.mode, state.mapLayerType);
          const appleDirUrl = global.TravelServices.buildDirectionsMapUrl('apple', prevStop, stop, tr.mode, state.mapLayerType);
          transitBtnsHtml = `
            <a class="btn-sm ${provider === 'google' ? 'primary' : ''}" href="${esc(googleDirUrl)}" target="_blank" rel="noopener noreferrer">${isTransit ? `${ico('train', 13)} Google 一鍵轉乘` : `${ico('walk', 13)} Google 步行`}</a>
            <a class="btn-sm ${provider === 'apple' ? 'primary' : ''}" href="${esc(appleDirUrl)}" target="_blank" rel="noopener noreferrer">${isTransit ? `${ico('apple', 13)} Apple 轉乘` : `${ico('apple', 13)} Apple 步行`}</a>
          `;
        }

        const tagsHtml = (stop.tags || []).map((t) => {
          const warn = /現金|訂位|護照|休|排隊|開賣|搶/.test(t);
          return `<span class="tag-pill ${warn ? 'is-warn' : ''}">${esc(t)}</span>`;
        }).join('');

        const backupHtml = stop.backupOption
          ? `<div class="detail-backup-box">
              <div class="detail-backup-head">${ico('swap', 13)} 備案選項：<strong>${esc(stop.backupOption.title)}</strong></div>
              <div class="detail-backup-note">${esc(stop.backupOption.note || '')}</div>
              ${Number.isFinite(stop.backupOption.lat) ? `
                <div class="detail-actions">
                  <a class="btn-xs" href="${esc(global.TravelServices.buildPlaceMapUrl('apple', stop.backupOption, state.mapLayerType))}" target="_blank" rel="noopener noreferrer">${ico('apple', 12)} Apple 地圖</a>
                  <a class="btn-xs" href="${esc(global.TravelServices.buildPlaceMapUrl('google', stop.backupOption, state.mapLayerType))}" target="_blank" rel="noopener noreferrer">${ico('pin', 12)} Google 地圖</a>
                </div>
              ` : ''}
            </div>`
          : '';

        const prevTransitHtml = stop.transitFromPrev
          ? `<button type="button" class="msd-leg-link" data-action="locate-leg" data-leg-index="${idx - 1}">
              <span>${ico('train', 13)} 前段：${esc(stop.transitFromPrev.summary)}</span>
              <small>${esc(stop.transitFromPrev.totalMinsText || '')} ▸</small>
            </button>`
          : '';

        const nextLegHtml = nextStop && nextStop.transitFromPrev
          ? `<button type="button" class="msd-leg-link next" data-action="locate-leg" data-leg-index="${idx}">
              <span>${ico('route', 13)} 下一站（${esc(nextStop.title)}）</span>
              <small>${esc(nextStop.transitFromPrev.totalMinsText || '')} ▸</small>
            </button>`
          : '';

        return `
          <div class="msd-inner">
            <div class="msd-header">
              <span class="mfc-badge" style="background:${cat.color}">
                D${activeDay.dayNumber} · ${idx + 1}/${stops.length} · ${esc(stop.time)}
              </span>
              <div class="mfc-stepper">
                <button type="button" ${!prevStop ? 'disabled' : ''} data-action="select-stop" data-stop-id="${prevStop ? esc(prevStop.id) : ''}" title="上一站">${ico('chevronLeft', 14)}</button>
                <button type="button" ${!nextStop ? 'disabled' : ''} data-action="select-stop" data-stop-id="${nextStop ? esc(nextStop.id) : ''}" title="下一站">${ico('chevronRight', 14)}</button>
                <button type="button" class="mfc-close" data-action="close-map-overlay" aria-label="關閉側邊欄">${ico('close', 14)}</button>
              </div>
            </div>

            <div class="msd-scroll">
              <div class="msd-title-row">
                <h3 class="msd-title">${ico(cat.iconName, 18)} <span>${esc(stop.title)}</span></h3>
                <button type="button" class="msd-done-btn ${isDone ? 'is-done' : ''}" data-action="toggle-done" data-stop-id="${esc(stop.id)}">
                  ${isDone ? `${ico('check', 12)} 已完成` : '完成'}
                </button>
              </div>
              ${stop.localName ? `<div class="msd-local-name">${esc(stop.localName)}</div>` : ''}

              <div class="msd-meta-line">
                ${stop.area ? `<span class="msd-area">${ico('pin', 13)} ${esc(stop.area)}</span>` : ''}
                ${priceHtml}
              </div>

              ${tagsHtml ? `<div class="stop-tags">${tagsHtml}</div>` : ''}

              ${prevTransitHtml}

              <div class="msd-info-list">
                ${stop.address ? `<div class="detail-row"><span class="dl">地址</span><span class="dv">${esc(stop.address)} <button type="button" class="btn-inline-copy" data-action="copy-text" data-text="${esc(stop.localAddress || stop.address)}">${ico('copy', 11)} 複製</button></span></div>` : ''}
                ${stop.openingHours ? `<div class="detail-row"><span class="dl">時間</span><span class="dv">${esc(stop.openingHours)}${stop.closedDays ? `（休：${esc(stop.closedDays)}）` : ''}</span></div>` : ''}
                ${stop.costDisplay ? `<div class="detail-row"><span class="dl">花費</span><span class="dv">${esc(stop.costDisplay)}</span></div>` : ''}
              </div>

              ${stop.notes ? `<div class="msd-section"><div class="msd-label">重點備註</div><div class="detail-notes">${esc(stop.notes)}</div></div>` : ''}

              ${backupHtml}
              ${nextLegHtml}

              <div class="msd-actions-grid">
                ${stop.bookingUrl ? `<a class="btn-sm ${stop.bookingProvider === 'Klook' ? 'btn-klook' : 'primary'}" href="${esc(stop.bookingUrl)}" target="_blank" rel="noopener noreferrer">${ico('ticket', 13)} ${esc(stop.bookingProvider || '訂票')}預訂</a>` : ''}
                ${transitBtnsHtml}
                <a class="btn-sm ${!stop.bookingUrl && !transitBtnsHtml && provider === 'apple' ? 'primary' : ''}" href="${esc(applePlaceUrl)}" target="_blank" rel="noopener noreferrer">${ico('apple', 13)} Apple 地圖</a>
                <a class="btn-sm ${!stop.bookingUrl && !transitBtnsHtml && provider === 'google' ? 'primary' : ''}" href="${esc(googlePlaceUrl)}" target="_blank" rel="noopener noreferrer">${ico('pin', 13)} Google 地圖</a>
                <button type="button" class="btn-sm" data-action="show-taxi-card" data-stop-id="${esc(stop.id)}" data-day="${activeDay.dayNumber}">${ico('taxi', 13)} 大字卡</button>
              </div>
            </div>
          </div>
        `;
      }
    }

    return '';
  }

  global.TravelUI = {
    esc,
    getRate,
    renderDayRibbonHtml,
    renderInlineWeatherStrip,
    renderItineraryListHtml,
    renderItineraryPanel,
    renderInfoPanel,
    renderChecklistsPanel,
    renderBudgetPanel,
    renderMapSideDrawer
  };
})(window);
