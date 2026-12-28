-- 15 · DANH BẠ LẤY THEO LINK GOOGLE SHEET: khách hàng, nhà cung cấp, vệ tinh (Sếp dặn 28/12/2026)
-- Chạy SAU 13. Chạy lại nhiều lần không sao. nguon_sheet = lần trước Sheet ghi gì, để biết ô nào vừa đổi trên Sheet.
alter table public.khach_hang   add column if not exists nguon_sheet jsonb;
alter table public.khach_hang   add column if not exists nhan text;          -- nhãn / thương hiệu của khách
alter table public.khach_hang   add column if not exists ten_hd text;        -- tên ghi trên hợp đồng, hoá đơn
alter table public.khach_hang   add column if not exists email text;
alter table public.khach_hang   add column if not exists dia_chi_giao text;
alter table public.nha_cung_cap add column if not exists nguon_sheet jsonb;
alter table public.nha_cung_cap add column if not exists nhom text;          -- vải, ren, dây kéo…
alter table public.nha_cung_cap add column if not exists gia_tham_khao text; -- giá hỏi được, KHÔNG dùng để tính nợ
alter table public.ve_tinh      add column if not exists nguon_sheet jsonb;
alter table public.ve_tinh      add column if not exists so_tho text;
alter table public.ve_tinh      add column if not exists sl_trung_binh integer;
alter table public.ve_tinh      add column if not exists diem numeric;       -- điểm đánh giá Sếp chấm trên Sheet

-- Mỗi link một dòng: địa chỉ Sheet, lần cập nhật cuối, chỗ cần người xem lại
create table if not exists public.danh_ba_nguon (
  loai text primary key check (loai in ('khach', 'ncc', 've_tinh', 'gia')),
  sheet_id text not null, tab text not null default '',
  so_dong integer not null default 0, lan_cuoi timestamptz, bao text[] not null default '{}');
alter table public.danh_ba_nguon enable row level security;
drop policy if exists "tien danh_ba_nguon" on public.danh_ba_nguon;
create policy "tien danh_ba_nguon" on public.danh_ba_nguon for select to authenticated using (public.quyen_tien());
notify pgrst, 'reload schema';
