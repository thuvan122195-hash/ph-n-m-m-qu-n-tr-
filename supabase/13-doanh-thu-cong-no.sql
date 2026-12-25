-- 13 · DOANH THU, HOÁ ĐƠN, CÔNG NỢ KHÁCH + NHÀ CUNG CẤP, LOẠI LỖI CỦA VỆ TINH (Sếp dặn 25/12/2026)
-- Chạy SAU 05, 10, 12. Chạy lại nhiều lần không sao. Tiền chỉ Giám đốc / Quản lý và Kế toán xem được.
alter table public.don_hang add column if not exists da_xuat_hd  boolean not null default false;  -- dấu tick đã xuất hoá đơn
alter table public.don_hang add column if not exists so_hoa_don  text;
alter table public.don_hang add column if not exists ngay_hoa_don date;
alter table public.don_hang add column if not exists so_giao     integer check (so_giao >= 0);     -- số giao thật; trống = lấy số lượng đơn
alter table public.qc_lan   add column if not exists loai_loi    text[] not null default '{}';     -- VD {"Đường may","Lệch thông số"}
alter table public.phieu_kho add column if not exists tien_thue  bigint not null default 0 check (tien_thue >= 0); -- thuế GTGT trên hoá đơn mua

create or replace function public.quyen_tien() returns boolean
language sql stable security definer set search_path = public as $$ select public.ghe_toi() in ('toan_quyen', 'ke_toan') $$;
grant execute on function public.quyen_tien() to authenticated;

-- Chỉ Quản lý và Kế toán đánh dấu hoá đơn
create or replace function public.don_hang_c_hoa_don() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.quyen_tien() then
    if tg_op = 'INSERT' then
      new.da_xuat_hd := false; new.so_hoa_don := null; new.ngay_hoa_don := null;
    elsif (new.da_xuat_hd, new.so_hoa_don, new.ngay_hoa_don) is distinct from (old.da_xuat_hd, old.so_hoa_don, old.ngay_hoa_don) then
      raise exception 'Chỉ Quản lý hoặc Kế toán đánh dấu hoá đơn.';
    end if;
  end if;
  if new.da_xuat_hd and new.ngay_hoa_don is null then new.ngay_hoa_don := (now() at time zone 'Asia/Ho_Chi_Minh')::date; end if;
  if not new.da_xuat_hd then new.so_hoa_don := null; new.ngay_hoa_don := null; end if;
  return new;
end $$;
drop trigger if exists don_hang_c_hoa_don on public.don_hang;
create trigger don_hang_c_hoa_don before insert or update on public.don_hang for each row execute function public.don_hang_c_hoa_don();

-- Danh sách khách và nhà cung cấp, kèm số nợ lúc bắt đầu dùng app
create table if not exists public.khach_hang (
  id uuid primary key default gen_random_uuid(),
  ma text unique, ten text not null unique,
  ten_khac text[] not null default '{}',                 -- tên khác hay ghi trên phiếu, để gom về một khách
  sdt text, mst text, dia_chi text,
  no_dau_ky bigint not null default 0,                   -- khách còn nợ mình; số âm = khách trả trước
  ngay_dau_ky date,                                      -- đơn giao TRƯỚC ngày này đã nằm trong nợ đầu kỳ
  han_no_ngay integer not null default 15 check (han_no_ngay >= 0),
  ghi_chu text, tao_luc timestamptz not null default now());
create table if not exists public.nha_cung_cap (
  id uuid primary key default gen_random_uuid(),
  ma text unique, ten text not null unique,
  ten_khac text[] not null default '{}',
  mat_hang text, sdt text, mst text, dia_chi text,
  no_dau_ky bigint not null default 0,                   -- mình còn nợ họ; số âm = mình trả trước
  ngay_dau_ky date,
  han_no_ngay integer check (han_no_ngay >= 0),          -- trống = chưa rõ hạn
  ghi_chu text, tao_luc timestamptz not null default now());

-- Tiền khách trả: gắn với một đơn, hoặc chỉ gắn khách (trả nợ cũ)
create table if not exists public.thu_tien (
  id bigint generated always as identity primary key,
  don_id uuid references public.don_hang(id) on delete restrict,
  khach_id uuid references public.khach_hang(id) on delete restrict,
  ngay date not null default current_date,
  so_tien bigint not null check (so_tien > 0),
  ghi_chu text, nguoi uuid default auth.uid(), tao_luc timestamptz not null default now(),
  check ((don_id is null) <> (khach_id is null)));
create index if not exists thu_tien_don_idx on public.thu_tien(don_id);
-- Sổ nhà cung cấp: 'mua' = mua không qua phiếu nhập kho; 'tra' = mình trả tiền. Phiếu nhập kho tự tính vào nợ, không ghi lại ở đây.
create table if not exists public.so_ncc (
  id bigint generated always as identity primary key,
  ncc_id uuid not null references public.nha_cung_cap(id) on delete restrict,
  loai text not null check (loai in ('mua', 'tra')),
  ngay date not null default current_date,
  so_tien bigint not null check (so_tien > 0),
  so_hoa_don text, ghi_chu text, nguoi uuid default auth.uid(), tao_luc timestamptz not null default now());

do $$ declare t text; begin
  foreach t in array array['khach_hang', 'nha_cung_cap', 'thu_tien', 'so_ncc'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "tien %1$s" on public.%1$I', t);
    execute format('create policy "tien %1$s" on public.%1$I for all to authenticated using (public.quyen_tien()) with check (public.quyen_tien())', t);
  end loop;
end $$;
drop policy if exists "ke toan xem don_phieu" on public.don_phieu;
create policy "ke toan xem don_phieu" on public.don_phieu for select to authenticated using (public.quyen_tien());

-- Điền giá bán: đi qua hàm này để luôn có sổ ghi ai đổi giá
create or replace function public.ghi_gia_ban(p_don uuid, p_gia numeric, p_vat text) returns void
language plpgsql security definer set search_path = public as $$
declare cu record;
begin
  if not public.quyen_tien() then raise exception 'Chỉ Quản lý hoặc Kế toán điền giá bán.'; end if;
  if p_gia is null or p_gia <= 0 then raise exception 'Giá bán phải lớn hơn 0.'; end if;
  if p_vat is null or p_vat not in ('chua_gom', 'da_gom', '') then raise exception 'Chọn giá đã gồm hay chưa gồm thuế.'; end if;
  select gia_ban, thong_tin->>'vat' as vat into cu from don_phieu where don_id = p_don;
  insert into don_phieu (don_id, gia_ban, thong_tin, nguon) values (p_don, p_gia, jsonb_build_object('vat', p_vat), 'Trang công nợ')
  on conflict (don_id) do update set gia_ban = excluded.gia_ban,
    thong_tin = coalesce(don_phieu.thong_tin, '{}'::jsonb) || jsonb_build_object('vat', p_vat), sua_luc = now();
  insert into tien_lich_su (don_id, viec, cu, moi) values (p_don, 'gia_ban', cu.gia_ban::text || ' ' || coalesce(cu.vat, ''), p_gia::text || ' ' || p_vat);
end $$;
revoke execute on function public.ghi_gia_ban(uuid, numeric, text) from public, anon;
grant execute on function public.ghi_gia_ban(uuid, numeric, text) to authenticated;

-- Sổ ghi: xoá / sửa khoản tiền, đổi nợ đầu kỳ, đánh dấu hoá đơn
create or replace function public.ghi_so_cong_no() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'don_hang' then
    if (new.da_xuat_hd, new.so_hoa_don) is distinct from (old.da_xuat_hd, old.so_hoa_don) then
      insert into tien_lich_su (don_id, viec, cu, moi) values (new.id, 'hoa_don',
        case when old.da_xuat_hd then 'đã xuất ' || coalesce(old.so_hoa_don, '') else 'chưa' end, case when new.da_xuat_hd then 'đã xuất ' || coalesce(new.so_hoa_don, '') else 'chưa' end);
    end if;
  else
    insert into tien_lich_su (viec, cu, moi) values (tg_table_name || ' ' || lower(tg_op), to_jsonb(old)::text, case when tg_op = 'UPDATE' then to_jsonb(new)::text end);
  end if;
  return null;
end $$;
drop trigger if exists don_hang_z_hoa_don on public.don_hang;
create trigger don_hang_z_hoa_don after update on public.don_hang for each row execute function public.ghi_so_cong_no();
do $$ declare t text; begin
  foreach t in array array['khach_hang', 'nha_cung_cap', 'thu_tien', 'so_ncc'] loop
    execute format('drop trigger if exists z_so on public.%I', t);
    execute format('create trigger z_so after update or delete on public.%I for each row execute function public.ghi_so_cong_no()', t);
  end loop;
end $$;
notify pgrst, 'reload schema';
