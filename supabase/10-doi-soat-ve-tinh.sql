-- 10 · KẾ TOÁN ĐIỀN GIÁ + ĐỐI SOÁT VỚI VỆ TINH + CHỐT SỔ CUỐI THÁNG (Sếp chốt 25/12/2026)
-- Chạy SAU 02 và 03. Chạy lại nhiều lần không sao.
-- Khớp = tiền vệ tinh tự ghi (so_tien_ve_tinh) bằng đúng số đạt × đơn giá. Khớp mới đánh dấu trả được.
alter table public.giao_may add column if not exists so_tien_ve_tinh bigint check (so_tien_ve_tinh >= 0); -- vệ tinh ghi bao nhiêu
alter table public.giao_may add column if not exists doi_soat_boi    uuid;
alter table public.giao_may add column if not exists doi_soat_luc    timestamptz;
alter table public.giao_may add column if not exists thanh_toan_boi  uuid;
alter table public.giao_may add column if not exists ky_tra          date;  -- ngày cuối của tháng chốt sổ mà mã này được trả

create or replace function public.giao_may_t_doi_soat() returns trigger
language plpgsql security definer set search_path = public as $$
declare tien bigint := new.so_dat::bigint * new.don_gia; vua_tra boolean;
begin
  vua_tra := new.da_thanh_toan and (tg_op = 'INSERT' or not old.da_thanh_toan);
  if auth.uid() is not null then
    if vua_tra and new.don_gia = 0 then raise exception 'Mã này chưa có đơn giá nên chưa đánh dấu trả được.'; end if;
    if vua_tra and new.so_dat = 0 then raise exception 'Mã này chưa có cái nào QC đạt nên chưa trả tiền được.'; end if;
    if vua_tra and new.so_tien_ve_tinh is distinct from tien then
      raise exception 'Tiền hệ thống chưa khớp với tiền vệ tinh ghi. Đối soát khớp rồi mới đánh dấu trả.';
    end if;
    if tg_op = 'UPDATE' and old.da_thanh_toan and new.da_thanh_toan
       and (new.don_gia, new.so_dat, new.so_tien_ve_tinh, new.ve_tinh_id)
           is distinct from (old.don_gia, old.so_dat, old.so_tien_ve_tinh, old.ve_tinh_id) then
      raise exception 'Mã này đã trả tiền. Bỏ đánh dấu đã trả trước rồi mới sửa giá hoặc số lượng.';
    end if;
  end if;
  if vua_tra then
    new.thanh_toan_boi := auth.uid();
    new.ky_tra := (date_trunc('month', coalesce(new.ky_tra, current_date)) + interval '1 month - 1 day')::date;
  elsif not new.da_thanh_toan then
    new.thanh_toan_boi := null; new.ky_tra := null;
  end if;
  if tg_op = 'UPDATE' and new.so_tien_ve_tinh is distinct from old.so_tien_ve_tinh then
    new.doi_soat_boi := auth.uid(); new.doi_soat_luc := now();
  end if;
  return new;
end $$;
drop trigger if exists giao_may_t_doi_soat on public.giao_may;
create trigger giao_may_t_doi_soat before insert or update on public.giao_may
for each row execute function public.giao_may_t_doi_soat();

-- Sổ ghi mọi lần đổi giá / đánh dấu trả: ai, lúc nào, từ bao nhiêu thành bao nhiêu. Không ai sửa xoá được từ web.
create table if not exists public.tien_lich_su (
  id          bigint generated always as identity primary key,
  giao_may_id uuid,
  don_id      uuid,
  viec        text not null,       -- 'gia_giao' | 'gia_don' | 'tra_tien'
  cu          text,
  moi         text,
  nguoi       uuid default auth.uid(),
  luc         timestamptz not null default now()
);
alter table public.tien_lich_su enable row level security;
drop policy if exists "ke toan xem tien_lich_su" on public.tien_lich_su;
create policy "ke toan xem tien_lich_su" on public.tien_lich_su for select to authenticated
  using (public.ghe_toi() in ('toan_quyen', 'ke_toan'));

create or replace function public.ghi_tien_lich_su() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'don_hang' then
    if new.don_gia_gia_cong is distinct from old.don_gia_gia_cong then
      insert into tien_lich_su (don_id, viec, cu, moi) values (new.id, 'gia_don', old.don_gia_gia_cong::text, new.don_gia_gia_cong::text);
    end if;
    return null;
  end if;
  if new.don_gia is distinct from old.don_gia then
    insert into tien_lich_su (giao_may_id, don_id, viec, cu, moi) values (new.id, new.don_id, 'gia_giao', old.don_gia::text, new.don_gia::text);
  end if;
  if new.da_thanh_toan is distinct from old.da_thanh_toan then
    insert into tien_lich_su (giao_may_id, don_id, viec, cu, moi) values (new.id, new.don_id, 'tra_tien',
      case when old.da_thanh_toan then 'đã trả' else 'chưa trả' end, case when new.da_thanh_toan then 'đã trả' else 'chưa trả' end);
  end if;
  return null;
end $$;
drop trigger if exists giao_may_z_lich_su on public.giao_may;
create trigger giao_may_z_lich_su after update on public.giao_may for each row execute function public.ghi_tien_lich_su();
drop trigger if exists don_hang_z_gia_lich_su on public.don_hang;
create trigger don_hang_z_gia_lich_su after update on public.don_hang for each row execute function public.ghi_tien_lich_su();
notify pgrst, 'reload schema';
