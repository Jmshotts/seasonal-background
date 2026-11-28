/*
 * Seasonal Background for Home Assistant
 * Falling leaves (autumn), snow (winter), petals (spring), sun motes (summer).
 * Random wind gusts blow particles off the screen. Season comes from
 * sensor.season (Season integration), with a month-based fallback.
 *
 * Day/night: uses sun.sun (built into Home Assistant) to dim the screen
 * slightly at night, show stars and a moon, glow warm at sunrise/sunset,
 * and turn summer sparkles into fireflies after dark.
 *
 * Weather: reads your weather entity (default weather.forecast_home) and adds
 * rain, pouring rain, snow flurries, drifting clouds, fog, lightning flashes,
 * a warm sun glow on clear days, and stronger wind on windy days.
 *
 * Holidays: on recognized U.S. holidays the falling pieces change (hearts,
 * shamrocks, Easter eggs, bats and pumpkins, stars, ornaments, confetti),
 * with a matching colored glow, Christmas string lights, and fireworks on
 * the Fourth of July and New Year's. Dates are worked out on the device.
 *
 * Install: save as /config/www/seasonal-background.js
 * Add as a dashboard resource: /local/seasonal-background.js (JavaScript module)
 */
(() => {
  if (window.__seasonalBg) return;
  window.__seasonalBg = true;

  if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  // ---------- Settings you can tweak ----------
  const SEASON_ENTITY = "sensor.season";
  const OPACITY = 0.9;          // overall particle opacity
  const DENSITY = 1.0;          // 0.5 = half as many, 2 = double
  const GUST_EVERY = [12, 25];  // seconds between wind gusts (min, max)
  const GUST_LENGTH = 5;        // seconds a gust lasts
  const SUN_ENTITY = "sun.sun"; // day/night source
  const NIGHT_TINT = 0.18;      // how dark the screen gets at night (0 = none)
  const SHOW_STARS = true;
  const SHOW_MOON = true;
  const WEATHER_ENTITY = "weather.forecast_home"; // weather source
  const SHOW_WEATHER = true;    // set false to turn all weather effects off
  const HOLIDAY_THEME = true;   // set false to turn the holiday theme off
  const HOLIDAY_OVERRIDE = "";  // preview one: christmas, halloween, thanksgiving, valentines,
                                // stpatricks, easter, july4, memorial, veterans, newyear, mothers, fathers
  const HOLIDAY_COLORS = true;  // also tint Home Assistant's accent colors on holidays
  // --------------------------------------------

  const SEASONS = {
    autumn: {
      count: 35, shape: "leaf", size: [10, 20], fall: [0.6, 1.5], sway: [0.3, 1.0],
      colors: ["#e8761f", "#d9480f", "#f2a31b", "#b83a1b", "#c9831e", "#8f3b17"],
    },
    winter: {
      count: 90, shape: "flake", size: [1.5, 4.5], fall: [0.5, 1.4], sway: [0.2, 0.6],
      colors: ["#ffffff", "#e6f1ff", "#d4e6fb"],
    },
    spring: {
      count: 40, shape: "petal", size: [5, 10], fall: [0.5, 1.1], sway: [0.3, 0.9],
      colors: ["#ffc1d6", "#ffd9e6", "#fff0f5", "#f9a8c4"],
    },
    summer: {
      count: 28, shape: "mote", size: [1.5, 4], fall: [-0.25, 0.25], sway: [0.2, 0.7],
      colors: ["#fff2a8", "#ffe38a", "#fffbe0"],
    },
  };

  const canvas = document.createElement("canvas");
  Object.assign(canvas.style, {
    position: "fixed", top: "0", left: "0", width: "100%", height: "100%",
    pointerEvents: "none", zIndex: "5",
  });
  document.body.appendChild(canvas);
  const ctx = canvas.getContext("2d");

  let W = 0, H = 0;
  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  resize();
  window.addEventListener("resize", () => { resize(); makeStars(); makeClouds(); });

  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

  function currentSeason() {
    try {
      const ha = document.querySelector("home-assistant");
      const st = ha && ha.hass && ha.hass.states[SEASON_ENTITY];
      if (st && SEASONS[st.state]) return st.state;
    } catch (e) { /* fall through */ }
    const m = new Date().getMonth(); // northern hemisphere fallback
    if (m >= 2 && m <= 4) return "spring";
    if (m >= 5 && m <= 7) return "summer";
    if (m >= 8 && m <= 10) return "autumn";
    return "winter";
  }

  let season = currentSeason();
  let particles = [];

  // ---------- Day / night ----------
  let light = 1; // 1 = full day, 0 = full night
  let warm = 0;  // 0..1, golden hour around sunrise/sunset

  function updateSky() {
    let e = null;
    try {
      const ha = document.querySelector("home-assistant");
      const st = ha && ha.hass && ha.hass.states[SUN_ENTITY];
      if (st && typeof st.attributes.elevation === "number") e = st.attributes.elevation;
    } catch (err) { /* fall through */ }
    if (e === null) { // no sun entity: rough guess from the clock
      const d = new Date();
      const h = d.getHours() + d.getMinutes() / 60;
      e = 50 * Math.sin(Math.PI * (h - 6) / 12);
    }
    light = Math.min(1, Math.max(0, (e + 6) / 12));
    warm = Math.min(1, Math.max(0, 1 - Math.abs(e - 1) / 9));
  }
  updateSky();
  setInterval(updateSky, 20000);

  // ---------- Weather ----------
  const WX_MAP = {
    "sunny": { sun: 1 },
    "clear-night": {},
    "partlycloudy": { cloud: 0.45, sun: 0.5 },
    "cloudy": { cloud: 0.8 },
    "rainy": { rain: 0.55, cloud: 0.9 },
    "pouring": { rain: 1, cloud: 1 },
    "lightning": { storm: 1, cloud: 1 },
    "lightning-rainy": { storm: 1, rain: 0.8, cloud: 1 },
    "snowy": { snow: 0.6, cloud: 0.8 },
    "snowy-rainy": { snow: 0.5, rain: 0.4, cloud: 0.9 },
    "hail": { rain: 0.8, cloud: 1 },
    "fog": { fog: 0.85, cloud: 0.5 },
    "windy": { wind: 1, cloud: 0.35 },
    "windy-variant": { wind: 1, cloud: 0.6 },
    "exceptional": { cloud: 0.5 },
  };
  const WX_KEYS = ["sun", "cloud", "rain", "snow", "fog", "storm", "wind"];
  const wx = { sun: 0, cloud: 0, rain: 0, snow: 0, fog: 0, storm: 0, wind: 0 };   // current (fades)
  const wxT = { sun: 0, cloud: 0, rain: 0, snow: 0, fog: 0, storm: 0, wind: 0 };  // target

  function updateWeather() {
    for (const k of WX_KEYS) wxT[k] = 0;
    if (!SHOW_WEATHER) return;
    try {
      const ha = document.querySelector("home-assistant");
      const st = ha && ha.hass && ha.hass.states[WEATHER_ENTITY];
      const m = st && WX_MAP[st.state];
      if (m) for (const k in m) wxT[k] = m[k];
    } catch (err) { /* no weather: clear skies */ }
  }
  updateWeather();
  for (const k of WX_KEYS) wx[k] = wxT[k];
  setInterval(updateWeather, 20000);

  function stepWeather(dt) {
    const f = Math.min(1, 0.02 * dt); // fade between conditions over a few seconds
    for (const k of WX_KEYS) wx[k] += (wxT[k] - wx[k]) * f;
  }

  function cloudSprite(rgb) {
    const c = document.createElement("canvas");
    c.width = 420; c.height = 170;
    const x = c.getContext("2d");
    const blobs = [[110, 100, 80], [200, 80, 95], [290, 95, 85], [360, 110, 55], [160, 115, 70], [250, 120, 75]];
    for (const b of blobs) {
      const g = x.createRadialGradient(b[0], b[1], 0, b[0], b[1], b[2]);
      g.addColorStop(0, "rgba(" + rgb + ",0.9)");
      g.addColorStop(1, "rgba(" + rgb + ",0)");
      x.fillStyle = g;
      x.beginPath();
      x.arc(b[0], b[1], b[2], 0, Math.PI * 2);
      x.fill();
    }
    return c;
  }
  let cloudDay = null, cloudNight = null;
  try {
    cloudDay = cloudSprite("235,240,248");
    cloudNight = cloudSprite("70,80,110");
  } catch (err) { console.warn("[seasonal-bg] cloud sprites unavailable:", err); }
  let weatherOK = true; // flips to false if the weather layer ever throws, so leaves/snow keep going
  let clouds = [];
  function makeClouds() {
    clouds = Array.from({ length: 6 }, () => ({
      x: rand(-300, W), y: rand(0, H * 0.55), s: rand(0.8, 1.8), v: rand(0.08, 0.25), a: rand(0.6, 1),
    }));
  }

  let rain = [];
  function newDrop(anywhere) {
    return { x: rand(-0.1 * W, 1.1 * W), y: anywhere ? rand(0, H) : rand(-40, -5),
             len: rand(10, 22), v: rand(9, 15), a: rand(0.6, 1) };
  }
  let flurries = [];
  function newFlurry(anywhere) {
    return { x: rand(-0.1 * W, 1.1 * W), y: anywhere ? rand(0, H) : rand(-20, -5),
             size: rand(1.5, 4), vy: rand(0.6, 1.6), ph: rand(0, 6.28), sway: rand(0.2, 0.7) };
  }

  let flash = 0, nextFlash = performance.now() + rand(5000, 15000), doubleAt = 0;

  function drawWeatherBack(now, dt, w) {
    if (!SHOW_WEATHER) return;
    const small = W < 700;

    // sun glow on clear / partly cloudy days
    if (wx.sun > 0.02 && light > 0.05) {
      const sx = small ? 70 : 150, sy = small ? 70 : 90, r = 260;
      const k = wx.sun * light;
      const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, r);
      g.addColorStop(0, "rgba(255,236,170," + (0.38 * k) + ")");
      g.addColorStop(0.35, "rgba(255,220,140," + (0.14 * k) + ")");
      g.addColorStop(1, "rgba(255,220,140,0)");
      ctx.fillStyle = g;
      ctx.fillRect(sx - r, sy - r, r * 2, r * 2);
      ctx.save();
      ctx.translate(sx, sy);
      ctx.fillStyle = "rgba(255,236,170," + (0.05 * k) + ")";
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4 + now * 0.00004;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a - 0.07) * 420, Math.sin(a - 0.07) * 420);
        ctx.lineTo(Math.cos(a + 0.07) * 420, Math.sin(a + 0.07) * 420);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    // drifting clouds
    if (wx.cloud > 0.02 && cloudDay && cloudNight) {
      for (const c of clouds) {
        c.x += (c.v + w.base * 0.3 + wx.wind * 0.4) * dt;
        if (c.x > W + 50) { c.x = -440 * c.s; c.y = rand(0, H * 0.55); }
        const aw = wx.cloud * c.a;
        if (light > 0.02) {
          ctx.globalAlpha = 0.22 * aw * light;
          ctx.drawImage(cloudDay, c.x, c.y, 420 * c.s, 170 * c.s);
        }
        if (light < 0.98) {
          ctx.globalAlpha = 0.30 * aw * (1 - light);
          ctx.drawImage(cloudNight, c.x, c.y, 420 * c.s, 170 * c.s);
        }
      }
      ctx.globalAlpha = 1;
    }

    // fog
    if (wx.fog > 0.02) {
      ctx.fillStyle = "rgba(205,210,220," + (0.12 * wx.fog) + ")";
      ctx.fillRect(0, 0, W, H);
      for (let i = 0; i < 2; i++) {
        const y = H * (0.3 + 0.35 * i) + Math.sin(now * 0.0003 + i * 2) * 40;
        const g = ctx.createLinearGradient(0, y - 90, 0, y + 90);
        g.addColorStop(0, "rgba(215,220,230,0)");
        g.addColorStop(0.5, "rgba(215,220,230," + (0.16 * wx.fog) + ")");
        g.addColorStop(1, "rgba(215,220,230,0)");
        ctx.fillStyle = g;
        ctx.fillRect(0, y - 90, W, 180);
      }
    }
  }

  function drawWeatherFront(now, dt, w) {
    if (!SHOW_WEATHER) return;

    // rain
    const nRain = Math.round(Math.min(220, 200 * wx.rain) * DENSITY);
    while (rain.length < nRain) rain.push(newDrop(true));
    if (rain.length > nRain + 10) rain.length = nRain;
    if (rain.length) {
      const slant = 0.18 + (w.base + w.gust * 0.3) * 0.08;
      ctx.strokeStyle = "rgba(" + (light > 0.5 ? "170,190,220" : "150,170,210") + "," + (0.38 * (0.7 + 0.3 * light)) + ")";
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      for (let i = 0; i < rain.length; i++) {
        const d = rain[i];
        d.x += d.v * slant * dt;
        d.y += d.v * dt;
        if (d.y > H + 20 || d.x > W + 40) { rain[i] = newDrop(false); continue; }
        ctx.moveTo(d.x - d.len * slant, d.y - d.len);
        ctx.lineTo(d.x, d.y);
      }
      ctx.stroke();
    }

    // snow flurries (any season)
    const nSnow = Math.round(80 * wx.snow * DENSITY);
    while (flurries.length < nSnow) flurries.push(newFlurry(true));
    if (flurries.length > nSnow + 10) flurries.length = nSnow;
    if (flurries.length) {
      ctx.fillStyle = "rgba(255,255,255," + (0.85 * OPACITY) + ")";
      ctx.beginPath();
      for (let i = 0; i < flurries.length; i++) {
        const f = flurries[i];
        f.ph += 0.02 * dt;
        f.x += (w.base + w.gust * 0.5 + Math.sin(f.ph) * f.sway) * dt;
        f.y += f.vy * dt;
        if (f.y > H + 10 || f.x > W + 20) { flurries[i] = newFlurry(false); continue; }
        ctx.moveTo(f.x + f.size, f.y);
        ctx.arc(f.x, f.y, f.size, 0, Math.PI * 2);
      }
      ctx.fill();
    }

    // lightning
    if (wx.storm > 0.3 && now > nextFlash) {
      flash = 1;
      nextFlash = now + rand(6000, 18000);
      doubleAt = now + 130;
    }
    if (doubleAt && now > doubleAt) { flash = 0.8; doubleAt = 0; }
    if (flash > 0.01) {
      ctx.fillStyle = "rgba(235,240,255," + (0.28 * flash) + ")";
      ctx.fillRect(0, 0, W, H);
      flash *= Math.pow(0.9, dt);
    }
  }

  let stars = [];
  function makeStars() {
    const n = Math.round(60 * DENSITY);
    stars = Array.from({ length: n }, () => ({
      x: rand(0, W), y: rand(0, H * 0.7), r: rand(0.5, 1.6),
      ph: rand(0, Math.PI * 2), sp: rand(0.001, 0.003),
    }));
  }

  function drawMoon(night) {
    // Phones: tuck the moon into the empty part of the top bar so it never sits on a card.
    // Tablets/desktops: just below the top bar, at the right.
    const small = W < 700;
    const x = small ? W - 96 : W - 64;
    const y = small ? 28 : 176;
    const r = small ? 13 : 16;
    ctx.save();
    ctx.globalAlpha = night * OPACITY * (1 - 0.6 * wx.cloud);
    const g = ctx.createRadialGradient(x, y, r * 0.5, x, y, r * 3);
    g.addColorStop(0, "rgba(255,248,220,0.35)");
    g.addColorStop(1, "rgba(255,248,220,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r * 3, 0, Math.PI * 2);
    ctx.fill();
    // crescent: outer circle minus an offset inner circle
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = "#f6f1d8";
    ctx.beginPath();
    ctx.rect(x - 2 * r, y - 2 * r, 4 * r, 4 * r);
    ctx.arc(x + r * 0.55, y - r * 0.2, r * 0.9, 0, Math.PI * 2);
    ctx.fill("evenodd");
    ctx.restore();
  }

  function drawSky(now) {
    const night = 1 - light;
    if (night > 0.01) {
      ctx.fillStyle = "rgba(8,14,40," + (NIGHT_TINT * night) + ")";
      ctx.fillRect(0, 0, W, H);
      if (SHOW_STARS) {
        ctx.fillStyle = "#ffffff";
        for (const s of stars) {
          ctx.globalAlpha = night * (0.35 + 0.65 * Math.abs(Math.sin(now * s.sp + s.ph))) * OPACITY * (1 - 0.85 * wx.cloud);
          ctx.beginPath();
          ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }
      if (SHOW_MOON) drawMoon(night);
    }
    if (warm > 0.01) {
      const g = ctx.createLinearGradient(0, H, 0, H * 0.3);
      g.addColorStop(0, "rgba(255,140,50," + (0.16 * warm) + ")");
      g.addColorStop(1, "rgba(255,140,50,0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }
  }

  // ---------- Holidays ----------
  function nthWeekday(y, m, wd, n) {
    const d = new Date(y, m, 1);
    const off = (wd - d.getDay() + 7) % 7;
    return new Date(y, m, 1 + off + (n - 1) * 7);
  }
  function lastWeekday(y, m, wd) {
    const d = new Date(y, m + 1, 0);
    const off = (d.getDay() - wd + 7) % 7;
    return new Date(y, m, d.getDate() - off);
  }
  function easterDate(y) {
    const a = y % 19, b = Math.floor(y / 100), c = y % 100;
    const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
    const m = Math.floor((a + 11 * h + 22 * l) / 451);
    const month = Math.floor((h + l - 7 * m + 114) / 31);
    const day = ((h + l - 7 * m + 114) % 31) + 1;
    return new Date(y, month - 1, day);
  }
  function addDays(dt, n) { return new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() + n); }

  function holidayKey(now) {
    const y = now.getFullYear();
    const t = new Date(y, now.getMonth(), now.getDate());
    const md = (m, d) => new Date(y, m - 1, d);
    const within = (a, b) => t >= a && t <= b;
    if (within(md(12, 1), md(12, 26))) return "christmas";
    if (t >= md(12, 31) || t <= md(1, 2)) return "newyear";
    if (within(md(2, 8), md(2, 14))) return "valentines";
    if (within(md(3, 14), md(3, 17))) return "stpatricks";
    const easter = easterDate(y);
    if (within(addDays(easter, -6), easter)) return "easter";
    const mom = nthWeekday(y, 4, 0, 2);
    if (within(addDays(mom, -2), mom)) return "mothers";
    const memorial = lastWeekday(y, 4, 1);
    if (within(addDays(memorial, -3), memorial)) return "memorial";
    const dad = nthWeekday(y, 5, 0, 3);
    if (within(addDays(dad, -2), dad)) return "fathers";
    if (within(md(7, 1), md(7, 4))) return "july4";
    if (within(md(10, 24), md(10, 31))) return "halloween";
    if (within(md(11, 10), md(11, 11))) return "veterans";
    const thanks = nthWeekday(y, 10, 4, 4);
    if (within(addDays(thanks, -3), addDays(thanks, 1))) return "thanksgiving";
    return "";
  }
  window.__seasonalBgHolidayFor = holidayKey; // handy for testing

  const RWB = ["#d33a3a", "#ffffff", "#3a63c9"];
  const HOLIDAYS = {
    christmas: {
      name: "Christmas", count: 48, size: [7, 16], fall: [0.5, 1.3], sway: [0.25, 0.8],
      mix: [
        { shape: "flake", colors: ["#ffffff", "#e6f1ff"], w: 5, scale: 0.32 },
        { shape: "ornament", colors: ["#d83a3a", "#2e9e5b", "#e0b84a", "#3a6fd8"], w: 2 },
        { shape: "star", colors: ["#f2d06b", "#ffffff"], w: 2, scale: 0.7 },
      ],
      lights: true,
      glow: [{ edge: "bottom", segs: ["200,40,40", "46,158,91", "200,40,40", "46,158,91"], a: 0.14 }],
      accent: ["#c0392b", "#2e8b57"],
    },
    halloween: {
      name: "Halloween", count: 34, size: [9, 17], fall: [0.5, 1.2], sway: [0.4, 1.1],
      mix: [
        { shape: "bat", colors: ["#7a52b3", "#4b2f73", "#a77bdc"], w: 4 },
        { shape: "pumpkin", colors: ["#f08a24", "#e8761f"], w: 3, scale: 0.9 },
      ],
      glow: [{ edge: "bottom", segs: ["255,120,20"], a: 0.22 }, { edge: "top", segs: ["120,60,180"], a: 0.14 }],
      accent: ["#e67e22", "#8e44ad"],
    },
    thanksgiving: {
      name: "Thanksgiving", count: 42, size: [10, 20], fall: [0.6, 1.5], sway: [0.3, 1.0],
      mix: [
        { shape: "leaf", colors: ["#e8761f", "#d9480f", "#f2a31b", "#b83a1b", "#c9831e", "#8f3b17"], w: 7 },
        { shape: "pumpkin", colors: ["#f08a24", "#e8761f"], w: 1, scale: 0.7 },
      ],
      glow: [{ edge: "bottom", segs: ["217,164,65"], a: 0.2 }],
      accent: ["#c97b2a", "#8b5e3c"],
    },
    valentines: {
      name: "Valentine's Day", count: 36, size: [8, 15], fall: [0.5, 1.2], sway: [0.3, 0.9],
      mix: [
        { shape: "heart", colors: ["#ff5c8a", "#e0315f", "#ff9bb5", "#ffd1dc"], w: 6 },
        { shape: "petal", colors: ["#ffb3c6", "#ff8fab"], w: 2, scale: 0.8 },
      ],
      glow: [{ edge: "bottom", segs: ["230,80,130"], a: 0.18 }],
      accent: ["#d6336c", "#ff8fa3"],
    },
    stpatricks: {
      name: "St. Patrick's Day", count: 34, size: [8, 14], fall: [0.5, 1.2], sway: [0.3, 0.9],
      mix: [
        { shape: "clover", colors: ["#2e9e5b", "#46b872", "#1f7a43"], w: 6 },
        { shape: "star", colors: ["#f0c030"], w: 1, scale: 0.6 },
      ],
      glow: [{ edge: "bottom", segs: ["46,158,91"], a: 0.2 }],
      accent: ["#2e8b57", "#f0c030"],
    },
    easter: {
      name: "Easter", count: 34, size: [8, 14], fall: [0.5, 1.1], sway: [0.3, 0.9],
      mix: [
        { shape: "egg", colors: ["#f9a8c4", "#a8d8f0", "#fff0a0", "#c3e6b0", "#d5b8f0"], w: 4 },
        { shape: "petal", colors: ["#ffd9e6", "#fff0f5", "#e8d8ff"], w: 4, scale: 0.7 },
      ],
      glow: [{ edge: "top", segs: ["244,143,177", "255,236,153", "150,200,240"], a: 0.14 }],
      accent: ["#b39ddb", "#f48fb1"],
    },
    july4: {
      name: "Independence Day", count: 30, size: [7, 13], fall: [0.4, 1.0], sway: [0.3, 0.8],
      mix: [{ shape: "star", colors: RWB, w: 1 }],
      fireworks: RWB,
      glow: [{ edge: "bottom", segs: ["178,34,52", "255,255,255", "60,80,170"], a: 0.16 }],
      accent: ["#1e4fa3", "#c0392b"],
    },
    memorial: {
      name: "Memorial Day", count: 26, size: [7, 12], fall: [0.4, 1.0], sway: [0.3, 0.8],
      mix: [{ shape: "star", colors: RWB, w: 1 }],
      glow: [{ edge: "bottom", segs: ["178,34,52", "255,255,255", "60,80,170"], a: 0.14 }],
      accent: ["#1e4fa3", "#c0392b"],
    },
    veterans: {
      name: "Veterans Day", count: 26, size: [7, 12], fall: [0.4, 1.0], sway: [0.3, 0.8],
      mix: [{ shape: "star", colors: RWB, w: 1 }],
      glow: [{ edge: "bottom", segs: ["178,34,52", "255,255,255", "60,80,170"], a: 0.14 }],
      accent: ["#1e4fa3", "#c0392b"],
    },
    newyear: {
      name: "New Year", count: 50, size: [6, 11], fall: [0.6, 1.5], sway: [0.4, 1.0],
      mix: [
        { shape: "confetti", colors: ["#f2d06b", "#d9dde6", "#ff7aa8", "#6fb2ff", "#7fe0a0"], w: 6 },
        { shape: "star", colors: ["#f2d06b", "#ffffff"], w: 2, scale: 0.8 },
      ],
      fireworks: ["#f2d06b", "#ffffff", "#ff7aa8", "#6fb2ff"],
      glow: [{ edge: "bottom", segs: ["212,175,55"], a: 0.18 }],
      accent: ["#d4af37", "#8e9aaf"],
    },
    mothers: {
      name: "Mother's Day", count: 34, size: [8, 14], fall: [0.5, 1.1], sway: [0.3, 0.9],
      mix: [
        { shape: "heart", colors: ["#ff8fab", "#ffb3c6", "#e0527a"], w: 4 },
        { shape: "petal", colors: ["#ffd9e6", "#fff0f5", "#ffb3c6"], w: 4, scale: 0.8 },
      ],
      glow: [{ edge: "bottom", segs: ["230,100,150"], a: 0.16 }],
      accent: ["#d6336c", "#f48fb1"],
    },
    fathers: {
      name: "Father's Day", count: 28, size: [7, 12], fall: [0.4, 1.0], sway: [0.3, 0.8],
      mix: [{ shape: "star", colors: ["#6f9fd8", "#c9d6e6", "#3a63c9"], w: 1 }],
      glow: [{ edge: "bottom", segs: ["60,100,170"], a: 0.16 }],
      accent: ["#1e5fa8", "#7a8a99"],
    },
  };

  let holiday = "";
  function currentHoliday() {
    if (!HOLIDAY_THEME) return "";
    const key = HOLIDAY_OVERRIDE || holidayKey(new Date());
    return HOLIDAYS[key] ? key : "";
  }
  function activeCfg() {
    const h = holiday && HOLIDAYS[holiday];
    return h || SEASONS[season];
  }
  function pickMix(mix) {
    let t = 0;
    for (const m of mix) t += m.w;
    let r = Math.random() * t;
    for (const m of mix) { r -= m.w; if (r <= 0) return m; }
    return mix[mix.length - 1];
  }

  // optional: tint Home Assistant's own accent colors on holidays (restored afterwards)
  let colorBackup = null;
  function applyHolidayColors() {
    if (!HOLIDAY_COLORS) return;
    try {
      const root = document.documentElement;
      if (!root || !root.style) return;
      if (!colorBackup) {
        colorBackup = { p: root.style.getPropertyValue("--primary-color"), a: root.style.getPropertyValue("--accent-color") };
      }
      const h = holiday && HOLIDAYS[holiday];
      if (h && h.accent) {
        root.style.setProperty("--primary-color", h.accent[0]);
        root.style.setProperty("--accent-color", h.accent[1]);
      } else {
        if (colorBackup.p) root.style.setProperty("--primary-color", colorBackup.p); else root.style.removeProperty("--primary-color");
        if (colorBackup.a) root.style.setProperty("--accent-color", colorBackup.a); else root.style.removeProperty("--accent-color");
        colorBackup = null;
      }
    } catch (err) { /* colors are optional */ }
  }

  // ----- holiday shapes (drawn at 0,0; fillStyle already set to the piece's color) -----
  function drawHeart(p) {
    const s = p.size;
    ctx.beginPath();
    ctx.moveTo(0, s * 0.9);
    ctx.bezierCurveTo(-s * 1.3, -s * 0.1, -s * 0.6, -s * 1.1, 0, -s * 0.4);
    ctx.bezierCurveTo(s * 0.6, -s * 1.1, s * 1.3, -s * 0.1, 0, s * 0.9);
    ctx.fill();
  }
  function drawStar(p) {
    const s = p.size;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? s : s * 0.45;
      const a = -Math.PI / 2 + i * Math.PI / 5;
      if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fill();
  }
  function drawBat(p) {
    const s = p.size * 0.55;
    const flap = 0.55 + 0.45 * Math.abs(Math.sin(p.phase * 2.2));
    ctx.save();
    ctx.scale(1, flap);
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.2);
    ctx.quadraticCurveTo(-s * 0.8, -s * 1.1, -s * 2.0, -s * 0.3);
    ctx.quadraticCurveTo(-s * 1.5, -s * 0.1, -s * 1.3, s * 0.5);
    ctx.quadraticCurveTo(-s * 0.9, s * 0.1, -s * 0.6, s * 0.65);
    ctx.quadraticCurveTo(-s * 0.3, s * 0.15, 0, s * 0.5);
    ctx.quadraticCurveTo(s * 0.3, s * 0.15, s * 0.6, s * 0.65);
    ctx.quadraticCurveTo(s * 0.9, s * 0.1, s * 1.3, s * 0.5);
    ctx.quadraticCurveTo(s * 1.5, -s * 0.1, s * 2.0, -s * 0.3);
    ctx.quadraticCurveTo(s * 0.8, -s * 1.1, 0, -s * 0.2);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, -s * 0.1, s * 0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  function drawPumpkin(p) {
    const s = p.size;
    ctx.beginPath();
    ctx.ellipse(0, 0, s, s * 0.85, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "rgba(120,50,0,0.35)";
    ctx.beginPath();
    ctx.ellipse(0, 0, s * 0.45, s * 0.85, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#4f7a28";
    ctx.fillRect(-s * 0.1, -s * 1.05, s * 0.2, s * 0.3);
    ctx.fillStyle = "rgba(40,20,0,0.85)";
    ctx.beginPath();
    ctx.moveTo(-s * 0.5, -s * 0.2); ctx.lineTo(-s * 0.2, -s * 0.2); ctx.lineTo(-s * 0.35, -s * 0.45);
    ctx.closePath();
    ctx.moveTo(s * 0.5, -s * 0.2); ctx.lineTo(s * 0.2, -s * 0.2); ctx.lineTo(s * 0.35, -s * 0.45);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, s * 0.1, s * 0.45, 0.1 * Math.PI, 0.9 * Math.PI);
    ctx.closePath();
    ctx.fill();
  }
  function drawEgg(p) {
    const s = p.size;
    ctx.beginPath();
    ctx.ellipse(0, 0, s * 0.7, s, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.fillStyle = "rgba(255,255,255,0.55)";
    ctx.fillRect(-s, -s * 0.15, s * 2, s * 0.3);
    ctx.fillStyle = "rgba(255,255,255,0.35)";
    ctx.fillRect(-s, s * 0.35, s * 2, s * 0.15);
    ctx.restore();
  }
  function drawClover(p) {
    const s = p.size * 0.55;
    const pts = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
    for (const q of pts) {
      ctx.beginPath();
      ctx.arc(q[0] * s * 0.62, q[1] * s * 0.62, s * 0.7, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillRect(-s * 0.07, 0, s * 0.14, s * 1.8);
  }
  function drawConfetti(p) {
    const s = p.size;
    ctx.fillRect(-s * 0.3, -s * 0.6, s * 0.6, s * 1.2);
  }
  function drawOrnament(p) {
    const s = p.size;
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#e8c766";
    ctx.fillRect(-s * 0.2, -s * 1.05, s * 0.4, s * 0.3);
    ctx.fillStyle = "rgba(255,255,255,0.45)";
    ctx.beginPath();
    ctx.arc(-s * 0.28, -s * 0.28, s * 0.2, 0, Math.PI * 2);
    ctx.fill();
  }
  const UPRIGHT = { heart: 1, bat: 1, pumpkin: 1, egg: 1, ornament: 1, clover: 1 };
  const TUMBLE = { leaf: 1, petal: 1, confetti: 1 };

  // ----- holiday scenery: colored glow, string lights, fireworks -----
  let fireworks = [];
  let nextBurst = performance.now() + 1500;

  function drawHolidayBack() {
    const h = holiday && HOLIDAYS[holiday];
    if (!h || !h.glow) return;
    for (const g of h.glow) {
      const n = g.segs.length;
      for (let i = 0; i < n; i++) {
        const x0 = (i * W) / n;
        let gr, y0, hh;
        if (g.edge === "top") {
          gr = ctx.createLinearGradient(0, 0, 0, H * 0.32); y0 = 0; hh = H * 0.32;
        } else {
          gr = ctx.createLinearGradient(0, H, 0, H * 0.68); y0 = H * 0.68; hh = H * 0.32;
        }
        gr.addColorStop(0, "rgba(" + g.segs[i] + "," + g.a + ")");
        gr.addColorStop(1, "rgba(" + g.segs[i] + ",0)");
        ctx.fillStyle = gr;
        ctx.fillRect(x0, y0, W / n + 1, hh);
      }
    }
  }

  const BULBS = ["#ff4d4d", "#ffd24d", "#4dd27a", "#4d8dff"];
  function drawHolidayFront(now, dt) {
    const h = holiday && HOLIDAYS[holiday];
    if (!h) return;

    if (h.lights) {
      const n = Math.max(8, Math.ceil(W / 46));
      const pts = [];
      for (let i = 0; i < n; i++) pts.push([(i * W) / (n - 1), 8 + 5 * Math.sin(i * 0.9)]);
      ctx.strokeStyle = "rgba(25,45,30,0.65)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < n; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.stroke();
      for (let i = 0; i < n; i++) {
        const tw = 0.55 + 0.45 * Math.sin(now * 0.003 + i * 1.7);
        ctx.fillStyle = BULBS[i % BULBS.length];
        ctx.globalAlpha = 0.2 * tw;
        ctx.beginPath(); ctx.arc(pts[i][0], pts[i][1] + 4, 9, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 0.95 * tw + 0.05;
        ctx.beginPath(); ctx.arc(pts[i][0], pts[i][1] + 4, 3.2, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    if (h.fireworks) {
      const dark = 1 - light;
      if (now > nextBurst && fireworks.length < 4) {
        const col = pick(h.fireworks);
        const sparks = [];
        const count = 34;
        for (let i = 0; i < count; i++) sparks.push({ a: (i / count) * Math.PI * 2 + rand(-0.08, 0.08), v: rand(70, 130) });
        fireworks.push({ x: rand(W * 0.15, W * 0.85), y: rand(H * 0.12, H * 0.5), t: 0, life: 1700, col, sparks });
        nextBurst = now + (dark > 0.5 ? rand(2200, 5000) : rand(6000, 12000));
      }
      const vis = 0.4 + 0.6 * dark;
      for (let i = fireworks.length - 1; i >= 0; i--) {
        const f = fireworks[i];
        f.t += dt * 16.7;
        if (f.t > f.life) { fireworks.splice(i, 1); continue; }
        const e = f.t / 1000;
        ctx.globalAlpha = Math.max(0, 1 - f.t / f.life) * vis;
        ctx.fillStyle = f.col;
        ctx.beginPath();
        for (const sp of f.sparks) {
          const d = sp.v * e * (1.25 - 0.5 * e);
          const x = f.x + Math.cos(sp.a) * d;
          const y = f.y + Math.sin(sp.a) * d + 55 * e * e;
          ctx.moveTo(x + 2, y);
          ctx.arc(x, y, 2, 0, Math.PI * 2);
        }
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
  }
  let holidayOK = true;

  function makeParticle(cfg, anywhere) {
    const m = cfg.mix ? pickMix(cfg.mix) : null;
    return {
      shape: m ? m.shape : cfg.shape,
      x: rand(-0.2 * W, W),
      y: anywhere ? rand(-H * 0.1, H) : rand(-60, -10),
      size: rand(cfg.size[0], cfg.size[1]) * (m && m.scale ? m.scale : 1),
      vy: rand(cfg.fall[0], cfg.fall[1]),
      sway: rand(cfg.sway[0], cfg.sway[1]),
      phase: rand(0, Math.PI * 2),
      phaseSpeed: rand(0.01, 0.035),
      rot: rand(0, Math.PI * 2),
      vrot: rand(-0.03, 0.03),
      drag: rand(0.6, 1.4),
      color: m ? pick(m.colors) : pick(cfg.colors),
      alpha: rand(0.6, 1) * OPACITY,
    };
  }

  function buildParticles() {
    const cfg = activeCfg();
    const n = Math.round(cfg.count * DENSITY);
    particles = Array.from({ length: n }, () => makeParticle(cfg, true));
  }
  buildParticles();
  makeStars();
  makeClouds();

  // ---------- Wind ----------
  let t0 = performance.now();
  let nextGust = t0 + rand(GUST_EVERY[0], GUST_EVERY[1]) * 1000;
  let gustStart = 0;
  let gustPower = 0;

  function wind(now) {
    const base = 0.25 + Math.sin(now * 0.0003) * 0.2 + wx.wind * 1.4;
    if (now >= nextGust) {
      gustStart = now;
      gustPower = rand(5, 9) * (1 + 0.6 * wx.wind);
      nextGust = now + rand(GUST_EVERY[0], GUST_EVERY[1]) * 1000 * (1 - 0.6 * wx.wind);
    }
    const prog = (now - gustStart) / (GUST_LENGTH * 1000);
    const gust = prog >= 0 && prog <= 1 ? Math.sin(prog * Math.PI) * gustPower : 0;
    return { base, gust };
  }

  // ---------- Drawing ----------
  function drawLeaf(p) {
    const s = p.size;
    ctx.beginPath();
    ctx.moveTo(0, -s);
    ctx.bezierCurveTo(s * 0.9, -s * 0.4, s * 0.7, s * 0.6, 0, s);
    ctx.bezierCurveTo(-s * 0.7, s * 0.6, -s * 0.9, -s * 0.4, 0, -s);
    ctx.fill();
    ctx.strokeStyle = "rgba(60,20,0,0.35)";
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(0, -s);
    ctx.lineTo(0, s * 1.15);
    ctx.stroke();
  }

  function drawPetal(p) {
    const s = p.size;
    ctx.beginPath();
    ctx.ellipse(0, 0, s * 0.55, s, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawFlake(p) {
    ctx.beginPath();
    ctx.arc(0, 0, p.size, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawMote(p, now) {
    const n = 1 - light; // 0 day, 1 night
    const fire = n > 0.5; // fireflies after dark
    const pulse = fire
      ? Math.pow(0.5 + 0.5 * Math.sin(now * 0.0015 + p.phase * 3), 2)
      : 0.35 + 0.35 * (0.5 + 0.5 * Math.sin(now * 0.002 + p.phase * 3));
    ctx.globalAlpha = p.alpha * pulse * (fire ? 1 : 1 - 0.7 * wx.cloud);
    const rad = p.size * (3 + 2 * n);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rad);
    g.addColorStop(0, fire ? "#d6ff7a" : p.color);
    g.addColorStop(1, fire ? "rgba(214,255,122,0)" : "rgba(255,240,170,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, rad, 0, Math.PI * 2);
    ctx.fill();
  }

  const DRAW = { leaf: drawLeaf, petal: drawPetal, flake: drawFlake, mote: drawMote,
                 heart: drawHeart, star: drawStar, bat: drawBat, pumpkin: drawPumpkin, egg: drawEgg,
                 clover: drawClover, confetti: drawConfetti, ornament: drawOrnament };

  let last = performance.now();
  function frame(now) {
    try {
      const dt = Math.min((now - last) / 16.67, 3); // normalise to ~60fps
      last = now;

      ctx.clearRect(0, 0, W, H);
      drawSky(now);
      const cfg = activeCfg();
      const w = wind(now);

      if (holidayOK) {
        try { drawHolidayBack(); }
        catch (err) { holidayOK = false; console.warn("[seasonal-bg] holiday scenery turned off:", err); }
      }
      if (weatherOK) {
        try { stepWeather(dt); drawWeatherBack(now, dt, w); }
        catch (err) { weatherOK = false; console.warn("[seasonal-bg] weather effects turned off:", err); }
      }

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.phase += p.phaseSpeed * dt;
        p.rot += (p.vrot + w.gust * 0.004 * p.drag) * dt;

        const vx = w.base * p.drag + w.gust * p.drag + Math.sin(p.phase) * p.sway;
        p.x += vx * dt;
        p.y += (p.vy + Math.cos(p.phase * 0.7) * 0.2 + w.gust * 0.05) * dt;

        if (p.y > H + 40 || p.y < -80 || p.x > W + 60 || p.x < -80) {
          particles[i] = makeParticle(cfg, false);
          continue;
        }

        const shape = p.shape;
        const draw = DRAW[shape] || drawFlake;
        ctx.save();
        ctx.translate(p.x, p.y);
        if (shape === "mote") {
          draw(p, now);
        } else {
          if (UPRIGHT[shape]) ctx.rotate(Math.sin(p.phase) * 0.35); // stays right-side up
          else ctx.rotate(p.rot);
          if (TUMBLE[shape]) {
            ctx.scale(Math.max(0.25, Math.abs(Math.cos(p.phase))), 1); // tumbling flip
          }
          ctx.globalAlpha = p.alpha * (0.6 + 0.4 * light) * (1 - 0.35 * wx.rain); // dimmer at night and in rain
          ctx.fillStyle = p.color;
          draw(p, now);
        }
        ctx.restore();
      }
      ctx.globalAlpha = 1;

      if (weatherOK) {
        try { drawWeatherFront(now, dt, w); }
        catch (err) { weatherOK = false; console.warn("[seasonal-bg] weather effects turned off:", err); }
      }
      if (holidayOK) {
        try { drawHolidayFront(now, dt); }
        catch (err) { holidayOK = false; console.warn("[seasonal-bg] holiday scenery turned off:", err); }
      }
      ctx.globalAlpha = 1;
    } catch (err) {
      console.warn("[seasonal-bg] frame error:", err);
    }
    requestAnimationFrame(frame); // always keep animating
  }

  // Re-check the season and the holiday every minute (so it flips at midnight)
  function refreshTheme() {
    const s2 = currentSeason();
    const h2 = currentHoliday();
    if (s2 !== season || h2 !== holiday) {
      season = s2;
      holiday = h2;
      fireworks = [];
      buildParticles();
      applyHolidayColors();
      // start the new theme's pieces above the screen so they drift in
      particles.forEach((p) => (p.y = rand(-H, -10)));
    }
  }
  holiday = currentHoliday();
  buildParticles();
  applyHolidayColors();
  setInterval(refreshTheme, 60 * 1000);

  // Pause when the tab/screen is hidden to save tablet battery
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) last = performance.now();
  });

  console.info("[seasonal-bg] loaded" + (holiday ? " (holiday: " + holiday + ")" : ""));
  requestAnimationFrame(frame);
})();
