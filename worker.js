// Painel iPad - backend na nuvem (Cloudflare Worker + KV, plano gratuito)
//
// Rotas:
//   GET  /api/ping                 -> verifica se esta no ar
//   GET  /api/state                -> estado do painel (placar, agenda, configuracoes)
//   POST /api/state                -> salva o estado
//   GET  /api/photos               -> lista as fotos da galeria/fundo
//   POST /api/photo-add            -> envia uma foto (corpo = bytes da imagem)
//   GET  /api/photo/<id>           -> devolve a foto
//   GET  /api/weather?lat&lon&unit -> repassa o Open-Meteo (reserva se o iPad nao conseguir direto)
//   GET  /api/geocode?q=           -> repassa a busca de cidades do Open-Meteo
//   GET  /api/stream?u=<url>       -> repassa o audio da radio (reserva se o iPad nao conseguir direto)
//
// Precisa de um namespace KV chamado PAINEL (binding PAINEL).

var CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400'
};

function json(obj, status) {
  var h = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
  for (var k in CORS) h[k] = CORS[k];
  return new Response(JSON.stringify(obj), { status: status || 200, headers: h });
}

function text(body, status, ct) {
  var h = { 'Content-Type': ct || 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' };
  for (var k in CORS) h[k] = CORS[k];
  return new Response(body, { status: status || 200, headers: h });
}

function randomId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

function getOrigin(url) {
  return url.protocol + '//' + url.host;
}

addEventListener('fetch', function (event) {
  event.respondWith(handleRequest(event.request, event));
});

function handleRequest(request, event) {
  try {
    return Promise.resolve(route(request, event));
  } catch (e) {
    return Promise.resolve(json({ ok: false, error: 'erro interno' }, 500));
  }
}

function route(request, event) {
  var kv = (typeof PAINEL !== 'undefined') ? PAINEL : null;
  var url = new URL(request.url);
  var path = url.pathname;

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS });
  }

  if (path === '/api/ping') {
    return json({ ok: true, app: 'painel-ipad', cloud: true });
  }

  if (path === '/api/state') {
    if (request.method === 'POST') {
      return request.text().then(function (body) {
        if (body.length > 200000) return json({ ok: false, error: 'estado grande demais' }, 413);
        return kv.put('state', body).then(function () { return json({ ok: true }); });
      });
    }
    return kv.get('state').then(function (v) {
      if (!v) return json({});
      return text(v, 200, 'application/json; charset=utf-8');
    });
  }

  if (path === '/api/photos') {
    return kv.list({ prefix: 'photo:' }).then(function (list) {
      var items = [];
      var last = 0;
      (list.keys || []).forEach(function (k) {
        var id = k.name.slice('photo:'.length);
        var at = (k.metadata && k.metadata.at) || 0;
        if (at > last) last = at;
        items.push({ id: id, at: at, url: getOrigin(url) + '/api/photo/' + id });
      });
      items.sort(function (a, b) { return a.at - b.at; });
      return json({ ok: true, version: items.length + '-' + last, items: items });
    });
  }

  if (path === '/api/photo-add' && request.method === 'POST') {
    var ct = (request.headers.get('content-type') || 'image/jpeg').split(';')[0].trim().toLowerCase();
    if (ct.indexOf('image/') !== 0) return json({ ok: false, error: 'envie uma imagem' }, 415);
    return request.arrayBuffer().then(function (buf) {
      if (!buf || buf.byteLength < 100) return json({ ok: false, error: 'imagem vazia' }, 400);
      if (buf.byteLength > 8 * 1024 * 1024) return json({ ok: false, error: 'foto grande demais' }, 413);
      var id = randomId();
      return kv.put('photo:' + id, buf, { metadata: { type: ct, at: Date.now() } }).then(function () {
        return json({ ok: true, id: id });
      });
    });
  }

  if (path.indexOf('/api/photo/') === 0) {
    var pid = path.slice('/api/photo/'.length);
    if (!/^[a-z0-9]+$/i.test(pid)) return text('foto invalida', 400);
    return kv.getWithMetadata('photo:' + pid, { type: 'arrayBuffer' }).then(function (r) {
      if (!r || !r.value) return text('foto nao encontrada', 404);
      var h = {
        'Content-Type': (r.metadata && r.metadata.type) || 'image/jpeg',
        'Cache-Control': 'public, max-age=86400, immutable'
      };
      for (var k in CORS) h[k] = CORS[k];
      return new Response(r.value, { status: 200, headers: h });
    });
  }

  if (path === '/api/weather') {
    var lat = parseFloat(url.searchParams.get('lat'));
    var lon = parseFloat(url.searchParams.get('lon'));
    var unit = url.searchParams.get('unit') === 'f' ? 'fahrenheit' : 'celsius';
    if (!isFinite(lat) || !isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      return json({ ok: false, error: 'localizacao invalida' });
    }
    var wurl = 'https://api.open-meteo.com/v1/forecast?latitude=' + lat + '&longitude=' + lon +
      '&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,weather_code,wind_speed_10m' +
      '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max' +
      '&timezone=auto&forecast_days=6&temperature_unit=' + unit;
    return fetch(wurl).then(function (r) { return r.text(); }).then(function (t) {
      return text(t, 200, 'application/json; charset=utf-8');
    });
  }

  if (path === '/api/geocode') {
    var q = (url.searchParams.get('q') || '').trim();
    if (q.length < 2) return json({ ok: true, results: [] });
    var gurl = 'https://geocoding-api.open-meteo.com/v1/search?name=' + encodeURIComponent(q) + '&count=6&language=pt&format=json';
    return fetch(gurl).then(function (r) { return r.text(); }).then(function (t) {
      return text(t, 200, 'application/json; charset=utf-8');
    });
  }

  if (path === '/api/stream') {
    return proxyStream(url.searchParams.get('u') || '');
  }

  return text('nao encontrado', 404);
}

function proxyStream(target) {
  target = String(target || '').trim();
  if (!/^https?:\/\//i.test(target)) return text('endereco invalido', 400);
  return fetch(target, {
    headers: { 'Accept': '*/*', 'Icy-MetaData': '0', 'User-Agent': 'PainelIpad/1.2' },
    redirect: 'follow'
  }).then(function (r) {
    var ct = (r.headers.get('content-type') || '').toLowerCase();
    var isPlaylist = ct.indexOf('text') >= 0 || ct.indexOf('mpegurl') >= 0 || /\.(m3u|pls)(\?|$)/i.test(target);
    if (isPlaylist) {
      return r.text().then(function (body) {
        var next = extractStream(body, /\.pls(\?|$)/i.test(target) || body.toLowerCase().indexOf('[playlist]') >= 0);
        if (!next) return text('playlist sem stream valido', 502);
        return fetch(next, {
          headers: { 'Accept': '*/*', 'Icy-MetaData': '0', 'User-Agent': 'PainelIpad/1.2' },
          redirect: 'follow'
        }).then(function (r2) { return streamResponse(r2, next); });
      });
    }
    return streamResponse(r, target);
  }).catch(function (e) {
    return text('nao foi possivel abrir o stream', 502);
  });
}

function streamResponse(r, target) {
  if (!r.ok || !r.body) return text('stream indisponivel (' + r.status + ')', 502);
  var ct = (r.headers.get('content-type') || '').toLowerCase();
  if (ct.indexOf('text') >= 0 || ct.indexOf('html') >= 0) return text('endereco nao e um stream de audio', 502);
  if (ct.indexOf('audio/') < 0) ct = 'audio/mpeg';
  var h = {
    'Content-Type': ct,
    'Cache-Control': 'no-cache, no-store, must-revalidate',
    'Pragma': 'no-cache'
  };
  for (var k in CORS) h[k] = CORS[k];
  return new Response(r.body, { status: 200, headers: h });
}

function extractStream(body, pls) {
  if (!body) return null;
  var lines = body.replace(/\r/g, '').split('\n');
  for (var i = 0; i < lines.length; i++) {
    var line = lines[i].replace(/^\s+|\s+$/g, '');
    if (!line || line.charAt(0) === '#') continue;
    if (pls) {
      if (/^File/i.test(line)) {
        var eq = line.indexOf('=');
        if (eq > 0) {
          var v = line.slice(eq + 1).replace(/^\s+|\s+$/g, '');
          if (/^https?:\/\//i.test(v)) return v;
        }
      }
    } else if (/^https?:\/\//i.test(line)) {
      return line;
    }
  }
  return null;
}
