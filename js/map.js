/**
 * Interactive Map Controller (Leaflet 1.9.4)
 * - Smooth pan, zoom, fit-bounds, fly-to
 * - Apple Maps / Google Maps visual style & provider switching
 * - Translucent curved chronological route arrows between stops (with midpoint transit badges)
 * - Numbered category pins + toggleable floating stop title chips
 * - Floating glassmorphism overlay cards for Stop & Transit details
 */
(function (global) {
  'use strict';

  const CATEGORY_META = {
    flight: { iconName: 'plane', color: '#0284C7', softBg: '#E0F2FE', label: '航班' },
    hotel: { iconName: 'hotel', color: '#5B4CE2', softBg: '#EEF2FF', label: '住宿' },
    sight: { iconName: 'camera', color: '#E11D48', softBg: '#FFE4E6', label: '景點' },
    food: { iconName: 'utensils', color: '#FF6A00', softBg: '#FFF4EC', label: '美食' },
    shopping: { iconName: 'shoppingBag', color: '#DB2777', softBg: '#FCE7F3', label: '購物' },
    transport: { iconName: 'train', color: '#00A870', softBg: '#E6F8F1', label: '交通' },
    activity: { iconName: 'sparkles', color: '#3264FF', softBg: '#EDF3FF', label: '體驗' }
  };

  const MODE_ICONS = {
    train: 'train',
    subway: 'subway',
    walk: 'walk',
    bus: 'bus',
    taxi: 'taxi',
    ferry: 'compass',
    mixed: 'route'
  };

  class TripMapController {
    constructor(containerId, callbacks = {}) {
      this.containerId = containerId;
      this.callbacks = callbacks;
      this.map = null;
      this.tileLayer = null;
      this.satLabelsLayer = null;
      this.routeLayer = null;
      this.markerLayer = null;
      this.backupLayer = null;

      this.provider = 'apple';
      this.layerType = 'default'; // 'default' | 'satellite'
      this.theme = 'light';
      this.showLabels = false;
      this.showAllDays = false;

      this.currentStops = [];
      this.selectedStopId = null;
      this.selectedLegIndex = null;
      this.legElements = [];
      this.markerByStopId = new Map();
    }

    init(center = { lat: 35.6938, lng: 139.776, zoom: 12 }) {
      if (this.map || typeof L === 'undefined') return;
      this.map = L.map(this.containerId, {
        center: [center.lat, center.lng],
        zoom: center.zoom || 12,
        zoomControl: false,
        attributionControl: true
      });

      L.control.zoom({ position: 'bottomleft' }).addTo(this.map);

      this.routeLayer = L.layerGroup().addTo(this.map);
      this.backupLayer = L.layerGroup().addTo(this.map);
      this.markerLayer = L.layerGroup().addTo(this.map);

      this.map.on('zoomend', () => this.updateLegVisibility());

      this.applyTileLayer();
    }

    setTheme(theme) {
      this.theme = theme === 'dark' ? 'dark' : 'light';
      this.applyTileLayer();
    }

    setProvider(provider) {
      this.provider = provider === 'google' ? 'google' : 'apple';
      this.applyTileLayer();
    }

    setLayerType(layerType) {
      this.layerType = layerType === 'satellite' ? 'satellite' : 'default';
      this.applyTileLayer();
    }

    setShowLabels(show) {
      this.showLabels = Boolean(show);
    }

    setShowAllDays(showAll) {
      this.showAllDays = Boolean(showAll);
    }

    applyTileLayer() {
      if (!this.map) return;
      if (this.tileLayer) {
        this.map.removeLayer(this.tileLayer);
        this.tileLayer = null;
      }
      if (this.satLabelsLayer) {
        this.map.removeLayer(this.satLabelsLayer);
        this.satLabelsLayer = null;
      }

      const container = this.map.getContainer();
      if (container) {
        container.classList.remove('map-style-apple', 'map-style-google', 'map-style-dark', 'map-style-satellite');
        if (this.layerType === 'satellite') {
          container.classList.add('map-style-satellite');
        } else if (this.theme === 'dark') {
          container.classList.add('map-style-dark');
        } else if (this.provider === 'apple') {
          container.classList.add('map-style-apple');
        } else {
          container.classList.add('map-style-google');
        }
      }

      if (this.layerType === 'satellite') {
        this.tileLayer = L.tileLayer(
          'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
          {
            maxZoom: 19,
            attribution: '&copy; Esri, Maxar, Earthstar Geographics'
          }
        ).addTo(this.map);

        this.satLabelsLayer = L.tileLayer(
          'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
          {
            maxZoom: 19,
            pane: 'overlayPane'
          }
        ).addTo(this.map);
        return;
      }

      const url = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}';
      const attribution = this.provider === 'apple'
        ? '&copy; Esri, HERE, Garmin, OpenStreetMap (Apple風格)'
        : '&copy; Esri, HERE, Garmin, OpenStreetMap (Google風格)';

      this.tileLayer = L.tileLayer(url, {
        maxZoom: 19,
        attribution
      }).addTo(this.map);
    }

    invalidateSize() {
      if (this.map) {
        this.map.invalidateSize({ animate: false });
        setTimeout(() => this.map.invalidateSize({ animate: false }), 150);
      }
    }

    /**
     * Build a gentle quadratic Bezier curve in projected Mercator coordinates
     * so overlapping outbound/return routes stay visually distinct.
     */
    buildCurvedRoute(fromLatLng, toLatLng, curveSign = 1) {
      const crs = L.CRS.EPSG3857;
      const p1 = crs.project(L.latLng(fromLatLng));
      const p2 = crs.project(L.latLng(toLatLng));

      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const dist = Math.hypot(dx, dy);

      if (dist < 1) {
        return { points: [fromLatLng, toLatLng], midLatLng: fromLatLng, arrowLatLng: toLatLng, angleDeg: 0 };
      }

      // Perpendicular offset (14% of chord, capped so long trips stay graceful)
      const offset = Math.min(dist * 0.16, 6500) * curveSign;
      const nx = -dy / dist;
      const ny = dx / dist;

      const cx = (p1.x + p2.x) / 2 + nx * offset;
      const cy = (p1.y + p2.y) / 2 + ny * offset;

      const bezierPoint = (t) => {
        const u = 1 - t;
        return L.point(
          u * u * p1.x + 2 * u * t * cx + t * t * p2.x,
          u * u * p1.y + 2 * u * t * cy + t * t * p2.y
        );
      };

      const bezierTangent = (t) => {
        const u = 1 - t;
        return L.point(
          2 * u * (cx - p1.x) + 2 * t * (p2.x - cx),
          2 * u * (cy - p1.y) + 2 * t * (p2.y - cy)
        );
      };

      const steps = 22;
      const points = [];
      for (let i = 0; i <= steps; i++) {
        const pt = crs.unproject(bezierPoint(i / steps));
        points.push([pt.lat, pt.lng]);
      }

      const midPt = crs.unproject(bezierPoint(0.5));
      const arrowT = 0.72;
      const arrowPt = crs.unproject(bezierPoint(arrowT));
      const tangent = bezierTangent(arrowT);
      // Screen coordinates have +Y downward while Mercator has +Y upward
      const angleRad = Math.atan2(-tangent.y, tangent.x);
      const angleDeg = (angleRad * 180) / Math.PI;

      return {
        points,
        midLatLng: [midPt.lat, midPt.lng],
        arrowLatLng: [arrowPt.lat, arrowPt.lng],
        angleDeg
      };
    }

    renderDay(day, allDays = [], options = {}) {
      if (!this.map) return;
      this.routeLayer.clearLayers();
      this.markerLayer.clearLayers();
      this.backupLayer.clearLayers();
      this.legElements = [];
      this.markerByStopId.clear();

      const stops = (day && Array.isArray(day.stops)) ? day.stops : [];
      this.currentStops = stops;
      this.selectedStopId = options.selectedStopId || null;
      this.selectedLegIndex = typeof options.selectedLegIndex === 'number' ? options.selectedLegIndex : null;

      // Optional: render muted pins from other days if showAllDays is enabled
      if (this.showAllDays && Array.isArray(allDays)) {
        allDays.forEach((d) => {
          if (day && d.dayNumber === day.dayNumber) return;
          (d.stops || []).forEach((s) => {
            if (!Number.isFinite(s.lat) || !Number.isFinite(s.lng)) return;
            const ghost = L.circleMarker([s.lat, s.lng], {
              radius: 5,
              color: '#64748b',
              weight: 1.5,
              fillColor: '#94a3b8',
              fillOpacity: 0.45,
              opacity: 0.65
            }).addTo(this.markerLayer);
            ghost.bindTooltip(`D${d.dayNumber} ${s.time} ${s.title}`, { direction: 'top', opacity: 0.9 });
            ghost.on('click', () => {
              if (this.callbacks.onSelectOtherDayStop) {
                this.callbacks.onSelectOtherDayStop(d.dayNumber, s.id);
              }
            });
          });
        });
      }

      // Draw translucent chronological route arrows between consecutive stops
      for (let i = 0; i < stops.length - 1; i++) {
        const from = stops[i];
        const to = stops[i + 1];
        if (!Number.isFinite(from.lat) || !Number.isFinite(from.lng) ||
            !Number.isFinite(to.lat) || !Number.isFinite(to.lng)) {
          continue;
        }
        // Skip zero-distance legs (same coordinate)
        const coordDiff = Math.hypot(to.lat - from.lat, to.lng - from.lng);
        if (coordDiff < 0.00025) continue;

        const transit = to.transitFromPrev || {};
        const isWalk = transit.mode === 'walk';
        const curveSign = i % 2 === 0 ? 1 : -1;
        const curve = this.buildCurvedRoute([from.lat, from.lng], [to.lat, to.lng], curveSign);

        const isLegSelected = this.selectedLegIndex === i;
        const baseColor = isWalk ? '#00A870' : '#3264FF';
        const activeColor = '#FF6A00';

        const polyline = L.polyline(curve.points, {
          color: isLegSelected ? activeColor : baseColor,
          weight: isLegSelected ? 5 : 3.5,
          opacity: isLegSelected ? 0.92 : 0.56,
          dashArray: isWalk ? '6 6' : null,
          lineCap: 'round',
          lineJoin: 'round'
        }).addTo(this.routeLayer);

        // Translucent directional arrowhead marker
        const arrowIcon = L.divIcon({
          className: 'map-route-arrow-wrap',
          iconSize: [24, 24],
          iconAnchor: [12, 12],
          html: `<div class="map-route-arrow ${isLegSelected ? 'is-active' : ''}" style="transform: rotate(${curve.angleDeg.toFixed(1)}deg); color: ${isLegSelected ? activeColor : baseColor};">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">
              <path d="M5 4l15 8-15 8 3.6-8z" fill-opacity="${isLegSelected ? '0.96' : '0.72'}"></path>
            </svg>
          </div>`
        });
        const arrowMarker = L.marker(curve.arrowLatLng, { icon: arrowIcon, zIndexOffset: 200 }).addTo(this.routeLayer);

        // Midpoint translucent transit pill
        const modeIconName = MODE_ICONS[transit.mode] || 'train';
        const modeSvg = global.TravelIcons ? global.TravelIcons.svg(modeIconName, 12) : '';
        const timeShort = transit.rideMins > 0
          ? `${transit.rideMins}分`
          : (transit.walkMins > 0 ? `走${transit.walkMins}分` : (transit.totalMinsText || '移動'));
        const fareShort = transit.fareLocal > 0 ? ` ¥${transit.fareLocal}` : '';
        const pillHtml = `<span class="map-transit-pill ${isLegSelected ? 'is-active' : ''}" title="點擊查看轉乘詳情">
          <span class="leg-seq">${i + 1}→${i + 2}</span>
          ${modeSvg}
          <span>${timeShort}${fareShort}</span>
        </span>`;

        const pillIcon = L.divIcon({
          className: 'map-transit-pill-wrap',
          iconSize: [0, 0],
          iconAnchor: [0, 0],
          html: pillHtml
        });
        const pillMarker = L.marker(curve.midLatLng, { icon: pillIcon, zIndexOffset: isLegSelected ? 500 : 250 }).addTo(this.routeLayer);

        const handleLegClick = (e) => {
          if (e && e.originalEvent) L.DomEvent.stopPropagation(e);
          this.selectLeg(i);
          if (this.callbacks.onSelectLeg) {
            this.callbacks.onSelectLeg(i, from, to);
          }
        };

        polyline.on('click', handleLegClick);
        arrowMarker.on('click', handleLegClick);
        pillMarker.on('click', handleLegClick);

        this.legElements.push({
          index: i,
          fromLatLng: [from.lat, from.lng],
          toLatLng: [to.lat, to.lng],
          polyline,
          arrowMarker,
          pillMarker,
          baseColor,
          activeColor
        });
      }

      // Draw numbered stop pins
      const boundsPts = [];
      stops.forEach((stop, idx) => {
        if (!Number.isFinite(stop.lat) || !Number.isFinite(stop.lng)) return;
        boundsPts.push([stop.lat, stop.lng]);

        const cat = CATEGORY_META[stop.category] || CATEGORY_META.sight;
        const isSelected = stop.id === this.selectedStopId;
        const labelHtml = this.showLabels
          ? `<span class="map-pin-label">${this.escapeHtml(stop.time)} ${this.escapeHtml(this.shortenTitle(stop.title))}</span>`
          : '';

        const pinIcon = L.divIcon({
          className: 'map-stop-pin-wrap',
          iconSize: [30, 30],
          iconAnchor: [15, 15],
          html: `<div class="map-stop-pin ${isSelected ? 'is-selected' : ''}" style="--pin-color: ${cat.color}">
            <span class="map-stop-num">${idx + 1}</span>
            ${labelHtml}
          </div>`
        });

        const marker = L.marker([stop.lat, stop.lng], {
          icon: pinIcon,
          zIndexOffset: isSelected ? 1000 : 400 + idx
        }).addTo(this.markerLayer);

        marker.on('click', () => {
          this.selectStop(stop.id, { pan: true });
          if (this.callbacks.onSelectStop) {
            this.callbacks.onSelectStop(stop.id);
          }
        });

        this.markerByStopId.set(stop.id, { marker, stop, idx });
      });

      if (options.fitBounds !== false && boundsPts.length > 0) {
        if (boundsPts.length === 1) {
          this.map.setView(boundsPts[0], 14, { animate: true });
        } else {
          this.map.fitBounds(boundsPts, {
            paddingTopLeft: [44, 72],
            paddingBottomRight: [44, 110],
            maxZoom: 15,
            animate: true
          });
        }
      }

      setTimeout(() => this.updateLegVisibility(), 120);
    }

    updateLegVisibility() {
      if (!this.map) return;
      this.legElements.forEach((leg) => {
        const p1 = this.map.latLngToContainerPoint(leg.fromLatLng);
        const p2 = this.map.latLngToContainerPoint(leg.toLatLng);
        const pixelDist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
        const pillEl = leg.pillMarker && leg.pillMarker.getElement();
        if (pillEl) {
          pillEl.style.display = (pixelDist >= 72 || leg.index === this.selectedLegIndex) ? '' : 'none';
        }
      });
    }

    fitCurrentDay() {
      if (!this.map) return;
      const pts = this.currentStops
        .filter((s) => Number.isFinite(s.lat) && Number.isFinite(s.lng))
        .map((s) => [s.lat, s.lng]);
      if (pts.length === 0) return;
      if (pts.length === 1) {
        this.map.flyTo(pts[0], 15, { duration: 0.6 });
      } else {
        this.map.fitBounds(pts, {
          paddingTopLeft: [44, 72],
          paddingBottomRight: [44, 110],
          maxZoom: 15,
          animate: true
        });
      }
    }

    selectStop(stopId, { pan = true } = {}) {
      this.selectedStopId = stopId;
      this.selectedLegIndex = null;

      this.markerByStopId.forEach(({ marker, stop }) => {
        const el = marker.getElement();
        if (!el) return;
        const pin = el.querySelector('.map-stop-pin');
        if (pin) {
          pin.classList.toggle('is-selected', stop.id === stopId);
        }
        marker.setZIndexOffset(stop.id === stopId ? 1000 : 400);
      });

      const found = this.markerByStopId.get(stopId);
      if (found && pan && this.map) {
        const targetZoom = Math.max(this.map.getZoom(), 14);
        this.map.flyTo([found.stop.lat, found.stop.lng], targetZoom, { duration: 0.55 });
      }
    }

    selectLeg(legIndex) {
      this.selectedLegIndex = legIndex;
      this.selectedStopId = null;

      this.legElements.forEach((item) => {
        const active = item.index === legIndex;
        item.polyline.setStyle({
          color: active ? item.activeColor : item.baseColor,
          weight: active ? 5 : 3.5,
          opacity: active ? 0.9 : 0.52
        });
        const arrowEl = item.arrowMarker.getElement();
        if (arrowEl) {
          const arrow = arrowEl.querySelector('.map-route-arrow');
          if (arrow) {
            arrow.classList.toggle('is-active', active);
            arrow.style.color = active ? item.activeColor : item.baseColor;
          }
        }
        const pillEl = item.pillMarker.getElement();
        if (pillEl) {
          const pill = pillEl.querySelector('.map-transit-pill');
          if (pill) pill.classList.toggle('is-active', active);
        }
      });

      const leg = this.legElements.find((l) => l.index === legIndex);
      if (leg && this.map) {
        this.map.fitBounds(leg.polyline.getBounds(), {
          padding: [80, 90],
          maxZoom: 15,
          animate: true
        });
      }
    }

    focusArbitraryPoint(lat, lng, label) {
      if (!this.map || !Number.isFinite(lat) || !Number.isFinite(lng)) return;
      this.backupLayer.clearLayers();
      const pin = L.marker([lat, lng]).addTo(this.backupLayer);
      if (label) {
        pin.bindPopup(`<strong>${this.escapeHtml(label)}</strong>`).openPopup();
      }
      this.map.flyTo([lat, lng], 14, { duration: 0.6 });
    }

    shortenTitle(str) {
      if (!str) return '';
      const clean = str.replace(/（.*?）/g, '').trim();
      return clean.length > 10 ? clean.slice(0, 10) + '…' : clean;
    }

    escapeHtml(str) {
      return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }
  }

  global.TripMapController = TripMapController;
  global.CATEGORY_META = CATEGORY_META;
  global.MODE_ICONS = MODE_ICONS;
})(window);
