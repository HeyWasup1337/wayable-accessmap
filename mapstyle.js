// Собственный стиль карты Wayable (MapLibre, векторные тайлы OpenFreeMap: бесплатно, без ключей).
// Карта приглушена, чтобы знаки читались первыми. Пешеходные дорожки показаны пунктиром,
// лестницы из OpenStreetMap выделены красными ступенями: на коляске там не пройти.
(function () {
  const PALETTES = {
    light: {
      land: "#E6EAED", green: "#D3DFD3", special: "#DDE2E8", water: "#B4CCDD", building: "#D3D9DF", buildingLine: "#C5CDD5",
      road: "#FFFFFF", major: "#FFFFFF", casing: "#C3CBD3", path: "#8794A2", rail: "#AEB8C2", steps: "#C8280F",
      text: "#3A4550", halo: "#F4F6F8", minor: "#5B6773"
    },
    dark: {
      land: "#171C22", green: "#1C2823", special: "#1C222A", water: "#15293B", building: "#222932", buildingLine: "#2C3540",
      road: "#333D48", major: "#465260", casing: "#11151A", path: "#7C8A99", rail: "#3D4854", steps: "#FF7A5C",
      text: "#D5DCE3", halo: "#12161B", minor: "#A3AFBB"
    },
    contrast: {
      land: "#000000", green: "#000000", special: "#000000", water: "#00304A", building: "#1C1C1C", buildingLine: "#5A5A5A",
      road: "#8C8C8C", major: "#E0E0E0", casing: "#000000", path: "#C8C8C8", rail: "#5A5A5A", steps: "#FF8A70",
      text: "#FFFFFF", halo: "#000000", minor: "#FFFFFF"
    }
  };
  const SOURCE_URL = "https://tiles.openfreemap.org/planet";
  const width = (...stops) => ["interpolate", ["exponential", 1.6], ["zoom"], ...stops];
  const cls = (...names) => ["match", ["get", "class"], names, true, false];

  function build(theme, lang) {
    const c = PALETTES[theme] || PALETTES.light;
    const name = ["coalesce", ["get", "name:" + lang], ["get", "name"]];
    const round = { "line-cap": "round", "line-join": "round" };
    const road = (id, classes, color, w, minzoom) => ({ id, type: "line", source: "omt", "source-layer": "transportation", minzoom, filter: cls(...classes), layout: round, paint: { "line-color": color, "line-width": w } });
    const label = (id, layer, extra) => ({ id, type: "symbol", source: "omt", "source-layer": layer, ...extra });
    const ink = color => ({ "text-color": color, "text-halo-color": c.halo, "text-halo-width": 1.8 });
    const steps = ["all", cls("path"), ["==", ["get", "subclass"], "steps"]];
    return {
      version: 8,
      // glyphs не заданы: подписи рисуются шрифтом сайта (Overpass)
      sources: { omt: { type: "vector", url: SOURCE_URL } },
      layers: [
        { id: "land", type: "background", paint: { "background-color": c.land } },
        { id: "special", type: "fill", source: "omt", "source-layer": "landuse", filter: cls("hospital", "school", "university", "college", "stadium", "railway"), paint: { "fill-color": c.special } },
        { id: "green", type: "fill", source: "omt", "source-layer": "landcover", filter: cls("grass", "wood"), paint: { "fill-color": c.green } },
        { id: "water", type: "fill", source: "omt", "source-layer": "water", paint: { "fill-color": c.water } },
        { id: "stream", type: "line", source: "omt", "source-layer": "waterway", minzoom: 12, paint: { "line-color": c.water, "line-width": width(12, 1, 18, 8) } },
        { id: "building", type: "fill", source: "omt", "source-layer": "building", minzoom: 14, paint: { "fill-color": c.building, "fill-outline-color": c.buildingLine, "fill-opacity": ["interpolate", ["linear"], ["zoom"], 14, 0, 14.6, 1] } },
        { id: "rail", type: "line", source: "omt", "source-layer": "transportation", minzoom: 12, filter: cls("rail"), paint: { "line-color": c.rail, "line-width": width(12, .5, 15, 1.4, 18, 4), "line-dasharray": [4, 2] } },
        road("casing-minor", ["minor", "service", "track"], c.casing, width(13, .8, 15, 5, 18, 21), 13.5),
        road("casing-major", ["motorway", "trunk", "primary", "secondary", "tertiary"], c.casing, width(8, 1.4, 12, 4.4, 15, 13, 18, 37), 8),
        road("minor", ["minor", "service", "track"], c.road, width(12, .6, 15, 3.6, 18, 18), 12),
        road("tertiary", ["tertiary", "secondary"], c.major, width(9, .6, 12, 2.4, 15, 9, 18, 30), 9),
        road("major", ["motorway", "trunk", "primary"], c.major, width(5, .8, 12, 3.4, 15, 11.5, 18, 34), 5),
        { id: "path", type: "line", source: "omt", "source-layer": "transportation", minzoom: 14.5, filter: ["all", cls("path"), ["!=", ["get", "subclass"], "steps"]], paint: { "line-color": c.path, "line-width": width(14.5, .8, 18, 3), "line-dasharray": [2, 1.6] } },
        { id: "steps", type: "line", source: "omt", "source-layer": "transportation", minzoom: 14, filter: steps, paint: { "line-color": c.steps, "line-width": width(14, 3, 16, 7, 18, 14), "line-dasharray": [.28, .28] } },
        label("street", "transportation_name", { minzoom: 13, layout: { "symbol-placement": "line", "text-field": name, "text-font": ["Overpass"], "text-size": ["interpolate", ["linear"], ["zoom"], 13, 11, 18, 15], "text-max-angle": 30, "symbol-spacing": 340 }, paint: ink(c.minor) }),
        label("city", "place", { maxzoom: 11, filter: cls("city"), layout: { "text-field": name, "text-font": ["Overpass Medium", "Overpass"], "text-size": 19, "text-max-width": 8 }, paint: ink(c.text) }),
        label("place", "place", { minzoom: 8, maxzoom: 15, filter: cls("town", "village", "suburb", "neighbourhood", "quarter"), layout: { "text-field": name, "text-font": ["Overpass Medium", "Overpass"], "text-size": ["match", ["get", "class"], "town", 16, 13], "text-max-width": 8 }, paint: ink(c.text) }),
        label("country", "place", { maxzoom: 6, filter: cls("country"), layout: { "text-field": name, "text-font": ["Overpass"], "text-size": 14, "text-max-width": 7 }, paint: ink(c.text) })
      ]
    };
  }

  function supported() {
    if (!window.maplibregl || !L.maplibreGL) return false;
    try { return !!document.createElement("canvas").getContext("webgl2"); } catch { return false; }
  }

  window.MapStyle = { build, supported };
})();
