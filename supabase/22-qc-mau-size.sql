-- 22 · QC GHI SỐ ĐẠT THEO MÀU × SIZE (Sếp chốt 29/12/2026): bước bàn giao kho lấy đúng số này.
-- Chạy SAU 02. Chạy lại nhiều lần không sao, không xoá dữ liệu. Lần QC cũ để trống cột này.
begin;
alter table public.qc_lan add column if not exists chi_tiet jsonb;   -- [{mau,size,so_luong}] = số ĐẠT
create or replace function public.qc_lan_truoc_luu() returns trigger
language plpgsql security definer set search_path = public as $$
declare g public.giao_may; con integer;
begin
  select * into g from public.giao_may where id = new.giao_may_id for update;
  if tg_op = 'INSERT' then
    select coalesce(max(lan), 0) + 1 into new.lan from public.qc_lan where giao_may_id = new.giao_may_id;
  end if;
  -- Còn ở vệ tinh = số giao − số đã đạt (cái sửa và cái hư vẫn ở vệ tinh để may lại)
  select g.so_luong_giao - coalesce(sum(so_dat), 0) into con
  from public.qc_lan where giao_may_id = new.giao_may_id and id <> new.id;
  if new.so_nhan > con then
    raise exception 'Vệ tinh chỉ còn giữ % cái, không nhận về % cái được.', con, new.so_nhan;
  end if;
  -- Số đạt từng màu, từng size (file 22): có ghi thì phải cộng đúng bằng số đạt
  if jsonb_typeof(new.chi_tiet) = 'array' and jsonb_array_length(new.chi_tiet) > 0 then
    if exists (select 1 from jsonb_array_elements(new.chi_tiet) c where coalesce(c->>'so_luong', '') !~ '^[1-9][0-9]{0,5}$') then
      raise exception 'Số đạt từng màu, từng size phải là số nguyên lớn hơn 0.';
    end if;
    if (select sum((c->>'so_luong')::int) from jsonb_array_elements(new.chi_tiet) c) <> new.so_dat then
      raise exception 'Số đạt từng màu, từng size cộng lại chưa bằng % cái đạt.', new.so_dat;
    end if;
  else new.chi_tiet := null; end if;
  return new;
end $$;
notify pgrst, 'reload schema';
commit;
