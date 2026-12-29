// MÃ KHÁCH HÀNG: khách nhập mã ở /khach/ thì thấy đơn của chính mình; Sale và Quản lý lấy mã ở /ma-khach/.
// Khách CHỈ thấy: mã đơn, sản phẩm, màu × size × số lượng, tiến độ, ngày giao, số đã xong và đã giao.
// Không bao giờ trả giá, công nợ, ghi chú nội bộ, vệ tinh, hay đơn có tên khách chưa khớp chắc chắn.
const crypto = require("crypto");
const { db } = require("./_db");
const { maHang } = require("./_bang-gia");
const KHOA_CONG_KHAI = "sb_publishable_ov_B2wedxoZymZQ-j7DKxA_LOkRqXxl", RE_ID = /^[0-9a-f-]{36}$/i, CHU = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // bỏ I O 0 1 cho khỏi đọc nhầm
const gon = (s) => String(s || "").normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
const chuan = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const cong = (d) => d.reduce((a, b) => a + (b || 0), 0);
const BUOC = ["Nhận đơn", "Làm mẫu", "Chuẩn bị sản xuất", "Đã cắt", "Đang may", "Kiểm hàng", "Sẵn sàng giao", "Đã giao"];
const buoc = (c) => [0, 0, 1, 1, 1, 2, 3, 4, 5, 5, 6, 7, 7][c] || 0;
const ngauNhien = () => Array.from({ length: 8 }, () => CHU[crypto.randomInt(CHU.length)]).join("");
const taoMa = (k) => { const n = ngauNhien(); return (chuan(k.ma) || "VS") + "-" + n.slice(0, 4) + "-" + n.slice(4); };

const tenSP = (s) => String(s || "").replace(/^\s*[A-Za-z]{2,6}\s*\d+\s*[-–·:]?\s*/, "").trim();
async function het(duong) { const r = []; for (let i = 0; ; i += 1000) { const d = await db(duong + "&limit=1000&offset=" + i); r.push(...d); if (d.length < 1000) return r; } }
// Tên trên đơn → khách. Một tên trỏ tới hai khách thì bỏ, thà thiếu còn hơn lộ đơn của người khác.
function banDo(khach) {
  const m = new Map();
  khach.forEach((k) => [k.ten, ...(k.ten_khac || [])].forEach((t) => { const g = gon(t); if (g) m.set(g, m.has(g) && m.get(g) !== k.id ? null : k.id); }));
  return m;
}
const layKhach = () => het("khach_hang?select=id,ma,ten,ten_khac&order=id");

async function donCuaKhach(id) {
  const [khach, tat] = await Promise.all([layKhach(), het("don_hang?select=id,ma_don,ten_khach,san_pham,so_luong,chang,han_giao,tao_luc,hoan_tat,so_giao&order=tao_luc.desc,id")]);
  const m = banDo(khach), don = tat.filter((d) => m.get(gon(d.ten_khach)) === id && !(d.hoan_tat && d.chang < 11)); // đóng đơn giữa chừng = đơn huỷ
  const ten = (khach.find((k) => k.id === id) || {}).ten || ""; if (!don.length) return { ten, buoc: BUOC, don: [] };
  const ids = "&don_id=in.(" + don.map((d) => d.id).join(",") + ")", [ct, ton] = await Promise.all([het("don_phieu?select=don_id,chi_tiet&order=don_id" + ids), het("ton_tp?select=don_id,kho,nhap,xuat&kho=eq.thanh_pham&order=don_id,mau,size" + ids)]);
  return { ten, buoc: BUOC, don: don.map((d) => {
    const ma = maHang(d.san_pham), t = ton.filter((x) => x.don_id === d.id), xuat = cong(t.map((x) => x.xuat)), sl = d.so_luong || 0;
    return { ma_don: d.ma_don, ma_hang: ma, san_pham: ma ? tenSP(d.san_pham) : d.san_pham || "", so_luong: sl, buoc: buoc(d.chang), ngay_dat: String(d.tao_luc).slice(0, 10), han_giao: d.han_giao,
      da_xong: cong(t.map((x) => x.nhap)), da_giao: d.chang >= 11 ? d.so_giao || xuat || sl : xuat,
      chi_tiet: (((ct.find((x) => x.don_id === d.id) || {}).chi_tiet) || []).filter((c) => c.so_luong > 0).map((c) => ({ mau: String(c.mau || ""), size: String(c.size || ""), so_luong: c.so_luong })) };
  }) };
}
async function ghe(req) {
  const u = await fetch("https://vulszpepubwjgjfxqbed.supabase.co/auth/v1/user", { headers: { apikey: KHOA_CONG_KHAI, Authorization: String(req.headers.authorization || "") } });
  const id = u.ok ? (await u.json()).id : null; if (!RE_ID.test(id || "")) return null;
  const [g] = await db("nhan_vien?select=ma_nv,vai_tro,chuc_vu,trang_thai&id=eq." + id); return g && g.trang_thai === "dang_lam" ? g : null;
}
const duocGiuMa = (g) => g.vai_tro === "admin" || g.vai_tro === "quan_ly" || String(g.chuc_vu || "").normalize("NFC").toLowerCase().includes("sale");

// Khách mới thêm vào danh bạ tự có mã ở lần mở trang kế tiếp
async function dsMa(ma_nv) {
  const [khach, don] = await Promise.all([layKhach(), het("don_hang?select=ten_khach,hoan_tat,chang&order=id")]); let ma = await het("ma_tra_cuu?select=*&order=khach_id");
  const thieu = khach.filter((k) => !ma.some((x) => x.khach_id === k.id));
  if (thieu.length) { await db("ma_tra_cuu?on_conflict=khach_id", { method: "POST", headers: { Prefer: "resolution=ignore-duplicates,return=minimal" }, body: thieu.map((k) => ({ khach_id: k.id, ma: taoMa(k), tao_ma: ma_nv })) }); ma = await het("ma_tra_cuu?select=*&order=khach_id"); }
  const m = banDo(khach), dem = {}, lac = {};
  don.filter((d) => !(d.hoan_tat && d.chang < 11)).forEach((d) => { const id = m.get(gon(d.ten_khach)); if (id) dem[id] = (dem[id] || 0) + 1; else lac[d.ten_khach] = (lac[d.ten_khach] || 0) + 1; });
  return { khach: khach.map((k) => { const x = ma.find((y) => y.khach_id === k.id) || {}; return { id: k.id, ten: k.ten, ma: x.ma, khoa: x.khoa, xem_luc: x.xem_luc, so_lan: x.so_lan, so_don: dem[k.id] || 0 }; }).sort((a, b) => b.so_don - a.so_don || a.ten.localeCompare(b.ten, "vi")), chua_khop: Object.entries(lac).map(([ten, so_don]) => ({ ten, so_don })) };
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "private, no-store");
  try {
    if (req.method !== "POST") return res.status(405).json({ loi: "Chỉ nhận POST" });
    const b = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    if (b.viec === "xem") {
      const g = chuan(b.ma), sai = async () => { await new Promise((r) => setTimeout(r, 600)); return res.status(404).json({ loi: "Mã chưa đúng. Mình kiểm tra lại, hoặc nhắn VAN-SILK gửi lại mã nhé." }); };
      if (g.length < 10 || g.length > 20) return await sai();
      const duoi = g.slice(-8), [x] = await db("ma_tra_cuu?select=*&ma=eq." + encodeURIComponent(g.slice(0, -8) + "-" + duoi.slice(0, 4) + "-" + duoi.slice(4)));
      if (!x || x.khoa) return await sai();
      const kq = await donCuaKhach(x.khach_id); await db("ma_tra_cuu?khach_id=eq." + x.khach_id, { method: "PATCH", body: { xem_luc: new Date().toISOString(), so_lan: x.so_lan + 1 } });
      return res.status(200).json(kq);
    }
    const g = await ghe(req); if (!g) return res.status(401).json({ loi: "Đăng nhập lại giúp em." });
    if (!duocGiuMa(g)) return res.status(403).json({ loi: "Mã khách hàng chỉ Sale và Quản lý xem được." });
    if (b.viec === "ds") return res.status(200).json(await dsMa(g.ma_nv));
    if (!RE_ID.test(b.khach_id || "")) return res.status(400).json({ loi: "Chưa chọn khách." });
    if (b.viec === "doi") { const [k] = await db("khach_hang?select=ma&id=eq." + b.khach_id); if (!k) return res.status(404).json({ loi: "Không thấy khách này." }); await db("ma_tra_cuu?khach_id=eq." + b.khach_id, { method: "PATCH", body: { ma: taoMa(k), khoa: false, tao_ma: g.ma_nv, tao_luc: new Date().toISOString(), xem_luc: null, so_lan: 0 } }); return res.status(200).json(await dsMa(g.ma_nv)); }
    if (b.viec === "khoa") { await db("ma_tra_cuu?khach_id=eq." + b.khach_id, { method: "PATCH", body: { khoa: !!b.khoa } }); return res.status(200).json(await dsMa(g.ma_nv)); }
    return res.status(400).json({ loi: "Không rõ việc cần làm." });
  } catch (err) { console.error("KHACH LOI", err.message); return res.status(500).json({ loi: "Chưa xem được, thử lại sau ít phút." }); }
};
