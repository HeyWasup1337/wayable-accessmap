// Маршрут без барьеров.
// 1) Valhalla (бесплатный сервер FOSSGIS, данные OpenStreetMap) с профилем «инвалидная коляска»:
//    сам обходит лестницы и ступени из OSM, а барьеры, отмеченные пользователями в Wayable,
//    передаются как exclude_locations — маршрут их объезжает.
// 2) Если Valhalla недоступна — OSRM (пешеходный профиль, тоже FOSSGIS): берём несколько
//    вариантов и выбираем тот, рядом с которым меньше всего отмеченных барьеров.
(function () {
  const VALHALLA = "https://valhalla1.openstreetmap.de/route";
  const OSRM = "https://routing.openstreetmap.de/routed-foot/route/v1/driving/";
  const WHEELCHAIR_KMH = 3.6;

  // Декодер polyline (Valhalla использует точность 6 знаков)
  function decode(str, precision = 6) {
    const f = Math.pow(10, precision);
    const out = [];
    let i = 0, lat = 0, lng = 0;
    while (i < str.length) {
      for (const k of [0, 1]) {
        let shift = 0, result = 0, b;
        do { b = str.charCodeAt(i++) - 63; result |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
        const d = (result & 1) ? ~(result >> 1) : (result >> 1);
        if (k === 0) lat += d; else lng += d;
      }
      out.push([lat / f, lng / f]);
    }
    return out;
  }

  function haversine(a, b) {
    const R = 6371000, r = Math.PI / 180;
    const dLat = (b[0] - a[0]) * r, dLng = (b[1] - a[1]) * r;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }

  // Расстояние от точки до ломаной (в метрах, локальная проекция — достаточно точно для города)
  function distToLine(p, line) {
    const k = Math.cos(p[0] * Math.PI / 180) * 111320, m = 110540;
    const P = [p[1] * k, p[0] * m];
    let best = Infinity;
    for (let i = 1; i < line.length; i++) {
      const A = [line[i - 1][1] * k, line[i - 1][0] * m], B = [line[i][1] * k, line[i][0] * m];
      const dx = B[0] - A[0], dy = B[1] - A[1];
      const len2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((P[0] - A[0]) * dx + (P[1] - A[1]) * dy) / len2));
      const X = A[0] + t * dx - P[0], Y = A[1] + t * dy - P[1];
      best = Math.min(best, Math.sqrt(X * X + Y * Y));
    }
    return best;
  }

  async function fetchJson(url, ms = 15000) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), ms);
    try {
      const res = await fetch(url, { signal: ctl.signal, headers: { Accept: "application/json" } });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error((data && (data.error || data.message)) || "HTTP " + res.status);
      return data;
    } catch (e) {
      // Понятные причины вместо «Failed to fetch»
      if (e.name === "AbortError") throw new Error("timeout");
      if (e instanceof TypeError) throw new Error("network/CORS: " + e.message);
      throw e;
    } finally { clearTimeout(timer); }
  }

  async function viaValhalla(from, to, barriers, lang) {
    const body = {
      locations: [{ lat: from[0], lon: from[1], radius: 10 }, { lat: to[0], lon: to[1], radius: 10 }],
      costing: "pedestrian",
      costing_options: { pedestrian: { type: "wheelchair", step_penalty: 10000, use_hills: 0.1, walking_speed: WHEELCHAIR_KMH } },
      exclude_locations: barriers.map(b => ({ lat: b.lat, lon: b.lng })),
      directions_options: { units: "kilometers", language: lang === "en" ? "en-US" : "ru-RU" }
    };
    const data = await fetchJson(VALHALLA + "?json=" + encodeURIComponent(JSON.stringify(body)));
    if (!data || !data.trip || data.trip.status !== 0) throw new Error("no route");
    const line = [], steps = [];
    data.trip.legs.forEach(leg => {
      line.push(...decode(leg.shape, 6));
      leg.maneuvers.forEach(m => steps.push({ text: m.instruction, dist: Math.round(m.length * 1000), type: m.type }));
    });
    return {
      engine: "valhalla", line, steps,
      distance: data.trip.summary.length * 1000,
      time: data.trip.summary.time,
      stepsAvoided: true
    };
  }

  async function viaOsrm(from, to, barriers) {
    const url = `${OSRM}${from[1]},${from[0]};${to[1]},${to[0]}?overview=full&geometries=geojson&alternatives=3&steps=false`;
    const data = await fetchJson(url);
    if (!data || data.code !== "Ok" || !data.routes.length) throw new Error("no route");
    const scored = data.routes.map(r => {
      const line = r.geometry.coordinates.map(c => [c[1], c[0]]);
      const hits = barriers.filter(b => distToLine([b.lat, b.lng], line) < 25).length;
      return { r, line, hits };
    }).sort((a, b) => a.hits - b.hits || a.r.distance - b.r.distance);
    const best = scored[0];
    return {
      engine: "osrm", line: best.line, steps: [],
      distance: best.r.distance,
      time: best.r.distance / (WHEELCHAIR_KMH / 3.6),
      alternatives: scored.slice(1).map(s => s.line),
      stepsAvoided: false
    };
  }

  // places — все метки; барьеры = тип «Барьер» или оценка 1, если метка не помечена устаревшей
  async function plan(from, to, places, lang) {
    const straight = haversine(from, to);
    const isBarrier = p => (p.type === "problem" || p.rating <= 1) && !((p.outdated || 0) > (p.confirms || 0));
    // Барьеры в разумной окрестности (эллипс вокруг отрезка), не больше 50 ближайших
    const barriers = places.filter(isBarrier)
      .map(p => ({ p, d: haversine(from, [p.lat, p.lng]) + haversine([p.lat, p.lng], to) }))
      .filter(x => x.d < straight * 1.6 + 1500)
      .sort((a, b) => a.d - b.d).slice(0, 50).map(x => x.p)
      // не исключаем точку старта/финиша, иначе маршрут невозможен
      .filter(p => haversine(from, [p.lat, p.lng]) > 30 && haversine(to, [p.lat, p.lng]) > 30);

    // 1) Valhalla с исключением барьеров → 2) Valhalla без исключений (если барьер перекрыл
    // единственный проход) → 3) OSRM. Все ошибки собираем, чтобы показать причину.
    let route;
    const errors = [];
    try { route = await viaValhalla(from, to, barriers, lang); }
    catch (e) { errors.push("Valhalla: " + e.message); }
    if (!route && barriers.length) {
      try { route = await viaValhalla(from, to, [], lang); }
      catch (e) { errors.push("Valhalla (2): " + e.message); }
    }
    if (!route) {
      try { route = await viaOsrm(from, to, barriers); }
      catch (e) { errors.push("OSRM: " + e.message); }
    }
    if (!route) {
      const err = new Error(errors.join(" | "));
      err.details = errors;
      throw err;
    }
    console.info("Wayable route:", route.engine, errors);

    // Что осталось на пути и что полезного рядом
    route.hazards = places.filter(p => isBarrier(p) && distToLine([p.lat, p.lng], route.line) < 25);
    route.avoided = barriers.filter(b => !route.hazards.includes(b) && distToLine([b.lat, b.lng], route.line) < 400).length;
    route.helpers = places.filter(p => p.type !== "problem" && p.rating >= 3 && !isBarrier(p) && distToLine([p.lat, p.lng], route.line) < 120);
    return route;
  }

  window.Router = { plan, decode, distToLine };
})();
