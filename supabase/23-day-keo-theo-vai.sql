-- 23 · Bảng "Vải - dây kéo" của kho (30/12/2026): mỗi màu vải có số dây chính, mã dây theo độ dài 25, 40, 60, dây thay thế. Chạy SAU 09. Dữ liệu nạp riêng, không để trong file này.
alter table public.mau_day_keo
  add column if not exists so_day   text not null default '',
  add column if not exists dk25     text not null default '',
  add column if not exists dk40     text not null default '',
  add column if not exists dk60     text not null default '',
  add column if not exists thay_the text not null default '',
  add column if not exists gan_mau  boolean not null default false;
alter table public.mau_day_keo alter column ma_mau_day_keo set default '';
notify pgrst, 'reload schema';
