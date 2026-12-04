"use client";

/* Impor data modul Security dari PDF Monthly Report G4S: pilih berkas → pratinjau → terapkan ke form (belum tersimpan). */

import { useState } from "react";
import { ModalPortal } from "@/components/ModalPortal";
import { parseMonthlyReport, readPdfPages, type ImportResult } from "@/lib/security/pdfImport";
import type { SecData } from "@/lib/security/model";
import { L, loc } from "@/lib/i18n";
import m from "./securityImport.module.css";

const monthLabel = (key: string) => { const [y, mo] = key.split("-").map(Number); return `${new Date(2000, mo - 1, 1).toLocaleDateString(loc(), { month: "long" })} ${y}`; };

export default function SecurityPdfImport({ monthKey, sdOn, hasData, onClose, onSwitchMonth, onApply }: {
  monthKey: string;
  /** Bulan yang dibuka sudah tersinkron dari Security Desk (angka Security Desk yang dipakai, impor tidak berefek). */
  sdOn: boolean;
  /** Bulan yang sedang dibuka sudah punya isian. */
  hasData: boolean;
  onClose: () => void;
  onSwitchMonth: (key: string) => void;
  onApply: (fn: (d: SecData) => void) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [res, setRes] = useState<ImportResult | null>(null);
  const [fileName, setFileName] = useState("");
  const [on, setOn] = useState<Record<string, boolean>>({});

  async function pick(file: File | undefined) {
    if (!file) return;
    setErr(null); setRes(null); setBusy(true); setFileName(file.name);
    try {
      if (!/\.pdf$/i.test(file.name) && file.type !== "application/pdf") throw new Error(L("Berkas harus PDF.", "The file must be a PDF."));
      if (file.size > 40 * 1024 * 1024) throw new Error(L("PDF terlalu besar (maks 40 MB).", "The PDF is too large (max 40 MB)."));
      const r = parseMonthlyReport(await readPdfPages(file));
      setRes(r);
      setOn(Object.fromEntries(r.sections.map((s) => [s.id, true])));
    } catch (e) {
      setErr(L(`PDF tidak bisa dibaca: ${e instanceof Error ? e.message : String(e)}`, `The PDF could not be read: ${e instanceof Error ? e.message : String(e)}`));
    } finally { setBusy(false); }
  }

  const wrongMonth = !!res?.monthKey && res.monthKey !== monthKey;
  const chosen = res ? res.sections.filter((s) => on[s.id]) : [];

  function apply() {
    if (!res || !chosen.length) return;
    onApply((d) => { chosen.forEach((s) => s.apply(d)); });
    onClose();
  }

  return (
    <ModalPortal onOverlayClick={busy ? undefined : onClose} maxWidth={860}>
      <div className={m.box} onClick={(e) => e.stopPropagation()} data-nocaps>
        <header className={m.head}>
          <div>
            <h2>{L("Impor dari PDF laporan bulanan", "Import from the monthly report PDF")}</h2>
            <p>{L("Pilih PDF Monthly Report Security dari G4S. Angka dibaca di perangkat Anda (PDF tidak diunggah ke mana pun), lalu ditampilkan untuk diperiksa. Tidak ada yang tersimpan sebelum Anda menekan Simpan di halaman Laporan Security.", "Choose the G4S Monthly Report Security PDF. Figures are read on your device (the PDF is not uploaded anywhere) and shown for review. Nothing is saved until you press Save on the Security report page.")}</p>
          </div>
          <button type="button" className={m.x} onClick={onClose} aria-label={L("Tutup", "Close")}>✕</button>
        </header>

        {sdOn && (
          <div className={`${m.note} ${m.warn}`} role="status">
            {L(`${monthLabel(monthKey)} sudah tersinkron dari Security Desk, jadi angka Security Desk yang dipakai dan impor PDF tidak akan terlihat. Buka bulan lain yang belum diisi di Security Desk untuk memakai impor.`, `${monthLabel(monthKey)} is already synced from Security Desk, so Security Desk figures are used and a PDF import would not show. Open another month that Security Desk has not filled to use the import.`)}
          </div>
        )}
        {err && <div className={`${m.note} ${m.err}`} role="alert">{err}</div>}

        <label className={m.drop}>
          <input type="file" accept="application/pdf,.pdf" disabled={busy} onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} />
          <b>{busy ? L("Membaca PDF…", "Reading PDF…") : fileName ? fileName : L("Pilih berkas PDF", "Choose a PDF file")}</b>
          <span>{busy ? "" : fileName ? L("Klik untuk memilih PDF lain", "Click to choose another PDF") : L("Monthly_Report_….pdf", "Monthly_Report_….pdf")}</span>
        </label>

        {res && (
          <>
            <div className={m.note}>
              {res.monthKey
                ? <>{L("Laporan periode", "Report period")} <b>{monthLabel(res.monthKey)}</b> · {res.pages} {L("halaman", "pages")}.</>
                : L("Periode laporan tidak terbaca.", "The report period could not be read.")}
              {wrongMonth && <> {L(`Anda sedang membuka ${monthLabel(monthKey)}.`, `You are viewing ${monthLabel(monthKey)}.`)}</>}
            </div>
            {res.warnings.length > 0 && (
              <div className={`${m.note} ${m.warn}`} role="status">
                <b>{L("Perlu diperhatikan", "Please note")}</b>
                <ul>{res.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
              </div>
            )}
            {res.sections.map((s) => (
              <section key={s.id} className={m.sec}>
                <label className={m.secHead}>
                  <input type="checkbox" checked={!!on[s.id]} onChange={(e) => setOn((o) => ({ ...o, [s.id]: e.target.checked }))} />
                  {s.title}
                </label>
                <ul className={m.lines}>{s.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
              </section>
            ))}
            <div className={m.foot}>
              <span className={m.grow}>
                {wrongMonth
                  ? L("Bulan di PDF berbeda dengan bulan yang dibuka.", "The month in the PDF differs from the open month.")
                  : hasData ? L("Bulan ini sudah ada isinya — bagian yang dipilih akan menggantikan isian yang ada (belum tersimpan sampai Simpan).", "This month already has data — the chosen parts replace what is there (not saved until you press Save).") : ""}
              </span>
              {wrongMonth && res.monthKey && <button type="button" className={m.ghost} onClick={() => { onSwitchMonth(res.monthKey!); onClose(); }}>{L(`Buka ${monthLabel(res.monthKey)}`, `Open ${monthLabel(res.monthKey)}`)}</button>}
              <button type="button" className={m.ghost} onClick={onClose}>{L("Batal", "Cancel")}</button>
              <button type="button" className={m.primary} disabled={sdOn || wrongMonth || !chosen.length || !res.monthKey} onClick={apply}>{L(`Terapkan ${chosen.length} bagian ke form`, `Apply ${chosen.length} part(s) to the form`)}</button>
            </div>
          </>
        )}
      </div>
    </ModalPortal>
  );
}
