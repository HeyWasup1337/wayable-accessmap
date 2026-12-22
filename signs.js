// Знаки Wayable: форма говорит о типе места, заливка — о том, насколько там удобно.
//   сплошной синий — удобно, белый с синим контуром — трудно, красный ромб — барьер.
// Различить их можно без цвета, поэтому карта читается и при дальтонизме.
(function () {
  const SHAPES = {
    ramp: '<path d="M6 21 42 8v34H6z"/>',
    elevator: '<rect x="8" y="4" width="32" height="40" rx="3"/>',
    toilet: '<circle cx="24" cy="24" r="20"/>',
    parking: '<rect x="5" y="5" width="38" height="38" rx="3"/>',
    problem: '<path d="M24 4 44 24 24 44 4 24z"/>'
  };
  const PICTS = {
    ramp: '<g stroke-width="2.8"><circle cx="26" cy="17.6" r="1.6" fill="currentColor"/><path d="M25.8 22v7.4h5.4l2.6 6.4"/><path d="M22.4 25.6a6.6 6.6 0 1 0 8.4 8.6"/></g>',
    elevator: '<path stroke-width="3.4" d="m16.5 20 7.5-7.5 7.5 7.5M16.5 28l7.5 7.5 7.5-7.5"/>',
    toilet: '<path stroke-width="3.2" d="m10.5 17.5 3.2 13 3.6-10.6 3.6 10.6 3.2-13M37 19.6a5.6 5.6 0 0 0-4-1.7c-3.2 0-5.2 2.6-5.2 6.1s2 6.1 5.2 6.1a5.6 5.6 0 0 0 4-1.7"/>',
    parking: '<path stroke-width="4.6" d="M18.5 36V12.5h7.2a7 7 0 0 1 0 14h-7.2"/>',
    problem: '<path stroke-width="4.8" d="M24 13.5v12.2M24 33.6v.2"/>'
  };

  const stateOf = p => (p.type === "problem" ? "stop" : p.rating <= 2 ? "hard" : "good");

  function body(type, state) {
    return `<g class="sg-shape">${SHAPES[type]}</g><g class="sg-pict">${PICTS[type]}</g>`;
  }
  function sign(type, size = 40, state = type === "problem" ? "stop" : "good") {
    return `<svg class="sign ${state}" width="${size}" height="${size}" viewBox="0 0 48 48" aria-hidden="true">${body(type, state)}</svg>`;
  }
  // Тот же знак на столбике: стоит ровно в отмеченной точке
  function post(type, state) {
    return `<svg class="sign post ${state}" width="44" height="62" viewBox="-2 -2 52 73" aria-hidden="true">
      <g class="sg-halo">${SHAPES[type]}<path d="M24 44v22"/></g>
      <path class="sg-pole" d="M24 44v20"/><circle class="sg-foot" cx="24" cy="66" r="3.4"/>${body(type, state)}</svg>`;
  }

  // Оценка 1–5 как дорожка из плит: сколько уложено, столько и пройдёшь
  const slabs = n => `<span class="slabs" aria-hidden="true">${[1, 2, 3, 4, 5].map(i => `<i class="${i <= n ? "on" : ""}"></i>`).join("")}</span>`;

  // ---------- Подъём ----------
  // Индекс 0 рисуется лестницей, 100 — ровным пандусом, между ними ступени постепенно сглаживаются.
  // Колесо стоит на подъёме: чем выше индекс, тем дальше оно заехало.
  const W = 400, H = 200, LOW = 190, HIGH = 72, STEPS = 5;
  function profile(score) {
    const k = 1 - score / 100, tread = W / STEPS, rise = (LOW - HIGH) / STEPS, pts = [[0, LOW]];
    const ramp = x => LOW - (LOW - HIGH) * x / W;
    for (let i = 0; i < STEPS; i++) {
      const x = i * tread, top = LOW - (i + 1) * rise;
      pts.push([x, ramp(x) + (top - ramp(x)) * k]);
      pts.push([x + tread, ramp(x + tread) + (top - ramp(x + tread)) * k]);
    }
    return pts;
  }
  function heightAt(pts, x) {
    let y = LOW;
    for (let i = 1; i < pts.length; i++) {
      const [ax, ay] = pts[i - 1], [bx, by] = pts[i];
      if (x >= ax && x <= bx) y = bx === ax ? Math.min(ay, by) : ay + (by - ay) * (x - ax) / (bx - ax);
    }
    return y;
  }
  function paint(svg, score) {
    const pts = profile(score), line = "M" + pts.map(p => p.map(n => n.toFixed(1)).join(" ")).join("L");
    const r = 15, x = 24 + (W - 48) * score / 100;
    // Колесо касается самой высокой точки под собой, чтобы не врезаться в ступень
    let y = LOW;
    for (let d = -r; d <= r; d += 1) y = Math.min(y, heightAt(pts, Math.max(0, Math.min(W, x + d))) - (Math.sqrt(r * r - d * d) - r) - r);
    const cy = y;
    const turn = (x / r) * 57.3;
    svg.innerHTML = `<path class="sl-ground" d="${line}V${H + 2}H0Z"/><path class="sl-edge" d="${line}"/>
      <g class="sl-wheel" transform="translate(${x.toFixed(1)} ${(cy - 3).toFixed(1)}) rotate(${turn.toFixed(1)})"><circle r="${r}"/><path d="M0-${r}V${r}M-${r} 0H${r}"/><circle class="hub" r="3"/></g>`;
  }
  function slope(svg, to, ms = 700) {
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    const from = svg._score ?? to;
    svg._score = to;
    cancelAnimationFrame(svg._raf);
    if (from === to || matchMedia("(prefers-reduced-motion: reduce)").matches) return paint(svg, to);
    const t0 = performance.now();
    const tick = now => {
      const p = Math.min(1, Math.max(0, (now - t0) / ms)), e = 1 - Math.pow(1 - p, 3);
      paint(svg, from + (to - from) * e);
      if (p < 1) svg._raf = requestAnimationFrame(tick);
    };
    svg._raf = requestAnimationFrame(tick);
  }

  window.Signs = { sign, post, slabs, slope, stateOf };
})();
