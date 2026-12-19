// Mappa interattiva del GdR Italia 1970.
// Legge dati.json (versione giocatori, estratta dal database del bot con estrai_dati.py) e i file geografici accanto alla pagina.
// I dati Master stanno in master.cifrato: si aprono solo con la password del Master, decifrandoli nel browser.
// Il rilievo arriva in tempo reale dai dati di altitudine di Mapterhorn e l'ombreggiatura la calcola la scheda video.
{
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt = n => n == null ? '—' : Number(n).toLocaleString('it-IT');
const breve = n => n >= 1e6 ? (n / 1e6).toLocaleString('it-IT', {maximumFractionDigits: 1}) + ' mln' : fmt(n);
const mobile = () => matchMedia('(max-width:820px)').matches;
const BASE = new URL('.', location.href).href;

let MARI = {}, G = null, CART = '';
const ICONA = {Divisione: '⚔', Stormo: '✈', Flotta: '⚓', Armata: '★', "Corpo d'Armata": '✦'};
const TRATTATO = {alleanza: 'Alleanza', non_aggressione: 'Patto di non aggressione'};
const BREVE_TR = {alleanza: 'Alleanza', non_aggressione: 'Non aggressione'};

let D, P, E, V, R, L, mappa, pronta = false;
let turno = 0, proprietari = {}, evidenziata = null, selezionata = null, soci = new Map();
const faz = {}, prov = {}, centro = {};
const marcatori = {province: {}, nomi: {}, basi: [], capitali: [], forze: [], conquiste: [], mari: [], vicini: [], fazioni: []};
const livelli = [
  {id: 'fazioni', nome: 'Nomi delle fazioni', on: true},
  {id: 'capitali', nome: 'Capitali', on: true},
  {id: 'conquiste', nome: 'Conquiste recenti', on: true},
  {id: 'mari', nome: 'Zone di mare', on: true},
  {id: 'rilievo', nome: 'Rilievo', on: true},
  {id: 'forze', nome: 'Forze armate', on: true, master: true}
];
const stato = Object.fromEntries(livelli.map(l => [l.id, l.on]));
try { Object.assign(stato, JSON.parse(localStorage.getItem('mappa1970-livelli-3') || '{}')); } catch (e) {}
const citta = n => L?.citta?.[n]?.[0] || centro[n];
const ultimo = () => turno === D.storico.length - 1;

// giochi.json elenca i GDR disponibili; ognuno ha la sua cartella con dati, confini e rilievo
async function avvia() {
  const carica = u => fetch(u).then(r => { if (!r.ok) throw Error(u); return r.json(); });
  const giochi = await carica('giochi.json');
  G = giochi.find(g => '#' + g.id === location.hash) || giochi[0];
  CART = 'giochi/' + G.id + '/';
  MARI = G.mari || {};
  const sel = $('gdr');
  sel.innerHTML = giochi.map(g => `<option value="${esc(g.id)}">${esc(g.nome)}</option>`).join('');
  sel.value = G.id;
  sel.addEventListener('change', () => { location.hash = sel.value; location.reload(); });
  document.title = 'Mappa ' + G.nome;
  const nomi = ['dati.json', 'territori.geojson', 'confini.geojson', 'vicini.json', 'rivendicazioni.geojson', 'luoghi.json'];
  [D, P, E, V, R, L] = await Promise.all(nomi.map(u => carica(CART + u)));
  const pw = sessionStorage.getItem('master-' + G.id);
  if (pw) {
    try { D = await apriMaster(pw); } catch (e) { sessionStorage.removeItem('master-' + G.id); }
  }
  const master = D.versione === 'master';
  $('versione').textContent = master ? 'Master · esci' : 'Accesso Master';
  $('versione').className = 'etichetta' + (master ? '' : ' gioc');
  D.fazioni.forEach(f => faz[f.id] = f);
  D.province.forEach(p => prov[p.nome] = p);
  P.features.forEach(f => centro[f.properties.nome] = [f.properties.lx, f.properties.ly]);
  E.features.forEach((f, i) => f.id = i);
  if (!D.storico?.length) D.storico = [{data: D.data, proprietari: Object.fromEntries(D.province.map(p => [p.nome, p.fazione]))}];
  turno = D.storico.length - 1;
  proprietari = D.storico[turno].proprietari;
  $('data-gioco').textContent = D.data;
  creaMappa(master);
}

// Dati Master cifrati con AES-GCM; la chiave si ricava dalla password con PBKDF2 (SHA-256).
async function apriMaster(pw) {
  const r = await fetch(CART + 'master.cifrato');
  if (!r.ok) throw Error('dati Master assenti');
  const c = await r.json(), b64 = x => Uint8Array.from(atob(x), ch => ch.charCodeAt(0));
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey']);
  const chiave = await crypto.subtle.deriveKey({name: 'PBKDF2', salt: b64(c.sale), iterations: c.iterazioni, hash: 'SHA-256'},
    base, {name: 'AES-GCM', length: 256}, false, ['decrypt']);
  const chiaro = await crypto.subtle.decrypt({name: 'AES-GCM', iv: b64(c.iv)}, chiave, b64(c.dati));
  return JSON.parse(new TextDecoder().decode(chiaro));
}

function accessoMaster() {
  if (D.versione === 'master') { sessionStorage.removeItem('master-' + G.id); location.reload(); return; }
  const f = $('accesso');
  f.hidden = !f.hidden;
  if (!f.hidden) $('password').focus();
}
$('versione').addEventListener('click', accessoMaster);
$('accesso').addEventListener('submit', async e => {
  e.preventDefault();
  const pw = $('password').value, msg = $('accesso-msg');
  msg.textContent = 'Verifica…';
  try {
    await apriMaster(pw);
    sessionStorage.setItem('master-' + G.id, pw);
    location.reload();
  } catch (er) { msg.textContent = 'Password errata.'; $('password').select(); }
});

// Rilievo: tasselli di altitudine Mapterhorn (fino a z12 dal file mondiale, oltre dai file ad alta risoluzione).
const pmt = new pmtiles.Protocol();
maplibregl.addProtocol('pmtiles', pmt.tile);
let vuoto = null;
async function tasselloVuoto() {
  if (!vuoto) {
    const cv = document.createElement('canvas'); cv.width = cv.height = 512;
    const cx = cv.getContext('2d'); cx.fillStyle = 'rgb(128,0,0)'; cx.fillRect(0, 0, 512, 512);
    vuoto = new Promise(ok => cv.toBlob(b => ok(b.arrayBuffer()), 'image/png'));
  }
  return (await vuoto).slice(0);
}
maplibregl.addProtocol('mapterhorn', async (params, abort) => {
  const [z, x, y] = params.url.replace('mapterhorn://', '').split('/').map(Number);
  const file = z <= 12 ? 'planet' : `6-${x >> (z - 6)}-${y >> (z - 6)}`;
  try {
    const r = await pmt.tile({...params, url: `pmtiles://https://download.mapterhorn.com/${file}.pmtiles/${z}/${x}/${y}.webp`}, abort);
    return r.data ? r : {data: await tasselloVuoto()};
  } catch (e) { return {data: await tasselloVuoto()}; }
});

const MODO = ['coalesce', ['feature-state', 'modo'], 'n'];
const SOPRA = ['boolean', ['feature-state', 'sopra'], false];
const VIS = ['coalesce', ['feature-state', 'vis'], 0];

function creaMappa(master) {
  mappa = new maplibregl.Map({
    container: 'mappa', attributionControl: false, dragRotate: false, pitchWithRotate: false,
    bounds: G.vista, maxBounds: G.limiti, minZoom: 4, maxZoom: 15,
    style: {
      version: 8,
      sources: {
        dem: {type: 'raster-dem', tiles: ['mapterhorn://{z}/{x}/{y}'], tileSize: 512, encoding: 'terrarium', maxzoom: 12,
          attribution: '<a href="https://mapterhorn.com/attribution" target="_blank" rel="noopener">© Mapterhorn</a>'},
        vicini: {type: 'geojson', data: V.stati},
        prov: {type: 'geojson', data: P, promoteId: 'nome'},
        confini: {type: 'geojson', data: E},
        trattati: {type: 'geojson', data: {type: 'FeatureCollection', features: []}},
        riv: {type: 'geojson', data: R}
      },
      layers: [
        {id: 'fondo', type: 'background', paint: {'background-color': '#16263a'}},
        {id: 'terra-v', type: 'fill', source: 'vicini', paint: {'fill-color': '#26261f', 'fill-antialias': false}},
        {id: 'terra-p', type: 'fill', source: 'prov', paint: {'fill-color': '#2f2f28', 'fill-antialias': false}},
        {id: 'altimetria', type: 'color-relief', source: 'dem', paint: {
          'color-relief-opacity': 0.9,
          'color-relief-color': ['interpolate', ['linear'], ['elevation'],
            -50, 'rgba(0,0,0,0)', 0, 'rgba(0,0,0,0)', 1, '#2f2f28', 300, '#3a3930', 900, '#4b473c', 1800, '#5e584c', 2800, '#77716a', 3600, '#a19d97']}},
        {id: 'ombre', type: 'hillshade', source: 'dem', paint: {
          'hillshade-method': 'multidirectional',
          'hillshade-illumination-direction': [315, 270, 0, 225],
          'hillshade-illumination-altitude': [42, 42, 42, 42],
          'hillshade-highlight-color': ['rgba(255,246,228,.30)', 'rgba(255,246,228,.12)', 'rgba(255,246,228,.10)', 'rgba(255,246,228,.06)'],
          'hillshade-shadow-color': ['rgba(0,0,0,.55)', 'rgba(0,0,0,.25)', 'rgba(0,0,0,.18)', 'rgba(0,0,0,.12)'],
          'hillshade-exaggeration': ['interpolate', ['linear'], ['zoom'], 5, 0.75, 9, 0.6, 13, 0.45]}},
        {id: 'vicini-f', type: 'fill', source: 'vicini', paint: {'fill-color': '#05070a', 'fill-opacity': 0.3}},
        {id: 'vicini-l', type: 'line', source: 'vicini', paint: {'line-color': 'rgba(225,218,205,.38)', 'line-width': 0.9, 'line-dasharray': [3, 2]}},
        {id: 'prov-f', type: 'fill', source: 'prov', paint: {
          'fill-antialias': false,
          'fill-color': ['coalesce', ['feature-state', 'colore'], '#8a8a8a'],
          'fill-opacity': ['interpolate', ['linear'], ['zoom'],
            5, ['match', MODO, 'x', 0, 'p', 0.3, 's', ['case', SOPRA, 0.64, 0.48], ['case', SOPRA, 0.56, 0.42]],
            10, ['match', MODO, 'x', 0, 'p', 0.16, 's', ['case', SOPRA, 0.42, 0.3], ['case', SOPRA, 0.36, 0.26]]]}},
        {id: 'prov-l', type: 'line', source: 'prov', paint: {
          'line-color': 'rgba(255,255,255,.6)', 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 0.6, 10, 1.5],
          'line-opacity': ['match', MODO, 's', 1, 0]}},
        {id: 'confini-ombra', type: 'line', source: 'confini', layout: {'line-join': 'round', 'line-cap': 'round'}, paint: {
          'line-color': '#000', 'line-blur': 3, 'line-opacity': ['case', ['>', VIS, 0], 0.6, 0],
          'line-width': ['interpolate', ['linear'], ['zoom'], 5, 4, 10, 10]}},
        {id: 'confini', type: 'line', source: 'confini', layout: {'line-join': 'round', 'line-cap': 'round'}, paint: {
          'line-color': ['match', VIS, 2, '#7fe0a0', 3, '#9cc8ff', '#f3eee4'], 'line-opacity': ['case', ['>', VIS, 0], 0.95, 0],
          'line-width': ['interpolate', ['linear'], ['zoom'], 5, 1.4, 10, 3.2]}},
        {id: 'trattati', type: 'line', source: 'trattati', filter: ['==', ['get', 'tipo'], 'alleanza'], layout: {'line-cap': 'round'}, paint: {
          'line-color': '#7fe0a0', 'line-width': 2.6, 'line-opacity': 0.95}},
        {id: 'trattati-na', type: 'line', source: 'trattati', filter: ['!=', ['get', 'tipo'], 'alleanza'], paint: {
          'line-color': '#9cc8ff', 'line-width': 2.2, 'line-opacity': 0.95, 'line-dasharray': [2, 2]}},
        {id: 'prov-sel', type: 'line', source: 'prov', filter: ['==', ['get', 'nome'], ''], paint: {'line-color': '#ff5a3c', 'line-width': 3}}
      ]
    }
  });
  mappa.addControl(new maplibregl.AttributionControl({compact: true}), 'bottom-left');
  mappa.on('load', () => {
    pronta = true;
    aggiungiRivendicazioni();
    mappa.fitBounds(G.vista, {padding: paddingMappa(), animate: false});
    creaMarcatori(master);
    colora();
    applicaLivelli();
    $('attesa').classList.add('via');
  });
  // passaggio del mouse: senza selezione si illumina tutta la fazione, con una fazione scelta la singola provincia
  let sopra = [];
  const tip = $('suggerimento');
  const accendi = nomi => { sopra.forEach(n => mappa.setFeatureState({source: 'prov', id: n}, {sopra: false})); sopra = nomi; nomi.forEach(n => mappa.setFeatureState({source: 'prov', id: n}, {sopra: true})); };
  let ultimoSopra = null;
  mappa.on('mousemove', 'prov-f', e => {
    const n = e.features[0].properties.nome, o = proprietari[n], f = faz[o];
    const dentro = evidenziata != null && o === evidenziata;
    const chiave = dentro ? n : 'f' + o;
    if (chiave !== ultimoSopra) {
      ultimoSopra = chiave;
      accendi(dentro ? [n] : evidenziata == null ? Object.keys(proprietari).filter(x => proprietari[x] === o) : []);
      tip.innerHTML = dentro ? `<b>${esc(n)}</b>Clicca per la scheda della provincia`
        : `<b>${esc(f?.nome || 'Provincia neutrale')}</b>Clicca per vedere le province`;
    }
    mappa.getCanvas().style.cursor = 'pointer';
    tip.hidden = false;
    const x = e.originalEvent.clientX, y = e.originalEvent.clientY;
    tip.style.left = Math.min(x + 14, innerWidth - tip.offsetWidth - 8) + 'px';
    tip.style.top = (y + 16) + 'px';
  });
  mappa.on('mouseleave', 'prov-f', () => { accendi([]); ultimoSopra = null; tip.hidden = true; mappa.getCanvas().style.cursor = ''; });
  // clic: sul territorio di una fazione la sceglie; dentro la fazione scelta apre la provincia; fuori chiude
  mappa.on('click', e => {
    const f = mappa.queryRenderedFeatures(e.point, {layers: ['prov-f']})[0];
    tip.hidden = true; ultimoSopra = null;
    if (!f) { if (evidenziata != null || !$('scheda').hidden) chiudiScheda(); return; }
    const n = f.properties.nome, o = proprietari[n];
    if (o != null && o === evidenziata) apriProvincia(n); else if (o != null) apriFazione(o, false); else apriProvincia(n);
  });
  let attesa = 0;
  mappa.on('move', () => { if (!attesa) attesa = requestAnimationFrame(() => { attesa = 0; sistemaEtichette(); }); });
  mappa.on('zoom', zoomEtichette);
}

function paddingMappa() {
  const aperta = !$('scheda').hidden;
  if (mobile()) return {top: 130, bottom: aperta ? Math.round(innerHeight * 0.62) + 10 : 90, left: 10, right: 10};
  return {top: 150, bottom: 90, left: 40, right: aperta ? 410 : 40};
}

function marcatore(lngLat, html, classe, opzioni = {}) {
  const el = document.createElement('div');
  el.className = classe; el.innerHTML = html;
  return new maplibregl.Marker({element: el, anchor: 'center', ...opzioni}).setLngLat(lngLat);
}

function creaMarcatori(master) {
  V.etichette.features.forEach(f => marcatori.vicini.push(marcatore(f.geometry.coordinates, esc(f.properties.nome), 'ets').addTo(mappa)));
  Object.entries(MARI).forEach(([n, c]) => marcatori.mari.push(marcatore(c, esc(n), 'etm')));
  // capoluogo (puntino e nome), porti e aeroporti nella loro posizione reale: si vedono solo per la fazione scelta
  const apri = (m, n) => { m.getElement().addEventListener('click', ev => { ev.stopPropagation(); apriProvincia(n); }); m._prov = n; return m; };
  D.province.forEach(p => {
    const n = p.nome;
    marcatori.province[n] = apri(marcatore(citta(n), '', 'pt'), n);
    marcatori.nomi[n] = apri(marcatore(citta(n), esc(L?.citta?.[n]?.[1] || n), 'etp'), n);
    const basi = [...(p.porto ? (L?.porti?.[n] || [centro[n]]).map(c => [c, '⚓', p.porto]) : []),
                  ...(p.aeroporto ? (L?.aeroporti?.[n] || [centro[n]]).map(c => [c, '✈', p.aeroporto]) : [])];
    basi.forEach(([c, s, t]) => {
      const m = apri(marcatore(c, s, 'base' + (s === '⚓' ? ' porto' : '')), n);
      m.getElement().title = t;
      marcatori.basi.push(m);
    });
  });
  const viste = new Set();
  D.conquiste.forEach(c => {
    if (viste.has(c.provincia) || !centro[c.provincia]) return;
    viste.add(c.provincia);
    const m = marcatore(centro[c.provincia], '!', 'conq', {offset: [-22, -14]});
    m._prov = c.provincia;
    marcatori.conquiste.push(m);
  });
  if (master) creaForze();
  ridisegnaFazioni();
}

// Etichette delle fazioni al centro del territorio più esteso, e capitali con il loro nome
function ridisegnaFazioni() {
  [...marcatori.fazioni, ...marcatori.capitali].forEach(m => m.remove());
  marcatori.fazioni = []; marcatori.capitali = [];
  Object.values(marcatori.province).forEach(m => m.getElement().classList.remove('capitale'));
  Object.values(marcatori.nomi).forEach(m => m.getElement().classList.remove('capitale'));
  D.fazioni.forEach(f => {
    const mie = Object.keys(proprietari).filter(n => proprietari[n] === f.id);
    if (!mie.length) return;
    const fatte = new Set(); let migliore = [];
    mie.forEach(n => {
      if (fatte.has(n)) return;
      const gruppo = [], coda = [n]; fatte.add(n);
      while (coda.length) {
        const x = coda.pop(); gruppo.push(x);
        (prov[x]?.confinanti || []).forEach(y => { if (proprietari[y] === f.id && !fatte.has(y)) { fatte.add(y); coda.push(y); } });
      }
      if (gruppo.length > migliore.length) migliore = gruppo;
    });
    const mx = migliore.reduce((s, n) => s + centro[n][0], 0) / migliore.length;
    const my = migliore.reduce((s, n) => s + centro[n][1], 0) / migliore.length;
    const vicino = migliore.reduce((a, n) => ((centro[n][0] - mx) ** 2 + (centro[n][1] - my) ** 2) < ((centro[a][0] - mx) ** 2 + (centro[a][1] - my) ** 2) ? n : a);
    const m = marcatore([(centro[vicino][0] + mx) / 2, (centro[vicino][1] + my) / 2], `<span class="n">${esc(f.nome)}</span><span class="t"></span>`, 'etf');
    m._dim = 10 + Math.min(7, Math.sqrt(mie.length) * 1.5);
    m._fazione = f.id; m._peso = mie.length;
    marcatori.fazioni.push(m);
    if (f.capitale && proprietari[f.capitale] === f.id && centro[f.capitale]) {
      marcatori.province[f.capitale]?.getElement().classList.add('capitale');
      marcatori.nomi[f.capitale]?.getElement().classList.add('capitale');
      const c = marcatore(citta(f.capitale), `<span class="st">★</span><span class="cn">${esc(f.capitale)}</span>`, 'cap', {anchor: 'left', offset: [-7, 0]});
      c.getElement().title = `${f.capitale}, capitale di ${f.nome}`;
      c.getElement().addEventListener('click', ev => { ev.stopPropagation(); apriProvincia(f.capitale, false); });
      c._fazione = f.id;
      marcatori.capitali.push(c);
      marcatori.province[f.capitale]?.getElement().classList.add('capitale');
    }
  });
  marcatori.fazioni.sort((a, b) => b._peso - a._peso);
  applicaLivelli();
}

function creaForze() {
  const per = {};
  D.formazioni.forEach(f => {
    const luogo = MARI[f.provincia] || centro[f.provincia];
    if (!luogo) return;
    const k = f.provincia + '|' + f.fazione;
    (per[k] ||= {luogo: f.provincia, fazione: f.fazione, n: {}}).n[f.livello] = (per[k].n[f.livello] || 0) + 1;
  });
  const conta = {};
  Object.values(per).forEach(g => {
    const i = conta[g.luogo] = (conta[g.luogo] || 0) + 1;
    const f = faz[g.fazione];
    const testo = Object.entries(g.n).map(([l, n]) => `${ICONA[l] || '■'}${n}`).join(' ');
    const m = marcatore(MARI[g.luogo] || centro[g.luogo], esc(testo), 'segno', {offset: [0, 18 + (i - 1) * 20 + (MARI[g.luogo] ? 4 : 0)]});
    m.getElement().style.borderColor = f?.colore || '#888';
    m.getElement().title = `${f?.nome || ''}: forze a ${g.luogo}`;
    m.getElement().addEventListener('click', ev => { ev.stopPropagation(); MARI[g.luogo] ? apriMare(g.luogo) : apriProvincia(g.luogo); });
    m._luogo = g.luogo;
    marcatori.forze.push(m);
  });
}

function zoomEtichette() {
  const z = mappa.getZoom();
  marcatori.forze.forEach(m => m.getElement().style.display = z >= 5.6 ? '' : 'none');
  const k = Math.min(1.7, Math.max(0.75, 2 ** ((z - 5.6) / 2)));
  marcatori.fazioni.forEach(m => { const el = m.getElement(); el.style.opacity = z >= 8.5 ? 0.45 : ''; el.style.fontSize = (m._dim * k).toFixed(1) + 'px'; });
}

// Le etichette delle fazioni non devono mai coprire le capitali né altre etichette di fazione:
// se si sovrappongono, si spostano in su o in giù finché trovano posto.
function sistemaEtichette() {
  if (!pronta) return;
  const occupati = [];
  const pad = 4;
  const urta = r => occupati.some(o => r.left < o.right + pad && r.right > o.left - pad && r.top < o.bottom + pad && r.bottom > o.top - pad);
  const urtaStretto = r => occupati.some(o => r.left < o.right + 1 && r.right > o.left - 1 && r.top < o.bottom + 1 && r.bottom > o.top - 1);
  const fissi = [...marcatori.capitali, ...marcatori.conquiste, ...Object.values(marcatori.province)];
  fissi.forEach(m => { if (m._vis) occupati.push(m.getElement().getBoundingClientRect()); });
  marcatori.forze.forEach(m => { if (m._vis && m.getElement().style.display !== 'none') occupati.push(m.getElement().getBoundingClientRect()); });
  const sposta = (r0, dx, dy) => ({left: r0.left + dx, right: r0.right + dx, top: r0.top + dy, bottom: r0.bottom + dy});
  // porti e aeroporti: nella posizione giusta, o spostati di poco attorno se il posto è già preso
  const giro = [[0, 0]];
  for (const rag of [16, 26, 38]) for (let i = 0; i < 12; i++) giro.push([Math.round(rag * Math.cos(i * Math.PI / 6)), Math.round(rag * Math.sin(i * Math.PI / 6))]);
  marcatori.basi.forEach(m => {
    if (!m._vis) return;
    m.setOffset([0, 0]);
    const r0 = m.getElement().getBoundingClientRect();
    const ok = giro.find(([dx, dy]) => !urtaStretto(sposta(r0, dx, dy))) || [0, 0];
    m.setOffset(ok);
    occupati.push(m.getElement().getBoundingClientRect());
  });
  // nomi dei capoluoghi: accanto al puntino, dal lato libero; se non c'è posto il nome si nasconde
  Object.values(marcatori.nomi).forEach(m => {
    if (!m._vis) return;
    const el = m.getElement();
    m.setOffset([0, 0]); el.style.visibility = '';
    const r0 = el.getBoundingClientRect(), w = r0.width / 2 + 7, h = r0.height / 2 + 6;
    const cand = [[w, 0], [-w, 0], [0, -h], [0, h], [w, -h], [-w, -h], [w, h], [-w, h], [w + 10, 0], [-w - 10, 0], [0, -h - 10], [0, h + 10]];
    const ok = cand.find(([dx, dy]) => !urtaStretto(sposta(r0, dx, dy)));
    if (!ok) { el.style.visibility = 'hidden'; return; }
    m.setOffset(ok);
    occupati.push(el.getBoundingClientRect());
  });
  marcatori.fazioni.forEach(m => {
    if (!m._vis) return;
    m.setOffset([0, 0]);
    const r0 = m.getElement().getBoundingClientRect();
    const passo = Math.max(14, r0.height * 0.5);
    // posizioni candidate, dalla più vicina al punto giusto alla più lontana
    const cand = [];
    for (let dy = -6; dy <= 6; dy++) for (const dx of [0, -0.5, 0.5, -1, 1]) cand.push([dx * r0.width * 0.6, dy * passo]);
    cand.sort((a, b) => (a[0] ** 2 + a[1] ** 2) - (b[0] ** 2 + b[1] ** 2));
    let scelto = [0, 0];
    for (const [dx, dy] of cand) {
      if (!urta({left: r0.left + dx, right: r0.right + dx, top: r0.top + dy, bottom: r0.bottom + dy})) { scelto = [dx, dy]; break; }
    }
    m.setOffset(scelto);
    occupati.push(m.getElement().getBoundingClientRect());
  });
  // i nomi dei mari cedono il posto a tutto il resto
  marcatori.mari.forEach(m => { if (m._vis) m.getElement().style.visibility = urta(m.getElement().getBoundingClientRect()) ? 'hidden' : ''; });
}

// Fazioni con un patto in corso con quella scelta
function calcolaSoci() {
  soci = new Map();
  if (evidenziata == null || !ultimo()) return;
  (D.trattati || []).forEach(t => {
    if (t.a === evidenziata) soci.set(t.b, t.tipo);
    if (t.b === evidenziata) soci.set(t.a, t.tipo);
  });
}

function modo(id) {
  if (evidenziata == null) return 'n';
  if (id === evidenziata) return 's';
  return soci.has(id) ? 'p' : 'x';
}

function colora() {
  calcolaSoci();
  P.features.forEach(f => {
    const n = f.properties.nome, o = proprietari[n];
    mappa.setFeatureState({source: 'prov', id: n}, {colore: faz[o]?.colore || '#8a8a8a', modo: modo(o)});
  });
  E.features.forEach(f => {
    const a = proprietari[f.properties.a], b = proprietari[f.properties.b];
    let vis = 0;
    if (a !== b) {
      if (evidenziata == null || a === evidenziata || b === evidenziata) vis = 1;
      else if (soci.has(a) || soci.has(b)) vis = (soci.get(a) || soci.get(b)) === 'alleanza' ? 2 : 3;
    }
    mappa.setFeatureState({source: 'confini', id: f.id}, {vis});
  });
  const linee = [...soci.entries()].map(([id, tipo]) => {
    const a = faz[evidenziata], b = faz[id];
    if (!a || !b || !centro[a.capitale] || !centro[b.capitale]) return null;
    return {type: 'Feature', properties: {tipo}, geometry: {type: 'LineString', coordinates: arco(citta(a.capitale), citta(b.capitale))}};
  }).filter(Boolean);
  mappa.getSource('trattati').setData({type: 'FeatureCollection', features: linee});
  coloraRivendicazioni();
  applicaLivelli();
}

// Territori rivendicati dalla fazione scelta: tratteggio continuo (senza confini interni) e un unico contorno
const NESSUNA = ['==', ['get', 'fazione'], -1];
function tratteggio(colore) {
  const k = 24, cv = document.createElement('canvas'); cv.width = cv.height = k;
  const cx = cv.getContext('2d');
  cx.strokeStyle = colore; cx.globalAlpha = 0.85; cx.lineWidth = 3;
  for (const o of [-k, 0, k]) { cx.beginPath(); cx.moveTo(o, k); cx.lineTo(o + k, 0); cx.stroke(); }
  return cx.getImageData(0, 0, k, k);
}
function aggiungiRivendicazioni() {
  mappa.addImage('tratteggio', tratteggio('#ffffff'), {pixelRatio: 2});
  const opaco = ['case', ['boolean', ['feature-state', 'riv'], false], 1, 0];
  mappa.addLayer({id: 'riv-f', type: 'fill', source: 'prov', paint: {'fill-pattern': 'tratteggio', 'fill-opacity': opaco, 'fill-antialias': false}}, 'prov-l');
  mappa.addLayer({id: 'riv-x', type: 'fill', source: 'riv', filter: ['all', ['==', ['get', 'tipo'], 'extra'], NESSUNA], paint: {'fill-pattern': 'tratteggio', 'fill-antialias': false}}, 'prov-l');
  mappa.addLayer({id: 'riv-ombra', type: 'line', source: 'riv', filter: ['all', ['==', ['get', 'tipo'], 'contorno'], NESSUNA],
    layout: {'line-join': 'round'}, paint: {'line-color': '#000', 'line-opacity': 0.55, 'line-width': 4.5, 'line-blur': 1.5}}, 'prov-l');
  mappa.addLayer({id: 'riv-l', type: 'line', source: 'riv', filter: ['all', ['==', ['get', 'tipo'], 'contorno'], NESSUNA],
    layout: {'line-join': 'round'}, paint: {'line-color': '#fff', 'line-width': 2.2, 'line-dasharray': [2.5, 1.5]}}, 'prov-l');
}
function coloraRivendicazioni() {
  if (!mappa.getLayer('riv-f')) return;
  const r = evidenziata != null && D.rivendicazioni?.[evidenziata], dentro = new Set(r ? r.province : []);
  P.features.forEach(f => { const n = f.properties.nome; mappa.setFeatureState({source: 'prov', id: n}, {riv: dentro.has(n) && proprietari[n] !== evidenziata}); });
  const filtro = ['==', ['get', 'fazione'], r ? evidenziata : -1];
  mappa.setFilter('riv-x', ['all', ['==', ['get', 'tipo'], 'extra'], filtro]);
  mappa.setFilter('riv-l', ['all', ['==', ['get', 'tipo'], 'contorno'], filtro]);
  mappa.setFilter('riv-ombra', ['all', ['==', ['get', 'tipo'], 'contorno'], filtro]);
  if (r) {
    const c = faz[evidenziata]?.colore || '#ffffff';
    mappa.updateImage('tratteggio', tratteggio(c));
    mappa.setPaintProperty('riv-l', 'line-color', c);
  }
}

function arco(a, b) {
  const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, dx = b[0] - a[0], dy = b[1] - a[1];
  const c = [mx - dy * 0.18, my + dx * 0.18], pts = [];
  for (let t = 0; t <= 1.0001; t += 0.05) pts.push([(1 - t) ** 2 * a[0] + 2 * (1 - t) * t * c[0] + t * t * b[0], (1 - t) ** 2 * a[1] + 2 * (1 - t) * t * c[1] + t * t * b[1]]);
  return pts;
}

function applicaLivelli() {
  if (!pronta) return;
  const vis = (id, on) => mappa.getLayer(id) && mappa.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
  vis('altimetria', stato.rilievo); vis('ombre', stato.rilievo);
  const mostra = (m, on) => { m._vis = on; on ? m.addTo(mappa) : m.remove(); };
  const visibile = n => n == null || modo(proprietari[n]) !== 'x';
  marcatori.fazioni.forEach(m => {
    const md = modo(m._fazione);
    mostra(m, stato.fazioni && (md === 'n' || md === 'p'));
    const tipo = md === 'p' ? soci.get(m._fazione) : null;
    m.getElement().classList.toggle('all', tipo === 'alleanza');
    m.getElement().classList.toggle('na', !!tipo && tipo !== 'alleanza');
    m.getElement().querySelector('.t').textContent = tipo ? BREVE_TR[tipo] || tipo : '';
  });
  marcatori.capitali.forEach(m => mostra(m, stato.capitali && modo(m._fazione) !== 'x'));
  const mostraProv = n => (evidenziata != null && proprietari[n] === evidenziata) || n === selezionata;
  D.province.forEach(p => {
    const cap = marcatori.province[p.nome].getElement().classList.contains('capitale') && stato.capitali;
    mostra(marcatori.province[p.nome], mostraProv(p.nome) && !cap);
    mostra(marcatori.nomi[p.nome], mostraProv(p.nome) && !cap);
  });
  marcatori.basi.forEach(m => mostra(m, mostraProv(m._prov)));
  marcatori.mari.forEach(m => mostra(m, stato.mari));
  marcatori.conquiste.forEach(m => mostra(m, stato.conquiste && ultimo() && visibile(m._prov)));
  marcatori.forze.forEach(m => mostra(m, stato.forze && ultimo() && D.versione === 'master' && (MARI[m._luogo] || visibile(m._luogo))));
  zoomEtichette();
  sistemaEtichette();
}

function disegnaLivelli() {
  const master = D.versione === 'master';
  $('livelli').innerHTML = livelli.filter(l => !l.master || master).map(l =>
    `<label><input type="checkbox" id="liv-${l.id}" ${stato[l.id] ? 'checked' : ''}> ${esc(l.nome)}</label>`).join('') +
    `<p class="gruppo">Clicca su una fazione per vederne le province, i patti e (a tratteggio) i territori rivendicati; clicca sul mare per tornare alla vista generale.${master ? ' ⚔ divisioni, ✈ stormi, ⚓ flotte.' : ''}</p>`;
  livelli.forEach(l => $('liv-' + l.id)?.addEventListener('change', e => {
    stato[l.id] = e.target.checked;
    try { localStorage.setItem('mappa1970-livelli-3', JSON.stringify(stato)); } catch (er) {}
    applicaLivelli();
  }));
}

function chipProvincia(n) {
  const f = faz[proprietari[n]];
  return `<button class="chip" data-p="${esc(n)}"><span class="campione" style="background:${esc(f?.colore || '#888')}"></span>${esc(n)}</button>`;
}
function chipFazione(id, extra = '') {
  const f = faz[id];
  return f ? `<button class="chip" data-f="${f.id}"><span class="campione" style="background:${esc(f.colore)}"></span>${esc(f.nome)}${extra}</button>` : '';
}
function unita(f) {
  if (!f.unita.length) return '<span class="min">Nessun reparto assegnato</span>';
  return '<span class="min">' + f.unita.sort((a, b) => b.q - a.q).map(u => `${fmt(u.q)} ${esc(u.tipo)}`).join(' · ') + '</span>';
}
function rigaForza(f, conFazione) {
  const fz = faz[f.fazione];
  return `<li class="forz"><span class="campione" style="background:${esc(fz?.colore || '#888')}"></span><div>
    <b>${ICONA[f.livello] || ''} ${esc(f.nome)}</b> <span class="min">${esc(f.livello)} · ${esc(f.stato)}${f.destinazione ? ' → ' + esc(f.destinazione) : ''}${conFazione ? ' · ' + esc(fz?.nome || '') : ''}${!conFazione && f.provincia !== 'Non dislocata' ? ' · ' + esc(f.provincia) : ''}</span><br>${unita(f)}</div></li>`;
}

function mostraScheda(html) {
  $('contenuto-scheda').innerHTML = html;
  $('scheda').hidden = false; $('scheda').scrollTop = 0;
  document.body.classList.add('con-scheda');
  $('contenuto-scheda').querySelectorAll('[data-p]').forEach(b => b.addEventListener('click', () => apriProvincia(b.dataset.p, true)));
  $('contenuto-scheda').querySelectorAll('[data-f]').forEach(b => b.addEventListener('click', () => apriFazione(+b.dataset.f, true)));
}

function scegliFazione(id) {
  if (evidenziata === id) return;
  evidenziata = id;
  colora();
}

function apriProvincia(n, vola) {
  const p = prov[n]; if (!p) return;
  selezionata = n;
  scegliFazione(proprietari[n] ?? null);
  mappa.setFilter('prov-sel', ['==', ['get', 'nome'], n]);
  applicaLivelli();
  const f = faz[proprietari[n]];
  const conq = D.conquiste.filter(c => c.provincia === n);
  const forze = D.versione === 'master' && ultimo() ? D.formazioni.filter(x => x.provincia === n) : [];
  mostraScheda(`
    <p class="sopra">${esc(p.regione)}${ultimo() ? '' : ' · ' + esc(D.storico[turno].data)}</p>
    <h2>${esc(n)}</h2>
    <button class="proprietario" ${f ? `data-f="${f.id}"` : ''}><span class="campione" style="background:${esc(f?.colore || '#888')}"></span>
      <span>${f ? esc(f.nome) : 'Provincia neutrale'}${f?.capitale === n ? ' · <b>capitale</b>' : ''}</span></button>
    <div class="cifre"><div><b>${breve(p.popolazione)}</b><span>abitanti</span></div><div><b>${fmt(p.industria)}</b><span>industria</span></div><div><b>${fmt(p.fabbriche_militari)}</b><span>fabbriche militari</span></div></div>
    <dl class="dati"><dt>Aeroporto</dt><dd>${esc(p.aeroporto || '—')}</dd><dt>Porto</dt><dd>${esc(p.porto || '—')}</dd></dl>
    ${conq.length ? `<h3>Conquiste recenti</h3><ul class="lista">${conq.map(c => `<li>${esc(c.data)}: presa da <b>${esc(c.da)}</b> con ${esc(c.con)}<br><span class="min">tolta a ${esc(faz[c.perdente]?.nome || '?')}</span></li>`).join('')}</ul>` : ''}
    ${forze.length ? `<h3>Forze schierate (${forze.length})</h3><ul class="lista segreto">${forze.map(x => rigaForza(x, true)).join('')}</ul>` : ''}
    <h3>Confina con</h3><div>${p.confinanti.map(chipProvincia).join('')}</div>`);
  if (vola) mappa.flyTo({center: centro[n], zoom: Math.max(mappa.getZoom(), 7), padding: paddingMappa(), essential: true});
}

function apriMare(n) {
  selezionata = null; mappa.setFilter('prov-sel', ['==', ['get', 'nome'], '']);
  const forze = D.formazioni.filter(x => x.provincia === n);
  mostraScheda(`<p class="sopra">Zona di mare</p><h2>${esc(n)}</h2><h3>Forze presenti (${forze.length})</h3><ul class="lista segreto">${forze.map(x => rigaForza(x, true)).join('')}</ul>`);
}

function apriFazione(id, vola) {
  const f = faz[id]; if (!f) return;
  selezionata = null;
  mappa.setFilter('prov-sel', ['==', ['get', 'nome'], '']);
  scegliFazione(id);
  applicaLivelli();
  const mie = Object.keys(proprietari).filter(n => proprietari[n] === id).sort();
  const pop = mie.reduce((s, n) => s + (prov[n]?.popolazione || 0), 0);
  const ind = mie.reduce((s, n) => s + (prov[n]?.industria || 0), 0);
  const tr = [...soci.entries()];
  const master = D.versione === 'master';
  let var_ = '';
  if (f.classifica && f.classifica_prima) {
    const d = f.classifica_prima - f.classifica;
    var_ = d > 0 ? ` <span class="min">▲ ${d}</span>` : d < 0 ? ` <span class="min">▼ ${-d}</span>` : ' <span class="min">stabile</span>';
  }
  const dal = altro => (D.trattati || []).find(t => (t.a === id && t.b === altro) || (t.b === id && t.a === altro))?.dal || '';
  let segreto = '';
  if (master) {
    const s = f._segreto || {};
    const acc = D.accordi.filter(a => a.a === id || a.b === id);
    const forze = D.formazioni.filter(x => x.fazione === id);
    segreto = `<h3>Riservato al Master</h3><dl class="dati segreto"><dt>Tesoreria</dt><dd>${fmt(s.tesoreria)} Mln</dd><dt>Manpower</dt><dd>${fmt(s.manpower)}</dd><dt>Coscrizione</dt><dd>${esc(s.legge || '—')}</dd></dl>
      ${acc.length ? `<h3>Accordi in vigore (${acc.length})</h3><ul class="lista segreto">${acc.map(a => `<li><b>#${a.id}</b> con ${esc(faz[a.a === id ? a.b : a.a]?.nome || '?')} <span class="min">· dal ${esc(a.dal)}${a.scade ? ' · scade ' + esc(a.scade) : ''}</span><br><span class="min">${esc(a.testo.slice(0, 220))}${a.testo.length > 220 ? '…' : ''}</span></li>`).join('')}</ul>` : ''}
      <h3>Formazioni (${forze.length})</h3><ul class="lista segreto">${forze.map(x => rigaForza(x, false)).join('')}</ul>`;
  }
  mostraScheda(`
    <p class="sopra">${esc(f.governo || '')}</p>
    <h2>${esc(f.nome)}</h2>
    <div class="cifre"><div><b>${mie.length}</b><span>province</span></div><div><b>${breve(pop)}</b><span>abitanti</span></div><div><b>${fmt(ind)}</b><span>industria</span></div></div>
    <dl class="dati">
      <dt>Capitale</dt><dd>${f.capitale ? chipProvincia(f.capitale) : '—'}</dd>
      <dt>Stabilità</dt><dd>${f.stabilita ?? '—'}%<div class="barra"><i style="width:${Math.max(0, Math.min(100, f.stabilita || 0))}%;background:${esc(f.colore)}"></i></div></dd>
      <dt>Classifica</dt><dd>${f.classifica ? f.classifica + 'º' + var_ : 'non in classifica'}</dd>
      <dt>Allineamento</dt><dd>${esc(f.allineamento || '—')}</dd>
      <dt>Ideologia</dt><dd>${esc(f.ideologia || '—')}</dd>
      ${D.rivendicazioni?.[f.id] ? `<dt>Rivendica</dt><dd>${esc(D.rivendicazioni[f.id].testo)}</dd>` : ''}
      ${f.obiettivo ? `<dt>Obiettivo</dt><dd>${esc(f.obiettivo)}</dd>` : ''}
    </dl>
    <h3>Patti e alleanze</h3>${tr.length ? `<ul class="lista">${tr.map(([altro, tipo]) => `<li><i class="linea ${tipo === 'alleanza' ? 'all' : 'na'}"></i> ${chipFazione(altro)}<br><span class="min">${esc(TRATTATO[tipo] || tipo)}${dal(altro) ? ' dal ' + esc(dal(altro)) : ''}</span></li>`).join('')}</ul>` : '<p class="min">Nessun patto in vigore.</p>'}
    <h3>Province (${mie.length})</h3><div>${mie.map(chipProvincia).join('')}</div>
    ${segreto}`);
  if (vola && mie.length) {
    const b = new maplibregl.LngLatBounds();
    [id, ...soci.keys()].forEach(pid => Object.keys(proprietari).filter(n => proprietari[n] === pid).forEach(n => b.extend(centro[n])));
    mappa.fitBounds(b, {padding: paddingMappa(), maxZoom: 6.8, essential: true});
  }
}

function chiudiScheda() {
  $('scheda').hidden = true; document.body.classList.remove('con-scheda');
  selezionata = null; mappa.setFilter('prov-sel', ['==', ['get', 'nome'], '']);
  evidenziata = null; colora();
}

function impostaTurni() {
  const n = D.storico.length;
  $('turni').hidden = false;
  [$('turno'), $('turno-prec'), $('turno-succ')].forEach(el => el.disabled = n < 2);
  $('turno').max = n - 1; $('turno').value = turno;
  $('tacche').innerHTML = D.storico.map(s => `<span>${esc(s.data.replace(/^(\S{3})\S*/, '$1'))}</span>`).join('');
  const vai = i => {
    turno = Math.max(0, Math.min(n - 1, i)); $('turno').value = turno;
    proprietari = D.storico[turno].proprietari;
    $('turno-data').textContent = D.storico[turno].data;
    $('data-gioco').textContent = turno === n - 1 ? D.data : 'Confini di ' + D.storico[turno].data;
    ridisegnaFazioni(); colora();
    if (selezionata) apriProvincia(selezionata); else if (evidenziata != null) apriFazione(evidenziata);
  };
  $('turno-data').textContent = D.storico[turno].data;
  $('turno').addEventListener('input', e => vai(+e.target.value));
  $('turno-prec').addEventListener('click', () => vai(turno - 1));
  $('turno-succ').addEventListener('click', () => vai(turno + 1));
  addEventListener('keydown', e => {
    if (e.target.closest('input,textarea')) return;
    if (e.key === 'ArrowLeft') vai(turno - 1);
    if (e.key === 'ArrowRight') vai(turno + 1);
  });
}

function impostaRicerca() {
  const ris = $('risultati');
  $('cerca').addEventListener('input', e => {
    const q = e.target.value.trim().toLowerCase();
    if (!q) { ris.hidden = true; return; }
    const pr = D.province.filter(p => p.nome.toLowerCase().includes(q)).slice(0, 8);
    const fz = D.fazioni.filter(f => f.nome.toLowerCase().includes(q)).slice(0, 4);
    ris.innerHTML = [...fz.map(f => `<li><button data-f="${f.id}"><span class="campione" style="background:${esc(f.colore)}"></span>${esc(f.nome)}</button></li>`),
      ...pr.map(p => `<li><button data-p="${esc(p.nome)}"><span class="campione" style="background:${esc(faz[proprietari[p.nome]]?.colore || '#888')}"></span>${esc(p.nome)} <span class="min">${esc(p.regione)}</span></button></li>`)].join('') || '<li class="min" style="padding:8px 10px">Nessun risultato</li>';
    ris.hidden = false;
    ris.querySelectorAll('[data-p]').forEach(b => b.addEventListener('click', () => { apriProvincia(b.dataset.p, true); ris.hidden = true; $('cerca').value = ''; }));
    ris.querySelectorAll('[data-f]').forEach(b => b.addEventListener('click', () => { apriFazione(+b.dataset.f, true); ris.hidden = true; $('cerca').value = ''; }));
  });
  $('cerca').addEventListener('keydown', e => { if (e.key === 'Enter') ris.querySelector('button')?.click(); });
}

$('chiudi-scheda').addEventListener('click', chiudiScheda);
$('apri-livelli').addEventListener('click', () => {
  const l = $('livelli'); l.hidden = !l.hidden; $('apri-livelli').setAttribute('aria-expanded', String(!l.hidden));
});
addEventListener('keydown', e => { if (e.key === 'Escape' && !$('scheda').hidden) chiudiScheda(); });

avvia().then(() => { disegnaLivelli(); impostaRicerca(); impostaTurni(); })
  .catch(err => { $('attesa').textContent = 'Non riesco a caricare la mappa: ' + err.message; });
}
