-- 16 · SỐ GIỜ LÀM của vệ tinh, lấy theo link Sheet (Sếp dặn 29/12/2026). Chạy sau 15. Chạy lại nhiều lần không sao.
alter table public.ve_tinh add column if not exists so_gio numeric;
notify pgrst, 'reload schema';
