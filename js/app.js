/**
 * Main Application Controller
 */
(function (global) {
  'use strict';

  const STORAGE_KEY = 'travel_tpl_state_v1';
  const TRIPS_KEY = 'travel_tpl_saved_trips_v1';

  const deviceInfo = global.TravelServices.detectDeviceInfo();

  const state = {
    trip: null,
    savedTrips: [],
    activeTripId: '',
    activeDayNumber: 1,
    activeDesktopTab: 'itinerary', // itinerary | info | checklists | budget
    activeMobileTab: 'itinerary',  // itinerary | map | info | tools
    tabletMapExpanded: false,
    viewMode: 'timeline',          // timeline | area | transit | food | category
    foodScopeAllDays: false,
    activeTagFilter: 'all',
    searchQuery: '',
    expandedStops: new Set(),
    expandedLegs: new Set(),
    completedStops: new Set(),
    bookingStatuses: {},
    selectedStopId: null,
    selectedLegIndex: null,
    mapProvider: deviceInfo.defaultMapProvider, // apple | google
    mapProviderManual: false,
    mapLayerType: 'default',       // default | satellite (always defaults to standard map)
    showMapLabels: false,
    showMapLabelsUserSet: false,
    showAllDaysOnMap: false,
    homeCurrency: 'TWD',
    travelers: 1,
    fx: null,
    weatherByKey: {},
    toastTimer: null
  };

  let mapCtrl = null;
  let fxPollTimer = null;
  let activeFxModalUpdater = null;

  function loadPersistedState() {
    try {
      const savedTripsRaw = localStorage.getItem(TRIPS_KEY);
      if (savedTripsRaw) {
        const parsed = JSON.parse(savedTripsRaw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          state.savedTrips = parsed;
        }
      }
    } catch {
      state.savedTrips = [];
    }

    if (state.savedTrips.length === 0 && global.DEFAULT_TRIP_DATA) {
      state.savedTrips = [deepClone(global.DEFAULT_TRIP_DATA)];
    } else if (global.DEFAULT_TRIP_DATA && global.DEFAULT_TRIP_DATA.meta) {
      const def = global.DEFAULT_TRIP_DATA;
      const defVer = Number(def.meta.dataVersion || 0);
      const idx = state.savedTrips.findIndex((t) => t.meta && t.meta.id === def.meta.id);
      if (idx >= 0) {
        const curVer = Number((state.savedTrips[idx].meta && state.savedTrips[idx].meta.dataVersion) || 0);
        if (curVer < defVer) {
          state.savedTrips[idx] = deepClone(def);
        }
      }
    }

    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const s = JSON.parse(raw);
        if (s.activeTripId) state.activeTripId = s.activeTripId;
        if (s.activeDayNumber) state.activeDayNumber = s.activeDayNumber;
        if (s.mapProviderManual && (s.mapProvider === 'apple' || s.mapProvider === 'google')) {
          state.mapProvider = s.mapProvider;
          state.mapProviderManual = true;
        }
        if (s.mapLayerType === 'default' || s.mapLayerType === 'satellite') {
          state.mapLayerType = s.mapLayerType;
        }
        if (Array.isArray(s.completedStops)) state.completedStops = new Set(s.completedStops);
        if (s.bookingStatuses && typeof s.bookingStatuses === 'object') state.bookingStatuses = s.bookingStatuses;
        if (s.homeCurrency) state.homeCurrency = s.homeCurrency;
        if (Number.isInteger(s.travelers) && s.travelers >= 1) state.travelers = s.travelers;
        if (s.showMapLabelsUserSet && typeof s.showMapLabels === 'boolean') {
          state.showMapLabels = s.showMapLabels;
          state.showMapLabelsUserSet = true;
        }
      }
    } catch {
      // ignore
    }

    const foundTrip = state.savedTrips.find((t) => t.meta && t.meta.id === state.activeTripId) || state.savedTrips[0];
    state.trip = foundTrip || deepClone(global.DEFAULT_TRIP_DATA);
    state.activeTripId = (state.trip.meta && state.trip.meta.id) || 'default';
    if (!state.homeCurrency && state.trip.meta && state.trip.meta.homeCurrency) {
      state.homeCurrency = state.trip.meta.homeCurrency;
    }
  }

  function persistState() {
    try {
      localStorage.setItem(TRIPS_KEY, JSON.stringify(state.savedTrips));
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        activeTripId: state.activeTripId,
        activeDayNumber: state.activeDayNumber,
        mapProvider: state.mapProvider,
        mapProviderManual: state.mapProviderManual,
        mapLayerType: state.mapLayerType,
        completedStops: Array.from(state.completedStops),
        bookingStatuses: state.bookingStatuses,
        homeCurrency: state.homeCurrency,
        travelers: state.travelers,
        showMapLabels: state.showMapLabels,
        showMapLabelsUserSet: state.showMapLabelsUserSet
      }));
    } catch {
      // ignore
    }
  }

  function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function showToast(msg) {
    const el = document.getElementById('toastBanner');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('is-visible');
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => el.classList.remove('is-visible'), 2600);
  }

  function ico(name, size = 14) {
    return global.TravelIcons ? global.TravelIcons.svg(name, size) : '';
  }

  function updateClocks() {
    const meta = (state.trip && state.trip.meta) || {};
    const destTz = meta.timezone || 'Asia/Tokyo';
    const homeTz = meta.homeTimezone || 'Asia/Taipei';
    const destTime = global.TravelServices.formatTimeInZone(destTz);
    const homeTime = global.TravelServices.formatTimeInZone(homeTz);
    const clockEl = document.getElementById('headerClockPill');
    if (clockEl) {
      const destShort = (meta.destination || '當地').split('・')[0];
      clockEl.innerHTML = `${ico('clock', 13)} <span class="clk-dest">${global.TravelUI.esc(destShort)} <strong>${destTime}</strong></span>`;
      clockEl.title = `${destShort} ${destTime}｜本國 ${homeTime}`;
    }
  }

  function updateHeaderPills() {
    const meta = (state.trip && state.trip.meta) || {};
    const titleEl = document.getElementById('appTripTitle');
    const subEl = document.getElementById('appTripSubtitle');
    if (titleEl) titleEl.textContent = meta.title || '旅遊行程模板';
    if (subEl) subEl.textContent = meta.subtitle || meta.destination || '';

    // Map provider switcher
    const appleBtn = document.getElementById('btnProviderApple');
    const googleBtn = document.getElementById('btnProviderGoogle');
    if (appleBtn) appleBtn.classList.toggle('is-active', state.mapProvider === 'apple');
    if (googleBtn) googleBtn.classList.toggle('is-active', state.mapProvider === 'google');

    // Quick FX pill (1-second auto-sync in background; concise display)
    const fxPill = document.getElementById('headerFxPill');
    if (fxPill) {
      const localCur = meta.localCurrency || 'JPY';
      const homeCur = state.homeCurrency || meta.homeCurrency || 'TWD';
      const rate = global.TravelUI.getRate(state);
      const liveDot = state.fx && state.fx.isLive ? '<span class="live-dot" aria-hidden="true"></span>' : '<span class="live-dot" style="background:#FF9500" aria-hidden="true"></span>';
      const syncClock = state.fx && state.fx.syncedAt ? state.fx.syncedAt : '--:--:--';
      fxPill.innerHTML = `${liveDot} 1 ${localCur} ≈ <strong>${rate.toFixed(rate < 1 ? 4 : 3)}</strong> ${homeCur}`;
      fxPill.title = `每秒自動同步最新匯率（最後同步 ${syncClock}）`;
    }

    // Map layer switcher (預設地圖 vs 衛星圖)
    const defLayerBtn = document.getElementById('btnLayerDefault');
    const satLayerBtn = document.getElementById('btnLayerSatellite');
    if (defLayerBtn) defLayerBtn.classList.toggle('is-active', state.mapLayerType !== 'satellite');
    if (satLayerBtn) satLayerBtn.classList.toggle('is-active', state.mapLayerType === 'satellite');

    // Quick Weather pill for active trip date only (never shows today's weather as substitute)
    const weatherPill = document.getElementById('headerWeatherPill');
    if (weatherPill) {
      const day = getActiveDay();
      if (day && day.weatherCoords) {
        const key = `${Number(day.weatherCoords.lat).toFixed(2)},${Number(day.weatherCoords.lng).toFixed(2)}`;
        const w = state.weatherByKey[key];
        const dayForecast = w && w.byDate && day.date ? w.byDate[day.date] : null;
        if (dayForecast) {
          const info = global.TravelServices.getWmoInfo(dayForecast.weatherCode);
          const wIcon = global.TravelIcons ? global.TravelIcons.wmoToIconName(dayForecast.weatherCode) : 'sun';
          weatherPill.innerHTML = `${ico(wIcon, 14)} <strong>${Math.round(dayForecast.tempMin)}–${Math.round(dayForecast.tempMax)}°C</strong>`;
          weatherPill.title = `${day.dateLabel}（${day.weatherCoords.name}）：${info.label}（${dayForecast.agency || 'JMA'}）`;
        } else {
          weatherPill.innerHTML = `${ico('cloudSun', 14)} <span>旅遊天氣（尚未發布）</span>`;
          weatherPill.title = `${day.dateLabel}（${day.weatherCoords.name}）權威氣象預報尚未發布`;
        }
      }
    }

    // Map toolbar state
    const lblBtn = document.getElementById('btnMapLabels');
    if (lblBtn) lblBtn.classList.toggle('is-active', state.showMapLabels);
    const allBtn = document.getElementById('btnMapAllDays');
    if (allBtn) allBtn.classList.toggle('is-active', state.showAllDaysOnMap);
  }

  function getActiveDay() {
    const days = (state.trip && state.trip.days) || [];
    return days.find((d) => d.dayNumber === state.activeDayNumber) || days[0];
  }

  function updateItineraryListOnly() {
    const container = document.getElementById('itineraryListContainer');
    if (container && global.TravelUI && typeof global.TravelUI.renderItineraryListHtml === 'function') {
      container.innerHTML = global.TravelUI.renderItineraryListHtml(state);
    }
  }

  function renderSidebar() {
    const body = document.getElementById('sidebarContent');
    if (!body) return;

    // Update desktop nav active state
    document.querySelectorAll('.desktop-tab-btn').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.tab === state.activeDesktopTab);
    });

    if (state.activeDesktopTab === 'itinerary') {
      body.innerHTML = global.TravelUI.renderItineraryPanel(state);
    } else if (state.activeDesktopTab === 'info') {
      body.innerHTML = global.TravelUI.renderInfoPanel(state);
    } else if (state.activeDesktopTab === 'checklists') {
      body.innerHTML = global.TravelUI.renderChecklistsPanel(state);
    } else if (state.activeDesktopTab === 'budget') {
      body.innerHTML = global.TravelUI.renderBudgetPanel(state);
    }

    const searchInput = document.getElementById('itinerarySearchInput');
    if (searchInput) {
      let isImeComposing = false;
      searchInput.addEventListener('compositionstart', () => {
        isImeComposing = true;
      });
      searchInput.addEventListener('compositionend', (e) => {
        isImeComposing = false;
        state.searchQuery = e.target.value;
        updateItineraryListOnly();
      });
      searchInput.addEventListener('input', (e) => {
        if (isImeComposing || e.isComposing) return;
        state.searchQuery = e.target.value;
        updateItineraryListOnly();
      });
      searchInput.addEventListener('search', (e) => {
        if (e.target.value === '' && state.searchQuery !== '') {
          state.searchQuery = '';
          updateItineraryListOnly();
        }
      });
    }
  }

  function updateMapExternalButtons() {
    const appleBtn = document.getElementById('btnMapOpenApple');
    const googleBtn = document.getElementById('btnMapOpenGoogle');
    if (!appleBtn || !googleBtn) return;

    const day = getActiveDay();
    const stops = (day && day.stops) || [];
    if (stops.length === 0) return;

    let appleUrl = '#';
    let googleUrl = '#';
    let appleLabel = `${ico('apple', 13)} Apple`;
    let googleLabel = `${ico('pin', 13)} Google`;

    if (typeof state.selectedLegIndex === 'number' && stops[state.selectedLegIndex] && stops[state.selectedLegIndex + 1]) {
      const from = stops[state.selectedLegIndex];
      const to = stops[state.selectedLegIndex + 1];
      const tr = to.transitFromPrev || {};
      const isTransit = global.TravelServices.isTransitLeg(tr);
      appleUrl = global.TravelServices.buildDirectionsMapUrl('apple', from, to, tr.mode, state.mapLayerType);
      googleUrl = global.TravelServices.buildDirectionsMapUrl('google', from, to, tr.mode, state.mapLayerType);
      appleLabel = isTransit ? `${ico('apple', 13)} Apple 轉乘` : `${ico('apple', 13)} Apple 步行`;
      googleLabel = isTransit ? `${ico('train', 13)} Google 轉乘` : `${ico('walk', 13)} Google 步行`;
    } else if (state.selectedStopId) {
      const idx = stops.findIndex((s) => s.id === state.selectedStopId);
      const stop = idx >= 0 ? stops[idx] : stops[0];
      const prev = idx > 0 ? stops[idx - 1] : null;
      if (prev && stop.transitFromPrev && global.TravelServices.isTransitLeg(stop.transitFromPrev)) {
        appleUrl = global.TravelServices.buildDirectionsMapUrl('apple', prev, stop, stop.transitFromPrev.mode, state.mapLayerType);
        googleUrl = global.TravelServices.buildDirectionsMapUrl('google', prev, stop, stop.transitFromPrev.mode, state.mapLayerType);
        appleLabel = `${ico('apple', 13)} Apple 轉乘`;
        googleLabel = `${ico('train', 13)} Google 轉乘`;
      } else {
        appleUrl = global.TravelServices.buildPlaceMapUrl('apple', stop, state.mapLayerType);
        googleUrl = global.TravelServices.buildPlaceMapUrl('google', stop, state.mapLayerType);
      }
    } else {
      const targetStop = stops[1] || stops[0];
      appleUrl = global.TravelServices.buildPlaceMapUrl('apple', targetStop, state.mapLayerType);
      googleUrl = global.TravelServices.buildPlaceMapUrl('google', targetStop, state.mapLayerType);
    }

    appleBtn.href = appleUrl;
    appleBtn.innerHTML = appleLabel;
    appleBtn.classList.toggle('is-primary', state.mapProvider === 'apple');

    googleBtn.href = googleUrl;
    googleBtn.innerHTML = googleLabel;
    googleBtn.classList.toggle('is-primary', state.mapProvider === 'google');
  }

  function renderMapSideDrawerDom() {
    const drawer = document.getElementById('mapSideDrawer');
    const backdrop = document.getElementById('mapDrawerBackdrop');
    const mapPane = document.querySelector('.map-pane');
    if (drawer) {
      const html = global.TravelUI.renderMapSideDrawer(state);
      const hasContent = Boolean(html);
      drawer.innerHTML = html;
      drawer.classList.toggle('is-open', hasContent);
      drawer.setAttribute('aria-hidden', hasContent ? 'false' : 'true');
      if (backdrop) backdrop.classList.toggle('is-open', hasContent);
      if (mapPane) mapPane.classList.toggle('has-drawer-open', hasContent);
    }
    updateMapExternalButtons();
  }

  function renderMapDayRibbon() {
    const el = document.getElementById('mapDayRibbon');
    if (!el) return;
    el.innerHTML = `<div class="day-ribbon">${global.TravelUI.renderDayRibbonHtml(state)}</div>`;
  }

  function renderMapAndOverlay(fitBounds = true) {
    renderMapDayRibbon();
    const day = getActiveDay();
    if (mapCtrl && day) {
      mapCtrl.setProvider(state.mapProvider);
      mapCtrl.setLayerType(state.mapLayerType);
      mapCtrl.setShowLabels(state.showMapLabels);
      mapCtrl.setShowAllDays(state.showAllDaysOnMap);
      mapCtrl.renderDay(day, state.trip.days || [], {
        selectedStopId: state.selectedStopId,
        selectedLegIndex: state.selectedLegIndex,
        fitBounds
      });
    }
    renderMapSideDrawerDom();
  }

  function applyResponsiveTabLayout() {
    const w = global.innerWidth || 1280;
    const isMobile = w < 768;
    const appShell = document.getElementById('appWorkspace');
    if (!appShell) return;

    appShell.classList.toggle('tablet-map-expanded', state.tabletMapExpanded);
    document.body.classList.toggle('is-mobile-map-view', isMobile && state.activeMobileTab === 'map');

    const toggleTabletBtn = document.getElementById('btnTabletExpandMap');
    if (toggleTabletBtn) {
      toggleTabletBtn.innerHTML = state.tabletMapExpanded ? `${ico('sidebar', 13)} 側欄` : `${ico('maximize', 13)} 放大`;
    }

    if (isMobile) {
      appShell.setAttribute('data-mobile-view', state.activeMobileTab);
      document.querySelectorAll('.mobile-nav-btn').forEach((b) => {
        b.classList.toggle('is-active', b.dataset.mobileTab === state.activeMobileTab);
      });
      // Map mobile tabs to sidebar content
      if (state.activeMobileTab === 'itinerary') {
        state.activeDesktopTab = 'itinerary';
        renderSidebar();
      } else if (state.activeMobileTab === 'info') {
        state.activeDesktopTab = 'info';
        renderSidebar();
      } else if (state.activeMobileTab === 'tools') {
        renderMobileToolsView();
      }
      if (state.activeMobileTab === 'map' && mapCtrl) {
        requestAnimationFrame(() => {
          mapCtrl.invalidateSize();
          setTimeout(() => {
            if (state.selectedStopId) {
              mapCtrl.selectStop(state.selectedStopId, { pan: true });
            } else {
              mapCtrl.fitCurrentDay();
            }
          }, 160);
        });
      }
    } else {
      appShell.removeAttribute('data-mobile-view');
      if (mapCtrl) mapCtrl.invalidateSize();
    }
  }

  function renderMobileToolsView() {
    const container = document.getElementById('mobileToolsPane');
    if (!container) return;
    const day = getActiveDay();
    container.innerHTML = `
      <div class="panel-scroll-inner mobile-tools-inner">
        <h3 class="section-heading">${ico('wrench', 16)} 旅遊即時工具箱</h3>
        <div class="tools-quick-grid">
          <button type="button" class="tool-tile" data-action="open-fx-modal">
            <span class="tt-ico">${ico('currency', 20)}</span>
            <strong>即時換匯＆退稅</strong>
            <small>每秒自動匯率換算</small>
          </button>
          <button type="button" class="tool-tile" data-action="open-weather-modal">
            <span class="tt-ico">${ico('cloudSun', 20)}</span>
            <strong>當地即時天氣</strong>
            <small>${day && day.weatherCoords ? global.TravelUI.esc(day.weatherCoords.name) : '查看預報'}</small>
          </button>
          <button type="button" class="tool-tile" data-action="open-ai-modal">
            <span class="tt-ico">${ico('sparkles', 20)}</span>
            <strong>AI 寫入／匯出行程</strong>
            <small>支援貼上 JSON</small>
          </button>
          <button type="button" class="tool-tile" data-action="open-swap-modal">
            <span class="tt-ico">${ico('swap', 20)}</span>
            <strong>天氣彈性對調日</strong>
            <small>1/13 富士山 ↔ 1/15 鎌倉</small>
          </button>
        </div>
        <div class="tools-sub-tabs">
          <button type="button" class="btn-sm primary" data-action="switch-mobile-tool-section" data-sec="checklists">${ico('ticket', 13)} 行前訂位＆備案</button>
          <button type="button" class="btn-sm" data-action="switch-mobile-tool-section" data-sec="budget">${ico('wallet', 13)} 預算總表</button>
        </div>
        <div id="mobileToolSubContent">
          ${global.TravelUI.renderChecklistsPanel(state)}
        </div>
      </div>
    `;
  }

  async function refreshWeatherForDay(day, force = false) {
    if (!day || !day.weatherCoords) return;
    const { lat, lng } = day.weatherCoords;
    const key = `${Number(lat).toFixed(2)},${Number(lng).toFixed(2)}`;
    const tz = (state.trip.meta && state.trip.meta.timezone) || 'auto';
    const tripDates = ((state.trip && state.trip.days) || []).map((d) => d.date).filter(Boolean);
    const data = await global.TravelServices.fetchTripWeather(lat, lng, tripDates, tz, force);
    state.weatherByKey[key] = data;
    updateHeaderPills();
    if (state.activeDesktopTab === 'itinerary') {
      const searchEl = document.getElementById('itinerarySearchInput');
      if (document.activeElement && searchEl && document.activeElement === searchEl) {
        const wBtn = document.querySelector('.day-weather-mini');
        if (wBtn && global.TravelUI && typeof global.TravelUI.renderInlineWeatherStrip === 'function') {
          wBtn.outerHTML = global.TravelUI.renderInlineWeatherStrip(day, state);
        }
      } else {
        renderSidebar();
      }
    }
  }

  function updateLivePricesInDom() {
    const meta = (state.trip && state.trip.meta) || {};
    const homeCur = state.homeCurrency || meta.homeCurrency || 'TWD';
    const rate = global.TravelUI.getRate(state);
    if (!Number.isFinite(rate) || rate <= 0) return;

    document.querySelectorAll('.cost-home[data-fx-min]').forEach((el) => {
      const minV = Number(el.dataset.fxMin || 0);
      const maxV = Number(el.dataset.fxMax || minV);
      if (minV <= 0 && maxV <= 0) return;
      const hMin = Math.round(minV * rate);
      const hMax = Math.round(maxV * rate);
      const formattedMin = global.TravelServices.formatCurrency(hMin, homeCur);
      const text = hMin === hMax
        ? `≈ ${formattedMin}`
        : `≈ ${formattedMin}–${global.TravelServices.formatCurrency(hMax, homeCur).replace(/^[^\d]+/, '')}`;
      el.textContent = el.textContent.startsWith('(') ? `(${text})` : text;
    });
  }

  async function refreshFxRates(options = {}) {
    const localCur = (state.trip.meta && state.trip.meta.localCurrency) || 'JPY';
    const silent = Boolean(options && options.silent);
    const prevRate = global.TravelUI.getRate(state);
    state.fx = await global.TravelServices.fetchExchangeRates(localCur, { realtime: true });
    const nextRate = global.TravelUI.getRate(state);

    updateHeaderPills();
    if (Math.abs(nextRate - prevRate) > 1e-8 || !silent) {
      updateLivePricesInDom();
    }
    if (typeof activeFxModalUpdater === 'function') {
      activeFxModalUpdater();
    }
  }

  function startFxPolling() {
    if (fxPollTimer) clearInterval(fxPollTimer);
    refreshFxRates({ silent: false });
    fxPollTimer = setInterval(() => {
      if (!document.hidden) {
        refreshFxRates({ silent: true });
      }
    }, 1000);
  }

  // ---------------- Modals ----------------
  function openModal(title, bodyHtml) {
    const modal = document.getElementById('appModal');
    const titleEl = document.getElementById('appModalTitle');
    const bodyEl = document.getElementById('appModalBody');
    if (!modal || !titleEl || !bodyEl) return;
    titleEl.textContent = title;
    bodyEl.innerHTML = bodyHtml;
    modal.classList.add('is-open');
    modal.setAttribute('aria-hidden', 'false');
  }

  function closeModal() {
    activeFxModalUpdater = null;
    const modal = document.getElementById('appModal');
    if (!modal) return;
    modal.classList.remove('is-open');
    modal.setAttribute('aria-hidden', 'true');
  }

  function openFxModal() {
    const meta = (state.trip && state.trip.meta) || {};
    const localCur = meta.localCurrency || 'JPY';
    const homeCur = state.homeCurrency || meta.homeCurrency || 'TWD';
    const currencies = Object.keys(global.TravelServices.CURRENCY_META);
    const rate = global.TravelUI.getRate(state);
    const syncedAt = (state.fx && state.fx.syncedAt) || '--:--:--';
    const sourceText = (state.fx && state.fx.source) || '即時匯率（每秒自動抓取中）';

    const opts = (selected) => currencies.map((c) =>
      `<option value="${c}" ${c === selected ? 'selected' : ''}>${global.TravelServices.CURRENCY_META[c].name}</option>`
    ).join('');

    openModal('即時換匯試算＆退稅計算機', `
      <div class="fx-modal-wrap">
        <div class="fx-status-bar">
          <div>
            <div class="fx-rate-big">1 ${localCur} = <strong id="fxRateNum">${rate.toFixed(rate < 1 ? 4 : 3)}</strong> <span id="fxHomeLbl">${homeCur}</span></div>
            <div class="fx-source-sub" id="fxSourceSub">${global.TravelUI.esc(sourceText)}</div>
          </div>
          <div class="fx-live-badge" title="系統每秒自動向匯率伺服器更新">
            <span class="live-dot" aria-hidden="true"></span>
            <span>每秒自動更新 · <strong id="fxSyncClock">${global.TravelUI.esc(syncedAt)}</strong></span>
          </div>
        </div>

        <div class="fx-calc-grid">
          <div class="fx-input-card">
            <label>當地消費貨幣 (${localCur})</label>
            <input type="number" id="fxLocalInput" value="10000" min="0" step="any" />
            <div class="fx-quick-pills">
              ${[100, 500, 1000, 3000, 5000, 10000, 30000].map((v) =>
                `<button type="button" class="btn-xs fx-quick-btn" data-amt="${v}">${global.TravelServices.formatCurrency(v, localCur)}</button>`
              ).join('')}
            </div>
          </div>

          <div class="fx-input-card">
            <label>換算本國貨幣
              <select id="fxHomeSelect">${opts(homeCur)}</select>
            </label>
            <input type="number" id="fxHomeInput" value="${Math.round(10000 * rate)}" min="0" step="any" />
          </div>
        </div>

        <div class="fx-toggles">
          <label class="fx-check">
            <input type="checkbox" id="fxTaxFreeToggle" />
            <span>試算日本免稅 10%（滿 ¥5,000 退稅約 ÷ 1.1）</span>
          </label>
          <label class="fx-check">
            <input type="checkbox" id="fxCardFeeToggle" />
            <span>計入海外刷卡手續費 (+1.5%)</span>
          </label>
        </div>

        <div class="fx-result-summary" id="fxResultSummary"></div>
      </div>
    `);

    const localInput = document.getElementById('fxLocalInput');
    const homeInput = document.getElementById('fxHomeInput');
    const homeSelect = document.getElementById('fxHomeSelect');
    const taxToggle = document.getElementById('fxTaxFreeToggle');
    const feeToggle = document.getElementById('fxCardFeeToggle');
    const summaryEl = document.getElementById('fxResultSummary');
    let lastEdited = 'local';

    const getEffectiveRate = () => {
      const target = homeSelect.value;
      if (target === localCur) return 1;
      return (state.fx && state.fx.rates && state.fx.rates[target]) || rate;
    };

    const recalcFromLocal = () => {
      const r = getEffectiveRate();
      let amt = parseFloat(localInput.value) || 0;
      if (taxToggle.checked && amt >= 5000) amt = amt / 1.1;
      if (feeToggle.checked) amt = amt * 1.015;
      const converted = amt * r;
      if (document.activeElement !== homeInput) {
        homeInput.value = homeSelect.value === 'JPY' || homeSelect.value === 'TWD' || homeSelect.value === 'KRW'
          ? Math.round(converted)
          : converted.toFixed(2);
      }
      summaryEl.innerHTML = `實際折合：<strong>${global.TravelServices.formatCurrency(amt, localCur)}</strong> = <strong>${global.TravelServices.formatCurrency(converted, homeSelect.value)}</strong>`;
    };

    const recalcFromHome = () => {
      const r = getEffectiveRate();
      const h = parseFloat(homeInput.value) || 0;
      const l = r > 0 ? h / r : 0;
      if (document.activeElement !== localInput) {
        localInput.value = Math.round(l);
      }
      summaryEl.innerHTML = `約需當地幣別：<strong>${global.TravelServices.formatCurrency(l, localCur)}</strong>`;
    };

    localInput.addEventListener('input', () => { lastEdited = 'local'; recalcFromLocal(); });
    homeInput.addEventListener('input', () => { lastEdited = 'home'; recalcFromHome(); });
    taxToggle.addEventListener('change', recalcFromLocal);
    feeToggle.addEventListener('change', recalcFromLocal);
    homeSelect.addEventListener('change', () => {
      state.homeCurrency = homeSelect.value;
      persistState();
      updateHeaderPills();
      updateLivePricesInDom();
      if (state.activeDesktopTab === 'budget') renderSidebar();
      const r = getEffectiveRate();
      document.getElementById('fxRateNum').textContent = r.toFixed(r < 1 ? 4 : 3);
      document.getElementById('fxHomeLbl').textContent = state.homeCurrency;
      recalcFromLocal();
    });

    document.querySelectorAll('.fx-quick-btn').forEach((b) => {
      b.addEventListener('click', () => {
        lastEdited = 'local';
        localInput.value = b.dataset.amt;
        recalcFromLocal();
      });
    });

    activeFxModalUpdater = () => {
      const rateEl = document.getElementById('fxRateNum');
      const clockEl = document.getElementById('fxSyncClock');
      const srcEl = document.getElementById('fxSourceSub');
      if (!rateEl || !clockEl) {
        activeFxModalUpdater = null;
        return;
      }
      const r = getEffectiveRate();
      rateEl.textContent = r.toFixed(r < 1 ? 4 : 3);
      clockEl.textContent = (state.fx && state.fx.syncedAt) || '--:--:--';
      if (srcEl && state.fx && state.fx.source) srcEl.textContent = state.fx.source;
      if (lastEdited === 'home') recalcFromHome();
      else recalcFromLocal();
    };

    recalcFromLocal();
  }

  function openWeatherModal() {
    const day = getActiveDay();
    if (!day) return;
    const days = (state.trip && state.trip.days) || [];
    const meta = (state.trip && state.trip.meta) || {};
    const coords = day.weatherCoords || meta.defaultCenter;
    const key = coords ? `${Number(coords.lat).toFixed(2)},${Number(coords.lng).toFixed(2)}` : '';
    const w = state.weatherByKey[key];
    const esc = global.TravelUI.esc;

    const firstDate = (days[0] && days[0].date) || meta.startDate || '';
    const lastDate = (days[days.length - 1] && days[days.length - 1].date) || meta.endDate || '';
    const activeForecast = w && w.byDate && day.date ? w.byDate[day.date] : null;
    const daysUntil = w && typeof w.daysUntilStart === 'number' ? w.daysUntilStart : null;

    let statusBannerHtml = '';
    if (activeForecast) {
      const info = global.TravelServices.getWmoInfo(activeForecast.weatherCode);
      const heroIco = global.TravelIcons ? global.TravelIcons.wmoToIconName(activeForecast.weatherCode) : 'sun';
      statusBannerHtml = `
        <div class="w-hero">
          <div class="w-hero-icon">${ico(heroIco, 38)}</div>
          <div>
            <div class="w-hero-temp">${Math.round(activeForecast.tempMin)}–${Math.round(activeForecast.tempMax)}°C <span>${esc(info.label)}</span></div>
            <div class="w-hero-sub">Day ${day.dayNumber}（${esc(day.dateLabel)}）降雨機率 ${activeForecast.pop ?? 0}% · 來源：${esc(activeForecast.agency || '日本氣象廳 JMA')}</div>
          </div>
          <button type="button" class="btn-sm" id="btnRefreshWeatherNow">${ico('rotateCcw', 13)} 重新查詢</button>
        </div>
      `;
    } else {
      const countdownNote = daysUntil !== null && daysUntil > 11
        ? `距離出發日（${esc(firstDate)}）尚餘 <strong>${daysUntil}</strong> 天，最快將於出發前 16 天內（ECMWF）及 11 天內（日本氣象廳 JMA）陸續發布官方預報。`
        : '權威氣象預報僅涵蓋旅遊日期範圍內之正式預報資料。';
      statusBannerHtml = `
        <div class="w-unavail-banner">
          <div class="w-unavail-title">
            ${ico('bell', 16)} <span>旅遊期間（${esc(firstDate)} – ${esc(lastDate)}）預報尚未發布</span>
            <button type="button" class="btn-xs" id="btnRefreshWeatherNow" style="margin-left:auto">${ico('rotateCcw', 12)} 檢查更新</button>
          </div>
          <div class="w-unavail-desc">
            日本氣象廳（JMA）僅提供未來 7–11 天預報、歐洲氣象中心（ECMWF）僅提供未來 16 天預報。${countdownNote}<br>
            <strong>系統已嚴格關閉「以今日天氣代替」顯示，避免造成旅遊準備誤判。</strong>
          </div>
        </div>
      `;
    }

    const tripDaysGridHtml = `<div class="w-trip-days-grid">` + days.map((d) => {
      const f = w && w.byDate && d.date ? w.byDate[d.date] : null;
      const isAct = d.dayNumber === day.dayNumber;
      if (f) {
        const dIcoName = global.TravelIcons ? global.TravelIcons.wmoToIconName(f.weatherCode) : 'sun';
        const info = global.TravelServices.getWmoInfo(f.weatherCode);
        return `
          <div class="w-trip-day-card ${isAct ? 'is-active-day' : ''}">
            <div class="wtd-head">D${d.dayNumber} · ${esc(d.dateLabel)}（${esc((d.weekday || '').split('・')[0])}）</div>
            <div class="wtd-ico">${ico(dIcoName, 22)}</div>
            <div class="wtd-temp">${Math.round(f.tempMin)}° / ${Math.round(f.tempMax)}°</div>
            <div class="wtd-sub">${esc(info.label)} · ${f.pop ?? 0}% 降雨</div>
          </div>
        `;
      }
      return `
        <div class="w-trip-day-card is-pending ${isAct ? 'is-active-day' : ''}">
          <div class="wtd-head">D${d.dayNumber} · ${esc(d.dateLabel)}（${esc((d.weekday || '').split('・')[0])}）</div>
          <div class="wtd-ico">—</div>
          <div class="wtd-temp">尚未發布</div>
          <div class="wtd-sub">${esc((d.weatherCoords && d.weatherCoords.name.split('（')[0]) || d.area || '')}</div>
        </div>
      `;
    }).join('') + `</div>`;

    const hint = day.seasonalTempHint;
    openModal(`旅遊期間權威氣象預報：${(coords && coords.name) || day.area}`, `
      <div class="weather-modal-wrap">
        <div class="w-loc-note">僅顯示本次旅遊日期 <strong>${esc(firstDate)} – ${esc(lastDate)}</strong>（目前選中 Day ${day.dayNumber}・${esc(day.dateLabel)}）的權威機構預報。</div>
        ${statusBannerHtml}
        ${tripDaysGridHtml}
        <div class="w-agency-row">
          <a class="btn-xs primary" href="https://www.jma.go.jp/bosai/forecast/" target="_blank" rel="noopener noreferrer">${ico('externalLink', 11)} 日本氣象廳 JMA 官網</a>
          <a class="btn-xs" href="https://tenki.jp/" target="_blank" rel="noopener noreferrer">${ico('externalLink', 11)} 日本氣象協會 tenki.jp</a>
          <a class="btn-xs" href="https://www.cwa.gov.tw/" target="_blank" rel="noopener noreferrer">${ico('externalLink', 11)} 中央氣象署 CWA</a>
        </div>
        ${hint ? `
          <div class="w-seasonal-box">
            <strong>往年同期歷史氣候參考（非即時預報 · Day ${day.dayNumber} ${esc(day.dateLabel)}）</strong>
            <div>歷年平均約 ${hint.min}°C – ${hint.max}°C · 日落約 ${esc(day.sunsetTime || '16:50')}</div>
            <p>${esc(hint.note)}</p>
          </div>
        ` : ''}
      </div>
    `);

    const refBtn = document.getElementById('btnRefreshWeatherNow');
    if (refBtn) {
      refBtn.addEventListener('click', async () => {
        await refreshWeatherForDay(day, true);
        openWeatherModal();
        showToast('已向日本氣象廳 JMA / ECMWF 重新查詢旅遊日預報');
      });
    }
  }

  function openTaxiCardModal(title, localName, localAddress, nearestStation) {
    openModal('給司機／店員看（大字卡）', `
      <div class="taxi-card-wrap">
        <div class="taxi-card-hint">請直接出示此畫面給計程車司機、站務員或店員查看</div>
        <div class="taxi-big-box">
          <div class="taxi-jp-name">${global.TravelUI.esc(localName || title)}</div>
          <div class="taxi-jp-addr">${global.TravelUI.esc(localAddress || '（無當地地址）')}</div>
          ${nearestStation ? `<div class="taxi-station">${global.TravelUI.esc(nearestStation)}</div>` : ''}
        </div>
        <div class="taxi-actions">
          <button type="button" class="btn-sm primary" data-action="copy-text" data-text="${global.TravelUI.esc(localAddress || localName || title)}">${ico('copy', 13)} 複製日文地址</button>
        </div>
      </div>
    `);
  }

  function openSwapDaysModal() {
    const days = state.trip.days || [];
    const optionsHtml = days.map((d) =>
      `<option value="${d.dayNumber}">Day ${d.dayNumber} · ${global.TravelUI.esc(d.dateLabel)}（${global.TravelUI.esc(d.weekday)}）— ${global.TravelUI.esc(d.title)}</option>`
    ).join('');

    openModal('天氣／行程日對調工具', `
      <div class="swap-modal-wrap">
        <div class="swap-preset-card">
          <div>
            <strong>推薦彈性調整：1/13（富士山） ↔ 1/15（鎌倉・江之島）</strong>
            <p>把大晴天留給富士山！對調後兩天的景點與交通路線會完整互換。</p>
          </div>
          <button type="button" class="btn-sm primary" id="btnPresetSwapFuji">${ico('swap', 13)} 一鍵對調 Day 5 ↔ Day 7</button>
        </div>

        <hr class="modal-hr" />
        <h4>自訂對調任意兩天</h4>
        <div class="swap-select-grid">
          <select id="swapDayA">${optionsHtml}</select>
          <span class="swap-arrow">⇄</span>
          <select id="swapDayB">${optionsHtml}</select>
        </div>
        <div class="detail-actions">
          <button type="button" class="btn-sm primary" id="btnConfirmCustomSwap">執行對調</button>
        </div>
      </div>
    `);

    const selA = document.getElementById('swapDayA');
    const selB = document.getElementById('swapDayB');
    if (days.length >= 7) {
      selA.value = '5';
      selB.value = '7';
    } else if (days.length >= 2) {
      selA.value = '1';
      selB.value = '2';
    }

    document.getElementById('btnPresetSwapFuji').addEventListener('click', () => {
      swapTwoDays(5, 7);
    });
    document.getElementById('btnConfirmCustomSwap').addEventListener('click', () => {
      swapTwoDays(Number(selA.value), Number(selB.value));
    });
  }

  function swapTwoDays(dayNumA, dayNumB) {
    const days = state.trip.days || [];
    const dA = days.find((d) => d.dayNumber === dayNumA);
    const dB = days.find((d) => d.dayNumber === dayNumB);
    if (!dA || !dB || dayNumA === dayNumB) {
      showToast('請選擇兩個不同的日期進行對調');
      return;
    }

    const fields = ['title', 'area', 'weatherCoords', 'sunsetTime', 'seasonalTempHint', 'dayNotes', 'stops'];
    fields.forEach((f) => {
      const tmp = dA[f];
      dA[f] = dB[f];
      dB[f] = tmp;
    });

    state.selectedStopId = null;
    state.selectedLegIndex = null;
    persistState();
    closeModal();
    renderSidebar();
    renderMapAndOverlay(true);
    refreshWeatherForDay(getActiveDay());
    showToast(`已完成 Day ${dayNumA} ↔ Day ${dayNumB} 行程內容對調！`);
  }

  function openAiImportModal() {
    const savedListHtml = state.savedTrips.map((t) => {
      const isCur = t.meta && t.meta.id === state.activeTripId;
      return `
        <div class="saved-trip-row ${isCur ? 'is-active' : ''}">
          <div>
            <strong>${global.TravelUI.esc((t.meta && t.meta.title) || '未命名行程')}</strong>
            <small>${global.TravelUI.esc((t.meta && t.meta.subtitle) || '')} · ${(t.days || []).length} 天</small>
          </div>
          <div class="str-btns">
            ${isCur ? '<span class="cur-tag">目前使用中</span>' : `<button type="button" class="btn-xs primary" data-action="switch-trip" data-trip-id="${global.TravelUI.esc(t.meta.id)}">切換</button>`}
            ${state.savedTrips.length > 1 ? `<button type="button" class="btn-xs" data-action="delete-trip" data-trip-id="${global.TravelUI.esc(t.meta.id)}">刪除</button>` : ''}
          </div>
        </div>
      `;
    }).join('');

    openModal('AI 行程寫入＆多旅程管理', `
      <div class="ai-modal-wrap">
        <div class="ai-section">
          <h4>1. 已儲存的旅遊行程</h4>
          <div class="saved-trips-list">${savedListHtml}</div>
          <div class="detail-actions">
            <button type="button" class="btn-sm" id="btnExportCurrentJson">${ico('download', 13)} 匯出目前 JSON</button>
            <button type="button" class="btn-sm" id="btnResetDefaultTrip">${ico('rotateCcw', 13)} 還原東京範例</button>
          </div>
        </div>

        <hr class="modal-hr" />

        <div class="ai-section">
          <h4>2. 讓其他 AI 轉換旅遊清單</h4>
          <p class="ai-hint">複製專用提示詞，連同你的旅遊清單傳給任何 AI，即可產出相容 JSON。</p>
          <button type="button" class="btn-sm primary" id="btnCopyAiPrompt">${ico('copy', 13)} 一鍵複製 AI 提示詞模板</button>
        </div>

        <hr class="modal-hr" />

        <div class="ai-section">
          <h4>3. 匯入行程 JSON</h4>
          <div class="ai-upload-row">
            <label class="btn-sm file-btn">
              ${ico('upload', 13)} 選擇 .json 檔案
              <input type="file" id="aiJsonFileInput" accept=".json,application/json" hidden />
            </label>
          </div>
          <textarea id="aiJsonTextarea" rows="7" placeholder="或直接在此貼上 AI 產生的完整 JSON 內容..."></textarea>
          <div id="aiValidationMsg" class="ai-val-msg"></div>
          <div class="detail-actions">
            <button type="button" class="btn-sm primary" id="btnImportAiJson">${ico('check', 13)} 驗證並載入行程</button>
          </div>
        </div>
      </div>
    `);

    document.getElementById('btnCopyAiPrompt').addEventListener('click', () => {
      const promptText = global.TravelServices.buildAiPromptTemplate(state.trip.meta);
      copyToClipboard(promptText, '已複製 AI 提示詞模板！可直接貼給任何 AI 使用');
    });

    document.getElementById('btnExportCurrentJson').addEventListener('click', () => {
      const blob = new Blob([JSON.stringify(state.trip, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${(state.trip.meta && state.trip.meta.id) || 'trip'}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
      showToast('已匯出 JSON 檔案');
    });

    document.getElementById('btnResetDefaultTrip').addEventListener('click', () => {
      const def = deepClone(global.DEFAULT_TRIP_DATA);
      const idx = state.savedTrips.findIndex((t) => t.meta && t.meta.id === def.meta.id);
      if (idx >= 0) state.savedTrips[idx] = def;
      else state.savedTrips.unshift(def);
      state.trip = def;
      state.activeTripId = def.meta.id;
      state.activeDayNumber = 1;
      state.selectedStopId = null;
      state.selectedLegIndex = null;
      persistState();
      closeModal();
      renderAll(true);
      showToast('已還原內建東京 8 日範例行程');
    });

    document.getElementById('aiJsonFileInput').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        document.getElementById('aiJsonTextarea').value = reader.result || '';
      };
      reader.readAsText(file, 'utf-8');
    });

    document.getElementById('btnImportAiJson').addEventListener('click', () => {
      const raw = document.getElementById('aiJsonTextarea').value.trim();
      const msgEl = document.getElementById('aiValidationMsg');
      if (!raw) {
        msgEl.innerHTML = '<span class="err">請先貼上 JSON 或選擇 .json 檔案</span>';
        return;
      }
      // Strip optional markdown code fence if user copied ```json ... ```
      const cleaned = raw.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```\s*$/i, '').trim();
      let parsed;
      try {
        parsed = JSON.parse(cleaned);
      } catch (err) {
        msgEl.innerHTML = `<span class="err">JSON 格式解析錯誤：${global.TravelUI.esc(err.message)}</span>`;
        return;
      }
      const check = global.TravelServices.validateTripJson(parsed);
      if (!check.valid) {
        msgEl.innerHTML = `<div class="err">驗證失敗：<br>${check.errors.map((x) => `• ${global.TravelUI.esc(x)}`).join('<br>')}</div>`;
        return;
      }
      if (!parsed.meta.id) parsed.meta.id = 'trip-' + Date.now();
      const idx = state.savedTrips.findIndex((t) => t.meta && t.meta.id === parsed.meta.id);
      if (idx >= 0) state.savedTrips[idx] = parsed;
      else state.savedTrips.unshift(parsed);

      state.trip = parsed;
      state.activeTripId = parsed.meta.id;
      state.activeDayNumber = parsed.days[0].dayNumber || 1;
      state.selectedStopId = null;
      state.selectedLegIndex = null;
      state.expandedStops.clear();
      state.expandedLegs.clear();
      if (parsed.meta.homeCurrency) state.homeCurrency = parsed.meta.homeCurrency;
      persistState();
      closeModal();
      renderAll(true);
      refreshFxRates();
      refreshWeatherForDay(getActiveDay());
      showToast(`已成功載入行程「${parsed.meta.title}」！`);
    });
  }

  function copyToClipboard(text, toastMsg = '已複製到剪貼簿') {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => showToast(toastMsg)).catch(() => fallbackCopy(text, toastMsg));
    } else {
      fallbackCopy(text, toastMsg);
    }
  }

  function fallbackCopy(text, toastMsg) {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch {}
    document.body.removeChild(ta);
    showToast(toastMsg);
  }

  function findStopById(stopId, dayNum) {
    const days = state.trip.days || [];
    if (dayNum) {
      const d = days.find((x) => x.dayNumber === Number(dayNum));
      if (d) {
        const s = (d.stops || []).find((x) => x.id === stopId);
        if (s) return { day: d, stop: s };
      }
    }
    for (const d of days) {
      const s = (d.stops || []).find((x) => x.id === stopId);
      if (s) return { day: d, stop: s };
    }
    return null;
  }

  function handleActionClick(target) {
    const action = target.dataset.action;
    if (!action) return;

    if (action === 'select-day') {
      state.activeDayNumber = Number(target.dataset.day);
      state.selectedStopId = null;
      state.selectedLegIndex = null;
      persistState();
      renderSidebar();
      renderMapAndOverlay(true);
      refreshWeatherForDay(getActiveDay());
      updateHeaderPills();
    } else if (action === 'jump-to-day') {
      state.activeDayNumber = Number(target.dataset.day);
      state.activeDesktopTab = 'itinerary';
      state.activeMobileTab = 'itinerary';
      state.selectedStopId = null;
      state.selectedLegIndex = null;
      persistState();
      renderAll(true);
      refreshWeatherForDay(getActiveDay());
    } else if (action === 'jump-to-stop') {
      const dayNum = Number(target.dataset.day);
      const stopId = target.dataset.stopId || '';
      if (dayNum) state.activeDayNumber = dayNum;
      state.activeDesktopTab = 'itinerary';
      state.activeMobileTab = 'itinerary';
      state.viewMode = 'timeline';
      state.activeTagFilter = 'all';
      state.searchQuery = '';
      state.selectedLegIndex = null;
      if (stopId) {
        state.expandedStops.add(stopId);
        state.selectedStopId = stopId;
      } else {
        state.selectedStopId = null;
      }
      persistState();
      renderAll(true);
      refreshWeatherForDay(getActiveDay());
      requestAnimationFrame(() => {
        if (stopId) {
          const card = document.querySelector(`.stop-card[data-stop-id="${CSS.escape(stopId)}"]`);
          if (card) {
            card.scrollIntoView({ behavior: 'smooth', block: 'center' });
            card.classList.remove('is-flash-highlight');
            void card.offsetWidth;
            card.classList.add('is-flash-highlight');
          }
          if ((global.innerWidth || 1280) >= 768 && mapCtrl) {
            mapCtrl.selectStop(stopId, { pan: true });
          }
        }
      });
    } else if (action === 'set-view-mode') {
      state.viewMode = target.dataset.mode;
      renderSidebar();
    } else if (action === 'set-tag-filter') {
      state.activeTagFilter = target.dataset.tag;
      renderSidebar();
    } else if (action === 'set-food-scope') {
      state.foodScopeAllDays = target.dataset.all === 'true';
      renderSidebar();
    } else if (action === 'toggle-stop') {
      const id = target.dataset.stopId;
      if (state.expandedStops.has(id)) state.expandedStops.delete(id);
      else state.expandedStops.add(id);
      renderSidebar();
    } else if (action === 'toggle-done') {
      const id = target.dataset.stopId;
      if (state.completedStops.has(id)) state.completedStops.delete(id);
      else state.completedStops.add(id);
      persistState();
      renderSidebar();
      renderMapSideDrawerDom();
    } else if (action === 'toggle-leg') {
      const key = target.dataset.legKey;
      if (state.expandedLegs.has(key)) state.expandedLegs.delete(key);
      else state.expandedLegs.add(key);
      renderSidebar();
    } else if (action === 'expand-all-day') {
      const d = getActiveDay();
      if (d) {
        (d.stops || []).forEach((s, idx) => {
          state.expandedStops.add(s.id);
          if (idx > 0 && s.transitFromPrev) {
            state.expandedLegs.add(`${d.stops[idx - 1].id}__${s.id}`);
          }
        });
      }
      renderSidebar();
    } else if (action === 'collapse-all-day') {
      state.expandedStops.clear();
      state.expandedLegs.clear();
      renderSidebar();
    } else if (action === 'select-stop') {
      const stopId = target.dataset.stopId;
      if (!stopId) return;
      const found = findStopById(stopId, target.dataset.day);
      if (found) {
        state.activeDayNumber = found.day.dayNumber;
        state.selectedStopId = stopId;
        state.selectedLegIndex = null;
        renderMapSideDrawerDom();
        if (mapCtrl) {
          mapCtrl.selectStop(stopId, { pan: true });
        }
      }
    } else if (action === 'locate-leg') {
      const legIndex = Number(target.dataset.legIndex);
      state.selectedLegIndex = legIndex;
      state.selectedStopId = null;
      renderMapSideDrawerDom();
      if (mapCtrl) {
        mapCtrl.selectLeg(legIndex);
      }
    } else if (action === 'close-map-overlay') {
      state.selectedStopId = null;
      state.selectedLegIndex = null;
      renderMapAndOverlay(false);
    } else if (action === 'copy-text') {
      copyToClipboard(target.dataset.text || '');
    } else if (action === 'show-taxi-card') {
      const found = findStopById(target.dataset.stopId, target.dataset.day);
      if (found) {
        openTaxiCardModal(found.stop.title, found.stop.localName, found.stop.localAddress || found.stop.address, found.stop.area);
      }
    } else if (action === 'show-hotel-taxi-card') {
      const h = (state.trip.accommodations && state.trip.accommodations[0]) || null;
      if (h) openTaxiCardModal(h.name, h.localName, h.localAddress || h.address, h.nearestStation);
    } else if (action === 'cycle-booking-status') {
      const id = target.dataset.bookingId;
      const order = ['pending', 'open', 'booked'];
      const bk = (state.trip.bookingsChecklist || []).find((x) => x.id === id);
      const cur = state.bookingStatuses[id] || (bk && bk.status) || 'pending';
      const next = order[(order.indexOf(cur) + 1) % order.length];
      state.bookingStatuses[id] = next;
      persistState();
      if (state.activeMobileTab === 'tools') renderMobileToolsView();
      else renderSidebar();
    } else if (action === 'change-travelers') {
      const delta = Number(target.dataset.delta);
      state.travelers = Math.max(1, (state.travelers || 1) + delta);
      persistState();
      if (state.activeMobileTab === 'tools') {
        const sub = document.getElementById('mobileToolSubContent');
        if (sub) sub.innerHTML = global.TravelUI.renderBudgetPanel(state);
      } else {
        renderSidebar();
      }
    } else if (action === 'switch-mobile-tool-section') {
      const sec = target.dataset.sec;
      const sub = document.getElementById('mobileToolSubContent');
      if (sub) {
        sub.innerHTML = sec === 'budget'
          ? global.TravelUI.renderBudgetPanel(state)
          : global.TravelUI.renderChecklistsPanel(state);
      }
    } else if (action === 'open-fx-modal') {
      openFxModal();
    } else if (action === 'open-weather-modal') {
      openWeatherModal();
    } else if (action === 'open-swap-modal') {
      openSwapDaysModal();
    } else if (action === 'open-ai-modal') {
      openAiImportModal();
    } else if (action === 'switch-trip') {
      const id = target.dataset.tripId;
      const found = state.savedTrips.find((t) => t.meta && t.meta.id === id);
      if (found) {
        state.trip = found;
        state.activeTripId = id;
        state.activeDayNumber = found.days[0].dayNumber || 1;
        state.selectedStopId = null;
        state.selectedLegIndex = null;
        persistState();
        closeModal();
        renderAll(true);
        refreshFxRates();
        refreshWeatherForDay(getActiveDay());
        showToast(`已切換至「${found.meta.title}」`);
      }
    } else if (action === 'delete-trip') {
      const id = target.dataset.tripId;
      state.savedTrips = state.savedTrips.filter((t) => !(t.meta && t.meta.id === id));
      if (state.activeTripId === id && state.savedTrips.length > 0) {
        state.trip = state.savedTrips[0];
        state.activeTripId = state.trip.meta.id;
        state.activeDayNumber = state.trip.days[0].dayNumber || 1;
      }
      persistState();
      openAiImportModal();
      renderAll(true);
    }
  }

  function bindEvents() {
    // Global click delegation
    document.addEventListener('click', (e) => {
      const actionEl = e.target.closest('[data-action]');
      if (actionEl) {
        if (actionEl.dataset.action === 'toggle-done') {
          e.stopPropagation();
        }
        handleActionClick(actionEl);
      }
    });

    // Desktop sidebar tabs
    document.querySelectorAll('.desktop-tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.activeDesktopTab = btn.dataset.tab;
        renderSidebar();
      });
    });

    // Mobile bottom tabs
    document.querySelectorAll('.mobile-nav-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.activeMobileTab = btn.dataset.mobileTab;
        applyResponsiveTabLayout();
      });
    });

    // Map Provider switcher
    document.getElementById('btnProviderApple').addEventListener('click', () => {
      state.mapProvider = 'apple';
      state.mapProviderManual = true;
      persistState();
      updateHeaderPills();
      renderSidebar();
      renderMapAndOverlay(false);
      showToast('已切換為 Apple 地圖模式');
    });

    document.getElementById('btnProviderGoogle').addEventListener('click', () => {
      state.mapProvider = 'google';
      state.mapProviderManual = true;
      persistState();
      updateHeaderPills();
      renderSidebar();
      renderMapAndOverlay(false);
      showToast('已切換為 Google 地圖模式');
    });

    // Map toolbar controls
    document.getElementById('btnMapFit').addEventListener('click', () => {
      if (mapCtrl) mapCtrl.fitCurrentDay();
    });

    document.getElementById('btnMapLabels').addEventListener('click', () => {
      state.showMapLabels = !state.showMapLabels;
      state.showMapLabelsUserSet = true;
      persistState();
      updateHeaderPills();
      renderMapAndOverlay(false);
    });

    document.getElementById('btnMapAllDays').addEventListener('click', () => {
      state.showAllDaysOnMap = !state.showAllDaysOnMap;
      updateHeaderPills();
      renderMapAndOverlay(false);
    });

    document.getElementById('btnTabletExpandMap').addEventListener('click', () => {
      state.tabletMapExpanded = !state.tabletMapExpanded;
      applyResponsiveTabLayout();
    });

    // Map layer switcher (預設地圖 vs 衛星圖)
    document.getElementById('btnLayerDefault').addEventListener('click', () => {
      state.mapLayerType = 'default';
      persistState();
      updateHeaderPills();
      if (mapCtrl) mapCtrl.setLayerType('default');
      renderMapSideDrawerDom();
      showToast('已切換為預設標準地圖');
    });

    document.getElementById('btnLayerSatellite').addEventListener('click', () => {
      state.mapLayerType = 'satellite';
      persistState();
      updateHeaderPills();
      if (mapCtrl) mapCtrl.setLayerType('satellite');
      renderMapSideDrawerDom();
      showToast('已切換為衛星地圖');
    });

    const drawerBackdrop = document.getElementById('mapDrawerBackdrop');
    if (drawerBackdrop) {
      drawerBackdrop.addEventListener('click', () => {
        state.selectedStopId = null;
        state.selectedLegIndex = null;
        renderMapSideDrawerDom();
      });
    }

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) {
        refreshFxRates({ silent: false });
      }
    });

    // Modal close handlers
    document.getElementById('appModalClose').addEventListener('click', closeModal);
    document.getElementById('appModal').addEventListener('click', (e) => {
      if (e.target.id === 'appModal') closeModal();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeModal();
    });

    // Resize listener
    window.addEventListener('resize', () => {
      applyResponsiveTabLayout();
    });
  }

  function renderAll(fitBounds = true) {
    updateHeaderPills();
    updateClocks();
    renderSidebar();
    renderMapAndOverlay(fitBounds);
    applyResponsiveTabLayout();
  }

  function init() {
    document.documentElement.removeAttribute('data-theme');
    loadPersistedState();

    const center = (state.trip.meta && state.trip.meta.defaultCenter) || { lat: 35.6938, lng: 139.776, zoom: 12 };
    mapCtrl = new global.TripMapController('tripMapCanvas', {
      onSelectStop: (stopId) => {
        state.selectedStopId = stopId;
        state.selectedLegIndex = null;
        renderMapSideDrawerDom();
      },
      onSelectLeg: (legIndex) => {
        state.selectedLegIndex = legIndex;
        state.selectedStopId = null;
        renderMapSideDrawerDom();
      },
      onSelectOtherDayStop: (dayNumber, stopId) => {
        state.activeDayNumber = dayNumber;
        state.selectedStopId = stopId;
        state.selectedLegIndex = null;
        renderSidebar();
        renderMapAndOverlay(false);
        updateHeaderPills();
        if (mapCtrl) mapCtrl.selectStop(stopId, { pan: true });
      }
    });
    mapCtrl.init(center);
    mapCtrl.setLayerType(state.mapLayerType);

    bindEvents();
    renderAll(true);

    // Live updates: 1-second automatic FX rate sync + 30-second clocks + weather
    setInterval(updateClocks, 30000);
    startFxPolling();
    refreshWeatherForDay(getActiveDay());
  }

  document.addEventListener('DOMContentLoaded', init);
})(window);
