-- 14 · KHO THÀNH PHẨM + KHO THANH LÝ, 3 PHIẾU THEO MẪU, Ô TICK "ĐÃ IN SƠ ĐỒ" (Sếp dặn 26/12/2026)
-- Chạy SAU 03 và 13. Chạy lại nhiều lần không sao, không xoá dữ liệu.
-- Hàng QC đạt → kho thành phẩm (Sale xuất giao khách). Hàng không đạt, không sửa được → kho thanh lý.
create table if not exists public.phieu_tp (
  id        bigint generated always as identity primary key,
  so        text not null unique,                                   -- NKTP / XKTP / BBTP-YYMMDD-nn
  loai      text not null check (loai in ('nhap', 'xuat', 'ban_giao')),
  ngay      date not null,
  ten_khach text,
  thong_tin jsonb not null default '{}',                            -- số kiện, shipper, địa chỉ giao… in trên phiếu
  nguoi_ma  text,
  huy_luc   timestamptz, huy_ma text,
  tao_luc   timestamptz not null default now());
create table if not exists public.phieu_tp_dong (
  id        bigint generated always as identity primary key,
  phieu_id  bigint not null references public.phieu_tp(id) on delete cascade,
  don_id    uuid not null references public.don_hang(id) on delete restrict,
  mau       text not null default '',
  size      text not null,
  kho       text not null default 'thanh_pham' check (kho in ('thanh_pham', 'thanh_ly')),
  so_luong  integer not null check (so_luong > 0));
create index if not exists phieu_tp_dong_phieu_idx on public.phieu_tp_dong(phieu_id);
create index if not exists phieu_tp_dong_don_idx on public.phieu_tp_dong(don_id);
create table if not exists public.nguoi_ky (vai text primary key, ten text not null);   -- tên in sẵn dưới phiếu; chỉ máy chủ đọc

create or replace view public.ton_tp with (security_invoker = true) as
  select d.don_id, d.mau, d.size, d.kho,
    sum(case when p.loai = 'nhap' then d.so_luong else 0 end)::int as nhap,
    sum(case when p.loai = 'xuat' then d.so_luong else 0 end)::int as xuat,
    sum(case p.loai when 'nhap' then d.so_luong when 'xuat' then -d.so_luong else 0 end)::int as ton
  from public.phieu_tp_dong d join public.phieu_tp p on p.id = d.phieu_id
  where p.huy_luc is null and p.loai <> 'ban_giao' group by 1, 2, 3, 4;

-- Ai đang làm cũng xem được kho; ghi thì phải qua máy chủ (kiểm quyền ghế rồi mới lập phiếu).
alter table public.phieu_tp enable row level security;
alter table public.phieu_tp_dong enable row level security;
alter table public.nguoi_ky enable row level security;
drop policy if exists "nv xem phieu_tp" on public.phieu_tp;
create policy "nv xem phieu_tp" on public.phieu_tp for select to authenticated using (public.la_nv_dang_lam());
drop policy if exists "nv xem phieu_tp_dong" on public.phieu_tp_dong;
create policy "nv xem phieu_tp_dong" on public.phieu_tp_dong for select to authenticated using (public.la_nv_dang_lam());
revoke all on public.ton_tp from anon;
grant select on public.ton_tp to authenticated, service_role;

create or replace function public.kho_tp_khong_am() returns void
language plpgsql security definer set search_path = public as $$
declare t record;
begin
  select x.*, h.ma_don into t from ton_tp x join don_hang h on h.id = x.don_id where x.ton < 0 limit 1;
  if found then
    raise exception 'KHO: % % size % thiếu % cái trong kho %.', t.ma_don, t.mau, t.size, -t.ton, case t.kho when 'thanh_ly' then 'thanh lý' else 'thành phẩm' end;
  end if;
end $$;

-- Lập một phiếu: khoá sổ, đánh số, ghi dòng, không cho xuất quá số đang có.
create or replace function public.lap_phieu_tp(p_loai text, p_ma text, p_khach text, p_tt jsonb, p_dong jsonb) returns public.phieu_tp
language plpgsql security definer set search_path = public as $$
declare p phieu_tp; ngay_vn date := (now() at time zone 'Asia/Ho_Chi_Minh')::date; dau text; n int;
begin
  if p_dong is null or jsonb_array_length(p_dong) = 0 then raise exception 'KHO: phiếu chưa có dòng hàng nào.'; end if;
  perform pg_advisory_xact_lock(26122026);
  dau := case p_loai when 'nhap' then 'NKTP' when 'xuat' then 'XKTP' else 'BBTP' end || to_char(ngay_vn, '-YYMMDD-');
  select coalesce(max(substr(so, length(dau) + 1)::int), 0) + 1 into n from phieu_tp where so like dau || '%';
  insert into phieu_tp (so, loai, ngay, ten_khach, thong_tin, nguoi_ma)
    values (dau || lpad(n::text, greatest(2, length(n::text)), '0'), p_loai, ngay_vn, p_khach, coalesce(p_tt, '{}'), p_ma) returning * into p;
  insert into phieu_tp_dong (phieu_id, don_id, mau, size, kho, so_luong)
    select p.id, x.don_id, coalesce(x.mau, ''), x.size, coalesce(x.kho, 'thanh_pham'), x.so_luong
    from jsonb_to_recordset(p_dong) as x(don_id uuid, mau text, size text, kho text, so_luong int);
  perform kho_tp_khong_am();
  return p;
end $$;

-- Huỷ phiếu: số vẫn giữ lại trong sổ, kho cộng trừ ngược lại. Không cho huỷ phiếu nhập khi hàng đã xuất đi.
create or replace function public.huy_phieu_tp(p_so text, p_ma text, p_quan_ly boolean) returns text
language plpgsql security definer set search_path = public as $$
declare p phieu_tp;
begin
  perform pg_advisory_xact_lock(26122026);
  select * into p from phieu_tp where so = p_so;
  if not found then return 'Không thấy phiếu ' || p_so || '.'; end if;
  if p.huy_luc is not null then return 'Phiếu ' || p_so || ' đã huỷ từ trước.'; end if;
  if not p_quan_ly and p.nguoi_ma is distinct from p_ma then return 'Chỉ người lập phiếu hoặc Quản lý huỷ được ' || p_so || '.'; end if;
  update phieu_tp set huy_luc = now(), huy_ma = p_ma where id = p.id;
  perform kho_tp_khong_am();
  return 'Đã huỷ phiếu ' || p_so || '.';
end $$;
revoke execute on function public.kho_tp_khong_am(), public.lap_phieu_tp(text, text, text, jsonb, jsonb), public.huy_phieu_tp(text, text, boolean) from public, anon, authenticated;
grant execute on function public.kho_tp_khong_am(), public.lap_phieu_tp(text, text, text, jsonb, jsonb), public.huy_phieu_tp(text, text, boolean) to service_role;

-- Ô tick "Đã in sơ đồ": ghế Rập và Quản lý đánh dấu, các ghế khác nhìn thấy.
alter table public.don_hang add column if not exists da_in_so_do boolean not null default false;
alter table public.don_hang add column if not exists so_do_luc timestamptz;
create or replace function public.don_hang_d_so_do() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and public.ghe_toi() not in ('rap', 'toan_quyen')
     and new.da_in_so_do is distinct from (case when tg_op = 'UPDATE' then old.da_in_so_do else false end) then
    raise exception 'Chỉ ghế Rập hoặc Quản lý đánh dấu đã in sơ đồ.';
  end if;
  if not new.da_in_so_do then new.so_do_luc := null;
  elsif tg_op = 'INSERT' or not old.da_in_so_do then new.so_do_luc := now();
  else new.so_do_luc := old.so_do_luc; end if;
  return new;
end $$;
drop trigger if exists don_hang_d_so_do on public.don_hang;
create trigger don_hang_d_so_do before insert or update on public.don_hang for each row execute function public.don_hang_d_so_do();

-- Luật quyền sửa đơn: giống file 03, thêm nhánh cho ghế Rập tick sơ đồ
create or replace function public.don_hang_a_quyen() returns trigger
language plpgsql security definer set search_path = public as $$
declare g text; r int[]; lo int; hi int;
begin
  if auth.uid() is null then return new; end if;          -- chạy trong SQL Editor
  g := public.ghe_toi();
  if g = 'toan_quyen' then return new; end if;
  r := public.chang_cua_ghe(g);

  if tg_op = 'INSERT' then
    if not (1 = any(r)) or not (new.chang = any(r)) then
      raise exception 'Ghế của chị không tạo đơn mới được (chỉ Sale, Điều phối, Quản lý).';
    end if;
    return new;
  end if;

  if g = 'ke_toan' then
    if new.chang is distinct from old.chang
       or (to_jsonb(new) - 'da_thu_du' - 'ghi_chu' - 'don_gia_gia_cong' - 'sua_luc' - 'da_xuat_hd' - 'so_hoa_don' - 'ngay_hoa_don' - 'so_giao')
          is distinct from (to_jsonb(old) - 'da_thu_du' - 'ghi_chu' - 'don_gia_gia_cong' - 'sua_luc' - 'da_xuat_hd' - 'so_hoa_don' - 'ngay_hoa_don' - 'so_giao') then
      raise exception 'Kế toán chỉ sửa giá gia công, tick "Tiền đã về đủ", hoá đơn và ghi chú, không sửa/kéo đơn.';
    end if;
    return new;
  end if;

  -- Ghế Rập đánh dấu "Đã in sơ đồ" ở mọi chặng (file 14), ngoài ra không sửa gì khác
  if g = 'rap' and to_jsonb(new) - 'da_in_so_do' - 'so_do_luc' - 'sua_luc' = to_jsonb(old) - 'da_in_so_do' - 'so_do_luc' - 'sua_luc' then
    return new;
  end if;

  if not (old.chang = any(r)) then
    raise exception 'Đơn đang ở chặng %, không thuộc phần việc của chị nên chỉ xem được.', old.chang;
  end if;
  -- đoạn liền nhau chứa chặng hiện tại (Sale: 1–5 và 10–12 là 2 đoạn riêng)
  lo := old.chang; hi := old.chang;
  while (lo - 1) = any(r) loop lo := lo - 1; end loop;
  while (hi + 1) = any(r) loop hi := hi + 1; end loop;
  if new.chang is distinct from old.chang
     and not (new.chang between lo and hi or new.chang = old.chang + 1) then
    raise exception 'Chị chỉ kéo được đơn trong phần việc của mình, hoặc đẩy sang đúng chặng kế tiếp.';
  end if;
  if new.ma_don is distinct from old.ma_don then
    raise exception 'Chỉ Quản lý mới đổi mã đơn.';
  end if;
  return new;
end $$;
notify pgrst, 'reload schema';
