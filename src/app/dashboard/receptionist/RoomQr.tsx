"use client";

/* Link & QR form publik booking Induction Room (/booking-room) + saklar buka/tutup form. */

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { ModalPortal } from "@/components/ModalPortal";
import { getPublicBookingEnabled, setPublicBookingEnabled } from "@/lib/receptionist/api";
import r from "./receptionist.module.css";
import { L } from "@/lib/i18n";

export default function RoomQr({ roomName, onClose }: { roomName: string; onClose: () => void }) {
  const url = typeof window !== "undefined" ? `${window.location.origin}/booking-room` : "/booking-room";
  const [src, setSrc] = useState("");
  const [copied, setCopied] = useState(false);
  const [enabled, setEnabled] = useState<boolean | null>(null);   // null = belum diketahui (SQL 17 belum dijalankan)
  const [err, setErr] = useState("");

  useEffect(() => { QRCode.toDataURL(url, { width: 640, margin: 2, errorCorrectionLevel: "M" }).then(setSrc).catch(() => setSrc("")); }, [url]);
  useEffect(() => { void getPublicBookingEnabled().then(setEnabled); }, []);

  async function toggle(v: boolean) {
    setErr("");
    try { await setPublicBookingEnabled(v); setEnabled(v); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  }
  function print() {
    const w = window.open("", "_blank");
    if (!w) return;
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Booking ${roomName}</title>
      <style>body{font-family:system-ui,sans-serif;text-align:center;padding:40px}img{width:340px;height:340px}h1{margin:16px 0 6px;font-size:28px}p{margin:4px 0;color:#444;font-size:16px}code{font-size:14px}</style></head>
      <body><img src="${src}" alt=""><h1>Booking ${roomName}</h1><p>Scan QR · cek jam kosong · isi data · selesai</p><p>Scan the QR · check free times · fill in · done</p><p><code>${url}</code></p>
      <script>window.onload=()=>{window.print()}</script></body></html>`);
    w.document.close();
  }

  return (
    <ModalPortal onOverlayClick={onClose} maxWidth={420}>
      <div className={r.modal} role="dialog" aria-modal="true" aria-label={`QR booking ${roomName}`}>
        <div className={r.modalHead}>
          <div><h2>QR booking {roomName}</h2><p>{L("Siapa pun yang scan bisa cek jam kosong dan booking tanpa login. Booking langsung muncul di grid ini.", "Anyone who scans can check free times and book without logging in. Bookings appear in this grid right away.")}</p></div>
          <button type="button" className={r.iconBtn} onClick={onClose} aria-label={L("Tutup", "Close")}>✕</button>
        </div>
        <div style={{ padding: "4px 20px 20px", textAlign: "center" }}>
          {src ? <img src={src} alt={`QR booking ${roomName}`} style={{ width: 240, height: 240 }} /> : <div style={{ width: 240, height: 240, margin: "0 auto" }} />}
          <code style={{ display: "block", margin: "10px 0 14px", fontSize: 13, overflowWrap: "anywhere" }}>{url}</code>
          <div className={r.row} style={{ justifyContent: "center", flexWrap: "wrap" }}>
            <button type="button" className={r.ghost} onClick={() => { void navigator.clipboard?.writeText(url).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1800); }); }}>{copied ? "✓" : "⧉"} {L("Salin link", "Copy link")}</button>
            {src && <a className={r.ghost} href={src} download="QR-Booking-Induction-Room.png" style={{ textDecoration: "none" }}>{L("Unduh PNG", "Download PNG")}</a>}
            {src && <button type="button" className={r.ghost} onClick={print}>{L("Cetak", "Print")}</button>}
          </div>
          <div style={{ marginTop: 16, paddingTop: 14, borderTop: "1px solid var(--border)", textAlign: "left" }}>
            {enabled === null
              ? <p className={r.mute} style={{ margin: 0, fontSize: 13 }}>{L("Saklar buka/tutup aktif setelah supabase/17_booking_induction_publik.sql dijalankan.", "The open/close switch is available after supabase/17_booking_induction_publik.sql has been run.")}</p>
              : (
                <label className={r.check} style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                  <input type="checkbox" checked={enabled} onChange={(e) => void toggle(e.target.checked)} />
                  <span><b>{L("Terima booking dari form publik", "Accept bookings from the public form")}</b><br /><span className={r.mute} style={{ fontSize: 12.5 }}>{L("Matikan bila form disalahgunakan — jadwal yang sudah masuk tetap ada.", "Turn off if the form is misused — existing bookings stay.")}</span></span>
                </label>
              )}
            {err && <div className={r.err} style={{ marginTop: 8 }}>{err}</div>}
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}
