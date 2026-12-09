"use client";

/* BOOKING INDUCTION ROOM — form publik (tanpa login, dibuka lewat QR). Cek jam kosong → pilih jam → isi data → booking.
   Booking langsung masuk ke modul Receptionist → Induction Room (realtime), Kalender & Agenda, dan punya bukti /bukti.
   Yang terlihat publik hanya jam terisi — tanpa nama / keperluan orang lain. Saran isian hanya dari perangkat ini (localStorage). */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import s from "./booking.module.css";
import { useLang } from "@/lib/providers";
import { L } from "@/lib/i18n";
import { addDays, fmtDate, fromMin, parseISO, toMin } from "@/lib/receptionist/model";
import { getBusySlots, getPublicRoomInfo, publicBook, publicCancel, type BusySlot, type PublicBooking, type PublicRoomInfo } from "@/lib/receptionist/publicRoom";

const MEMO = "cikops.bookingroom.v1";
type Memo = { pic: string; department: string; email: string; phone: string };
function readMemo(): Memo {
  try { const m = JSON.parse(localStorage.getItem(MEMO) || "{}") as Partial<Memo>; return { pic: m.pic ?? "", department: m.department ?? "", email: m.email ?? "", phone: m.phone ?? "" }; }
  catch { return { pic: "", department: "", email: "", phone: "" }; }
}
function writeMemo(m: Memo) { try { localStorage.setItem(MEMO, JSON.stringify(m)); } catch { /* privat / penuh */ } }

const Arrow = () => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>;
const Check = () => <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>;

const durText = (min: number) => `${Math.floor(min / 60) ? `${Math.floor(min / 60)} ${L("jam", "h")} ` : ""}${min % 60 ? `${min % 60} ${L("mnt", "min")}` : ""}`.trim();
const dayLabel = (iso: string) => fmtDate(iso, { weekday: "long", day: "numeric", month: "long", year: "numeric" });

export default function BookingRoomPublicPage() {
  const { lang } = useLang();
  void lang; // render ulang saat bahasa berganti (teks lewat L())
  const [info, setInfo] = useState<PublicRoomInfo | null>(null);
  const [fetchedAt, setFetchedAt] = useState(0);
  const [loadErr, setLoadErr] = useState("");
  const [date, setDate] = useState("");
  const [busy, setBusy] = useState<BusySlot[]>([]);
  const [tick, setTick] = useState(0);
  const [a, setA] = useState<number | null>(null);       // menit mulai terpilih
  const [b, setB] = useState<number | null>(null);       // menit selesai terpilih (eksklusif)
  const [title, setTitle] = useState("");
  const [pic, setPic] = useState("");
  const [dept, setDept] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [att, setAtt] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState<{ r: PublicBooking; title: string; pic: string; cancelled?: boolean } | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const rangeFrom = useRef("");

  useEffect(() => { const m = readMemo(); setPic(m.pic); setDept(m.department); setEmail(m.email); setPhone(m.phone); }, []);

  const loadInfo = useCallback(async () => {
    try { const i = await getPublicRoomInfo(); setInfo(i); setFetchedAt(Date.now()); setLoadErr(""); setDate((d) => d || i.today); }
    catch (e) { setLoadErr(e instanceof Error ? e.message : String(e)); }
  }, []);
  const loadBusy = useCallback(async (d: string, today: string) => {
    if (!d || !today) return;
    const from = d > addDays(today, 31) ? d : today;
    rangeFrom.current = from;
    try { setBusy(await getBusySlots(from, addDays(from, 31))); } catch { /* biarkan data terakhir */ }
  }, []);

  useEffect(() => { void loadInfo(); }, [loadInfo]);
  useEffect(() => { if (info && date) void loadBusy(date, info.today); }, [date, info, loadBusy]);
  // pembaruan berkala: jam terisi + status buka/tutup; jeda saat tab tidak terlihat
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === "visible") { void loadInfo(); setTick((n) => n + 1); } }, 15_000);
    const v = () => { if (document.visibilityState === "visible") { void loadInfo(); setTick((n) => n + 1); } };
    document.addEventListener("visibilitychange", v);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", v); };
  }, [loadInfo]);
  useEffect(() => { if (tick && info && date) void loadBusy(date, info.today); }, [tick]); // eslint-disable-line react-hooks/exhaustive-deps

  const step = info?.slot ?? 30;
  const open = info ? toMin(info.open) : 0, close = info ? toMin(info.close) : 0;
  const nowMin = info ? toMin(info.now) + Math.floor((Date.now() - fetchedAt) / 60000) : 0;
  const slots = useMemo(() => { const out: number[] = []; for (let m = open; m + step <= close; m += step) out.push(m); return out; }, [open, close, step]);
  const dayBusy = useMemo(() => busy.filter((x) => x.date === date), [busy, date]);
  const isBusy = (m: number) => dayBusy.some((x) => toMin(x.start) < m + step && m < toMin(x.end));
  const isPast = (m: number) => !!info && date === info.today && m + step <= nowMin;
  const days = useMemo(() => (info ? Array.from({ length: 14 }, (_, i) => addDays(info.today, i)) : []), [info]);
  const maxSlots = info ? Math.max(1, Math.floor(info.maxMinutes / step)) : 16;
  const freeCount = slots.filter((m) => !isBusy(m) && !isPast(m)).length;

  // jam terpilih yang tiba-tiba terisi / lewat → batalkan pilihan
  useEffect(() => {
    if (a === null) return;
    const to = b ?? a + step;
    for (let m = a; m < to; m += step) if (isBusy(m) || isPast(m)) { setA(null); setB(null); return; }
  }); // eslint-disable-line react-hooks/exhaustive-deps

  function chooseDate(d: string) { if (d === date) return; setDate(d); setA(null); setB(null); setErr(""); }
  function tapSlot(m: number) {
    if (isBusy(m) || isPast(m)) return;
    setErr("");
    if (a === null || b !== null) { setA(m); setB(null); return; }          // mulai pilihan baru
    if (m < a) { setA(m); return; }
    const end = m + step;
    let ok = (end - a) / step <= maxSlots;
    for (let x = a; ok && x < end; x += step) if (isBusy(x) || isPast(x)) ok = false;
    if (!ok) { setA(m); setB(null); return; }
    setB(end);
  }
  const startMin = a, endMin = a === null ? null : b ?? a + step;
  const inRange = (m: number) => a !== null && endMin !== null && m >= a && m < endMin;
  const ready = a !== null && endMin !== null && title.trim().length >= 2 && pic.trim().length >= 2 && dept.trim().length >= 1;

  async function submit() {
    if (!ready || saving || a === null || endMin === null) return;
    setSaving(true); setErr("");
    try {
      const attN = att.trim() ? Math.max(0, parseInt(att, 10) || 0) : null;
      const r = await publicBook({ date, start: fromMin(a), end: fromMin(endMin), title: title.trim(), pic: pic.trim(), department: dept.trim(), email: email.trim(), phone: phone.trim(), attendees: attN || null, notes: notes.trim() });
      writeMemo({ pic: pic.trim(), department: dept.trim(), email: email.trim(), phone: phone.trim() });
      setDone({ r, title: title.trim(), pic: pic.trim() });
      if (info) void loadBusy(date, info.today);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      if (info) void loadBusy(date, info.today);   // mungkin jam itu baru terisi → tampilkan terbaru
      void loadInfo();
    } finally { setSaving(false); }
  }
  async function cancel() {
    if (!done || cancelling) return;
    if (!window.confirm(L("Batalkan booking ini?", "Cancel this booking?"))) return;
    setCancelling(true);
    try {
      const ok = await publicCancel(done.r.token);
      if (ok) { setDone({ ...done, cancelled: true }); if (info) void loadBusy(date, info.today); }
      else setErr(L("Booking ini tidak bisa dibatalkan lewat form (sudah mulai atau sudah diubah Receptionist). Hubungi Receptionist.", "This booking can no longer be cancelled here (already started or changed by Reception). Please contact Reception."));
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setCancelling(false); }
  }
  function again() { setDone(null); setA(null); setB(null); setTitle(""); setAtt(""); setNotes(""); setErr(""); }

  const header = (
    <div className={s.bar}>
      <span className={s.logo} aria-hidden="true" />
      <span className={s.barTitle}>Booking {info?.room ?? "Induction Room"}</span>
      <span className={s.chip}>Cikops-FM</span>
    </div>
  );

  if (loadErr && !info) {
    return <main className={s.page}><div className={s.card}>{header}<div className={s.body}><div className={s.err} role="alert">{loadErr}</div></div></div></main>;
  }
  if (!info) return <main className={s.page}><div className={s.card}>{header}<div className={s.loading}>{L("Memuat jadwal…", "Loading schedule…")}</div></div></main>;

  return (
    <main className={s.page}>
      <div className={s.card}>
        {header}
        <div className={s.title}>
          <h1>{done ? (done.cancelled ? L("Booking dibatalkan", "Booking cancelled") : L("Booking berhasil", "Booking confirmed")) : `Booking ${info.room} - PT. Frisian Flag Indonesia`}</h1>
          <p>{done ? (done.cancelled ? L("Jam tersebut sudah kosong kembali.", "That time is free again.") : L("Jadwal Anda sudah masuk ke sistem Receptionist.", "Your slot has been added to the Reception system.")) : L(`Cek jam yang masih kosong, pilih jam, lalu isi data. Jam operasional ${info.open}–${info.close} WIB.`, `Check free times, pick a slot, then fill in your details. Operating hours ${info.open}–${info.close} WIB.`)}</p>
          {!done && <span className={s.live}><i />{L("Jadwal diperbarui otomatis", "Schedule updates automatically")}</span>}
        </div>

        {done ? (
          <div className={s.body}>
            {!done.cancelled && <div className={s.ok}><Check /></div>}
            <div><div className={s.lbl}>{L("Nomor booking", "Booking no.")}</div><div className={s.rcpt}><b>{done.r.receiptNo}</b><em>{done.r.room}</em></div></div>
            <div><div className={s.lbl}>{L("Tanggal", "Date")}</div><div className={s.rcpt}><span>{dayLabel(done.r.date)}</span></div></div>
            <div><div className={s.lbl}>{L("Jam", "Time")}</div><div className={s.rcpt}><b>{done.r.start} – {done.r.end} WIB</b><em>{durText(toMin(done.r.end) - toMin(done.r.start))}</em></div></div>
            <div><div className={s.lbl}>{L("Keperluan", "Purpose")}</div><div className={s.rcpt}><span>{done.title}</span></div></div>
            <div><div className={s.lbl}>PIC</div><div className={s.rcpt}><span>{done.pic}</span></div></div>
            {err && <div className={s.err} role="alert">{err}</div>}
            {!done.cancelled && (
              <>
                <a className={s.btn} href={`/bukti?t=${encodeURIComponent(done.r.token)}`} target="_blank" rel="noreferrer">{L("Lihat / cetak bukti booking", "View / print booking receipt")} <Arrow /></a>
                <button type="button" className={`${s.btn} ${s.danger}`} onClick={cancel} disabled={cancelling}>{cancelling ? L("Membatalkan…", "Cancelling…") : L("Batalkan booking ini", "Cancel this booking")}</button>
                <div className={s.note}>{L("Simpan nomor booking atau tangkap layar halaman ini. Untuk mengubah jadwal, hubungi Receptionist.", "Keep the booking number or take a screenshot. To change the schedule, contact Reception.")}</div>
              </>
            )}
            <button type="button" className={`${s.btn} ${done.cancelled ? "" : s.alt}`} onClick={again}>{L("Booking lagi", "Book again")}</button>
          </div>
        ) : !info.enabled ? (
          <div className={s.body}><div className={s.warn}>{L("Booking lewat form ini sedang ditutup. Silakan hubungi Receptionist untuk memesan Induction Room.", "Booking through this form is currently closed. Please contact Reception to reserve the room.")}</div></div>
        ) : (
          <form className={s.body} onSubmit={(e) => { e.preventDefault(); void submit(); }} noValidate>
            <div className={s.sec}>1 · {L("Pilih tanggal", "Choose a date")}</div>
            <div className={s.days} role="group" aria-label={L("Pilih tanggal", "Choose a date")}>
              {days.map((d) => (
                <button key={d} type="button" className={s.day} aria-pressed={d === date} onClick={() => chooseDate(d)}>
                  <small>{d === info.today ? L("Hari ini", "Today") : fmtDate(d, { weekday: "short" })}</small>
                  <b>{parseISO(d).getDate()}</b>
                  <small>{fmtDate(d, { month: "short" })}</small>
                </button>
              ))}
            </div>
            <div className={s.field}>
              <label htmlFor="tgl">{L("Atau pilih tanggal lain", "Or pick another date")}</label>
              <input id="tgl" className={s.ctl} type="date" min={info.today} max={addDays(info.today, info.maxDays)} value={date} onChange={(e) => e.target.value && chooseDate(e.target.value)} />
            </div>

            <div className={s.sec}>2 · {L("Pilih jam", "Choose time")} — {dayLabel(date)}</div>
            <div className={s.hint}>{freeCount
              ? L(`Ketuk jam mulai, lalu ketuk jam terakhir yang dipakai (maks ${durText(maxSlots * step)}). Slot ${step} menit.`, `Tap the start time, then tap the last slot you need (max ${durText(maxSlots * step)}). ${step}-minute slots.`)
              : L("Tidak ada jam kosong pada tanggal ini. Coba tanggal lain.", "No free time on this date. Try another date.")}</div>
            <div className={s.slots}>
              {slots.map((m) => {
                const bz = isBusy(m), ps = isPast(m);
                const cls = `${s.slot} ${bz ? s.busy : ps ? s.past : ""} ${a !== null && (m === a || (b !== null && m + step === b)) ? s.sel : inRange(m) ? s.rng : ""}`;
                return <button key={m} type="button" className={cls} disabled={bz || ps} onClick={() => tapSlot(m)} aria-pressed={inRange(m)} aria-label={`${fromMin(m)}${bz ? ` ${L("terisi", "booked")}` : ps ? ` ${L("lewat", "past")}` : ""}`}>{fromMin(m)}</button>;
              })}
            </div>
            <div className={s.legend}>
              <span><i style={{ background: "#fff", borderColor: "#b9d8c3" }} />{L("Kosong", "Free")}</span>
              <span><i style={{ background: "#fbe4e6", borderColor: "#f2b8bd" }} />{L("Terisi", "Booked")}</span>
              <span><i style={{ background: "#34499c", borderColor: "#34499c" }} />{L("Dipilih", "Selected")}</span>
            </div>
            {startMin !== null && endMin !== null && (
              <div className={s.pick}><span><b>{fromMin(startMin)} – {fromMin(endMin)}</b> · {durText(endMin - startMin)}</span><button type="button" className={s.ghost} onClick={() => { setA(null); setB(null); }}>{L("Ulangi", "Reset")}</button></div>
            )}

            <div className={s.sec}>3 · {L("Isi data", "Your details")}</div>
            <div className={s.field}>
              <label htmlFor="judul">{L("Keperluan", "Purpose")} *</label>
              <input id="judul" className={s.ctl} type="text" autoComplete="off" maxLength={120} placeholder={L("mis. Induction karyawan baru", "e.g. New employee induction")} value={title} onChange={(e) => setTitle(e.target.value)} />
            </div>
            <div className={s.field}>
              <label htmlFor="pic">{L("Nama PIC", "Person in charge")} *</label>
              <input id="pic" className={s.ctl} type="text" autoComplete="name" maxLength={80} value={pic} onChange={(e) => setPic(e.target.value)} />
            </div>
            <div className={s.field}>
              <label htmlFor="dept">{L("Departemen / Perusahaan", "Department / Company")} *</label>
              <input id="dept" className={s.ctl} type="text" autoComplete="organization" maxLength={80} value={dept} onChange={(e) => setDept(e.target.value)} />
            </div>
            <div className={s.two}>
              <div className={s.field}>
                <label htmlFor="hp">{L("No. HP / WA", "Phone / WhatsApp")} <span>({L("opsional", "optional")})</span></label>
                <input id="hp" className={s.ctl} type="tel" inputMode="tel" autoComplete="tel" maxLength={20} value={phone} onChange={(e) => setPhone(e.target.value)} />
              </div>
              <div className={s.field}>
                <label htmlFor="org">{L("Jumlah peserta", "Attendees")} <span>({L("opsional", "optional")})</span></label>
                <input id="org" className={s.ctl} type="number" inputMode="numeric" min={1} max={500} value={att} onChange={(e) => setAtt(e.target.value)} />
              </div>
            </div>
            <div className={s.field}>
              <label htmlFor="mail">Email <span>({L("opsional", "optional")})</span></label>
              <input id="mail" className={s.ctl} type="email" inputMode="email" autoComplete="email" maxLength={120} data-nocaps value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <div className={s.field}>
              <label htmlFor="cat">{L("Catatan", "Notes")} <span>({L("opsional", "optional")})</span></label>
              <textarea id="cat" className={s.ctl} maxLength={200} data-nocaps placeholder={L("mis. butuh proyektor, layout kelas", "e.g. need a projector, classroom layout")} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </div>

            {err && <div className={s.err} role="alert">{err}</div>}
            <button type="submit" className={s.btn} disabled={!ready || saving}>
              {saving ? L("Menyimpan…", "Saving…") : a === null ? L("Pilih jam dulu", "Pick a time first") : <>{L("Booking", "Book")} {fromMin(a)}–{fromMin(endMin ?? a + step)} <Arrow /></>}
            </button>
            <div className={s.note}>{L("Tanpa login. Jam yang terisi tidak menampilkan nama atau keperluan pemesan lain.", "No login needed. Booked times do not show other people's names or purposes.")}</div>
          </form>
        )}
      </div>
    </main>
  );
}
