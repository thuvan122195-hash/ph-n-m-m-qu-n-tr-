-- =====================================================================
-- 04 · Danh sách ghế (tên tài khoản) cho các trang báo cáo
-- Chạy SAU 00 → 01 → 02 → 03. Dán vào Supabase → SQL Editor → Run.
-- Chỉ trả về mã ghế, tên, chức vụ của người đang làm — KHÔNG có lương, SĐT.
-- Dùng để báo cáo QC hiện "QC01 · tên" thay vì mã máy.
-- =====================================================================
create or replace function public.ds_ghe()
returns table (id uuid, ma_nv text, ho_ten text, chuc_vu text)
language sql stable security definer set search_path = public as $$
  select n.id, n.ma_nv, n.ho_ten, n.chuc_vu
  from public.nhan_vien n
  where public.la_nv_dang_lam();
$$;
revoke all on function public.ds_ghe() from public;
grant execute on function public.ds_ghe() to authenticated;
