// Wayable — карта доступности. Основная логика.
(function () {
  "use strict";
  const cfg = window.APP_CONFIG;
  const TYPES = window.PLACE_TYPES;
  const icon = window.icon;
  const { sign, post, slabs, slope, stateOf } = window.Signs;
  const LS = (k, v) => (v === undefined ? localStorage.getItem("accessmap." + k) : localStorage.setItem("accessmap." + k, v));

  // ---------- Состояние ----------
  const S = {
    lang: LS("lang") || "ru",
    theme: LS("theme") || (matchMedia("(prefers-contrast: more)").matches ? "contrast" : matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"),
    size: LS("size") || "normal",
    places: [],
    active: new Set(Object.keys(TYPES)),
    query: "",
    sort: "new",
    view: "list",
    selectedId: null,
    editing: null,
    form: { type: "ramp", rating: 4, photo: null, latlng: null },
    me: null
  };

  const $ = s => document.querySelector(s);
  const t = k => (window.I18N[S.lang][k] ?? window.I18N.ru[k] ?? k);
  const tType = k => window.I18N[S.lang].types[k];
  const tTypeLong = k => window.I18N[S.lang].typesLong[k];
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const word = p => t("ratingLabels")[p.rating];
  // Перерисовка группы кнопок без потери фокуса клавиатуры
  function keepFocus(box, draw) {
    const i = [...box.querySelectorAll("button")].indexOf(document.activeElement);
    draw();
    if (i >= 0) box.querySelectorAll("button")[i]?.focus({ preventScroll: true });
  }
  const isMobile = () => matchMedia("(max-width: 760px)").matches;
  const byId = id => S.places.find(p => p.id === id);

  // Расстояние в метрах (формула гаверсинусов)
  function dist(a, b) {
    const R = 6371000, r = Math.PI / 180;
    const dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  const fmtDist = m => (m < 1000 ? Math.round(m / 10) * 10 + " " + t("m") : (m / 1000).toFixed(m < 10000 ? 1 : 0) + " " + t("km"));
  const daysAgo = iso => {
    const d = Math.floor((Date.now() - new Date(iso)) / 864e5);
    return d <= 0 ? t("ago").today : d + " " + t("ago").day;
  };
  const isOutdated = p => (p.outdated || 0) > (p.confirms || 0);
  const votedSet = () => new Set(JSON.parse(LS("voted") || "[]"));

  // ---------- Карта ----------
  const savedView = (() => { try { return JSON.parse(LS("view")); } catch { return null; } })();
  const startView = savedView || cfg.defaultView || { lat: 20, lng: 0, zoom: 2 };
  const map = L.map("map", { zoomControl: false, worldCopyJump: true }).setView([startView.lat, startView.lng], startView.zoom);
  map.on("moveend", () => { const c = map.getCenter(); LS("view", JSON.stringify({ lat: c.lat, lng: c.lng, zoom: map.getZoom() })); });
  L.control.zoom({ position: "bottomright" }).addTo(map);
  // Основная подложка — собственный векторный стиль (mapstyle.js). Если WebGL или сервер
  // векторных тайлов недоступны, включается растровая подложка ниже (бесплатно, без ключей). Если сервер плиток не отвечает, автоматически
  // переключаемся на следующий. Через localhost (start.bat) первым идёт OpenStreetMap,
  // при открытии файлом (file://) OSM блокирует запросы, поэтому первым идёт Esri.
  const OSM_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
  const ESRI_ATTR = 'Tiles &copy; <a href="https://www.esri.com">Esri</a>';
  const PROVIDERS = {
    osm:      { url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png", attr: OSM_ATTR, maxZoom: 19 },
    osmHot:   { url: "https://{s}.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png", attr: OSM_ATTR + ', <a href="https://www.hotosm.org">HOT</a>', maxZoom: 19, subdomains: "abc" },
    esri:     { url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}", attr: ESRI_ATTR + ", HERE, Garmin, " + OSM_ATTR, maxZoom: 19 },
    esriDark: { url: "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}", attr: ESRI_ATTR + ", HERE, Garmin, " + OSM_ATTR, maxZoom: 16, dark: true }
  };
  const isHttp = location.protocol.startsWith("http");
  const CHAINS = {
    light: isHttp ? ["osm", "esri", "osmHot"] : ["esri", "osmHot", "osm"],
    dark: isHttp ? ["esriDark", "osm", "esri"] : ["esriDark", "esri", "osmHot"]
  };
  let tiles = null, chainKey = null, chainPos = 0, tileErrors = 0;
  function useProvider() {
    const name = CHAINS[chainKey][chainPos];
    const pr = PROVIDERS[name];
    tiles?.remove();
    tileErrors = 0;
    tiles = L.tileLayer(pr.url, { maxZoom: pr.maxZoom, maxNativeZoom: pr.maxZoom, subdomains: pr.subdomains || "abc", attribution: pr.attr })
      .on("tileerror", () => {
        // Много ошибок подряд: этот сервер недоступен, пробуем следующий
        if (++tileErrors === 6 && chainPos < CHAINS[chainKey].length - 1) { chainPos++; useProvider(); }
      })
      .on("tileload", () => { tileErrors = 0; })
      .addTo(map);
    // Светлую карту в тёмной теме затемняем фильтром
    document.documentElement.classList.toggle("tiles-invert", S.theme === "dark" && !pr.dark);
  }
  let vector = null, vectorOff = !window.MapStyle.supported(), vectorReady = false;
  function applyTiles() {
    if (!vectorOff) return applyVector();
    const key = S.theme === "dark" ? "dark" : "light";
    if (key === chainKey && tiles) { document.documentElement.classList.toggle("tiles-invert", S.theme === "dark" && !PROVIDERS[CHAINS[key][chainPos]].dark); return; }
    chainKey = key; chainPos = 0;
    useProvider();
  }
  function applyVector() {
    const style = window.MapStyle.build(S.theme, S.lang);
    if (vector) { vector.getMaplibreMap()?.setStyle(style, { diff: false }); return; }
    vector = L.maplibreGL({ style });
    const built = S.theme + S.lang;
    // Подписи улиц рисуются шрифтом сайта, поэтому сначала ждём его загрузки
    const fonts = Promise.all(["400", "500"].map(w => document.fonts.load(w + " 24px Overpass", "AaАаĀā")));
    Promise.race([fonts, new Promise(ok => setTimeout(ok, 2500))]).catch(() => {}).then(() => {
      try {
        vector.addTo(map);
        const gl = vector.getMaplibreMap();
        if (built !== S.theme + S.lang) gl.setStyle(window.MapStyle.build(S.theme, S.lang));
        gl.on("sourcedata", e => { if (e.sourceId === "omt" && e.tile) vectorReady = true; });
        gl.on("error", () => { if (!vectorReady) toRaster(); });
        setTimeout(() => { if (!vectorReady) toRaster(); }, 12000);
      } catch { toRaster(); }
    });
  }
  function toRaster() {
    if (vectorOff) return;
    vectorOff = true;
    // Не удаляем карту изнутри её же события
    setTimeout(() => { try { vector.remove(); } catch { /* уже удалена */ } applyTiles(); }, 0);
  }

  const markScale = () => map.getContainer().classList.toggle("far", map.getZoom() < 15);
  map.on("zoomend", markScale);
  markScale();

  const markerLayer = L.layerGroup().addTo(map);
  const markers = new Map();
  let formMarker = null;
  let meMarker = null;

  function pinIcon(p, selected) {
    return L.divIcon({
      className: "pin-wrap" + (selected ? " selected" : ""),
      html: post(p.type, stateOf(p)),
      iconSize: [44, 62], iconAnchor: [22, 57]
    });
  }

  function matches(p) {
    if (!S.active.has(p.type)) return false;
    if (!S.query) return true;
    return (p.name + " " + (p.description || "") + " " + tType(p.type)).toLowerCase().includes(S.query);
  }

  function renderMarkers() {
    markerLayer.clearLayers();
    markers.clear();
    S.places.filter(matches).forEach(p => {
      const m = L.marker([p.lat, p.lng], { icon: pinIcon(p, p.id === S.selectedId), keyboard: true, title: `${p.name}. ${tType(p.type)}, ${word(p)}`, riseOnHover: true })
        .bindTooltip(esc(p.name), { direction: "top", offset: [0, -58], className: "pin-tip" })
        .on("click", () => select(p.id, false));
      markerLayer.addLayer(m);
      markers.set(p.id, m);
    });
  }

  function refreshSelectedIcon(prevId) {
    [prevId, S.selectedId].forEach(id => {
      const m = markers.get(id), p = byId(id);
      if (m && p) m.setIcon(pinIcon(p, id === S.selectedId));
    });
  }

  // ---------- Фильтры ----------
  function renderChips() {
    const box = $("#filters");
    keepFocus(box, () => { box.innerHTML = "";
    Object.keys(TYPES).forEach(key => {
      const n = S.places.filter(p => p.type === key).length;
      const b = document.createElement("button");
      b.className = "chip";
      b.setAttribute("aria-pressed", S.active.has(key));
      b.innerHTML = `${sign(key, 30)}<span>${esc(tType(key))}</span><span class="chip-n">${n}</span>`;
      b.addEventListener("click", () => {
        // Клик по единственному активному — включить все; иначе переключить
        if (S.active.has(key)) S.active.delete(key); else S.active.add(key);
        if (!S.active.size) Object.keys(TYPES).forEach(k => S.active.add(k));
        renderChips(); renderMarkers(); renderList();
      });
      box.appendChild(b);
    }); });
  }

  // ---------- Список и индекс ----------
  function inView() {
    const b = map.getBounds().pad(0.05);
    return S.places.filter(p => matches(p) && b.contains([p.lat, p.lng]));
  }

  function renderList() {
    const items = inView();
    const sorters = {
      new: (a, b) => String(b.createdAt).localeCompare(String(a.createdAt)),
      best: (a, b) => b.rating - a.rating,
      worst: (a, b) => (a.type === "problem" ? 0 : a.rating) - (b.type === "problem" ? 0 : b.rating)
    };
    items.sort(sorters[S.sort]);

    // Индекс доступности: барьер = 0, остальные = оценка/5
    const score = items.length ? Math.round(items.reduce((s, p) => s + (p.type === "problem" ? 0 : p.rating / 5), 0) / items.length * 100) : null;
    $("#ringVal").textContent = score ?? "—";
    slope($("#slope"), score ?? 0);
    const problems = items.filter(p => p.type === "problem").length;
    const avg = items.length ? (items.reduce((s, p) => s + Number(p.rating), 0) / items.length).toFixed(1) : "—";
    $("#stats").innerHTML = `<div><b>${items.length}</b>${t("total")}</div><div><b>${problems}</b>${t("problems")}</div><div><b>${avg}</b>${t("avg")}</div>`;

    const list = $("#placeList");
    list.innerHTML = "";
    if (!items.length) {
      list.innerHTML = `<li class="empty">${S.places.length ? t("noResults") : t("empty")}</li>`;
      return;
    }
    items.forEach(p => {
      const li = document.createElement("li");
      const trust = isOutdated(p) ? `<span class="trust warn">${t("outdatedWarn")}</span>`
        : p.confirms ? `<span class="trust" title="${t("verified")}: ${p.confirms}">${icon("check", 15)}${p.confirms}</span>` : "";
      li.innerHTML = `<button class="place-item">
          <span class="place-thumb">${p.photo ? `<img src="${esc(p.photo)}" alt="">` : sign(p.type, 44, stateOf(p))}</span>
          <span class="place-main"><b>${esc(p.name)}</b>
            <span class="place-meta"><span class="place-word ${stateOf(p)}">${esc(tType(p.type))}, ${esc(word(p).toLowerCase())}</span>${trust}${
              S.me ? `<span class="distance">${fmtDist(dist(S.me, p))}</span>` : ""}</span>
          </span>
        </button>`;
      li.firstElementChild.addEventListener("click", () => select(p.id, true));
      list.appendChild(li);
    });
  }

  // ---------- Вьюхи панели ----------
  function showView(v) {
    S.view = v;
    ["list", "detail", "form", "route"].forEach(n => ($("#view" + n[0].toUpperCase() + n.slice(1)).hidden = n !== v));
    if (v !== "form") clearFormMarker();
    if (v !== "route") clearRoute();
    if (v === "list") { setHash(""); renderList(); }
    if (isMobile()) setSheet(v === "detail" || v === "route" ? "half" : v === "form" ? "full" : (sheetState() === "full" ? "full" : "peek"));
  }

  function select(id, fly) {
    const prev = S.selectedId;
    S.selectedId = id;
    refreshSelectedIcon(prev);
    const p = byId(id);
    if (!p) return showView("list");
    renderDetail(p);
    showView("detail");
    focusOn(L.latLng(p.lat, p.lng), fly ? Math.max(map.getZoom(), 16) : map.getZoom());
    setHash("place=" + id);
  }

  function deselect() {
    const prev = S.selectedId;
    S.selectedId = null;
    refreshSelectedIcon(prev);
    showView("list");
  }

  function renderDetail(p) {
    const state = stateOf(p);
    const box = $("#viewDetail");
    const apple = `https://maps.apple.com/?daddr=${p.lat},${p.lng}&dirflg=w`;
    const google = `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}&travelmode=walking`;
    const osm = `https://www.openstreetmap.org/directions?engine=fossgis_osrm_foot&route=%3B${p.lat}%2C${p.lng}`;
    box.innerHTML = `
      <div class="detail">
        ${p.photo ? `<img class="detail-photo" src="${esc(p.photo)}" alt="${esc(p.name)}">` : ""}
        <div class="detail-hero ${state}">
          <button class="icon-btn" id="dBack" aria-label="${t("back")}">${icon("back")}</button>
          <div class="hero-row">${sign(p.type, 104, state)}
            <div><p class="hero-word">${esc(word(p))}</p>${slabs(p.rating)}<span class="sr">${p.rating}/5</span></div>
          </div>
        </div>
        <h2>${esc(p.name)}</h2>
        <p class="kind">${esc(tTypeLong(p.type))}</p>
        ${isOutdated(p) ? `<div class="warn-banner">${icon("problem", 18)}${t("outdatedWarn")}</div>` : ""}
        ${p.description ? `<p class="desc">${esc(p.description)}</p>` : ""}
        <div class="action-grid">
          <button class="action" id="dRoute">${icon("route")}${t("route")}</button>
          <button class="action" id="dShare">${icon("share")}${t("share")}</button>
          <button class="action" id="dEdit">${icon("edit")}${t("edit")}</button>
          <button class="action danger" id="dDel">${icon("trash")}<span>${t("delete")}</span></button>
        </div>
        <div class="verify">
          <b>${t("stillTrue")}</b>
          <small>${p.confirms ? `${t("verified")}: ${p.confirms} ${t("times")}${p.lastConfirmedAt ? `, ${t("lastCheck")} ${daysAgo(p.lastConfirmedAt)}` : ""}` : t("neverChecked")}${p.outdated ? `. ${t("noLonger")}: ${p.outdated}` : ""}</small>
          <div class="row">
            <button class="btn yes" id="vYes" ${votedSet().has(p.id) ? "disabled" : ""}>${icon("check", 18)}${t("yesTrue")}</button>
            <button class="btn no" id="vNo" ${votedSet().has(p.id) ? "disabled" : ""}>${icon("x", 18)}${t("noLonger")}</button>
          </div>
        </div>
        <div class="meta">${S.me ? `<span class="distance">${fmtDist(dist(S.me, p))}</span> ${t("fromMe")}<br>` : ""}${t("added")}: ${p.createdAt ? new Date(p.createdAt).toLocaleDateString({ ru: "ru-RU", uz: "uz-UZ", en: "en-GB" }[S.lang]) : "—"}<br>${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}</div>
      </div>`;
    box.querySelector("#dBack").onclick = deselect;
    box.querySelector("#dRoute").onclick = () => openRoute(p);
    box.querySelector("#dEdit").onclick = () => openForm(p);
    const vote = async kind => {
      const voted = votedSet();
      if (voted.has(p.id)) return toast(t("alreadyVoted"), true);
      try {
        const upd = await Store.vote(p.id, kind);
        voted.add(p.id);
        LS("voted", JSON.stringify([...voted]));
        if (upd) Object.assign(p, upd);
        toast(t("thanks"));
        renderDetail(p);
        renderList();
        refreshSelectedIcon(null);
      } catch (e) { toast(e.message, true); }
    };
    box.querySelector("#vYes").onclick = () => vote("confirm");
    box.querySelector("#vNo").onclick = () => vote("outdated");
    box.querySelector("#dShare").onclick = async () => {
      const url = location.href.split("#")[0] + "#place=" + p.id;
      try {
        if (navigator.share) await navigator.share({ title: p.name, url });
        else { await navigator.clipboard.writeText(url); toast(t("linkCopied")); }
      } catch { /* пользователь закрыл окно */ }
    };
    const del = box.querySelector("#dDel");
    let armTimer;
    del.onclick = async () => {
      if (!del.classList.contains("armed")) {
        del.classList.add("armed");
        del.querySelector("span").textContent = t("confirmDelete");
        armTimer = setTimeout(() => { del.classList.remove("armed"); del.querySelector("span").textContent = t("delete"); }, 3500);
        return;
      }
      clearTimeout(armTimer);
      try {
        await Store.remove(p.id);
        toast(t("deleted"));
        S.selectedId = null;
        await reload();
        showView("list");
      } catch (e) { toast(e.message, true); }
    };
  }

  // ---------- Форма ----------
  const form = $("#placeForm");

  function buildTypeGrid() {
    const g = $("#typeGrid");
    keepFocus(g, () => { g.innerHTML = "";
    g.setAttribute("role", "radiogroup");
    Object.keys(TYPES).forEach(k => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "type-opt";
      b.setAttribute("role", "radio");
      b.setAttribute("aria-checked", S.form.type === k);
      b.title = tTypeLong(k);
      b.innerHTML = `${sign(k, 40)}<span>${esc(tType(k))}</span>`;
      b.onclick = () => { S.form.type = k; buildTypeGrid(); updateFormMarker(); };
      g.appendChild(b);
    }); });
  }

  function buildRate() {
    const r = $("#rateInput");
    keepFocus(r, () => { r.innerHTML = "";
    for (let i = 1; i <= 5; i++) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = i;
      b.setAttribute("role", "radio");
      b.setAttribute("aria-checked", S.form.rating === i);
      b.setAttribute("aria-label", `${i}/5 — ${t("ratingLabels")[i]}`);
      b.className = i <= S.form.rating ? "on" : "";
      b.onclick = () => { S.form.rating = i; buildRate(); updateFormMarker(); };
      r.appendChild(b);
    } });
    $("#rateLabel").textContent = t("ratingLabels")[S.form.rating];
  }

  function setPhoto(dataUrl) {
    S.form.photo = dataUrl;
    const img = $("#photoPreview");
    img.hidden = !dataUrl;
    img.src = dataUrl || "";
    $(".dz-empty").hidden = !!dataUrl;
    $("#photoRemove").hidden = !dataUrl;
  }

  function updateCoords() {
    const ll = S.form.latlng;
    $("#coordsText").textContent = `${ll.lat.toFixed(5)}, ${ll.lng.toFixed(5)}`;
  }

  function updateFormMarker() {
    if (!S.form.latlng) return;
    const fake = { type: S.form.type, rating: S.form.rating };
    if (!formMarker) {
      formMarker = L.marker(S.form.latlng, { icon: pinIcon(fake, true), draggable: true, title: t("newPlace"), zIndexOffset: 2000 }).addTo(map);
      formMarker.on("dragend", () => { S.form.latlng = formMarker.getLatLng(); updateCoords(); });
    } else {
      formMarker.setLatLng(S.form.latlng).setIcon(pinIcon(fake, true));
    }
  }

  function clearFormMarker() {
    formMarker?.remove();
    formMarker = null;
  }

  function openForm(place, latlng) {
    S.editing = place || null;
    S.form = {
      type: place?.type || "ramp",
      rating: place?.rating || 4,
      photo: place?.photo || null,
      latlng: place ? L.latLng(place.lat, place.lng) : latlng
    };
    form.reset();
    form.name.value = place?.name || "";
    form.description.value = place?.description || "";
    $("#nameErr").hidden = true;
    $("#formTitle").textContent = place ? t("editPlace") : t("newPlace");
    buildTypeGrid();
    buildRate();
    setPhoto(S.form.photo);
    updateCoords();
    showView("form");
    updateFormMarker();
    if (place) { const m = markers.get(place.id); m && markerLayer.removeLayer(m); }
    setTimeout(() => form.name.focus({ preventScroll: true }), 50);
  }

  function closeForm() {
    const back = S.editing;
    clearFormMarker();
    renderMarkers();
    if (back) select(back.id, false); else showView("list");
  }

  $("#formBack").onclick = closeForm;
  $("#formCancel").onclick = closeForm;

  form.addEventListener("submit", async e => {
    e.preventDefault();
    const name = form.name.value.trim();
    if (!name) { $("#nameErr").hidden = false; form.name.focus(); return; }
    const place = {
      ...(S.editing || {}),
      name,
      type: S.form.type,
      description: form.description.value.trim(),
      rating: S.form.rating,
      lat: S.form.latlng.lat,
      lng: S.form.latlng.lng,
      photo: S.form.photo
    };
    try {
      const saved = await Store.upsert(place);
      clearFormMarker();
      toast(t("saved"));
      await reload();
      select(saved.id, false);
    } catch (err) {
      toast(/QUOTA|quota/i.test(err.message) ? t("storageFull") : err.message, true);
    }
  });

  // Фото: уменьшаем до 900px, чтобы влезало в хранилище
  function resizeImage(file, max = 900, quality = 0.72) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onerror = reject;
      img.onload = () => {
        const k = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement("canvas");
        c.width = Math.round(img.width * k);
        c.height = Math.round(img.height * k);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        resolve(c.toDataURL("image/jpeg", quality));
      };
      img.src = url;
    });
  }
  async function takeFile(f) {
    if (!f || !f.type.startsWith("image/")) return;
    try { setPhoto(await resizeImage(f)); } catch { toast(t("importError"), true); }
  }
  form.photo.addEventListener("change", () => takeFile(form.photo.files[0]));
  const dz = $("#dropzone");
  dz.addEventListener("dragover", e => { e.preventDefault(); dz.classList.add("drag"); });
  dz.addEventListener("dragleave", () => dz.classList.remove("drag"));
  dz.addEventListener("drop", e => { e.preventDefault(); dz.classList.remove("drag"); takeFile(e.dataTransfer.files[0]); });
  $("#photoRemove").onclick = () => { setPhoto(null); form.photo.value = ""; };

  // ---------- Режим выбора точки ----------
  let pickMode = "add";
  function startPicking(mode = "add") {
    if (S.view === "form") return;
    pickMode = mode;
    $("#picker .picker-bar b").textContent = t(mode === "origin" ? "pickOrigin" : "pickTitle");
    document.body.classList.add("picking");
    $("#picker").hidden = false;
    $("#pickDone").focus();
  }
  function stopPicking() {
    document.body.classList.remove("picking");
    $("#picker").hidden = true;
  }
  $("#btnAdd").onclick = () => startPicking("add");
  $("#pickCancel").onclick = stopPicking;
  $("#pickDone").onclick = () => {
    const sz = map.getSize();
    const c = map.containerPointToLatLng([sz.x / 2, sz.y / 2]);
    stopPicking();
    if (pickMode === "origin") { setOrigin(c, "onMap"); return; }
    openForm(null, c);
  };

  map.on("click", e => {
    if (document.body.classList.contains("picking")) return;
    if (S.view === "form") { S.form.latlng = e.latlng; updateFormMarker(); updateCoords(); return; }
    if (S.view === "route") { setOrigin(e.latlng, "onMap"); return; }
    if (isMobile()) { setSheet("peek"); return; }
    openForm(null, e.latlng);
  });
  map.on("moveend", () => { if (S.view === "list") renderList(); });

  // ---------- Маршрут без барьеров ----------
  const routeLayer = L.layerGroup().addTo(map);
  let routeReq = 0;
  const fmtTime = sec => {
    const m = Math.max(1, Math.round(sec / 60));
    return m < 60 ? `${m} ${t("min")}` : `${Math.floor(m / 60)} ${t("hr")} ${m % 60} ${t("min")}`;
  };

  function clearRoute() {
    routeLayer.clearLayers();
    routeReq++;
  }

  function openRoute(p) {
    S.routeTo = p;
    S.route = null;
    showView("route");
    if (S.me) setOrigin(S.me, "myLocation");
    else { S.routeFrom = null; renderRoute("origin"); }
  }

  function setOrigin(ll, label) {
    S.routeFrom = L.latLng(ll);
    S.routeFromLabel = label;
    if (S.view !== "route") showView("route");
    buildRoute();
  }

  async function buildRoute() {
    const id = ++routeReq;
    const to = S.routeTo;
    routeLayer.clearLayers();
    L.marker(S.routeFrom, { icon: L.divIcon({ className: "", html: '<div class="start-dot"></div>', iconSize: [22, 22] }), interactive: false }).addTo(routeLayer);
    renderRoute("loading");
    try {
      const r = await Router.plan([S.routeFrom.lat, S.routeFrom.lng], [to.lat, to.lng], S.places, S.lang);
      if (id !== routeReq) return;
      r.helpers = r.helpers.filter(h => h.id !== to.id);
      S.route = r;
      drawRoute(r);
      renderRoute("done");
    } catch (e) {
      console.warn(e);
      if (id !== routeReq) return;
      S.routeError = e.message;
      renderRoute("error");
    }
  }

  function drawRoute(r) {
    (r.alternatives || []).forEach(line => L.polyline(line, { color: "#7C8794", weight: 5, opacity: .7, dashArray: "6 8", interactive: false }).addTo(routeLayer));
    // Маршрут выглядит как направляющая тактильная плитка: синяя полоса с белыми рёбрами
    const css = getComputedStyle(document.documentElement);
    const col = v => css.getPropertyValue(v).trim();
    L.polyline(r.line, { color: col("--route-edge"), weight: 16, interactive: false }).addTo(routeLayer);
    L.polyline(r.line, { color: col("--route"), weight: 11, interactive: false }).addTo(routeLayer);
    L.polyline(r.line, { color: col("--route-rib"), weight: 3, dashArray: "11 9", lineCap: "butt", interactive: false }).addTo(routeLayer);
    r.hazards.forEach(h => L.circleMarker([h.lat, h.lng], { radius: 24, color: col("--stop"), weight: 4, fillOpacity: .15, interactive: false }).addTo(routeLayer));
    const b = L.latLngBounds(r.line);
    map.flyToBounds(b, {
      duration: .7,
      paddingTopLeft: isMobile() ? [30, 150] : [70, 150],
      paddingBottomRight: isMobile() ? [30, innerHeight * 0.58] : [110, 90]
    });
  }

  function renderRoute(state) {
    const to = S.routeTo;
    const box = $("#viewRoute");
    const fromText = S.routeFrom ? t(S.routeFromLabel || "onMap") : t("chooseStart");
    let body = "";
    if (state === "loading") body = `<div class="route-loading"><span class="spinner"></span>${t("routing")}</div>`;
    if (state === "error") body = `<div class="warn-banner">${icon("problem", 18)}<span>${t("routeError")}<br><small class="err-detail">${esc(S.routeError || "")}</small></span></div>`;
    if (state === "done") {
      const r = S.route;
      const links = {
        "Google Maps": `https://www.google.com/maps/dir/?api=1&origin=${S.routeFrom.lat},${S.routeFrom.lng}&destination=${to.lat},${to.lng}&travelmode=walking`,
        "Apple Maps": `https://maps.apple.com/?saddr=${S.routeFrom.lat},${S.routeFrom.lng}&daddr=${to.lat},${to.lng}&dirflg=w`,
        "OpenStreetMap": `https://www.openstreetmap.org/directions?engine=fossgis_valhalla_foot&route=${S.routeFrom.lat}%2C${S.routeFrom.lng}%3B${to.lat}%2C${to.lng}`
      };
      body = `
        <div class="route-summary">
          <div class="rs-main"><b>${fmtTime(r.time)}</b><span>${fmtDist(r.distance)}</span></div>
          <div class="rs-badges">
            ${r.stepsAvoided ? `<span>${icon("check", 14)}${t("stepsAvoided")}</span>` : `<span class="warn">${icon("problem", 14)}${t("simpleMode")}</span>`}
            ${r.avoided ? `<span>${icon("check", 14)}${t("avoidedN")}: ${r.avoided}</span>` : ""}
          </div>
        </div>
        ${r.hazards.length ? `<div class="hazards"><b>${icon("problem", 18)}${t("hazardsTitle")}</b>${r.hazards.map(h => `<button class="hz" data-id="${esc(h.id)}">${esc(h.name)}</button>`).join("")}</div>` : ""}
        ${r.helpers.length ? `<h3 class="sub">${t("alongTitle")}</h3><div class="helpers">${r.helpers.slice(0, 8).map(h => `<button class="helper" data-id="${esc(h.id)}">${sign(h.type, 32, stateOf(h))}<span>${esc(h.name)}</span></button>`).join("")}</div>` : ""}
        ${r.steps.length ? `<h3 class="sub">${t("stepsTitle")}</h3><ol class="steps">${r.steps.map(st => `<li><span>${esc(st.text)}</span>${st.dist ? `<small>${fmtDist(st.dist)}</small>` : ""}</li>`).join("")}</ol>` : ""}
        <h3 class="sub">${t("openIn")}</h3>
        <div class="route-links">${Object.entries(links).map(([n, u]) => `<a href="${u}" target="_blank" rel="noopener">${n}</a>`).join("")}</div>
        ${isMobile() ? "" : `<p class="muted small-hint">${t("clickToChange")}</p>`}`;
    }
    box.innerHTML = `
      <div class="view-head">
        <button class="icon-btn flat" id="rBack" aria-label="${t("back")}">${icon("back")}</button>
        <h2>${t("routeTitle")}</h2>
      </div>
      <div class="route-ends">
        <div class="end"><span class="end-dot from"></span><div><small>${t("routeFrom")}</small><b>${esc(fromText)}</b></div></div>
        <div class="end"><span class="end-sign">${sign(to.type, 30, stateOf(to))}</span><div><small>${t("routeTo")}</small><b>${esc(to.name)}</b></div></div>
      </div>
      <div class="origin-btns">
        <button class="btn ghost" id="oMe">${icon("locate", 18)}${t("myLocation")}</button>
        <button class="btn ghost" id="oCenter">${icon("near", 18)}${t("mapCenter")}</button>
        <button class="btn ghost" id="oPick">${icon("pin", 18)}${t("onMap")}</button>
      </div>
      ${body}`;
    box.querySelector("#rBack").onclick = () => select(to.id, false);
    box.querySelector("#oMe").onclick = () => locate(false, ll => setOrigin(ll, "myLocation"));
    box.querySelector("#oCenter").onclick = () => {
      const sz = map.getSize();
      setOrigin(map.containerPointToLatLng([sz.x / 2, sz.y / 2]), "mapCenter");
    };
    box.querySelector("#oPick").onclick = () => { if (isMobile()) setSheet("peek"); startPicking("origin"); };
    box.querySelectorAll("[data-id]").forEach(b => (b.onclick = () => { const p = byId(b.dataset.id); p && map.flyTo([p.lat, p.lng], 18, { duration: .6 }); }));
  }

  // ---------- Тур по приложению (для защиты проекта) ----------
  function startTour() {
    const steps = [
      ["#search", 0], ["#filters", 1], [".score-card", 2], [".nearest", 3], ["#btnAdd", 4], ["#btnSettings", 5]
    ].filter(([sel]) => {
      const el = document.querySelector(sel);
      if (!el) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.top >= 0 && r.bottom <= innerHeight;
    });
    if (S.view !== "list") showView("list");
    let i = 0;
    const ov = document.createElement("div");
    ov.className = "tour";
    ov.innerHTML = '<div class="tour-hole"></div><div class="tour-card" role="dialog" aria-live="polite"></div>';
    document.body.appendChild(ov);
    const hole = ov.querySelector(".tour-hole"), card = ov.querySelector(".tour-card");
    const end = () => { ov.remove(); removeEventListener("resize", show); document.removeEventListener("keydown", onKey); };
    const onKey = e => { if (e.key === "Escape") end(); if (e.key === "ArrowRight" || e.key === "Enter") next(); };
    const next = () => { i++; if (i >= steps.length) end(); else show(); };
    function show() {
      const [sel, n] = steps[i];
      const r = document.querySelector(sel).getBoundingClientRect();
      const pad = 8;
      Object.assign(hole.style, { left: r.left - pad + "px", top: r.top - pad + "px", width: r.width + pad * 2 + "px", height: r.height + pad * 2 + "px" });
      const [title, text] = t("tourSteps")[n];
      card.innerHTML = `<small>${i + 1} / ${steps.length}</small><b>${esc(title)}</b><p>${esc(text)}</p>
        <div class="row spread"><button class="btn ghost" data-a="skip">${t("tourSkip")}</button>
        <button class="btn primary" data-a="next">${i === steps.length - 1 ? t("tourDone") : t("tourNext")}</button></div>`;
      card.querySelector('[data-a="skip"]').onclick = end;
      card.querySelector('[data-a="next"]').onclick = next;
      // Карточка под элементом, а если не помещается — над ним
      const cw = Math.min(360, innerWidth - 24);
      card.style.width = cw + "px";
      card.style.left = Math.max(12, Math.min(innerWidth - cw - 12, r.left + r.width / 2 - cw / 2)) + "px";
      const below = r.bottom + 16;
      card.style.top = "";
      card.style.bottom = "";
      if (below + 220 < innerHeight) card.style.top = below + "px";
      else card.style.bottom = innerHeight - r.top + 16 + "px";
      card.querySelector('[data-a="next"]').focus();
    }
    addEventListener("resize", show);
    document.addEventListener("keydown", onKey);
    show();
  }
  $("#btnTour").onclick = () => { settings.close(); startTour(); };

  // ---------- Мобильная шторка ----------
  const panel = $("#panel");
  const sheetState = () => panel.dataset.state || "peek";
  function setSheet(state) {
    panel.dataset.state = state;
    document.body.classList.toggle("sheet-open", state !== "peek");
  }

  // Показать точку в центре видимой части карты (с учётом панели)
  function focusOn(ll, zoom) {
    let dy = 0;
    if (isMobile()) dy = sheetState() === "half" ? innerHeight * 0.17 : sheetState() === "peek" ? 60 : 0;
    const c = map.unproject(map.project(ll, zoom).add([0, dy]), zoom);
    map.flyTo(c, zoom, { duration: .6 });
  }
  (function sheetDrag() {
    const h = $("#sheetHandle");
    h.addEventListener("click", e => { if (e.detail === 0) setSheet(sheetState() === "peek" ? "full" : "peek"); });   // клавиатура
    let y0 = null, moved = false;
    h.addEventListener("pointerdown", e => { y0 = e.clientY; moved = false; h.setPointerCapture(e.pointerId); });
    h.addEventListener("pointermove", e => { if (y0 !== null && Math.abs(e.clientY - y0) > 8) moved = true; });
    h.addEventListener("pointerup", e => {
      if (y0 === null) return;
      const dy = e.clientY - y0;
      y0 = null;
      const order = ["peek", "half", "full"];
      const i = order.indexOf(sheetState());
      if (!moved) return setSheet(sheetState() === "peek" ? "full" : "peek");
      if (dy < -30) setSheet(order[Math.min(2, i + (dy < -200 ? 2 : 1))]);
      else if (dy > 30) setSheet(order[Math.max(0, i - (dy > 200 ? 2 : 1))]);
    });
  })();

  // ---------- Настройки ----------
  function applyPrefs() {
    const html = document.documentElement;
    html.dataset.theme = S.theme;
    applyTiles();
    html.dataset.size = S.size;
    html.lang = S.lang;
    document.querySelector('meta[name="theme-color"]').content = S.theme === "contrast" ? "#000000" : "#0B4FD8";
    [["#themeSeg", S.theme], ["#sizeSeg", S.size], ["#langSeg", S.lang], ["#welcomeLang", S.lang]].forEach(([sel, val]) =>
      document.querySelectorAll(sel + " button").forEach(b => b.setAttribute("aria-pressed", b.dataset.val === val)));
  }

  function applyLang() {
    document.title = t("seoTitle");
    const desc = document.querySelector('meta[name="description"]');
    if (desc) desc.content = t("seoDesc");
    document.querySelectorAll("[data-i18n]").forEach(el => (el.textContent = t(el.dataset.i18n)));
    document.querySelectorAll("[data-i18n-placeholder]").forEach(el => (el.placeholder = t(el.dataset.i18nPlaceholder)));
    document.querySelectorAll("[data-i18n-aria]").forEach(el => { el.setAttribute("aria-label", t(el.dataset.i18nAria)); el.title = t(el.dataset.i18nAria); });
    $("#legend").innerHTML = [["good", "lgGood"], ["hard", "lgHard"], ["stop", "lgStop"]]
      .map(([st, k]) => `<span>${sign(st === "stop" ? "problem" : "parking", 22, st)}${t(k)}</span>`).join("") + `<span><i class="stairs-mark" aria-hidden="true"></i>${t("lgStairs")}</span>`;
    if (vector) applyTiles();   // подписи улиц на выбранном языке
    renderCloud();
    renderNearest();
    renderChips();
    renderList();
    if (S.view === "detail" && byId(S.selectedId)) renderDetail(byId(S.selectedId));
    if (S.view === "form") { buildTypeGrid(); buildRate(); $("#formTitle").textContent = S.editing ? t("editPlace") : t("newPlace"); }
  }

  function bindSeg(sel, key, after) {
    document.querySelectorAll(sel + " button").forEach(b => b.addEventListener("click", () => {
      S[key] = b.dataset.val;
      LS(key, S[key]);
      applyPrefs();
      after && after();
    }));
  }
  bindSeg("#themeSeg", "theme");
  bindSeg("#sizeSeg", "size", () => map.invalidateSize());
  bindSeg("#langSeg", "lang", applyLang);
  bindSeg("#welcomeLang", "lang", applyLang);

  const settings = $("#settingsDialog");
  $("#btnSettings").onclick = () => settings.showModal();
  $("#settingsClose").onclick = () => settings.close();
  settings.addEventListener("click", e => { if (e.target === settings) settings.close(); });

  $("#btnExport").onclick = () => {
    const blob = new Blob([JSON.stringify(S.places, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "ochiq-yol-places.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  $("#fileImport").addEventListener("change", async e => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (!Array.isArray(data)) throw new Error();
      const clean = data.filter(p => p && TYPES[p.type] && isFinite(p.lat) && isFinite(p.lng) && p.name)
        .map(p => ({ ...p, rating: Math.min(5, Math.max(1, Number(p.rating) || 3)) }));
      await Store.importMany(clean);
      toast(t("imported") + clean.length);
      await reload();
    } catch { toast(t("importError"), true); }
    e.target.value = "";
  });

  // ---------- Геолокация ----------
  $("#btnLocate").onclick = () => locate(false);
  function locate(silent, then) {
    if (!navigator.geolocation) return silent || toast(t("geoError"), true);
    navigator.geolocation.getCurrentPosition(
      pos => {
        const ll = [pos.coords.latitude, pos.coords.longitude];
        if (!then) map.flyTo(ll, 16, { duration: .8 });
        meMarker?.remove();
        S.me = L.latLng(ll);
        if (S.view === "list") renderList();
        if (then) { then(S.me); }
        meMarker = L.marker(ll, { icon: L.divIcon({ className: "", html: '<div class="me-dot"></div>', iconSize: [18, 18] }), interactive: false }).addTo(map);
      },
      () => silent || toast(t("geoError"), true),
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }

  // ---------- Поиск, сортировка, клавиатура ----------
  let searchTimer;
  $("#search").addEventListener("input", e => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      S.query = e.target.value.trim().toLowerCase();
      renderMarkers();
      if (S.view !== "list") showView("list"); else renderList();
      if (S.query) {
        const found = S.places.filter(matches);
        if (found.length) map.fitBounds(L.latLngBounds(found.map(p => [p.lat, p.lng])).pad(0.3), { maxZoom: 16 });
        if (isMobile()) setSheet("half");
      }
      geoSearch(e.target.value.trim());
    }, 450);
  });
  $("#sort").addEventListener("change", e => { S.sort = e.target.value; renderList(); });

  document.addEventListener("keydown", e => {
    if (e.key !== "Escape" || document.querySelector("dialog[open]")) return;
    if (document.body.classList.contains("picking")) stopPicking();
    else if (S.view === "form") closeForm();
    else if (S.view === "route") select(S.routeTo.id, false);
    else if (S.view === "detail") deselect();
  });

  // ---------- Поиск городов и адресов (OSM Nominatim, бесплатно) ----------
  let geoReq = 0;
  async function geoSearch(q) {
    const box = $("#geoBox"), list = $("#geoList");
    const id = ++geoReq;
    if (q.length < 3) { box.hidden = true; return; }
    box.hidden = false;
    list.innerHTML = `<li class="muted" style="padding:4px 2px">${t("searching")}</li>`;
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&accept-language=${S.lang}&q=${encodeURIComponent(q)}`;
      const res = await fetch(url, { headers: { Accept: "application/json" } });
      const data = await res.json();
      if (id !== geoReq) return;
      if (!data.length) { box.hidden = true; return; }
      list.innerHTML = "";
      data.forEach(r => {
        const [title, ...rest] = r.display_name.split(", ");
        const li = document.createElement("li");
        li.innerHTML = `<button class="geo-item">${icon("pin", 20)}<span><b>${esc(title)}</b><small>${esc(rest.join(", "))}</small></span></button>`;
        li.firstElementChild.onclick = () => {
          const bb = r.boundingbox.map(Number);
          map.flyToBounds([[bb[0], bb[2]], [bb[1], bb[3]]], { maxZoom: 16, duration: .8, paddingTopLeft: [0, 0] });
          $("#search").value = "";
          S.query = "";
          box.hidden = true;
          renderMarkers();
          if (isMobile()) setSheet("peek");
        };
        list.appendChild(li);
      });
    } catch {
      if (id === geoReq) box.hidden = true;
    }
  }

  // ---------- Уведомления ----------
  let toastTimer;
  function toast(msg, isError) {
    const el = $("#toast");
    el.innerHTML = (isError ? "" : icon("check", 18)) + esc(msg);
    el.className = "toast" + (isError ? " error" : "");
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (el.hidden = true), 2800);
  }

  // ---------- Ссылки вида #place=ID ----------
  function setHash(h) {
    const url = location.pathname + location.search + (h ? "#" + h : "");
    history.replaceState(null, "", url);
  }
  function openFromHash() {
    const m = location.hash.match(/place=([^&]+)/);
    if (m && byId(decodeURIComponent(m[1]))) select(decodeURIComponent(m[1]), true);
  }

  // ---------- Загрузка данных ----------
  let lastSig = "";
  async function reload(silent) {
    let fresh;
    try {
      fresh = (await Store.list()).filter(p => TYPES[p.type]).map(p => ({ ...p, rating: Number(p.rating) }));
    } catch (err) {
      console.error(err);
      if (!silent) { toast(t("cloudError"), true); S.places = []; }
      else return;
    }
    if (fresh) {
      const sig = JSON.stringify(fresh.map(p => [p.id, p.name, p.type, p.rating, p.lat, p.lng, p.confirms, p.outdated, (p.photo || "").length]));
      if (silent && sig === lastSig) return;   // ничего не изменилось
      lastSig = sig;
      S.places = fresh;
    }
    renderChips();
    renderMarkers();
    if (S.view === "list") renderList();
    if (silent && S.view === "detail") {
      const p = byId(S.selectedId);
      if (p) renderDetail(p); else deselect();
    }
  }

  // Автообновление: в облачном режиме подтягиваем метки других людей каждые 15 секунд
  setInterval(() => {
    if (Store.isCloud && !document.hidden && S.view !== "form") reload(true);
  }, 15000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden && Store.isCloud && S.view !== "form") reload(true); });

  // ---------- Ближайшее ко мне ----------
  function renderNearest() {
    const box = $("#nearestBtns");
    box.innerHTML = "";
    ["toilet", "elevator", "ramp", "parking"].forEach(k => {
      const b = document.createElement("button");
      b.className = "near-btn";
      b.innerHTML = `${sign(k, 36)}<span>${esc(tType(k))}</span>`;
      b.onclick = () => findNearest(k);
      box.appendChild(b);
    });
  }
  function findNearest(type) {
    const origin = S.me || map.getCenter();
    const cands = S.places.filter(p => p.type === type && p.rating >= 3 && !isOutdated(p));
    if (!cands.length) return toast(t("nearestNone"), true);
    let best = null, bestD = Infinity;
    cands.forEach(p => { const d = dist(origin, p); if (d < bestD) { bestD = d; best = p; } });
    if (!S.active.has(type)) { S.active.add(type); renderChips(); renderMarkers(); }
    select(best.id, true);
    toast(`${tType(type)}: ${fmtDist(bestD)} ${S.me ? t("fromMe") : t("fromCenter")}`);
  }

  // ---------- Облако (Supabase) в настройках ----------
  function renderCloud() {
    const on = Store.isCloud;
    const st = $("#cloudStatus");
    st.className = "cloud-status" + (on ? " on" : "");
    st.innerHTML = on ? `<span class="live-dot"></span>${t("live")}` : "localStorage";
    $("#cloudForm").hidden = on;
    $("#cloudOn").hidden = !on;
    $("#storageInfo").textContent = on ? t("storageCloud") : t("storageLocal");
    const c = Store.cloudSettings;
    if (c && !c.fromConfig) $("#cloudUrl").value = c.url;
    $("#cloudDisconnect").hidden = !!(c && c.fromConfig);   // из config.js отключают правкой файла
  }
  $("#cloudConnect").onclick = async () => {
    const btn = $("#cloudConnect");
    btn.disabled = true;
    try {
      await Store.connect($("#cloudUrl").value, $("#cloudKey").value);
      $("#cloudKey").value = "";
      toast(t("connected"));
      renderCloud();
      S.selectedId = null;
      showView("list");
      await reload();
    } catch (e) {
      toast(e.message === "BAD_INPUT" ? t("badInput") : e.message === "SECRET_KEY" ? t("secretKey") : t("connectError") + e.message, true);
    } finally { btn.disabled = false; }
  };
  $("#cloudDisconnect").onclick = async () => {
    Store.disconnect();
    renderCloud();
    S.selectedId = null;
    showView("list");
    await reload();
  };
  $("#btnSeed").onclick = async () => {
    const btn = $("#btnSeed");
    btn.disabled = true;
    try {
      const n = await Store.seedDemo();
      toast(t("seeded") + n);
      await reload();
    } catch (e) { toast(/QUOTA/.test(e.message) ? t("storageFull") : t("connectError") + e.message, true); }
    finally { btn.disabled = false; }
  };
  $("#cloudUpload").onclick = async () => {
    const btn = $("#cloudUpload");
    btn.disabled = true;
    try {
      const n = await Store.uploadLocal();
      toast(t("uploaded") + n);
      await reload();
    } catch (e) { toast(t("connectError") + e.message, true); }
    finally { btn.disabled = false; }
  };

  // ---------- Старт ----------
  document.querySelectorAll("[data-sign]").forEach(el => (el.innerHTML = sign(el.dataset.sign, 40)));
  document.querySelectorAll("[data-icon]").forEach(el => (el.innerHTML = icon(el.dataset.icon, el.classList.contains("icon-btn") ? 22 : 20)));
  applyPrefs();
  applyLang();
  reload().then(() => {
    openFromHash();
    // Первый запуск без демо-данных: пробуем открыть карту там, где пользователь
    if (!savedView && !cfg.seedDemoData) locate(true);
  });

  if (!LS("welcomed")) {
    const w = $("#welcomeDialog");
    w.showModal();
    // Единственная вступительная анимация: лестница становится пандусом
    slope($("#welcomeSlope"), 0);
    setTimeout(() => slope($("#welcomeSlope"), 88, 1800), 350);
    $("#welcomeStart").onclick = () => { LS("welcomed", "1"); w.close(); };
    $("#welcomeTour").onclick = () => { LS("welcomed", "1"); w.close(); startTour(); };
    w.addEventListener("cancel", () => LS("welcomed", "1"));
  }
})();
