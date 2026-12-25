-- 11 · HỢP ĐỒNG THEO KHÁCH (Sếp chốt 25/12/2026): Claude soạn, Sale xem + tải, HCNS sửa, Giám đốc đồng ý.
-- Chạy SAU 03, rồi chạy tiếp 12 (12 mở thêm quyền xem cho kế toán). Khuôn hợp đồng có số tài khoản công ty nên nằm trong bảng, KHÔNG nằm trong code.
create table if not exists public.hop_dong_mau (
  loai text primary key check (loai in ('mua_ban', 'gia_cong')), noi_dung text not null, sua_luc timestamptz not null default now());
alter table public.hop_dong_mau enable row level security;   -- không có luật nào: chỉ máy chủ đọc được

create table if not exists public.hop_dong (
  id         uuid primary key default gen_random_uuid(),
  so_hd      text not null unique,
  loai       text not null check (loai in ('mua_ban', 'gia_cong')),
  don_id     uuid references public.don_hang(id) on delete set null,
  ma_don     text,
  san_pham   text,
  ten_khach  text not null,
  noi_dung   text not null,
  thong_tin  jsonb not null default '{}',
  trang_thai text not null default 'nhap' check (trang_thai in ('nhap', 'da_duyet', 'da_ky')),
  duyet_boi  uuid, duyet_luc timestamptz,
  nguon      text,
  sua_boi    uuid,                                    -- để trống = Claude soạn
  tao_luc    timestamptz not null default now(), sua_luc timestamptz not null default now());
create index if not exists hop_dong_don_idx on public.hop_dong(don_id);
create table if not exists public.hop_dong_ban_cu (
  id bigint generated always as identity primary key,
  hop_dong_id uuid not null references public.hop_dong(id) on delete cascade,
  noi_dung text not null, thong_tin jsonb, trang_thai text,
  soan_boi uuid, soan_luc timestamptz, luc timestamptz not null default now());

create or replace function public.quyen_hop_dong() returns text
language sql stable security definer set search_path = public as $$
  select case when public.ghe_toi() = 'toan_quyen' then 'duyet'
    when public.ghe_toi() not in ('khong', 'ke_toan') and exists (select 1 from nhan_vien n where n.id = auth.uid()
      and (lower(coalesce(n.chuc_vu, '')) like '%hcns%' or lower(coalesce(n.chuc_vu, '')) like '%hành chính%' or lower(coalesce(n.chuc_vu, '')) like '%nhân sự%')) then 'sua'
    when public.ghe_toi() = 'sale' then 'xem' else 'khong' end;
$$;
grant execute on function public.quyen_hop_dong() to authenticated;

alter table public.hop_dong enable row level security;
alter table public.hop_dong_ban_cu enable row level security;
drop policy if exists "xem hop_dong" on public.hop_dong;
create policy "xem hop_dong" on public.hop_dong for select to authenticated using (public.quyen_hop_dong() <> 'khong');
drop policy if exists "sua hop_dong" on public.hop_dong;
create policy "sua hop_dong" on public.hop_dong for update to authenticated
  using (public.quyen_hop_dong() in ('duyet', 'sua')) with check (public.quyen_hop_dong() in ('duyet', 'sua'));
drop policy if exists "xem hop_dong_ban_cu" on public.hop_dong_ban_cu;
create policy "xem hop_dong_ban_cu" on public.hop_dong_ban_cu for select to authenticated using (public.quyen_hop_dong() in ('duyet', 'sua'));

create or replace function public.hop_dong_truoc_sua() returns trigger
language plpgsql security definer set search_path = public as $$
declare q text := public.quyen_hop_dong(); doi boolean := new.noi_dung is distinct from old.noi_dung or new.thong_tin is distinct from old.thong_tin;
begin
  if auth.uid() is not null then
    -- mã đơn chỉ được trống đi khi đơn bị xoá
    if (new.id, new.so_hd, new.loai, new.ma_don, new.san_pham, new.ten_khach, new.nguon, new.tao_luc)
       is distinct from (old.id, old.so_hd, old.loai, old.ma_don, old.san_pham, old.ten_khach, old.nguon, old.tao_luc)
       or (new.don_id is distinct from old.don_id and new.don_id is not null) then
      raise exception 'Chỉ sửa được nội dung hợp đồng.';
    end if;
    if doi and old.trang_thai = 'da_ky' then raise exception 'Hợp đồng đã ký nên không sửa được nữa.'; end if;
    if new.trang_thai is distinct from old.trang_thai and q <> 'duyet'
       and not (old.trang_thai = 'da_duyet' and new.trang_thai = 'da_ky') then
      raise exception 'Chỉ Giám đốc đồng ý hoặc đổi trạng thái hợp đồng.';
    end if;
    if new.trang_thai = 'da_ky' and old.trang_thai = 'nhap' then raise exception 'Hợp đồng nháp phải được đồng ý trước khi ký.'; end if;
  end if;
  if doi then
    insert into hop_dong_ban_cu (hop_dong_id, noi_dung, thong_tin, trang_thai, soan_boi, soan_luc)
      values (old.id, old.noi_dung, old.thong_tin, old.trang_thai, old.sua_boi, old.sua_luc);
    new.sua_boi := auth.uid(); new.sua_luc := now();
    if old.trang_thai = 'da_duyet' then new.trang_thai := 'nhap'; end if;   -- sửa sau khi đồng ý thì phải đồng ý lại
  else
    new.sua_boi := old.sua_boi; new.sua_luc := old.sua_luc;
  end if;
  if new.trang_thai = 'nhap' then new.duyet_boi := null; new.duyet_luc := null;
  elsif old.trang_thai = 'nhap' then new.duyet_boi := coalesce(auth.uid(), new.duyet_boi); new.duyet_luc := now();
  else new.duyet_boi := old.duyet_boi; new.duyet_luc := old.duyet_luc; end if;
  return new;
end $$;
drop trigger if exists hop_dong_truoc_sua on public.hop_dong;
create trigger hop_dong_truoc_sua before update on public.hop_dong for each row execute function public.hop_dong_truoc_sua();
notify pgrst, 'reload schema';
