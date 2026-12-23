-- 07 · LIÊN KẾT TÀI KHOẢN ZALO ↔ MÃ GHẾ (23/12/2026)
-- Nhân viên nhắn Bot VANSILK "đăng ký QC02" → bot ghi vào đây. Chỉ máy chủ bot (khoá bí mật) ghi; Quản lý xem được.
-- Chạy lại nhiều lần không sao.
create table if not exists public.zalo_lien_ket (
  zalo_id   text primary key,               -- mã người dùng Zalo do bot nhận
  ma_nv     text not null unique references public.nhan_vien(ma_nv) on update cascade,
  ten_zalo  text,
  tao_luc   timestamptz not null default now()
);
alter table public.zalo_lien_ket enable row level security;
drop policy if exists "ql xem zalo_lien_ket" on public.zalo_lien_ket;
create policy "ql xem zalo_lien_ket" on public.zalo_lien_ket for select to authenticated using (public.la_quan_ly());
drop policy if exists "ql xoa zalo_lien_ket" on public.zalo_lien_ket;
create policy "ql xoa zalo_lien_ket" on public.zalo_lien_ket for delete to authenticated using (public.la_quan_ly());

-- Nhật ký mọi tin / ảnh gửi bot (để đối chiếu, không xoá)
create table if not exists public.zalo_tin (
  id        bigint generated always as identity primary key,
  zalo_id   text,
  ma_nv     text,
  loai      text,                            -- text / image / khac
  noi_dung  text,
  anh_url   text,
  tao_luc   timestamptz not null default now()
);
alter table public.zalo_tin enable row level security;
drop policy if exists "ql xem zalo_tin" on public.zalo_tin;
create policy "ql xem zalo_tin" on public.zalo_tin for select to authenticated using (public.la_quan_ly());
