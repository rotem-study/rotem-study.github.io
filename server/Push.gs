// התראות לאפליקציה המותקנת (Web Push). התוכן מוצפן כאן ונפתח רק במכשיר (RFC 8291), כך ש-Apple ו-Google מעבירות אותו בלי לקרוא.
// ל-Apps Script אין ECDH, ECDSA ו-AES, ולכן הם כתובים כאן. הבדיקות משוות אותם לספריית ההצפנה של node.
var Push = (function () {
  var B = BigInt, hex = function (h) { return B('0x' + h); }, O = B(0), I = B(1), T = B(2), TH = B(3), W = B(8);
  var p = hex('ffffffff00000001000000000000000000000000ffffffffffffffffffffffff'), n = hex('ffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551');
  var G = [hex('6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296'), hex('4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5')], b = hex('5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604b');
  var mod = function (a, m) { var r = a % m; return r < O ? r + m : r; };
  var inv = function (a, m) { var r = mod(a, m), s = m, x = I, y = O, q, t; while (r > I) { q = s / r; t = s - q * r; s = r; r = t; t = y - q * x; y = x; x = t; } return mod(x, m); };
  // נקודות ב-Jacobian: [x, y, z]
  function dbl(P) { var x = P[0], y = P[1], z = P[2]; if (z === O) return P; var d = mod(z * z, p), g = mod(y * y, p), e = mod(x * g, p), a = mod(TH * (x - d) * (x + d), p), X = mod(a * a - W * e, p); return [X, mod(a * (B(4) * e - X) - W * g * g, p), mod((y + z) * (y + z) - g - d, p)]; }
  function add(P, Q) {
    if (P[2] === O) return Q; if (Q[2] === O) return P;
    var a = mod(P[2] * P[2], p), c = mod(Q[2] * Q[2], p), u = mod(P[0] * c, p), v = mod(Q[0] * a, p), s = mod(P[1] * Q[2] * c, p), t = mod(Q[1] * P[2] * a, p), h = mod(v - u, p), r = mod(t - s, p);
    if (h === O) return r === O ? dbl(P) : [I, I, O];
    var hh = mod(h * h, p), hc = mod(h * hh, p), w = mod(u * hh, p), X = mod(r * r - hc - T * w, p);
    return [X, mod(r * (w - X) - s * hc, p), mod(h * P[2] * Q[2], p)];
  }
  function mul(k, A) { var R = [I, I, O], Q = [A[0], A[1], I], s = k.toString(2), i; for (i = 0; i < s.length; i++) { R = dbl(R); if (s[i] === '1') R = add(R, Q); } var z = inv(R[2], p), z2 = mod(z * z, p); return [mod(R[0] * z2, p), mod(R[1] * z2 * z, p)]; }
  var b32 = function (x) { var h = ('0'.repeat(64) + x.toString(16)).slice(-64), o = []; for (var i = 0; i < 64; i += 2) o.push(parseInt(h.substr(i, 2), 16)); return o; };
  var num = function (a) { return hex(a.map(function (x) { return ('0' + x.toString(16)).slice(-2); }).join('')); };
  var raw = function (A) { return [4].concat(b32(A[0]), b32(A[1])); };
  function point(a) { if (a.length !== 65 || a[0] !== 4) throw new Error('נקודה לא תקינה'); var x = num(a.slice(1, 33)), y = num(a.slice(33)); if (x >= p || y >= p || mod(y * y - (x * x * x - TH * x + b), p) !== O) throw new Error('נקודה לא על העקומה'); return [x, y]; }
  var un = function (a) { return a.map(function (x) { return x & 255; }); }, sg = function (a) { return a.map(function (x) { return x > 127 ? x - 256 : x; }); };
  var str = function (s) { return un(Utilities.newBlob(s).getBytes()); };
  var enc = function (a) { return Utilities.base64EncodeWebSafe(sg(a)).replace(/=+$/, ''); }, dec = function (s) { s = String(s).replace(/=+$/, ''); while (s.length % 4) s += '='; return un(Utilities.base64DecodeWebSafe(s)); };
  var hmac = function (key, msg) { return un(Utilities.computeHmacSha256Signature(sg(msg), sg(key))); };
  var scalar = function (h) { return mod(hex(h), n - I) + I; };

  // AES-128-GCM
  var S = (function () { var s = [], q = 1, r = 1, x; do { q = q ^ (q << 1 & 255) ^ (q & 128 ? 27 : 0); r ^= r << 1; r ^= r << 2; r ^= r << 4; r &= 255; if (r & 128) r ^= 9; x = r ^ (r << 1 | r >> 7) ^ (r << 2 | r >> 6) ^ (r << 3 | r >> 5) ^ (r << 4 | r >> 4); s[q] = (x ^ 99) & 255; } while (q !== 1); s[0] = 99; return s; })();
  var xt = function (a) { return (a << 1 & 255) ^ (a & 128 ? 27 : 0); };
  function expand(k) { var w = k.slice(), rc = 1; for (var i = 16; i < 176; i += 4) { var t = w.slice(i - 4, i); if (i % 16 === 0) { t = [S[t[1]] ^ rc, S[t[2]], S[t[3]], S[t[0]]]; rc = xt(rc); } for (var j = 0; j < 4; j++) w[i + j] = w[i - 16 + j] ^ t[j]; } return w; }
  function block(w, x) {
    var s = x.map(function (v, i) { return v ^ w[i]; });
    for (var r = 1; r <= 10; r++) {
      var t = []; for (var i = 0; i < 16; i++) t[i] = S[s[(i + 4 * (i % 4)) % 16]];
      if (r < 10) for (var c = 0; c < 16; c += 4) { var a = t.slice(c, c + 4), e = a[0] ^ a[1] ^ a[2] ^ a[3]; for (var j = 0; j < 4; j++) t[c + j] = a[j] ^ e ^ xt(a[j] ^ a[(j + 1) % 4]); }
      s = t.map(function (v, i) { return v ^ w[r * 16 + i]; });
    }
    return s;
  }
  var R = hex('e1' + '0'.repeat(30)), HI = hex('8' + '0'.repeat(31));
  function gmul(x, y) { var z = O, v = y, m = HI; while (m > O) { if (x & m) z ^= v; v = v & I ? (v >> I) ^ R : v >> I; m >>= I; } return z; }
  function gcm(key, iv, data) {
    var w = expand(key), H = num(block(w, Array(16).fill(0))), out = [], y = O, i, ctr = function (c) { return block(w, iv.concat([c >>> 24, c >>> 16 & 255, c >>> 8 & 255, c & 255])); };
    for (i = 0; i < data.length; i += 16) { var ks = ctr(2 + i / 16), part = data.slice(i, i + 16).map(function (v, j) { return v ^ ks[j]; }); out = out.concat(part); y = gmul(y ^ num(part.concat(Array(16 - part.length).fill(0))), H); }
    y = gmul(y ^ B(data.length * 8), H);
    var tag = y ^ num(ctr(1)); return out.concat(b32(tag).slice(16));
  }

  // sub = {p: המפתח הציבורי של המכשיר, a: הסוד המשותף}. eph ו-salt מגיעים מבחוץ
  function seal(sub, text, eph, salt) {
    var ua = dec(sub.p), d = scalar(eph), as = raw(mul(d, G)), dh = b32(mul(d, point(ua))[0]);
    var ikm = hmac(hmac(dec(sub.a), dh), str('WebPush: info\0').concat(ua, as, [1])), prk = hmac(salt, ikm);
    var cek = hmac(prk, str('Content-Encoding: aes128gcm\0').concat([1])).slice(0, 16), iv = hmac(prk, str('Content-Encoding: nonce\0').concat([1])).slice(0, 12);
    return salt.concat([0, 0, 16, 0, 65], as, gcm(cek, iv, str(text).concat([2])));
  }
  function jwt(key, aud, exp, sub, k) {
    var msg = enc(str(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))) + '.' + enc(str(JSON.stringify({ aud: aud, exp: exp, sub: sub }))), e = num(un(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, msg, Utilities.Charset.UTF_8)));
    var kk = scalar(k), r = mod(mul(kk, G)[0], n), s = mod(inv(kk, n) * (e + r * hex(key.d)), n);
    return msg + '.' + enc(b32(r).concat(b32(s)));
  }
  var pair = function (h) { var d = scalar(h); return { d: ('0'.repeat(64) + d.toString(16)).slice(-64), p: enc(raw(mul(d, G))) }; };
  return { pair: pair, seal: seal, jwt: jwt, check: function (s) { point(dec(s.p)); if (dec(s.a).length !== 16) throw new Error('סוד לא תקין'); }, sg: sg, bytes: function (h) { return b32(hex(h)); } };
})();

var PUSH_HOSTS = /^https:\/\/([\w-]+\.)*(push\.apple\.com|googleapis\.com|notify\.windows\.com|push\.services\.mozilla\.com)\/[^\s]+$/;
function subs_(P) { return JSON.parse(P.getProperty('SUBS') || '[]'); }
// מכשיר נרשם להתראות או יורד מהן. רק מכשיר שכבר מחובר מגיע לכאן
function subscribe_(P, q) {
  var s = q.sub || {}, lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var list = subs_(P).filter(function (x) { return x.e !== s.e && x.e !== q.off; });
    if (!q.off) { if (!PUSH_HOSTS.test(String(s.e)) || s.e.length > 900) return { ok: false, error: 'bad_request' }; Push.check(s); list.push({ e: s.e, p: s.p, a: s.a }); }
    P.setProperty('SUBS', JSON.stringify(list.slice(-6))); return { ok: true };
  } finally { lock.releaseLock(); }
}
function test_(P, q) {
  var s = subs_(P).filter(function (x) { return x.e === q.e; }); if (!s.length) return { ok: false, error: 'no_sub' };
  return send_(P, s, [{ t: 'ההתראות עובדות', b: 'מכאן והלאה יגיעו לכאן תזכורות לימוד, שינויים ביומן והודעות מהאוניברסיטה.', u: '#today', g: 'test', h: 1 }]) ? { ok: true } : { ok: false, error: 'push' };
}
// התראה נכנסת לתור, ו-tick שולח אותה. מה שמגיע בלילה מחכה לבוקר
function enqueue_(P, all, kind, title, body, url) {
  if (!P.getProperty('SUBS') || !wants_(all, kind)) return;
  var out = JSON.parse(P.getProperty('OUT') || '[]'); out.push({ t: title.slice(0, 90), b: body.slice(0, 400), u: url, g: kind + '-' + Date.now() }); P.setProperty('OUT', JSON.stringify(out.slice(-5)));
}
function wants_(all, kind) { var r = read_(all, 'meta/prefs'), w = r && r.v && r.v.push; return !w || w[kind] !== false; }

// טיימר של כל 10 דקות: תזכורות לימוד לפי הלו"ז, ומה שמחכה בתור
function tick() { try { notify_(); } finally { publishSoon_(); } }
function notify_() {
  var P = PropertiesService.getScriptProperties(), list = subs_(P); if (!list.length) return;
  var now = Utilities.formatDate(new Date(), 'Asia/Jerusalem', 'yyyy-MM-dd HH:mm').split(' '), m = Engine.mins(now[1]), notes = [], lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var all = P.getProperties(); if (m >= 480 && m < 1320) { notes = JSON.parse(all.OUT || '[]'); if (notes.length) P.deleteProperty('OUT'); }
    var sent = JSON.parse(all.SENT || '{}'); if (sent.d !== now[0]) sent = { d: now[0], ids: [] };
    var more = study_(all, now[0], m, sent.ids); if (more.length) { more.forEach(function (x) { sent.ids.push(x.g); }); P.setProperty('SENT', JSON.stringify(sent)); notes = notes.concat(more); }
  } finally { lock.releaseLock(); }
  if (notes.length) send_(P, list, notes);
}
function study_(all, d, m, sent) {
  if (m < 470 || m >= 1260) return [];
  var s = state_(all), out = [], put = function (kind, id, t, b, u, h) { if (sent.indexOf(id) < 0 && wants_(all, kind)) out.push({ t: t, b: b, u: u, g: id, h: h }); };
  var ids = {}, topics = {}; s.active.forEach(function (c) { ids[c.id] = c; });
  var tasks = Object.keys(s.tasks).map(function (k) { return s.tasks[k]; }), day = tasks.filter(function (t) { return t.d === d && !t.done && t.start && (ids[t.course] || !s.courses[t.course]); }).sort(function (a, b) { return a.start < b.start ? -1 : 1; });
  s.active.forEach(function (c) { var a = Engine.assign(tasks, c); Object.keys(a).forEach(function (k) { topics[k] = a[k].topics.map(function (x) { return (c.topics || []).filter(function (t) { return t.id === x; }).map(function (t) { return t.name; })[0]; }).filter(Boolean).slice(0, 2).join(' + '); }); });
  var name = function (t) { return ids[t.course] ? ids[t.course].name : 'משימה שלי'; }, what = function (t) { return t.title || (Engine.KINDS[t.kind] || {}).name + (topics[t.id] ? ': ' + topics[t.id] : ''); };
  var exam = s.active.filter(function (c) { return c.exam === d; })[0], next = s.active.filter(function (c) { return c.exam === Engine.addDays(d, 1); })[0];
  if (m >= 480 && m < 660 && exam) put('morning', 'am', 'היום המבחן ב' + exam.name, (exam.time ? 'בשעה ' + exam.time + '. ' : '') + 'בהצלחה!', '#today');
  else if (m >= 480 && m < 660 && day.length) { var sum = day.reduce(function (a, t) { return a + t.mins; }, 0) / 60; put('morning', 'am', 'היום לומדים ' + (sum === 1 ? 'שעה' : sum === 2 ? 'שעתיים' : Math.round(sum * 10) / 10 + ' שעות'), day.map(function (t) { return t.start + ' ' + name(t); }).join('\n'), '#plan'); }
  if (m >= 1080 && next) put('morning', 'pm', 'מחר המבחן ב' + next.name, (next.time ? 'בשעה ' + next.time + '. ' : '') + 'כדאי להכין ציוד וללכת לישון בזמן.', '#today');
  day.forEach(function (t) { var left = Engine.mins(t.start) - m; if (left > -5 && left <= 15) put('task', t.id, 'ב-' + t.start + ': ' + name(t), what(t) + ', ' + t.mins + ' דק׳', '#today', 1); });
  return out;
}

// מחזיר כמה התקבלו. מכשיר שהתראותיו בוטלו יורד מהרשימה
function send_(P, list, notes) {
  var key = JSON.parse(P.getProperty('VAPID')), cache = JSON.parse(P.getProperty('JWT') || '{}'), dead = {}, good = 0, now = Math.floor(Date.now() / 1000);
  list.forEach(function (s) {
    var aud = s.e.match(/^https:\/\/[^\/]+/)[0]; if (!cache[aud] || cache[aud].x < now + 3600) cache[aud] = { x: now + 43200, j: Push.jwt(key, aud, now + 43200, APP, sha_(random_())) };
    notes.forEach(function (o) {
      if (dead[s.e]) return;
      var body = Push.seal(s, JSON.stringify({ t: o.t, b: o.b, u: o.u, g: o.g }), sha_(random_()), Push.bytes(sha_(random_())).slice(0, 16));
      var r = UrlFetchApp.fetch(s.e, { method: 'post', contentType: 'application/octet-stream', payload: Push.sg(body), headers: { 'Content-Encoding': 'aes128gcm', TTL: o.h ? '1800' : '43200', Urgency: o.h ? 'high' : 'normal', Authorization: 'vapid t=' + cache[aud].j + ', k=' + key.p }, muteHttpExceptions: true }), c = r.getResponseCode();
      if (c >= 200 && c < 300) good++; else { console.error('push ' + aud + ' ' + c + ' ' + r.getContentText().slice(0, 200)); if (c === 404 || c === 410) dead[s.e] = 1; }
    });
  });
  P.setProperty('JWT', JSON.stringify(cache));
  if (Object.keys(dead).length) { var lock = LockService.getScriptLock(); lock.waitLock(20000); try { P.setProperty('SUBS', JSON.stringify(subs_(P).filter(function (x) { return !dead[x.e]; }))); } finally { lock.releaseLock(); } }
  return good;
}
