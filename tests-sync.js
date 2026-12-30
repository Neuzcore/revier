const H = require('./harness');
const {makeWorker, bootWith, wait, describe, it, eq, ok, report} = H;

const SEC = {'revier.secret': 'geheim'};
function ev(o) {
  return Object.assign({id: o.id, ts: o.ts, typ: o.typ || 'BEOBACHTUNG',
    erfasstVon: o.von || 'A', notiz: o.notiz || '', _m: o._m || 1000}, o.extra || {});
}
function day(d, h, mi) { return new Date(2026, 11, d, h || 0, mi || 0, 0, 0).getTime(); }
function dataOf(events, rev, deleted) {
  return {version: 1, events: events, deleted: deleted || [], rev: rev || 0,
          updatedAt: new Date(2026, 11, 1).toISOString()};
}
function click(doc, sel) { const e = doc.querySelector(sel); if (!e) throw new Error('kein Element: ' + sel); e.click(); }

(async function run() {

describe('Sync');

await it('neues Gerät mit leerem lokalem Stand übernimmt die Cloud', async function () {
  const w = makeWorker(dataOf([ev({id: 'c1', ts: day(3, 9, 0), typ: 'SPIEL', extra: {katze: 'beide'}})], 7));
  const t = await bootWith(SEC, w);
  await wait(120);
  eq(t.api.DATA.events.length, 1, 'Cloud-Ereignis übernommen');
  eq(t.api.DATA.events[0].id, 'c1');
  eq(t.api.syncMeta.rev, 7, 'rev übernommen');
  eq(t.api.syncMeta.dirty, false);
  eq(t.doc.querySelector('#syncTxt').textContent, 'aktuell');
  ok(!w.log.some(function (l) { return l.m === 'PUT'; }), 'kein Upload vom leeren Gerät');
});

await it('lokale Änderung wird hochgeladen und rev steigt', async function () {
  const w = makeWorker(dataOf([], 3));
  const t = await bootWith(SEC, w);
  await wait(120);
  click(t.doc, '#btnKonflikt');
  click(t.doc, '#formClose');
  await wait(1100);
  eq(w.store.rev, 4, 'rev um eins erhöht');
  eq(w.store.events.length, 1, 'Ereignis in der Cloud');
  eq(t.api.syncMeta.dirty, false, 'nicht mehr dirty');
  eq(t.api.syncMeta.rev, 4);
  const put = w.log.filter(function (l) { return l.m === 'PUT'; })[0];
  ok(/expect=3/.test(put.u), 'PUT mit expect=3');
});

await it('ohne Netz bleibt dirty stehen und der nächste Sync holt es nach', async function () {
  const w = makeWorker(dataOf([], 1));
  w.fail = 'net';
  const t = await bootWith(SEC, w);
  await wait(100);
  click(t.doc, '#btnKonflikt');
  click(t.doc, '#formClose');
  await wait(1100);
  eq(t.api.syncMeta.dirty, true, 'bleibt dirty');
  ok(t.api.DATA.events.length === 1, 'lokal erhalten');
  w.fail = null;
  await t.api.sync('erneut');
  await wait(60);
  eq(t.api.syncMeta.dirty, false, 'nachgeholt');
  eq(w.store.events.length, 1);
});

await it('veralteter Cloud-Stand wird ignoriert', async function () {
  const local = dataOf([ev({id: 'l1', ts: day(5, 9, 0)})], 9);
  local.updatedAt = new Date(2026, 11, 20).toISOString();
  const w = makeWorker(dataOf([], 2));            /* kleinere rev, älteres updatedAt */
  const t = await bootWith(Object.assign({}, SEC, {
    'revier.data': local,
    'revier.sync_v1': {rev: 9, dirty: false},
    'revier.syncBase_v1': {events: local.events, deleted: [], rev: 9, updatedAt: local.updatedAt}
  }), w);
  await wait(120);
  eq(t.api.DATA.events.length, 1, 'lokaler Stand bleibt');
  eq(t.api.DATA.events[0].id, 'l1');
  eq(t.api.syncMeta.rev, 9, 'rev unverändert');
});

await it('409 führt zu erneutem Holen und Zusammenführen', async function () {
  const w = makeWorker(dataOf([ev({id: 'c1', ts: day(2, 9, 0)})], 5));
  w.stallPut = 1;                                 /* erster PUT scheitert */
  const t = await bootWith(Object.assign({}, SEC, {
    'revier.data': dataOf([ev({id: 'c1', ts: day(2, 9, 0)}), ev({id: 'l2', ts: day(2, 10, 0)})], 5),
    'revier.sync_v1': {rev: 5, dirty: true},
    'revier.syncBase_v1': {events: [ev({id: 'c1', ts: day(2, 9, 0)})], deleted: [], rev: 5}
  }), w);
  await wait(250);
  const puts = w.log.filter(function (l) { return l.m === 'PUT'; });
  ok(puts.length === 2, 'zwei PUT-Versuche, war: ' + puts.length);
  eq(w.store.events.length, 2, 'beide Ereignisse in der Cloud');
  eq(t.api.syncMeta.dirty, false);
});

await it('endloser Konflikt bricht nach vier Versuchen ab', async function () {
  const w = makeWorker(dataOf([], 1));
  w.stallPut = 99;
  const t = await bootWith(Object.assign({}, SEC, {
    'revier.data': dataOf([ev({id: 'l1', ts: day(2, 9, 0)})], 1),
    'revier.sync_v1': {rev: 1, dirty: true},
    'revier.syncBase_v1': {events: [], deleted: [], rev: 1}
  }), w);
  await wait(300);
  const puts = w.log.filter(function (l) { return l.m === 'PUT'; });
  eq(puts.length, 4, 'höchstens vier Versuche');
  eq(t.doc.querySelector('#syncTxt').textContent, 'Konflikt');
  eq(t.api.syncMeta.dirty, true, 'Änderung bleibt gesichert');
});

await it('falscher Schlüssel meldet sich am Chip', async function () {
  const w = makeWorker(dataOf([], 1));
  const t = await bootWith({'revier.secret': 'falsch'}, w);
  await wait(150);
  eq(t.doc.querySelector('#syncTxt').textContent, 'Schlüssel falsch');
});

await it('Sync tauscht den Stand nicht aus, solange ein Formular offen ist', async function () {
  const w = makeWorker(dataOf([], 1));
  const t = await bootWith(SEC, w);
  await wait(120);
  click(t.doc, '[data-new="BEOBACHTUNG"]');       /* Formular offen, Ereignis lokal */
  await wait(1100);                                /* Upload des neuen Ereignisses */
  /* Cloud zieht in der Zwischenzeit weiter */
  w.store = dataOf([ev({id: 'fremd', ts: day(8, 9, 0), typ: 'SPIEL', extra: {katze: 'Kater'}})], 50);
  await t.api.sync('fremd');
  await wait(60);
  ok(t.api.DATA.events.every(function (e) { return e.id !== 'fremd'; }),
     'fremder Stand wird noch nicht übernommen');
  eq(t.doc.querySelector('#syncTxt').textContent, 'wartet');
  click(t.doc, '#formSave');
  await wait(1200);
  ok(t.api.DATA.events.some(function (e) { return e.id === 'fremd'; }),
     'nach dem Schließen übernommen');
});

await it('Ansichtswechsel setzt weder dirty noch Zeitstempel', async function () {
  const w = makeWorker(dataOf([ev({id: 'c1', ts: day(3, 9, 0), typ: 'KONFLIKT', extra: {eskalationsstufe: 2}})], 4));
  const t = await bootWith(SEC, w);
  await wait(120);
  const before = t.api.DATA.updatedAt;
  const puts = w.log.filter(function (l) { return l.m === 'PUT'; }).length;
  t.api.setView('tag'); t.api.setView('auswertung'); t.api.setView('bericht'); t.api.setView('erfassen');
  await wait(1100);
  eq(t.api.syncMeta.dirty, false, 'kein dirty durch Ansichtswechsel');
  eq(t.api.DATA.updatedAt, before, 'Zeitstempel unverändert');
  eq(w.log.filter(function (l) { return l.m === 'PUT'; }).length, puts, 'kein Upload');
});

await it('Verlassen der Seite schickt den Stand mit keepalive', async function () {
  const w = makeWorker(dataOf([], 2));
  const t = await bootWith(SEC, w);
  await wait(120);
  click(t.doc, '#btnKonflikt');
  click(t.doc, '#formClose');
  t.api.flush();
  await wait(60);
  const ka = w.log.filter(function (l) { return l.m === 'PUT' && l.keepalive; });
  ok(ka.length >= 1, 'keepalive-PUT abgesetzt');
  ok(/expect=2/.test(ka[0].u), 'mit expect der letzten bekannten rev');
});

await it('zu großer Stand wird beim Verlassen nicht per keepalive geschickt', async function () {
  const big = [];
  for (let i = 0; i < 400; i++) {
    big.push(ev({id: 'b' + i, ts: day(1, 0, 0) + i * 60000, typ: 'BEOBACHTUNG',
      extra: {freitext: 'x'.repeat(200)}}));
  }
  const w = makeWorker(dataOf([], 2));
  w.fail = 'net';                                  /* schon beim Start kein Netz */
  const t = await bootWith(Object.assign({}, SEC, {
    'revier.data': dataOf(big, 2),
    'revier.sync_v1': {rev: 2, dirty: true},
    'revier.syncBase_v1': {events: [], deleted: [], rev: 2}
  }), w);
  await wait(120);
  w.log.length = 0;
  t.api.flush();
  await wait(40);
  eq(w.log.filter(function (l) { return l.keepalive; }).length, 0, 'kein keepalive über 60 KB');
  eq(t.api.syncMeta.dirty, true, 'bleibt dirty, nächster Start holt es nach');
});

/* ---------- Merge-Regeln einzeln ---------- */
describe('Merge');

async function mergeFixture() {
  const t = await bootWith({});
  return t.api.mergeData;
}

await it('nur eine Seite geändert: diese Seite gewinnt', async function () {
  const merge = await mergeFixture();
  const base = {events: [ev({id: 'a', ts: day(1, 9, 0), typ: 'KONFLIKT', extra: {raum: 'Flur', eskalationsstufe: 2}})], deleted: []};
  const local = {events: [ev({id: 'a', ts: day(1, 9, 0), typ: 'KONFLIKT', extra: {raum: 'Küche', eskalationsstufe: 2}})], deleted: []};
  const cloud = {events: [ev({id: 'a', ts: day(1, 9, 0), typ: 'KONFLIKT', extra: {raum: 'Flur', eskalationsstufe: 4}})], deleted: []};
  const r = merge(base, local, cloud);
  eq(r.merged.events[0].raum, 'Küche', 'lokale Änderung übernommen');
  eq(r.merged.events[0].eskalationsstufe, 4, 'Cloud-Änderung übernommen');
  eq(r.conflicts, 0);
});

await it('dasselbe Feld beidseitig anders: lokal gewinnt, wird gezählt', async function () {
  const merge = await mergeFixture();
  const base = {events: [ev({id: 'a', ts: day(1, 9, 0), extra: {raum: 'Flur'}})], deleted: []};
  const local = {events: [ev({id: 'a', ts: day(1, 9, 0), extra: {raum: 'Küche'}})], deleted: []};
  const cloud = {events: [ev({id: 'a', ts: day(1, 9, 0), extra: {raum: 'Bad'}})], deleted: []};
  const r = merge(base, local, cloud);
  eq(r.merged.events[0].raum, 'Küche');
  eq(r.conflicts, 1);
});

await it('Änderung schlägt Löschung', async function () {
  const merge = await mergeFixture();
  const base = {events: [ev({id: 'a', ts: day(1, 9, 0), extra: {raum: 'Flur'}})], deleted: []};
  /* lokal gelöscht, in der Cloud danach geändert */
  const local = {events: [], deleted: [{id: 'a', t: 5000}]};
  const cloud = {events: [ev({id: 'a', ts: day(1, 9, 0), _m: 9000, extra: {raum: 'Bad'}})], deleted: []};
  const r1 = merge(base, local, cloud);
  eq(r1.merged.events.length, 1, 'Ereignis überlebt');
  eq(r1.merged.events[0].raum, 'Bad');
  /* umgekehrt: in der Cloud gelöscht, lokal danach geändert */
  const local2 = {events: [ev({id: 'a', ts: day(1, 9, 0), _m: 9000, extra: {raum: 'Küche'}})], deleted: []};
  const cloud2 = {events: [], deleted: [{id: 'a', t: 5000}]};
  const r2 = merge(base, local2, cloud2);
  eq(r2.merged.events.length, 1);
  eq(r2.merged.events[0].raum, 'Küche');
});

await it('Löschung bleibt, wenn die andere Seite nichts geändert hat', async function () {
  const merge = await mergeFixture();
  const base = {events: [ev({id: 'a', ts: day(1, 9, 0), _m: 1000})], deleted: []};
  const local = {events: [], deleted: [{id: 'a', t: 5000}]};
  const cloud = {events: [ev({id: 'a', ts: day(1, 9, 0), _m: 1000})], deleted: []};
  const r = merge(base, local, cloud);
  eq(r.merged.events.length, 0, 'bleibt gelöscht');
  eq(r.merged.deleted.length, 1, 'Grabstein bleibt erhalten');
});

await it('beidseitig neu angelegte Ereignisse mit gleicher ID bleiben beide erhalten', async function () {
  const merge = await mergeFixture();
  const base = {events: [], deleted: []};
  const local = {events: [ev({id: 'dup', ts: day(1, 9, 0), extra: {raum: 'Küche'}})], deleted: []};
  const cloud = {events: [ev({id: 'dup', ts: day(1, 11, 0), extra: {raum: 'Bad'}})], deleted: []};
  const r = merge(base, local, cloud);
  eq(r.merged.events.length, 2, 'beide behalten');
  eq(r.renamed, 1, 'eine Neuvergabe');
  const ids = r.merged.events.map(function (e) { return e.id; });
  ok(ids.indexOf('dup') >= 0, 'Cloud behält die ID');
  ok(ids.filter(function (i) { return i === 'dup'; }).length === 1, 'ID nur einmal vergeben');
  ok(r.merged.events.some(function (e) { return e.raum === 'Küche'; }), 'lokales Ereignis erhalten');
});

await it('neu angelegte Ereignisse beider Seiten werden zusammengeführt', async function () {
  const merge = await mergeFixture();
  const base = {events: [ev({id: 'a', ts: day(1, 9, 0)})], deleted: []};
  const local = {events: [ev({id: 'a', ts: day(1, 9, 0)}), ev({id: 'l', ts: day(1, 10, 0)})], deleted: []};
  const cloud = {events: [ev({id: 'a', ts: day(1, 9, 0)}), ev({id: 'c', ts: day(1, 11, 0)})], deleted: []};
  const r = merge(base, local, cloud);
  eq(r.merged.events.map(function (e) { return e.id; }), ['a', 'l', 'c'], 'chronologisch sortiert');
});

await it('Mehrfachauswahl-Felder werden als Ganzes verglichen', async function () {
  const merge = await mergeFixture();
  const base = {events: [ev({id: 'a', ts: day(1, 9, 0), extra: {lage: ['Boden']}})], deleted: []};
  const local = {events: [ev({id: 'a', ts: day(1, 9, 0), extra: {lage: ['Boden']}})], deleted: []};
  const cloud = {events: [ev({id: 'a', ts: day(1, 9, 0), extra: {lage: ['Boden', 'nahe Toilette']}})], deleted: []};
  const r = merge(base, local, cloud);
  eq(r.merged.events[0].lage, ['Boden', 'nahe Toilette'], 'Cloud-Änderung übernommen');
  eq(r.conflicts, 0, 'gleiche Arrays gelten nicht als Konflikt');
});

await it('zwei Geräte über einen echten Ablauf hinweg landen beim selben Stand', async function () {
  const w = makeWorker(dataOf([], 0));
  /* Gerät A legt an */
  const a = await bootWith(SEC, w);
  await wait(100);
  click(a.doc, '#btnKonflikt');
  a.doc.querySelector('[data-single="eskalationsstufe"] button[data-v="2"]').click();
  click(a.doc, '#formSave');
  await wait(1100);
  /* Gerät B holt, ergänzt ein eigenes Ereignis */
  const b = await bootWith({'revier.secret': 'geheim', 'revier.person': 'B'}, w);
  await wait(150);
  eq(b.api.DATA.events.length, 1, 'B hat A gesehen');
  b.doc.querySelector('[data-new="SPIEL"]').click();
  click(b.doc, '#formSave');
  await wait(1100);
  /* Gerät A ändert offline sein eigenes Ereignis und synchronisiert danach */
  const id = a.api.DATA.events[0].id;
  a.api.openForm(id);
  a.doc.querySelector('[data-single="eskalationsstufe"] button[data-v="5"]').click();
  click(a.doc, '#formSave');
  await wait(1200);
  eq(a.api.DATA.events.length, 2, 'A kennt jetzt beide Ereignisse');
  eq(a.api.DATA.events.filter(function (e) { return e.typ === 'KONFLIKT'; })[0].eskalationsstufe, 5,
     'eigene Änderung erhalten');
  await b.api.sync('abschluss');
  await wait(100);
  eq(b.api.DATA.events.length, 2, 'B ebenfalls');
  eq(b.api.DATA.events.filter(function (e) { return e.typ === 'KONFLIKT'; })[0].eskalationsstufe, 5,
     'B sieht die Änderung von A');
  eq(a.api.syncMeta.rev, b.api.syncMeta.rev, 'gleiche rev auf beiden Geräten');
});

H.report();
})();
