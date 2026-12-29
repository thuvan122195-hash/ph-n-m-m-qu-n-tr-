-- 17 · Kho theo link Google Sheet (Sếp dặn 29/12/2026). Chạy SAU 15. Địa chỉ link thêm riêng, không để trong file này.
alter table public.danh_ba_nguon drop constraint if exists danh_ba_nguon_loai_check;
alter table public.danh_ba_nguon add constraint danh_ba_nguon_loai_check check (loai in ('khach', 'ncc', 've_tinh', 'gia', 'kho'));
