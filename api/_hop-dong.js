// Soạn hợp đồng nháp từ đơn hàng: khuôn nằm trong bảng hop_dong_mau, thông tin khách lấy lại từ hợp đồng gần nhất của họ.
const { db } = require("./_db");
const H = require("../hop-dong/tinh.js");
const e = encodeURIComponent;
const boDau = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D");
const gon = (s) => boDau(s).toUpperCase().replace(/[^A-Z0-9]+/g, "");
const THEO_KHACH = ["ten_a", "mst_a", "dia_chi_a", "dai_dien_a", "chuc_vu_a", "sdt_a", "email_a", "thuong_hieu", "dia_diem"];

// { don_id, loai, don_gia (chưa thuế), lai } → { hd } hoặc { hd, co_san } hoặc { can: "câu cần bổ sung" }
async function soan({ don_id, loai, don_gia, lai, ma }) {
  const [x] = await db("don_hang?select=id,ma_don,ten_khach,san_pham,so_luong,han_giao&id=eq." + e(don_id));
  if (!x) return { can: "Không thấy đơn hàng này." };
  const [cu] = await db("hop_dong?select=id,so_hd,trang_thai,loai,thong_tin&don_id=eq." + x.id + "&order=tao_luc.desc&limit=1");
  if (cu && !lai) return { hd: cu, co_san: true };
  if (cu && cu.trang_thai !== "nhap") return { can: "Hợp đồng " + cu.so_hd + " đã được đồng ý nên không soạn lại." };
  const [p] = await db("don_phieu?select=gia_ban,chi_tiet,dinh_muc,thong_tin&don_id=eq." + x.id);
  const f = (p && p.thong_tin) || {};
  loai = loai || (cu && cu.loai) || { khach_dua_vai: "gia_cong", van_silk_mua_vai: "mua_ban" }[f.loai_don];
  if (!loai) return { can: "Chưa rõ loại đơn: VAN-SILK mua vải hay khách đưa vải (gia công)." };
  const bay = new Date(Date.now() + 7 * 3600000).toISOString(), [nam, thang, ngay] = bay.slice(0, 10).split("-");
  const thue_suat = bay.slice(0, 10) <= "2026-12-31" ? 8 : 10; // giảm thuế còn 8% tới hết 31/12/2026
  const gia = don_gia ? Math.round(don_gia) : p && p.gia_ban ? Math.round(f.vat === "da_gom" ? p.gia_ban / (1 + thue_suat / 100) : p.gia_ban) : (cu && cu.thong_tin.don_gia) || 0;
  if (!gia) return { can: "Đơn " + x.ma_don + " chưa có giá bán." };
  if (!x.so_luong) return { can: "Đơn " + x.ma_don + " chưa có số lượng." };
  const [mau] = await db("hop_dong_mau?select=noi_dung&loai=eq." + loai);
  if (!mau) return { can: "Chưa nạp khuôn hợp đồng." };

  const truoc = await db("hop_dong?select=id,ten_khach,thong_tin&order=sua_luc.desc&limit=500");
  const cuaKhach = truoc.filter((t) => gon(t.ten_khach) === gon(x.ten_khach)).map((t) => t.thong_tin);
  const lay = (k, ds) => (ds.find((t) => t[k]) || {})[k] || "";
  const tt = {};
  for (const k of THEO_KHACH) tt[k] = lay(k, cuaKhach);
  for (const k of ["sdt_b", "email_b"]) tt[k] = lay(k, truoc.map((t) => t.thong_tin));
  if (f.ma_so_thue) tt.mst_a = f.ma_so_thue;
  if (f.dia_chi) tt.dia_chi_a = f.dia_chi;
  if (f.sdt) tt.sdt_a = f.sdt;
  const sp = String(x.san_pham || ""), m = sp.match(/^([A-Z]{1,6}\d+)\s*(?:·|-|–|\s)\s*(.*)$/i);
  const ct = (p && p.chi_tiet) || [], dm = ((p && p.dinh_muc) || []).filter((d) => d.loai !== "phu_lieu"), cong = gia * x.so_luong;
  const vai = dm.map((d) => [d.ten, d.ma, d.mau].filter(Boolean).join(" ")).join(", ");
  const loi = Number(f.ti_le_loi) || 8;
  Object.assign(tt, {
    ddmm: ngay + thang, yyyy: nam, ngay, thang, nam, ma_don: x.ma_don, ma_hang: m ? m[1] : "", ten_sp: m ? m[2] : sp,
    mau_sac: [...new Set(ct.map((c) => c.mau).filter(Boolean))].join(", "), so_luong: x.so_luong, don_gia: gia, thue_suat, so_ngay: 30,
    coc: f.coc_phan_tram || (f.coc_tien ? Math.round(f.coc_tien / cong * 1000) / 10 : "0"), chat_lieu: vai,
    loi_tong: loi, loi_vai: loi === 8 ? 5 : "", loi_xuoc: loi === 8 ? 2 : "", loi_ban: loi === 8 ? 1 : "", // khách đòi mức khác thì HCNS chia lại
    ngay_giao: x.han_giao ? x.han_giao.split("-").reverse().join("/") : "", hao_hut: 2,
    nvl: dm.map((d) => [d.ten, d.ma, d.mau].filter(Boolean).join(" ") + (d.so_luong ? " " + String(d.so_luong).replace(".", ",") + " " + d.don_vi + "/sp" : "")).join("; "),
  });
  if (tt.coc === "0") tt.coc_ngay = "0";
  const dung = (so) => { tt.ma_khach = so.split("/VS-")[1]; tt.so_truoc = so.split("/").slice(0, 2).join("/");
    const t = H.tinhTien(tt); return { thong_tin: t, noi_dung: H.dienKhuon(mau.noi_dung.replace("{{BANG_SIZE}}", H.bangSize(ct)), t) }; };
  if (cu) {
    const dau = cu.so_hd.split("/"); tt.ddmm = dau[0]; tt.yyyy = dau[1];
    if (loai !== cu.loai) return { can: "Hợp đồng " + cu.so_hd + " là loại " + (cu.loai === "gia_cong" ? "gia công" : "mua bán") + ". Đổi loại thì Sếp gỡ bản này trước." };
    const [hd] = await db("hop_dong?id=eq." + cu.id, { method: "PATCH", headers: { Prefer: "return=representation" }, body: dung(cu.so_hd) });
    return { hd };
  }
  const goc = ngay + thang + "/" + nam + "/" + (loai === "gia_cong" ? "HĐGC" : "HĐM") + "/VS-" + (gon(x.ten_khach) || "KHACH").slice(0, 20);
  for (let i = 1; ; i++) {
    const so_hd = goc + (i > 1 ? "-" + i : "");
    try {
      const [hd] = await db("hop_dong", { method: "POST", headers: { Prefer: "return=representation" }, body: { so_hd, loai, don_id: x.id, ma_don: x.ma_don, san_pham: x.san_pham, ten_khach: x.ten_khach, nguon: ma || null, ...dung(so_hd) } });
      return { hd };
    } catch (err) { if (i > 30 || !/duplicate key/.test(err.message)) throw err; }
  }
}
module.exports = { soan, thieu: H.thieu };
