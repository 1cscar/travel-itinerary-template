/**
 * Travel Template Services
 * - Device & OS detection (auto-defaults Apple Maps on macOS/iOS/iPadOS, Google Maps elsewhere)
 * - Map deep-links (Place view & Transit/Walking directions for Apple & Google Maps)
 * - Live Exchange Rate Service (open.er-api.com + frankfurter fallback + localStorage cache)
 * - Live Local Weather Service (Open-Meteo forecast API + WMO mapping + seasonal hint)
 * - AI Itinerary JSON Validator & Prompt Generator
 */
(function (global) {
  'use strict';

  const CURRENCY_META = {
    JPY: { symbol: '¥', name: '日圓 JPY', decimals: 0 },
    TWD: { symbol: 'NT$', name: '新台幣 TWD', decimals: 0 },
    USD: { symbol: 'US$', name: '美元 USD', decimals: 2 },
    KRW: { symbol: '₩', name: '韓元 KRW', decimals: 0 },
    EUR: { symbol: '€', name: '歐元 EUR', decimals: 2 },
    GBP: { symbol: '£', name: '英鎊 GBP', decimals: 2 },
    HKD: { symbol: 'HK$', name: '港幣 HKD', decimals: 1 },
    THB: { symbol: '฿', name: '泰銖 THB', decimals: 0 },
    SGD: { symbol: 'S$', name: '新幣 SGD', decimals: 2 },
    AUD: { symbol: 'A$', name: '澳幣 AUD', decimals: 2 },
    CNY: { symbol: '¥', name: '人民幣 CNY', decimals: 2 }
  };

  // Built-in offline fallback rates (base JPY -> other, or approximate USD table)
  const FALLBACK_USD_RATES = {
    USD: 1,
    JPY: 152.5,
    TWD: 32.4,
    KRW: 1395,
    EUR: 0.94,
    GBP: 0.79,
    HKD: 7.78,
    THB: 34.5,
    SGD: 1.34,
    AUD: 1.54,
    CNY: 7.24
  };

  const FX_CACHE_KEY = 'travel_tpl_fx_cache_v1';
  const WEATHER_CACHE_KEY = 'travel_tpl_weather_cache_v2';

  // ---------------- Device & Map Provider Detection ----------------
  function detectDeviceInfo() {
    const ua = navigator.userAgent || '';
    const platform = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || '';
    const maxTouch = navigator.maxTouchPoints || 0;

    const isIPad = /iPad/i.test(ua) || (/Macintosh/i.test(ua) && maxTouch > 1);
    const isIPhone = /iPhone|iPod/i.test(ua);
    const isMac = /Mac/i.test(platform) || /Macintosh/i.test(ua);
    const isAndroid = /Android/i.test(ua);
    const isApple = isIPad || isIPhone || isMac;

    let formFactor = 'desktop';
    const w = global.innerWidth || 1280;
    if (w < 768) formFactor = 'mobile';
    else if (w < 1024) formFactor = 'tablet';

    let osLabel = 'Windows / Linux';
    if (isIPhone) osLabel = 'iOS';
    else if (isIPad) osLabel = 'iPadOS';
    else if (isMac) osLabel = 'macOS';
    else if (isAndroid) osLabel = 'Android';

    return {
      isApple,
      isMobileDevice: isIPhone || isAndroid,
      osLabel,
      formFactor,
      defaultMapProvider: isApple ? 'apple' : 'google'
    };
  }

  function buildPlaceMapUrl(provider, stop, layerType = 'default') {
    if (!stop) return '#';
    const lat = Number(stop.lat);
    const lng = Number(stop.lng);
    const name = encodeURIComponent(stop.localName || stop.title || 'Destination');
    if (provider === 'apple') {
      const tParam = layerType === 'satellite' ? '&t=k' : '&t=m';
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        return `https://maps.apple.com/?ll=${lat},${lng}&q=${name}${tParam}`;
      }
      return `https://maps.apple.com/?q=${name}${tParam}`;
    }
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
    }
    return `https://www.google.com/maps/search/?api=1&query=${name}`;
  }

  function buildDirectionsMapUrl(provider, fromStop, toStop, transitMode, layerType = 'default') {
    if (!toStop) return '#';
    const hasFrom = fromStop && Number.isFinite(Number(fromStop.lat)) && Number.isFinite(Number(fromStop.lng));
    const hasTo = Number.isFinite(Number(toStop.lat)) && Number.isFinite(Number(toStop.lng));
    const dDest = hasTo ? `${toStop.lat},${toStop.lng}` : encodeURIComponent(toStop.localName || toStop.title);
    const sOrig = hasFrom ? `${fromStop.lat},${fromStop.lng}` : '';

    const isWalk = transitMode === 'walk';

    if (provider === 'apple') {
      const dirflg = isWalk ? 'w' : (transitMode === 'taxi' ? 'd' : 'r');
      const params = new URLSearchParams();
      if (sOrig) params.set('saddr', sOrig);
      params.set('daddr', dDest);
      params.set('dirflg', dirflg);
      params.set('t', layerType === 'satellite' ? 'k' : 'm');
      return `https://maps.apple.com/?${params.toString()}`;
    }

    const travelmode = isWalk ? 'walking' : (transitMode === 'taxi' ? 'driving' : 'transit');
    const params = new URLSearchParams({ api: '1', destination: dDest, travelmode });
    if (sOrig) params.set('origin', sOrig);
    return `https://www.google.com/maps/dir/?${params.toString()}`;
  }

  function isTransitLeg(transit) {
    return Boolean(transit && transit.mode && transit.mode !== 'walk' && transit.mode !== 'taxi');
  }

  // ---------------- Live Exchange Rate Service (1-sec realtime capable) ----------------
  const fxInFlight = new Map();
  let fxBackoffUntil = 0;
  let coinbaseDisabledUntil = 0;

  function formatSyncClock(ts = Date.now()) {
    return new Date(ts).toLocaleTimeString('zh-TW', {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
  }

  function getFallbackRate(fromCode, toCode) {
    const f = FALLBACK_USD_RATES[fromCode] || 1;
    const t = FALLBACK_USD_RATES[toCode] || 1;
    return t / f;
  }

  function readFxCache(fromCode) {
    try {
      const raw = localStorage.getItem(FX_CACHE_KEY);
      if (!raw) return null;
      const cache = JSON.parse(raw);
      return cache[fromCode] || null;
    } catch {
      return null;
    }
  }

  function writeFxCache(fromCode, payload) {
    try {
      const raw = localStorage.getItem(FX_CACHE_KEY);
      const cache = raw ? JSON.parse(raw) : {};
      cache[fromCode] = payload;
      localStorage.setItem(FX_CACHE_KEY, JSON.stringify(cache));
    } catch {
      // ignore storage quota
    }
  }

  async function fetchExchangeRates(baseCurrency = 'JPY', options = {}) {
    const base = (baseCurrency || 'JPY').toUpperCase();
    const realtime = typeof options === 'boolean' ? options : (options.realtime !== false);
    const cached = readFxCache(base);
    const now = Date.now();

    if (!realtime && cached && cached.fetchedAt && now - cached.fetchedAt < 60 * 1000) {
      return { ...cached, syncedAt: cached.syncedAt || formatSyncClock(cached.fetchedAt) };
    }

    if (fxInFlight.has(base)) {
      return fxInFlight.get(base);
    }

    if (now < fxBackoffUntil && cached && cached.rates) {
      return { ...cached, syncedAt: formatSyncClock(now), isLive: true };
    }

    const reqPromise = (async () => {
      // Primary: Coinbase Public Exchange Rates API (automatically bypassed if cert/network fails)
      if (Date.now() > coinbaseDisabledUntil) {
        try {
          const res = await fetch(`https://api.coinbase.com/v2/exchange-rates?currency=${encodeURIComponent(base)}`, { cache: 'no-store' });
          if (res.status === 429) {
            fxBackoffUntil = Date.now() + 15000;
          } else if (res.ok) {
            const json = await res.json();
            const rawRates = json && json.data && json.data.rates;
            if (rawRates) {
              const rates = {};
              Object.keys(rawRates).forEach((k) => {
                const num = parseFloat(rawRates[k]);
                if (Number.isFinite(num)) rates[k] = num;
              });
              rates[base] = 1;
              const syncedAt = formatSyncClock(Date.now());
              const payload = {
                base,
                rates,
                updatedText: `自動同步 ${syncedAt}`,
                syncedAt,
                fetchedAt: Date.now(),
                source: 'Coinbase 即時匯率（每秒同步）',
                isLive: true
              };
              writeFxCache(base, payload);
              return payload;
            }
          }
        } catch {
          coinbaseDisabledUntil = Date.now() + 300000;
        }
      }

      // Secondary: open.er-api.com
      try {
        const res = await fetch(`https://open.er-api.com/v6/latest/${encodeURIComponent(base)}`, { cache: 'no-store' });
        if (res.ok) {
          const json = await res.json();
          if (json && json.result === 'success' && json.rates) {
            const syncedAt = formatSyncClock(Date.now());
            const payload = {
              base,
              rates: json.rates,
              updatedText: `自動同步 ${syncedAt}`,
              syncedAt,
              fetchedAt: Date.now(),
              source: 'ExchangeRate-API 即時匯率',
              isLive: true
            };
            writeFxCache(base, payload);
            return payload;
          }
        }
      } catch {
        // fallback below
      }

      // Tertiary: Frankfurter API (European Central Bank)
      try {
        const res = await fetch(`https://api.frankfurter.app/latest?from=${encodeURIComponent(base)}`, { cache: 'no-store' });
        if (res.ok) {
          const json = await res.json();
          if (json && json.rates) {
            const rates = { ...json.rates, [base]: 1 };
            if (!rates.TWD && rates.USD) {
              rates.TWD = rates.USD * FALLBACK_USD_RATES.TWD;
            }
            const syncedAt = formatSyncClock(Date.now());
            const payload = {
              base,
              rates,
              updatedText: `自動同步 ${syncedAt}`,
              syncedAt,
              fetchedAt: Date.now(),
              source: 'Frankfurter ECB 即時匯率',
              isLive: true
            };
            writeFxCache(base, payload);
            return payload;
          }
        }
      } catch {
        // fallback below
      }

      if (cached && cached.rates) {
        return { ...cached, syncedAt: cached.syncedAt || formatSyncClock(cached.fetchedAt), source: '離線快取匯率', isLive: false };
      }

      const rates = {};
      Object.keys(FALLBACK_USD_RATES).forEach((code) => {
        rates[code] = getFallbackRate(base, code);
      });
      return {
        base,
        rates,
        updatedText: '內建參考匯率',
        syncedAt: formatSyncClock(now),
        fetchedAt: now,
        source: '離線預設參考匯率',
        isLive: false
      };
    })();

    fxInFlight.set(base, reqPromise);
    try {
      return await reqPromise;
    } finally {
      fxInFlight.delete(base);
    }
  }

  function formatCurrency(amount, code, customDecimals) {
    const meta = CURRENCY_META[code] || { symbol: `${code} `, decimals: 0 };
    const decimals = typeof customDecimals === 'number' ? customDecimals : meta.decimals;
    const num = Number(amount);
    if (!Number.isFinite(num)) return '—';
    const formatted = num.toLocaleString('zh-TW', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals
    });
    return `${meta.symbol}${formatted}`;
  }

  function convertAmount(amount, fromRateToTarget) {
    const n = Number(amount);
    if (!Number.isFinite(n) || !Number.isFinite(fromRateToTarget)) return 0;
    return n * fromRateToTarget;
  }

  function formatCostWithHome(minVal, maxVal, localCurrency, homeCurrency, rate) {
    const minN = Number(minVal || 0);
    const maxN = Number(maxVal || minN);
    if (minN <= 0 && maxN <= 0) return null;

    const localStr = minN === maxN
      ? formatCurrency(minN, localCurrency)
      : `${formatCurrency(minN, localCurrency)}–${formatCurrency(maxN, localCurrency).replace(/^[^\d]+/, '')}`;

    if (!Number.isFinite(rate) || rate <= 0) {
      return { localStr, homeStr: '' };
    }

    const hMin = Math.round(minN * rate);
    const hMax = Math.round(maxN * rate);
    const homeStr = hMin === hMax
      ? `≈ ${formatCurrency(hMin, homeCurrency)}`
      : `≈ ${formatCurrency(hMin, homeCurrency)}–${formatCurrency(hMax, homeCurrency).replace(/^[^\d]+/, '')}`;

    return { localStr, homeStr };
  }

  // ---------------- Live Local Weather Service (Open-Meteo) ----------------
  const WMO_MAP = {
    0: { icon: '☀️', label: '晴朗' },
    1: { icon: '🌤️', label: '大致晴朗' },
    2: { icon: '⛅', label: '局部多雲' },
    3: { icon: '☁️', label: '陰天' },
    45: { icon: '🌫️', label: '有霧' },
    48: { icon: '🌫️', label: '霧凇' },
    51: { icon: '🌦️', label: '毛毛雨' },
    53: { icon: '🌦️', label: '小雨' },
    55: { icon: '🌧️', label: '細雨' },
    61: { icon: '🌧️', label: '小雨' },
    63: { icon: '🌧️', label: '中雨' },
    65: { icon: '🌧️', label: '大雨' },
    71: { icon: '🌨️', label: '小雪' },
    73: { icon: '🌨️', label: '中雪' },
    75: { icon: '❄️', label: '大雪' },
    77: { icon: '🌨️', label: '雪粒' },
    80: { icon: '🌦️', label: '陣雨' },
    81: { icon: '🌧️', label: '較強陣雨' },
    82: { icon: '⛈️', label: '強陣雨' },
    85: { icon: '🌨️', label: '陣雪' },
    86: { icon: '❄️', label: '強陣雪' },
    95: { icon: '⛈️', label: '雷雨' },
    96: { icon: '⛈️', label: '雷雨夾冰雹' },
    99: { icon: '⛈️', label: '強雷雨' }
  };

  function getWmoInfo(code) {
    return WMO_MAP[code] || { icon: '🌡️', label: '多變' };
  }

  function readWeatherCache(key) {
    try {
      const raw = localStorage.getItem(WEATHER_CACHE_KEY);
      if (!raw) return null;
      const cache = JSON.parse(raw);
      return cache[key] || null;
    } catch {
      return null;
    }
  }

  function writeWeatherCache(key, payload) {
    try {
      const raw = localStorage.getItem(WEATHER_CACHE_KEY);
      const cache = raw ? JSON.parse(raw) : {};
      cache[key] = payload;
      localStorage.setItem(WEATHER_CACHE_KEY, JSON.stringify(cache));
    } catch {
      // ignore
    }
  }

  function getTodayYmdInZone(timeZone) {
    try {
      const tz = (!timeZone || timeZone === 'auto') ? undefined : timeZone;
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: tz,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      }).formatToParts(new Date());
      const y = parts.find((p) => p.type === 'year')?.value;
      const m = parts.find((p) => p.type === 'month')?.value;
      const d = parts.find((p) => p.type === 'day')?.value;
      if (y && m && d) return `${y}-${m}-${d}`;
    } catch {
      // ignore
    }
    const dt = new Date();
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  }

  function diffCalendarDays(fromYmd, toYmd) {
    const a = Date.parse(`${fromYmd}T00:00:00Z`);
    const b = Date.parse(`${toYmd}T00:00:00Z`);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
    return Math.round((b - a) / 86400000);
  }

  async function fetchTripWeather(lat, lng, tripDates = [], timezone = 'auto', forceRefresh = false) {
    const normalizedDates = Array.from(new Set((tripDates || []).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d))))).sort();
    const dateSet = new Set(normalizedDates);
    const firstTripDate = normalizedDates[0] || '';
    const lastTripDate = normalizedDates[normalizedDates.length - 1] || '';
    const todayYmd = getTodayYmdInZone(timezone);
    const daysUntilStart = firstTripDate ? diffCalendarDays(todayYmd, firstTripDate) : null;

    const key = `${Number(lat).toFixed(2)},${Number(lng).toFixed(2)}|${firstTripDate}:${lastTripDate}`;
    const cached = readWeatherCache(key);
    const now = Date.now();
    if (!forceRefresh && cached && cached.fetchedAt && now - cached.fetchedAt < 30 * 60 * 1000) {
      return { ...cached, daysUntilStart, fromCache: true };
    }

    const byDate = {};
    const anyInHorizon = normalizedDates.some((dt) => {
      const diff = diffCalendarDays(todayYmd, dt);
      return diff !== null && diff >= -1 && diff <= 16;
    });

    const agenciesUsed = [];
    let resolvedTz = timezone;

    if (anyInHorizon) {
      // Primary authoritative forecast: 日本氣象廳 JMA (via Open-Meteo JMA model, up to 11 days)
      const needsJma = normalizedDates.some((dt) => {
        const diff = diffCalendarDays(todayYmd, dt);
        return diff !== null && diff >= -1 && diff <= 11;
      });
      if (needsJma) {
        try {
          const jmaUrl = `https://api.open-meteo.com/v1/jma?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lng)}&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset&timezone=${encodeURIComponent(timezone)}&forecast_days=11`;
          const res = await fetch(jmaUrl, { cache: 'no-store' });
          if (res.ok) {
            const data = await res.json();
            if (data.timezone) resolvedTz = data.timezone;
            if (data.daily && Array.isArray(data.daily.time)) {
              let matched = 0;
              data.daily.time.forEach((dt, i) => {
                if (dateSet.has(dt) && data.daily.temperature_2m_max[i] != null) {
                  byDate[dt] = {
                    weatherCode: data.daily.weather_code ? data.daily.weather_code[i] : 1,
                    tempMax: data.daily.temperature_2m_max[i],
                    tempMin: data.daily.temperature_2m_min[i],
                    pop: data.daily.precipitation_probability_max ? data.daily.precipitation_probability_max[i] : null,
                    sunrise: data.daily.sunrise ? data.daily.sunrise[i] : null,
                    sunset: data.daily.sunset ? data.daily.sunset[i] : null,
                    agency: '日本氣象廳 JMA'
                  };
                  matched++;
                }
              });
              if (matched > 0) agenciesUsed.push('日本氣象廳 JMA');
            }
          }
        } catch {
          // fallback to ECMWF below
        }
      }

      // Extended/fallback authoritative forecast: ECMWF (up to 16 days, global)
      const missingInHorizon = normalizedDates.filter((dt) => {
        if (byDate[dt]) return false;
        const diff = diffCalendarDays(todayYmd, dt);
        return diff !== null && diff >= -1 && diff <= 16;
      });

      if (missingInHorizon.length > 0) {
        try {
          const ecmwfUrl = `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lng)}&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset&timezone=${encodeURIComponent(timezone)}&models=ecmwf_ifs025&forecast_days=16`;
          const res = await fetch(ecmwfUrl, { cache: 'no-store' });
          if (res.ok) {
            const data = await res.json();
            if (data.timezone) resolvedTz = data.timezone;
            if (data.daily && Array.isArray(data.daily.time)) {
              let matched = 0;
              data.daily.time.forEach((dt, i) => {
                if (dateSet.has(dt) && !byDate[dt] && data.daily.temperature_2m_max[i] != null) {
                  byDate[dt] = {
                    weatherCode: data.daily.weather_code ? data.daily.weather_code[i] : 1,
                    tempMax: data.daily.temperature_2m_max[i],
                    tempMin: data.daily.temperature_2m_min[i],
                    pop: data.daily.precipitation_probability_max ? data.daily.precipitation_probability_max[i] : null,
                    sunrise: data.daily.sunrise ? data.daily.sunrise[i] : null,
                    sunset: data.daily.sunset ? data.daily.sunset[i] : null,
                    agency: 'ECMWF 歐洲氣象中心'
                  };
                  matched++;
                }
              });
              if (matched > 0) agenciesUsed.push('ECMWF');
            }
          }
        } catch {
          // ignore
        }
      }
    }

    const payload = {
      fetchedAt: now,
      isLive: true,
      forecastAvailable: Object.keys(byDate).length > 0,
      agencyName: agenciesUsed.length > 0 ? agenciesUsed.join(' / ') : '日本氣象廳 JMA / ECMWF',
      daysUntilStart,
      todayYmd,
      byDate,
      timezone: resolvedTz
    };
    writeWeatherCache(key, payload);
    return payload;
  }

  // ---------------- Timezone Clock Helper ----------------
  function formatTimeInZone(timeZone) {
    try {
      return new Intl.DateTimeFormat('zh-TW', {
        timeZone,
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
      }).format(new Date());
    } catch {
      return '--:--';
    }
  }

  // ---------------- AI JSON Validation & Prompt ----------------
  function validateTripJson(obj) {
    const errors = [];
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
      return { valid: false, errors: ['最外層必須是一個 JSON 物件 ({ ... })。'] };
    }
    if (!obj.meta || typeof obj.meta !== 'object') {
      errors.push('缺少必要區塊 "meta"（行程標題、目的地、時區與幣別設定）。');
    } else {
      ['title', 'destination', 'timezone', 'localCurrency', 'homeCurrency'].forEach((k) => {
        if (!obj.meta[k]) errors.push(`meta.${k} 為必填欄位。`);
      });
    }
    if (!Array.isArray(obj.days) || obj.days.length === 0) {
      errors.push('缺少 "days" 陣列，或天數為 0。');
    } else {
      obj.days.forEach((d, di) => {
        if (!d.title) errors.push(`第 ${di + 1} 天缺少 "title"。`);
        if (!Array.isArray(d.stops)) {
          errors.push(`第 ${di + 1} 天缺少 "stops" 陣列。`);
        } else {
          d.stops.forEach((s, si) => {
            if (!s.title) errors.push(`第 ${di + 1} 天第 ${si + 1} 站缺少 "title"。`);
            if (typeof s.lat !== 'number' || typeof s.lng !== 'number') {
              errors.push(`第 ${di + 1} 天「${s.title || si + 1}」缺少有效經緯度數字 lat / lng（地圖定位用）。`);
            }
          });
        }
      });
    }
    return { valid: errors.length === 0, errors };
  }

  function buildAiPromptTemplate(sampleMeta) {
    return `請把我的旅遊清單轉換成以下 Travel Itinerary Template 專用 JSON 格式（直接輸出純 JSON，不要加多餘說明，確保經緯度 lat/lng 準確）：

【必填結構】
{
  "meta": {
    "id": "unique-trip-id",
    "title": "行程主標題（例如：大阪京都賞楓 6 日）",
    "subtitle": "日期區間與基地說明",
    "destination": "目的地城市",
    "country": "國家",
    "timezone": "IANA 時區，例如 Asia/Tokyo、Asia/Seoul、Europe/Paris",
    "homeTimezone": "Asia/Taipei",
    "localCurrency": "當地幣別 ISO 代碼，例如 JPY、KRW、EUR、USD",
    "homeCurrency": "TWD",
    "startDate": "YYYY-MM-DD",
    "endDate": "YYYY-MM-DD",
    "travelers": 1,
    "defaultCenter": { "lat": 35.6938, "lng": 139.776, "zoom": 12 },
    "icCard": "建議使用的交通卡或票券",
    "generalNotes": ["總注意事項 1", "總注意事項 2"]
  },
  "flights": [
    {
      "direction": "outbound 或 return",
      "date": "YYYY-MM-DD",
      "dateLabel": "1/9（五）",
      "airline": "航空公司",
      "flightNumber": "班號",
      "departureAirport": "出發機場",
      "departureCode": "TPE",
      "departureTime": "08:00",
      "departureTerminal": "T1",
      "arrivalAirport": "抵達機場",
      "arrivalCode": "NRT",
      "arrivalTime": "12:20",
      "arrivalTerminal": "T2",
      "checkInNote": "報到與出關提醒"
    }
  ],
  "accommodations": [
    {
      "name": "中文飯店名",
      "localName": "當地語言飯店名（給司機看大字卡用）",
      "address": "中文地址",
      "localAddress": "當地語言完整地址",
      "lat": 35.6946,
      "lng": 139.8148,
      "checkInDate": "YYYY-MM-DD",
      "checkInTime": "15:00",
      "checkOutDate": "YYYY-MM-DD",
      "checkOutTime": "10:00",
      "nearestStation": "最近車站與步行時間",
      "notes": ["住宿備註"]
    }
  ],
  "days": [
    {
      "dayNumber": 1,
      "date": "YYYY-MM-DD",
      "dateLabel": "1/9",
      "weekday": "五",
      "title": "當日主題",
      "area": "當日活動區域",
      "weatherCoords": { "name": "天氣顯示區域名", "lat": 35.7101, "lng": 139.8107 },
      "sunsetTime": "16:45",
      "seasonalTempHint": { "min": 2, "max": 10, "note": "季節穿衣提示" },
      "swappableWithDay": { "dayNumber": 7, "reason": "若可與某天依天氣對調請填寫，否則省略" },
      "dayNotes": ["當日重要備註"],
      "stops": [
        {
          "id": "d1-s1",
          "time": "13:20",
          "title": "景點/餐廳/車站名稱",
          "localName": "當地語言店名或地名",
          "category": "flight | hotel | sight | food | shopping | transport | activity",
          "area": "所屬區域（依地點排序用）",
          "address": "地址",
          "localAddress": "當地語言地址",
          "lat": 35.7719,
          "lng": 140.3929,
          "durationMins": 60,
          "openingHours": "營業時間",
          "closedDays": "公休日",
          "costLocalMin": 1380,
          "costLocalMax": 1380,
          "costDisplay": "¥1,380",
          "costCategory": "transport | food | ticket | shopping | hotel | other",
          "tags": ["建議訂位", "只收現金", "可退稅"],
          "notes": "詳細攻略與注意事項",
          "bookingProvider": "Klook（優先）/ TableCheck / 官網 / Google 地圖",
          "bookingUrl": "https://www.klook.com/zh-TW/...",
          "backupOption": { "title": "備案店名", "note": "替換說明", "lat": 35.66, "lng": 139.73, "area": "區域" },
          "transitFromPrev": {
            "mode": "train | subway | walk | bus | taxi | ferry | mixed",
            "summary": "簡短轉乘路線（例如：半藏門線 錦糸町→押上）",
            "details": "詳細轉乘站名、月台或出口指引",
            "alternatives": "省錢或免轉車替代路線",
            "rideMins": 15,
            "walkMins": 5,
            "totalMinsText": "約 20 分",
            "fareLocal": 180,
            "fareDisplay": "¥180",
            "icCard": true
          }
        }
      ]
    }
  ],
  "bookingsChecklist": [
    {
      "id": "bk-1",
      "date": "1/11 行程",
      "title": "需要提前搶票/訂位的項目",
      "status": "pending | open | booked",
      "openTimeNote": "開賣時間（台灣時間）",
      "detail": "注意事項",
      "provider": "Klook（優先）| TableCheck | Google 地圖 | 官網",
      "link": "https://www.klook.com/zh-TW/...",
      "fallbackLink": "https://...",
      "relatedDay": 3,
      "relatedStopId": "d3-s7"
    }
  ],
  "unscheduledSpots": [
    {
      "id": "un-1",
      "title": "沒排進去的景點/餐廳",
      "area": "區域",
      "reason": "沒排進去的原因",
      "replacementFor": "可替換哪一天的哪個行程",
      "lat": 35.66,
      "lng": 139.66,
      "notes": "補充說明"
    }
  ]
}

以下是我的旅遊清單／筆記，請幫我整理、補齊精準的經緯度座標與大眾運輸轉乘細節，輸出完整 JSON：
（貼上你的清單）`;
  }

  global.TravelServices = {
    CURRENCY_META,
    detectDeviceInfo,
    buildPlaceMapUrl,
    buildDirectionsMapUrl,
    isTransitLeg,
    fetchExchangeRates,
    formatCurrency,
    convertAmount,
    formatCostWithHome,
    fetchTripWeather,
    getWmoInfo,
    formatTimeInZone,
    validateTripJson,
    buildAiPromptTemplate
  };
})(window);
