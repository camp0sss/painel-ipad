/* Painel iPad - logica do painel (JavaScript ES5, compativel com Safari do iOS 9) */
(function () {
  'use strict';

  var LS_KEY = 'painel-ipad-estado-v1';
  var IS_IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;

  // Backend na nuvem (Cloudflare Worker). Sem ele o painel abre, mas salva so neste aparelho.
  var API_BASE = (typeof window.PAINEL_API === 'string') ? window.PAINEL_API.replace(/\/+$/, '') : '';
  var CLOUD_ON = !!API_BASE;

  function apiUrl(path) { return CLOUD_ON ? (API_BASE + path) : path; }

  var WEEKDAYS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
  var WEEKDAYS_SHORT = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
  var MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  var MONTHS_SHORT = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'];

  var ICON_X = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
  var SCORE_MAX = 100;
  var GALLERY_INTERVAL = 15000;
  var RADIO_TIMEOUT = 25000;

  // ------------------------------------------------------------------
  // Utilidades
  // ------------------------------------------------------------------
  function $(id) { return document.getElementById(id); }

  function on(el, ev, fn) {
    if (el) el.addEventListener(ev, fn, false);
  }

  function isArray(v) {
    return Object.prototype.toString.call(v) === '[object Array]';
  }

  function pad2(n) { return n < 10 ? '0' + n : '' + n; }

  function trim(s) {
    return (s === null || s === undefined) ? '' : String(s).replace(/^\s+|\s+$/g, '');
  }

  function esc(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function each(arr, fn) {
    for (var i = 0; i < arr.length; i++) fn(arr[i], i);
  }

  function indexOfId(arr, id) {
    for (var i = 0; i < arr.length; i++) {
      if (arr[i].id === id) return i;
    }
    return -1;
  }

  function closestByClass(el, cls) {
    while (el && el !== document) {
      var cn = (typeof el.className === 'string') ? el.className : (el.getAttribute ? el.getAttribute('class') : '');
      if (cn && (' ' + cn + ' ').indexOf(' ' + cls + ' ') >= 0) return el;
      el = el.parentNode;
    }
    return null;
  }

  function dayKey(d) {
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function todayKey() { return dayKey(new Date()); }

  function parseDayKey(s) {
    var p = String(s).split('-');
    return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
  }

  function parseHM(s, def) {
    var m = /^(\d{1,2}):(\d{2})/.exec(String(s || ''));
    if (!m) return def;
    var h = parseInt(m[1], 10), mi = parseInt(m[2], 10);
    if (isNaN(h) || isNaN(mi) || h > 23 || mi > 59) return def;
    return h * 60 + mi;
  }

  // ------------------------------------------------------------------
  // HTTP (XMLHttpRequest - o Safari do iOS 9 nao tem fetch)
  // ------------------------------------------------------------------
  function ajax(method, url, body, cb) {
    var done = false;
    function finish(err, status, text) {
      if (done) return;
      done = true;
      cb(err, status, text);
    }
    var r;
    try { r = new XMLHttpRequest(); } catch (e) { finish(e); return; }
    try {
      r.open(method, url, true);
      r.timeout = 15000;
      if (body !== null && body !== undefined) r.setRequestHeader('Content-Type', 'application/json; charset=utf-8');
      r.onreadystatechange = function () {
        if (r.readyState === 4) {
          if (r.status >= 200 && r.status < 300) finish(null, r.status, r.responseText);
          else finish(new Error('HTTP ' + r.status), r.status, r.responseText);
        }
      };
      r.ontimeout = function () { finish(new Error('timeout')); };
      r.onerror = function () { finish(new Error('rede')); };
      r.send(body === undefined ? null : body);
    } catch (e2) {
      finish(e2);
    }
  }

  function getJSON(url, cb) {
    ajax('GET', url, null, function (err, status, text) {
      if (err) { cb(err); return; }
      var data;
      try { data = JSON.parse(text); } catch (e) { cb(e); return; }
      cb(null, data);
    });
  }

  // ------------------------------------------------------------------
  // Estado
  // ------------------------------------------------------------------
  function defaultStations() {
    return [
      { id: 's1', name: 'Groove Salad', url: 'https://ice1.somafm.com/groovesalad-128-mp3' },
      { id: 's2', name: 'Lush', url: 'https://ice1.somafm.com/lush-128-mp3' },
      { id: 's3', name: 'Indie Pop Rocks', url: 'https://ice1.somafm.com/indiepop-128-mp3' }
    ];
  }

  function defaultState() {
    return {
      version: 1,
      updatedAt: 0,
      config: {
        name: '', city: '', region: '', country: '', lat: null, lon: null,
        unit: 'c', clock24: true, showSeconds: false,
        photoInterval: 45, radioVolume: 0.6,
        nightMode: false, nightStart: '23:00', nightEnd: '07:00'
      },
      stations: defaultStations(),
      events: [],
      score: { blue: 0, red: 0, blueName: 'Time Azul', redName: 'Time Vermelho' }
    };
  }

  function cleanScore(saved) {
    var s = { blue: 0, red: 0, blueName: 'Time Azul', redName: 'Time Vermelho' };
    if (!saved || typeof saved !== 'object') return s;
    var b = parseInt(saved.blue, 10), r = parseInt(saved.red, 10);
    s.blue = (b >= 0 && b <= SCORE_MAX) ? b : 0;
    s.red = (r >= 0 && r <= SCORE_MAX) ? r : 0;
    s.blueName = trim(saved.blueName).slice(0, 16) || s.blueName;
    s.redName = trim(saved.redName).slice(0, 16) || s.redName;
    return s;
  }

  function cleanStations(list) {
    var out = [];
    each(list, function (s) {
      if (!s || typeof s !== 'object') return;
      var url = trim(s.url);
      if (!url) return;
      out.push({ id: String(s.id || uid()), name: trim(s.name) || 'Rádio', url: url });
    });
    return out;
  }

  function cleanEvents(list) {
    var out = [];
    each(list, function (e) {
      if (!e || typeof e !== 'object') return;
      var date = String(e.date || '');
      var title = trim(e.title);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !title) return;
      var time = /^\d{2}:\d{2}$/.test(String(e.time || '')) ? String(e.time) : '';
      out.push({ id: String(e.id || uid()), date: date, time: time, title: title.slice(0, 90) });
    });
    return out;
  }

  function mergeState(saved) {
    var d = defaultState();
    if (!saved || typeof saved !== 'object' || isArray(saved)) return d;
    var st = defaultState();
    st.updatedAt = typeof saved.updatedAt === 'number' ? saved.updatedAt : 0;

    var sc = (saved.config && typeof saved.config === 'object') ? saved.config : {};
    for (var k in d.config) {
      if (d.config.hasOwnProperty(k) && sc[k] !== undefined && sc[k] !== null) st.config[k] = sc[k];
    }
    st.config.name = String(st.config.name || '').slice(0, 24);
    st.config.city = String(st.config.city || '');
    st.config.region = String(st.config.region || '');
    st.config.country = String(st.config.country || '');
    var lat = parseFloat(sc.lat), lon = parseFloat(sc.lon);
    if (isFinite(lat) && isFinite(lon) && sc.lat !== null && sc.lat !== undefined && sc.lon !== null && sc.lon !== undefined) {
      st.config.lat = lat;
      st.config.lon = lon;
    } else {
      st.config.lat = null;
      st.config.lon = null;
    }
    st.config.unit = st.config.unit === 'f' ? 'f' : 'c';
    st.config.clock24 = !!st.config.clock24;
    st.config.showSeconds = !!st.config.showSeconds;
    st.config.nightMode = !!st.config.nightMode;
    var pi = parseInt(st.config.photoInterval, 10);
    st.config.photoInterval = (pi >= 10 && pi <= 300) ? pi : 45;
    var vol = parseFloat(st.config.radioVolume);
    st.config.radioVolume = isFinite(vol) ? Math.max(0, Math.min(1, vol)) : 0.6;
    if (!/^\d{2}:\d{2}$/.test(String(st.config.nightStart))) st.config.nightStart = '23:00';
    if (!/^\d{2}:\d{2}$/.test(String(st.config.nightEnd))) st.config.nightEnd = '07:00';

    st.stations = isArray(saved.stations) ? cleanStations(saved.stations) : d.stations;
    st.events = cleanEvents(isArray(saved.events) ? saved.events : []);
    st.score = cleanScore(saved.score);

    // remove compromissos de antes de ontem
    var yd = new Date();
    yd.setDate(yd.getDate() - 1);
    var minKey = dayKey(yd);
    var kept = [];
    each(st.events, function (e) { if (e.date >= minKey) kept.push(e); });
    st.events = kept;
    return st;
  }

  var state = defaultState();
  var serverOnline = true;
  var started = false;
  var settingsOpen = false;
  var weatherData = null;
  var weatherLoading = false;
  var weatherError = '';
  var photos = [];
  var photoVersion = '';
  var photoIdx = -1;
  var photoActive = 0;
  var photoTimer = null;
  var radioIdx = 0;
  var radioPlaying = false;
  var radioConnecting = false;
  var radioTimer = null;
  var galleryPhotos = [];
  var galleryIdx = -1;
  var galleryActive = 0;
  var galleryEls = null;
  var pendingCity = null;
  var citySearchResults = [];
  var editStations = [];
  var wakeUntil = 0;
  var lastMinuteKey = '';
  var lastReloadDay = '';
  var toastTimer = null;
  var audio = null;
  var lastMapKey = '';
  var radioTriedProxy = false;

  function setOnline(flag) { serverOnline = !!flag; }

  function saveLocal() {
    try { window.localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch (e) { }
  }

  function loadLocalState() {
    try {
      var raw = window.localStorage.getItem(LS_KEY);
      if (raw) { state = mergeState(JSON.parse(raw)); return; }
    } catch (e) { }
    state = defaultState();
  }

  var savingState = false;
  var pendingSave = false;
  var saveWaiters = [];

  // Envia o estado em fila: uma gravação por vez, sempre com a versão mais recente.
  // Isso evita que dois toques rápidos gravem fora de ordem no servidor.
  function persist(cb) {
    state.updatedAt = Date.now();
    saveLocal();
    if (cb) saveWaiters.push(cb);
    if (!CLOUD_ON) {
      var ws0 = saveWaiters;
      saveWaiters = [];
      each(ws0, function (fn) { try { fn(true); } catch (e) { } });
      return;
    }
    pendingSave = true;
    pumpSave();
  }

  function pumpSave() {
    if (savingState || !pendingSave) return;
    savingState = true;
    pendingSave = false;
    var body = JSON.stringify(state);
    ajax('POST', apiUrl('/api/state'), body, function (err) {
      savingState = false;
      if (err) {
        setOnline(false);
        toast('Não foi possível salvar na nuvem. A alteração ficou salva só neste aparelho.');
      } else {
        setOnline(true);
      }
      var waiters = saveWaiters;
      saveWaiters = [];
      each(waiters, function (fn) { try { fn(!err); } catch (e) { } });
      if (pendingSave) pumpSave();
    });
  }

  function toast(msg) {
    var t = $('toast');
    if (!t) return;
    t.textContent = msg;
    t.className = 'show';
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.className = ''; }, 3200);
  }

  // ------------------------------------------------------------------
  // Cabeçalho e relógio
  // ------------------------------------------------------------------
  function renderHeader() {
    var now = new Date(), h = now.getHours();
    var greet = h < 12 ? 'Bom dia' : (h < 18 ? 'Boa tarde' : 'Boa noite');
    var name = trim(state.config.name);
    $('greeting').textContent = name ? greet + ', ' + name : greet;
    $('dateLine').textContent = WEEKDAYS[now.getDay()] + ', ' + now.getDate() + ' de ' + MONTHS[now.getMonth()];
  }

  function updateSleep(now) {
    var c = state.config;
    var sleeping = false;
    if (c.nightMode) {
      var cur = now.getHours() * 60 + now.getMinutes();
      var st = parseHM(c.nightStart, 23 * 60), en = parseHM(c.nightEnd, 7 * 60);
      var inNight = (st === en) ? false : (st < en ? (cur >= st && cur < en) : (cur >= st || cur < en));
      if (inNight && Date.now() > wakeUntil) sleeping = true;
    }
    var cn = document.body.className;
    var isSleeping = (' ' + cn + ' ').indexOf(' sleeping ') >= 0;
    if (sleeping && !isSleeping) document.body.className = trim(cn + ' sleeping');
    else if (!sleeping && isSleeping) document.body.className = trim(cn.replace(/\s*\bsleeping\b/g, ''));
  }

  function tick() {
    var now = new Date();
    var h = now.getHours(), m = now.getMinutes(), s = now.getSeconds();
    var hour12 = h % 12 === 0 ? 12 : h % 12;
    var hm = pad2(state.config.clock24 ? h : hour12) + ':' + pad2(m);
    $('clockHM').textContent = hm;
    var secEl = $('clockSec');
    if (state.config.showSeconds) secEl.textContent = ':' + pad2(s);
    else secEl.textContent = '';
    $('sleepClock').textContent = hm;

    updateSleep(now);

    var mk = dayKey(now) + ' ' + h + ':' + m;
    if (mk !== lastMinuteKey) {
      var firstRun = lastMinuteKey === '';
      lastMinuteKey = mk;
      if (!firstRun) {
        renderHeader();
        renderAgenda();
      }
      // recarrega a pagina de madrugada (04:00) para liberar memoria do iPad
      if (h === 4 && m === 0 && lastReloadDay !== dayKey(now)) {
        lastReloadDay = dayKey(now);
        if ((' ' + document.body.className + ' ').indexOf(' sleeping ') >= 0) {
          setTimeout(function () { window.location.reload(); }, 2000);
        }
      }
    }
  }

  // ------------------------------------------------------------------
  // Clima
  // ------------------------------------------------------------------
  function weatherInfo(code, isDay) {
    code = Number(code) || 0;
    if (code === 0) return isDay ? { kind: 'sun', label: 'Céu limpo' } : { kind: 'moon', label: 'Céu limpo' };
    if (code === 1) return isDay ? { kind: 'sun', label: 'Predomínio de sol' } : { kind: 'moon', label: 'Poucas nuvens' };
    if (code === 2) return isDay ? { kind: 'partly', label: 'Parcialmente nublado' } : { kind: 'partly-night', label: 'Parcialmente nublado' };
    if (code === 3) return { kind: 'cloudy', label: 'Nublado' };
    if (code === 45 || code === 48) return { kind: 'fog', label: 'Nevoeiro' };
    if (code >= 51 && code <= 57) return { kind: 'drizzle', label: 'Garoa' };
    if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return { kind: 'rain', label: 'Chuva' };
    if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { kind: 'snow', label: 'Neve' };
    if (code >= 95) return { kind: 'storm', label: 'Tempestade' };
    return { kind: 'cloudy', label: 'Nublado' };
  }

  var CLOUD = 'M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z';

  function cloud(transform) {
    return '<g' + (transform ? ' transform="' + transform + '"' : '') + '><path d="' + CLOUD + '" fill="#15253f" stroke="#e2e8f0" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></g>';
  }

  function rays(cx, cy, r1, r2, color) {
    var pts = [[0, -1], [0, 1], [-1, 0], [1, 0], [-0.707, -0.707], [0.707, -0.707], [-0.707, 0.707], [0.707, 0.707]];
    var s = '<g stroke="' + color + '" stroke-width="1.8" stroke-linecap="round">';
    for (var i = 0; i < pts.length; i++) {
      s += '<line x1="' + (cx + pts[i][0] * r1).toFixed(2) + '" y1="' + (cy + pts[i][1] * r1).toFixed(2) + '" x2="' + (cx + pts[i][0] * r2).toFixed(2) + '" y2="' + (cy + pts[i][1] * r2).toFixed(2) + '"/>';
    }
    return s + '</g>';
  }

  function svgIcon(inner) {
    return '<span class="wi"><svg viewBox="0 0 24 24" width="100%" height="100%" fill="none">' + inner + '</svg></span>';
  }

  function iconSvg(kind) {
    var sun = '#ffd166', rain = '#7dd3fc', snow = '#bae6fd', bolt = '#fbbf24', moon = '#fde68a';
    if (kind === 'sun') return svgIcon('<circle cx="12" cy="12" r="4.2" fill="' + sun + '"/>' + rays(12, 12, 7.3, 9.6, sun));
    if (kind === 'moon') return svgIcon('<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" fill="' + moon + '"/>');
    if (kind === 'partly') return svgIcon('<circle cx="8" cy="7.6" r="3.1" fill="' + sun + '"/>' + rays(8, 7.6, 4.9, 6.6, sun) + cloud('translate(3.4,4.6) scale(0.8)'));
    if (kind === 'partly-night') return svgIcon('<g transform="translate(-1.2,-1) scale(0.58)"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" fill="' + moon + '"/></g>' + cloud('translate(3.4,4.6) scale(0.8)'));
    if (kind === 'fog') return svgIcon(cloud('translate(0,-3.6)') + '<g stroke="#cbd5e1" stroke-width="1.8" stroke-linecap="round"><line x1="4" y1="19.2" x2="20" y2="19.2"/><line x1="7" y1="22" x2="17" y2="22"/></g>');
    if (kind === 'drizzle') return svgIcon(cloud('translate(0,-2.6)') + '<g stroke="' + rain + '" stroke-width="1.9" stroke-linecap="round"><line x1="8.5" y1="19.4" x2="8.1" y2="21.6"/><line x1="15.5" y1="19.4" x2="15.1" y2="21.6"/></g>');
    if (kind === 'rain') return svgIcon(cloud('translate(0,-2.6)') + '<g stroke="' + rain + '" stroke-width="1.9" stroke-linecap="round"><line x1="8" y1="19.2" x2="7.3" y2="22.2"/><line x1="12.3" y1="19.2" x2="11.6" y2="22.2"/><line x1="16.6" y1="19.2" x2="15.9" y2="22.2"/></g>');
    if (kind === 'snow') return svgIcon(cloud('translate(0,-2.6)') + '<g fill="' + snow + '"><circle cx="8" cy="20" r="1.15"/><circle cx="12.2" cy="21.6" r="1.15"/><circle cx="16.4" cy="20" r="1.15"/></g>');
    if (kind === 'storm') return svgIcon(cloud('translate(0,-3.2)') + '<polyline points="13 12.2 9.4 17.4 14.3 17.4 10.8 22.6" fill="none" stroke="' + bolt + '" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>');
    return svgIcon(cloud(''));
  }

  function round1(v) {
    var n = parseFloat(v);
    return isFinite(n) ? Math.round(n) : 0;
  }

  // Endereco do Open-Meteo (o mesmo que o servidor antigo usava, so que direto do iPad)
  function weatherUrl(c) {
    return 'https://api.open-meteo.com/v1/forecast?latitude=' + encodeURIComponent(c.lat) +
      '&longitude=' + encodeURIComponent(c.lon) +
      '&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,weather_code,wind_speed_10m' +
      '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max' +
      '&timezone=auto&forecast_days=6&temperature_unit=' + (c.unit === 'f' ? 'fahrenheit' : 'celsius');
  }

  function shapeWeather(raw) {
    if (!raw || !raw.current || !raw.daily) return null;
    var cur = raw.current, dl = raw.daily;
    var dates = dl.time || [], codes = dl.weather_code || [];
    var maxs = dl.temperature_2m_max || [], mins = dl.temperature_2m_min || [];
    var rains = dl.precipitation_probability_max || [];
    var days = [];
    for (var i = 0; i < dates.length && i < 6; i++) {
      days.push({
        date: String(dates[i]),
        code: round1(codes[i]),
        max: round1(maxs[i]),
        min: round1(mins[i]),
        rain: round1(rains[i])
      });
    }
    return {
      ok: true,
      current: {
        temp: round1(cur.temperature_2m),
        feels: round1(cur.apparent_temperature),
        humidity: round1(cur.relative_humidity_2m),
        code: round1(cur.weather_code),
        isDay: round1(cur.is_day),
        wind: round1(cur.wind_speed_10m)
      },
      daily: days
    };
  }

  function refreshWeather() {
    var c = state.config;
    if (typeof c.lat !== 'number' || typeof c.lon !== 'number' || isNaN(c.lat) || isNaN(c.lon)) {
      weatherData = null;
      weatherError = '';
      renderWeather();
      return;
    }
    if (weatherLoading) return;
    weatherLoading = true;
    // 1) direto do Open-Meteo (sem servidor no meio)
    getJSON(weatherUrl(c), function (err, data) {
      var shaped = (!err && data) ? shapeWeather(data) : null;
      if (shaped) {
        weatherLoading = false;
        weatherData = shaped;
        weatherError = '';
        renderWeather();
        return;
      }
      // 2) se o iPad nao conseguir, tenta pelo servidor do painel
      if (!CLOUD_ON) {
        weatherLoading = false;
        weatherError = 'Não foi possível obter o clima agora.';
        renderWeather();
        return;
      }
      getJSON(apiUrl('/api/weather?lat=' + encodeURIComponent(c.lat) + '&lon=' + encodeURIComponent(c.lon) + '&unit=' + encodeURIComponent(c.unit)), function (err2, data2) {
        weatherLoading = false;
        var s2 = (!err2 && data2) ? shapeWeather(data2) : null;
        if (s2) { weatherData = s2; weatherError = ''; }
        else { weatherError = 'Não foi possível obter o clima.'; }
        renderWeather();
      });
    });
  }

  function renderWeather() {
    var c = state.config;
    var cityEl = $('weatherCity');
    var cityTxt = c.city ? (c.city + (c.region && c.region !== c.city ? ', ' + c.region : '')) : '';
    cityEl.textContent = cityTxt;

    var body = $('weatherBody');
    if (typeof c.lat !== 'number' || typeof c.lon !== 'number') {
      body.innerHTML = '<div class="w-empty">Toque no botão de configurações (canto superior direito) e escolha sua cidade para ver a previsão do tempo.</div>';
      return;
    }
    if (!weatherData) {
      body.innerHTML = '<div class="w-empty">' + (weatherError ? esc(weatherError) : 'Carregando previsão...') + '</div>';
      return;
    }
    var d = weatherData, cur = d.current;
    var info = weatherInfo(cur.code, cur.isDay === 1);
    var html = '<div class="w-now">' + iconSvg(info.kind) +
      '<div class="w-temp">' + Math.round(cur.temp) + '<span class="w-deg">°</span></div>' +
      '<div class="w-desc"><div id="wLabel">' + esc(info.label) + '</div>' +
      '<div id="wFeels" class="muted small">Sensação ' + Math.round(cur.feels) + '° · Umidade ' + Math.round(cur.humidity) + '%</div></div></div>';

    var days = d.daily || [];
    if (days.length) {
      html += '<div class="w-days">';
      for (var i = 0; i < days.length && i < 5; i++) {
        var day = days[i];
        var di = weatherInfo(day.code, true);
        var dt = parseDayKey(day.date);
        var nm = i === 0 ? 'Hoje' : WEEKDAYS_SHORT[dt.getDay()];
        html += '<div class="w-day"><div class="wd-name">' + nm + '</div>' +
          '<div class="wd-icon">' + iconSvg(di.kind) + '</div>' +
          '<div class="wd-temps"><span class="wd-max">' + Math.round(day.max) + '°</span><span class="wd-min">' + Math.round(day.min) + '°</span></div></div>';
      }
      html += '</div>';
    }
    body.innerHTML = html;
  }

  // ------------------------------------------------------------------
  // Fotos de fundo
  // ------------------------------------------------------------------
  function showPhoto(i) {
    if (!photos.length) return;
    i = ((i % photos.length) + photos.length) % photos.length;
    var url = photos[i].url;
    var next = photoActive === 0 ? $('bgB') : $('bgA');
    var cur = photoActive === 0 ? $('bgA') : $('bgB');
    var img = new Image();
    img.onload = function () {
      next.style.backgroundImage = 'url("' + url + '")';
      next.className = 'bg-layer on';
      cur.className = 'bg-layer';
    };
    img.src = url;
    photoActive = photoActive === 0 ? 1 : 0;
    photoIdx = i;
  }

  function schedulePhoto() {
    if (photoTimer) { clearTimeout(photoTimer); photoTimer = null; }
    if (photos.length > 1) {
      var secs = Math.max(10, Number(state.config.photoInterval) || 45);
      photoTimer = setTimeout(function () {
        photoTimer = null;
        showPhoto(photoIdx + 1);
        schedulePhoto();
      }, secs * 1000);
    }
  }

  // Galeria (widget): foto aleatoria a cada 15 segundos
  function showGalleryPhoto(i) {
    if (!galleryPhotos.length || !galleryEls) return;
    i = ((i % galleryPhotos.length) + galleryPhotos.length) % galleryPhotos.length;
    var url = galleryPhotos[i].url;
    var next = galleryActive === 0 ? galleryEls[1] : galleryEls[0];
    var cur = galleryActive === 0 ? galleryEls[0] : galleryEls[1];
    var img = new Image();
    img.onload = function () {
      next.style.backgroundImage = 'url("' + url + '")';
      next.className = 'gallery-layer on';
      cur.className = 'gallery-layer';
      var empty = $('galleryEmpty');
      if (empty) empty.className = 'widget-empty hidden';
    };
    img.src = url;
    galleryActive = galleryActive === 0 ? 1 : 0;
    galleryIdx = i;
  }

  function nextGalleryRandom() {
    if (!galleryPhotos.length) return;
    if (galleryPhotos.length === 1) { if (galleryIdx !== 0) showGalleryPhoto(0); return; }
    var i = galleryIdx;
    var tries = 0;
    while (i === galleryIdx && tries < 12) {
      i = Math.floor(Math.random() * galleryPhotos.length);
      tries++;
    }
    if (i === galleryIdx) i = (galleryIdx + 1) % galleryPhotos.length;
    showGalleryPhoto(i);
  }

  function updateGalleryEmpty() {
    var empty = $('galleryEmpty');
    if (!empty) return;
    if (!galleryPhotos.length) {
      empty.innerHTML = 'Nenhuma foto ainda.<br>Toque em <b>+ Fotos do iPad</b> para escolher da sua galeria.';
      empty.className = 'widget-empty';
    } else {
      empty.className = 'widget-empty hidden';
    }
  }

  function loadPhotos() {
    if (!CLOUD_ON) {
      photos = [];
      galleryPhotos = [];
      updateGalleryEmpty();
      return;
    }
    getJSON(apiUrl('/api/photos'), function (err, data) {
      if (err || !data || !data.ok) return;
      if (data.version === photoVersion) return;
      photoVersion = data.version;
      photos = data.items || [];
      galleryPhotos = photos;
      if (!galleryPhotos.length) {
        galleryIdx = -1;
        updateGalleryEmpty();
      } else {
        updateGalleryEmpty();
        nextGalleryRandom();
      }
      if (!photos.length) { photoIdx = -1; return; }
      showPhoto(0);
      schedulePhoto();
    });
  }

  // Reduz a foto no proprio iPad antes de enviar (economiza dados e espaco na nuvem)
  function shrinkImage(file, cb) {
    var objUrl = null;
    try { objUrl = window.URL.createObjectURL(file); } catch (e) { objUrl = null; }
    if (!objUrl) { cb(null, null); return; }
    var img = new Image();
    img.onload = function () {
      var out = null;
      try {
        var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height, max = 1280;
        if (w > max || h > max) {
          var s = max / Math.max(w, h);
          w = Math.round(w * s);
          h = Math.round(h * s);
        }
        var cv = document.createElement('canvas');
        cv.width = w;
        cv.height = h;
        cv.getContext('2d').drawImage(img, 0, 0, w, h);
        var dataUrl = cv.toDataURL('image/jpeg', 0.82);
        var bin = window.atob(dataUrl.split(',')[1]);
        var arr = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
        out = arr.buffer;
      } catch (e) { out = null; }
      try { window.URL.revokeObjectURL(objUrl); } catch (e2) { }
      cb(null, out);
    };
    img.onerror = function () {
      try { window.URL.revokeObjectURL(objUrl); } catch (e) { }
      cb(null, null);
    };
    img.src = objUrl;
  }

  function fileToArrayBuffer(file, cb) {
    var fr = new FileReader();
    fr.onload = function () { cb(null, fr.result); };
    fr.onerror = function () { cb(new Error('falha ao ler')); };
    try { fr.readAsArrayBuffer(file); } catch (e) { cb(e); }
  }

  function uploadOnePhoto(file, cb) {
    if (!/^image\//.test(String(file.type || '')) && !/\.(jpe?g|png|gif|bmp)$/i.test(String(file.name || ''))) {
      cb(new Error('formato')); return;
    }
    if (file.size > 20000000) { cb(new Error('grande')); return; }
    if (!CLOUD_ON) { cb(new Error('sem nuvem')); return; }

    function send(body) {
      var r;
      try { r = new XMLHttpRequest(); } catch (e) { cb(e); return; }
      try {
        r.open('POST', apiUrl('/api/photo-add'), true);
        r.timeout = 60000;
        r.setRequestHeader('Content-Type', 'image/jpeg');
        r.onreadystatechange = function () {
          if (r.readyState !== 4) return;
          if (r.status >= 200 && r.status < 300) cb(null);
          else cb(new Error('servidor'));
        };
        r.ontimeout = function () { cb(new Error('timeout')); };
        r.onerror = function () { cb(new Error('rede')); };
        r.send(body);
      } catch (e2) { cb(e2); }
    }

    shrinkImage(file, function (err, buf) {
      if (buf) { send(buf); return; }
      fileToArrayBuffer(file, function (err2, raw) {
        if (err2) { cb(err2); return; }
        send(raw);
      });
    });
  }

  function handleGalleryFiles(files) {
    if (!files || !files.length) return;
    if (!CLOUD_ON) {
      toast('Para enviar fotos, o painel precisa do servidor na nuvem configurado.');
      return;
    }
    var list = [];
    for (var i = 0; i < files.length; i++) list.push(files[i]);
    var okCount = 0, failCount = 0, idx = 0;
    toast('Enviando foto' + (list.length > 1 ? 's' : '') + ' para o painel...');
    function next() {
      if (idx >= list.length) {
        photoVersion = '';
        loadPhotos();
        if (failCount) toast(okCount + ' foto(s) adicionada(s); ' + failCount + ' falharam.');
        else toast(okCount + ' foto(s) adicionada(s) à galeria.');
        return;
      }
      var f = list[idx++];
      uploadOnePhoto(f, function (err) {
        if (err) failCount++; else okCount++;
        next();
      });
    }
    next();
  }

  // ------------------------------------------------------------------
  // Agenda
  // ------------------------------------------------------------------
  function renderAgenda() {
    var listEl = $('eventList');
    var today = todayKey();
    var tm = new Date();
    tm.setDate(tm.getDate() + 1);
    var tomorrow = dayKey(tm);

    var items = [];
    each(state.events, function (e) { if (e.date >= today) items.push(e); });
    items.sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? -1 : 1;
      var ta = a.time || '00:00', tb = b.time || '00:00';
      return ta < tb ? -1 : (ta > tb ? 1 : 0);
    });

    if (!items.length) {
      listEl.innerHTML = '<div class="empty">Nenhum compromisso próximo.<br>Toque em + para adicionar.</div>';
      return;
    }
    var html = '';
    each(items, function (e) {
      var dt = parseDayKey(e.date);
      var when;
      if (e.date === today) when = 'Hoje';
      else if (e.date === tomorrow) when = 'Amanhã';
      else when = WEEKDAYS_SHORT[dt.getDay()] + ', ' + dt.getDate() + '/' + pad2(dt.getMonth() + 1);
      when += e.time ? ' · ' + e.time : ' · dia todo';
      html += '<div class="ev' + (e.date === today ? ' today' : '') + '">' +
        '<div class="ev-date"><div class="ev-day">' + dt.getDate() + '</div><div class="ev-mon">' + MONTHS_SHORT[dt.getMonth()] + '</div></div>' +
        '<div class="ev-body"><div class="ev-title">' + esc(e.title) + '</div><div class="ev-when">' + esc(when) + '</div></div>' +
        '<button class="ev-del" data-ev="' + esc(e.id) + '" aria-label="Remover compromisso">' + ICON_X + '</button>' +
        '</div>';
    });
    listEl.innerHTML = html;
  }

  function openEventForm() {
    var f = $('eventForm');
    f.className = 'event-form';
    var dv = $('evDate').value;
    if (!dv || !/^\d{4}-\d{2}-\d{2}$/.test(dv) || dv < todayKey()) $('evDate').value = todayKey();
    setTimeout(function () { try { $('evTitle').focus(); } catch (e) { } }, 60);
  }

  function closeEventForm() {
    $('eventForm').className = 'event-form hidden';
    $('evTitle').value = '';
    $('evTime').value = '';
  }

  function addEvent() {
    var title = trim($('evTitle').value);
    var date = $('evDate').value;
    var time = $('evTime').value;
    if (!title) { toast('Digite o nome do compromisso.'); try { $('evTitle').focus(); } catch (e) { } return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date))) { toast('Escolha uma data para o compromisso.'); return; }
    if (!/^\d{2}:\d{2}/.test(String(time))) time = '';
    else time = String(time).slice(0, 5);
    state.events.push({ id: uid(), date: date, time: time, title: title.slice(0, 90) });
    closeEventForm();
    renderAgenda();
    persist();
  }

  // ------------------------------------------------------------------
  // Placar (time azul x time vermelho)
  // ------------------------------------------------------------------
  function renderScore() {
    var s = state.score;
    var nb = $('scoreNameBlue'), nr = $('scoreNameRed');
    var nbTxt = s.blueName || 'Time Azul', nrTxt = s.redName || 'Time Vermelho';
    if (nb) nb.textContent = nbTxt;
    if (nr) nr.textContent = nrTxt;
    var bb = $('scoreBlue'), br = $('scoreRed');
    if (bb) bb.textContent = String(s.blue);
    if (br) br.textContent = String(s.red);
    var mb = $('scoreBlueMinus'), mr = $('scoreRedMinus');
    if (mb) mb.className = 'score-minus' + (s.blue <= 0 ? ' disabled' : '');
    if (mr) mr.className = 'score-minus' + (s.red <= 0 ? ' disabled' : '');
  }

  function scoreAdd(team) {
    var s = state.score;
    if (s[team] >= SCORE_MAX) s[team] = 0;
    else s[team] = Math.max(0, s[team] + 1);
    renderScore();
    persist();
  }

  function scoreSub(team) {
    var s = state.score;
    if (s[team] <= 0) return;
    s[team] = s[team] - 1;
    renderScore();
    persist();
  }

  // ------------------------------------------------------------------
  // Widget de mapa (imagem gerada pelo servidor; toque abre o app Maps)
  // ------------------------------------------------------------------
  function lonToTileX(lon, z) {
    return (lon + 180) / 360 * Math.pow(2, z);
  }

  function latToTileY(lat, z) {
    var r = lat * Math.PI / 180;
    return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * Math.pow(2, z);
  }

  // Monta o mapa com tiles do OpenStreetMap direto no iPad (sem servidor)
  function renderMapWidget() {
    var c = state.config;
    var box = $('mapBox'), link = $('mapWidget'), cityEl = $('mapCity');
    if (!box || !link) return;
    var hasLoc = typeof c.lat === 'number' && typeof c.lon === 'number' && !isNaN(c.lat) && !isNaN(c.lon);
    if (!hasLoc) {
      box.style.backgroundImage = '';
      box.innerHTML = '<div class="widget-empty">Escolha sua cidade nas configurações para ver o mapa.</div>';
      if (cityEl) cityEl.textContent = '';
      link.setAttribute('href', '#');
      lastMapKey = '';
      return;
    }
    var cityTxt = c.city || 'Minha localização';
    var W = box.clientWidth || 900;
    var H = box.clientHeight || 280;
    var key = c.lat + ',' + c.lon + ',' + cityTxt + ',' + W + 'x' + H;
    if (key === lastMapKey) return;
    lastMapKey = key;
    if (cityEl) cityEl.textContent = cityTxt;
    var q = cityTxt + (c.region && c.region !== cityTxt ? ', ' + c.region : '') + (c.country ? ', ' + c.country : '');
    link.setAttribute('href', 'https://maps.apple.com/?ll=' + encodeURIComponent(c.lat + ',' + c.lon) + '&q=' + encodeURIComponent(q));
    link.setAttribute('target', '_blank');

    var z = 13;
    var cx = lonToTileX(c.lon, z);
    var cy = latToTileY(c.lat, z);
    var x0 = Math.floor(cx - W / 512) - 1, x1 = Math.floor(cx + W / 512) + 1;
    var y0 = Math.floor(cy - H / 512) - 1, y1 = Math.floor(cy + H / 512) + 1;
    var max = Math.pow(2, z) - 1;
    var html = '';
    for (var tx = x0; tx <= x1; tx++) {
      var txx = ((tx % (max + 1)) + (max + 1)) % (max + 1);
      for (var ty = y0; ty <= y1; ty++) {
        if (ty < 0 || ty > max) continue;
        var left = Math.round((tx - cx) * 256 + W / 2);
        var top = Math.round((ty - cy) * 256 + H / 2);
        html += '<img class="map-tile" src="https://tile.openstreetmap.org/' + z + '/' + txx + '/' + ty + '.png" style="left:' + left + 'px;top:' + top + 'px" alt="">';
      }
    }
    html += '<div class="map-pin"></div>';
    box.innerHTML = html;
  }

  // ------------------------------------------------------------------
  // Rádio
  // ------------------------------------------------------------------
  function currentStation() {
    return state.stations.length ? state.stations[radioIdx] : null;
  }

  function renderRadio() {
    var st = currentStation();
    $('radioName').textContent = st ? st.name : 'Nenhuma estação configurada';
    var html = '';
    each(state.stations, function (s, i) {
      html += '<button class="chip-station' + (i === radioIdx ? ' active' : '') + '" data-station="' + i + '">' + esc(s.name) + '</button>';
    });
    $('radioStations').innerHTML = html;
    $('radioPlay').style.opacity = state.stations.length ? '1' : '0.4';
  }

  function setRadioStatus(txt) { $('radioStatus').textContent = txt; }

  function clearRadioTimer() {
    if (radioTimer) { clearTimeout(radioTimer); radioTimer = null; }
  }

  function updateRadioIcons() {
    // atencao: em elementos SVG, className e somente leitura; usar setAttribute
    var showPause = radioPlaying || radioConnecting;
    $('icoPlay').setAttribute('class', showPause ? 'hidden' : '');
    $('icoPause').setAttribute('class', showPause ? '' : 'hidden');
    var btn = $('radioPlay');
    if (btn) btn.className = 'play-btn' + (radioConnecting ? ' connecting' : '');
  }

  function radioFail(msg) {
    clearRadioTimer();
    // zera os estados antes do pause para o evento "pause" nao sobrescrever a mensagem de erro
    radioConnecting = false;
    radioPlaying = false;
    updateRadioIcons();
    try { audio.pause(); } catch (e) { }
    setRadioStatus(msg || 'Não foi possível sintonizar');
  }

  function playRadio() {
    var st = currentStation();
    if (!st) { toast('Adicione uma estação de rádio nas configurações.'); return; }
    clearRadioTimer();
    radioPlaying = false;
    radioConnecting = true;
    radioTriedProxy = false;
    updateRadioIcons();
    setRadioStatus('Conectando...');
    var vol = Number(state.config.radioVolume);
    if (!isNaN(vol)) { try { audio.volume = Math.max(0, Math.min(1, vol)); } catch (e) { } }
    // Toca direto do servidor da radio (HTTPS); se o iPad nao conseguir, tenta pelo proxy do painel.
    startStream(st, false);
  }

  function tryProxyStream(st) {
    if (!CLOUD_ON || radioTriedProxy) return;
    radioTriedProxy = true;
    radioConnecting = true;
    setRadioStatus('Tentando pelo servidor...');
    startStream(st, true);
  }

  function startStream(st, useProxy) {
    clearRadioTimer();
    var startedUrl = st.url;
    var startedProxy = useProxy;
    audio.setAttribute('data-src', st.url);
    audio.setAttribute('data-proxy', useProxy ? '1' : '0');
    if (useProxy) {
      audio.src = apiUrl('/api/stream?u=' + encodeURIComponent(st.url) + '&t=' + Date.now());
    } else {
      audio.src = st.url;
    }
    radioTimer = setTimeout(function () {
      radioTimer = null;
      if (radioConnecting && audio.getAttribute('data-src') === startedUrl && !radioPlaying) {
        if (!startedProxy && CLOUD_ON && !radioTriedProxy) { tryProxyStream(st); return; }
        radioFail('Não foi possível sintonizar');
        toast('A rádio "' + st.name + '" não respondeu. Confira o link nas configurações.');
      }
    }, RADIO_TIMEOUT);
    try {
      var p = audio.play();
      if (p && typeof p['catch'] === 'function') {
        p['catch'](function () {
          // so mostra "toque em play" se ainda estiver tentando conectar (ex.: bloqueio de autoplay);
          // se ja houve erro/timeout, a mensagem de falha ja foi definida
          if (!radioConnecting || audio.getAttribute('data-src') !== startedUrl) return;
          clearRadioTimer();
          radioConnecting = false;
          radioPlaying = false;
          updateRadioIcons();
          setRadioStatus('Toque em play para ouvir');
        });
      }
    } catch (e) {
      radioFail('Não foi possível tocar');
    }
  }

  function stopRadio() {
    clearRadioTimer();
    try { audio.pause(); } catch (e) { }
    radioPlaying = false;
    radioConnecting = false;
    updateRadioIcons();
    setRadioStatus('Parada');
  }

  // ------------------------------------------------------------------
  // Configurações
  // ------------------------------------------------------------------
  function stationRowHtml(st, idx) {
    return '<div class="station-row" data-idx="' + idx + '">' +
      '<input type="text" class="st-name" placeholder="Nome" value="' + esc(st.name) + '" maxlength="40">' +
      '<input type="text" class="st-url" placeholder="https://..." value="' + esc(st.url) + '" maxlength="300">' +
      '<button class="icon-btn" data-remove="' + idx + '" aria-label="Remover estação">' + ICON_X + '</button></div>';
  }

  function renderStationsEditor() {
    var html = '';
    each(editStations, function (st, i) { html += stationRowHtml(st, i); });
    $('stationsEditor').innerHTML = html;
  }

  function updateCityChosen() {
    var el = $('cityChosen');
    if (pendingCity) {
      var sub = [];
      if (pendingCity.region && pendingCity.region !== pendingCity.name) sub.push(pendingCity.region);
      if (pendingCity.country) sub.push(pendingCity.country);
      el.textContent = 'Cidade selecionada: ' + pendingCity.name + (sub.length ? ' — ' + sub.join(', ') : '');
    } else if (typeof state.config.lat === 'number') {
      var s = [];
      if (state.config.region && state.config.region !== state.config.city) s.push(state.config.region);
      if (state.config.country) s.push(state.config.country);
      el.textContent = 'Cidade atual: ' + state.config.city + (s.length ? ' — ' + s.join(', ') : '');
    } else {
      el.textContent = 'Nenhuma cidade escolhida ainda.';
    }
  }

  function updatePhotoIntervalLabel() {
    $('photoIntervalLabel').textContent = $('setPhotoInterval').value + 's';
  }

  function openSettings(isWelcome) {
    var c = state.config;
    settingsOpen = true;
    pendingCity = null;
    citySearchResults = [];

    $('setName').value = c.name || '';
    $('setCityQuery').value = c.city || '';
    $('setClock24').checked = !!c.clock24;
    $('setSeconds').checked = !!c.showSeconds;
    $('setUnit').value = c.unit === 'f' ? 'f' : 'c';
    $('setNightMode').checked = !!c.nightMode;
    $('setNightStart').value = c.nightStart || '23:00';
    $('setNightEnd').value = c.nightEnd || '07:00';
    $('setPhotoInterval').value = c.photoInterval || 45;
    updatePhotoIntervalLabel();
    $('setBlueName').value = state.score.blueName || 'Time Azul';
    $('setRedName').value = state.score.redName || 'Time Vermelho';
    $('cityResults').innerHTML = '';
    updateCityChosen();
    $('welcome').className = isWelcome ? 'welcome' : 'welcome hidden';

    editStations = [];
    each(state.stations, function (s) { editStations.push({ id: s.id, name: s.name, url: s.url }); });
    renderStationsEditor();

    $('modal').className = 'modal';
    var sheet = document.querySelector('.sheet');
    if (sheet) sheet.scrollTop = 0;
  }

  function closeSettings() {
    settingsOpen = false;
    pendingCity = null;
    $('modal').className = 'modal hidden';
  }

  function shapeGeo(raw) {
    var out = [], res = (raw && raw.results) || [];
    for (var i = 0; i < res.length; i++) {
      var r = res[i];
      if (!r) continue;
      out.push({
        name: r.name || '',
        region: r.admin1 || '',
        country: r.country || '',
        lat: r.latitude,
        lon: r.longitude
      });
    }
    return out;
  }

  function showCityResults(res) {
    citySearchResults = res;
    if (!res.length) {
      $('cityResults').innerHTML = '<div class="hint">Nenhuma cidade encontrada. Tente incluir o estado ou o país.</div>';
      return;
    }
    var html = '';
    each(res, function (r, i) {
      var sub = [];
      if (r.region && r.region !== r.name) sub.push(r.region);
      if (r.country) sub.push(r.country);
      html += '<button data-city="' + i + '">' + esc(r.name) + (sub.length ? ' <span class="muted small">– ' + esc(sub.join(', ')) + '</span>' : '') + '</button>';
    });
    $('cityResults').innerHTML = html;
  }

  function searchCity() {
    var q = trim($('setCityQuery').value);
    if (q.length < 2) { toast('Digite o nome da cidade.'); return; }
    $('cityResults').innerHTML = '<div class="hint">Buscando...</div>';
    citySearchResults = [];
    var direct = 'https://geocoding-api.open-meteo.com/v1/search?name=' + encodeURIComponent(q) + '&count=6&language=pt&format=json';
    getJSON(direct, function (err, data) {
      var res = (!err && data) ? shapeGeo(data) : null;
      if (res) { showCityResults(res); return; }
      if (!CLOUD_ON) { $('cityResults').innerHTML = '<div class="hint">Não foi possível buscar agora.</div>'; return; }
      getJSON(apiUrl('/api/geocode?q=' + encodeURIComponent(q)), function (err2, data2) {
        var res2 = (!err2 && data2) ? shapeGeo(data2) : null;
        if (!res2) { $('cityResults').innerHTML = '<div class="hint">Não foi possível buscar agora.</div>'; return; }
        showCityResults(res2);
      });
    });
  }

  function saveSettings() {
    var cfg = state.config;
    cfg.name = trim($('setName').value).slice(0, 24);
    cfg.clock24 = !!$('setClock24').checked;
    cfg.showSeconds = !!$('setSeconds').checked;
    cfg.unit = $('setUnit').value === 'f' ? 'f' : 'c';
    cfg.nightMode = !!$('setNightMode').checked;
    var ns = String($('setNightStart').value || ''), ne = String($('setNightEnd').value || '');
    if (/^\d{2}:\d{2}/.test(ns)) cfg.nightStart = ns.slice(0, 5);
    if (/^\d{2}:\d{2}/.test(ne)) cfg.nightEnd = ne.slice(0, 5);
    var pi = parseInt($('setPhotoInterval').value, 10);
    cfg.photoInterval = (pi >= 10 && pi <= 300) ? pi : 45;

    state.score.blueName = trim($('setBlueName').value).slice(0, 16) || 'Time Azul';
    state.score.redName = trim($('setRedName').value).slice(0, 16) || 'Time Vermelho';

    if (pendingCity) {
      cfg.city = pendingCity.name;
      cfg.region = pendingCity.region || '';
      cfg.country = pendingCity.country || '';
      cfg.lat = Number(pendingCity.lat);
      cfg.lon = Number(pendingCity.lon);
    }

    var stations = [];
    each(editStations, function (st) {
      var name = trim(st.name), url = trim(st.url);
      if (url) stations.push({ id: st.id || uid(), name: name || 'Rádio', url: url });
    });
    var stationsChanged = JSON.stringify(stations) !== JSON.stringify(state.stations);
    state.stations = stations;
    if (radioIdx >= stations.length) radioIdx = 0;
    if (stationsChanged) {
      stopRadio();
      try { audio.removeAttribute('src'); audio.removeAttribute('data-src'); audio.load(); } catch (e) { }
    }

    closeSettings();
    renderHeader();
    renderWeather();
    renderRadio();
    renderScore();
    renderMapWidget();
    updateSleep(new Date());
    schedulePhoto();
    loadPhotos();
    refreshWeather();
    persist();
    toast('Configurações salvas.');
  }

  // ------------------------------------------------------------------
  // Eventos de interface
  // ------------------------------------------------------------------
  function bindEvents() {
    audio = $('radio');

    if (IS_IOS) {
      // no iOS o volume de <audio> e controlado pelos botoes fisicos do iPad
      var volBox = document.querySelector('.volume');
      if (volBox && volBox.parentNode) volBox.parentNode.removeChild(volBox);
    }

    on($('btnSettings'), 'click', function () { openSettings(false); });
    on($('btnCloseSettings'), 'click', closeSettings);
    on($('btnCancelSettings'), 'click', closeSettings);
    on($('modalBack'), 'click', closeSettings);
    on($('btnSaveSettings'), 'click', saveSettings);

    // cidade
    on($('btnCitySearch'), 'click', searchCity);
    on($('setCityQuery'), 'keydown', function (e) {
      if (e.keyCode === 13) { e.preventDefault(); searchCity(); }
    });
    on($('cityResults'), 'click', function (e) {
      var el = e.target;
      while (el && el !== $('cityResults')) {
        if (el.getAttribute && el.getAttribute('data-city') !== null) break;
        el = el.parentNode;
      }
      if (!el || el === $('cityResults')) return;
      var i = parseInt(el.getAttribute('data-city'), 10);
      if (isNaN(i) || !citySearchResults[i]) return;
      var r = citySearchResults[i];
      pendingCity = { name: r.name, region: r.region || '', country: r.country || '', lat: r.lat, lon: r.lon };
      $('setCityQuery').value = r.name;
      $('cityResults').innerHTML = '';
      updateCityChosen();
    });

    // estações no modal
    on($('setPhotoInterval'), 'input', updatePhotoIntervalLabel);
    on($('setPhotoInterval'), 'change', updatePhotoIntervalLabel);
    on($('btnAddStation'), 'click', function () {
      editStations.push({ id: uid(), name: '', url: '' });
      renderStationsEditor();
      var rows = $('stationsEditor').querySelectorAll('.st-name');
      if (rows.length) { try { rows[rows.length - 1].focus(); } catch (e) { } }
    });
    on($('stationsEditor'), 'input', function (e) {
      var t = e.target;
      if (!t || !t.className) return;
      var row = closestByClass(t, 'station-row');
      if (!row) return;
      var idx = parseInt(row.getAttribute('data-idx'), 10);
      if (isNaN(idx) || !editStations[idx]) return;
      if ((' ' + t.className + ' ').indexOf(' st-name ') >= 0) editStations[idx].name = t.value;
      else if ((' ' + t.className + ' ').indexOf(' st-url ') >= 0) editStations[idx].url = t.value;
    });
    on($('stationsEditor'), 'click', function (e) {
      var btn = closestByClass(e.target, 'icon-btn');
      if (!btn) return;
      var row = closestByClass(btn, 'station-row');
      if (!row) return;
      var idx = parseInt(row.getAttribute('data-idx'), 10);
      if (isNaN(idx)) return;
      editStations.splice(idx, 1);
      renderStationsEditor();
    });

    // agenda
    on($('btnNewEvent'), 'click', function () {
      var f = $('eventForm');
      if ((' ' + f.className + ' ').indexOf(' hidden ') >= 0) openEventForm();
      else closeEventForm();
    });
    on($('btnAddEvent'), 'click', addEvent);
    on($('evTitle'), 'keydown', function (e) { if (e.keyCode === 13) { e.preventDefault(); addEvent(); } });
    on($('eventList'), 'click', function (e) {
      var btn = closestByClass(e.target, 'ev-del');
      if (!btn) return;
      var id = btn.getAttribute('data-ev');
      var i = indexOfId(state.events, id);
      if (i >= 0) {
        state.events.splice(i, 1);
        renderAgenda();
        persist();
      }
    });

    // placar
    on($('scoreBlue'), 'click', function () { scoreAdd('blue'); });
    on($('scoreRed'), 'click', function () { scoreAdd('red'); });
    on($('scoreBlueMinus'), 'click', function () { scoreSub('blue'); });
    on($('scoreRedMinus'), 'click', function () { scoreSub('red'); });

    // galeria: adicionar fotos do iPad (o proprio input file cobre o botao, assim o toque abre a galeria no iOS)
    on($('galleryFile'), 'change', function (e) {
      var input = e.target;
      if (input && input.files && input.files.length) {
        handleGalleryFiles(input.files);
        try { input.value = ''; } catch (e2) { }
      }
    });

    // rádio
    on($('radioPlay'), 'click', function () {
      if (radioPlaying || radioConnecting) stopRadio();
      else playRadio();
    });
    on($('radioStations'), 'click', function (e) {
      var chip = closestByClass(e.target, 'chip-station');
      if (!chip) return;
      var i = parseInt(chip.getAttribute('data-station'), 10);
      if (isNaN(i) || !state.stations[i]) return;
      if (i === radioIdx) {
        if (!radioPlaying && !radioConnecting) playRadio();
        return;
      }
      radioIdx = i;
      renderRadio();
      audio.setAttribute('data-src', '');
      playRadio();
    });
    on($('radioVol'), 'input', function () {
      var v = parseInt($('radioVol').value, 10);
      if (isNaN(v)) return;
      try { audio.volume = Math.max(0, Math.min(1, v / 100)); } catch (e) { }
    });
    on($('radioVol'), 'change', function () {
      var v = parseInt($('radioVol').value, 10);
      if (isNaN(v)) return;
      state.config.radioVolume = Math.max(0, Math.min(1, v / 100));
      persist();
    });
    on(audio, 'playing', function () {
      clearRadioTimer();
      radioConnecting = false;
      radioPlaying = true;
      updateRadioIcons();
      setRadioStatus('Tocando');
    });
    on(audio, 'pause', function () {
      // ao trocar de estacao ou apos um erro o proprio audio dispara pause; nao sobrescrever o status
      if (radioConnecting) return;
      var wasPlaying = radioPlaying;
      radioPlaying = false;
      updateRadioIcons();
      if (wasPlaying) setRadioStatus('Parada');
    });
    on(audio, 'waiting', function () { if (radioConnecting) setRadioStatus('Conectando...'); });
    on(audio, 'stalled', function () { if (radioConnecting) setRadioStatus('Conectando...'); });
    on(audio, 'error', function () {
      if (!(radioConnecting || radioPlaying)) return;
      var st = currentStation();
      if (st && audio.getAttribute('data-proxy') !== '1' && CLOUD_ON && !radioTriedProxy) {
        tryProxyStream(st);
        return;
      }
      radioFail('Não foi possível sintonizar');
      toast('Não foi possível sintonizar esta rádio. Confira o link nas configurações.');
    });

    // modo noturno: toque na tela apaga por 1 minuto
    on($('sleep'), 'click', function () {
      wakeUntil = Date.now() + 60 * 1000;
      updateSleep(new Date());
    });

    // evita zoom por duplo toque no iOS
    on(document, 'dblclick', function (e) { e.preventDefault(); });

    // ao girar o iPad / mudar o tamanho da janela, remonta o mapa no novo tamanho
    var resizeTimer = null;
    on(window, 'resize', function () {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () { resizeTimer = null; renderMapWidget(); }, 350);
    });
  }

  function renderAll() {
    renderHeader();
    renderWeather();
    renderRadio();
    renderAgenda();
    renderScore();
    renderMapWidget();
    updateSleep(new Date());
    tick();
  }

  function afterStateReady() {
    if (started) return;
    started = true;
    galleryEls = [$('galA'), $('galB')];
    updateGalleryEmpty();
    refreshWeather();
    loadPhotos();
    setInterval(nextGalleryRandom, GALLERY_INTERVAL);
    setInterval(refreshWeather, 10 * 60 * 1000);
    setInterval(function () { if (!settingsOpen) loadPhotos(); }, 3 * 60 * 1000);
  }

  function maybeOpenFromHash() {
    if (String(window.location.hash || '').toLowerCase() === '#config' && !settingsOpen) openSettings(false);
  }

  function init() {
    bindEvents();
    loadLocalState();
    if (!IS_IOS) {
      var v = Math.round((Number(state.config.radioVolume) || 0.6) * 100);
      $('radioVol').value = v;
    }
    renderAll();
    setInterval(tick, 500);

    // sem servidor na nuvem configurado: funciona só com o que está salvo neste aparelho
    if (!CLOUD_ON) {
      afterStateReady();
      if (!trim(state.config.city) && typeof state.config.lat !== 'number') openSettings(true);
      else maybeOpenFromHash();
      return;
    }

    // sincroniza com o servidor na nuvem (estado compartilhado entre iPad e PC)
    getJSON(apiUrl('/api/state'), function (err, data) {
      if (err) {
        setOnline(false);
        afterStateReady();
        if (!trim(state.config.city) && typeof state.config.lat !== 'number') openSettings(true);
        else maybeOpenFromHash();
        return;
      }
      var hasServerState = data && typeof data === 'object' && !isArray(data) &&
        (data.config || data.events || data.stations || data.score);
      if (hasServerState) {
        var serverState = mergeState(data);
        var localTime = typeof state.updatedAt === 'number' ? state.updatedAt : 0;
        if (serverState.updatedAt >= localTime) {
          state = serverState;
          saveLocal();
          renderAll();
        } else {
          persist();
        }
        if (started) { refreshWeather(); loadPhotos(); } else afterStateReady();
        maybeOpenFromHash();
      } else {
        // primeira execução: salva o estado inicial e abre as configurações
        persist();
        afterStateReady();
        openSettings(true);
      }
    });
  }

  if (document.readyState === 'loading') on(document, 'DOMContentLoaded', init);
  else init();
})();
