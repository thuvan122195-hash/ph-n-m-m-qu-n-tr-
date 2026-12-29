-- 19 · CHỐT KIỂM ĐẾM (Sếp dặn 29/12/2026). Chạy SAU 18. Chạy lại nhiều lần không sao, không xoá dữ liệu.
-- Đơn sản xuất (chặng 6–9) chỉ sang "Xuất cho Sale" trở đi khi Hành chính tổng hợp đã đếm đủ và nhập kho,
-- và không còn phiếu bàn giao nào của đơn đang chờ đếm hoặc thiếu. Đơn mẫu (chặng 1–5) không qua kho nên không chặn.
create or replace function public.don_hang_e_nhap_kho() returns trigger
language plpgsql security definer set search_path = public as $$
declare cho text;
begin
  if old.chang between 6 and 9 and new.chang >= 10 then
    select string_agg(distinct p.so, ', ') into cho from phieu_tp p join phieu_tp_dong d on d.phieu_id = p.id
      where d.don_id = new.id and p.loai = 'nhap' and p.huy_luc is null and p.xac_nhan in ('cho', 'thieu');
    if cho is not null then raise exception 'Phiếu % chưa được kiểm đếm đủ nên hàng chưa vào kho. Hành chính tổng hợp xác nhận đủ rồi mới xuất cho Sale.', cho; end if;
    if not exists (select 1 from phieu_tp p join phieu_tp_dong d on d.phieu_id = p.id
      where d.don_id = new.id and p.loai = 'nhap' and p.huy_luc is null and coalesce(p.xac_nhan, 'du') = 'du') then
      raise exception 'Đơn này chưa nhập kho thành phẩm. QC ghi số bàn giao, Hành chính tổng hợp đếm đủ rồi mới xuất cho Sale.';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists don_hang_e_nhap_kho on public.don_hang;
create trigger don_hang_e_nhap_kho before update of chang on public.don_hang for each row execute function public.don_hang_e_nhap_kho();
