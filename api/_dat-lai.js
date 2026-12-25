// KHÁCH ĐẶT LẠI (Sếp chốt 25/12/2026): chỉ cần mã sản phẩm + khách + số lượng, phần còn lại lấy từ đơn cũ.
// Giá bán chỉ lấy của CHÍNH khách đó. Mã từng làm cho khách khác thì không lấy giá, phải hỏi.
const { db } = require("./_db");
const { maHang } = require("./_bang-gia");

const e = encodeURIComponent;
const boDau = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D");
const giuDau = (s) => String(s || "").normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const khongDau = (s) => boDau(giuDau(s));
const lien = (s) => s.replace(/ /g, "");
const NGAY_GIAO_CHUAN = 30; // hợp đồng mẫu: tối đa 30 ngày / đơn

// Tên hoặc mã viết tắt → tên khách đã có trên bảng. Nhiều khách cùng khớp thì trả danh sách để hỏi.
async function timKhach(ten, rong) {
  if (!giuDau(ten)) return {};
  const r = [...await db("don_hang?select=ten_khach&order=tao_luc.desc&limit=1000"), ...await db("hop_dong?select=ten_khach&limit=1000")];
  const ds = [...new Map(r.filter((x) => giuDau(x.ten_khach)).reverse().map((x) => [lien(giuDau(x.ten_khach)), x.ten_khach])).values()];
  const g = giuDau(ten), k = khongDau(ten), coDau = g !== k;
  const cach = [(t) => lien(giuDau(t)) === lien(g), (t) => !coDau && lien(khongDau(t)) === lien(k)];
  if (rong) cach.push((t) => !coDau && k.length <= 5 && khongDau(t).split(" ").map((w) => w[0]).join("") === k,
    (t) => (" " + giuDau(t) + " ").includes(" " + g + " ") || (!coDau && (" " + khongDau(t) + " ").includes(" " + k + " ")));
  for (const c of cach) { const m = ds.filter(c); if (m.length === 1) return { ten: m[0] }; if (m.length > 1) return { nhieu: m }; }
  return {};
}

// Điền chỗ người gửi không ghi. Chỗ đã ghi thì giữ nguyên.
async function dienTuDonCu(d, homNay) {
  const r = { ...d }, k = await timKhach(r.ten_khach, !!r.dat_lai);
  if (k.ten) r.ten_khach = k.ten; else if (k.nhieu) { r.khach_nhieu = k.nhieu; return r; }
  const ma = maHang(r.ma_hang);
  if (!ma) return r;
  const don = (await db("don_hang?select=id,ma_don,san_pham,ten_khach,ghi_chu,tao_luc&san_pham=ilike." + e("*" + ma.replace(/(\d+)$/, "*$1") + "*") + "&order=tao_luc.desc&limit=200")).filter((x) => maHang(x.san_pham) === ma);
  if (!don.length) return r;
  const ids = don.map((x) => x.id).join(",");
  const [phieu, hd] = await Promise.all([db("don_phieu?select=don_id,gia_ban,gia_san_xuat,tieu_chuan,thong_tin&don_id=in.(" + ids + ")"), db("hop_dong?select=don_id,loai,trang_thai,thong_tin&don_id=in.(" + ids + ")")]);
  const cua = don.filter((x) => lien(giuDau(x.ten_khach)) === lien(giuDau(r.ten_khach)));
  const p = (x) => phieu.find((y) => y.don_id === x.id) || {}, h = (x) => hd.find((y) => y.don_id === x.id);
  const vai = (x) => (String(x.ghi_chu || "").match(/^Chất liệu: (.+)$/m) || [])[1];

  // Hợp đồng đã được đồng ý là giá cuối cùng; chưa thì theo phiếu, rồi mới tới bản nháp.
  const gia = (x) => { const q = p(x), c = h(x), tuHD = c && c.thong_tin && +c.thong_tin.don_gia > 0 && { gia: +c.thong_tin.don_gia, vat: "chua_gom" };
    return (tuHD && c.trang_thai !== "nhap" && tuHD) || (+q.gia_ban > 0 && { gia: +q.gia_ban, vat: (q.thong_tin || {}).vat || "" }) || tuHD || null; };
  const banCu = cua.find(gia);
  if (!r.gia_ban && banCu) { const g = gia(banCu); r.gia_ban = g.gia; r.vat = g.vat; r.gia_ban_tu = banCu.ma_don; }
  if (!r.gia_ban && !cua.length) r.khach_khac = true;
  const loaiCu = (x) => (p(x).thong_tin || {}).loai_don || (h(x) && { gia_cong: "khach_dua_vai", mua_ban: "van_silk_mua_vai" }[h(x).loai]);
  if (!r.loai_don) r.loai_don = cua.map(loaiCu).find(Boolean) || "";
  if (banCu) {
    const f = p(banCu).thong_tin || {};
    if (!r.coc_phan_tram && !r.coc_tien && f.coc_phan_tram) r.coc_phan_tram = f.coc_phan_tram;
    if (!r.ti_le_loi && f.ti_le_loi) r.ti_le_loi = f.ti_le_loi;
    r.don_cu = { ma_don: banCu.ma_don, ngay: String(banCu.tao_luc || "").slice(0, 10) };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.ngay_giao || "")) { r.ngay_giao = new Date(Date.parse(homNay) + NGAY_GIAO_CHUAN * 864e5).toISOString().slice(0, 10); r.ngay_giao_tu = NGAY_GIAO_CHUAN + " ngày như hợp đồng mẫu"; }
  }
  const sx = [...cua, ...don].find((x) => +p(x).gia_san_xuat > 0);
  if (!r.gia_san_xuat && sx) { r.gia_san_xuat = +p(sx).gia_san_xuat; r.gia_san_xuat_tu = sx.ma_don; }
  const tc = cua.find((x) => p(x).tieu_chuan);
  if (!r.tieu_chuan && tc) r.tieu_chuan = p(tc).tieu_chuan;
  if (!r.ten_sp) r.ten_sp = String((cua[0] || don[0]).san_pham).replace(/^[A-Za-z]+\s*\d+\s*[·\-–:]?\s*/, "").trim();
  const vaiCu = [...cua, ...don].map(vai).find(Boolean);
  if (!r.chat_lieu && vaiCu) r.chat_lieu = vaiCu;
  else if (r.chat_lieu && vaiCu) { const a = lien(khongDau(r.chat_lieu)), b = lien(khongDau(vaiCu)); if (!a.includes(b) && !b.includes(a)) r.doi_vai = vaiCu; }
  return r;
}
module.exports = { dienTuDonCu, timKhach };
