// Bot trả lời báo cáo: doanh thu, công nợ, hoá đơn, lỗi vệ tinh, gợi ý giao cho ai. Chỉ đọc sổ, không ghi gì.
const { db } = require("./_db");
const C = require("../cong-no/tinh.js");
const bo = (s) => C.bo(String(s || "").normalize("NFC"));
const tien = (n) => Math.round(n).toLocaleString("vi-VN") + "đ";
const ty = (n) => (Math.abs(n) >= 1e8 ? (n / 1e9).toLocaleString("vi-VN", { maximumFractionDigits: 2 }) + " tỷ" : tien(n));
const ngayVN = (s) => s.split("-").reverse().join("/");
const xemTien = (g) => g.vai_tro === "admin" || g.vai_tro === "quan_ly" || bo(g.chuc_vu).includes("ke toan");
const xemLoi = (g) => xemTien(g) || /dieu phoi|qc/.test(bo(g.chuc_vu));

async function het(path) { const r = []; for (let i = 0; ; i += 1000) { const d = await db(path + "&limit=1000&offset=" + i); r.push(...d); if (d.length < 1000) return r; } }
async function lay() {
  const homNay = C.ngayCua(new Date().toISOString()), tu = new Date(Date.parse(homNay) - C.SO_NGAY_XET * 864e5).toISOString().slice(0, 10);
  const [don, phieu, thu, lichSu, khach, ncc, soNcc, nhap, giao, qc, veTinh] = await Promise.all([
    het("don_hang?select=*&order=id"), het("don_phieu?select=don_id,gia_ban,thong_tin&order=don_id"), het("thu_tien?select=*&order=id"),
    het("don_hang_lich_su?select=id,don_id,tu_chang,den_chang,luc&den_chang=gte." + C.GIAO_KHACH + "&order=id"), het("khach_hang?select=*&order=id"), het("nha_cung_cap?select=*&order=id"), het("so_ncc?select=*&order=id"),
    het("phieu_kho?select=id,so_phieu,ngay,ncc,so_hoa_don,tien_thue,phieu_kho_dong(so_luong,don_gia)&loai=eq.nhap&order=id"), het("giao_may?select=*&order=id"), het("qc_lan?select=*&ngay=gte." + tu + "&order=id"), het("ve_tinh?select=id,ma,ten,dang_lam&order=id")]);
  const S = { don, phieu, thu, lichSu, khach, ncc, soNcc, nhap, giao, qc, veTinh, homNay };
  return { S, D: C.tinhDon(S), L: C.loiVeTinh(S), N: C.theoNCC(S) };
}
const kDon = (x) => x.d.ma_don + " · " + x.tenKhach + (x.d.san_pham ? " · " + x.d.san_pham : "");
const cat = (ds, n = 15) => ds.slice(0, n).map((x) => "- " + x).join("\n") + (ds.length > n ? "\n… và " + (ds.length - n) + " dòng nữa, xem ở trang Doanh thu và công nợ." : "");

function doanhThu(B, tu, den, ten) {
  const r = C.theoKhach(B.S, B.D, tu, den), g = r.filter((x) => x.donGiao), l = C.cong(r, "donLam"), cg = C.cong(r, "chuaRo"), lcg = C.cong(r, "lamChuaGia");
  return "DOANH THU " + ten + " (chưa thuế, tính theo ngày giao)\nTổng: " + ty(C.cong(g, "doanhThu")) + " · " + C.cong(g, "donGiao") + " đơn đã giao" + (cg ? "\n⚠ " + cg + " đơn đã giao chưa có giá bán nên chưa cộng." : "") +
    (g.length ? "\n" + cat(g.map((x) => x.ten + ": " + tien(x.doanhThu) + " (" + x.donGiao + " đơn, " + x.soCai + " cái)")) : "") + "\nĐang làm chưa giao: " + l + " đơn, " + ty(C.cong(r, "dangLam")) + (lcg ? " (" + lcg + " đơn chưa có giá)" : "");
}
function congNo(B) {
  const r = C.theoKhach(B.S, B.D, "2000-01-01", "2999-12-31").sort((a, b) => b.no - a.no), k = r.filter((x) => x.no > 0), n = B.N.ds.filter((x) => x.no > 0), cg = C.cong(r, "noChuaRo");
  return "KHÁCH ĐANG NỢ MÌNH: " + ty(C.cong(k, "no")) + "\n" + (k.length ? cat(k.map((x) => x.ten + ": " + tien(x.no) + (x.quaHan ? " (quá hạn " + tien(x.quaHan) + ")" : ""))) : "Chưa có khoản nào.") + (cg ? "\n⚠ " + cg + " đơn đã giao chưa có giá bán nên chưa tính." : "") +
    "\n\nMÌNH ĐANG NỢ NHÀ CUNG CẤP: " + ty(C.cong(n, "no")) + "\n" + (n.length ? cat(n.map((x) => x.ncc.ten + ": " + tien(x.no) + (x.quaHan ? " (quá hạn " + tien(x.quaHan) + ")" : ""))) : B.S.ncc.length ? "Chưa có khoản nào." : "Chưa nạp danh sách nhà cung cấp.") +
    "\n\nTiền công vệ tinh chưa trả: " + tien(C.cong(B.S.giao.filter((g) => !g.da_thanh_toan), "thanh_tien"));
}
const hoaDon = (B) => { const r = B.D.filter((x) => x.thieuHoaDon); return r.length ? "⚠ " + r.length + " ĐƠN ĐÃ GIAO CHƯA CÓ HOÁ ĐƠN\n" + cat(r.map((x) => kDon(x) + " · giao " + ngayVN(x.ngayGiao) + ", đã " + x.tuoi + " ngày")) : "Không có đơn nào đã giao mà thiếu hoá đơn."; };
const veTinhXau = (B) => B.L.filter((l) => l.muc === "do" || l.theoMa.some((m) => m.muc === "do"));
function veTinh(B) {
  const co = B.L.filter((l) => l.kiem), xau = new Set(veTinhXau(B));
  if (!co.length) return "Chưa có số QC nào trong " + C.SO_NGAY_XET + " ngày nên chưa biết vệ tinh nào hay lỗi.";
  return "LỖI VỆ TINH " + C.SO_NGAY_XET + " NGÀY (chỉ tính lỗi do may)\n" + cat(co.map((l) => (xau.has(l) ? "⚠ " : "") + (l.vt.ma || "") + " " + l.vt.ten + ": " + C.taLoi(l) + l.theoMa.filter((m) => m.muc === "do").map((m) => "; mã " + m.ma + " " + m.tra + "/" + m.kiem).join("")));
}
function deXuat(B, maDon) {
  const d = B.S.don.find((x) => x.ma_don === maDon); if (!d) return "Không thấy đơn " + maDon + " trên bảng.";
  const r = C.goiY(B.S, d.san_pham, B.L), ta = (g) => (g.vt.ma || "") + " " + g.vt.ten + ": " + [g.daMay && "đã may mã này", g.loi.tiLe == null ? "chưa có số QC" : C.taLoi(g.loi), "đang giữ " + g.giu + " cái", g.tre && "trễ hạn " + g.tre + " lô"].filter(Boolean).join(", ");
  const tot = r.filter((g) => !g.tranh).slice(0, 3), tranh = r.filter((g) => g.tranh);
  return "GỢI Ý GIAO " + maDon + (d.san_pham ? " · " + d.san_pham : "") + "\n" + (tot.map((g, i) => i + 1 + ". " + ta(g)).join("\n") || "Chưa có vệ tinh phù hợp.") + (tranh.length ? "\n⚠ Nên tránh:\n" + cat(tranh.map(ta), 5) : "") + "\nĐây là gợi ý, chưa ghi sổ giao.";
}
// Chỉ nhắc việc cần làm; không có gì thì trả về chuỗi rỗng.
function canhBao(B) {
  const p = [], no = B.D.filter((x) => x.quaHan), xau = veTinhXau(B), n = B.N.ds.filter((x) => x.quaHan > 0);
  if (B.D.some((x) => x.thieuHoaDon)) p.push(hoaDon(B));
  if (xau.length) p.push("⚠ VỆ TINH BỊ TRẢ HÀNG NHIỀU\n" + cat(xau.map((l) => (l.vt.ma || "") + " " + l.vt.ten + ": " + C.taLoi(l) + l.theoMa.filter((m) => m.muc === "do").map((m) => "; mã " + m.ma + " " + m.tra + "/" + m.kiem).join(""))));
  if (no.length) p.push("⚠ KHÁCH QUÁ HẠN TRẢ TIỀN\n" + cat(no.map((x) => kDon(x) + " · còn " + tien(x.con) + ", giao đã " + x.tuoi + " ngày")));
  if (n.length) p.push("⚠ MÌNH QUÁ HẠN TRẢ NHÀ CUNG CẤP\n" + cat(n.map((x) => x.ncc.ten + ": " + tien(x.quaHan))));
  return p.join("\n\n");
}

// Câu lệnh đã bỏ dấu, chữ thường. Không phải lệnh báo cáo thì trả về null để bot xử lý như cũ.
async function traLoiBaoCao(lenh, ghe) {
  const dt = lenh.match(/^(?:bao cao |xem )?doanh (?:thu|so)(?:\s+(?:thang\s+(\d{1,2})(?:\s*[\/-]\s*(\d{4}))?|(thang nay|nam nay|nam)))?$/);
  const cn = /^(?:bao cao |xem |kiem tra )?cong no$/.test(lenh), hd = /^(?:bao cao |xem |kiem tra )?(?:don )?(?:(?:chua (?:co |xuat )?|thieu )hoa don|hoa don(?: chua (?:xuat|phat hanh))?)$/.test(lenh);
  const cb = /^(?:xem )?canh bao$/.test(lenh), vt = /^(?:xem |bao cao |canh bao )?(?:loi ve tinh|ve tinh(?: (?:hay )?loi)?)$/.test(lenh), dx = lenh.match(/^(?:de xuat|goi y)(?: (?:giao|dieu phoi))?(?: don)?\s+(dh[0-9-]+)$/);
  if (!(dt || cn || hd || cb || vt || dx)) return null;
  if (!(vt || dx ? xemLoi(ghe) : xemTien(ghe))) return "Phần này chỉ Giám đốc, Quản lý và Kế toán xem được.";
  if (dt && dt[1] && !(+dt[1] >= 1 && +dt[1] <= 12)) return "Tháng chưa đúng. VD: doanh thu tháng 12";
  const B = await lay();
  if (dt) {
    const hn = B.S.homNay; if (/^nam/.test(dt[3] || "")) return doanhThu(B, hn.slice(0, 4) + "-01-01", hn, "NĂM " + hn.slice(0, 4));
    const th = dt[1] ? dt[1].padStart(2, "0") : hn.slice(5, 7), nam = dt[2] || (th > hn.slice(5, 7) ? String(+hn.slice(0, 4) - 1) : hn.slice(0, 4)); // hỏi tháng 12 vào đầu năm = năm trước
    return doanhThu(B, nam + "-" + th + "-01", nam + "-" + th + "-31", "THÁNG " + th + "/" + nam);
  }
  return cn ? congNo(B) : hd ? hoaDon(B) : vt ? veTinh(B) : dx ? deXuat(B, dx[1].toUpperCase()) : canhBao(B) || "Hôm nay không có cảnh báo nào.";
}
module.exports = { traLoiBaoCao, lay, canhBao };
