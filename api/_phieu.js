// KHO THÀNH PHẨM + KHO THANH LÝ và 3 phiếu theo mẫu của Sếp. Bot Zalo và trang /kho-tp/ dùng chung file này.
// QC bàn giao → phiếu nhập "chờ nhận", chưa tính vào kho → Hành chính tổng hợp đếm: đủ thì vào kho, thiếu thì đứng ngoài (Sếp dặn 29/12/2026).
// Nhập: QC, Kho, Quản lý. Hàng đạt → kho thành phẩm; hàng không đạt, không sửa được → kho thanh lý.
// Xuất và bàn giao: Sale, Kho, Quản lý. Biên bản bàn giao luôn lấy số từ một phiếu xuất, không gõ lại.
const crypto = require("crypto");
const { db } = require("./_db"), { goi } = require("./_zalo");
const { maHang } = require("./_bang-gia");
const { bangTinh, bienBan, taLoi } = require("./_phieu-file");

const e = encodeURIComponent;
const boDau = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D");
const thuong = (s) => boDau(s).toLowerCase();
const gon = (s) => thuong(s).replace(/^\s*mau\s+/, "").replace(/[^a-z0-9]/g, "");
const cong = (ds) => ds.reduce((a, b) => a + b, 0);
const TEN_KHO = { thanh_pham: "thành phẩm", thanh_ly: "thanh lý" };
const LOAI = { NKTP: "nhap", XKTP: "xuat", BBTP: "ban_giao" }, TEN = { nhap: "PHIẾU NHẬP KHO", xuat: "PHIẾU XUẤT KHO", ban_giao: "BIÊN BẢN BÀN GIAO" };
const VAI = { lap_phieu: "Người lập phiếu", qc_giao: "Người giao hàng (QC)", thu_kho: "Thủ kho", nhan_hang: "Người nhận hàng (Sale)", giam_doc: "Giám đốc" };
const baoLoi = (s) => { throw new Error("KHO: " + s); };
const chuanSize = (s) => { const v = String(s || "").toUpperCase().replace(/\s/g, ""); return /^X{2,5}L$/.test(v) ? v.length - 1 + "XL" : v || "FREE"; };

const laHCNS = (g) => /hcns|hành chính|nhân sự/.test(String(g.chuc_vu || "").normalize("NFC").toLowerCase()) || /^HCNS/i.test(g.ma_nv || "");
// Cùng thứ tự với hàm ghe_toi() trong supabase/03
function quyen(g) {
  const cv = String(g.chuc_vu || "").normalize("NFC").toLowerCase(), co = (t) => cv.includes(t), n = { nhap: false, xuat: false, tai: false, ql: false, nhan: false };
  if (g.trang_thai !== "dang_lam") return n;
  if (g.vai_tro === "admin") return { nhap: true, xuat: true, tai: true, ql: true, nhan: true };
  if (co("kế toán")) return { ...n, tai: true };
  // Hành chính tổng hợp: đếm và xác nhận hàng QC bàn giao; không lập phiếu nhập, không xuất, kể cả khi vai trò là Quản lý
  if (laHCNS(g)) return { ...n, tai: true, nhan: true };
  if (g.vai_tro === "quan_ly") return { nhap: true, xuat: true, tai: true, ql: true, nhan: true };
  if (co("sale")) return { ...n, xuat: true, tai: true };
  if (co("may mẫu") || co("rập") || co("điều phối")) return n;
  if (co("qc")) return { ...n, nhap: true, tai: true };
  if (co("kho")) return { ...n, nhap: true, xuat: true, tai: true };
  return n;
}

// Số khách đặt, đã nhập, còn trong kho của một đơn theo màu × size (không có giá)
async function tinhHinh(ma) {
  const cot = "select=id,ma_don,ten_khach,san_pham,so_luong";
  const [don] = await db("don_hang?" + cot + "&" + (/^[0-9a-f-]{36}$/i.test(ma) ? "id" : "ma_don") + "=eq." + e(ma));
  if (!don) baoLoi("Không thấy đơn " + ma + " trên bảng.");
  const [[p], ton, qc] = await Promise.all([db("don_phieu?select=chi_tiet&don_id=eq." + don.id), db("ton_tp?select=*&don_id=eq." + don.id), db("giao_may?select=so_dat,qc_lan(chi_tiet)&don_id=eq." + don.id)]);
  const dat = ((p && p.chi_tiet) || []).filter((c) => c.so_luong > 0).map((c) => ({ mau: String(c.mau || "").trim(), size: chuanSize(c.size), so_luong: Math.round(c.so_luong) }));
  // Số QC ghi đạt theo màu × size; lần QC cũ chỉ có số tổng thì qcCt cộng lại sẽ ít hơn qcDat
  const qcCt = []; for (const c of qc.flatMap((x) => x.qc_lan || []).flatMap((l) => l.chi_tiet || [])) { const m = String(c.mau || "").trim(), z = chuanSize(c.size), cu = qcCt.find((x) => x.mau === m && x.size === z); if (cu) cu.so_luong += c.so_luong; else qcCt.push({ mau: m, size: z, so_luong: c.so_luong }); }
  return { don, dat, ton, qcCt, qcDat: cong(qc.map((x) => x.so_dat || 0)), mau: [...new Set([...dat, ...ton].map((x) => x.mau))] };
}
// QC ghi đủ theo màu × size thì chờ nhập = số QC đạt; chưa thì tạm lấy số khách đặt
const theoQC = (t) => t.qcDat > 0 && cong((t.qcCt || []).map((c) => c.so_luong)) === t.qcDat;
const conNhap = (t) => (theoQC(t) ? t.qcCt : t.dat).map((c) => ({ ...c, kho: "thanh_pham", so_luong: c.so_luong - cong(t.ton.filter((x) => x.kho === "thanh_pham" && gon(x.mau) === gon(c.mau) && x.size === c.size).map((x) => x.nhap + (x.cho || 0))) })).filter((c) => c.so_luong > 0);
const conXuat = (t, kho) => t.ton.filter((x) => x.kho === kho && x.ton > 0).map((x) => ({ mau: x.mau, size: x.size, kho, so_luong: x.ton }));

// Đọc "đen 5S 5M, vàng 42 5S 4M lỗi 1M". Có chỗ nào không hiểu thì hỏi lại, không đoán.
const RE_SL = /(\d+)\s*(?:cai|c|sp)?\s*(?:size\s*)?(5xl|4xl|3xl|2xl|xx+l|xxs|xs|xl|free|fs|s|m|l)(?![a-z0-9])|(?<![a-z0-9])(5xl|4xl|3xl|2xl|xx+l|xxs|xs|xl|free|s|m|l)\s*[:=]\s*(\d+)/g;
function docDong(chu, t, khoMacDinh = "thanh_pham") {
  const dong = []; let mau = null;
  for (const phan of chu.normalize("NFC").split(/[,;\n]+/)) {
    const g = thuong(phan); if (!g.trim()) continue;
    const cho = [...g.matchAll(RE_SL)]; if (!cho.length) baoLoi("Chưa hiểu chỗ \"" + phan.trim() + "\". Ghi kiểu: đen 5S 5M");
    const loi = g.search(/(?<![a-z])(loi|khong dat|thanh ly)(?![a-z])/), dau = Math.min(cho[0].index, loi < 0 ? 1e9 : loi);
    const ten = phan.slice(0, dau).replace(/^[\s\-•*]*(màu\s+)?/i, "").replace(/[\s:\-–]*(đạt)?[\s:\-–]*$/i, "").trim();
    let du = g.slice(dau); cho.forEach((c) => { du = du.replace(c[0], " "); });
    du = du.replace(/(?<![a-z])(loi|khong dat|thanh ly|dat|va|cai|hang)(?![a-z])/g, " ").replace(/[\s:+\-–.()/]/g, "");
    if (du) baoLoi("Chưa hiểu chỗ \"" + phan.trim() + "\". Ghi kiểu: đen 5S 5M, vàng 42 5S 4M lỗi 1M");
    if (ten) {
      const dung = t.mau.filter((x) => gon(x) === gon(ten)), gan = dung.length ? dung : t.mau.filter((x) => gon(x) && gon(x).includes(gon(ten)));
      if (gan.length === 1) mau = gan[0]; else if (t.dat.length) baoLoi((gan.length ? "Màu \"" + ten + "\" trùng nhiều màu: " + gan.join(", ") : t.don.ma_don + " không có màu \"" + ten + "\"") + ". Màu của đơn: " + t.mau.filter(Boolean).join(", ")); else mau = ten;
    } else if (mau == null) { if (t.mau.length <= 1) mau = t.mau[0] || ""; else baoLoi("Thiếu tên màu trước \"" + phan.trim() + "\". Màu của đơn: " + t.mau.filter(Boolean).join(", ")); }
    for (const c of cho) {
      const so_luong = Number(c[1] || c[4]), size = chuanSize(c[2] || c[3]), kho = loi >= 0 && c.index > loi ? "thanh_ly" : khoMacDinh;
      if (so_luong > 100000) baoLoi("Số lượng " + so_luong + " lớn bất thường.");
      if (!so_luong) continue;
      const cu = dong.find((x) => x.mau === mau && x.size === size && x.kho === kho); if (cu) cu.so_luong += so_luong; else dong.push({ mau, size, kho, so_luong });
    }
  }
  return dong;
}

// ds: [{ t: tinhHinh, dong: [{mau,size,kho,so_luong}] }]
async function lapPhieu(loai, ds, tt, ma) {
  const khach = [...new Set(ds.map((x) => x.t.don.ten_khach))];
  if (loai !== "nhap" && khach.length > 1) baoLoi("Các đơn của khách khác nhau (" + khach.join(", ") + "), lập riêng từng khách.");
  const dong = ds.flatMap((x) => x.dong.map((c) => ({ don_id: x.t.don.id, ...c })));
  if (!dong.length) baoLoi("Phiếu chưa có số lượng nào.");
  const canh = loai !== "nhap" ? [] : ds.flatMap(({ t, dong }) => {
    const dat = cong(t.dat.map((c) => c.so_luong)) || t.don.so_luong || 0, tp = cong(dong.filter((c) => c.kho === "thanh_pham").map((c) => c.so_luong)) + cong(t.ton.filter((x) => x.kho === "thanh_pham").map((x) => x.nhap + (x.cho || 0)));
    return [dat && tp > dat && t.don.ma_don + ": hàng đạt đã nhập " + tp + " cái, nhiều hơn khách đặt " + dat + ".", t.qcDat < tp && t.don.ma_don + ": sổ QC mới ghi đạt " + t.qcDat + " cái, ít hơn số đã nhập " + tp + "."].filter(Boolean);
  });
  const p = await db("rpc/lap_phieu_tp", { method: "POST", body: { p_loai: loai, p_ma: ma, p_khach: khach.join(", "), p_tt: tt || {}, p_dong: dong } });
  const kq = Array.isArray(p) ? p[0] : p;
  if (loai === "nhap") await nhanToi((g) => laHCNS(g), ma + " vừa bàn giao hàng, phiếu " + kq.so + "\n" + ds.map((x) => tomDon(x.t.don) + "\n" + taDong(x.dong)).join("\n") + "\nĐếm hàng thật rồi nhắn:\n• Đủ: nhận đủ " + kq.so + "\n• Thiếu: thiếu " + kq.so + " đen 1S, đỏ 2M");
  return { p: kq, canh };
}

// Nhắn Zalo cho các ghế đang làm thoả điều kiện. Gửi không được thì thôi, không làm hỏng việc lập phiếu.
async function nhanToi(loc, chu) {
  try {
    const [ghe, lk] = await Promise.all([db("nhan_vien?select=ma_nv,chuc_vu&trang_thai=eq.dang_lam"), db("zalo_lien_ket?select=zalo_id,ma_nv")]);
    const ma = ghe.filter(loc).map((g) => g.ma_nv);
    await Promise.all(lk.filter((l) => ma.includes(l.ma_nv)).map((l) => goi("sendMessage", { chat_id: l.zalo_id, text: chu.slice(0, 1900) })));
  } catch (err) { console.error("PHIEU NHAN TIN LOI", err.message); }
}
const tomDon = (d) => "• " + [d.ma_don, d.san_pham, d.ten_khach].filter(Boolean).join(" · ");

// ket: "du" → vào kho; "thieu" → ghi thiếu gì, chưa vào kho. Báo lại người bàn giao.
// So số đếm từng ô với số QC bàn giao. Khớp hết → đủ; lệch một cái cũng chưa cho nhập kho.
function doiChieu(dong, dem) {
  const khoa = (c) => [c.don_id, c.mau, c.size, c.kho].join("|"), m = new Map(), thieu = [], du = [];
  dong.forEach((c) => { const x = m.get(khoa(c)) || { ...c, so_luong: 0 }; x.so_luong += c.so_luong; m.set(khoa(c), x); });
  for (const [k, c] of m) {
    const d = dem.filter((x) => khoa(x) === k); if (d.length !== 1 || !Number.isInteger(d[0].so_luong) || d[0].so_luong < 0) baoLoi("Còn ô chưa ghi số đếm được.");
    const l = d[0].so_luong - c.so_luong, ten = (c.mau || "Một màu") + " " + Math.abs(l) + c.size + (c.kho === "thanh_ly" ? " (thanh lý)" : ""); if (l) (l < 0 ? thieu : du).push(ten);
  }
  return [thieu.join(", "), du.length && "dư " + du.join(", ")].filter(Boolean).join("; ");
}
const nhanLech = (gi) => (/^dư /.test(gi) ? "LỆCH " : "THIẾU ") + gi;
async function demNhap(so, ma, dem) {
  const p = await layPhieu(so), lech = doiChieu(p.dong, dem); return { ...(await xacNhan(so, ma, lech ? "thieu" : "du", lech)), lech };
}
async function xacNhan(so, ma, ket, thieu) {
  const r = await db("rpc/xac_nhan_phieu_tp", { method: "POST", body: { p_so: so, p_ma: ma, p_ket: ket, p_thieu: thieu || null } }), p = Array.isArray(r) ? r[0] : r;
  await nhanToi((g) => g.ma_nv === p.nguoi_ma, ket === "du" ? "✅ " + so + ": " + ma + " đã đếm đủ, hàng đã vào kho." : "⚠ " + so + ": " + ma + " đếm " + nhanLech(p.thieu_gi) + ". Hàng CHƯA vào kho.\nTìm đủ thì đưa bù để đếm lại. Không còn hàng bù thì nhắn: huỷ " + so + ", rồi nhập kho lại đúng số thật.");
  return p;
}

async function layPhieu(so) {
  const [p] = await db("phieu_tp?select=*&so=eq." + e(so)); if (!p) baoLoi("Không thấy phiếu " + so + ".");
  p.dong = await db("phieu_tp_dong?select=*&phieu_id=eq." + p.id + "&order=id"); return p;
}
// Một phiếu xuất chỉ có một biên bản; gọi lại thì lấy bản cũ, trừ khi có thêm thông tin mới (số kiện, shipper…)
async function lapBienBan(soXuat, tt, ma) {
  const x = await layPhieu(soXuat);
  if (x.loai !== "xuat" || x.huy_luc) baoLoi("Phiếu " + soXuat + (x.huy_luc ? " đã huỷ" : " không phải phiếu xuất") + ", không lập biên bản được.");
  if (x.dong.some((d) => d.kho === "thanh_ly")) baoLoi("Phiếu " + soXuat + " là hàng thanh lý, không lập biên bản bàn giao thành phẩm.");
  const [cu] = await db("phieu_tp?select=*&loai=eq.ban_giao&huy_luc=is.null&thong_tin->>tu_phieu=eq." + e(soXuat));
  if (cu) {
    if (!Object.keys(tt).length) return cu;
    const [moi] = await db("phieu_tp?id=eq." + cu.id, { method: "PATCH", headers: { Prefer: "return=representation" }, body: { thong_tin: { ...cu.thong_tin, ...tt } } }); return moi;
  }
  const p = await db("rpc/lap_phieu_tp", { method: "POST", body: { p_loai: "ban_giao", p_ma: ma, p_khach: x.ten_khach, p_tt: { ...tt, tu_phieu: soXuat }, p_dong: x.dong.map(({ don_id, mau, size, kho, so_luong }) => ({ don_id, mau, size, kho, so_luong })) } });
  return Array.isArray(p) ? p[0] : p;
}
async function huy(so, ma, ql) {
  const p = await layPhieu(so);
  if (p.loai === "xuat") { const [b] = await db("phieu_tp?select=so&loai=eq.ban_giao&huy_luc=is.null&thong_tin->>tu_phieu=eq." + e(so)); if (b) baoLoi("Phiếu " + so + " đã có biên bản " + b.so + ". Huỷ biên bản trước rồi huỷ phiếu xuất."); }
  return db("rpc/huy_phieu_tp", { method: "POST", body: { p_so: so, p_ma: ma, p_quan_ly: ql } });
}

// ---- Tạo file ----
async function taoFile(so) {
  const p = await layPhieu(so); if (p.huy_luc) baoLoi("Phiếu " + so + " đã huỷ.");
  const ids = [...new Set(p.dong.map((d) => d.don_id))], [dons, kyDs] = await Promise.all([db("don_hang?select=id,ma_don,ten_khach,san_pham&id=in.(" + ids.join(",") + ")"), db("nguoi_ky?select=vai,ten")]);
  const ky = Object.fromEntries(Object.keys(VAI).map((v) => [v, (kyDs.find((k) => k.vai === v) || {}).ten || ""])), don = ids.map((id) => dons.find((d) => d.id === id));
  const loPhieuTL = p.loai !== "nhap" && p.dong.some((d) => d.kho === "thanh_ly");
  const sp = don.map((d) => {
    const mau = [], ma = maHang(d.san_pham);
    for (const c of p.dong.filter((c) => c.don_id === d.id)) {
      let m = mau.find((x) => x.ten === c.mau); if (!m) mau.push(m = { ten: c.mau, dat: {}, loi: {} });
      const o = p.loai === "nhap" && c.kho === "thanh_ly" ? m.loi : m.dat; o[c.size] = (o[c.size] || 0) + c.so_luong;
    }
    return { ma, ten: String(d.san_pham || "").replace(/^\s*[^\s·]+\s*·\s*/, (x) => (ma ? "" : x)).trim() || d.san_pham || "", mau, ghi_chu: "Hàng đạt" };
  });
  const [nam, th, ng] = String(p.ngay).slice(0, 10).split("-"), cacDon = don.map((d) => d.ma_don).join(", "), tt = p.thong_tin || {};
  const ten = { nhap: "Phieu nhap kho ", xuat: "Phieu xuat kho ", ban_giao: "Bien ban ban giao " }[p.loai] + so;
  if (p.loai !== "ban_giao") return { ten: ten + ".xlsx", kieu: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", tep: bangTinh(p.loai, {
    so, sp, ky, dia_chi_cty: "606/32/8/13 Quốc Lộ 13, Khu Phố 10, Phường Hiệp Bình, Thành phố Hồ Chí Minh, Việt Nam", khach: p.ten_khach || "",
    ngayNhap: `Ngày ${ng} tháng ${th} năm ${nam}`, ngayXuat: `Ngày ${ng} Tháng ${th} năm ${nam}`, theo: `Theo đơn hàng số ${cacDon} của ${p.ten_khach || ""}`,
    chung_tu: "Đơn hàng " + cacDon, kho: loPhieuTL ? "Thanh lý" : "Thành phẩm", ly_do: tt.ly_do || (loPhieuTL ? "Xuất hàng thanh lý" : "Giao hàng cho khách " + (p.ten_khach || "")) }) };
  const [hds, khach, phieu, truocDo] = await Promise.all([
    db("hop_dong?select=so_hd,thong_tin&trang_thai=in.(da_duyet,da_ky)&don_id=in.(" + ids.join(",") + ")&order=tao_luc"), db("khach_hang?select=ten,ten_khac,dia_chi"),
    db("don_phieu?select=thong_tin&don_id=in.(" + ids.join(",") + ")"), db("phieu_tp_dong?select=phieu_id,phieu_tp!inner(id,loai,huy_luc)&don_id=eq." + ids[0] + "&phieu_tp.loai=eq.ban_giao&phieu_tp.huy_luc=is.null&phieu_id=lt." + p.id)]);
  const k = khach.find((x) => [x.ten, ...(x.ten_khac || [])].some((n) => gon(n) === gon(p.ten_khach))) || {}, h = (hds[0] || {}).thong_tin || {}, dp = (phieu.find((x) => x.thong_tin && x.thong_tin.dia_chi) || {}).thong_tin || {};
  const stt = Number(so.split("-").pop());
  return { ten: ten + ".docx", kieu: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", tep: bienBan({ sp, o: {
    SO: ng + th + (stt > 1 ? "-" + stt : ""), NAM: nam, DOT: new Set(truocDo.map((x) => x.phieu_id)).size + 1, HOP_DONG: [...new Set(hds.map((x) => x.so_hd))].join(", ") || "...................", DON: cacDon, NGAY: `${ng}/${th}/${nam}`,
    KIEN: tt.kien || "............", BEN_GIAO: ky.nhan_hang || "...................................", SHIPPER: tt.shipper || "...................................", SDT: tt.sdt || "......................", BEN_NHAN: h.ten_a || p.ten_khach,
    DIA_CHI: tt.dia_chi || h.dia_diem || k.dia_chi || dp.dia_chi || "............................................................", GHI_CHU: tt.ghi_chu || "", VAI_DU: tt.vai_du || "Không dư vải và nguyên phụ liệu", SO_DU: tt.vai_du ? "" : 0 } }) };
}

// ---- Đường tải: ký bằng khoá máy chủ, 7 ngày hết hạn ----
const chuKy = (so, han) => crypto.createHmac("sha256", crypto.createHash("sha256").update("vansilk-phieu:" + String(process.env.SUPABASE_SECRET_KEY || "").trim()).digest()).update(so + "|" + han).digest("hex").slice(0, 40);
const duongTai = (so) => { const han = Math.floor(Date.now() / 1000) + 7 * 86400; return "https://ph-n-m-m-qu-n-tr-van-db91.vercel.app/api/phieu?so=" + so + "&han=" + han + "&k=" + chuKy(so, han); };
const dungKy = (so, han, k) => { const a = Buffer.from(chuKy(so, han)), b = Buffer.from(String(k || "")); return Number(han) > Date.now() / 1000 && a.length === b.length && crypto.timingSafeEqual(a, b); };

const taDong = (ds) => { const m = {}; ds.forEach((c) => { ((m[c.mau || "Một màu"] = m[c.mau || "Một màu"] || {})[c.kho] = m[c.mau || "Một màu"][c.kho] || {})[c.size] = c.so_luong; });
  return Object.entries(m).map(([t, k]) => "- " + t + ": " + [taLoi(k.thanh_pham), k.thanh_ly && "lỗi " + taLoi(k.thanh_ly)].filter(Boolean).join(" · ")).join("\n"); };
const loiGon = (err) => { const m = String(err.message || err), k = m.indexOf("KHO: ");
  if (k >= 0) return m.slice(k + 5); return /schema cache|does not exist|Could not find/i.test(m) ? "Kho thành phẩm chưa bật trên hệ thống. Báo Sếp chạy file 14 giúp." : null; };

// ---- Lệnh Zalo. Không phải lệnh phiếu thì trả về null ----
const DAU = /^(?:(?:bot|em)\s+)?(?:(?:lap|lam|in|xuat|tao|cho|ra)\s+(?:phieu\s+)?|phieu\s+)?(nhap kho|xuat kho|xuat thanh ly|(?:bien ban\s+)?ban giao)(?![a-z])(?:\s+(?:thanh pham|tp))?/;
async function lenhPhieu(text, ghe, ma) {
  try { return await xuLyLenh(text.normalize("NFC").trim(), ghe, ma); }
  catch (err) { const l = loiGon(err); if (l) return "⚠ " + l; throw err; }
}
// "nhận đủ NKTP-…", "NKTP-… đủ", "thiếu NKTP-… đen 1S, đỏ 2M"; ghi mã đơn DH… cũng được khi đơn chỉ có một phiếu chờ
async function lenhXacNhan(text, g, Q, ma) {
  const c = [...g.matchAll(/(?<![a-z0-9])(?:nktp|dh)-?\d{6}-\d+/g)]; if (c.length !== 1) return null;
  const ref = c[0][0].toUpperCase(), tuPhieu = ref.startsWith("NKTP"), truoc = text.slice(0, c[0].index), sau = text.slice(c[0].index + ref.length), con = (thuong(truoc) + " " + thuong(sau)).replace(/[.!,:\s]+/g, " ").trim();
  const coThieu = tuPhieu ? /(?<![a-z])thieu(?![a-z])/.test(con) : /^(?:hang\s+)?thieu\s*:?\s*(?:don\s+)?$/.test(thuong(truoc)) || /^[\s:,]*thieu(?![a-z])/.test(thuong(sau)) && !truoc.trim();
  const coDu = !coThieu && /^(?:(?:da|xac|nhan|du|dung|hang|kho|phieu|don|roi|ok)\s?)+$/.test(con) && /(?<![a-z])(?:nhan|du|dung)(?![a-z])/.test(con);
  if (!coThieu && !coDu) return null;
  if (!Q.nhan) return tuPhieu ? "Ghế " + ma + " không xác nhận nhập kho được. Việc này của Hành chính tổng hợp." : null;
  let so = ref;
  if (!tuPhieu) {
    const r = await db("phieu_tp?select=so,phieu_tp_dong!inner(don_hang!inner(ma_don))&loai=eq.nhap&huy_luc=is.null&xac_nhan=in.(cho,thieu)&phieu_tp_dong.don_hang.ma_don=eq." + ref + "&order=id");
    if (!r.length) return Q.ql ? null : "Đơn " + ref + " không có phiếu nào đang chờ nhận.";
    if (r.length > 1) return "Đơn " + ref + " có " + r.length + " phiếu chờ: " + r.map((x) => x.so).join(", ") + ". Nhắn theo số phiếu giúp bot.";
    so = r[0].so;
  }
  if (coDu) { await xacNhan(so, ma, "du"); return "✅ Đã xác nhận đủ. Hàng của " + so + " đã vào kho.\nKý ô Thủ kho trên phiếu: " + duongTai(so); }
  const gi = (truoc + " " + sau).normalize("NFC").replace(/(?<!\p{L})(xác nhận|nhận|hàng|phiếu|đơn|thiếu)(?!\p{L})/giu, " ").replace(/^[\s:,.\-]+|[\s:,.\-]+$/g, "").replace(/\s+/g, " ");
  if (!/\d/.test(gi)) return "Ghi rõ thiếu màu nào, size nào, mấy cái. Ví dụ:\nthiếu " + so + " đen 1S, đỏ 2M";
  await xacNhan(so, ma, "thieu", gi); return "Đã ghi " + so + " THIẾU: " + gi + ".\nHàng chưa vào kho, bot đã báo người bàn giao.\nQC bù đủ thì nhắn: nhận đủ " + so;
}
async function xuLyLenh(text, ghe, ma) {
  const g = thuong(text), Q = quyen(ghe), sach = g.replace(/[.!?\s"]+$/, "");
  let m = sach.match(/^nguoi ky\s+(lap phieu|qc|giao hang|thu kho|sale|nhan hang|giam doc)\s*:/);
  if (m) {
    if (ghe.vai_tro !== "admin") return "Chỉ Giám đốc đặt được tên người ký.";
    const vai = { "lap phieu": "lap_phieu", qc: "qc_giao", "giao hang": "qc_giao", "thu kho": "thu_kho", sale: "nhan_hang", "nhan hang": "nhan_hang", "giam doc": "giam_doc" }[m[1]], ten = text.slice(m[0].length).trim().slice(0, 60);
    if (!ten) return "Ghi tên sau dấu hai chấm. VD: người ký thủ kho: Nguyễn Văn A";
    await db("nguoi_ky?on_conflict=vai", { method: "POST", headers: { Prefer: "resolution=merge-duplicates" }, body: { vai, ten } });
    return "Từ giờ các phiếu in sẵn " + VAI[vai] + ": " + ten;
  }
  m = sach.match(/^(huy\s+)?(?:lay lai\s+|gui lai\s+)?(?:phieu\s+|bien ban\s+)?((?:nktp|xktp|bbtp)-\d{6}-\d+)$/);
  if (m) {
    const so = m[2].toUpperCase(), loai = LOAI[so.slice(0, 4)];
    if (m[1]) return (loai === "nhap" ? Q.nhap : Q.xuat) ? await huy(so, ma, Q.ql) : "Ghế " + ma + " không huỷ được phiếu này.";
    if (!Q.tai) return "Ghế " + ma + " không lấy được phiếu kho.";
    const p = await layPhieu(so); return p.huy_luc ? "Phiếu " + so + " đã huỷ." : TEN[loai] + " " + so + "\nTải file: " + duongTai(so);
  }
  if (/^(?:(?:hang|phieu|kho)\s+)*cho\s+(?:nhan|xac nhan)(?:\s+(?:kho|hang))?$/.test(sach)) {
    if (!Q.tai) return "Ghế " + ma + " không xem được kho thành phẩm.";
    const r = await db("phieu_tp?select=so,ten_khach,xac_nhan,thieu_gi,nguoi_ma,phieu_tp_dong(so_luong)&loai=eq.nhap&huy_luc=is.null&xac_nhan=in.(cho,thieu)&order=id&limit=30");
    return r.length ? "HÀNG QC BÀN GIAO, CHƯA VÀO KHO\n" + r.map((p) => "• " + p.so + " · " + p.ten_khach + " · " + cong(p.phieu_tp_dong.map((d) => d.so_luong)) + " cái · " + p.nguoi_ma + (p.xac_nhan === "thieu" ? " · " + nhanLech(p.thieu_gi) : "")).join("\n") : "Không có hàng nào chờ nhận.";
  }
  const xn = await lenhXacNhan(text, g, Q, ma); if (xn) return xn;
  m = sach.match(/^(?:xem\s+)?(?:ton\s+)?kho\s+(thanh pham|thanh ly|tp|tl)$|^ton\s+(thanh pham|thanh ly)$/);
  if (m) {
    if (!Q.tai) return "Ghế " + ma + " không xem được kho thành phẩm.";
    const kho = /ly|tl/.test(m[1] || m[2]) ? "thanh_ly" : "thanh_pham", r = await db("ton_tp?select=*&kho=eq." + kho + "&ton=gt.0");
    if (!r.length) return "Kho " + TEN_KHO[kho] + " đang trống.";
    const ids = [...new Set(r.map((x) => x.don_id))], dons = (await Promise.all(Array.from({ length: Math.ceil(ids.length / 80) }, (_, i) => db("don_hang?select=id,ma_don,ten_khach,san_pham&id=in.(" + ids.slice(i * 80, i * 80 + 80).join(",") + ")")))).flat();
    return "KHO " + TEN_KHO[kho].toUpperCase() + ": " + cong(r.map((x) => x.ton)) + " cái\n" + dons.slice(0, 20).map((d) => { const c = r.filter((x) => x.don_id === d.id); return "• " + [d.ma_don, d.san_pham, d.ten_khach].filter(Boolean).join(" · ") + ": " + cong(c.map((x) => x.ton)) + " cái\n" + taDong(c.map((x) => ({ ...x, kho: "thanh_pham", so_luong: x.ton }))); }).join("\n") + (dons.length > 20 ? "\n… xem đủ ở trang Kho thành phẩm." : "");
  }
  m = g.match(DAU); if (!m) return null;
  const viec = /^nhap/.test(m[1]) ? "nhap" : /ban giao/.test(m[1]) ? "ban_giao" : "xuat", kho = m[1] === "xuat thanh ly" ? "thanh_ly" : "thanh_pham";
  const coDon = /(?<![a-z0-9])dh\d{6}-\d+|(?<![a-z0-9])xktp-\d{6}-\d+/.test(g);
  if (!coDon) return m[0].length === sach.length || /phieu|bien ban|thanh pham/.test(m[0]) ? "Ghi thêm mã đơn giúp bot. Ví dụ:\n" + (viec === "nhap" ? "nhập kho DH261224-01 đen 5S 5M, vàng 42 5S 4M lỗi 1M" : viec === "xuat" ? "xuất kho DH261224-01 (lấy hết hàng đạt trong kho)\nxuất kho DH261224-01 đen 5S 5M" : "bàn giao DH261224-01 kiện 3") : null;
  if (viec === "nhap" ? !Q.nhap : !Q.xuat) return "Ghế " + ma + (viec === "nhap" ? " không nhập kho được. Việc này của QC, Kho hoặc Quản lý." : " không xuất kho, bàn giao được. Việc này của Sale, Kho hoặc Quản lý.");

  // Thông tin thêm: "kiện 3", "shipper: …", "sđt: …", "địa chỉ: …", "ghi chú: …", "vải dư: …"
  const tt = {}; let than = text.slice(m[0].length), gt = thuong(than);
  const boDoan = (a, b) => { than = than.slice(0, a) + "\n" + than.slice(b); gt = thuong(than); };
  const TK = "(?<![a-z])(shipper|nha xe|sdt|dia chi|ghi chu|ly do|vai du)\\s*:", KHOA = { shipper: "shipper", "nha xe": "shipper", sdt: "sdt", "dia chi": "dia_chi", "ghi chu": "ghi_chu", "ly do": "ly_do", "vai du": "vai_du" };
  for (let x; (x = gt.match(new RegExp(TK)));) {
    const tu = x.index + x[0].length, sau = gt.slice(tu), het = sau.search(new RegExp("[\\n;]|" + TK + "|(?<![a-z])(?:so\\s+)?kien\\s*:?\\s*\\d|(?<![a-z0-9])dh\\d{6}-\\d")), cuoi = het < 0 ? than.length : tu + het;
    const v = than.slice(tu, cuoi).replace(/[\s,]+$/, "").trim().slice(0, 200); if (v) tt[KHOA[x[1]]] = v; boDoan(x.index, cuoi);
  }
  const kien = gt.match(/(?<![a-z])(?:so\s+)?kien\s*:?\s*(\d+)|(?<![a-z0-9-])(\d+)\s*kien(?![a-z])/); if (kien) { tt.kien = Number(kien[1] || kien[2]); boDoan(kien.index, kien.index + kien[0].length); }

  if (viec === "ban_giao") {
    let so = (gt.match(/xktp-\d{6}-\d+/) || [""])[0].toUpperCase();
    if (!so) {
      const du = gt.replace(/dh\d{6}-\d+/g, "").replace(/(?<![a-z])(cho|don|khach|va)(?![a-z])/g, "").replace(/[\s,.:]/g, ""); if (du) baoLoi("Biên bản lấy số theo phiếu xuất kho nên không ghi số lượng ở đây. Nhắn: bàn giao " + gt.match(/dh\d{6}-\d+/)[0].toUpperCase() + " kiện 3");
      const maDon = [...new Set(gt.match(/dh\d{6}-\d+/g))].map((x) => x.toUpperCase()), t = await tinhHinh(maDon[0]);
      const r = await db("phieu_tp?select=so,id,phieu_tp_dong!inner(don_id,kho)&loai=eq.xuat&huy_luc=is.null&phieu_tp_dong.kho=eq.thanh_pham&phieu_tp_dong.don_id=eq." + t.don.id + "&order=id.desc&limit=1");
      if (!r.length) baoLoi("Đơn " + maDon[0] + " chưa có phiếu xuất kho. Nhắn \"xuất kho " + maDon[0] + "\" trước.");
      so = r[0].so; const co = await layPhieu(so);
      for (const x of maDon.slice(1)) { const t2 = await tinhHinh(x); if (!co.dong.some((d) => d.don_id === t2.don.id)) baoLoi("Đơn " + x + " không nằm chung phiếu xuất " + so + ", lập biên bản riêng."); }
    }
    const p = await lapBienBan(so, tt, ma), thieu = [!p.thong_tin.kien && "số kiện (kiện 3)", !p.thong_tin.shipper && "người vận chuyển (shipper: tên)", !p.thong_tin.sdt && "SĐT shipper (sđt: …)"].filter(Boolean);
    return "BIÊN BẢN BÀN GIAO " + p.so + "\nKhách " + p.ten_khach + " · theo phiếu xuất " + so + "\nTải file: " + duongTai(p.so) + (thieu.length ? "\n⚠ Còn để chấm: " + thieu.join(", ") + ". Nhắn lại \"bàn giao " + so + " kiện … shipper: …\" để điền thêm." : "");
  }

  const cho = [...gt.matchAll(/(?<![a-z0-9])dh\d{6}-\d+/g)], dauThua = gt.slice(0, cho[0].index).replace(/(?<![a-z])(don|cho|hang)(?![a-z])/g, "").replace(/[\s:,-]/g, ""); if (dauThua) baoLoi("Ghi mã đơn ngay sau chữ \"" + (viec === "nhap" ? "nhập kho" : "xuất kho") + "\", rồi tới màu và số lượng.");
  const ds = [];
  for (let i = 0; i < cho.length; i++) {
    const maDon = cho[i][0].toUpperCase(), chu = than.slice(cho[i].index + cho[i][0].length, i + 1 < cho.length ? cho[i + 1].index : than.length).replace(/^[\s:,\-–]+|[\s,;.]+$/g, ""), t = await tinhHinh(maDon), du = /^(du|du het|het|tat ca|dat het|du theo don|theo don)$/.test(thuong(chu));
    if (ds.some((x) => x.t.don.id === t.don.id)) baoLoi("Đơn " + maDon + " ghi hai lần trong một tin.");
    let dong;
    if (chu && !du) dong = docDong(chu, t, kho);
    else if (viec === "xuat") { dong = conXuat(t, kho); if (!dong.length && t.ton.some((x) => x.kho === kho && x.cho > 0)) baoLoi("Đơn " + maDon + " có hàng QC đã bàn giao nhưng Hành chính tổng hợp chưa xác nhận đủ, chưa xuất được."); if (!dong.length) baoLoi("Đơn " + maDon + " không còn hàng trong kho " + TEN_KHO[kho] + "."); }
    else {
      if (!t.dat.length && !theoQC(t)) baoLoi("Đơn " + maDon + " chưa có số theo màu và size trên hệ thống. Ghi đủ giúp bot: nhập kho " + maDon + " đen 5S 5M, đỏ 5S");
      dong = conNhap(t); if (!dong.length) baoLoi("Đơn " + maDon + " đã bàn giao hết số " + (theoQC(t) ? "QC ghi đạt." : "khách đặt."));
      if (!du) return "Đơn " + maDon + " còn chờ nhập:\n" + taDong(dong) + "\nĐạt đủ thì nhắn: nhập kho " + maDon + " đủ\nCó hàng lỗi thì ghi số thật: nhập kho " + maDon + " " + (dong[0].mau || "").toLowerCase() + " " + dong[0].so_luong + dong[0].size + " lỗi 1" + dong[0].size;
    }
    ds.push({ t, dong });
  }
  const { p, canh } = await lapPhieu(viec, ds, tt, ma), tat = ds.flatMap((x) => x.dong), so = (k) => cong(tat.filter((c) => c.kho === k).map((c) => c.so_luong));
  return TEN[viec] + " " + p.so + (viec === "nhap" ? " · CHỜ XÁC NHẬN" : " · đã ghi sổ kho") + "\n" + ds.map((x) => "• " + [x.t.don.ma_don, x.t.don.san_pham, x.t.don.ten_khach].filter(Boolean).join(" · ") + "\n" + taDong(x.dong)).join("\n") +
    (viec === "nhap" ? "\nHàng đạt: " + so("thanh_pham") + " cái · thanh lý: " + so("thanh_ly") + " cái\nChưa tính vào kho. Đưa hàng cho Hành chính tổng hợp đếm, xác nhận đủ thì mới vào kho." : "\nXuất khỏi kho " + TEN_KHO[kho] + ": " + so(kho) + " cái") +
    canh.map((c) => "\n⚠ " + c).join("") + "\nTải file: " + duongTai(p.so) + (viec === "xuat" && kho === "thanh_pham" ? "\nRa biên bản: bàn giao " + p.so + " kiện 3 shipper: tên" : "") + "\nSai thì nhắn: huỷ " + p.so;
}
module.exports = { quyen, tinhHinh, theoQC, conNhap, conXuat, lapPhieu, lapBienBan, huy, xacNhan, demNhap, doiChieu, taoFile, duongTai, dungKy, lenhPhieu, loiGon, chuanSize, docDong };
