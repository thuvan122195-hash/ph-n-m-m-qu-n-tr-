-- 09 · BẢNG MÀU DÂY KÉO THEO MÀU VẢI (25/12/2026): cắt màu vải nào thì bot trừ đúng màu dây kéo đó. Chạy lại nhiều lần không sao.
create table if not exists public.mau_day_keo (
  id              uuid primary key default gen_random_uuid(),
  ma_vai          text not null default '',   -- '' = áp cho mọi mã vải cùng mã màu
  ma_mau          text not null,
  ma_day_keo      text not null default '',   -- '' = lấy mã / tên dây kéo ghi ở định mức
  ma_mau_day_keo  text not null,
  unique (ma_vai, ma_mau)
);
alter table public.mau_day_keo enable row level security;
drop policy if exists "nv xem mau_day_keo" on public.mau_day_keo;
create policy "nv xem mau_day_keo" on public.mau_day_keo for select to authenticated using (public.la_nv_dang_lam());
drop policy if exists "ql sua mau_day_keo" on public.mau_day_keo;
create policy "ql sua mau_day_keo" on public.mau_day_keo for all to authenticated using (public.la_quan_ly()) with check (public.la_quan_ly());
