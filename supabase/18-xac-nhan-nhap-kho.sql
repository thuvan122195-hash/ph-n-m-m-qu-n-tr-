-- 18 · HÀNH CHÍNH TỔNG HỢP XÁC NHẬN HÀNG QC BÀN GIAO (Sếp dặn 29/12/2026)
-- Chạy SAU 14. Chạy lại nhiều lần không sao, không xoá dữ liệu.
-- QC lập phiếu nhập → "cho" (chờ đếm, CHƯA tính vào kho) → "du" thì vào kho, "thieu" thì đứng ngoài kho.
-- Phiếu nhập lập trước ngày có file này để trống xac_nhan, coi như đã vào kho.
begin;
alter table public.phieu_tp add column if not exists xac_nhan text check (xac_nhan in ('cho', 'du', 'thieu'));
alter table public.phieu_tp add column if not exists xac_nhan_ma text;
alter table public.phieu_tp add column if not exists xac_nhan_luc timestamptz;
alter table public.phieu_tp add column if not exists thieu_gi text;

create or replace view public.ton_tp with (security_invoker = true) as
  select d.don_id, d.mau, d.size, d.kho,
    sum(case when p.loai = 'nhap' and coalesce(p.xac_nhan, 'du') = 'du' then d.so_luong else 0 end)::int as nhap,
    sum(case when p.loai = 'xuat' then d.so_luong else 0 end)::int as xuat,
    sum(case when p.loai = 'xuat' then -d.so_luong when p.loai = 'nhap' and coalesce(p.xac_nhan, 'du') = 'du' then d.so_luong else 0 end)::int as ton,
    sum(case when p.loai = 'nhap' and p.xac_nhan in ('cho', 'thieu') then d.so_luong else 0 end)::int as cho
  from public.phieu_tp_dong d join public.phieu_tp p on p.id = d.phieu_id
  where p.huy_luc is null and p.loai <> 'ban_giao' group by 1, 2, 3, 4;

create or replace function public.lap_phieu_tp(p_loai text, p_ma text, p_khach text, p_tt jsonb, p_dong jsonb) returns public.phieu_tp
language plpgsql security definer set search_path = public as $$
declare p phieu_tp; ngay_vn date := (now() at time zone 'Asia/Ho_Chi_Minh')::date; dau text; n int;
begin
  if p_dong is null or jsonb_array_length(p_dong) = 0 then raise exception 'KHO: phiếu chưa có dòng hàng nào.'; end if;
  perform pg_advisory_xact_lock(26122026);
  dau := case p_loai when 'nhap' then 'NKTP' when 'xuat' then 'XKTP' else 'BBTP' end || to_char(ngay_vn, '-YYMMDD-');
  select coalesce(max(substr(so, length(dau) + 1)::int), 0) + 1 into n from phieu_tp where so like dau || '%';
  insert into phieu_tp (so, loai, ngay, ten_khach, thong_tin, nguoi_ma, xac_nhan)
    values (dau || lpad(n::text, greatest(2, length(n::text)), '0'), p_loai, ngay_vn, p_khach, coalesce(p_tt, '{}'), p_ma, case when p_loai = 'nhap' then 'cho' end) returning * into p;
  insert into phieu_tp_dong (phieu_id, don_id, mau, size, kho, so_luong)
    select p.id, x.don_id, coalesce(x.mau, ''), x.size, coalesce(x.kho, 'thanh_pham'), x.so_luong
    from jsonb_to_recordset(p_dong) as x(don_id uuid, mau text, size text, kho text, so_luong int);
  perform kho_tp_khong_am();
  return p;
end $$;

create or replace function public.huy_phieu_tp(p_so text, p_ma text, p_quan_ly boolean) returns text
language plpgsql security definer set search_path = public as $$
declare p phieu_tp;
begin
  perform pg_advisory_xact_lock(26122026);
  select * into p from phieu_tp where so = p_so;
  if not found then return 'Không thấy phiếu ' || p_so || '.'; end if;
  if p.huy_luc is not null then return 'Phiếu ' || p_so || ' đã huỷ từ trước.'; end if;
  if not p_quan_ly and p.nguoi_ma is distinct from p_ma then return 'Chỉ người lập phiếu hoặc Quản lý huỷ được ' || p_so || '.'; end if;
  if p.xac_nhan = 'du' and not p_quan_ly then return 'Phiếu ' || p_so || ' đã xác nhận đủ và nhập kho, chỉ Quản lý huỷ được.'; end if;
  update phieu_tp set huy_luc = now(), huy_ma = p_ma where id = p.id;
  perform kho_tp_khong_am();
  return 'Đã huỷ phiếu ' || p_so || '.';
end $$;

-- Đủ → vào kho. Thiếu → ghi thiếu gì; QC bù đủ thì xác nhận lại, hoặc huỷ phiếu rồi nhập số thật.
create or replace function public.xac_nhan_phieu_tp(p_so text, p_ma text, p_ket text, p_thieu text) returns public.phieu_tp
language plpgsql security definer set search_path = public as $$
declare p phieu_tp;
begin
  if p_ket is null or p_ket not in ('du', 'thieu') then raise exception 'KHO: chọn đủ hoặc thiếu.'; end if;
  if p_ket = 'thieu' and coalesce(btrim(p_thieu), '') = '' then raise exception 'KHO: ghi rõ thiếu màu nào, size nào, mấy cái.'; end if;
  perform pg_advisory_xact_lock(26122026);
  select * into p from phieu_tp where so = p_so;
  if not found or p.loai <> 'nhap' then raise exception 'KHO: không thấy phiếu nhập kho %.', p_so; end if;
  if p.huy_luc is not null then raise exception 'KHO: phiếu % đã huỷ.', p_so; end if;
  if coalesce(p.xac_nhan, 'du') = 'du' then raise exception 'KHO: phiếu % đã nhập kho rồi.', p_so; end if;
  if p.nguoi_ma = p_ma then raise exception 'KHO: người bàn giao không tự xác nhận được, phải người khác đếm.'; end if;
  update phieu_tp set xac_nhan = p_ket, xac_nhan_ma = p_ma, xac_nhan_luc = now(),
    thieu_gi = case when p_ket = 'thieu' then left(btrim(p_thieu), 300) else thieu_gi end where id = p.id returning * into p;
  return p;
end $$;
revoke execute on function public.xac_nhan_phieu_tp(text, text, text, text) from public, anon, authenticated;
grant execute on function public.xac_nhan_phieu_tp(text, text, text, text) to service_role;
notify pgrst, 'reload schema';
commit;
