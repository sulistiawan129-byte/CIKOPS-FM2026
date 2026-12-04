/* ════════════════════════════════════════════════════════════
   SECURITY — impor data dari PDF "Monthly Report Security" (G4S).
   Dibaca di peramban (pdfjs): teks + posisinya per halaman, lalu dicocokkan ke isian modul.
   Hasilnya hanya USULAN: user melihat pratinjau lalu menerapkannya ke form, dan baru tersimpan saat menekan Simpan.
   Yang dibaca: kendaraan (karyawan/tamu/kontraktor/motor), visitor, transporter (timbang/non-timbang), biomas,
   kejadian, daftar Issue Area, kunjungan tim, dan patroli. Pelanggaran transporter tetap dari G-C.
════════════════════════════════════════════════════════════ */

import {
  KEJ_CATS, VEH_CATS, TEAM_KEYS, num, weeksOfMonth,
  type Issue, type SecData, type VehKey, type WeekLayout, type WeekPair,
} from "./model";

export interface PdfItem { s: string; x: number; y: number; w: number }
export interface PdfPage { n: number; width: number; height: number; items: PdfItem[] }

/** Satu bagian hasil bacaan (untuk pratinjau + pilihan terapkan). */
export interface ImportSection {
  id: "kend" | "vis" | "tr" | "bio" | "kej" | "issues" | "team" | "pat";
  title: string;
  /** Baris ringkas untuk pratinjau. */
  lines: string[];
  /** Perubahan pada SecData bila diterapkan. */
  apply: (d: SecData) => void;
}
export interface ImportResult {
  monthKey: string | null;
  layout: WeekLayout | "mon" | null;
  weekCount: number;
  sections: ImportSection[];
  warnings: string[];
  pages: number;
}

const BULAN = ["januari", "februari", "maret", "april", "mei", "juni", "juli", "agustus", "september", "oktober", "november", "desember"];
const BULAN_RE = BULAN.join("|");

/* ── membaca PDF (peramban) ── */
export async function readPdfPages(file: File): Promise<PdfPage[]> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString();
  const buf = new Uint8Array(await file.arrayBuffer());
  const doc = await pdfjs.getDocument({ data: buf, useSystemFonts: true }).promise;
  const pages: PdfPage[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const pg = await doc.getPage(n);
    const vp = pg.getViewport({ scale: 1 });
    const tc = await pg.getTextContent();
    const items: PdfItem[] = [];
    for (const it of tc.items) {
      if (!("str" in it) || !it.str.trim()) continue;
      items.push({ s: it.str, x: it.transform[4], y: vp.height - it.transform[5], w: it.width });
    }
    pages.push({ n, width: vp.width, height: vp.height, items });
  }
  return pages;
}

/* ── alat bantu ── */
const isNum = (s: string) => /^\d{1,3}(?:[.,]\d{3})*$|^\d+$/.test(s.trim());
const toNum = (s: string) => Number(s.replace(/[.,]/g, "")) || 0;
const cx = (i: PdfItem) => i.x + i.w / 2;
const text = (items: PdfItem[]) => items.map((i) => i.s).join(" ").replace(/\s+/g, " ").trim();
const upper = (s: string) => s.toUpperCase();

/** Judul halaman = teks di bagian atas halaman. */
function titleOf(p: PdfPage): string {
  return upper(text(p.items.filter((i) => i.y < 70 && i.x < p.width * 0.8 && !/^\d+$/.test(i.s.trim())).sort((a, b) => a.y - b.y || a.x - b.x)));
}

/** Grafik batang mingguan: label "Minggu N" di sumbu, dua angka per minggu (kiri = hari kerja, kanan = akhir pekan). */
function weeklyPair(p: PdfPage): { pair: WeekPair; n: number; missing: number; annualLast: number | null } | null {
  const labels = p.items.filter((i) => /^Minggu( ke)? ?\d+$/i.test(i.s.trim())).sort((a, b) => cx(a) - cx(b));
  if (labels.length < 2) return null;
  const axisY = labels[0].y;
  const gap = (cx(labels[labels.length - 1]) - cx(labels[0])) / (labels.length - 1);
  const wd = labels.map(() => 0), we = labels.map(() => 0);
  const seen = labels.map(() => [] as PdfItem[]);
  for (let k = 0; k < p.items.length; k++) {
    const it = p.items[k], prev = p.items[k - 1];
    if (!isNum(it.s) || it.y >= axisY - 4 || it.y < 70) continue;
    // tahun yang terpotong ke baris kedua judul grafik ("… NOVEMBER" / "2026") bukan angka batang
    if (/^20\d\d$/.test(it.s.trim()) && prev && /[A-Za-z]$/.test(prev.s.trim()) && it.y > prev.y && it.y - prev.y < 20) continue;
    let bi = -1, bd = Infinity;
    labels.forEach((l, i) => { const d = Math.abs(cx(it) - cx(l)); if (d < bd) { bd = d; bi = i; } });
    if (bi < 0 || bd > gap * 0.55) continue;
    seen[bi].push(it);
  }
  let missing = 0;
  seen.forEach((arr, i) => {
    arr.sort((a, b) => a.x - b.x);
    if (arr.length < 2) missing++;
    if (arr[0]) wd[i] = toNum(arr[0].s);
    if (arr[1]) we[i] = toNum(arr[1].s);
  });
  // batang terakhir grafik tahunan di sisi kiri halaman = total bulan ini (dipakai untuk mengecek hasil baca)
  const left = p.items.filter((i) => isNum(i.s) && i.x + i.w < labels[0].x - 20 && i.y > 70 && i.y < axisY).sort((a, b) => b.x - a.x)[0];
  return { pair: { wd, we }, n: labels.length, missing, annualLast: left ? toNum(left.s) : null };
}

const sumPair = (p: WeekPair) => p.wd.reduce((a, b) => a + b, 0) + p.we.reduce((a, b) => a + b, 0);

const f = (n: number) => n.toLocaleString("id-ID");

/* ── Issue Area ── */
function catOfIssue(t: string): string {
  const s = t.toLowerCase();
  if (/kecelakaan|luka|ambulan|\bsakit\b/.test(s)) return "Kecelakaan / Sakit";
  if (/lampu|pintu|rusak|\bmati\b|bocor|patah|pecah/.test(s)) return "Kerusakan Fasilitas";
  if (/copper|cooper|surat jalan|kartu akses|identitas|barang yang dibawa|mts|curi|hilang/.test(s)) return "Security Issue";
  if (/busa|luapan|limbah|lingkungan/.test(s)) return "Lingkungan";
  return "Kejadian Lain-lain";
}

function parseIssues(p: PdfPage, monthKey: string | null, warnings: string[]): Issue[] {
  const out: Issue[] = [];
  const [y0, m0] = (monthKey || "").split("-").map(Number);
  // tiga kolom: batas kolom ditentukan dari lebar halaman (hasil uji pada laporan G4S)
  const w = p.width;
  const b1 = w * 0.31, b2 = w * 0.655;
  const body = p.items.filter((i) => i.y > 95 && i.y < 505);
  const cols: PdfItem[][] = [[], [], []];
  for (const it of body) cols[it.x < b1 ? 0 : it.x < b2 ? 1 : 2].push(it);
  const dateRe = new RegExp(`^((?:\\d{1,2}\\s*(?:,|&|dan)?\\s*)+)(${BULAN_RE})\\s+(20\\d\\d)\\s*,?\\s*(.*)$`, "i");
  for (const col of cols) {
    if (!col.length) continue;
    const rows: PdfItem[][] = [];
    for (const it of col.sort((a, b) => a.y - b.y || a.x - b.x)) {
      const r = rows.find((row) => Math.abs(row[0].y - it.y) <= 3);
      if (r) r.push(it); else rows.push([it]);
    }
    const t = rows.map((r) => text(r.sort((a, b) => a.x - b.x))).join(" ").replace(/\s+([.,;:)])/g, "$1").replace(/\(\s+/g, "(").trim();
    const m = dateRe.exec(t);
    if (!m) continue;
    const days = (m[1].match(/\d{1,2}/g) || []).map(Number);
    const mon = BULAN.indexOf(m[2].toLowerCase()) + 1;
    const year = Number(m[3]);
    let desc = m[4].trim();
    if (!desc) continue;
    if (monthKey && (mon !== m0 || year !== y0)) {
      warnings.push(`Issue tanggal "${days[0]} ${m[2]} ${m[3]}" tidak sesuai bulan laporan — dipakai bulan laporan.`);
    }
    if (days.length > 1) desc = `(tgl ${days.join(", ")}) ${desc}`;
    const tgl = monthKey ? `${monthKey}-${String(days[0]).padStart(2, "0")}` : `${year}-${String(mon).padStart(2, "0")}-${String(days[0]).padStart(2, "0")}`;
    out.push({ tgl, kat: catOfIssue(desc), desc, status: "Close" });
  }
  return out;
}

/* ── utama ── */
export function parseMonthlyReport(pages: PdfPage[]): ImportResult {
  const warnings: string[] = [];
  const sections: ImportSection[] = [];

  // bulan laporan: "NOVEMBER 2026" pada judul grafik kejadian / sampul
  let monthKey: string | null = null;
  const monthRe = new RegExp(`(${BULAN_RE})\\s+(20\\d\\d)`, "i");
  for (const p of pages.slice(0, 6)) {
    const head = text(p.items.filter((i) => i.y < 120));
    const m = monthRe.exec(head) || (p.n === 1 ? monthRe.exec(text(p.items)) : null);
    if (m) { monthKey = `${m[2]}-${String(BULAN.indexOf(m[1].toLowerCase()) + 1).padStart(2, "0")}`; break; }
  }
  if (!monthKey) warnings.push("Bulan laporan tidak terbaca dari PDF.");

  const byTitle = (re: RegExp) => pages.filter((p) => re.test(titleOf(p)));
  const one = (re: RegExp) => byTitle(re)[0];

  /* mingguan: kendaraan, visitor, transporter, biomas */
  const weekly: Record<string, ReturnType<typeof weeklyPair>> = {};
  const grab = (id: string, re: RegExp) => { const pg = one(re); weekly[id] = pg ? weeklyPair(pg) : null; return pg; };
  grab("kary", /REKAPITULASI MOBIL KARYAWAN/);
  grab("tamu", /REKAPITULASI MOBIL TAMU/);
  grab("kontr", /REKAPITULASI MOBIL KONTRAKTOR/);
  grab("motor", /REKAPITULASI MOTOR/);
  grab("vis", /REKAPITULASI VISITOR/);
  const pTr = grab("tr", /^GRAFIK SUMMARY TRANSPORTER(?! PT)/);
  const pBio = grab("bio", /SUMMARY TRANSPORTER PT\.? ?BECIS/);

  const counts = Object.values(weekly).filter(Boolean).map((w) => w!.n);
  const wc = counts.length ? counts.sort((a, b) => counts.filter((v) => v === b).length - counts.filter((v) => v === a).length)[0] : 0;
  let layout: ImportResult["layout"] = null;
  if (monthKey && wc) {
    if (weeksOfMonth(monthKey).length === wc) layout = "mon";
    else if (weeksOfMonth(monthKey, "sun").length === wc) layout = "sun";
    else warnings.push(`Jumlah minggu di PDF (${wc}) tidak cocok dengan kalender ${monthKey} — angka mingguan tidak diterapkan.`);
  }
  const wkApply = (d: SecData) => { if (layout === "sun") d.wk = "sun"; else delete d.wk; };
  const weeklyOk = (id: string) => { const w = weekly[id]; return !!w && w.n === wc && !!layout; };
  if (layout && layout === "sun") warnings.push("Minggu di PDF dihitung Minggu–Sabtu (1–7, 8–14, …). Bulan ini akan memakai pembagian minggu yang sama supaya angkanya sesuai.");
  Object.entries(weekly).forEach(([id, w]) => {
    if (w && id !== "tr" && id !== "bio" && w.annualLast !== null && w.annualLast !== sumPair(w.pair)) warnings.push(`Grafik "${id}": jumlah per minggu ${f(sumPair(w.pair))}, grafik tahunan ${f(w.annualLast)} — periksa angkanya.`);
  });
  Object.entries(weekly).forEach(([id, w]) => { if (w && w.missing) warnings.push(`Grafik "${id}": ${w.missing} minggu hanya terbaca satu angka — periksa hasilnya.`); });

  // kendaraan
  const kendLines: string[] = [];
  const kendKeys: VehKey[] = [];
  VEH_CATS.forEach((c) => { if (weeklyOk(c.k)) { kendKeys.push(c.k); kendLines.push(`${c.id}: ${f(sumPair(weekly[c.k]!.pair))} (${weekly[c.k]!.pair.wd.map(f).join(" / ")} hari kerja)`); } });
  if (kendKeys.length) sections.push({
    id: "kend", title: "Kendaraan (karyawan, tamu, kontraktor, motor)", lines: kendLines,
    apply: (d) => { wkApply(d); d.veh = d.veh || {}; kendKeys.forEach((k) => { d.veh![k] = weekly[k]!.pair; }); },
  });

  if (weeklyOk("vis")) {
    const w = weekly.vis!.pair;
    sections.push({
      id: "vis", title: "Visitor", lines: [`Total ${f(sumPair(w))} (hari kerja ${w.wd.map(f).join(" / ")}; akhir pekan ${w.we.map(f).join(" / ")})`],
      apply: (d) => { wkApply(d); d.vis = w; },
    });
  }

  // transporter
  if (pTr && weeklyOk("tr")) {
    const w = weekly.tr!.pair;
    const t = text(pTr.items);
    const mNon = /non\s*-?\s*timbang\s*([\d.]+)\s*unit/i.exec(t);
    const non = mNon ? toNum(mNon[1]) : 0;
    const lines = [`Timbang ${f(sumPair(w))} (hari kerja ${w.wd.map(f).join(" / ")}; akhir pekan ${w.we.map(f).join(" / ")})`];
    lines.push(non ? `Non-timbang ${f(non)}` : "Non-timbang tidak terbaca (isi manual)");
    sections.push({
      id: "tr", title: "Transporter", lines,
      apply: (d) => { wkApply(d); d.tr = { ...(d.tr || { sel: 0, po: 0, non: 0, wd: [], we: [] }), wd: w.wd, we: w.we, non: non || num(d.tr?.non) }; },
    });
  }

  // biomas
  if (pBio && weeklyOk("bio")) {
    const w = weekly.bio!.pair;
    const t = text(pBio.items);
    const mS = /(\d+)\s*unit\s*kendaraan\s*suplai\s*sekam/i.exec(t);
    const mA = /(\d+)\s*unit\s*kendaraan\s*yang\s*membuang\s*abu/i.exec(t);
    const sekam = mS ? Number(mS[1]) : 0, abu = mA ? Number(mA[1]) : 0;
    if (!mS || !mA) warnings.push("Jumlah sekam/abu Biomas tidak terbaca — isi manual.");
    sections.push({
      id: "bio", title: "Biomas (PT. Becis)", lines: [`Sekam ${f(sekam)} · Abu ${f(abu)} · Per minggu hari kerja ${w.wd.map(f).join(" / ")}; akhir pekan ${w.we.map(f).join(" / ")}`],
      apply: (d) => { wkApply(d); d.bio = { wd: w.wd, we: w.we, sekam: sekam || num(d.bio?.sekam), abu: abu || num(d.bio?.abu) }; },
    });
  }

  // kejadian: grafik 14 kolom (urutan = KEJ_CATS lalu Timbangan & Pelanggaran Transporter, dicek terhadap highlight)
  const pKej = one(/GRAFIK LAPORAN KEJADIAN/);
  if (pKej) {
    const t = text(pKej.items);
    const pick = (re: RegExp) => { const m = re.exec(t); return m ? Number(m[1]) : null; };
    const hi = {
      lf: pick(/Lost\s*&\s*Found\s*:\s*(\d+)/i),
      sec: pick(/Security Issue\s*:\s*(\d+)/i),
      acc: pick(/Kecelakaan\s*\/\s*Sakit\s*:\s*Terdapat\s*(\d+)/i),
      sel: pick(/terdapat\s*(\d+)\s*kali\s*pada\s*komoditi/i),
      pel: pick(/Pelanggaran Transporter\s*:\s*(\d+)/i),
    };
    const plot = pKej.items.filter((i) => isNum(i.s) && i.x > pKej.width * 0.42 && i.y > 100 && i.y < 335).sort((a, b) => a.x - b.x);
    const kej: Record<string, number> = {};
    // kolom grafik (14 kolom rata): indeks kolom → kategori
    if (plot.length === 14) {
      plot.forEach((it, idx) => { if (idx < 7 && it.s !== "0") kej[KEJ_CATS[idx].id] = toNum(it.s); });
    } else warnings.push("Grafik kejadian tidak terbaca utuh — angka diambil dari teks sorotan saja.");
    // highlight dipakai sebagai pengecekan/cadangan untuk jenis yang jelas
    const set = (k: string, v: number | null) => { if (v !== null) { if (kej[k] !== undefined && kej[k] !== v) warnings.push(`Kejadian "${k}": grafik ${kej[k]}, teks ${v} — dipakai angka grafik.`); else kej[k] = kej[k] ?? v; } };
    set("Lost & Found", hi.lf); set("Security Issue", hi.sec); set("Kecelakaan / Sakit", hi.acc);
    const sel = hi.sel;
    const lines = Object.entries(kej).filter(([, v]) => v > 0).map(([k, v]) => `${k}: ${f(v)}`);
    if (sel !== null) lines.push(`Selisih timbang ≥ 40 kg: ${f(sel)}`);
    if (hi.pel !== null) lines.push(`Pelanggaran transporter ${f(hi.pel)} — tidak diimpor (dihitung dari G-C)`);
    if (lines.length) sections.push({
      id: "kej", title: "Kejadian", lines,
      apply: (d) => {
        d.kej = { ...(d.kej || {}) };
        KEJ_CATS.forEach((c) => { if (kej[c.id] !== undefined) d.kej![c.id] = kej[c.id]; });
        if (sel !== null) d.tr = { ...(d.tr || { wd: [], we: [], non: 0, po: 0, sel: 0 }), sel };
      },
    });
  }

  // Issue Area (+ Achievement)
  const issues: Issue[] = [];
  [...byTitle(/^ISSUE AREA/), ...byTitle(/^ACHIEVEMENT/)].forEach((p) => {
    const found = parseIssues(p, monthKey, warnings);
    if (/^ACHIEVEMENT/.test(titleOf(p))) found.forEach((i) => { i.kat = "Security Issue"; });
    issues.push(...found);
  });
  if (issues.length) sections.push({
    id: "issues", title: `Issue Area (${issues.length} kejadian)`,
    lines: issues.map((i) => `${i.tgl.slice(8)} · ${i.kat} — ${i.desc.length > 90 ? i.desc.slice(0, 90) + "…" : i.desc}`),
    apply: (d) => { d.issues = issues; },
  });

  // kunjungan tim
  const pTeam = one(/KUNJUNGAN TEAM SUPPORT/);
  if (pTeam) {
    const labels = pTeam.items.filter((i) => TEAM_KEYS.includes(i.s.trim()) && i.y > 400);
    const axisY = labels[0]?.y ?? 0;
    const team: Record<string, number> = {};
    labels.forEach((l) => {
      let best: PdfItem | null = null, bd = Infinity;
      for (const it of pTeam.items) {
        if (!isNum(it.s) || it.x < 30 || it.y >= axisY - 4 || it.y < 110) continue;
        const d = Math.abs(cx(it) - cx(l));
        if (d < bd) { bd = d; best = it; }
      }
      if (best && bd < 60) team[l.s.trim()] = toNum(best.s);
    });
    if (Object.keys(team).length) sections.push({
      id: "team", title: "Kunjungan team support", lines: [TEAM_KEYS.map((k) => `${k}: ${team[k] ?? 0}`).join(" · ")],
      apply: (d) => { d.team = { ...(d.team || {}), ...Object.fromEntries(TEAM_KEYS.map((k) => [k, team[k] ?? 0])) }; },
    });
  }

  // patroli
  const pPat = one(/PATROL ACTIVITY/);
  if (pPat) {
    const heads: [string, "tp" | "tc" | "ap" | "ac" | "missed"][] = [["Target Patrol", "tp"], ["Target Checkpoint", "tc"], ["Actual Patrol", "ap"], ["Actual Checkpoint", "ac"], ["Missed", "missed"]];
    const pat: Partial<Record<"tp" | "tc" | "ap" | "ac" | "missed", number>> = {};
    for (const [label, key] of heads) {
      const h = pPat.items.find((i) => i.s.trim() === label);
      if (!h) continue;
      const cand = pPat.items.filter((i) => isNum(i.s) && i.y > h.y && i.y < h.y + 60).sort((a, b) => Math.abs(cx(a) - cx(h)) - Math.abs(cx(b) - cx(h)))[0];
      if (cand && Math.abs(cx(cand) - cx(h)) < 90) pat[key] = toNum(cand.s);
    }
    const noteIdx = pPat.items.findIndex((i) => /^Note:?$/i.test(i.s.trim()));
    const note = noteIdx >= 0 ? text(pPat.items.slice(noteIdx + 1).filter((i) => i.y > 400 && i.y < 480)) : "";
    if (pat.tp !== undefined || pat.ap !== undefined) sections.push({
      id: "pat", title: "Patroli",
      lines: [`Patroli ${f(pat.ap ?? 0)} dari target ${f(pat.tp ?? 0)} · Checkpoint ${f(pat.ac ?? 0)} dari ${f(pat.tc ?? 0)} · Terlewat ${f(pat.missed ?? 0)}`, ...(note ? [`Catatan: ${note}`] : [])],
      apply: (d) => { d.pat = { tp: pat.tp ?? 0, ap: pat.ap ?? 0, tc: pat.tc ?? 0, ac: pat.ac ?? 0, missed: pat.missed ?? 0, note }; },
    });
  }

  if (!sections.length) warnings.push("Tidak ada data yang dikenali. Pastikan ini PDF Monthly Report Security G4S yang asli (bukan hasil scan/foto).");
  return { monthKey, layout, weekCount: wc, sections, warnings, pages: pages.length };
}
