// Слой хранения данных Wayable.
// • localStorage — по умолчанию, ничего настраивать не нужно (метки видны только в этом браузере)
// • Supabase (бесплатный тариф) — общая база, метки видят все. Подключается в Настройках
//   приложения или в config.js. Схема базы: supabase/schema.sql
(function () {
  const cfg = window.APP_CONFIG || {};
  const KEY = "accessmap.places.v2";
  const CLOUD_KEY = "accessmap.cloud";

  const DEMO = [
    { name: "Метро «Амир Темур хиёбони», выход 2", type: "elevator", rating: 4, lat: 41.3115, lng: 69.2795, description: "Лифт работает с 6:00 до 23:00. Кабина вмещает коляску.", days: 1, confirms: 6 },
    { name: "ТРЦ Samarqand Darvoza", type: "toilet", rating: 5, lat: 41.3163, lng: 69.2311, description: "Просторный доступный туалет на 1 этаже, есть поручни и кнопка вызова.", days: 2, confirms: 9 },
    { name: "Площадь Независимости, главный вход", type: "ramp", rating: 4, lat: 41.3046, lng: 69.2700, description: "Пологий пандус, ровная плитка. Весной бывают лужи.", days: 3, confirms: 4 },
    { name: "Подземный переход у Чорсу", type: "problem", rating: 1, lat: 41.3265, lng: 69.2353, description: "Только ступени, нет пандуса и подъёмника. Обход по наземному переходу в 300 м.", days: 1, confirms: 12 },
    { name: "Парковка у Tashkent City Mall", type: "parking", rating: 5, lat: 41.3160, lng: 69.2490, description: "4 широких места у входа, разметка свежая.", days: 4, confirms: 3 },
    { name: "Национальная библиотека им. Навои", type: "ramp", rating: 5, lat: 41.3087, lng: 69.2730, description: "Пандус с поручнями, автоматические двери, лифт внутри.", days: 6, confirms: 7 },
    { name: "Бордюр на ул. Шота Руставели", type: "problem", rating: 2, lat: 41.2925, lng: 69.2620, description: "Высокий бордюр без съезда на пешеходном переходе.", days: 2, confirms: 2, outdated: 1 },
    { name: "Метро «Минор»", type: "elevator", rating: 3, lat: 41.3290, lng: 69.2930, description: "Есть подъёмник, но работает по вызову дежурного.", days: 8, confirms: 1 },
    { name: "Алайский базар, вход с ул. Амира Темура", type: "ramp", rating: 3, lat: 41.3196, lng: 69.2805, description: "Пандус крутой, лучше с помощником.", days: 5, confirms: 2 },
    { name: "Ташкентский зоопарк, туалет у входа", type: "toilet", rating: 4, lat: 41.3369, lng: 69.2985, description: "Отдельная кабина для людей с инвалидностью.", days: 9, confirms: 0, outdated: 2 },
    { name: "Сквер Амира Темура, ступени у Курантов", type: "problem", rating: 1, lat: 41.3127, lng: 69.2774, description: "Лестница без пандуса, обход через центральную аллею.", days: 3, confirms: 5 },
    { name: "Парковка у Hilton Tashkent City", type: "parking", rating: 4, lat: 41.3149, lng: 69.2433, description: "2 места, обозначены знаком.", days: 7, confirms: 1 },
    // Расширенный набор демо-меток по Ташкенту (иллюстративные данные для показа)
    { name: "Метро «Мустакиллик майдони»", type: "elevator", rating: 4, lat: 41.3054, lng: 69.2711, description: "Подъёмник у выхода к площади, работает днём.", days: 2, confirms: 3 },
    { name: "Метро «Космонавтлар», вход с ул. Амира Темура", type: "problem", rating: 1, lat: 41.3155, lng: 69.2878, description: "Длинная лестница вниз, подъёмника нет.", days: 4, confirms: 6 },
    { name: "Метро «Ойбек»", type: "problem", rating: 2, lat: 41.2979, lng: 69.2800, description: "Ступени у входа, пандус только на одном выходе.", days: 6, confirms: 2 },
    { name: "Метро «Тошкент» у вокзала", type: "elevator", rating: 4, lat: 41.2928, lng: 69.2872, description: "Лифт со стороны вокзала, кнопка вызова на уровне руки.", days: 3, confirms: 4 },
    { name: "Ташкентский ж/д вокзал, главный вход", type: "ramp", rating: 5, lat: 41.2919, lng: 69.2885, description: "Широкий пандус, автоматические двери, есть помощь персонала.", days: 5, confirms: 8 },
    { name: "Ж/д вокзал, туалет в зале ожидания", type: "toilet", rating: 4, lat: 41.2915, lng: 69.2878, description: "Отдельная кабина с поручнями на первом этаже.", days: 5, confirms: 3 },
    { name: "Парковка у ж/д вокзала", type: "parking", rating: 4, lat: 41.2924, lng: 69.2896, description: "3 места у центрального входа.", days: 10, confirms: 1 },
    { name: "Метро «Пахтакор», переход", type: "problem", rating: 1, lat: 41.3086, lng: 69.2569, description: "Переход между линиями только по лестнице.", days: 2, confirms: 9 },
    { name: "Метро «Алишер Навои»", type: "problem", rating: 2, lat: 41.3127, lng: 69.2427, description: "Ступени у входа, в часы пик тесно.", days: 7, confirms: 2 },
    { name: "Театр оперы и балета им. Навои", type: "ramp", rating: 4, lat: 41.3133, lng: 69.2416, description: "Пандус с боковой стороны здания, нужно предупредить охрану.", days: 8, confirms: 3 },
    { name: "Парк Magic City, главный вход", type: "ramp", rating: 5, lat: 41.3034, lng: 69.2459, description: "Ровные дорожки без бордюров по всему парку.", days: 1, confirms: 11 },
    { name: "Magic City, туалет у фонтана", type: "toilet", rating: 5, lat: 41.3029, lng: 69.2470, description: "Просторная кабина, пеленальный столик.", days: 1, confirms: 5 },
    { name: "Парковка у Magic City", type: "parking", rating: 5, lat: 41.3043, lng: 69.2447, description: "6 мест с разметкой у входа.", days: 3, confirms: 4 },
    { name: "Метро «Миллий боғ»", type: "elevator", rating: 3, lat: 41.3018, lng: 69.2363, description: "Подъёмник есть, но часто на обслуживании.", days: 9, confirms: 1, outdated: 1 },
    { name: "Метро «Гафур Гулом»", type: "problem", rating: 1, lat: 41.3221, lng: 69.2452, description: "Только лестница, перила с одной стороны.", days: 5, confirms: 4 },
    { name: "Медресе Кукельдаш", type: "problem", rating: 2, lat: 41.3249, lng: 69.2369, description: "Высокий порог и брусчатка у входа.", days: 12, confirms: 2 },
    { name: "Комплекс Хазрати Имам, площадь", type: "ramp", rating: 4, lat: 41.3380, lng: 69.2405, description: "Ровная площадь, пандус к музею.", days: 6, confirms: 5 },
    { name: "Хазрати Имам, туалет у парковки", type: "toilet", rating: 3, lat: 41.3373, lng: 69.2420, description: "Доступная кабина есть, дверь тяжёлая.", days: 6, confirms: 1 },
    { name: "Парковка Хазрати Имам", type: "parking", rating: 4, lat: 41.3368, lng: 69.2428, description: "Места у восточного входа.", days: 11, confirms: 2 },
    { name: "Мечеть Минор, набережная Анхора", type: "ramp", rating: 5, lat: 41.3260, lng: 69.2817, description: "Пологие спуски к набережной, широкие дорожки.", days: 4, confirms: 7 },
    { name: "Набережная Анхора, лестница у моста", type: "problem", rating: 1, lat: 41.3218, lng: 69.2772, description: "Спуск к воде только по ступеням, обход в 200 м.", days: 3, confirms: 3 },
    { name: "Музей истории Темуридов", type: "ramp", rating: 4, lat: 41.3141, lng: 69.2804, description: "Пандус слева от лестницы, лифт внутри.", days: 7, confirms: 4 },
    { name: "Метро «Юнус Ражабий»", type: "elevator", rating: 4, lat: 41.3190, lng: 69.2836, description: "Новый лифт на выходе к ул. Юнус Ражабий.", days: 2, confirms: 2 },
    { name: "Метро «Бодомзор»", type: "elevator", rating: 4, lat: 41.3365, lng: 69.2861, description: "Лифт с голосовым сопровождением.", days: 4, confirms: 3 },
    { name: "Ташкентская телебашня, вход", type: "ramp", rating: 5, lat: 41.3456, lng: 69.2856, description: "Пандус и лифт на смотровую площадку.", days: 8, confirms: 6 },
    { name: "Японский сад", type: "problem", rating: 2, lat: 41.3446, lng: 69.2886, description: "Узкие дорожки и мостики со ступенями.", days: 10, confirms: 2 },
    { name: "Ботанический сад, центральная аллея", type: "ramp", rating: 3, lat: 41.3433, lng: 69.3189, description: "Асфальт в центре, дальше гравий.", days: 13, confirms: 1 },
    { name: "Метро «Шахристон»", type: "problem", rating: 2, lat: 41.3442, lng: 69.2846, description: "Подъёмник не работает, только ступени.", days: 1, confirms: 2 },
    { name: "ТРЦ Mega Planet", type: "elevator", rating: 5, lat: 41.3375, lng: 69.3348, description: "Несколько лифтов, просторные кабины.", days: 3, confirms: 6 },
    { name: "Mega Planet, туалет на 2 этаже", type: "toilet", rating: 5, lat: 41.3378, lng: 69.3341, description: "Доступная кабина рядом с фудкортом.", days: 3, confirms: 3 },
    { name: "Парковка у Mega Planet", type: "parking", rating: 5, lat: 41.3369, lng: 69.3360, description: "8 мест у главного входа, разметка видна.", days: 5, confirms: 4 },
    { name: "Метро «Буюк Ипак йули»", type: "problem", rating: 1, lat: 41.3270, lng: 69.3380, description: "Крутая лестница, пандуса нет.", days: 2, confirms: 5 },
    { name: "Переход на Малой кольцевой у ТЦ", type: "problem", rating: 1, lat: 41.3290, lng: 69.3060, description: "Подземный переход без подъёмника, наземного перехода нет.", days: 1, confirms: 7 },
    { name: "ТРЦ Compass", type: "ramp", rating: 5, lat: 41.2386, lng: 69.3247, description: "Вход на уровне тротуара, широкие двери.", days: 6, confirms: 4 },
    { name: "Compass, туалет на 1 этаже", type: "toilet", rating: 4, lat: 41.2389, lng: 69.3239, description: "Кабина с поручнями и кнопкой вызова.", days: 6, confirms: 2 },
    { name: "Парковка ТРЦ Compass", type: "parking", rating: 5, lat: 41.2380, lng: 69.3256, description: "Крытая парковка, места у лифта.", days: 8, confirms: 3 },
    { name: "Аэропорт Ташкент, терминал 2", type: "elevator", rating: 5, lat: 41.2580, lng: 69.2810, description: "Лифты и сопровождение по запросу.", days: 4, confirms: 5 },
    { name: "Аэропорт, парковка у терминала 2", type: "parking", rating: 4, lat: 41.2593, lng: 69.2826, description: "Места у входа, ограничено 15 минут.", days: 9, confirms: 1 },
    { name: "Метро «Новза»", type: "problem", rating: 2, lat: 41.2938, lng: 69.2272, description: "Ступени у обоих выходов.", days: 5, confirms: 2 },
    { name: "Национальный университет Узбекистана", type: "ramp", rating: 3, lat: 41.3520, lng: 69.2070, description: "Пандус у главного корпуса, в других корпусах ступени.", days: 14, confirms: 2 },
    { name: "ТУИТ, главный корпус", type: "ramp", rating: 4, lat: 41.3402, lng: 69.2862, description: "Пандус и лифт в главном корпусе.", days: 7, confirms: 3 },
    { name: "Парк Babur, вход с ул. Бабура", type: "ramp", rating: 4, lat: 41.2867, lng: 69.2593, description: "Ровные аллеи, пара бордюров у фонтана.", days: 8, confirms: 2 },
    { name: "Бордюр на перекрёстке ул. Мукими", type: "problem", rating: 2, lat: 41.2885, lng: 69.2425, description: "Нет съезда с тротуара на переходе.", days: 3, confirms: 1 },
    { name: "Дворец Форумов, туалет", type: "toilet", rating: 4, lat: 41.3115, lng: 69.2826, description: "Доступная кабина на первом этаже.", days: 12, confirms: 1 },
    { name: "Парковка у Дворца Форумов", type: "parking", rating: 4, lat: 41.3102, lng: 69.2836, description: "4 места у восточного входа.", days: 12, confirms: 1 },
    { name: "Ташкент Сити Парк, аллея", type: "ramp", rating: 5, lat: 41.3170, lng: 69.2470, description: "Широкие ровные дорожки и пологие спуски.", days: 2, confirms: 6 },
    { name: "Ташкент Сити Парк, туалет", type: "toilet", rating: 5, lat: 41.3178, lng: 69.2462, description: "Новая кабина с поручнями.", days: 2, confirms: 2 },
    { name: "Переход у Анхор-Локомотив", type: "problem", rating: 1, lat: 41.3002, lng: 69.2533, description: "Пешеходный мост только с лестницей.", days: 4, confirms: 4 }
  ];

  const uid = () => (crypto.randomUUID && crypto.randomUUID()) || String(Date.now()) + Math.random().toString(16).slice(2);
  const now = () => new Date().toISOString();

  // ---------- localStorage ----------
  const local = {
    kind: "local",
    async list() {
      let raw = localStorage.getItem(KEY);
      if (raw === null && cfg.seedDemoData) {
        const seeded = DEMO.map(({ days, ...p }) => {
          const created = new Date(Date.now() - days * 864e5).toISOString();
          return { confirms: 0, outdated: 0, ...p, id: uid(), photo: null, createdAt: created, lastConfirmedAt: p.confirms ? created : null };
        });
        localStorage.setItem(KEY, JSON.stringify(seeded));
        raw = JSON.stringify(seeded);
      }
      try { return JSON.parse(raw) || []; } catch { return []; }
    },
    _save(all) {
      try { localStorage.setItem(KEY, JSON.stringify(all)); }
      catch { throw new Error("QUOTA"); }
    },
    async upsert(place) {
      const all = await this.list();
      if (!place.id) Object.assign(place, { id: uid(), createdAt: now(), confirms: 0, outdated: 0 });
      const i = all.findIndex(p => p.id === place.id);
      if (i >= 0) all[i] = place; else all.push(place);
      this._save(all);
      return place;
    },
    async remove(id) {
      this._save((await this.list()).filter(p => p.id !== id));
    },
    async vote(id, kind) {
      const all = await this.list();
      const p = all.find(x => x.id === id);
      if (!p) return null;
      if (kind === "confirm") { p.confirms = (p.confirms || 0) + 1; p.lastConfirmedAt = now(); }
      else p.outdated = (p.outdated || 0) + 1;
      this._save(all);
      return p;
    },
    async importMany(items) {
      const all = await this.list();
      const byId = new Map(all.map(p => [p.id, p]));
      items.forEach(p => { const id = p.id || uid(); byId.set(id, { ...p, id }); });
      this._save([...byId.values()]);
    }
  };

  // ---------- Supabase (REST, без SDK) ----------
  function makeCloud(url, key) {
    const base = url.replace(/\/+$/, "") + "/rest/v1";
    // Новые ключи sb_publishable_… — не JWT: их передают только в заголовке apikey.
    // Старый anon key (JWT, начинается с eyJ) дополнительно передаём как Bearer.
    const headers = { apikey: key, "Content-Type": "application/json", Prefer: "return=representation" };
    if (key.startsWith("eyJ")) headers.Authorization = "Bearer " + key;

    const fromRow = r => ({
      id: r.id, name: r.name, type: r.type, description: r.description, rating: r.rating,
      lat: r.lat, lng: r.lng, photo: r.photo, createdAt: r.created_at,
      confirms: r.confirms || 0, outdated: r.outdated || 0, lastConfirmedAt: r.last_confirmed_at
    });
    const toRow = p => ({
      name: p.name, type: p.type, description: p.description || null, rating: p.rating,
      lat: p.lat, lng: p.lng, photo: p.photo || null
    });

    async function req(path, opts = {}) {
      const res = await fetch(base + path, { ...opts, headers });
      if (!res.ok) {
        let msg = res.status + "";
        try { const j = await res.json(); msg += ": " + (j.message || j.hint || JSON.stringify(j)); } catch { /* пусто */ }
        throw new Error("Supabase " + msg);
      }
      return res.status === 204 ? null : res.json();
    }

    return {
      kind: "cloud",
      async list() {
        return (await req("/places?select=*&order=created_at.desc&limit=5000")).map(fromRow);
      },
      async upsert(place) {
        const rows = place.id
          ? await req("/places?id=eq." + encodeURIComponent(place.id), { method: "PATCH", body: JSON.stringify(toRow(place)) })
          : await req("/places", { method: "POST", body: JSON.stringify(toRow(place)) });
        return fromRow(rows[0]);
      },
      async remove(id) {
        await req("/places?id=eq." + encodeURIComponent(id), { method: "DELETE" });
      },
      async vote(id, kind) {
        const rows = await req("/rpc/vote_place", { method: "POST", body: JSON.stringify({ p_id: id, p_kind: kind }) });
        const row = Array.isArray(rows) ? rows[0] : rows;
        return row ? fromRow(row) : null;
      },
      async importMany(items) {
        // По 50 штук, чтобы не упереться в лимит размера запроса
        for (let i = 0; i < items.length; i += 50) {
          await req("/places", { method: "POST", body: JSON.stringify(items.slice(i, i + 50).map(toRow)) });
        }
      },
      async test() {
        await req("/places?select=id&limit=1");
        return true;
      }
    };
  }

  // ---------- Выбор хранилища ----------
  function savedCloud() {
    try { return JSON.parse(localStorage.getItem(CLOUD_KEY)) || null; } catch { return null; }
  }
  function currentCloud() {
    const s = savedCloud();
    if (s && s.url && s.key) return s;
    if (cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY) return { url: cfg.SUPABASE_URL, key: cfg.SUPABASE_ANON_KEY, fromConfig: true };
    return null;
  }

  const Store = {
    impl: null,
    get isCloud() { return this.impl.kind === "cloud"; },
    get cloudSettings() { return currentCloud(); },
    init() {
      const c = currentCloud();
      this.impl = c ? makeCloud(c.url, c.key) : local;
    },
    // Проверить и сохранить подключение к Supabase из настроек
    async connect(url, key) {
      url = (url || "").trim(); key = (key || "").trim();
      if (key.startsWith("sb_secret_") || key.includes("service_role")) throw new Error("SECRET_KEY");
      if (!/^https:\/\/.+/.test(url) || key.length < 20) throw new Error("BAD_INPUT");
      const c = makeCloud(url, key);
      await c.test();
      localStorage.setItem(CLOUD_KEY, JSON.stringify({ url, key }));
      this.impl = c;
    },
    disconnect() {
      localStorage.removeItem(CLOUD_KEY);
      this.init();
    },
    // Добавить демо-метки, которых ещё нет (сравниваем по названию)
    async seedDemo() {
      const have = new Set((await this.impl.list()).map(p => p.name));
      const fresh = DEMO.filter(d => !have.has(d.name)).map(({ days, ...p }) => ({ ...p, photo: null }));
      if (this.impl.kind === "local") {
        const created = d => new Date(Date.now() - d * 864e5).toISOString();
        await local.importMany(DEMO.filter(d => !have.has(d.name)).map(({ days, ...p }) => ({ confirms: 0, outdated: 0, ...p, photo: null, createdAt: created(days), lastConfirmedAt: p.confirms ? created(days) : null })));
      } else {
        await this.impl.importMany(fresh);
      }
      return fresh.length;
    },
    // Перенести метки из браузера в облако
    async uploadLocal() {
      const items = (await local.list()).map(({ id, ...p }) => p);
      await this.impl.importMany(items);
      return items.length;
    },
    list() { return this.impl.list(); },
    upsert(p) { return this.impl.upsert(p); },
    remove(id) { return this.impl.remove(id); },
    vote(id, kind) { return this.impl.vote(id, kind); },
    importMany(items) { return this.impl.importMany(items); }
  };

  Store.init();
  window.Store = Store;
})();
