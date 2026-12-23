-- 05 · KHO VẢI – REN – PHỤ LIỆU (23/12/2026)
-- Chạy SAU 00 → 04. Dán cả file vào Supabase → SQL Editor → Run (chạy lại nhiều lần không sao).
-- Luật Sếp chốt: mỗi vật tư nhận ra bằng MÃ VẢI + MÃ MÀU. Nhập kho theo hoá đơn mua; xuất kho theo SỔ CẮT
-- (mét 1 lớp × số lớp), ren/phụ liệu trừ theo ĐỊNH MỨC × số sản phẩm cắt ra. Không chụp ảnh vải.

create table if not exists public.vat_tu (
  id        uuid primary key default gen_random_uuid(),
  loai      text not null default 'vai' check (loai in ('vai','ren','phu_lieu')),
  ma_vai    text not null,                 -- mã vật tư (vải / ren / phụ liệu)
  ma_mau    text not null default '',      -- mã màu ('' nếu không theo màu)
  ten       text,
  don_vi    text not null default 'm',
  kho_cm    numeric,                       -- khổ vải (cm), VD 149
  ghi_chu   text,
  tao_luc   timestamptz not null default now(),
  unique (ma_vai, ma_mau)
);

create table if not exists public.phieu_kho (
  id          uuid primary key default gen_random_uuid(),
  so_phieu    text unique,                 -- tự sinh PN-/PX-YYMMDD-n
  loai        text not null check (loai in ('nhap','xuat')),
  ngay        date not null default current_date,
  don_id      uuid references public.don_hang(id) on delete set null,  -- phiếu xuất: cắt cho đơn nào
  ma_hang     text,
  ncc         text,                        -- phiếu nhập: nhà cung cấp
  so_hoa_don  text,
  ghi_chu     text,
  nguoi       uuid default auth.uid(),
  tao_luc     timestamptz not null default now()
);

create table if not exists public.phieu_kho_dong (
  id         uuid primary key default gen_random_uuid(),
  phieu_id   uuid not null references public.phieu_kho(id) on delete cascade,
  vat_tu_id  uuid not null references public.vat_tu(id),
  so_luong   numeric not null check (so_luong > 0),
  met_lop    numeric,                      -- sổ cắt: mét 1 lớp
  so_lop     integer,                      -- sổ cắt: số lớp đã trải
  so_do      text,                         -- sổ cắt: size trên 1 lớp, VD "S+M"
  so_sp      integer,                      -- số sản phẩm ra từ dòng này
  don_gia    numeric                       -- phiếu nhập: đơn giá mua
);
create index if not exists phieu_kho_dong_phieu on public.phieu_kho_dong(phieu_id);
create index if not exists phieu_kho_dong_vt on public.phieu_kho_dong(vat_tu_id);

-- Định mức ren / phụ liệu cho 1 sản phẩm của mã hàng (lấy từ Phiếu triển khai mã hàng)
create table if not exists public.dinh_muc (
  id         uuid primary key default gen_random_uuid(),
  ma_hang    text not null,
  vat_tu_id  uuid not null references public.vat_tu(id),
  sl_moi_sp  numeric not null check (sl_moi_sp > 0),
  unique (ma_hang, vat_tu_id)
);

-- Số phiếu tự sinh
create or replace function public.phieu_kho_so() returns trigger language plpgsql as $$
declare n int; tien_to text;
begin
  if new.so_phieu is null or new.so_phieu = '' then
    tien_to := (case when new.loai = 'nhap' then 'PN-' else 'PX-' end) || to_char(new.ngay, 'YYMMDD') || '-';
    select count(*) + 1 into n from public.phieu_kho where so_phieu like tien_to || '%';
    new.so_phieu := tien_to || n;
  end if;
  new.nguoi := coalesce(new.nguoi, auth.uid());
  return new;
end $$;
drop trigger if exists phieu_kho_so on public.phieu_kho;
create trigger phieu_kho_so before insert on public.phieu_kho for each row execute function public.phieu_kho_so();

-- Tồn kho = nhập − xuất
create or replace view public.ton_kho with (security_invoker = true) as
select v.id, v.loai, v.ma_vai, v.ma_mau, v.ten, v.don_vi, v.kho_cm,
  coalesce(sum(d.so_luong) filter (where p.loai = 'nhap'), 0) as nhap,
  coalesce(sum(d.so_luong) filter (where p.loai = 'xuat'), 0) as xuat,
  coalesce(sum(d.so_luong) filter (where p.loai = 'nhap'), 0) - coalesce(sum(d.so_luong) filter (where p.loai = 'xuat'), 0) as ton
from public.vat_tu v
left join public.phieu_kho_dong d on d.vat_tu_id = v.id
left join public.phieu_kho p on p.id = d.phieu_id
group by v.id;

alter table public.vat_tu enable row level security;
alter table public.phieu_kho enable row level security;
alter table public.phieu_kho_dong enable row level security;
alter table public.dinh_muc enable row level security;

-- Ai đang làm cũng xem + lập phiếu; chỉ Quản lý sửa / xoá (phiếu sai thì Quản lý xoá, lập lại)
do $$ declare t text; begin
  foreach t in array array['vat_tu','phieu_kho','phieu_kho_dong','dinh_muc'] loop
    execute format('drop policy if exists "nv xem %1$s" on public.%1$s', t);
    execute format('drop policy if exists "nv them %1$s" on public.%1$s', t);
    execute format('drop policy if exists "ql sua %1$s" on public.%1$s', t);
    execute format('drop policy if exists "ql xoa %1$s" on public.%1$s', t);
    execute format('create policy "nv xem %1$s" on public.%1$s for select to authenticated using (public.la_nv_dang_lam())', t);
    execute format('create policy "nv them %1$s" on public.%1$s for insert to authenticated with check (public.la_nv_dang_lam())', t);
    execute format('create policy "ql sua %1$s" on public.%1$s for update to authenticated using (public.la_quan_ly()) with check (public.la_quan_ly())', t);
    execute format('create policy "ql xoa %1$s" on public.%1$s for delete to authenticated using (public.la_quan_ly())', t);
  end loop;
end $$;
-- Vật tư mới (mã lạ) ai cũng thêm được; định mức: ai đang làm cũng sửa được
drop policy if exists "nv sua dinh_muc" on public.dinh_muc;
create policy "nv sua dinh_muc" on public.dinh_muc for delete to authenticated using (public.la_nv_dang_lam());

grant select on public.ton_kho to authenticated;
