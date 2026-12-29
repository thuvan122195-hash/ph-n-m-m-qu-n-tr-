// Webhook Bot VANSILK: Zalo gửi mọi tin nhắn / ảnh tới đây.
// Đăng ký mã ghế · nhật ký · đọc đơn hàng: ảnh/chữ → AI đọc → tóm tắt → người gửi nhắn "đúng" → ghi bảng don_hang.
// Đơn nháp nằm trong zalo_tin (loai = don_nhap, chỉ Quản lý xem được) nên không cần thêm bảng.
const { goi, webhookSecret } = require("./_zalo");
const { db } = require("./_db");
const { docDon } = require("./_doc-don");
const { soan, thieu: thieuHD } = require("./_hop-dong");
const { ganVai, dinhMucCu, nhuCau, truKho, truThem, huyPhieu, catThat, tongCai, phieuXuat } = require("./_kho");
const { maHang } = require("./_bang-gia");
const { dienTuDonCu } = require("./_dat-lai");
const { traLoiBaoCao } = require("./_bao-cao");
const { lenhPhieu } = require("./_phieu");

const e = encodeURIComponent;
const boDau = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D");
const cho = (ms) => new Promise((r) => setTimeout(r, ms));
const CHO_GOM_ANH = Number(process.env.CHO_GOM_ANH_MS || 7000); // gửi nhiều ảnh liền nhau thì đọc chung một lượt
const truoc = (phut) => new Date(Date.now() - phut * 60000).toISOString();
const homNay = () => new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10); // giờ Việt Nam
const tien = (n) => Number(n).toLocaleString("vi-VN") + "đ";
const ngayVN = (s) => s.split("-").reverse().join("/");
const laNgay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || "") && !isNaN(Date.parse(s));

async function traLoi(chatId, text) {
  if (!chatId) return;
  for (let i = 0; i < text.length; i += 1900) {
    const r = await goi("sendMessage", { chat_id: chatId, text: text.slice(i, i + 1900) });
    if (r && r.ok === false) console.error("ZALO GUI LOI", JSON.stringify(r).slice(0, 300));
  }
}

async function dangKy(zaloId, tenZalo, ma) {
  const ghe = await db("nhan_vien?select=ma_nv,ho_ten,chuc_vu,trang_thai&ma_nv=eq." + e(ma));
  if (!ghe.length || ghe[0].trang_thai !== "dang_lam") return "Không có mã ghế " + ma + ". Hỏi Sếp mã đúng của bạn (VD: QC02, CAT01) rồi nhắn lại: đăng ký QC02";
  const daCo = await db("zalo_lien_ket?select=zalo_id&ma_nv=eq." + e(ma));
  if (daCo.length && daCo[0].zalo_id !== zaloId) return "Mã " + ma + " đã có người khác đăng ký. Nếu đây là ghế của bạn, báo Sếp gỡ đăng ký cũ.";
  await db("zalo_lien_ket?zalo_id=eq." + e(zaloId), { method: "DELETE" });
  await db("zalo_lien_ket", { method: "POST", body: { zalo_id: zaloId, ma_nv: ma, ten_zalo: tenZalo || null } });
  const g = ghe[0];
  return "Đã ghi nhận: Zalo này là ghế " + g.ma_nv + " · " + g.ho_ten + (g.chuc_vu ? " (" + g.chuc_vu + ")" : "") + ".\nTừ giờ chụp phiếu gửi vào đây, bot sẽ ghi đúng tên bạn.";
}

// Cùng luật với bảng đơn: Quản trị, Quản lý, Sale, Điều phối được tạo đơn (kế toán thì không).
function duocTaoDon(g) {
  const cv = String(g.chuc_vu || "").normalize("NFC").toLowerCase();
  if (g.vai_tro === "admin") return true;
  if (cv.includes("kế toán")) return false;
  return g.vai_tro === "quan_ly" || cv.includes("sale") || cv.includes("điều phối");
}

// Tổ cắt, kho: chỉ được gửi sổ cắt, không lên đơn.
function duocGuiSoCat(g) {
  const cv = String(g.chuc_vu || "").normalize("NFC").toLowerCase();
  return !cv.includes("kế toán") && (cv.includes("cắt") || cv.includes("kho"));
}

const patch = (path, body) => db(path, { method: "PATCH", body, headers: { Prefer: "return=representation" } });
const layNhap = async (zaloId) => (await db("zalo_tin?select=id,noi_dung&loai=eq.don_nhap&zalo_id=eq." + e(zaloId) + "&tao_luc=gte." + e(truoc(3 * 24 * 60)) + "&order=id.desc&limit=1"))[0] || null;

const gonMa = (s) => String(s || "").replace(/[^\p{L}\p{N}]/gu, "").toUpperCase();

const COT_DON = "id,ma_don,ten_khach,san_pham,so_luong,han_giao,don_gia_gia_cong,ghi_chu,chang,khoa_ky_thuat,khoa_vai,khoa_rap";

async function donTrung(d) {
  const ma = gonMa(d.ma_hang);
  if (!ma) return [];
  const r = await db("don_hang?select=" + COT_DON + "&hoan_tat=eq.false&san_pham=ilike." + e("*" + d.ma_hang.replace(/[^\p{L}\p{N}]/gu, "*") + "*") + "&order=ma_don&limit=20");
  // TPDAM15 không phải TPDAM150: sau mã không được còn chữ số.
  return r.filter((x) => { const s = gonMa(x.san_pham), i = s.indexOf(ma); return i >= 0 && !/\d/.test(s[i + ma.length] || ""); });
}

// Giá gia công theo mã sản phẩm (bảng giá Google Sheet đã nạp). Nhiều mức mà chưa rõ của ai thì trả danh sách, không tự chọn.
async function traGia(d, vt) {
  const ma = maHang(d.ma_hang);
  if (!ma) return { gia: null, muc: [] };
  try { return (await db("rpc/gia_ma_hang", { method: "POST", body: { p_ma: ma, p_vt: vt || null } })) || { gia: null, muc: [] }; }
  catch (err) { console.error("TRA GIA LOI", err.message); return { gia: null, muc: [] }; }
}
const kMuc = (muc) => muc.map((m) => tien(m.gia) + (m.cho ? " (" + m.cho + ")" : "")).join(" · ");

// Phiếu không ghi thì lấy dữ liệu cũ của mã: giá gia công + định mức. Phiếu có ghi thì theo phiếu.
async function dienTheoMa(d, x) {
  if (d.la_so_cat) return d;
  const r = x || d.bo_sung_ma_don ? { ...d } : await dienTuDonCu(d, homNay());
  if (!r.gia_cong && !(x && x.don_gia_gia_cong)) {
    const g = await traGia({ ma_hang: r.ma_hang || (x && x.san_pham) });
    if (g.gia) { r.gia_cong = g.gia; r.gia_cong_tu = g.nguon; } else r.gia_muc = g.muc;
  }
  if (!x && !r.bo_sung_ma_don && !(Array.isArray(r.dinh_muc) ? r.dinh_muc.length : r.dinh_muc)) {
    const c = await dinhMucCu(r.ma_hang, r.chi_tiet, { chatLieu: r.chat_lieu, doiVai: !!r.doi_vai }).catch((err) => { console.error("DINH MUC CU LOI", err.message); return null; });
    if (c) { r.dinh_muc = c.dinh_muc; r.dinh_muc_tu = c.tu; }
  }
  if (Array.isArray(r.dinh_muc)) r.dinh_muc = ganVai(r.dinh_muc, r.chat_lieu);
  return r;
}

function dongDinhMuc(d) {
  if (!Array.isArray(d.dinh_muc)) return d.dinh_muc ? ["Định mức: " + d.dinh_muc] : []; // đơn nháp kiểu cũ
  return d.dinh_muc.length ? ["Định mức 1 cái" + (d.dinh_muc_tu ? " (theo " + d.dinh_muc_tu + ")" : "") + ":", ...d.dinh_muc.map((x) => "- " + [x.ten || { vai: "Vải", ren: "Ren", phu_lieu: "Phụ liệu" }[x.loai], x.ma, x.mau].filter(Boolean).join(" ") + ": " + (x.so_luong ? String(x.so_luong).replace(".", ",") + " " + x.don_vi : "chưa rõ lượng"))] : [];
}

function soLuong(d) { return Math.round(d.tong_so_luong || d.chi_tiet.reduce((t, c) => t + c.so_luong, 0)) || null; }

function gomMau(d) {
  const m = new Map();
  for (const c of d.chi_tiet) m.set(c.mau, [...(m.get(c.mau) || []), c.so_luong + (/^\d/.test(c.size || "") ? " cái " : "") + (c.size || "")]);
  const kd = new Set(d.chi_tiet.filter((c) => c.khach_dua).map((c) => c.mau));
  return [...m].map(([mau, s]) => (mau || "Chưa rõ màu") + ": " + s.join(" · ") + (kd.has(mau) ? " (vải khách đưa)" : ""));
}

function thieuGi(d) {
  if (d.bo_sung_ma_don) return [];
  const t = [];
  if (!d.ten_khach) t.push("tên khách");
  if ((d.khach_nhieu || []).length) t.push("khách nào trong số: " + d.khach_nhieu.join(" / "));
  if (!d.ma_hang && !d.ten_sp) t.push("mã hàng / tên sản phẩm");
  if (!soLuong(d)) t.push("số lượng");
  if (!laNgay(d.ngay_giao)) t.push("ngày giao");
  if (!d.gia_ban) t.push("giá bán" + (d.khach_khac ? " (khách này chưa từng đặt mã này)" : ""));
  if ((d.phieu_dau_vao || d.dat_lai) && !d.loai_don) t.push("loại đơn (VAN-SILK mua vải hay khách đưa vải)");
  return t;
}

const lechTong = (d) => { const c = d.chi_tiet.reduce((t, x) => t + x.so_luong, 0); return c && d.tong_so_luong && c !== d.tong_so_luong ? c : 0; };

const lenThang = (d) => d.phieu_dau_vao || d.dat_lai; // phiếu đầu vào, hoặc tin gõ đặt lại mã cũ
// Phiếu đầu vào điền đủ, rõ, không nghi trùng → lên đơn luôn, không hỏi lại.
async function lenLuonDuoc(ds) {
  for (const goc of ds) {
    if (!lenThang(goc)) return false;
    const d = await dienTheoMa(goc);
    if (thieuGi(d).length || lechTong(d) || d.cho_chua_chac.length) return false;
    if (d.bo_sung_ma_don) { if (ds.length > 1) return false; continue; }
    const giong = (await donTrung(d)).filter((x) => x.so_luong === soLuong(d));
    if (giong.length) return false; // có thể gửi nhầm một phiếu hai lần
  }
  return true;
}

async function tomTat(ds, daGhi, nguoi) {
  const khoi = [];
  for (let i = 0; i < ds.length; i++) {
    const d = daGhi ? ds[i] : await dienTheoMa(ds[i]), thieu = thieuGi(d), cong = lechTong(d);
    const trung = daGhi || d.bo_sung_ma_don ? [] : await donTrung(d);
    khoi.push([
      (ds.length > 1 ? "ĐƠN " + (i + 1) + ": " : "ĐƠN: ") + [d.ma_hang, d.ten_sp].filter(Boolean).join(" · "),
      d.ten_khach && "Khách: " + d.ten_khach,
      d.chat_lieu && "Chất liệu: " + d.chat_lieu,
      ...gomMau(d),
      soLuong(d) && "Tổng: " + soLuong(d) + " cái",
      d.so_cat_thuc_te && "Đã cắt: " + d.so_cat_thuc_te + " cái",
      laNgay(d.ngay_giao) && "Ngày giao: " + ngayVN(d.ngay_giao) + (d.ngay_giao_tu ? " (" + d.ngay_giao_tu + ")" : ""),
      d.bo_sung_ma_don && "Bổ sung cho đơn: " + d.bo_sung_ma_don,
      d.loai_don && "Loại đơn: " + (d.loai_don === "khach_dua_vai" ? "khách đưa vải" : "VAN-SILK mua vải"),
      d.gia_ban && (d.gia_ban_tu && !nguoi.xemBan ? "Giá bán: theo đơn cũ " + d.gia_ban_tu : "Giá bán: " + tien(d.gia_ban)) + ({ chua_gom: " (chưa VAT)", da_gom: " (đã gồm VAT)" }[d.vat] || "") + (d.gia_ban_tu && nguoi.xemBan ? " (theo đơn cũ " + d.gia_ban_tu + ")" : ""),
      (d.coc_phan_tram || d.coc_tien) && "Khách cọc: " + [d.coc_phan_tram && d.coc_phan_tram + "%", d.coc_tien && tien(d.coc_tien)].filter(Boolean).join(" · "),
      d.gia_san_xuat && !(d.gia_san_xuat_tu && !nguoi.xemSX) && "Giá sản xuất: " + tien(d.gia_san_xuat) + (d.gia_san_xuat_tu ? " (theo đơn cũ " + d.gia_san_xuat_tu + ")" : ""),
      d.gia_cong && "Công may: " + tien(d.gia_cong) + "/cái" + (d.gia_cong_tu ? " (theo " + d.gia_cong_tu + ")" : ""),
      !d.gia_cong && (d.gia_muc || []).length && "Công may: mã này có nhiều mức, kế toán chọn ở trang Tiền gia công: " + kMuc(d.gia_muc),
      d.ve_tinh && !(d.giao || []).length && "Vệ tinh: " + d.ve_tinh,
      ...(d.giao || []).map((g) => "Giao may: " + g.ve_tinh + " · " + g.so_luong + " cái" + (g.gia_cong ? " · công " + tien(g.gia_cong) : "") + (laNgay(g.ngay_giao) ? " · giao " + ngayVN(g.ngay_giao) : "") + (laNgay(g.ngay_tra) ? " · hẹn trả " + ngayVN(g.ngay_tra) : "")),
      ...dongDinhMuc(d),
      d.ti_le_loi && "Tỉ lệ lỗi cho phép: " + d.ti_le_loi + "%",
      d.doi_vai && "⚠ Chất liệu khác đơn cũ (" + d.doi_vai + "), xem lại giá bán và định mức.",
      d.tieu_chuan && "Tiêu chuẩn: " + d.tieu_chuan,
      d.luu_y && "Lưu ý: " + d.luu_y,
      thieu.length && "⚠ Còn thiếu: " + thieu.join(", "),
      cong && "⚠ Cộng màu × size ra " + cong + " cái, khác tổng " + d.tong_so_luong + " cái.",
      ...d.cho_chua_chac.map((x) => "⚠ Xem lại: " + x),
      trung.length && "⚠ Mã hàng này đã có trên bảng: " + trung.map((t) => t.ma_don + " (" + (t.so_luong || "?") + " cái)").join(", ") + ".\n→ Phiếu này của đơn đã có: nhắn \"gộp" + (trung.length > 1 ? " " + trung[0].ma_don : "") + "\"" + (trung.length > 1 ? " (chọn đúng mã đơn)" : "") + ".\n→ Là đơn MỚI: nhắn \"đúng\".",
    ].filter(Boolean).join("\n"));
  }
  if (daGhi) return khoi.join("\n\n");
  if (ds.every(lenThang)) return "Bot đọc được:\n\n" + khoi.join("\n\n") + "\n\nCHƯA lên đơn vì còn dòng ⚠. Nhắn một tin trả lời các dòng đó là bot lên đơn luôn.\nMọi thứ đã đúng thì nhắn \"" + (ds[0].bo_sung_ma_don ? "gộp" : "đúng") + "\". Bỏ thì nhắn \"huỷ\".";
  return "Bot đọc được:\n\n" + khoi.join("\n\n") + "\n\nNhắn \"đúng\" để ghi vào bảng đơn.\nSai hoặc thiếu thì nhắn chỗ cần sửa (VD: tổng 120 cái, giao 15/1).\nNhắn \"huỷ\" để bỏ.";
}

async function xuLyDoc(nguoi, anhIds, anh, chuGui) {
  const { zaloId, chatId, ma } = nguoi;
  let nhap = await layNhap(zaloId);
  let cu = nhap ? JSON.parse(nhap.noi_dung) : null;
  let kq;
  try {
    // Phiếu đầu vào của đơn khác thì đứng riêng, không trộn với đơn đang chờ dở. Đơn cũ vẫn chờ phía sau.
    if (cu && anh.length) {
      const rieng = await docDon({ anh, chuGui, nhap: null, homNay: homNay() });
      if (rieng.loai === "so_cat" && rieng.don.length) {
        const cungMa = (la) => cu.some((c) => !!c.la_so_cat === la && rieng.don.some((d) => gonMa(c.ma_hang) && gonMa(c.ma_hang) === gonMa(d.ma_hang)));
        if (cungMa(true)) { kq = rieng; cu = null; } // chụp lại rõ hơn → thay bản sổ cắt đang chờ
        else if (!cungMa(false)) { kq = rieng; nhap = null; cu = null; }
      }
      const cungDon = (d) => cu.some((c) => c.phieu_dau_vao && gonMa(c.ma_hang) === gonMa(d.ma_hang) && (c.bo_sung_ma_don || "") === d.bo_sung_ma_don);
      if (rieng.loai === "don_hang" && rieng.don.length && rieng.don.every((d) => d.phieu_dau_vao && !cungDon(d))) { kq = rieng; nhap = null; cu = null; }
    }
    if (!kq) kq = await docDon({ anh, chuGui, nhap: cu, homNay: homNay() });
  } catch (err) {
    if (anhIds.length) await patch("zalo_tin?id=in.(" + anhIds.join(",") + ")", { loai: "image" }); // trả ảnh lại để "đọc lại" được
    throw err;
  }
  const laCat = kq.don.length > 0 && (kq.loai === "so_cat" || (cu && cu.every((d) => d.la_so_cat) && kq.don.every((d) => catThat(d).length)));
  if (nguoi.chiCat && !laCat) return traLoi(chatId, "Ghế " + ma + " gửi bot được SỔ CẮT. Bot chưa thấy sổ cắt trong tin này: chụp thẳng, đủ mã hàng, màu, size, số lớp giúp bot.");
  if (laCat) kq.don.forEach((d) => { d.la_so_cat = true; });
  if (!laCat && (kq.loai !== "don_hang" || !kq.don.length)) {
    const con = cu ? "\nĐơn đang chờ vẫn còn: nhắn \"đúng\" để ghi hoặc \"huỷ\" để bỏ." : "";
    if (kq.loai === "phieu_khac") return traLoi(chatId, "Bot nhận ra đây là " + (kq.ten_loai || "phiếu khác") + " và đã lưu lại. Hiện bot mới ghi sổ được ĐƠN HÀNG, loại phiếu này chưa tự ghi." + con);
    return traLoi(chatId, "Bot chưa thấy đơn hàng trong tin này. Gửi ảnh phiếu triển khai / thẻ đơn chụp thẳng, đủ 4 góc, hoặc gõ: mã hàng, khách, số lượng (VD: TPDAM200 Tiên Phạm đỏ 73 20S20M20L)." + con);
  }
  // Gõ đơn mới trong lúc có đơn khác chờ dở: đơn mới đứng riêng, đơn cũ vẫn chờ.
  if (cu && !anh.length && !laCat) {
    const moi = kq.don.filter((d) => d.dat_lai && gonMa(d.ma_hang) && !cu.some((c) => gonMa(c.ma_hang) === gonMa(d.ma_hang)));
    if (moi.length) { kq.don = moi; nhap = null; cu = null; }
  }
  if (cu && cu.some((d) => d.dat_lai)) kq.don.forEach((d) => { d.dat_lai = true; });
  if (cu && cu.some((d) => d.phieu_dau_vao)) kq.don.forEach((d) => { d.phieu_dau_vao = true; });
  // Câu nhắn không mã hàng, không số lượng thì không phải đơn: đừng để nó thành đơn trống.
  if (!laCat) {
    kq.don = kq.don.filter((d) => d.ma_hang || d.ten_sp || soLuong(d) || d.bo_sung_ma_don || d.phieu_dau_vao);
    if (!kq.don.length) return traLoi(chatId, "Bot chưa rõ tin này của đơn nào nên chưa ghi. Nhắn kèm mã đơn hoặc mã hàng giúp bot.");
  }
  const noi_dung = JSON.stringify(kq.don);
  if (nhap) {
    const r = await patch("zalo_tin?id=eq." + nhap.id + "&loai=eq.don_nhap", { noi_dung, tao_luc: new Date().toISOString() });
    if (!r.length) return traLoi(chatId, "Đơn trước vừa được ghi hoặc huỷ nên phần bổ sung này chưa ghi vào đâu. Gửi lại giúp bot nhé.");
  } else {
    await db("zalo_tin", { method: "POST", body: { zalo_id: zaloId, ma_nv: ma, loai: "don_nhap", noi_dung } });
  }
  if (laCat) { const moi = await layNhap(zaloId); return moi && catDon(nguoi, moi, null, false); }
  if (await lenLuonDuoc(kq.don)) {
    const moi = await layNhap(zaloId);
    if (moi) return kq.don[0].bo_sung_ma_don ? gopDon(nguoi, moi, null) : ghiDon(nguoi, moi);
  }
  await traLoi(chatId, await tomTat(kq.don, false, nguoi));
}

// Sổ cắt: tìm đúng đơn rồi trừ kho luôn. Chỉ dừng lại hỏi khi không rõ đơn nào, chữ mờ, hoặc số vô lý.
async function catDon(nguoi, nhap, maChon, ep) {
  const { chatId, ma } = nguoi, ds = JSON.parse(nhap.noi_dung), xong = [], con = [];
  if (maChon && ds.length > 1) return traLoi(chatId, "Đang có " + ds.length + " mã hàng chờ trong sổ cắt. Gửi riêng từng mã giúp bot, kèm chữ mã đơn.");
  const giu = await patch("zalo_tin?id=eq." + nhap.id + "&loai=eq.don_nhap", { loai: "don_dang_ghi" });
  if (!giu.length) return;
  let i = 0;
  try {
    for (; i < ds.length; i++) {
      const d = ds[i], maGhi = maChon || (d.bo_sung_ma_don || "").toUpperCase().replace(/\s/g, ""), dau = "SỔ CẮT " + (d.ma_hang || "chưa rõ mã") + ": ";
      const dung = (t) => { con.push(d); xong.push("⚠ CHƯA TRỪ KHO · " + dau + t); };
      if (!catThat(d).length) { dung("chưa đọc được số cái cắt vải chính. Chụp lại rõ hơn, hoặc nhắn VD: " + (d.ma_hang || "TPDAM200") + " đỏ 73 cắt 40 cái, nâu 42 cắt 25 cái."); continue; }
      const t = maGhi ? await db("don_hang?select=" + COT_DON + "&hoan_tat=eq.false&ma_don=eq." + e(maGhi)) : await donTrung(d);
      if (!t.length) { dung("không thấy đơn " + (maGhi || "nào có mã này") + " đang chạy trên bảng. Nhắn mã đơn, VD: gộp DH261224-01"); continue; }
      if (t.length > 1) { dung("đang có " + t.map((x) => x.ma_don + " (" + x.ten_khach + ", " + (x.so_luong || "?") + " cái)").join("; ") + ".\nNhắn rõ đơn nào, VD: gộp " + t[0].ma_don); continue; }
      if (d.ma_hang && !gonMa(t[0].san_pham).includes(gonMa(d.ma_hang))) { dung("sổ ghi mã " + d.ma_hang + " nhưng đơn " + t[0].ma_don + " là " + t[0].san_pham + ". Nhắn lại mã đơn đúng: gộp DH…"); continue; }
      if (maGhi) d.bo_sung_ma_don = maGhi;
      if (d.cho_chua_chac.length && !ep) { dung("đọc được " + tongCai(catThat(d)) + " cái (" + catThat(d).map((c) => c.mau + " " + c.so_cai).join(", ") + ") nhưng chưa chắc:\n- " + d.cho_chua_chac.join("\n- ") + "\nSai thì nhắn số đúng, đúng rồi thì nhắn \"đúng\"."); continue; }
      const k = await truKho(t[0], d, ma, homNay(), ep);
      if (k.giu) dung(k.giu.join("; ") + ".\nSai thì nhắn số đúng, đúng thật thì nhắn \"đúng\" là bot trừ.");
      else xong.push(k.text);
    }
  } catch (err) {
    await patch("zalo_tin?id=eq." + nhap.id, { loai: "don_nhap", noi_dung: JSON.stringify([...con, ...ds.slice(i)]) });
    if (xong.length) await traLoi(chatId, xong.join("\n\n"));
    throw err;
  }
  await patch("zalo_tin?id=eq." + nhap.id, con.length ? { loai: "don_nhap", noi_dung: JSON.stringify(con) } : { loai: "cat_da_ghi", noi_dung: JSON.stringify(ds) });
  await traLoi(chatId, xong.join("\n\n"));
}

// Phiếu có kèm sổ cắt, hoặc vừa bổ sung định mức cho đơn đã có sổ cắt chờ → trừ kho luôn.
// Đơn lúc này đã ghi xong nên lỗi ở đây chỉ báo, không ném ra kẻo đơn bị ghi hai lần.
async function truKhoKem(x, d, ma) {
  if (!catThat(d).length && !(d.dinh_muc || []).length) return "";
  try {
    const k = await truKho(x, d, ma, homNay(), false);
    return k.giu ? "\n⚠ Chưa trừ kho: " + k.giu.join("; ") + ". Kiểm lại rồi gửi riêng ảnh sổ cắt." : k.text ? "\n\n" + k.text : "";
  } catch (err) { console.error("TRU KHO LOI", err.message); return "\n⚠ Chưa trừ được kho, gửi lại riêng ảnh sổ cắt giúp bot."; }
}

// Lên đơn xong thì soạn luôn hợp đồng nháp. Đơn đã ghi rồi nên lỗi ở đây chỉ báo, không ném ra.
const LOAI_HD = { mua_ban: "sản xuất và cung ứng", gia_cong: "gia công" };
const baoHD = (k) => k.can ? "Chưa soạn hợp đồng: " + k.can
  : "Hợp đồng " + (k.hd.trang_thai === "nhap" ? "nháp " : "") + k.hd.so_hd + " (" + LOAI_HD[k.hd.loai] + ")" + (k.co_san ? " đã có từ trước." : " đã soạn.") + (thieuHD(k.hd.thong_tin).length ? " Còn trống: " + thieuHD(k.hd.thong_tin).join(", ") + "." : "");
async function soanKem(donId, ma, canGia) {
  try { const k = await soan({ don_id: donId, ma }); return k.co_san || (k.can && !canGia) ? "" : "\n" + baoHD(k); }
  catch (err) { console.error("SOAN HD LOI", err.message); return "\n⚠ Chưa soạn được hợp đồng, nhắn lại sau: hợp đồng DH…"; }
}

// "hợp đồng DH… [gia công | mua vải]"
async function lamHopDong(nguoi, maDon, loai) {
  const [x] = await db("don_hang?select=id&ma_don=eq." + e(maDon));
  if (!x) return "Không thấy đơn " + maDon + " trên bảng.";
  const k = await soan({ don_id: x.id, loai, ma: nguoi.ma });
  if (k.can) return k.can + (/Chưa rõ loại/.test(k.can) ? "\nNhắn: hợp đồng " + maDon + " mua vải, hoặc: hợp đồng " + maDon + " gia công" : /giá bán/.test(k.can) ? "\nNhắn giá bán vào phiếu bổ sung, hoặc HCNS điền giá ở trang Hợp đồng." : "");
  return baoHD(k) + "\nXem và tải ở trang Hợp đồng.";
}

// "duyệt hợp đồng DH…": chỉ Giám đốc (quyền Quản trị)
async function duyetHopDong(maDon, ghe) {
  if (ghe.vai_tro !== "admin") return "Chỉ Giám đốc đồng ý hợp đồng được.";
  const [hd] = await db("hop_dong?select=id,so_hd,trang_thai,thong_tin&ma_don=eq." + e(maDon) + "&order=tao_luc.desc&limit=1");
  if (!hd) return "Đơn " + maDon + " chưa có hợp đồng. Nhắn: hợp đồng " + maDon;
  if (hd.trang_thai !== "nhap") return "Hợp đồng " + hd.so_hd + " đã được đồng ý rồi.";
  const t = thieuHD(hd.thong_tin);
  if (t.length) return "Hợp đồng " + hd.so_hd + " còn trống: " + t.join(", ") + ". HCNS điền đủ ở trang Hợp đồng rồi Sếp duyệt lại.";
  await patch("hop_dong?id=eq." + hd.id + "&trang_thai=eq.nhap", { trang_thai: "da_duyet", duyet_boi: ghe.id });
  return "Đã đồng ý hợp đồng " + hd.so_hd + ". Sale tải ở trang Hợp đồng để gửi khách ký.";
}

async function maDonMoi() {
  const dau = "DH" + homNay().slice(2).replace(/-/g, "") + "-";
  const r = await db("don_hang?select=ma_don&ma_don=like." + e(dau + "*"));
  const lon = r.reduce((m, x) => { const t = x.ma_don.slice(dau.length); return /^\d{1,3}$/.test(t) ? Math.max(m, +t) : m; }, 0);
  return dau + String(lon + 1).padStart(2, "0");
}

// Giá, định mức, tiêu chuẩn nằm ở don_phieu (chỉ Quản lý xem), không nằm trên bảng đơn ai cũng thấy.
// Phiếu gửi thêm chỉ ghi phần nó có, không xoá phần đã lưu trước. Trả về câu báo nếu không lưu được.
async function luuPhieu(donId, d, ma) {
  const row = { don_id: donId, nguon: "Bot Zalo · " + ma, sua_luc: new Date().toISOString() };
  if (d.gia_ban) row.gia_ban = d.gia_ban;
  if (d.gia_san_xuat) row.gia_san_xuat = d.gia_san_xuat;
  if (d.so_cat_thuc_te) row.so_cat = Math.round(d.so_cat_thuc_te);
  if (d.chi_tiet.length) row.chi_tiet = d.chi_tiet;
  if (Array.isArray(d.dinh_muc) && d.dinh_muc.length) row.dinh_muc = d.dinh_muc;
  if (d.tieu_chuan) row.tieu_chuan = d.tieu_chuan;
  const tt = Array.isArray(d.dinh_muc) && d.dinh_muc.length && !d.dinh_muc_tu ? { dm_goc: true } : {};
  for (const k of ["loai_don", "vat", "coc_phan_tram", "coc_tien", "ti_le_loi"]) if (d[k]) tt[k] = d[k];
  for (const k of ["sdt", "ma_so_thue", "dia_chi"]) if (d.khach_moi && d.khach_moi[k]) tt[k] = d.khach_moi[k];
  if (Object.keys(tt).length) {
    const [cu] = await db("don_phieu?select=thong_tin&don_id=eq." + donId).catch(() => []);
    row.thong_tin = Object.assign({}, cu && cu.thong_tin, tt);
  }
  try { await db("don_phieu?on_conflict=don_id", { method: "POST", body: row, headers: { Prefer: "resolution=merge-duplicates" } }); return ""; }
  catch (err) { console.error("LUU PHIEU LOI", err.message); return " (chưa lưu được giá và định mức, báo người quản lý)"; }
}

// Mục 5 của phiếu: có đủ vệ tinh, số cái, tiền công, ngày giao đi thì ghi sổ giao may. Thiếu thì báo, không đoán.
async function luuGiao(donId, d, ma, gioiHan) {
  const ds = d.giao || [], bao = [];
  if (!ds.length) return bao;
  const vt = await db("ve_tinh?select=id,ma,ten,ghi_chu&dang_lam=eq.true");
  const daCo = await db("giao_may?select=ve_tinh_id,so_luong_giao&don_id=eq." + donId);
  const gon = (s) => boDau(s).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  let tong = daCo.reduce((t, x) => t + x.so_luong_giao, 0);
  for (const g of ds) {
    const m = gon(g.ve_tinh).match(/\bxm ?(\d+)\b/), ten = gon(g.ve_tinh).replace(/\bxm ?\d+\b/, "").trim();
    const khop = m ? vt.filter((v) => gon(v.ma) === "xm" + m[1]) : ten ? vt.filter((v) => (" " + gon(v.ten) + " " + gon(v.ghi_chu) + " ").includes(" " + ten + " ")) : [];
    const nhan = "Giao " + (g.ve_tinh || "vệ tinh ?") + ": ", sl = Math.round(g.so_luong), tuPhieu = g.gia_cong || (!d.gia_cong_tu && d.gia_cong) || 0;
    if (khop.length !== 1) { bao.push("⚠ " + nhan + (khop.length ? "có nhiều vệ tinh trùng tên, ghi rõ mã XM" : "không có trong danh sách vệ tinh") + ", chưa ghi sổ giao."); continue; }
    const thieu = [!(sl > 0) && "số cái", !laNgay(g.ngay_giao) && "ngày giao đi"].filter(Boolean);
    if (thieu.length) { bao.push("⚠ " + nhan + "thiếu " + thieu.join(", ") + ", chưa ghi sổ giao."); continue; }
    if (daCo.some((x) => x.ve_tinh_id === khop[0].id && x.so_luong_giao === sl)) { bao.push(nhan + "đã có trong sổ từ trước, không ghi thêm."); continue; }
    if (gioiHan && tong + sl > gioiHan) { bao.push("⚠ " + nhan + "tổng giao " + (tong + sl) + " cái nhiều hơn " + gioiHan + " cái của đơn, chưa ghi sổ giao."); continue; }
    const tra = tuPhieu ? null : await traGia(d, khop[0].ma), gia = Math.round(tuPhieu || tra.gia || d.gia_cong || 0);
    try {
      await db("giao_may", { method: "POST", body: { don_id: donId, ve_tinh_id: khop[0].id, so_luong_giao: sl, don_gia: gia, ngay_giao: g.ngay_giao, han_tra: laNgay(g.ngay_tra) ? g.ngay_tra : null, ghi_chu: "Bot Zalo · " + ma } });
      tong += sl; d.da_giao = true;
      bao.push("Đã ghi giao " + khop[0].ma + " " + khop[0].ten + " " + sl + " cái" + (gia ? " × " + tien(gia) + "." : ", chưa có giá công" + (tra.muc.length ? " (bảng giá có: " + kMuc(tra.muc) + ")" : "") + ", kế toán điền ở trang Tiền gia công."));
    } catch (err) { console.error("LUU GIAO LOI", err.message); bao.push("⚠ " + nhan + "lỗi khi ghi sổ giao, báo người quản lý."); }
  }
  return bao;
}

// Chặng trên bảng theo mục 4: đủ 3 khoá → Lên đơn SX, đã cắt → Đã cắt, đã giao vệ tinh → Đang may.
function changTheoPhieu(d, x = {}) {
  if (!((d.khoa_ky_thuat || x.khoa_ky_thuat) && (d.khoa_vai || x.khoa_vai) && (d.khoa_rap || x.khoa_rap))) return 1;
  return d.da_giao ? 7 : d.so_cat_thuc_te ? 6 : 5;
}

async function gopDon(nguoi, nhap, maChon) {
  const { chatId, ma } = nguoi;
  const ds = JSON.parse(nhap.noi_dung);
  if (ds.length && ds.every((d) => d.la_so_cat)) return catDon(nguoi, nhap, maChon, false);
  if (maChon && ds.length > 1) return traLoi(chatId, "Đang có " + ds.length + " đơn chờ nên không gộp chung vào một mã được. Nhắn \"gộp\" để từng phiếu vào đúng đơn của nó.");
  const cap = [];
  for (const d of ds) {
    const maGhi = maChon || (d.bo_sung_ma_don || "").toUpperCase().replace(/\s/g, "");
    const t = maGhi && d.phieu_dau_vao ? await db("don_hang?select=" + COT_DON + "&hoan_tat=eq.false&ma_don=eq." + e(maGhi)) : await donTrung(d);
    if (!t.length && maGhi && d.phieu_dau_vao) return traLoi(chatId, "Không thấy đơn " + maGhi + " đang chạy trên bảng. Nhắn lại mã đơn đúng, VD: gộp DH261224-01");
    const chon = maGhi ? t.filter((x) => x.ma_don === maGhi) : t;
    if (chon.length === 1 && d.ma_hang && !gonMa(chon[0].san_pham).includes(gonMa(d.ma_hang))) return traLoi(chatId, "Phiếu ghi mã hàng " + d.ma_hang + " nhưng đơn " + chon[0].ma_don + " là " + chon[0].san_pham + ". Kiểm lại mã đơn rồi nhắn: gộp DH…");
    if (chon.length !== 1) return traLoi(chatId, !t.length ? "Không thấy đơn " + (d.ma_hang || "này") + " trên bảng để gộp. Nhắn \"đúng\" để tạo đơn mới."
      : "Mã " + d.ma_hang + " đang có: " + t.map((x) => x.ma_don + " (" + x.ten_khach + ", " + (x.so_luong || "?") + " cái)").join("; ") + ".\nNhắn rõ mã đơn, VD: gộp " + t[0].ma_don);
    cap.push([d, chon[0]]);
  }
  if (new Set(cap.map(([, x]) => x.id)).size !== cap.length) return traLoi(chatId, "Hai phiếu đang chờ cùng trỏ về một đơn. Nhắn \"huỷ\" rồi gửi lại từng phiếu giúp bot.");
  const giu = await patch("zalo_tin?id=eq." + nhap.id + "&loai=eq.don_nhap", { loai: "don_dang_ghi" });
  if (!giu.length) return;
  const xong = [];
  try {
    for (const [goc, x] of cap) {
      const d = await dienTheoMa(goc, x);
      const them = {}, sl = soLuong(d), lech = [];
      if (!x.so_luong && sl) them.so_luong = sl;
      if (!x.han_giao && laNgay(d.ngay_giao)) them.han_giao = d.ngay_giao;
      if (!x.don_gia_gia_cong && d.gia_cong) them.don_gia_gia_cong = Math.round(d.gia_cong);
      if (x.so_luong && sl && x.so_luong !== sl) lech.push("số lượng: bảng " + x.so_luong + ", phiếu " + sl);
      if (x.han_giao && laNgay(d.ngay_giao) && x.han_giao !== d.ngay_giao) lech.push("ngày giao: bảng " + ngayVN(x.han_giao) + ", phiếu " + ngayVN(d.ngay_giao));
      if (x.don_gia_gia_cong && d.gia_cong && x.don_gia_gia_cong !== Math.round(d.gia_cong)) lech.push("công may: bảng " + tien(x.don_gia_gia_cong) + ", phiếu " + tien(d.gia_cong));
      const ghi = [d.luu_y && "Lưu ý: " + d.luu_y, d.so_cat_thuc_te && "Đã cắt: " + d.so_cat_thuc_te + " cái"].filter(Boolean).filter((g) => !String(x.ghi_chu || "").includes(g));
      if (ghi.length) them.ghi_chu = [x.ghi_chu, ...ghi].filter(Boolean).join("\n");
      const giao = await luuGiao(x.id, d, ma, d.so_cat_thuc_te || x.so_luong || sl);
      for (const k of ["khoa_ky_thuat", "khoa_vai", "khoa_rap"]) if (d[k] && !x[k]) them[k] = true;
      const chang = changTheoPhieu(d, x);
      if (chang > x.chang) them.chang = chang;
      if (Object.keys(them).length) await patch("don_hang?id=eq." + x.id, them);
      const loiPhieu = await luuPhieu(x.id, d, ma) + giao.map((g) => "\n" + g).join("") + await truKhoKem(x, d, ma) + await soanKem(x.id, ma, false);
      goc.ma_don = x.ma_don;
      xong.push(x.ma_don + " · " + x.ten_khach + loiPhieu + (lech.length ? "\n⚠ Lệch, bot GIỮ số trên bảng: " + lech.join("; ") : ""));
    }
  } catch (err) {
    await patch("zalo_tin?id=eq." + nhap.id, { loai: "don_nhap", noi_dung: JSON.stringify(ds.filter((d) => !d.ma_don)) });
    if (xong.length) await traLoi(chatId, "Đã bổ sung: " + xong.join("\n"));
    throw err;
  }
  await patch("zalo_tin?id=eq." + nhap.id, { loai: "don_da_ghi", noi_dung: JSON.stringify(ds) });
  await traLoi(chatId, "Đã bổ sung phiếu vào đơn có sẵn:\n" + xong.join("\n"));
}

async function ghiMotDon(d, ma) {
  const ghiChu = [
    ...gomMau(d), d.chat_lieu && "Chất liệu: " + d.chat_lieu, d.so_cat_thuc_te && "Đã cắt: " + d.so_cat_thuc_te + " cái",
    d.ve_tinh && "Vệ tinh: " + d.ve_tinh, d.luu_y && "Lưu ý: " + d.luu_y, "Bot Zalo ghi · " + ma,
  ].filter(Boolean).join("\n");
  const row = {
    ten_khach: d.ten_khach, san_pham: [d.ma_hang, d.ten_sp].filter(Boolean).join(" · ") || null, so_luong: soLuong(d), chang: Math.max(5, changTheoPhieu(d)), // đơn gửi qua bot là đơn sản xuất, mẫu đã xong (Sếp dặn 25/12)
    khoa_ky_thuat: !!d.khoa_ky_thuat, khoa_vai: !!d.khoa_vai, khoa_rap: !!d.khoa_rap,
    han_giao: laNgay(d.ngay_giao) ? d.ngay_giao : null, don_gia_gia_cong: d.gia_cong ? Math.round(d.gia_cong) : null, ghi_chu: ghiChu,
  };
  for (let lan = 0; ; lan++) {
    row.ma_don = await maDonMoi();
    try { const [moi] = await db("don_hang?select=id", { method: "POST", body: row, headers: { Prefer: "return=representation" } }); return { ...row, id: moi.id }; }
    catch (err) { if (lan >= 3 || !/duplicate key/.test(err.message)) throw err; }
  }
}

async function ghiDon(nguoi, nhap) {
  const { chatId, ma } = nguoi;
  const ds = JSON.parse(nhap.noi_dung);
  if (ds.length && ds.every((d) => d.la_so_cat)) return catDon(nguoi, nhap, null, true);
  if (ds.some((d) => !d.ten_khach)) return traLoi(chatId, "Chưa ghi được vì thiếu TÊN KHÁCH. Nhắn tên khách (VD: khách Tiên Phạm) rồi bot ghi.");
  for (const goc of ds.filter((d) => d.dat_lai)) {
    const d = await dienTheoMa(goc);
    if ((d.khach_nhieu || []).length) return traLoi(chatId, "Chưa ghi được vì chưa rõ khách nào: " + d.khach_nhieu.join(" / ") + ". Nhắn đủ tên khách giúp bot.");
  }
  if (ds.some((d) => !d.ma_hang && !d.ten_sp)) return traLoi(chatId, "Chưa ghi được vì thiếu MÃ HÀNG. Nhắn mã hàng (VD: TPDAM200) rồi bot ghi.");
  // Giữ chỗ trước để nhắn "đúng" hai lần không ra hai đơn.
  const giu = await patch("zalo_tin?id=eq." + nhap.id + "&loai=eq.don_nhap", { loai: "don_dang_ghi" });
  if (!giu.length) return;
  const xong = [];
  try {
    for (let i = 0; i < ds.length; i++) { const d = ds[i] = await dienTheoMa(ds[i]), m = await ghiMotDon(d, ma); d.ma_don = m.ma_don; const loiPhieu = await luuPhieu(m.id, d, ma) + (await luuGiao(m.id, d, ma, d.so_cat_thuc_te || soLuong(d))).map((g) => "\n" + g).join("") + await truKhoKem(m, d, ma) + (catThat(d).length ? "" : "\n" + await nhuCau(d).catch((err) => { console.error("NHU CAU LOI", err.message); return "⚠ Chưa tính được vật tư cần cho đơn này."; })) + await soanKem(m.id, ma, true);
      if (changTheoPhieu(d) === 7) await patch("don_hang?id=eq." + m.id, { chang: 7 });
      xong.push(m.ma_don + " · " + [d.ma_hang, d.ten_khach].filter(Boolean).join(" · ") + loiPhieu); }
  } catch (err) {
    const con = ds.filter((d) => !d.ma_don);
    await patch("zalo_tin?id=eq." + nhap.id, { loai: "don_nhap", noi_dung: JSON.stringify(con) });
    if (xong.length) await traLoi(chatId, "Đã ghi: " + xong.join("; ") + ". Còn " + con.length + " đơn chưa ghi được.");
    throw err;
  }
  await patch("zalo_tin?id=eq." + nhap.id, { loai: "don_da_ghi", noi_dung: JSON.stringify(ds) });
  const tuDong = ds.every(lenThang);
  await traLoi(chatId, "ĐÃ LÊN ĐƠN:\n" + xong.join("\n") + (tuDong ? "\n\n" + await tomTat(ds, true, nguoi) : "") + "\n\nXem ở trang Bảng đơn hàng. Lên nhầm thì nhắn: huỷ " + ds[0].ma_don);
}

// "huỷ DH…": chỉ gỡ đơn do chính người này lên qua bot trong 24 giờ và chưa có QC. Bản đọc vẫn còn trong nhật ký bot.
async function huyDon(nguoi, maDon) {
  const { chatId, zaloId } = nguoi;
  const log = await db("zalo_tin?select=noi_dung&loai=eq.don_da_ghi&zalo_id=eq." + e(zaloId) + "&tao_luc=gte." + e(truoc(24 * 60)));
  const [x] = await db("don_hang?select=id,ma_don,ten_khach,san_pham,ghi_chu,tao_luc&ma_don=eq." + e(maDon));
  if (!x) return traLoi(chatId, "Không thấy đơn " + maDon + " trên bảng.");
  const cuaBot = String(x.ghi_chu || "").includes("Bot Zalo ghi · " + nguoi.ma) && x.tao_luc >= truoc(24 * 60) && log.some((l) => l.noi_dung.includes('"' + maDon + '"'));
  if (!cuaBot) return traLoi(chatId, "Đơn " + maDon + " không phải đơn bạn vừa lên qua bot trong 24 giờ nên bot không tự huỷ. Báo Quản lý xử lý trên bảng đơn.");
  const giao = await db("giao_may?select=so_luong_tra,da_thanh_toan&don_id=eq." + x.id);
  if (giao.some((g) => g.so_luong_tra > 0 || g.da_thanh_toan)) return traLoi(chatId, "Đơn " + maDon + " đã có QC hoặc đã trả tiền công nên không huỷ được.");
  const px = await phieuXuat(x.id);
  if (px.length) return traLoi(chatId, "Đơn " + maDon + " đã trừ kho (" + px.map((p) => p.so_phieu).join(", ") + "). Nhắn \"huỷ " + px[0].so_phieu + "\" trước để kho cộng lại, rồi huỷ đơn.");
  await db("hop_dong?don_id=eq." + x.id + "&trang_thai=eq.nhap", { method: "DELETE" }); // bản nháp vừa soạn theo đơn này
  await db("don_hang?id=eq." + x.id, { method: "DELETE" });
  await traLoi(chatId, "Đã huỷ đơn " + maDon + " · " + [x.san_pham, x.ten_khach].filter(Boolean).join(" · ") + ". Gửi lại phiếu đúng để lên đơn mới.");
}

async function xuLy(body) {
  const ev = body.result || body;
  const msg = ev.message || {};
  const loai = ev.event_name || "";
  const zaloId = String((msg.from && msg.from.id) || "");
  const chatId = (msg.chat && msg.chat.id) || zaloId;
  const tenZalo = (msg.from && (msg.from.display_name || msg.from.name)) || "";
  const text = String(msg.text || msg.caption || "").trim();
  const coAnh = loai.includes("image") || !!msg.photo_url;
  if (!zaloId) return;

  try {
    const lk = await db("zalo_lien_ket?select=ma_nv&zalo_id=eq." + e(zaloId));
    const ma = lk.length ? lk[0].ma_nv : null;
    if (coAnh && msg.photo_url) { // Zalo gửi lại cùng một ảnh thì bỏ qua
      const cu = await db("zalo_tin?select=id&zalo_id=eq." + e(zaloId) + "&anh_url=eq." + e(msg.photo_url) + "&tao_luc=gte." + e(truoc(10)) + "&limit=1");
      if (cu.length) return;
    }
    const [tin] = await db("zalo_tin", { method: "POST", headers: { Prefer: "return=representation" }, body: {
      zalo_id: zaloId, ma_nv: ma, loai: coAnh ? "image" : (text ? "text" : "khac"),
      noi_dung: text || (coAnh ? null : JSON.stringify(ev).slice(0, 1500)), anh_url: msg.photo_url || null } });

    const goc = boDau(text).toLowerCase().trim();
    const m = goc.match(/^(?:dang\s*k[yi]|dk)\s*:?\s+([a-z0-9_.-]+)/);
    if (m) return await traLoi(chatId, await dangKy(zaloId, tenZalo, m[1].toUpperCase()));
    if (!ma) return await traLoi(chatId, "Chào " + (tenZalo || "bạn") + "! Bạn chưa đăng ký với Bot VANSILK nên bot chưa đọc phiếu được.\nNhắn: đăng ký <mã ghế của bạn>\nVí dụ: đăng ký QC02 · đăng ký CAT01\n(Mã ghế hỏi Sếp.)\nĐăng ký xong nhắn \"đọc lại\", bot sẽ đọc ảnh đã gửi.");

    const [ghe] = await db("nhan_vien?select=id,vai_tro,chuc_vu,trang_thai&ma_nv=eq." + e(ma));
    if (!ghe || ghe.trang_thai !== "dang_lam") return await traLoi(chatId, "Mã ghế " + ma + " đang tạm khoá. Báo Sếp mở lại.");
    if (!coAnh && text) { const bc = await traLoiBaoCao(goc.replace(/[.!?\s"]+$/g, "").replace(/^["\s]+/, ""), ghe); if (bc) return await traLoi(chatId, bc); }
    if (!coAnh && text) { const ph = await lenhPhieu(text, ghe, ma); if (ph) return await traLoi(chatId, ph); } // nhập, xuất, bàn giao thành phẩm
    const chiCat = !duocTaoDon(ghe) && duocGuiSoCat(ghe);
    if (!duocTaoDon(ghe) && !chiCat) return await traLoi(chatId, "Bot đã lưu tin của " + ma + ". Hiện bot mới ghi được ĐƠN HÀNG (Sếp, Quản lý, Sale, Điều phối gửi); phiếu của ghế bạn bot chưa tự ghi sổ.");

    const ql = ghe.vai_tro === "admin" || ghe.vai_tro === "quan_ly", nguoi = { zaloId, chatId, ma, chiCat, xemSX: ql, xemBan: ql || boDau(ghe.chuc_vu).toLowerCase().includes("sale") };
    const lenh = goc.replace(/[.!\s"]+$/g, "").replace(/^["\s]+/, "");
    if (!coAnh && /^(dung|dung roi|ok|oke|dong y|xac nhan)$/.test(lenh)) {
      const nhap = await layNhap(zaloId);
      return nhap ? await ghiDon(nguoi, nhap) : await traLoi(chatId, "Không có đơn nào đang chờ ghi. Gửi ảnh đơn vào đây nhé.");
    }
    const h = !coAnh && lenh.match(/^huy\s+(?:don\s+)?(dh[0-9-]+)$/);
    if (h) return await huyDon(nguoi, h[1].toUpperCase());
    const dhd = !coAnh && lenh.match(/^(?:duyet|dong y)\s+(?:hop dong|hd)\s+(dh[0-9-]+)$/);
    if (dhd) return await traLoi(chatId, await duyetHopDong(dhd[1].toUpperCase(), ghe));
    const hd = !coAnh && !chiCat && lenh.match(/^(?:lam |soan )?(?:hop dong|hd)\s+(dh[0-9-]+)(?:\s+(gia cong|khach dua vai|mua ban|mua vai))?$/);
    if (hd) return await traLoi(chatId, await lamHopDong(nguoi, hd[1].toUpperCase(), hd[2] ? (/gia cong|khach/.test(hd[2]) ? "gia_cong" : "mua_ban") : null));
    const hp = !coAnh && lenh.match(/^huy\s+(?:phieu\s+)?(px-[0-9]+-[0-9]+)$/);
    if (hp) return await traLoi(chatId, await huyPhieu(hp[1].toUpperCase(), ma, truoc(24 * 60)));
    const tt = !coAnh && text.normalize("NFC").trim().match(/^tr[ừu]\s+th[êe]m\s+(dh[0-9-]+)[\s:]+([\s\S]+)$/i);
    if (tt) return await traLoi(chatId, await truThem(tt[1].toUpperCase(), tt[2], ma, homNay()));
    const g = !coAnh && lenh.match(/^gop(?:\s+(?:vao\s+)?(?:don\s+)?(dh[0-9-]+))?$/);
    if (g) {
      const nhap = await layNhap(zaloId);
      return nhap ? await gopDon(nguoi, nhap, g[1] ? g[1].toUpperCase() : null) : await traLoi(chatId, "Không có phiếu nào đang chờ. Gửi ảnh phiếu vào đây nhé.");
    }
    if (!coAnh && /^(huy|huy don|bo|bo don)$/.test(lenh)) {
      const r = await patch("zalo_tin?loai=eq.don_nhap&zalo_id=eq." + e(zaloId), { loai: "don_huy" });
      return await traLoi(chatId, r.length ? "Đã bỏ đơn đang chờ, chưa ghi gì vào bảng." : "Không có đơn nào đang chờ.");
    }
    const docLai = !coAnh && /^doc lai$/.test(lenh);
    if (!coAnh && !text) return await traLoi(chatId, "Bot mới đọc được ẢNH và CHỮ, chưa đọc được file hay ghi âm. Chụp màn hình phiếu rồi gửi dạng ảnh giúp bot.");
    if (!coAnh && !docLai) return await xuLyDoc(nguoi, [], [], text);

    if (coAnh) {
      if (!msg.photo_url) return await traLoi(chatId, "Bot thấy có ảnh nhưng Zalo không gửi kèm đường dẫn ảnh. Gửi lại giúp bot nhé.");
      await cho(CHO_GOM_ANH);
      const moiHon = await db("zalo_tin?select=id&loai=eq.image&zalo_id=eq." + e(zaloId) + "&id=gt." + tin.id + "&limit=1");
      if (moiHon.length) return; // ảnh gửi sau cùng sẽ đọc cả loạt
    }
    // Nhận phần ảnh chưa đọc: mỗi ảnh chỉ một lượt xử lý giữ được.
    const anh = await patch("zalo_tin?loai=eq.image&anh_url=not.is.null&zalo_id=eq." + e(zaloId) + "&tao_luc=gte." + e(truoc(docLai ? 3 * 24 * 60 : 10)), { loai: "image_da_doc" });
    if (!anh.length) return docLai ? await traLoi(chatId, "Không còn ảnh nào chưa đọc trong 3 ngày qua. Gửi ảnh đơn vào đây nhé.") : undefined;
    anh.sort((a, b) => a.id - b.id);
    const doc = anh.slice(-10), bo = anh.slice(0, -10);
    if (bo.length) await patch("zalo_tin?id=in.(" + bo.map((a) => a.id).join(",") + ")", { loai: "image" });
    await traLoi(chatId, "Bot đang đọc " + doc.length + " ảnh, chờ khoảng 1 phút…");
    await xuLyDoc(nguoi, doc.map((a) => a.id), doc.map((a) => a.anh_url), doc.map((a, i) => a.noi_dung && "Ghi chú kèm ảnh số " + (i + 1) + ": " + a.noi_dung).filter(Boolean).join("\n"));
  } catch (err) {
    console.error("ZALO LOI", err.message);
    await db("zalo_tin", { method: "POST", body: { zalo_id: zaloId, loai: "loi", noi_dung: err.message.slice(0, 500) } }).catch(() => {});
    const m = err.message;
    await traLoi(chatId, /credit balance|billing/i.test(m) ? "Tài khoản AI đọc ảnh đã hết tiền, cần nạp thêm rồi nhắn \"đọc lại\"."
      : m.startsWith("ANH:") ? "Bot không mở được ảnh này. Gửi lại ảnh giúp bot nhé."
      : "Bot gặp lỗi khi xử lý tin này, chưa ghi gì thêm. Chờ ít phút rồi gửi lại (ảnh thì nhắn \"đọc lại\").");
  }
}

module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(200).send("Bot VANSILK webhook");
  if (req.headers["x-bot-api-secret-token"] !== webhookSecret()) return res.status(401).json({ ok: false });
  const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
  const viec = xuLy(body).catch((err) => console.error("ZALO LOI NGOAI", err.message));
  // Trả lời Zalo ngay, đọc ảnh chạy tiếp phía sau (nếu máy chủ hỗ trợ) để Zalo không gửi lại tin.
  const ctx = globalThis[Symbol.for("@vercel/request-context")];
  const c = ctx && ctx.get && ctx.get();
  if (c && c.waitUntil) c.waitUntil(viec); else await viec;
  res.status(200).json({ ok: true });
};
