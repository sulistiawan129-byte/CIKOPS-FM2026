-- 17 — Form publik Booking Induction Room (QR)
-- Siapa pun yang memindai QR bisa melihat jam yang masih kosong dan membooking Induction Room tanpa login.
-- Booking masuk ke tabel yang sama dengan modul Receptionist → Induction Room (grid mingguan, Kalender & Agenda, Bukti)
-- dan muncul seketika di layar staf (realtime).
--
--   • Pengunjung (anon) HANYA lewat fungsi di bawah — tabel tetap tertutup (RLS), nama & keperluan booking orang lain tidak terlihat:
--       rcp_public_room_info()   → nama ruang, jam operasional, "hari ini" WIB
--       rcp_public_room_slots()  → hanya jam terisi (tanggal, mulai, selesai) tanpa nama/keperluan
--       rcp_public_room_book()   → membuat booking (jadwal bentrok / di luar jam operasional ditolak oleh pengaman yang sama dengan jalur staf)
--       rcp_public_room_cancel() → membatalkan booking sendiri (butuh token rahasia dari bukti), hanya yang dibuat lewat form & belum mulai
--   • Pengaman: maks 60 hari ke depan, maks 8 jam per booking, maks 5 booking aktif per nama, maks 30 booking publik / 10 menit.
--   • Saklar: rcp_settings.public_booking (matikan dari Receptionist → Induction Room → Link & QR).
--
-- Jalankan sekali di Supabase SQL Editor CIKOPS, sesudah 01_dasar.sql (modul Receptionist). Aman diulang.

alter table rcp_room_bookings add column if not exists source text not null default 'staff';   -- 'staff' | 'publik'
alter table rcp_settings      add column if not exists public_booking boolean not null default true;

-- 1) Info ruang untuk halaman publik
create or replace function rcp_public_room_info() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare st rcp_settings%rowtype; v_now timestamp := (now() at time zone 'Asia/Jakarta');
begin
  select * into st from rcp_settings where id = 1;
  return jsonb_build_object(
    'room', coalesce(st.room_name, 'Induction Room'),
    'open', to_char(coalesce(st.open_time, '06:00'::time), 'HH24:MI'),
    'close', to_char(coalesce(st.close_time, '22:00'::time), 'HH24:MI'),
    'slot', coalesce(st.slot_minutes, 30),
    'today', v_now::date,
    'now', to_char(v_now, 'HH24:MI'),
    'enabled', coalesce(st.public_booking, true),
    'max_days', 60, 'max_minutes', 480);
end $$;
revoke all on function rcp_public_room_info() from public;
grant execute on function rcp_public_room_info() to anon, authenticated;

-- 2) Jam terisi (tanpa nama / keperluan)
create or replace function rcp_public_room_slots(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_today date := rcp_today(); v_from date; v_to date;
begin
  v_from := greatest(coalesce(p_from, v_today), v_today);
  v_to   := least(coalesce(p_to, v_from), v_from + 31);
  return coalesce((
    select jsonb_agg(jsonb_build_object('date', b.booking_date, 'start', to_char(b.start_time, 'HH24:MI'), 'end', to_char(b.end_time, 'HH24:MI'))
                     order by b.booking_date, b.start_time)
      from rcp_room_bookings b where b.booking_date between v_from and v_to), '[]'::jsonb);
end $$;
revoke all on function rcp_public_room_slots(date, date) from public;
grant execute on function rcp_public_room_slots(date, date) to anon, authenticated;

-- 3) Booking dari form publik
create or replace function rcp_public_room_book(
  p_date date, p_start time, p_end time, p_title text, p_pic text, p_department text,
  p_email text default '', p_phone text default '', p_attendees int default null, p_notes text default ''
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  st rcp_settings%rowtype;
  v_now timestamp := (now() at time zone 'Asia/Jakarta');
  v_today date := (now() at time zone 'Asia/Jakarta')::date;
  v_title text := regexp_replace(trim(coalesce(p_title, '')), '\s+', ' ', 'g');
  v_pic   text := regexp_replace(trim(coalesce(p_pic, '')), '\s+', ' ', 'g');
  v_dept  text := regexp_replace(trim(coalesce(p_department, '')), '\s+', ' ', 'g');
  v_email text := lower(trim(coalesce(p_email, '')));
  v_phone text := regexp_replace(trim(coalesce(p_phone, '')), '[^0-9+ -]', '', 'g');
  v_notes text := regexp_replace(trim(coalesce(p_notes, '')), '\s+', ' ', 'g');
  v_id uuid; v_token text; v_no text; v_room text;
begin
  select * into st from rcp_settings where id = 1;
  if found and not coalesce(st.public_booking, true) then
    raise exception 'Booking lewat form ini sedang ditutup. Silakan hubungi Receptionist.';
  end if;
  if p_date is null or p_start is null or p_end is null then raise exception 'Pilih tanggal dan jam booking.'; end if;
  if p_date < v_today then raise exception 'Tanggal sudah lewat.'; end if;
  if p_date > v_today + 60 then raise exception 'Booking hanya bisa untuk 60 hari ke depan.'; end if;
  if p_end <= p_start then raise exception 'Jam selesai harus setelah jam mulai.'; end if;
  if p_date = v_today and p_end <= v_now::time then raise exception 'Jam itu sudah lewat. Pilih jam berikutnya.'; end if;
  if extract(epoch from (p_end - p_start)) / 60 > 480 then raise exception 'Satu booking maksimal 8 jam. Untuk lebih lama, hubungi Receptionist.'; end if;
  if char_length(v_title) < 2 or char_length(v_title) > 120 then raise exception 'Keperluan harus diisi (2–120 huruf).'; end if;
  if char_length(v_pic)   < 2 or char_length(v_pic)   > 80  then raise exception 'Nama PIC harus diisi (2–80 huruf).'; end if;
  if char_length(v_dept)  < 1 or char_length(v_dept)  > 80  then raise exception 'Departemen / perusahaan harus diisi.'; end if;
  if v_email <> '' and (char_length(v_email) > 120 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then raise exception 'Format email tidak valid.'; end if;
  if char_length(v_phone) > 20 then raise exception 'Nomor HP terlalu panjang.'; end if;
  if char_length(v_notes) > 200 then raise exception 'Catatan maksimal 200 huruf.'; end if;
  if p_attendees is not null and (p_attendees < 1 or p_attendees > 500) then raise exception 'Jumlah peserta tidak valid.'; end if;

  perform pg_advisory_xact_lock(hashtext('rcp_room_public'));

  if (select count(*) from rcp_room_bookings where source = 'publik' and created_at > now() - interval '10 minutes') >= 30 then
    raise exception 'Terlalu banyak booking dalam waktu singkat. Coba lagi beberapa menit lagi.';
  end if;
  if (select count(*) from rcp_room_bookings where source = 'publik' and lower(pic_name) = lower(v_pic) and booking_date >= v_today) >= 5 then
    raise exception 'Anda sudah punya 5 booking aktif lewat form. Batalkan salah satu atau hubungi Receptionist.';
  end if;

  v_room := coalesce(st.room_name, 'Induction Room');
  begin
    insert into rcp_room_bookings (room, booking_date, start_time, end_time, title, pic_name, pic_email, department, attendees, notes, created_by, source)
    values (v_room, p_date, p_start, p_end, v_title, v_pic, v_email, v_dept, p_attendees,
            trim(both ' · ' from concat_ws(' · ', nullif('HP: ' || v_phone, 'HP: '), nullif(v_notes, ''))),
            'Form publik', 'publik')
    returning id, share_token, receipt_no into v_id, v_token, v_no;
  exception when sqlstate '23P01' then
    -- jangan bocorkan judul booking orang lain
    raise exception 'Jam itu baru saja dibooking orang lain. Pilih jam yang masih kosong.';
  end;

  return jsonb_build_object('id', v_id, 'receipt_no', v_no, 'token', v_token, 'room', v_room,
    'date', p_date, 'start', to_char(p_start, 'HH24:MI'), 'end', to_char(p_end, 'HH24:MI'));
end $$;
revoke all on function rcp_public_room_book(date, time, time, text, text, text, text, text, int, text) from public;
grant execute on function rcp_public_room_book(date, time, time, text, text, text, text, text, int, text) to anon, authenticated;

-- 4) Batalkan (token rahasia dari bukti; hanya booking dari form & belum mulai)
create or replace function rcp_public_room_cancel(p_token text) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_now timestamp := (now() at time zone 'Asia/Jakarta'); v_id uuid;
begin
  if coalesce(length(p_token), 0) < 16 then return false; end if;
  delete from rcp_room_bookings
   where share_token = p_token and source = 'publik'
     and (booking_date > v_now::date or (booking_date = v_now::date and start_time > v_now::time))
  returning id into v_id;
  return v_id is not null;
end $$;
revoke all on function rcp_public_room_cancel(text) from public;
grant execute on function rcp_public_room_cancel(text) to anon, authenticated;

-- 5) Realtime: layar staf menerima booking baru seketika (RLS tetap berlaku: hanya staf yang menerima isi barisnya)
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'rcp_room_bookings') then
    alter publication supabase_realtime add table public.rcp_room_bookings;
  end if;
end $$;

notify pgrst, 'reload schema';

select 'booking dari form publik' as cek, count(*)::text as hasil from rcp_room_bookings where source = 'publik'
union all select 'form publik aktif', coalesce((select public_booking::text from rcp_settings where id = 1), 'true');
