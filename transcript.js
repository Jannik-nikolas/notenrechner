// Liest ein Transcript of Records der Universität Mannheim (deutsch oder englisch) aus der Textebene des PDF.
// Übernommen werden nur Leistungen, Bereichsnoten, Summen und Datum. Name, Anschrift, Geburtsdatum und
// Matrikelnummer werden nirgends abgelegt.
{
const R = globalThis.Regeln;
const median = a => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };

// Überschriften im Transcript. null = Oberbereich, die Area folgt danach.
const KOPF = [
  [/^(core courses|method|schlüsselqualifi)/i, "METH"],
  [/^business economics/i, "BE"],
  [/^(business administration|betriebswirtschaftslehre)/i, null],
  [/^accounting/i, "ACC"],
  [/^(banking|finance|finanz|bank)/i, "FIN"],
  [/^(information systems|wirtschaftsinformatik)/i, "IS"],
  [/^management$/i, "MAN"],
  [/^marketing/i, "MKT"],
  [/^operations/i, "OPM"],
  [/^(elective|wahlfach|minor)/i, "WF"],
  [/^(master(['’]?s)?[\s-]*(thesis|arbeit)|abschlussarbeit|thesis)/i, "MA"],
  [/^(additional|zusatz|voluntary|further exam)/i, "ZUS"],
];
const PRAEFIX = { CC: "METH", BE: "BE", ACC: "ACC", TAX: "ACC", FIN: "FIN", IS: "IS", MAN: "MAN", MKT: "MKT", OPM: "OPM" };
const MONATE = [/^jan/i, /^feb/i, /^m(ar|är|rz)/i, /^apr/i, /^ma[iy]/i, /^jun/i, /^jul/i, /^aug/i, /^sep/i, /^o[ck]t/i, /^nov/i, /^de[cz]/i];
const GRADE = /^[1-5][.,]\d$/, ZAHL = /^\d{1,2}(?:[.,]\d{1,2})?$/;
const SEM = /^(FSS|HWS|SS|WS|SoSe|WiSe|FS|HS)$/i;
const SUMME = /ECTS.*(earned|erworben|erreicht|erbracht)|(erworbene|erreichte|erbrachte).*ECTS/i;
const SCHNITT = /(provisional|vorläufige|overall|final|gesamt).*(average|grade|note)/i;
const ENDE = /^(this certificate|dieses? (zertifikat|bescheinigung|dokument)|diese bescheinigung|additions and changes|grading scheme|notenskala|bewertungs)/i;
const zahl = s => Number(s.replace(",", "."));

// Textstücke in Wörter mit eigener Position zerlegen; zerlegte Wörter wieder zusammensetzen.
function woerter(items) {
  const w = [];
  for (const i of items) {
    if (!i.s.trim()) continue;
    const b = i.w / i.s.length;
    for (const m of i.s.matchAll(/\S+/g)) w.push({ t: m[0], x: i.x + b * m.index, e: i.x + b * (m.index + m[0].length), y: i.y, h: i.h || 9, f: i.f });
  }
  w.sort((a, b) => b.y - a.y || a.x - b.x);
  const zeilen = [];
  for (const x of w) { const z = zeilen.find(z => Math.abs(z.y - x.y) < 1); z ? z.w.push(x) : zeilen.push({ y: x.y, w: [x] }); }
  return zeilen.flatMap(z => {
    z.w.sort((a, b) => a.x - b.x);
    const out = [];
    for (const x of z.w) { const v = out.at(-1); if (v && x.x - v.e < x.h * 0.08 && v.f === x.f) { v.t += x.t; v.e = x.e; } else out.push({ ...x, y: z.y }); }
    return out;
  });
}
function buendeln(w, tol) {
  const z = [];
  for (const x of [...w].sort((a, b) => b.y - a.y || a.x - b.x)) { const l = z.find(l => Math.abs(l.y - x.y) <= tol); l ? l.w.push(x) : z.push({ y: x.y, w: [x] }); }
  for (const l of z) { l.w.sort((a, b) => a.x - b.x); l.t = l.w.map(x => x.t).join(" "); l.f = l.w[0].f; l.h = l.w[0].h; }
  return z;
}

// Semester, ECTS und Note einer Zeile rechts der Bezeichnung.
function zellen(l, xE, xG) {
  const r = { y: l.y, sem: null, ects: null, note: null, w: l.w }, w = l.w;
  let i = 0;
  for (; i < w.length; i++) {
    const m = w[i].t.match(/^(FSS|HWS|SS|WS|SoSe|WiSe|FS|HS)(\d{2,4})?/i);
    const j = m && (m[2] || (SEM.test(w[i].t) && w[i + 1] && (w[i + 1].t.match(/^\d{4}|^\d{2}/) || [])[0]));
    if (j) { r.sem = (j.length === 2 ? "20" + j : j) + (/^(H|W)/i.test(m[1]) ? "H" : "F"); i += m[2] ? 1 : 2; break; }
  }
  if (!r.sem) i = 0;
  const mitte = x => (x.x + x.e) / 2;
  const rest = w.slice(i);
  const e = rest.find(x => ZAHL.test(x.t) && (xE == null || Math.abs(mitte(x) - xE) < 16));
  if (e) { r.ects = zahl(e.t); r.xE = mitte(e); }
  const g = rest.find(x => x !== e && (!e || x.x > e.x) && (xG == null ? true : Math.abs(mitte(x) - xG) < 18));
  if (g) { r.note = g.t; r.xG = mitte(g); }
  return r;
}

function datum(text) {
  let m = text.match(/Mannheim,?\s*(?:den\s*)?(\d{1,2})\.?\s+([A-Za-zä]+)\s+(\d{4})/);
  if (m) { const k = MONATE.findIndex(r => r.test(m[2])); if (k >= 0) return `${m[3]}-${String(k + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}`; }
  m = text.match(/Mannheim,?\s*(?:den\s*)?(\d{1,2})\.(\d{1,2})\.(\d{4})/);
  return m ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : null;
}

// seiten: je Seite eine Liste {s, x, y, w, h, f} (Text, Position, Breite, Höhe, Schrift)
function auslesen(seiten) {
  const blaetter = seiten.map(woerter);
  if (!blaetter.some(w => w.length > 5)) return { fehler: "leer" };
  const roh = blaetter.map(w => buendeln(w, 2.5));
  const text = roh.flat().map(l => l.t).join("\n");
  const res = {
    programm: /Mannheim\s+Master\s+in\s+Management/i.test(text) || (/Mannheim\s+Master\s+in/i.test(text) && /\bManagement\b/.test(text)),
    datum: datum(text), kurse: [], areas: {}, ects: null, schnitt: null, wahlfach: null,
  };

  // Spaltenlage aus den Zeilen mit Semesterangabe bestimmen
  const anker = roh.flat().map(l => ({ l, z: zellen(l) })).filter(({ z }) => z.sem && z.ects != null);
  if (!anker.length) return { ...res, fehler: "keine" };
  const xS = Math.min(...anker.map(({ l }) => l.w.find(x => /^(FSS|HWS|SS|WS|SoSe|WiSe|FS|HS)/i.test(x.t) && x.x > 100)?.x ?? Infinity)) - 5;
  const xE = median(anker.map(({ z }) => z.xE)), gs = anker.filter(({ z }) => z.xG != null);
  const xG = gs.length ? median(gs.map(({ z }) => z.xG)) : null;

  let area = null, letzte = null;
  const kursSchrift = new Set(), blatt = [];
  for (const w of blaetter) {
    const links = buendeln(w.filter(x => x.x < xS), 2), rechts = buendeln(w.filter(x => x.x >= xS), 2.5).map(l => zellen(l, xE, xG));
    // Summenzeilen und Tabellenrand
    let unten = -Infinity;
    for (const l of links) {
      const r = rechts.find(r => Math.abs(r.y - l.y) < 4), zahlen = r ? r.w.map(x => x.t) : [];
      if (SUMME.test(l.t) && res.ects == null) { const n = zahlen.find(t => /^\d{1,3}([.,]\d+)?$/.test(t)); if (n) { res.ects = zahl(n); unten = Math.max(unten, l.y); } }
      else if (SCHNITT.test(l.t) && res.schnitt == null) { const n = zahlen.find(t => GRADE.test(t)); if (n) { res.schnitt = Math.round(zahl(n) * 100); unten = Math.max(unten, l.y); } }
      else if (ENDE.test(l.t)) unten = Math.max(unten, l.y);
    }
    const kopf = buendeln(w, 2.5).find(l => /\bECTS\b/.test(l.t) && /\b(Grade|Note)\b/i.test(l.t) && /Semester/i.test(l.t));
    const oben = kopf ? kopf.y - 2 : Infinity;
    const L = links.filter(l => l.y < oben && l.y > unten), Z = rechts.filter(r => r.y < oben && r.y > unten - 1);
    for (const r of Z) {
      if (r.ects == null || (!r.sem && r.note == null)) continue;
      const l = L.filter(l => !l.z && Math.abs(l.y - r.y) <= 6).sort((a, b) => Math.abs(a.y - r.y) - Math.abs(b.y - r.y))[0];
      if (l) { l.z = r; if (r.sem) kursSchrift.add(l.f); } else blatt.push({ t: "", y: r.y, z: r, f: null, h: 9 });
    }
    for (const l of L) if (!l.z) { const r = Z.find(r => r.ects == null && Math.abs(r.y - l.y) <= 4); if (r) l.note = r.note ?? r.w[0]?.t; }
    blatt.push(...L, { grenze: true });
  }

  // Überschriften haben im Transcript eine eigene (fette) Schrift. Fehlt sie, entscheidet der Wortlaut.
  const kopfArt = t => KOPF.find(([r]) => r.test(t));
  const eigene = blatt.some(l => l.t && !l.z && !kursSchrift.has(l.f) && kopfArt(l.t));
  const offenesEnde = t => /([&,:–-]|\b(and|und|of|in|im|the|for|für|der|des|to|with))$/i.test(t);

  for (let i = 0; i < blatt.length; i++) {
    const l = blatt[i];
    if (l.grenze) { letzte = null; continue; }
    const k = kopfArt(l.t), fett = eigene ? !kursSchrift.has(l.f) : !!k && !(letzte && offenesEnde(letzte.name));
    if (fett && k) {
      area = k[1] === null ? null : k[1];
      const key = k[1] === null ? "BWL" : k[1];
      if (l.note && GRADE.test(l.note)) res.areas[key] = Math.round(zahl(l.note) * 100);
      if (key === "WF" && !res.wahlfach) res.wahlfach = (R.WAHLFAECHER.find(x => x[4].test(l.t.replace(/^(elective( course)?|wahlfach|minor)[:\s]*/i, ""))) || [])[0] || null;
      letzte = null;
    }
    if (l.z) {
      const { sem, ects, note } = l.z;
      if (/^(5[.,]0|NB|NE|failed)$/i.test(note || "")) { letzte = null; continue; }
      const g = note && GRADE.test(note) ? Math.round(zahl(note) * 100) : /^(PV|AN|angemeldet|registered)$/i.test(note || "") || note == null ? null : "P";
      const c = { name: l.t, sem, ects, grade: g, area, y: l.y, h: l.h };
      // Zeile davor gehört dazu, wenn sie den Kurscode trägt und diese nicht
      const v = blatt[i - 1];
      if (v && v.t && !v.z && kursSchrift.has(v.f) && R.code(v.t) && !R.code(l.t)) c.name = v.t + " " + l.t;
      res.kurse.push(c); letzte = c; continue;
    }
    if (fett) continue;
    if (letzte && letzte.y - l.y <= l.h * 1.9 && letzte.y - l.y > 0 && !(R.code(l.t) && blatt[i + 1]?.z)) {
      letzte.name += (/[a-zäöüß]-$/.test(letzte.name) ? "" : " ") + l.t; letzte.y = l.y;
    }
  }

  for (const c of res.kurse) {
    delete c.y; delete c.h;
    c.name = c.name.replace(/\s+/g, " ").trim().replace(/^(Lecture|Vorlesung):\s*/i, "") || "Ohne Bezeichnung";
    const p = (R.code(c.name) || "").split(/[ /]/)[0];
    if (!c.area) c.area = PRAEFIX[p] || (/master.?s? ?.?(thesis|arbeit)/i.test(c.name) ? "MA" : "MAN");
    c.intl = R.istIC(c.name);
  }
  // Ohne Semesterangabe (z. B. Anerkennungen) gilt das späteste Semester im Transcript
  const spaet = res.kurse.map(c => c.sem).filter(Boolean).sort((a, b) => R.semWert(a) - R.semWert(b)).at(-1);
  for (const c of res.kurse) c.sem ??= spaet;
  if (!res.kurse.length) res.fehler = "keine";
  return res;
}

// Vergleich mit den Summen, die das Transcript selbst ausweist.
function abgleich(res) {
  const da = res.kurse.filter(c => c.grade != null), gezaehlt = da.filter(c => c.area !== "ZUS");
  const s = R.schnitt(gezaehlt.map(c => ({ area: c.area, ects: c.ects, g: c.grade })));
  const ects = R.summe(gezaehlt), mitZusatz = R.summe(da);
  const falsch = Object.entries(res.areas).filter(([k, g]) => k !== "BWL" && k !== "ZUS" && (s?.areas.get(k)?.g ?? null) !== g).map(([k]) => k);
  return {
    ects, ectsSoll: res.ects, ectsOk: res.ects == null || res.ects === ects || res.ects === mitZusatz,
    schnitt: s ? s.g : null, schnittSoll: res.schnitt, schnittOk: res.schnitt == null || !!s && s.g === res.schnitt,
    areas: falsch, geprueft: res.ects != null && res.schnitt != null,
  };
}

// PDF im Browser öffnen. PDF.js wird erst hier geladen und läuft lokal in der Seite.
let laden = null;
function bibliothek() {
  if (globalThis.PDFLeser) return Promise.resolve();
  return (laden ??= new Promise((ok, nein) => {
    const s = document.createElement("script");
    s.src = "lib/pdfjs.js"; s.onload = ok; s.onerror = () => { laden = null; nein(new Error("lib")); };
    document.head.append(s);
  }));
}
async function pdfSeiten(bytes) {
  const doc = await globalThis.PDFLeser.getDocument({ data: bytes, verbosity: 0, disableFontFace: true, useWasm: false }).promise;
  const seiten = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const { items } = await (await doc.getPage(p)).getTextContent();
    seiten.push(items.filter(i => i.str).map(i => ({ s: i.str, x: i.transform[4], y: i.transform[5], w: i.width, h: Math.abs(i.transform[3]) || i.height, f: i.fontName })));
  }
  return seiten;
}

globalThis.Transcript = { auslesen, abgleich, bibliothek, pdfSeiten };
}
