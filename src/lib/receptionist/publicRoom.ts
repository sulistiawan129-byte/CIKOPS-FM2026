/* Booking Induction Room — jalur publik (tanpa login) untuk halaman /booking-room. Fungsi database: supabase/17_booking_induction_publik.sql. */

import { supabase } from "../supabaseClient";
import { L } from "../i18n";

export interface PublicRoomInfo {
  room: string; open: string; close: string; slot: number;
  /** Hari ini menurut WIB (YYYY-MM-DD) dan jam sekarang (HH:MM) saat data diambil */
  today: string; now: string; enabled: boolean; maxDays: number; maxMinutes: number;
}
export interface BusySlot { date: string; start: string; end: string }
export interface PublicBookInput {
  date: string; start: string; end: string; title: string; pic: string; department: string; email: string; phone: string; attendees: number | null; notes: string;
}
export interface PublicBooking { id: string; receiptNo: string; token: string; room: string; date: string; start: string; end: string }

const SQL_MSG = () => L("Form booking belum aktif di database — jalankan supabase/17_booking_induction_publik.sql di Supabase SQL Editor.", "The booking form is not enabled yet — run supabase/17_booking_induction_publik.sql in the Supabase SQL Editor.");
const isMissing = (e: { code?: string; message?: string } | null) =>
  !!e && (e.code === "42883" || e.code === "PGRST202" || (/rcp_public_room/i.test(e.message ?? "") && /does not exist|could not find/i.test(e.message ?? "")));
const hm = (t: unknown) => String(t ?? "").slice(0, 5);

export async function getPublicRoomInfo(): Promise<PublicRoomInfo> {
  const { data, error } = await supabase.rpc("rcp_public_room_info");
  if (isMissing(error)) throw new Error(SQL_MSG());
  if (error) throw new Error(error.message);
  const r = data as Record<string, unknown>;
  return {
    room: String(r.room ?? "Induction Room"), open: hm(r.open), close: hm(r.close), slot: Number(r.slot) || 30,
    today: String(r.today ?? "").slice(0, 10), now: hm(r.now), enabled: r.enabled !== false, maxDays: Number(r.max_days) || 60, maxMinutes: Number(r.max_minutes) || 480,
  };
}

/** Jam yang sudah terisi (tanpa nama / keperluan), maks 32 hari dari `from`. */
export async function getBusySlots(from: string, to: string): Promise<BusySlot[]> {
  const { data, error } = await supabase.rpc("rcp_public_room_slots", { p_from: from, p_to: to });
  if (isMissing(error)) throw new Error(SQL_MSG());
  if (error) throw new Error(error.message);
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({ date: String(r.date).slice(0, 10), start: hm(r.start), end: hm(r.end) }));
}

export async function publicBook(i: PublicBookInput): Promise<PublicBooking> {
  const { data, error } = await supabase.rpc("rcp_public_room_book", {
    p_date: i.date, p_start: i.start, p_end: i.end, p_title: i.title, p_pic: i.pic, p_department: i.department,
    p_email: i.email, p_phone: i.phone, p_attendees: i.attendees, p_notes: i.notes,
  });
  if (isMissing(error)) throw new Error(SQL_MSG());
  if (error) throw new Error(error.message);
  const r = data as Record<string, unknown>;
  return { id: String(r.id), receiptNo: String(r.receipt_no ?? ""), token: String(r.token ?? ""), room: String(r.room ?? ""), date: String(r.date).slice(0, 10), start: hm(r.start), end: hm(r.end) };
}

/** Batalkan booking milik sendiri (token dari hasil booking). true = berhasil dibatalkan. */
export async function publicCancel(token: string): Promise<boolean> {
  const { data, error } = await supabase.rpc("rcp_public_room_cancel", { p_token: token });
  if (isMissing(error)) throw new Error(SQL_MSG());
  if (error) throw new Error(error.message);
  return data === true;
}
