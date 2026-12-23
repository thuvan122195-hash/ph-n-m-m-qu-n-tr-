-- 06 · MỖI NGƯỜI TỰ ĐỔI MẬT KHẨU CỦA MÌNH (23/12/2026)
-- Tài khoản tạo bằng tao_nhan_vien() ghi thẳng auth.users, nên đổi mật khẩu cũng ghi thẳng
-- (tránh các luật mặc định của Supabase Auth chặn đổi mật khẩu). Chạy lại nhiều lần không sao.
create or replace function public.doi_mat_khau(p_mat_khau text) returns void
language plpgsql security definer set search_path = public, extensions, auth as $$
begin
  if auth.uid() is null then raise exception 'Cần đăng nhập trước.'; end if;
  if not public.la_nv_dang_lam() then raise exception 'Tài khoản đang tạm khoá.'; end if;
  if length(coalesce(p_mat_khau, '')) < 6 then raise exception 'Mật khẩu cần ít nhất 6 ký tự.'; end if;
  update auth.users set encrypted_password = crypt(p_mat_khau, gen_salt('bf')), updated_at = now() where id = auth.uid();
end $$;
revoke all on function public.doi_mat_khau(text) from public;
grant execute on function public.doi_mat_khau(text) to authenticated;
