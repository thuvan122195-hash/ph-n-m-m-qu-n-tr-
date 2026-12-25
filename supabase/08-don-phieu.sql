-- 08 · PHIẾU TRIỂN KHAI CỦA ĐƠN (25/12/2026): giá bán, giá sản xuất, định mức, tiêu chuẩn, số cắt thực tế.
-- Để riêng khỏi don_hang vì mọi nhân viên đều xem được bảng đơn; bảng này CHỈ Quản lý / Quản trị xem.
-- Chỉ máy chủ bot (khoá bí mật) ghi. Chạy lại nhiều lần không sao.
create table if not exists public.don_phieu (
  don_id         uuid primary key references public.don_hang(id) on delete cascade,
  gia_ban        numeric check (gia_ban is null or gia_ban >= 0),            -- đồng / cái
  gia_san_xuat   numeric check (gia_san_xuat is null or gia_san_xuat >= 0),  -- đồng / cái
  so_cat         integer check (so_cat is null or so_cat >= 0),              -- số cắt thực tế
  chi_tiet       jsonb,                                                      -- [{mau,size,so_luong}]
  dinh_muc       jsonb,                                                      -- [{loai,ma,mau,ten,so_luong,don_vi}] cho 1 sản phẩm
  tieu_chuan     text,
  nguon          text,
  sua_luc        timestamptz not null default now()
);
alter table public.don_phieu enable row level security;
drop policy if exists "ql xem don_phieu" on public.don_phieu;
create policy "ql xem don_phieu" on public.don_phieu for select to authenticated using (public.la_quan_ly());
-- Phiếu đầu vào đơn hàng: loại đơn, VAT, cọc, tỉ lệ lỗi, thông tin khách mới (chỉ Quản lý xem, như cả bảng)
alter table public.don_phieu add column if not exists thong_tin jsonb;
