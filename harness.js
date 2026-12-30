const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const HTML = fs.readFileSync(path.join(__dirname, '..', 'build', 'revier.html'), 'utf8');

/* Nachgebauter Cloudflare-KV-Worker mit rev/expect-Semantik */
function makeWorker(initial) {
  const w = {
    store: initial ? JSON.parse(JSON.stringify(initial)) : null,
    secret: 'geheim',
    log: [],
    fail: null,       /* 'auth' | 'http' | 'net' */
    stallPut: 0       /* so viele PUTs mit 409 beantworten, egal was expect sagt */
  };
  w.fetch = function (url, opt) {
    opt = opt || {};
    const u = String(url);
    const auth = (opt.headers && (opt.headers.Authorization || opt.headers.authorization)) || '';
    w.log.push({m: opt.method || 'GET', u: u, keepalive: !!opt.keepalive, len: opt.body ? opt.body.length : 0});
    if (w.fail === 'net') return Promise.reject(new TypeError('network'));
    if (w.fail === 'auth' || auth !== 'Bearer ' + w.secret) return Promise.resolve(mk(401, {}));
    if (w.fail === 'http') return Promise.resolve(mk(500, {}));
    if ((opt.method || 'GET') === 'GET') {
      if (!w.store) return Promise.resolve(mk(404, {}));
      return Promise.resolve(mk(200, w.store));
    }
    const mExp = /[?&]expect=([^&]*)/.exec(u);
    const expect = mExp ? parseInt(decodeURIComponent(mExp[1]), 10) : null;
    const cur = w.store ? (w.store.rev || 0) : 0;
    if (w.stallPut > 0) { w.stallPut--; return Promise.resolve(mk(409, {error: 'conflict', rev: cur})); }
    if (expect != null && expect !== cur) return Promise.resolve(mk(409, {error: 'conflict', rev: cur}));
    w.store = JSON.parse(opt.body);
    return Promise.resolve(mk(200, {ok: true}));
  };
  function mk(status, body) {
    return {
      status: status, ok: status >= 200 && status < 300,
      json: function () { return Promise.resolve(body); }
    };
  }
  return w;
}

async function boot(o) {
  o = o || {};
  const dom = new JSDOM(HTML, {
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    url: 'https://neuzcore.github.io/revier.html'
  });
  const win = dom.window;
  /* localStorage vorbelegen, bevor init laeuft, ist nicht moeglich:
     stattdessen setzen wir es und laden danach neu ueber reboot(). */
  await new Promise(function (r) { win.addEventListener('load', r); setTimeout(r, 60); });
  return {dom: dom, win: win, doc: win.document};
}

/* Bootet mit vorbelegtem localStorage und gestubbtem fetch */
async function bootWith(seed, worker) {
  const dom = new JSDOM('<!DOCTYPE html><html><head></head><body></body></html>', {
    runScripts: 'dangerously', pretendToBeVisual: true,
    url: 'https://neuzcore.github.io/revier.html'
  });
  const win = dom.window;
  Object.keys(seed || {}).forEach(function (k) { win.localStorage.setItem(k, JSON.stringify(seed[k])); });
  win.confirm = function () { return true; };
  win.alert = function () {};
  win.print = function () { win.__printed = true; };
  win.fetch = worker ? worker.fetch : function () { return Promise.reject(new TypeError('kein Netz')); };
  win.URL.createObjectURL = function () { return 'blob:x'; };
  win.URL.revokeObjectURL = function () {};
  win.__downloads = [];
  const origCreate = win.document.createElement.bind(win.document);
  win.document.createElement = function (tag) {
    const el = origCreate(tag);
    if (String(tag).toLowerCase() === 'a') {
      el.click = function () { win.__downloads.push({name: el.download, href: el.href}); };
    }
    return el;
  };
  const errs = [];
  win.addEventListener('error', function (e) { errs.push(String(e.message || e.error)); });
  /* Dokument mit dem App-Markup ersetzen */
  win.document.open();
  win.document.write(HTML);
  win.document.close();
  await new Promise(function (r) { setTimeout(r, 80); });
  return {dom: dom, win: win, doc: win.document, errors: errs, api: win.__revier};
}

function wait(ms) { return new Promise(function (r) { setTimeout(r, ms || 30); }); }

/* kleine Testlaeufer */
const results = [];
let group = '';
function describe(name) { group = name; }
async function it(name, fn) {
  try { await fn(); results.push({ok: true, name: group + ' › ' + name}); }
  catch (e) { results.push({ok: false, name: group + ' › ' + name, err: (e && e.message) || String(e)}); }
}
function eq(a, b, msg) {
  if (JSON.stringify(a) !== JSON.stringify(b))
    throw new Error((msg || 'ungleich') + ': ' + JSON.stringify(a) + ' !== ' + JSON.stringify(b));
}
function ok(v, msg) { if (!v) throw new Error(msg || 'erwartet wahr'); }
function report() {
  let bad = 0;
  results.forEach(function (r) {
    if (r.ok) console.log('  \u2713 ' + r.name);
    else { bad++; console.log('  \u2717 ' + r.name + '\n      ' + r.err); }
  });
  console.log('\n' + (results.length - bad) + ' von ' + results.length + ' Tests bestanden.');
  if (bad) process.exitCode = 1;
}

module.exports = {HTML, makeWorker, boot, bootWith, wait, describe, it, eq, ok, report, results};
