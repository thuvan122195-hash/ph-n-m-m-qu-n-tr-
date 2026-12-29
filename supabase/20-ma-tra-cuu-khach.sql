-- 20 · MÃ KHÁCH HÀNG ĐỂ KHÁCH TỰ XEM ĐƠN (Sếp dặn 29/12/2026). Chạy lại nhiều lần không sao, không xoá dữ liệu.
-- Mã = mã khách + 8 ký tự ngẫu nhiên, chỉ máy chủ (api/khach.js) đọc và ghi được bảng này.
create table if not exists public.ma_tra_cuu (
  khach_id uuid primary key references public.khach_hang(id) on delete cascade,
  ma       text not null unique,
  khoa     boolean not null default false,
  tao_ma   text, tao_luc timestamptz not null default now(),
  xem_luc  timestamptz, so_lan integer not null default 0);
alter table public.ma_tra_cuu enable row level security;
revoke all on public.ma_tra_cuu from anon, authenticated;
grant all on public.ma_tra_cuu to service_role;
notify pgrst, 'reload schema';
