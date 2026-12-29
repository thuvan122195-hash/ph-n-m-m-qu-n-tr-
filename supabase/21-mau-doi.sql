-- 21 · Ô TICK "ĐÃ LẤY MẪU ĐỐI" (Sếp dặn 29/12/2026): đơn nào cũng cần mẫu đối để kiểm nhà may may đúng yêu cầu.
-- Chạy SAU 14. Chạy lại nhiều lần không sao, không xoá dữ liệu. Điều phối, QC và Quản lý đánh dấu; ghế khác chỉ xem.
begin;
alter table public.don_hang add column if not exists da_lay_mau_doi boolean not null default false;
alter table public.don_hang add column if not exists mau_doi_luc timestamptz;
alter table public.don_hang add column if not exists mau_doi_ma text;

create or replace function public.don_hang_f_mau_doi() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and public.ghe_toi() not in ('dieu_phoi', 'qc', 'toan_quyen')
     and new.da_lay_mau_doi is distinct from (case when tg_op = 'UPDATE' then old.da_lay_mau_doi else false end) then
    raise exception 'Chỉ Điều phối, QC hoặc Quản lý đánh dấu đã lấy mẫu đối.';
  end if;
  if not new.da_lay_mau_doi then new.mau_doi_luc := null; new.mau_doi_ma := null;
  elsif tg_op = 'INSERT' or not old.da_lay_mau_doi then
    new.mau_doi_luc := now(); new.mau_doi_ma := (select ma_nv from nhan_vien where id = auth.uid());
  else new.mau_doi_luc := old.mau_doi_luc; new.mau_doi_ma := old.mau_doi_ma; end if;
  return new;
end $$;
drop trigger if exists don_hang_f_mau_doi on public.don_hang;
create trigger don_hang_f_mau_doi before insert or update on public.don_hang for each row execute function public.don_hang_f_mau_doi();

-- Luật quyền sửa đơn: giống file 14, thêm nhánh cho Điều phối và QC tick mẫu đối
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

  -- Điều phối, QC đánh dấu "Đã lấy mẫu đối" ở mọi chặng (file 21), ngoài ra không sửa gì khác
  if g in ('dieu_phoi', 'qc') and to_jsonb(new) - 'da_lay_mau_doi' - 'mau_doi_luc' - 'mau_doi_ma' - 'sua_luc' = to_jsonb(old) - 'da_lay_mau_doi' - 'mau_doi_luc' - 'mau_doi_ma' - 'sua_luc' then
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
commit;
