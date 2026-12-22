// Oberfläche. Der gesamte Zustand liegt in Z und im localStorage dieses Browsers.
// Z: {v:1, quelle:{datum, ects, schnitt} | null, beispiel, wf, ziel, fertig:[Leistung], plaene:[{id, name, annahme, offen:[Leistung]}], plan, bis}
// Bestandene Leistungen gelten in allen Plänen, offene gehören zu einem Plan. t:1 = aus dem Transcript.
{
const R = Regeln, SPEICHER = "notenrechner-mannheim-v1";
const $ = s => document.querySelector(s);
const setze = (s, t) => { $(s).textContent = t; };
const f1 = g => (g / 100).toFixed(1).replace(".", ","), f2 = g => (g / 100).toFixed(2).replace(".", ","), f3 = g => (g / 100).toFixed(3).replace(".", ",");
const zahl = n => String(Math.round(n * 100) / 100).replace(".", ",");
let nr = 0;
const neueId = () => "k" + Date.now().toString(36) + (nr++).toString(36) + Math.random().toString(36).slice(2, 5);
const jetzt = () => R.semJetzt(new Date());
const BEREICH = new Map(R.BEREICHE);
const optionen = (liste) => liste.map(([v, t]) => { const o = document.createElement("option"); o.value = v; o.textContent = t; return o; });

let Z = null, zuletzt = "null", sensId = null, sensKey = "", toastUhr = 0, wartet = null;
const verlauf = [], zeilen = new Map(), zu = new Set(), bekannt = new Set();
const groups = $("#groups"), datei = $("#datei");
const plan = () => Z.plaene.find(p => p.id === Z.plan) || Z.plaene[0];
const finde = id => Z.fertig.find(c => c.id === id) || plan().offen.find(c => c.id === id);

/* Speichern, Rückgängig */
const foto = () => JSON.stringify(Z);
function speichern() { try { Z ? localStorage.setItem(SPEICHER, foto()) : localStorage.removeItem(SPEICHER); return true; } catch { return false; } }
function merken() {
  const f = foto();
  if (f !== zuletzt) { verlauf.push(zuletzt); if (verlauf.length > 80) verlauf.shift(); zuletzt = f; }
}
function geaendert(schritt = true) { if (schritt) merken(); const ok = speichern(); zeichnen(); setze("#save", ok ? "Im Browser gespeichert" : "Speichern im Browser nicht möglich. „Daten kopieren“ sichert den Stand."); }
function rueckgaengig() {
  if (!verlauf.length) return;
  Z = JSON.parse(verlauf.pop()); zuletzt = foto(); $("#toast").hidden = true;
  speichern(); zeigen();
}

/* Daten prüfen: gilt für localStorage und eingefügten Text */
function kursSauber(x, ids) {
  if (!x || typeof x !== "object") return null;
  let id = typeof x.id === "string" && /^[\w-]{1,40}$/.test(x.id) ? x.id : neueId();
  if (ids.has(id)) id = neueId();
  ids.add(id);
  const note = v => (v === "P" ? "P" : Number.isInteger(v) && v >= 100 && v <= 400 ? v : null);
  return { id, sem: /^20\d\d[HF]$/.test(x.sem) ? x.sem : jetzt(), name: String(x.name ?? "").slice(0, 160), area: BEREICH.has(x.area) ? x.area : "MAN",
    ects: Math.max(0, Math.min(60, Math.round((Number(x.ects) || 0) * 100) / 100)), grade: note(x.grade), exp: note(x.exp), on: x.on !== false, intl: x.intl === true, ...(x.t ? { t: 1 } : {}) };
}
function sauber(d) {
  if (!d || d.v !== 1 || !Array.isArray(d.fertig) || !Array.isArray(d.plaene) || !d.plaene.length) return null;
  const liste = l => { const ids = new Set(); return (Array.isArray(l) ? l : []).map(c => kursSauber(c, ids)).filter(Boolean); };
  const n = (v, sonst) => (Number.isInteger(v) && v >= 100 && v <= 400 ? v : sonst);
  const q = d.quelle && typeof d.quelle === "object" ? { datum: /^\d{4}-\d\d-\d\d$/.test(d.quelle.datum) ? d.quelle.datum : null, ects: Number(d.quelle.ects) || null, schnitt: n(d.quelle.schnitt, null) } : null;
  const plaene = d.plaene.slice(0, 12).map((p, i) => ({ id: "p" + i + neueId(), name: String(p?.name || "Plan " + (i + 1)).slice(0, 40), annahme: n(p?.annahme, 200), offen: liste(p?.offen).filter(c => c.grade == null), alt: p?.id }));
  const plan = (plaene.find(p => p.alt === d.plan) || plaene[0]).id;
  plaene.forEach(p => delete p.alt);
  return { v: 1, quelle: q, beispiel: d.beispiel === true, wf: R.WAHLFAECHER.some(w => w[0] === d.wf) ? d.wf : null, ziel: n(d.ziel, 150), fertig: liste(d.fertig).filter(c => c.grade != null), plaene, plan, bis: /^20\d\d[HF]$/.test(d.bis) ? d.bis : null };
}

/* Transcript übernehmen */
function uebernehmen(res, mehr = {}) {
  const leistung = c => ({ id: neueId(), sem: c.sem, name: c.name, area: c.area, ects: c.ects, grade: c.grade, exp: null, on: true, intl: !!c.intl, t: 1 });
  const fertig = res.kurse.filter(c => c.grade != null).map(leistung);
  const laufend = res.kurse.filter(c => c.grade == null).map(c => { const { t, ...k } = leistung(c); return k; });
  const quelle = { datum: res.datum, ects: res.ects, schnitt: res.schnitt };
  const erledigt = c => fertig.some(f => R.gleich(f, c) || (f.area === "MA" && c.area === "MA"));
  if (Z && !Z.beispiel && !mehr.neu) {
    // Neueres Transcript: Pläne behalten, bestandene Kurse daraus entfernen, selbst eingetragene Noten behalten
    Z.fertig = [...fertig, ...Z.fertig.filter(c => !c.t && !erledigt(c))];
    for (const p of Z.plaene) p.offen = [...p.offen.filter(c => !erledigt(c)), ...laufend.filter(c => !p.offen.some(o => R.gleich(o, c))).map(c => ({ ...c, id: neueId() }))];
    Z.quelle = quelle; Z.wf = res.wahlfach || Z.wf;
  } else {
    const s = R.schnitt(fertig.map(c => ({ area: c.area, ects: c.ects, g: c.grade }))), wf = res.wahlfach || null;
    const annahme = s ? R.naechste(s.roh) : 200, id = neueId();
    const offen = [...laufend, ...R.startplan([...fertig, ...laufend], jetzt(), KATALOG, wf, neueId)];
    const best = R.auswerten(fertig, offen, wf, annahme, 150).best;
    // Ziel: 1,5 (sehr gut). Ist das nicht mehr erreichbar, den heutigen Schnitt halten.
    Z = { v: 1, quelle: res.kurse.length ? quelle : null, beispiel: false, wf, ziel: s && best && best.g > 150 ? s.g : 150, fertig, plaene: [{ id, name: "Plan 1", annahme, offen }], plan: id, bis: null, ...mehr.zustand };
    zu.clear(); bekannt.clear();
  }
  geaendert(); zeigen();
}

const FEHLER = {
  pdf: "Die Datei ist kein lesbares PDF.",
  passwort: "Das PDF ist mit einem Passwort geschützt und kann nicht gelesen werden.",
  leer: "Das PDF enthält keinen Text, vermutlich ein Scan oder Foto. Benötigt wird das Original-PDF aus dem Portal².",
  keine: "Im PDF wurden keine Leistungen gefunden. Benötigt wird das Transcript of Records der Universität Mannheim.",
  programm: "Das Transcript gehört offenbar nicht zum Mannheim Master in Management. Die Regeln passen dann nicht.",
  lib: "Der PDF-Leser konnte nicht geladen werden. Bitte die Seite neu laden.",
};
function melden(k) {
  const t = k ? FEHLER[k] : "";
  if ($("#app").hidden) { setze("#fehler", t); $("#fehler").hidden = !k; $("#trotzdem").hidden = k !== "programm"; }
  else if (k) toast(t, false);
}
async function laden(f) {
  if (!f) return;
  melden(null); wartet = null;
  document.body.classList.add("liest"); setze("#ablage", "Wird gelesen …");
  try {
    if (f.size > 20e6) throw { k: "pdf" };
    await Transcript.bibliothek().catch(() => { throw { k: "lib" }; });
    const seiten = await Transcript.pdfSeiten(new Uint8Array(await f.arrayBuffer()));
    const res = Transcript.auslesen(seiten);
    if (res.fehler) melden(res.fehler);
    else if (!res.programm) { wartet = res; melden("programm"); }
    else uebernehmen(res);
  } catch (e) { melden(e?.k || (e?.name === "PasswordException" ? "passwort" : "pdf")); }
  document.body.classList.remove("liest"); setze("#ablage", "PDF hier ablegen"); datei.value = "";
}

const anzahl = n => n + (n === 1 ? " Leistung" : " Leistungen");
function beispiel() {
  const j = jetzt(), s1 = R.semPlus(j, -2), s2 = R.semPlus(j, -1);
  const [h, f] = s1[4] === "H" ? [s1, s2] : [s2, s1];
  const k = (code, sem, grade) => { const x = KATALOG.find(x => x[0] === code); return { name: x[0] + " " + x[1], sem, area: x[2], ects: x[3], grade }; };
  const kurse = [k("CC 5040", h, 170), k("CC 5020", h, 200), k("BE 5100", h, 230), k("MAN 6300", h, 130), k("FIN 5000", h, 200), k("CC 5010", f, 170), k("BE 5110", f, 200), k("MAN 6900", f, 130), k("IS 6070", f, 170), k("FIN 6040", f, "P"),
    { name: "Arbeits- und Organisationspsychologie", sem: h, area: "WF", ects: 4, grade: 170 }, { name: "Sozialpsychologie I", sem: f, area: "WF", ects: 4, grade: 200 }];
  uebernehmen({ kurse, datum: null, ects: null, schnitt: null, wahlfach: "PSY" }, { neu: true, zustand: { quelle: null, beispiel: true } });
  for (const c of Z.fertig) delete c.t;
  const p = plan(), o = (name, sem, area, ects, exp, intl = false) => ({ id: neueId(), sem, name, area, ects, grade: null, exp, on: true, intl });
  const naechstes = R.semPlus(j, 1), kat = (code, sem, exp) => { const c = k(code, sem, null); return o(c.name, sem, c.area, c.ects, exp); };
  p.offen.push(kat("MAN 7500", j, 130), o(j[4] === "H" ? "Konsumentenpsychologie" : "Sozialpsychologie II", j, "WF", 4, null));
  p.name = "Mannheim"; p.offen.push(kat("IS 7030", naechstes, null), kat("MKT 7100", naechstes, null));
  const b = { ...p, id: neueId(), name: "Auslandssemester", offen: p.offen.slice(0, -2).map(c => ({ ...c })) };
  b.offen.push(o("MAN 5500 International Course – Management: Global Strategy", naechstes, "MAN", 7.5, 130, true), o("MKT 5500 International Course – Marketing & Sales: Brand Management", naechstes, "MKT", 7.5, 170, true), o("FIN 5500 International Course – Banking, Finance and Insurance: Risk Management", naechstes, "FIN", 7.5, 170, true));
  Z.plaene.push(b); zuletzt = "null"; verlauf.length = 0; merken(); verlauf.length = 0; speichern(); zeigen();
}

/* Ansicht wechseln */
function zeigen() {
  $("#start").hidden = !!Z; $("#app").hidden = !Z;
  if (Z) zeichnen(); else { melden(null); setze("#ablage", "PDF hier ablegen"); }
}

/* Tabelle */
const PFEIL = `<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M1 3l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>`;
const NOTEN_OPT = R.NOTEN.map(g => `<option value="${g}">${f1(g)}</option>`).join("");
const ZEILE = `<label class="o" title="Im Plan berücksichtigen"><input data-f="on" type="checkbox" aria-label="Im Plan berücksichtigen"></label>
<span class="n"><textarea data-f="name" rows="1" autocomplete="off" spellcheck="false" placeholder="Kurs suchen oder eintragen" aria-label="Leistung" role="combobox" aria-expanded="false" aria-controls="liste" aria-autocomplete="list"></textarea><span class="tag">Ausland</span></span>
<label class="a"><select data-f="area" aria-label="Bereich">${R.BEREICHE.map(([k, l]) => `<option value="${k}">${l}</option>`).join("")}</select></label>
<label class="e"><span class="cap">ECTS</span><input data-f="ects" type="number" min="0.5" max="60" step="0.5" inputmode="decimal" aria-label="ECTS"></label>
<label class="g"><span class="cap">Note</span><select data-f="grade" aria-label="Note"><option value="">offen</option>${NOTEN_OPT}<option value="P">bestanden</option></select></label>
<label class="p"><span class="cap">Erwartet</span><select data-f="exp" aria-label="Erwartete Note"><option value=""></option>${NOTEN_OPT}<option value="P">unbenotet</option></select></label>
<span class="m" title="Semester ändern"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2v12M4.5 5.5L8 2l3.5 3.5M4.5 10.5L8 14l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.5"/></svg><select data-f="sem" aria-label="Semester ändern"></select></span>
<button type="button" class="x" data-act="del" aria-label="Leistung entfernen" title="Entfernen">×</button>`;

function neueZeile(c) {
  const r = document.createElement("div");
  r.className = "row"; r.dataset.id = c.id; r.innerHTML = ZEILE;
  for (const el of r.querySelectorAll("[data-f]")) el.id = el.dataset.f + "-" + c.id;
  return r;
}
function fuellen(r, c, sems) {
  const fertig = c.grade != null, q = f => r.querySelector(`[data-f="${f}"]`);
  const wert = (el, v) => { if (el !== document.activeElement && el.value !== v) el.value = v; };
  // Noten anderer Fakultäten können zwischen den üblichen Stufen liegen
  for (const f of ["grade", "exp"]) { const v = c[f]; if (Number.isInteger(v) && !q(f).querySelector(`option[value="${v}"]`)) { const [o] = optionen([[v, f1(v)]]); q(f).insertBefore(o, q(f).lastElementChild); } }
  q("exp").options[0].textContent = "Annahme " + f1(plan().annahme);
  q("on").checked = c.on !== false;
  wert(q("name"), c.name); wert(q("ects"), c.ects ? String(c.ects) : "");
  q("area").value = c.area; q("grade").value = c.grade ?? ""; q("exp").value = c.exp ?? "";
  q("name").title = c.name;
  const s = q("sem"), key = sems.join();
  if (s.dataset.k !== key) { s.replaceChildren(...optionen(sems.map(k => [k, R.semName(k)]))); s.dataset.k = key; }
  s.value = c.sem;
  q("exp").classList.toggle("std", c.exp == null);
  r.classList.toggle("done", fertig); r.classList.toggle("off", !fertig && c.on === false); r.classList.toggle("intl", c.intl);
}
// Namensfelder so hoch wie ihr Text, damit lange Kursnamen ganz lesbar sind
function hoehen() {
  const felder = [...groups.querySelectorAll('.sem:not(.closed) textarea')];
  for (const t of felder) t.style.height = "";
  const h = felder.map(t => t.scrollHeight);
  felder.forEach((t, i) => { if (h[i] > 44) t.style.height = h[i] + 2 + "px"; });
}
function semesterListe() {
  const j = jetzt(), w = [...Z.fertig, ...plan().offen].map(c => R.semWert(c.sem)).concat(R.semWert(j), Z.bis ? R.semWert(Z.bis) : []);
  const out = [];
  for (let s = Math.min(...w); s <= Math.max(...w); s += 0.5) out.push(R.semKey(s));
  return out;
}
function tabelle() {
  const sems = semesterListe(), j = R.semWert(jetzt()), wahl = [...sems, R.semPlus(sems.at(-1), 1)], alle = [...Z.fertig, ...plan().offen], da = new Set();
  const fokus = document.activeElement?.id;
  for (const s of [...groups.children]) if (!sems.includes(s.dataset.sem)) s.remove();
  sems.forEach((k, i) => {
    let sec = groups.querySelector(`[data-sem="${k}"]`);
    if (!sec) {
      sec = document.createElement("section"); sec.className = "sem"; sec.dataset.sem = k;
      sec.innerHTML = `<button class="sh" type="button" data-act="auf"><span class="st">${R.semName(k)}</span><span class="ss"></span><span class="se"></span>${PFEIL}</button><div class="body"><div class="rows"></div><div class="adds"><button class="lk" type="button" data-act="neu">+ Leistung</button><button class="lk" type="button" data-act="ausland">+ Auslandskurs</button></div></div>`;
    }
    if (groups.children[i] !== sec) groups.insertBefore(sec, groups.children[i] || null);
    const cs = alle.filter(c => c.sem === k), box = sec.querySelector(".rows");
    if (!bekannt.has(k)) { bekannt.add(k); if (R.semWert(k) < j && cs.length && cs.every(c => c.grade != null)) zu.add(k); }
    let vor = null;
    for (const c of cs) {
      da.add(c.id);
      let r = zeilen.get(c.id);
      if (!r) zeilen.set(c.id, (r = neueZeile(c)));
      const soll = vor ? vor.nextSibling : box.firstChild;
      if (r !== soll) box.insertBefore(r, soll);
      fuellen(r, c, wahl); vor = r;
    }
    const zugeklappt = zu.has(k), offen = cs.filter(c => c.grade == null && c.on !== false).length, e = R.summe(cs, R.zaehlt);
    sec.classList.toggle("closed", zugeklappt); sec.querySelector(".sh").setAttribute("aria-expanded", String(!zugeklappt));
    const w = R.semWert(k);
    sec.querySelector(".ss").textContent = w === j ? "laufend" : w > j ? "geplant" : "";
    sec.querySelector(".se").textContent = `${zahl(e)} ECTS` + (offen && w <= j ? ` · ${offen} offen` : "");
  });
  for (const [id, r] of zeilen) if (!da.has(id)) { r.remove(); zeilen.delete(id); }
  if (fokus && document.activeElement?.id !== fokus) document.getElementById(fokus)?.focus({ preventScroll: true });
}

/* Kennzahlen und Seitenspalte */
function kennzahlen() {
  const p = plan(), a = R.auswerten(Z.fertig, p.offen, Z.wf, p.annahme, Z.ziel), z = a.ziel;
  setze("#v-now", a.heute ? f1(a.heute.g) : "–");
  setze("#d-now", a.heute ? `ungekürzt ${f3(a.heute.roh)}` : "noch keine Note");
  setze("#v-end", a.prognose ? f1(a.prognose.g) : "–");
  setze("#d-end", a.prognose ? `ungekürzt ${f3(a.prognose.roh)}` + (a.best && a.schlecht && a.best.g !== a.schlecht.g ? ` · möglich ${f1(a.best.g)} bis ${f1(a.schlecht.g)}` : "") : "");
  const T = {
    ok: ["≤ " + (z.r ? f2(z.r) : ""), z.alleOffen ? `zulässiger Schnitt der offenen ${zahl(z.ects)} ECTS` : `zulässiger Schnitt in ${zahl(z.ects)} ECTS ohne eigene Erwartung`],
    sicher: ["erfüllt", `auch bei 4,0 in ${zahl(z.ects)} ECTS`],
    unmoeglich: ["verfehlt", `auch bei 1,0 in ${zahl(z.ects)} ECTS nicht erreichbar`],
    erreicht: ["erfüllt", "alle Leistungen erfasst"], verfehlt: ["verfehlt", "alle Leistungen erfasst"], leer: ["–", ""],
  }[z.s];
  setze("#v-goal", T[0]); setze("#d-goal", T[1]); $("#v-goal").classList.toggle("wort", z.s !== "ok" && z.s !== "leer"); $("#v-goal").classList.toggle("gut", T[0] === "erfüllt");
  $("#v-ects").replaceChildren(zahl(a.erbracht), Object.assign(document.createElement("small"), { textContent: "/ " + zahl(a.geplant) }));
  $("#b-ects").style.width = (a.geplant ? Math.min(100, a.erbracht / a.geplant * 100) : 0) + "%";

  // Bereiche: erbracht / geplant
  const offen = p.offen.filter(R.zaehlt), alle = [...Z.fertig.filter(R.zaehlt), ...offen, ...a.auto];
  const wf = R.WAHLFAECHER.find(w => w[0] === Z.wf), zeile = (label, test, key, cls = "") => {
    const e = R.summe(Z.fertig, c => R.zaehlt(c) && test(c)), g = R.summe(alle, test);
    if (!g) return "";
    const n = key && a.heute?.areas.get(key), v = key && a.prognose?.areas.get(key);
    return `<tr class="${cls}"><td>${label}</td><td class="r">${zahl(e)} / ${zahl(g)}</td><td class="r">${n ? f1(n.g) : key ? "–" : ""}</td><td class="r b">${v ? f1(v.g) : key ? "–" : ""}</td></tr>`;
  };
  const ist = k => c => c.area === k;
  $("#area-t").innerHTML = zeile("Methoden", ist("METH"), "METH") + zeile("Business Economics", ist("BE"), "BE")
    + zeile("BWL und Wahlfach", c => R.inBwl(c) || c.area === "WF" || c.area === "OFFEN", null)
    + R.BWL.map(k => zeile(BEREICH.get(k), ist(k), k, "u")).join("") + zeile(wf ? "Wahlfach " + wf[1] : "Wahlfach", ist("WF"), "WF", "u") + zeile("nicht festgelegt", ist("OFFEN"), "OFFEN", "u") + zeile("davon Ausland (max. 30)", c => c.intl, null, "u")
    + zeile("Masterarbeit", ist("MA"), "MA")
    + `<tr class="tot"><td>Gesamt</td><td class="r">${zahl(a.erbracht)} / ${zahl(a.geplant)}</td><td class="r">${a.heute ? f1(a.heute.g) : "–"}</td><td class="r">${a.prognose ? f1(a.prognose.g) : "–"}</td></tr>`;

  $("#auto").hidden = !a.auto.length;
  setze("#auto-e", zahl(R.summe(a.auto)) + " ECTS");
  $("#auto-r").replaceChildren(...a.auto.map(c => { const d = document.createElement("div"); d.className = "arow"; d.append(...[c.name, zahl(c.ects) + " ECTS", "Annahme " + f1(p.annahme)].map(t => Object.assign(document.createElement("span"), { textContent: t }))); return d; }));

  const h = R.hinweise(Z.fertig, p.offen, Z.wf);
  $("#hinweise").hidden = !h.length;
  $("#hw").replaceChildren(...h.map(t => Object.assign(document.createElement("li"), { textContent: t })));
  auswirkung(a);
}
function auswirkung(a) {
  const p = plan(), offen = [...p.offen.filter(c => R.zaehlt(c) && c.exp !== "P").sort((x, y) => R.semWert(x.sem) - R.semWert(y.sem)), ...a.auto];
  const sel = $("#sens-c"), key = offen.map(c => c.id + c.name).join("\u0001");
  if (key !== sensKey) { sensKey = key; sel.replaceChildren(...optionen(offen.map(c => [c.id, c.name || "Ohne Bezeichnung"]))); }
  if (!offen.some(c => c.id === sensId)) sensId = offen[0]?.id ?? null;
  sel.disabled = !offen.length; if (sensId) sel.value = sensId;
  const liste = [...Z.fertig.filter(R.zaehlt), ...p.offen.filter(R.zaehlt), ...a.auto], wahl = offen.find(c => c.id === sensId);
  $("#sens").innerHTML = wahl ? R.NOTEN.map(g => {
    const r = R.schnitt(liste.map(c => ({ area: c.area, ects: c.ects, g: c.id === sensId ? g : c.grade ?? R.erwartet(c, p.annahme) })));
    return `<div class="sc${g === (wahl.exp ?? p.annahme) ? " cur" : ""}${r && r.g > Z.ziel ? " miss" : ""}"><span>${f1(g)}</span><b>${r ? f1(r.g) : "–"}</b></div>`;
  }).join("") : "";
}
function plaeneZeichnen() {
  if ($("#tabs input")) return;
  $("#tabs").replaceChildren(...Z.plaene.map(p => {
    const b = document.createElement("button"), x = R.auswerten(Z.fertig, p.offen, Z.wf, p.annahme, Z.ziel).prognose, n = document.createElement("b");
    b.type = "button"; b.className = "tab"; b.dataset.plan = p.id; b.setAttribute("aria-pressed", String(p.id === Z.plan));
    n.textContent = x ? f1(x.g) : "–"; if (x && x.g > Z.ziel) n.className = "bad";
    b.append(p.name + " ", n); b.title = x ? "Prognose, ungekürzt " + f3(x.roh) : "";
    return b;
  }));
  $("#p-weg").hidden = Z.plaene.length < 2;
}
function abgleichZeichnen() {
  const el = $("#abgl"), q = Z.quelle;
  el.classList.remove("bad");
  if (Z.beispiel) { el.textContent = "Beispieldaten"; return; }
  if (!q) { el.textContent = "Ohne Transcript"; return; }
  const [j, m, t] = (q.datum || "").split("-").map(Number), d = q.datum ? " vom " + new Date(j, m - 1, t).toLocaleDateString("de-DE", { day: "numeric", month: "long", year: "numeric" }) : "";
  const da = Z.fertig.filter(c => c.t), z = da.filter(c => c.area !== "ZUS"), s = R.schnitt(z.map(c => ({ area: c.area, ects: c.ects, g: c.grade })));
  const teile = [];
  if (q.ects && q.ects !== R.summe(z) && q.ects !== R.summe(da)) teile.push(`${zahl(q.ects)} ECTS laut Transcript, ${zahl(R.summe(z))} erfasst`);
  if (q.schnitt && q.schnitt !== s?.g) teile.push(`Schnitt ${f1(q.schnitt)} laut Transcript, ${s ? f1(s.g) : "–"} berechnet`);
  if (teile.length) { el.classList.add("bad"); el.textContent = `Transcript${d}: ${teile.join("; ")}. Leistungen prüfen.`; }
  else if (q.ects && q.schnitt) el.textContent = `Transcript${d}: ${anzahl(da.length)}, ${zahl(q.ects)} ECTS und Schnitt ${f1(q.schnitt)} stimmen überein`;
  else el.textContent = `Transcript${d}: ${anzahl(da.length)} gelesen, ohne Summen zum Abgleich`;
}
function zeichnen() {
  plaeneZeichnen(); tabelle(); kennzahlen(); abgleichZeichnen();
  $("#annahme").value = plan().annahme; $("#wf").value = Z.wf || ""; $("#ziel").value = Z.ziel;
  $("#undo").disabled = !verlauf.length;
  hoehen();
}
let breite = 0;
new ResizeObserver(([e]) => { if (Math.abs(e.contentRect.width - breite) > 1) { breite = e.contentRect.width; hoehen(); } }).observe(groups);
document.fonts?.ready.then(hoehen);

/* Kurssuche */
const KURSE = [
  ...KATALOG.map(([c, name, area, ects, sem, unb, aus]) => ({ titel: c + " " + name, area, ects, sem, unb, aus, such: (c + " " + c.slice(0, -1) + " " + name).toLowerCase() })),
  ...WAHLFACHKURSE.map(([wf, name, ects, sem]) => { const f = R.WAHLFAECHER.find(w => w[0] === wf)[1]; return { titel: name, area: "WF", wf, ects, sem, such: ("wahlfach " + f + " " + name).toLowerCase(), fach: f }; }),
];
const liste = $("#liste");
let such = null; // {el, id, treffer, i}
function suchen(el) {
  const c = finde(el.closest(".row").dataset.id), w = el.value.toLowerCase().split(/\s+/).filter(Boolean);
  if (!c || c.grade != null || c.t || el.value.trim().length < 2) return sucheZu();
  const passt = k => (k.sem.includes(c.sem[4]) ? 0 : 1);
  const treffer = KURSE.filter(k => w.every(t => k.such.includes(t)) && !(k.wf && Z.wf && k.wf !== Z.wf)).sort((a, b) => passt(a) - passt(b)).slice(0, 8);
  if (!treffer.length || (treffer.length === 1 && treffer[0].titel === el.value)) return sucheZu();
  such = { el, id: c.id, treffer, i: -1 };
  liste.replaceChildren(...treffer.map((k, i) => {
    const li = document.createElement("li"), s = (t, cls) => Object.assign(document.createElement("small"), { textContent: t, className: cls || "" });
    li.id = "tr-" + i; li.role = "option"; li.setAttribute("aria-selected", "false");
    li.append(Object.assign(document.createElement("span"), { textContent: k.titel }), s([k.ects ? zahl(k.ects) + " ECTS" : null, k.sem === "FH" ? "FSS, HWS" : k.sem === "F" ? "FSS" : "HWS"].filter(Boolean).join(" · ")));
    const info = [k.fach ? "Wahlfach " + k.fach : BEREICH.get(k.area), k.unb ? "unbenotet" : null, k.aus || null].filter(Boolean).join(" · ");
    li.append(s(info, "w"));
    return li;
  }));
  const b = el.getBoundingClientRect(), breite = Math.min(Math.max(b.width, 340), innerWidth - 32);
  Object.assign(liste.style, { left: Math.max(16, Math.min(b.left, innerWidth - breite - 16)) + scrollX + "px", top: b.bottom + 2 + scrollY + "px", width: breite + "px" });
  liste.hidden = false; el.setAttribute("aria-expanded", "true");
}
function sucheZu() { if (such) { such.el.setAttribute("aria-expanded", "false"); such.el.removeAttribute("aria-activedescendant"); } such = null; liste.hidden = true; }
function markieren(i) {
  such.i = (i + such.treffer.length) % such.treffer.length;
  [...liste.children].forEach((li, n) => li.setAttribute("aria-selected", String(n === such.i)));
  liste.children[such.i].scrollIntoView({ block: "nearest" }); such.el.setAttribute("aria-activedescendant", "tr-" + such.i);
}
function waehlen(i) {
  const { el, id, treffer } = such, k = treffer[i], c = finde(id);
  sucheZu(); if (!c) return;
  Object.assign(c, { name: k.titel, area: k.area, ects: k.ects || c.ects, exp: k.unb ? "P" : c.exp === "P" ? null : c.exp, intl: c.intl || R.istIC(k.titel) });
  if (k.wf && !Z.wf) Z.wf = k.wf;
  el.value = k.titel; geaendert();
}

/* Eingaben */
function eingabe(e) {
  const el = e.target, f = el.dataset?.f, c = f && finde(el.closest(".row").dataset.id);
  if (!c) return false;
  const note = v => (v === "" ? null : v === "P" ? "P" : Number(v));
  if (f === "on") c.on = el.checked;
  else if (f === "name") c.name = el.value.replace(/\s*\n\s*/g, " ").slice(0, 160);
  else if (f === "ects") { const v = Math.round(Number(el.value) * 100) / 100; c.ects = v > 0 && v <= 60 ? v : 0; }
  else if (f === "area") c.area = el.value;
  else if (f === "exp") c.exp = note(el.value);
  else if (f === "sem") { c.sem = el.value; zu.delete(c.sem); }
  else if (f === "grade") {
    const war = c.grade != null; c.grade = note(el.value);
    if (!war && c.grade != null) { // bestanden: gilt ab jetzt in allen Plänen
      for (const p of Z.plaene) p.offen = p.offen.filter(o => o.id !== c.id && !(c.name && R.gleich(o, c)));
      c.on = true; Z.fertig.push(c);
    } else if (war && c.grade == null) { Z.fertig = Z.fertig.filter(o => o !== c); delete c.t; for (const p of Z.plaene) p.offen.push(p === plan() ? c : { ...c }); }
  }
  return true;
}
groups.addEventListener("input", e => { const f = e.target.dataset.f; if ((f === "name" || f === "ects") && eingabe(e)) { geaendert(false); if (f === "name") suchen(e.target); } });
groups.addEventListener("change", e => { const f = e.target.dataset.f; if (f === "name" || f === "ects") { merken(); $("#undo").disabled = !verlauf.length; } else if (eingabe(e)) geaendert(); });
groups.addEventListener("focusout", e => { if (e.target.dataset.f === "name") setTimeout(() => { if (such && document.activeElement !== such.el) sucheZu(); }, 150); });
groups.addEventListener("keydown", e => {
  if (e.key === "Enter" && e.target.dataset.f === "name") e.preventDefault();
  if (!such || e.target !== such.el) return;
  if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); markieren(such.i < 0 && e.key === "ArrowUp" ? -1 : such.i + (e.key === "ArrowDown" ? 1 : -1)); }
  else if (e.key === "Enter") { e.preventDefault(); waehlen(Math.max(0, such.i)); }
  else if (e.key === "Escape") sucheZu();
});
liste.addEventListener("pointerdown", e => { e.preventDefault(); });
liste.addEventListener("click", e => { const li = e.target.closest("li"); if (li && such) waehlen([...liste.children].indexOf(li)); });
groups.addEventListener("click", e => {
  const b = e.target.closest("button[data-act]"); if (!b) return;
  const k = b.closest(".sem").dataset.sem, was = b.dataset.act;
  if (was === "auf") { zu.has(k) ? zu.delete(k) : zu.add(k); zeichnen(); }
  else if (was === "del") {
    const id = b.closest(".row").dataset.id, c = finde(id);
    Z.fertig = Z.fertig.filter(o => o.id !== id); plan().offen = plan().offen.filter(o => o.id !== id);
    geaendert(); toast(`„${c?.name || "Leistung"}“ entfernt`, true);
  } else {
    const c = { id: neueId(), sem: k, name: "", area: "MAN", ects: 6, grade: null, exp: null, on: true, intl: was === "ausland" };
    plan().offen.push(c); geaendert(); zeilen.get(c.id)?.querySelector('[data-f="name"]').focus();
  }
});
$("#mehr").addEventListener("click", () => { Z.bis = R.semPlus(semesterListe().at(-1), 1); geaendert(); });

/* Pläne */
$("#tabs").addEventListener("click", e => { const b = e.target.closest("[data-plan]"); if (b) { Z.plan = b.dataset.plan; sensId = null; geaendert(false); zuletzt = foto(); } });
$("#p-neu").addEventListener("click", () => {
  const p = plan(), id = neueId(); let n = Z.plaene.length + 1;
  while (Z.plaene.some(x => x.name === "Plan " + n)) n++;
  Z.plaene.push({ ...p, id, name: "Plan " + n, offen: p.offen.map(c => ({ ...c })) }); Z.plan = id; geaendert();
});
$("#p-weg").addEventListener("click", () => { const p = plan(), i = Z.plaene.indexOf(p); Z.plaene.splice(i, 1); Z.plan = Z.plaene[Math.max(0, i - 1)].id; geaendert(); toast(`„${p.name}“ gelöscht`, true); });
$("#p-name").addEventListener("click", () => {
  const p = plan(), i = document.createElement("input"), alt = $(`#tabs [data-plan="${p.id}"]`);
  if (!alt) return;
  i.type = "text"; i.maxLength = 40; i.value = p.name; i.setAttribute("aria-label", "Name des Plans");
  let fertig = false;
  const ende = ok => { if (fertig) return; fertig = true; i.remove(); if (ok && i.value.trim()) p.name = i.value.trim(); geaendert(); };
  i.addEventListener("keydown", e => { if (e.key === "Enter") ende(true); else if (e.key === "Escape") ende(false); });
  i.addEventListener("blur", () => ende(true));
  alt.replaceWith(i); i.focus(); i.select();
});

/* Einstellungen */
$("#annahme").append(...optionen(R.NOTEN.map(g => [g, f1(g)])));
$("#annahme").addEventListener("change", e => { plan().annahme = Number(e.target.value); geaendert(); });
$("#wf").append(...optionen([["", "keines"], ...R.WAHLFAECHER.map(w => [w[0], w[1]])]));
$("#wf").addEventListener("change", e => { Z.wf = e.target.value || null; geaendert(); });
const TITEL = { 120: "mit Auszeichnung", 150: "sehr gut", 250: "gut", 350: "befriedigend" };
$("#ziel").append(...optionen(Array.from({ length: 26 }, (_, i) => 100 + i * 10).concat(300, 350).map(g => [g, f1(g) + (TITEL[g] ? " · " + TITEL[g] : " oder besser")])));
$("#ziel").addEventListener("change", e => { Z.ziel = Number(e.target.value); geaendert(); });
$("#sens-c").addEventListener("change", e => { sensId = e.target.value; kennzahlen(); });

/* Kopfzeile */
function toast(t, mitUndo) { setze("#t-msg", t); $("#t-undo").hidden = !mitUndo; $("#toast").hidden = false; clearTimeout(toastUhr); toastUhr = setTimeout(() => { $("#toast").hidden = true; }, 8000); }
$("#undo").addEventListener("click", rueckgaengig);
$("#t-undo").addEventListener("click", rueckgaengig);
$("#copy").addEventListener("click", () => {
  const b = $("#copy"), ende = t => { b.textContent = t; setTimeout(() => { b.textContent = "Daten kopieren"; }, 1800); };
  const text = JSON.stringify(Z);
  // Ersatzweg, wo die Zwischenablage gesperrt ist (z. B. eingebettete Seite)
  const alt = () => {
    const f = Object.assign(document.createElement("textarea"), { value: text }); f.style.position = "fixed"; f.style.opacity = "0";
    document.body.append(f); f.select(); let ok = false; try { ok = document.execCommand("copy"); } catch {}
    f.remove(); b.focus(); ende(ok ? "Kopiert" : "Nicht möglich");
  };
  try { navigator.clipboard.writeText(text).then(() => ende("Kopiert"), alt); } catch { alt(); }
});
let wegUhr = 0;
$("#weg").addEventListener("click", () => {
  const b = $("#weg");
  if (!b.dataset.sicher) { b.dataset.sicher = 1; b.textContent = "Endgültig löschen"; wegUhr = setTimeout(() => { delete b.dataset.sicher; b.textContent = "Daten löschen"; }, 4000); return; }
  clearTimeout(wegUhr); delete b.dataset.sicher; b.textContent = "Daten löschen";
  Z = null; verlauf.length = 0; zuletzt = "null"; speichern(); zeilen.clear(); groups.replaceChildren(); zu.clear(); bekannt.clear(); $("#toast").hidden = true; zeigen(); scrollTo(0, 0);
});
document.addEventListener("keydown", e => {
  if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === "z" && !/^(text|number|textarea)$/.test(document.activeElement?.type || "") && verlauf.length) { e.preventDefault(); rueckgaengig(); }
});

/* Einstieg */
$("#zeilen").innerHTML = [[14, 1], [22, 1], [58], [66], [30, 1], [52], [47], [40, 1], [71], [44], [26, 1], [55], [62], [38], [24, 1], [49], [57], [19, 1], [64], [42]].map(([w, k]) => { const t = k ? "b" : "i"; return `<${t}><s style="width:${w}%"></s><s></s><s></s><s></s></${t}>`; }).join("");
setze("#jahr", KATALOG_JAHR);
datei.addEventListener("change", () => laden(datei.files[0]));
$("#trotzdem").addEventListener("click", () => { if (wartet) uebernehmen(wartet); });
$("#leer").addEventListener("click", () => uebernehmen({ kurse: [], datum: null, ects: null, schnitt: null, wahlfach: null }, { neu: true }));
$("#beispiel").addEventListener("click", beispiel);
$("#einf").addEventListener("click", e => { const a = $("#einfuegen"); a.hidden = !a.hidden; e.currentTarget.setAttribute("aria-expanded", String(!a.hidden)); if (!a.hidden) $("#roh").focus(); });
$("#roh-los").addEventListener("click", () => {
  let d = null; try { d = sauber(JSON.parse($("#roh").value)); } catch {}
  if (!d) { setze("#fehler", "Der Text enthält keine gesicherten Daten dieses Notenrechners."); $("#fehler").hidden = false; return; }
  Z = d; $("#roh").value = ""; zuletzt = foto(); verlauf.length = 0; speichern(); zeigen();
});
let tiefe = 0;
const zieht = an => document.body.classList.toggle("zieht", an);
addEventListener("dragenter", e => { e.preventDefault(); tiefe++; zieht(true); });
addEventListener("dragleave", () => { if (--tiefe <= 0) { tiefe = 0; zieht(false); } });
addEventListener("dragover", e => e.preventDefault());
addEventListener("drop", e => { e.preventDefault(); tiefe = 0; zieht(false); laden(e.dataTransfer?.files[0]); });

let alt = null;
try { alt = sauber(JSON.parse(localStorage.getItem(SPEICHER))); } catch {}
if (alt) { Z = alt; zuletzt = foto(); setze("#save", "Im Browser gespeichert"); }
zeigen();
}
