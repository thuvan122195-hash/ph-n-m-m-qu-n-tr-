-- 12 · GIÁ GIA CÔNG + ĐỊNH MỨC TỰ LẤY THEO MÃ SẢN PHẨM (Sếp chốt 25/12/2026) + kế toán xem hợp đồng
-- Chạy SAU 11. Số liệu nạp từ Google Sheet "GIÁ GIA CÔNG" qua /api/bang-gia, KHÔNG nằm trong code. Chạy lại không sao.
create or replace function public.quyen_hop_dong() returns text
language sql stable security definer set search_path = public as $$
  select case when public.ghe_toi() = 'toan_quyen' then 'duyet'
    when public.ghe_toi() <> 'khong' and exists (select 1 from nhan_vien n where n.id = auth.uid()
      and lower(coalesce(n.chuc_vu, '')) not like '%kế toán%'
      and (lower(coalesce(n.chuc_vu, '')) like '%hcns%' or lower(coalesce(n.chuc_vu, '')) like '%hành chính%' or lower(coalesce(n.chuc_vu, '')) like '%nhân sự%')) then 'sua'
    when public.ghe_toi() in ('sale', 'ke_toan') then 'xem' else 'khong' end;
$$;

create table if not exists public.bang_gia_cong (
  id       bigint generated always as identity primary key,
  ma_hang  text not null,
  ten      text,
  gia      integer not null check (gia > 0),
  ve_tinh  text[] not null default '{}',   -- mã XM có thể là người này; đúng 1 mã mới coi là chắc
  goi      text not null default '',       -- tên ghi trong Sheet; trống = giá chung
  nguon    text not null);                 -- 'ghi chú…' = lấy từ ghi chú ô, nạp lại Sheet không xoá
create index if not exists bang_gia_cong_ma on public.bang_gia_cong(ma_hang);
create table if not exists public.dinh_muc_ma (
  ma_hang text primary key, dong jsonb not null, sua_luc timestamptz not null default now());
alter table public.bang_gia_cong enable row level security;
alter table public.dinh_muc_ma enable row level security;
drop policy if exists "xem bang_gia_cong" on public.bang_gia_cong;
create policy "xem bang_gia_cong" on public.bang_gia_cong for select to authenticated using (public.ghe_toi() in ('toan_quyen', 'ke_toan', 'dieu_phoi'));
drop policy if exists "xem dinh_muc_ma" on public.dinh_muc_ma;
create policy "xem dinh_muc_ma" on public.dinh_muc_ma for select to authenticated using (public.la_nv_dang_lam());

-- 'TPDAM31-ĐẦM CÚP' → TPDAM31 (TPDAM15 khác TPDAM150)
create or replace function public.ma_hang_cua(s text) returns text language sql immutable as $$
  select upper((regexp_match(coalesce(s, ''), '^\s*([A-Za-z]{2,6})[\s-]*(\d+)'))[1] || (regexp_match(coalesce(s, ''), '^\s*([A-Za-z]{2,6})[\s-]*(\d+)'))[2]) $$;

-- Một mức giá → dùng. Nhiều mức → giá riêng của đúng vệ tinh → giá lần gần nhất đã chọn → còn lại trả danh sách để kế toán bấm.
create or replace function public.gia_ma_hang(p_ma text, p_vt text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare tat int[]; rieng int[]; cu int; ds jsonb;
begin
  if p_ma is null then return jsonb_build_object('gia', null, 'muc', '[]'::jsonb); end if;
  select coalesce(array_agg(distinct gia), '{}') into tat from bang_gia_cong where ma_hang = p_ma;
  select coalesce(array_agg(distinct gia), '{}') into rieng from bang_gia_cong where ma_hang = p_ma and p_vt is not null and ve_tinh = array[p_vt];
  if cardinality(tat) = 1 then return jsonb_build_object('gia', tat[1], 'nguon', 'bảng giá', 'muc', '[]'::jsonb); end if;
  if cardinality(rieng) = 1 then return jsonb_build_object('gia', rieng[1], 'nguon', 'bảng giá riêng ' || p_vt, 'muc', '[]'::jsonb); end if;
  if p_vt is not null then
    select g.don_gia into cu from giao_may g join don_hang d on d.id = g.don_id join ve_tinh v on v.id = g.ve_tinh_id
      where ma_hang_cua(d.san_pham) = p_ma and v.ma = p_vt and g.don_gia > 0 and (cardinality(tat) = 0 or g.don_gia = any(tat)) order by g.tao_luc desc limit 1;
  end if;
  if cu is null and p_vt is null then
    select d.don_gia_gia_cong into cu from don_hang d
      where ma_hang_cua(d.san_pham) = p_ma and d.don_gia_gia_cong > 0 and (cardinality(tat) = 0 or d.don_gia_gia_cong = any(tat)) order by d.tao_luc desc limit 1;
  end if;
  if cu is not null then return jsonb_build_object('gia', cu, 'nguon', 'đơn cũ cùng mã', 'muc', '[]'::jsonb); end if;
  select coalesce(jsonb_agg(jsonb_build_object('gia', gia, 'cho', cho) order by gia), '[]') into ds
    from (select gia, string_agg(distinct coalesce(nullif(goi, ''), ten), ', ') cho from bang_gia_cong where ma_hang = p_ma group by gia) x;
  return jsonb_build_object('gia', null, 'muc', ds);
end $$;
revoke all on function public.gia_ma_hang(text, text) from public, anon, authenticated;
grant execute on function public.gia_ma_hang(text, text) to service_role;

create or replace function public.gia_theo_bang(p_ma text, p_vt text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if public.ghe_toi() not in ('toan_quyen', 'ke_toan', 'dieu_phoi') then return jsonb_build_object('gia', null, 'muc', '[]'::jsonb); end if;
  return public.gia_ma_hang(public.ma_hang_cua(p_ma), p_vt);
end $$;
revoke all on function public.gia_theo_bang(text, text) from public, anon;
grant execute on function public.gia_theo_bang(text, text) to authenticated;

-- Lên đơn có mã, hoặc giao vệ tinh mà chưa có giá → tự điền (web và bot như nhau).
-- Giá đã chốt trên đơn luôn thắng bảng giá; đơn đã có giá thì không bao giờ bị đổi.
create or replace function public.don_hang_b_gia() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(new.don_gia_gia_cong, 0) = 0 and (tg_op = 'INSERT' or new.san_pham is distinct from old.san_pham) then
    new.don_gia_gia_cong := coalesce((public.gia_ma_hang(public.ma_hang_cua(new.san_pham), null) ->> 'gia')::int, new.don_gia_gia_cong);
  end if;
  return new;
end $$;
drop trigger if exists don_hang_b_gia on public.don_hang;
create trigger don_hang_b_gia before insert or update of san_pham on public.don_hang for each row execute function public.don_hang_b_gia();
create or replace function public.giao_may_b_gia() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(new.don_gia, 0) = 0 then
    new.don_gia := coalesce((select coalesce(nullif(d.don_gia_gia_cong, 0), (public.gia_ma_hang(public.ma_hang_cua(d.san_pham), v.ma) ->> 'gia')::int) from don_hang d, ve_tinh v where d.id = new.don_id and v.id = new.ve_tinh_id), 0);
  end if;
  return new;
end $$;
drop trigger if exists giao_may_b_gia on public.giao_may;
create trigger giao_may_b_gia before insert on public.giao_may for each row execute function public.giao_may_b_gia();

-- Điền các chỗ còn trống của đơn đang chạy. Mã đã đánh dấu trả thì không đụng vào.
create or replace function public.dien_gia_con_trong() returns jsonb language plpgsql security definer set search_path = public as $$
declare a int; b int;
begin
  update giao_may g set don_gia = x.gia from (
    select g2.id, coalesce(nullif(d.don_gia_gia_cong, 0), (gia_ma_hang(ma_hang_cua(d.san_pham), v.ma) ->> 'gia')::int) gia from giao_may g2 join don_hang d on d.id = g2.don_id join ve_tinh v on v.id = g2.ve_tinh_id
    where g2.don_gia = 0 and not g2.da_thanh_toan and not d.hoan_tat) x where x.id = g.id and x.gia > 0;
  get diagnostics a = row_count;
  update don_hang d set don_gia_gia_cong = x.gia from (
    select d2.id, coalesce((select min(g.don_gia) from giao_may g where g.don_id = d2.id having min(g.don_gia) > 0 and min(g.don_gia) = max(g.don_gia)),
      (gia_ma_hang(ma_hang_cua(d2.san_pham), null) ->> 'gia')::int) gia
    from don_hang d2 where coalesce(d2.don_gia_gia_cong, 0) = 0 and not d2.hoan_tat) x where x.id = d.id and x.gia > 0;
  get diagnostics b = row_count;
  return jsonb_build_object('giao', a, 'don', b);
end $$;
revoke all on function public.dien_gia_con_trong() from public, anon, authenticated;
grant execute on function public.dien_gia_con_trong() to service_role;

-- Nạp lại cả bảng trong một lượt. Sheet mới hụt quá nửa số dòng thì từ chối (tránh Sheet bị xoá nhầm làm mất giá).
create or replace function public.nap_bang_gia(p_gia jsonb, p_dm jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare cu int; moi int := coalesce(jsonb_array_length(p_gia), 0); kq jsonb;
begin
  select count(*) into cu from bang_gia_cong where nguon not like 'ghi chú%';
  if moi = 0 or moi < cu / 2 then raise exception 'Sheet chỉ còn % dòng giá (trước có %), chưa nạp.', moi, cu; end if;
  delete from bang_gia_cong where nguon not like 'ghi chú%';
  insert into bang_gia_cong (ma_hang, ten, gia, ve_tinh, goi, nguon)
    select x ->> 'ma_hang', x ->> 'ten', (x ->> 'gia')::int, array(select jsonb_array_elements_text(x -> 've_tinh')), coalesce(x ->> 'goi', ''), x ->> 'nguon' from jsonb_array_elements(p_gia) x;
  if jsonb_array_length(coalesce(p_dm, '[]')) > 0 then   -- chỉ thay mã có trong Sheet, mã khác giữ nguyên
    insert into dinh_muc_ma (ma_hang, dong) select x ->> 'ma_hang', jsonb_agg(x - 'ma_hang') from jsonb_array_elements(p_dm) x group by 1
      on conflict (ma_hang) do update set dong = excluded.dong, sua_luc = now();
  end if;
  kq := public.dien_gia_con_trong();
  return kq || jsonb_build_object('gia', moi, 'dinh_muc', (select count(*) from dinh_muc_ma));
end $$;
revoke all on function public.nap_bang_gia(jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.nap_bang_gia(jsonb, jsonb) to service_role;
notify pgrst, 'reload schema';
