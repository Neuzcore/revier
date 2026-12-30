const H = require('./harness');
const {makeWorker, bootWith, wait, describe, it, eq, ok, report} = H;

const SEC = {'revier.secret': 'geheim'};
function ev(o) {
  return Object.assign({id: o.id || ('x' + Math.random().toString(36).slice(2, 8)),
    ts: o.ts, typ: o.typ, erfasstVon: o.von || 'A', notiz: o.notiz || '', _m: o._m || 1000}, o.extra || {});
}
function day(d, h, mi) { return new Date(2026, 11, d, h || 0, mi || 0, 0, 0).getTime(); }
function click(doc, sel) { const e = doc.querySelector(sel); if (!e) throw new Error('kein Element: ' + sel); e.click(); }
function setVal(doc, sel, v) {
  const e = doc.querySelector(sel); if (!e) throw new Error('kein Feld: ' + sel);
  e.value = v;
  e.dispatchEvent(new (e.ownerDocument.defaultView.Event)('change', {bubbles: true}));
}

(async function run() {

/* ================= A. Erfassung ================= */
describe('Erfassung');

await it('bootet ohne Fehler und ohne Demodaten', async function () {
  const t = await bootWith({});
  ok(t.api, 'API fehlt');
  eq(t.api.DATA.events.length, 0, 'Erststart muss leer sein');
  eq(t.errors.length, 0, 'Fehler: ' + t.errors.join(' | '));
});

await it('Konflikt jetzt sichert sofort einen Zeitstempel und öffnet das Formular', async function () {
  const t = await bootWith({});
  const before = Date.now();
  click(t.doc, '#btnKonflikt');
  const evs = t.api.DATA.events;
  eq(evs.length, 1, 'ein Ereignis erwartet');
  eq(evs[0].typ, 'KONFLIKT');
  ok(evs[0].ts >= before - 50 && evs[0].ts <= Date.now() + 50, 'Zeitstempel plausibel');
  ok(t.doc.querySelector('#ovlForm').classList.contains('open'), 'Formular offen');
  ok(JSON.parse(t.win.localStorage.getItem('revier.data')).events.length === 1, 'sofort lokal gespeichert');
});

await it('Formular ohne Details schließen verliert den Zeitstempel nicht', async function () {
  const t = await bootWith({});
  click(t.doc, '#btnKonflikt');
  const ts = t.api.DATA.events[0].ts;
  click(t.doc, '#formClose');
  eq(t.api.DATA.events.length, 1);
  eq(t.api.DATA.events[0].ts, ts, 'Zeitstempel unverändert');
  ok(!t.api.isComplete(t.api.DATA.events[0]), 'gilt als unvollständig');
  ok(!t.doc.querySelector('#cardPending').hidden, 'Nachtragen-Karte sichtbar');
  ok(/Details fehlen/.test(t.doc.querySelector('#pendingList').innerHTML), 'als fehlend markiert');
});

await it('Details nachtragen macht das Ereignis vollständig', async function () {
  const t = await bootWith({});
  click(t.doc, '#btnKonflikt');
  click(t.doc, '#formClose');
  const id = t.api.DATA.events[0].id;
  t.api.openForm(id);
  click(t.doc, '[data-single="eskalationsstufe"] button[data-v="3"]');
  setVal(t.doc, '#f_raum', 'Flur');
  click(t.doc, '#formSave');
  const e = t.api.DATA.events[0];
  eq(e.eskalationsstufe, 3);
  eq(e.raum, 'Flur');
  ok(t.api.isComplete(e), 'jetzt vollständig');
  ok(t.doc.querySelector('#cardPending').hidden, 'Nachtragen-Karte wieder verborgen');
});

await it('abweichender Zeitstempel wird übernommen', async function () {
  const t = await bootWith({});
  click(t.doc, '#btnKonflikt');
  setVal(t.doc, '#f_ts', '2026-12-24T22:15');
  click(t.doc, '#formSave');
  const e = t.api.DATA.events[0];
  const d = new Date(e.ts);
  eq([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()], [2026, 11, 24, 22, 15]);
});

await it('Mehrfachauswahl schaltet Werte um', async function () {
  const t = await bootWith({});
  click(t.doc, '#btnKonflikt');
  click(t.doc, '[data-multi="lage"] button[data-v="Boden"]');
  click(t.doc, '[data-multi="lage"] button[data-v="nahe Toilette"]');
  click(t.doc, '[data-multi="lage"] button[data-v="Boden"]');
  click(t.doc, '#formSave');
  eq(t.api.DATA.events[0].lage, ['nahe Toilette']);
});

await it('abhängiges Feld erscheint erst bei passender Auswahl', async function () {
  const t = await bootWith({});
  click(t.doc, '#btnKonflikt');
  ok(!t.doc.querySelector('[data-fld="welcheKatzeBeschaeftigt"]'), 'anfangs verborgen');
  click(t.doc, '[data-multi="menschlicheAktivitaet"] button[data-v="mit einer Katze beschaeftigt"]');
  ok(t.doc.querySelector('[data-fld="welcheKatzeBeschaeftigt"]'), 'jetzt sichtbar');
  ok(!t.doc.querySelector('[data-fld="videoReferenz"]'), 'Videoreferenz verborgen');
  const cb = t.doc.querySelector('#f_videoVorhanden');
  cb.checked = true;
  cb.dispatchEvent(new t.win.Event('change', {bubbles: true}));
  ok(t.doc.querySelector('[data-fld="videoReferenz"]'), 'Videoreferenz sichtbar');
});

await it('Toilettengang außerhalb blendet das Freitextfeld ein', async function () {
  const t = await bootWith({});
  click(t.doc, '[data-new="TOILETTENGANG"]');
  ok(!t.doc.querySelector('[data-fld="ortAusserhalb"]'), 'anfangs verborgen');
  setVal(t.doc, '#f_ort', 'ausserhalb');
  ok(t.doc.querySelector('[data-fld="ortAusserhalb"]'), 'jetzt sichtbar');
});

await it('zuletzt verwendete Werte werden vorbelegt', async function () {
  const t = await bootWith({});
  click(t.doc, '[data-new="SPIEL"]');
  setVal(t.doc, '#f_spielzeug', 'Federangel');
  click(t.doc, '#formSave');
  click(t.doc, '[data-new="SPIEL"]');
  eq(t.doc.querySelector('#f_spielzeug').value, 'Federangel', 'Spielzeug vorbelegt');
});

await it('Löschen entfernt das Ereignis und hinterlässt einen Grabstein', async function () {
  const t = await bootWith({});
  click(t.doc, '#btnKonflikt');
  const id = t.api.DATA.events[0].id;
  click(t.doc, '#formDelete');
  eq(t.api.DATA.events.length, 0);
  eq(t.api.DATA.deleted.length, 1);
  eq(t.api.DATA.deleted[0].id, id);
});

/* ================= B. Abgeleitete Felder ================= */
describe('Abgeleitete Felder');

await it('Zeit seit letztem Spiel zählt beide bei katze=beide', async function () {
  const seed = {'revier.data': {version: 1, rev: 0, deleted: [], events: [
    ev({ts: day(10, 17, 0), typ: 'SPIEL', extra: {katze: 'beide'}}),
    ev({ts: day(10, 20, 0), typ: 'SPIEL', extra: {katze: 'Kater'}})
  ]}};
  const t = await bootWith(seed);
  eq(t.api.zeitSeitLetztemSpiel('Kater', day(10, 21, 0)), 3600000, 'Kater: 1 h');
  eq(t.api.zeitSeitLetztemSpiel('Katze', day(10, 21, 0)), 4 * 3600000, 'Katze: 4 h');
  eq(t.api.zeitSeitLetztemSpiel('Katze', day(9, 12, 0)), null, 'vor dem ersten Spiel: null');
});

await it('Spieleinheiten am Tag zählen nur bis zum Zeitpunkt', async function () {
  const seed = {'revier.data': {version: 1, rev: 0, deleted: [], events: [
    ev({ts: day(11, 9, 0), typ: 'SPIEL', extra: {katze: 'beide'}}),
    ev({ts: day(11, 17, 0), typ: 'SPIEL', extra: {katze: 'beide'}}),
    ev({ts: day(11, 20, 0), typ: 'SPIEL', extra: {katze: 'beide'}})
  ]}};
  const t = await bootWith(seed);
  eq(t.api.anzahlSpieleinheitenAmTagBisDahin(day(11, 18, 0)), 2);
  eq(t.api.anzahlSpieleinheitenAmTagBisDahin(day(11, 23, 0)), 3);
  eq(t.api.anzahlSpieleinheitenAmTagBisDahin(day(12, 1, 0)), 0, 'neuer Tag zählt neu');
});

await it('Trennung über Mitternacht gilt für beide Tage', async function () {
  const seed = {'revier.data': {version: 1, rev: 0, deleted: [], events: [
    ev({ts: day(12, 22, 0), typ: 'TRENNUNG', extra: {ende: day(13, 7, 0), grund: 'Nacht'}})
  ]}};
  const t = await bootWith(seed);
  ok(t.api.warAnDemTagGetrennt('2026-12-12'), '12. getrennt');
  ok(t.api.warAnDemTagGetrennt('2026-12-13'), '13. getrennt');
  ok(!t.api.warAnDemTagGetrennt('2026-12-14'), '14. nicht getrennt');
});

/* ================= C. Auswertung ================= */
describe('Auswertung');

await it('gleitendes 7-Tage-Mittel rechnet über das Fenster, nicht über Tagesmittel', async function () {
  const evs = [
    ev({ts: day(1, 10, 0), typ: 'KONFLIKT', extra: {eskalationsstufe: 5}}),
    ev({ts: day(1, 11, 0), typ: 'KONFLIKT', extra: {eskalationsstufe: 1}}),
    ev({ts: day(4, 10, 0), typ: 'KONFLIKT', extra: {eskalationsstufe: 3}})
  ];
  const t = await bootWith({'revier.data': {version: 1, rev: 0, deleted: [], events: evs}});
  const S = t.api.escalationSeries({from: day(1, 0, 0), to: day(7, 23, 59)});
  eq(S.dayMean[0], 3, 'Tagesmittel 1.12. = 3');
  eq(S.roll[0], 3, '7-Tage-Mittel am 1.12. = 3');
  eq(S.roll[3], 3, 'Fenster 1.-4.12.: (5+1+3)/3 = 3');
  eq(S.dayMean[1], null, 'Tag ohne Konflikt hat kein Tagesmittel');
  eq(S.roll[6], 3, 'Fenster bleibt bis 7.12. gefüllt');
  eq(S.roll.length, 7);
});

await it('Wochenschlüssel beginnt am Montag', async function () {
  const t = await bootWith({});
  eq(t.api.weekKey(day(24, 12, 0)), '2026-12-21', 'Do 24.12. gehört zur Woche ab Mo 21.12.');
  eq(t.api.weekKey(day(21, 0, 30)), '2026-12-21');
  eq(t.api.weekKey(day(27, 23, 0)), '2026-12-21', 'So 27.12. noch dieselbe Woche');
});

await it('Auswertung rendert alle Diagramme', async function () {
  const evs = [];
  for (let d = 1; d <= 20; d++) {
    evs.push(ev({ts: day(d, 9, 0), typ: 'SPIEL', extra: {katze: 'beide', dauerMinuten: 10, intensitaet: 3}}));
    evs.push(ev({ts: day(d, 8, 0), typ: 'FUETTERUNG', extra: {katze: 'beide', art: 'Nassfutter', gefressen: 'vollstaendig'}}));
    evs.push(ev({ts: day(d, 13, 0), typ: 'TOILETTENGANG', extra: {katze: 'Katze', ort: d % 4 === 0 ? 'ausserhalb' : 'Toilette 1', art: 'Urin'}}));
    if (d % 2) evs.push(ev({ts: day(d, 15, 30), typ: 'KONFLIKT', extra: {
      eskalationsstufe: (d % 5) + 1, raum: d % 3 ? 'Flur' : 'Wohnzimmer',
      lage: ['Boden', 'nahe Toilette'], werWarZuerstDort: 'Katze', werHatSichGenaehert: 'Kater',
      vorzeichenKatze: ['Ducken'], verhaltenKater: ['Fixieren', 'Verfolgen'],
      menschlicheAktivitaet: ['am Rechner'], beendetDurch: 'von selbst', dauerSek: 30}}));
  }
  const t = await bootWith({'revier.data': {version: 1, rev: 0, deleted: [], events: evs}});
  t.api.setView('auswertung');
  const h = t.doc.querySelector('#analysis').innerHTML;
  ['Eskalationsstufe im Zeitverlauf', 'Konflikte nach Tageszeit', 'Konflikte nach Raum',
   'Konflikte nach Lage', 'Zeit seit dem letzten Spiel', 'Vorzeichen bei der Katze',
   'Verhalten des Katers', 'Wer war zuerst dort', 'Wer hat sich genähert',
   'Menschliche Aktivität', 'Unsauberkeitsquote pro Woche', 'Spieleinheiten gegen Konflikte']
    .forEach(function (s) { ok(h.indexOf(s) >= 0, 'fehlt: ' + s); });
  ok(t.doc.querySelectorAll('#analysis svg.chart').length >= 12, 'mindestens 12 Diagramme');
  ok(t.doc.querySelectorAll('#analysis details.tbl').length >= 10, 'Tabellenansichten vorhanden');
  ok(h.indexOf('Korrelation r =') >= 0, 'Korrelationswert ausgewiesen');
  eq(t.errors.length, 0, 'Fehler: ' + t.errors.join(' | '));
});

await it('Tagesansicht rendert Marker und Kennzahlen', async function () {
  const evs = [
    ev({ts: day(5, 8, 0), typ: 'FUETTERUNG', extra: {katze: 'beide', art: 'Nassfutter'}}),
    ev({ts: day(5, 15, 0), typ: 'KONFLIKT', extra: {eskalationsstufe: 4, raum: 'Flur'}}),
    ev({ts: day(5, 22, 0), typ: 'TRENNUNG', extra: {ende: day(6, 7, 0), grund: 'Nacht'}})
  ];
  const t = await bootWith({'revier.data': {version: 1, rev: 0, deleted: [], events: evs}});
  t.api.setView('tag');
  t.doc.querySelector('#dayPick').value = '2026-12-05';
  t.doc.querySelector('#dayPick').dispatchEvent(new t.win.Event('change', {bubbles: true}));
  const svg = t.doc.querySelector('#timelineWrap svg');
  ok(svg, 'Zeitstrahl vorhanden');
  eq(svg.querySelectorAll('g[data-open]').length, 3, 'drei Marker');
  ok(t.doc.querySelector('#dayStats').textContent.indexOf('Höchste Stufe') >= 0);
  ok(t.doc.querySelector('#dayList').querySelectorAll('.ev').length === 3);
});

await it('Bericht enthält Kennzahlen und die Konfliktliste', async function () {
  const evs = [
    ev({ts: day(2, 10, 0), typ: 'KONFLIKT', extra: {eskalationsstufe: 2, raum: 'Küche', dauerSek: 20}}),
    ev({ts: day(6, 19, 0), typ: 'KONFLIKT', extra: {eskalationsstufe: 5, raum: 'Flur', dauerSek: 120}})
  ];
  const t = await bootWith({'revier.data': {version: 1, rev: 0, deleted: [], events: evs}});
  t.api.setView('bericht');
  const h = t.doc.querySelector('#report').innerHTML;
  ok(h.indexOf('Verhaltensdokumentation') >= 0, 'Titel');
  ok(h.indexOf('Alle Konflikte im Zeitraum') >= 0, 'Konfliktliste');
  ok(h.indexOf('Küche') >= 0 && h.indexOf('Flur') >= 0, 'beide Konflikte gelistet');
  ok(h.indexOf('Eskalationsstufen') >= 0, 'Skala erklärt');
});

/* ================= D. Export und Import ================= */
describe('Export und Import');

await it('CSV enthält Kopfzeile, Basis-, Typ- und abgeleitete Felder', async function () {
  const evs = [
    ev({ts: day(3, 9, 0), typ: 'SPIEL', extra: {katze: 'beide', dauerMinuten: 12}}),
    ev({ts: day(3, 16, 0), typ: 'KONFLIKT', extra: {eskalationsstufe: 3, raum: 'Flur; eng', lage: ['Boden', 'erhoeht']}})
  ];
  const t = await bootWith({'revier.data': {version: 1, rev: 0, deleted: [], events: evs}});
  let captured = '';
  const origBlob = t.win.Blob;
  t.win.Blob = function (parts) { captured = parts.join(''); return new origBlob(parts); };
  click(t.doc, '#btnMenu'); click(t.doc, '#mCsv');
  const lines = captured.replace(/^\ufeff/, '').split('\r\n');
  const head = lines[0].split(';');
  ['id', 'datum', 'uhrzeit', 'typ', 'erfasstVon', 'eskalationsstufe', 'lage',
   'abg_zeitSeitSpielKater_min', 'abg_warAnDemTagGetrennt']
    .forEach(function (c) { ok(head.indexOf(c) >= 0, 'Spalte fehlt: ' + c); });
  eq(lines.filter(function (l) { return l.length; }).length, 3, 'Kopf plus zwei Zeilen');
  ok(lines[2].indexOf('"Flur; eng"') >= 0, 'Semikolon im Text wird maskiert');
  ok(lines[2].indexOf('Boden|erhoeht') >= 0, 'Mehrfachauswahl mit | verbunden');
  ok(t.win.__downloads.length === 1 && /\.csv$/.test(t.win.__downloads[0].name), 'Download ausgelöst');
});

await it('JSON-Export enthält die Ereignisse, aber nicht das Geheimnis', async function () {
  const t = await bootWith(Object.assign({}, SEC, {'revier.data': {version: 1, rev: 4, deleted: [], events: [
    ev({ts: day(3, 9, 0), typ: 'BEOBACHTUNG', extra: {freitext: 'ruhiger Tag'}})]}}));
  let captured = '';
  const origBlob = t.win.Blob;
  t.win.Blob = function (parts) { captured = parts.join(''); return new origBlob(parts); };
  click(t.doc, '#btnMenu'); click(t.doc, '#mJson');
  const d = JSON.parse(captured);
  eq(d.app, 'revier');
  eq(d.events.length, 1);
  ok(captured.indexOf('geheim') < 0, 'Schlüssel darf nicht im Backup stehen');
  ok(JSON.stringify(d).indexOf('secret') < 0, 'kein Schlüsselfeld');
});

await it('Zusammenführen ergänzt nur unbekannte Ereignisse', async function () {
  const mine = ev({id: 'a1', ts: day(3, 9, 0), typ: 'SPIEL', extra: {katze: 'Kater', dauerMinuten: 5}});
  const t = await bootWith({'revier.data': {version: 1, rev: 0, deleted: [], events: [mine]}});
  t.api.importJson({events: [
    Object.assign({}, mine, {dauerMinuten: 99}),
    ev({id: 'b2', ts: day(4, 9, 0), typ: 'SPIEL', extra: {katze: 'Katze'}})
  ]}, 'merge');
  eq(t.api.DATA.events.length, 2, 'ein Ereignis ergänzt');
  eq(t.api.DATA.events.filter(function (e) { return e.id === 'a1'; })[0].dauerMinuten, 5,
     'vorhandenes Ereignis bleibt unverändert');
});

await it('Ersetzen überschreibt den lokalen Stand', async function () {
  const t = await bootWith({'revier.data': {version: 1, rev: 0, deleted: [], events: [
    ev({id: 'a1', ts: day(3, 9, 0), typ: 'SPIEL'})]}});
  t.api.importJson({events: [ev({id: 'z9', ts: day(9, 9, 0), typ: 'BEOBACHTUNG', extra: {freitext: 'neu'}})]}, 'replace');
  eq(t.api.DATA.events.length, 1);
  eq(t.api.DATA.events[0].id, 'z9');
});

await it('gelöschte Ereignisse kommen beim Zusammenführen nicht zurück', async function () {
  const t = await bootWith({'revier.data': {version: 1, rev: 0,
    deleted: [{id: 'weg1', t: Date.now()}], events: []}});
  t.api.importJson({events: [ev({id: 'weg1', ts: day(3, 9, 0), typ: 'SPIEL'})]}, 'merge');
  eq(t.api.DATA.events.length, 0, 'bleibt gelöscht');
});

H.report();
})();
