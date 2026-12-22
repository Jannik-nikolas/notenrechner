// Regeln der Prüfungsordnung (Mannheim Master in Management) und alle Berechnungen.
// Noten sind ganze Hundertstel (130 = 1,3), damit das Abschneiden exakt bleibt.
// Leistung: {id, sem, name, area, ects, grade, exp, on, intl}
//   sem   "2026H" (HWS 2026) oder "2027F" (FSS 2027)
//   grade Hundertstel, "P" (bestanden ohne Note) oder null (offen)
//   exp   erwartete Note in Hundertsteln, "P" oder null (dann gilt die Annahme des Plans)
//   on    false = im Plan nicht berücksichtigt, intl true = Auslandskurs
{
const NOTEN = [100, 130, 170, 200, 230, 270, 300, 330, 370, 400];
const BEREICHE = [
  ["METH", "Methoden"], ["BE", "Business Economics"],
  ["ACC", "Accounting & Taxation"], ["FIN", "Banking & Finance"], ["IS", "Information Systems"],
  ["MAN", "Management"], ["MKT", "Marketing"], ["OPM", "Operations"],
  ["WF", "Wahlfach"], ["MA", "Masterarbeit"], ["ZUS", "Zusatzleistung"],
];
const BWL = ["ACC", "FIN", "IS", "MAN", "MKT", "OPM"];
const SOLL = { METH: 16, BE: 12, BWL: 68, MA: 24, GESAMT: 120, AUSLAND: 30 }; // BWL einschließlich Wahlfach (§ 28 Abs. 2)

// Wahlfächer mit ECTS-Spanne (Anlage Nr. 4) und Erkennung im Transcript. Die Reihenfolge zählt: spezielle Namen zuerst.
const WAHLFAECHER = [
  ["ANG", "Anglistik/Amerikanistik", 15, 18, /anglisti|amerikanisti|english|american/i],
  ["GER", "Germanistik", 16, 18, /germanisti|german (studies|philology|language)/i],
  ["GES", "Geschichte", 16, 20, /geschichte|history/i],
  ["MAT", "Mathematik", 16, 24, /mathemati/i],
  ["PHI", "Philosophie", 16, 16, /philosoph/i],
  ["POL", "Politik", 6, 20, /politi/i],
  ["INF", "Praktische Informatik", 14, 24, /informatik|computer science|informatics/i],
  ["PSY", "Psychologie", 12, 12, /psycholog/i],
  ["ROM", "Romanistik", 15, 18, /romanisti|romance/i],
  ["SOZ", "Soziologie", 19, 19, /soziolog|sociolog/i],
  ["WIP", "Wirtschaftspädagogik", 5, 20, /p[äa]dagogi|education/i],
  ["REC", "Wirtschaftsrecht", 2, 24, /recht|\blaw\b/i],
  ["VWL", "Volkswirtschaftslehre", 2, 24, /volkswirtschaft|economics/i],
];

const cent = e => Math.round(e * 100);
const abschneiden = v => Math.floor(v / 10) * 10;

// § 31: Bereichs- und Area-Note = ECTS-gewichteter Schnitt, nach einer Dezimale abgeschnitten.
// Gesamtnote = ECTS-gewichteter Schnitt dieser Noten, wieder abgeschnitten.
function schnitt(liste) {
  const je = new Map();
  for (const { area, ects, g } of liste) {
    if (typeof g !== "number" || !(ects > 0) || area === "ZUS") continue;
    const a = je.get(area) || [0, 0], e = cent(ects);
    a[0] += e * g; a[1] += e; je.set(area, a);
  }
  let n = 0, d = 0;
  const areas = new Map();
  for (const [k, [s, e]] of je) { const g = Math.floor(s / (e * 10)) * 10; areas.set(k, { g, ects: e / 100 }); n += g * e; d += e; }
  return d ? { g: Math.floor(n / (d * 10)) * 10, roh: n / d, areas } : null;
}

// Semester
const semWert = k => Number(k.slice(0, 4)) + (k[4] === "H" ? 0.5 : 0);
const semKey = w => Math.floor(w) + (w % 1 ? "H" : "F");
const semPlus = (k, n) => semKey(semWert(k) + n / 2);
const semName = k => (k[4] === "H" ? "HWS " : "FSS ") + k.slice(0, 4);
const semJetzt = d => { const y = d.getFullYear(), m = d.getMonth() + 1; return m >= 9 ? y + "H" : m <= 2 ? y - 1 + "H" : y + "F"; };

// "MAN 630" und "MAN 6300" sind derselbe Kurs: Die alten dreistelligen Nummern wurden um eine 0 ergänzt.
function code(name) {
  const m = String(name).match(/^\s*([A-Z]{2,3}(?:\/[A-Z]{2,3})?)\s*(\d{3,4})\b/);
  return m ? m[1] + " " + (m[2].length === 3 ? m[2] + "0" : m[2]) : null;
}
const klar = s => String(s).toLowerCase().replace(/[^a-z0-9äöüß]+/g, " ").trim();
const istIC = name => /\s5500$/.test(code(name) || "") || /international course/i.test(name);
function gleich(a, b) {
  const x = code(a.name), y = code(b.name);
  if (x && y && !istIC(a.name)) return x === y;
  return !!klar(a.name) && klar(a.name) === klar(b.name);
}

const summe = (l, f = () => true) => l.reduce((s, c) => s + (f(c) ? c.ects : 0), 0);
const inBwl = c => BWL.includes(c.area);
const zaehlt = c => c.ects > 0 && c.on !== false && c.area !== "ZUS";
const naechste = roh => NOTEN.reduce((a, b) => (Math.abs(b - roh) < Math.abs(a - roh) ? b : a));

// Was bis zum Abschluss noch fehlt und keinem Kurs zugeordnet ist.
function luecken(alle, wf) {
  const da = alle.filter(zaehlt), w = summe(da, c => c.area === "WF"), b = summe(da, inBwl), out = [];
  const fach = WAHLFAECHER.find(x => x[0] === wf);
  const fehltWf = w > 0 && fach ? Math.max(0, fach[2] - w) : 0;
  if (fehltWf) out.push({ id: "auto-wf", name: "Wahlfach " + fach[1] + " bis zum Mindestumfang", area: "WF", ects: fehltWf });
  const fehltBwl = Math.max(0, SOLL.BWL - w - fehltWf - b);
  if (fehltBwl) out.push({ id: "auto-bwl", name: "BWL-Kurse, noch nicht festgelegt", area: "OFFEN", ects: fehltBwl });
  return out;
}

// Pflichtmodule, die weder bestanden noch geplant sind (Anlage Nr. 1, 2 und 5).
function pflichtOffen(alle) {
  const hat = n => alle.some(c => code(c.name) === n), out = [];
  if (!hat("CC 5010")) out.push("CC 5010");
  if (!hat("CC 5020") && !hat("CC 5030")) out.push("CC 5030");
  for (const n of ["CC 5040", "BE 5100", "BE 5110"]) if (!hat(n)) out.push(n);
  return { module: out, arbeit: !alle.some(c => c.area === "MA") };
}

// Vorschlag für die offenen Pflichtteile: nächstes Semester mit Angebot, Masterarbeit nach allem anderen.
function startplan(fertig, jetzt, katalog, wf, neueId) {
  const { module, arbeit } = pflichtOffen(fertig), plan = [];
  for (const n of module) {
    const k = katalog.find(x => x[0] === n);
    if (!k) continue;
    let s = jetzt;
    while (!k[4].includes(s[4])) s = semPlus(s, 1);
    plan.push({ id: neueId(), sem: s, name: k[0] + " " + k[1], area: k[2], ects: k[3], grade: null, exp: null, on: true, intl: false });
  }
  if (arbeit) {
    const rest = summe(plan) + summe(luecken([...fertig, ...plan], wf));
    plan.push({ id: neueId(), sem: semPlus(jetzt, Math.ceil(rest / 30)), name: "Masterarbeit", area: "MA", ects: 24, grade: null, exp: null, on: true, intl: false });
  }
  return plan;
}

const erwartet = (c, annahme) => (c.exp === "P" ? null : c.exp ?? annahme);

// Alle Kennzahlen für einen Plan.
function auswerten(fertig, offen, wf, annahme, zielNote) {
  const f = fertig.filter(zaehlt), o = offen.filter(zaehlt);
  const auto = luecken([...f, ...o], wf);
  const fix = f.map(c => ({ area: c.area, ects: c.ects, g: c.grade }));
  const mit = fn => schnitt([...fix, ...o.map(c => ({ area: c.area, ects: c.ects, g: fn(c) })), ...auto.map(c => ({ area: c.area, ects: c.ects, g: fn(c) }))]);
  const benotet = c => c.exp !== "P";
  // Gesucht ist der höchste einheitliche Schnitt der Kurse ohne eigene Erwartung. Haben alle eine, zählen alle offenen.
  let frei = [...o, ...auto].filter(c => benotet(c) && c.exp == null);
  const alleOffen = !frei.length;
  if (alleOffen) frei = o.filter(benotet);
  const bei = r => { const x = mit(c => (frei.includes(c) ? r : erwartet(c, annahme))); return x ? x.g : 0; };
  const ziel = { ects: summe(frei), alleOffen: alleOffen || o.filter(benotet).every(c => c.exp == null) };
  if (!frei.length) { const x = schnitt(fix); ziel.s = !x ? "leer" : x.g <= zielNote ? "erreicht" : "verfehlt"; }
  else if (bei(100) > zielNote) ziel.s = "unmoeglich";
  else if (bei(400) <= zielNote) ziel.s = "sicher";
  else {
    let lo = 100, hi = 400;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (bei(m) <= zielNote) lo = m; else hi = m; }
    ziel.s = "ok"; ziel.r = lo;
  }
  return {
    heute: schnitt(fix),
    prognose: mit(c => erwartet(c, annahme)),
    best: mit(c => (benotet(c) ? 100 : null)),
    schlecht: mit(c => (benotet(c) ? 400 : null)),
    ziel, auto,
    erbracht: summe(f),
    geplant: summe(f) + summe(o) + summe(auto),
  };
}

// Hinweise zu Regeln, die der Plan verletzt oder die leicht übersehen werden.
function hinweise(fertig, offen, wf) {
  const f = fertig.filter(zaehlt), o = offen.filter(zaehlt), alle = [...f, ...o], out = [];
  const z = n => String(n).replace(".", ",");
  const hat = n => alle.some(c => code(c.name) === n);
  const w = summe(alle, c => c.area === "WF"), b = summe(alle, inBwl), fach = WAHLFAECHER.find(x => x[0] === wf);
  if (w > 0 && !fach) out.push("Wahlfach auswählen, damit Mindest- und Höchstumfang geprüft werden.");
  if (w > 0 && fach && w > fach[3]) out.push(`Wahlfach ${fach[1]}: ${z(w)} ECTS geplant, höchstens ${fach[3]} anrechenbar.`);
  if (w > 0 && fach && w < fach[2]) out.push(`Wahlfach ${fach[1]}: ${z(w)} ECTS geplant. Es zählt erst ab ${fach[2]} ECTS (§ 29 PO).`);
  const wahl = o.filter(c => inBwl(c) || c.area === "WF");
  if (b + w > SOLL.BWL && wahl.some(c => b + w - c.ects >= SOLL.BWL))
    out.push(`BWL und Wahlfach: ${z(b + w)} ECTS geplant, ${SOLL.BWL} nötig. Kurse nach Erreichen der ${SOLL.BWL} ECTS zählen nicht in die Note (§ 25 PO).`);
  const aus = summe(alle, c => c.intl);
  if (aus > SOLL.AUSLAND) out.push(`Auslandskurse: ${z(aus)} ECTS geplant, höchstens ${SOLL.AUSLAND} anrechenbar (§ 28 PO).`);
  if (hat("CC 5020") && hat("CC 5030")) out.push("CC 5020 und CC 5030: Nur einer der beiden Kurse zählt (§ 26 PO).");
  const p = pflichtOffen(alle), fehlt = [...p.module.map(n => (n === "CC 5030" ? "CC 5020 oder CC 5030" : n)), ...(p.arbeit ? ["Masterarbeit"] : [])];
  if (fehlt.length) out.push("Nicht eingeplant: " + fehlt.join(", ") + ".");
  const doppelt = o.filter((c, i) => c.name && ([...f, ...o.slice(0, i)].some(d => gleich(c, d))));
  for (const c of doppelt) out.push(`Doppelt erfasst: ${c.name}.`);
  return out;
}

globalThis.Regeln = { NOTEN, BEREICHE, BWL, SOLL, WAHLFAECHER, abschneiden, schnitt, semWert, semKey, semPlus, semName, semJetzt, code, klar, istIC, gleich, summe, inBwl, zaehlt, naechste, luecken, pflichtOffen, startplan, erwartet, auswerten, hinweise };
}
