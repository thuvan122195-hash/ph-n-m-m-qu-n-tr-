// Trừ kho theo SỔ CẮT (Sếp chốt 25/12/2026): số cái CẮT THẬT × ĐỊNH MỨC 1 cái. Đặt 100 cắt được 95 thì trừ cho 95.
// Mét vải trải thật trong sổ (mét 1 lớp × số lớp) chỉ để báo lệch so với định mức, không dùng để trừ.
const { db } = require("./_db");
const { maHang } = require("./_bang-gia");
const { boRen, mauRen, maCu, timVai, maDu, keRa, goiKhac, tenMau, loaiVai, chuMau, MA, timKeo, timPhuLieu } = require("./_ten-vai");

const e = encodeURIComponent;
// Sếp mở trừ kho tự động 29/12/2026, tồn vải đầu kỳ lấy cuối ngày 27/12. Cần khoá lại: đặt TRU_KHO=ngung trên Vercel.
const TAM_NGUNG = process.env.TRU_KHO === "ngung";
const MOC_TON = "2026-12-28"; // đơn có trước ngày này mà đã sang Đã cắt thì vải coi như đã ra khỏi kho trước khi chốt tồn
const boDau = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D");
const gon = (s) => boDau(s).toUpperCase().replace(/[^A-Z0-9]/g, "");
const chuan = (s) => String(s || "").normalize("NFC").trim().toUpperCase().replace(/\s+/g, " ");
const tron = (n) => Math.round(n * 1000) / 1000;
const so = (n) => tron(n).toLocaleString("vi-VN", { maximumFractionDigits: 2 });
const tenGoc = (s) => String(s || "").normalize("NFC").replace(/^(vải\s+)?(chính|lót)\s*:?\s*/i, "").trim();
// "Đỏ rượu 73" → 73; màu không có số thì lấy tên màu.
// "Đỏ 26 (18501-12)" vẫn là màu 26 của đơn; mã vải trong ngoặc chỉ để tra kho.
const boMa = (s0) => { const s = boRen(s0), x = String(s || "").replace(new RegExp(MA.source, "gi"), " "); return /[\p{L}\d]/u.test(x) ? x : String(s || ""); };
const maMau = (s) => { const m = boMa(s).match(/\d+[A-Za-z]?/g); return m ? m[m.length - 1].toUpperCase() : gon(boMa(s)); };
// Kem 34 và Xanh babe 34 cùng số mà khác vải: gom theo số + chữ màu.
const khoaMau = (s) => maMau(s) + "|" + [...chuMau(s)].sort().join("+") + "|" + loaiVai(s).join("+");
const dsMaMau = (s) => [...new Set(String(s || "").split(/[,;/&+]/).map(maMau).filter(Boolean))];
const donVi = (s) => ({ MET: "m", M: "m", CAI: "cái", CHIEC: "cái", SOI: "cái", CAP: "cặp" }[gon(s)] || String(s || "").trim().toLowerCase());
const caiMoiLop = (s) => String(s || "").split("+").reduce((t, x) => t + (x.trim() ? +(x.trim().match(/^\d+/) || [1])[0] : 0), 0);

const catThat = (d) => (d.cat || []).filter((c) => c.vai_chinh && c.so_cai > 0);
const tongCai = (ds) => ds.reduce((t, c) => t + c.so_cai, 0);

async function layPhieu(donId) { return (await db("don_phieu?select=dinh_muc,chi_tiet,thong_tin,so_cat&don_id=eq." + donId))[0] || {}; }
const THEM = " · Trừ thêm: ";
async function phieuXuat(donId) { return db("phieu_kho?select=id,so_phieu,ghi_chu&loai=eq.xuat&don_id=eq." + donId); }
// Lần cắt mà phiếu xuất đã bị xoá thì không tính nữa.
const conHieuLuc = (tt, px) => ((tt && tt.da_cat) || []).filter((c) => !c.phieu || px.some((p) => p.id === c.phieu));

async function luuThongTin(donId, tt, them) {
  await db("don_phieu?on_conflict=don_id", { method: "POST", body: { don_id: donId, thong_tin: tt, sua_luc: new Date().toISOString(), ...them }, headers: { Prefer: "resolution=merge-duplicates" } });
}

async function ghiSoCat(x, tong) {
  const [d] = await db("don_hang?select=ghi_chu,chang,khoa_ky_thuat,khoa_vai,khoa_rap&id=eq." + x.id);
  const dong = String(d.ghi_chu || "").split("\n").filter((l) => l && !/^Đã cắt: /.test(l));
  if (tong) dong.push("Đã cắt: " + tong + " cái");
  const row = { ghi_chu: dong.join("\n") || null }, du = d.khoa_ky_thuat && d.khoa_vai && d.khoa_rap;
  if (tong && du && d.chang < 6) row.chang = 6;
  await db("don_hang?id=eq." + x.id, { method: "PATCH", body: row });
  return tong && !du && d.chang < 6 ? "⚠ Đơn chưa đủ 3 khoá (kỹ thuật, vải, rập) nên chưa chuyển sang cột Đã cắt." : "";
}

// Định mức × số cái cắt → [{loai, ma, mau, ten, don_vi, moi_cai, so_cai}]. Chỗ không chắc thì báo, không đoán.
const laDayKeo = (i) => i.loai === "phu_lieu" && /DAYKEO|KHOAKEO|ZIP/.test(gon(i.ten) + gon(i.ma));

const laChinh = (i) => i.loai === "vai" && (typeof i.vai_chinh === "boolean" ? i.vai_chinh : !/LOT/.test(gon(i.ten)));

function tinhDong(dinhMuc, chiTiet, cat, bangKeo = []) {
  const theoMau = new Map();
  for (const c of cat) { const k = khoaMau(c.mau), m = theoMau.get(k) || { ma: maMau(c.mau), ten: c.mau, so_cai: 0 }; m.so_cai += c.so_cai; theoMau.set(k, m); }
  const caiMau = (ma) => [...theoMau.values()].reduce((t, m) => t + (m.ma === ma ? m.so_cai : 0), 0);
  const tong = tongCai(cat), dong = [], bao = [], phu = new Set();
  const coChinh = dinhMuc.some(laChinh), khachDua = new Set((chiTiet || []).filter((c) => c.khach_dua).map((c) => maMau(c.ma_mau || c.mau)));
  for (const i of [...dinhMuc].sort((a, b) => laChinh(b) - laChinh(a))) {
    const nhan = i.ten || i.ma || "vật tư";
    if (!(i.so_luong > 0)) { bao.push("⚠ " + nhan + ": định mức chưa ghi lượng cho 1 cái, chưa trừ."); continue; }
    let dv = donVi(i.don_vi) || (i.loai === "phu_lieu" ? "cái" : "m"), moi = i.so_luong;
    if (dv === "cm") { dv = "m"; moi /= 100; }
    const them = (mau, n, maVai) => dong.push({ loai: i.loai, ma: i.ma || maVai || "", mau, ten: tenGoc(i.ten), don_vi: dv, moi_cai: moi, so_cai: n });
    const ds = dsMaMau(i.mau);
    if (laChinh(i)) {
      for (const m of theoMau.values()) {
        if (ds.length && !ds.includes(m.ma)) continue;
        phu.add(m.ma);
        const ct = (chiTiet || []).find((c) => c.ma_vai && maMau(c.ma_mau || c.mau) === m.ma);
        them(m.ma, m.so_cai, ct && ct.ma_vai);
        dong[dong.length - 1].chinh = true;
        dong[dong.length - 1].chu = m.ten;
        if (khachDua.has(m.ma)) dong[dong.length - 1].khach = true; // riêng màu này là vải khách đưa
      }
      continue;
    }
    // Dây kéo: màu vải nào thì tra bảng ra màu dây kéo đó (Sếp dặn 25/12). Không có trong bảng thì dò theo tên trong kho (keo), không rõ thì báo, không đoán.
    if (laDayKeo(i) && !/^DK\d{3,}/.test(gon(i.ma))) {
      const can = [i.ten || "Dây kéo", i.ma].filter(Boolean).join(" ");
      if (ds.length && !ds.some((m) => caiMau(m) > 0)) { dong.push({ loai: i.loai, ma: "", mau: "", ten: tenGoc(i.ten), don_vi: dv, moi_cai: moi, so_cai: tong, keo: { can, vai: i.mau } }); continue; }
      for (const m of theoMau.values()) {
        const vai = dong.find((y) => y.loai === "vai" && y.chinh && y.mau === m.ma) || {}, cungMau = bangKeo.filter((b) => !b.so_day && maMau(b.ma_mau) === m.ma);
        const r = cungMau.find((b) => b.ma_vai && [vai.ma, vai.ten].some((v) => v && gon(v) === gon(b.ma_vai))) || cungMau.find((b) => !b.ma_vai) || (!vai.ma && cungMau.length === 1 ? cungMau[0] : null);
        if (r) dong.push({ loai: i.loai, ma: r.ma_day_keo || i.ma || "", mau: chuan(r.ma_mau_day_keo), ten: tenGoc(i.ten), don_vi: dv, moi_cai: moi, so_cai: m.so_cai });
        else dong.push({ loai: i.loai, ma: "", mau: "", ten: tenGoc(i.ten), don_vi: dv, moi_cai: moi, so_cai: m.so_cai, keo: { can, vai: m.ten } });
      }
      continue;
    }
    // Lót / ren / phụ liệu: chỉ chia theo màu khi phiếu ghi từ 2 mã màu trở lên trùng với màu áo; còn lại dùng chung cho mọi cái.
    const cungTen = dinhMuc.filter((y) => !laChinh(y) && gon(y.ten) === gon(i.ten) && gon(y.ma) === gon(i.ma)).flatMap((y) => dsMaMau(y.mau));
    const trung = ds.filter((m) => caiMau(m) > 0);
    // Ren nhiều màu: áo nào đi ren màu nào thì lấy theo chữ "ren trắng" ghi cạnh màu áo ở sổ cắt hoặc ở đơn.
    const renAo = (m) => mauRen(m.ten) || [...new Set((chiTiet || []).filter((c) => khoaMau(boRen(c.mau)) === khoaMau(boRen(m.ten))).map((c) => mauRen(c.mau)))].join("?");
    if (i.loai === "ren" && cungTen.length > 1 && !trung.length && [...theoMau.values()].every((m) => /^[a-z+]+$/.test(renAo(m)))) {
      const n = [...theoMau.values()].reduce((t, m) => t + (renAo(m) === [...chuMau(i.mau)].sort().join("+") ? m.so_cai : 0), 0);
      if (n) them(String(i.mau).trim(), n);
    } else if (cungTen.length > 1) {
      if (trung.length) for (const m of trung) them(m, caiMau(m));
      else if (ds.some((m) => !(chiTiet || []).some((c) => maMau(c.ma_mau || c.mau) === m))) bao.push("⚠ " + nhan + ": ghi nhiều màu không khớp màu áo, chưa trừ.");
    } else them(ds[0] || "", tong);
  }
  if (coChinh) for (const m of theoMau.values()) if (!phu.has(m.ma)) bao.push("⚠ Màu " + m.ten + ": chưa có định mức vải, chưa trừ vải cho " + m.so_cai + " cái.");
  if (!coChinh) bao.push("⚠ Đơn chưa có định mức vải chính, mới trừ được phần khác.");
  return { dong, bao };
}

// Mã đã có định mức thì dùng lại: bảng định mức theo mã trước, không có thì đơn gần nhất cùng mã.
// Màu của đơn cũ không mang sang; thứ đi theo màu áo (ren cùng màu…) đổi sang màu khách đặt lần này.
async function dinhMucCu(sanPham, chiTiet, { boDon, chatLieu, doiVai } = {}) {
  const ma = maHang(sanPham);
  if (!ma) return null;
  let dong, tu, ctCu = [];
  const [b] = await db("dinh_muc_ma?select=dong&ma_hang=eq." + ma), bang = b && b.dong.length ? b.dong : null;
  {
    const don = (await db("don_hang?select=id,ma_don,san_pham&san_pham=ilike." + e("*" + ma.replace(/(\d+)$/, "*$1") + "*") + "&order=tao_luc.desc&limit=60")).filter((x) => x.id !== boDon && maHang(x.san_pham) === ma);
    const p = don.length ? await db("don_phieu?select=don_id,dinh_muc,chi_tiet,thong_tin&don_id=in.(" + don.map((x) => x.id).join(",") + ")") : [];
    const tim = (goc) => { for (const x of don) { const q = p.find((y) => y.don_id === x.id && Array.isArray(y.dinh_muc) && y.dinh_muc.some((i) => i.so_luong > 0) && (!goc || (y.thong_tin || {}).dm_goc)); if (q) return [q, x]; } };
    // Định mức Sếp ghi tay trên phiếu là mới và đủ nhất → rồi tới bảng → rồi tới đơn cũ khác.
    const t = tim(true) || (!bang && tim(false));
    if (t) { dong = t[0].dinh_muc; ctCu = t[0].chi_tiet || []; tu = "đơn cũ " + t[1].ma_don; if (bang && !dong.some(laChinh)) { dong = [...bang.filter(laChinh), ...dong]; tu += " và bảng định mức"; } }
    else if (bang) { dong = bang; tu = "bảng định mức"; }
    else return null;
  }
  const mauMoi = [...new Set((chiTiet || []).map((c) => maMau(c.ma_mau || c.mau)).filter(Boolean))], mauCu = new Set(ctCu.map((c) => maMau(c.ma_mau || c.mau)));
  const vaiMoi = (chiTiet || []).some((c) => c.ma_vai), ra = new Map(), them = (i) => ra.set(JSON.stringify([i.loai, i.ma, i.ten, i.mau, i.so_luong, i.don_vi]), i);
  for (const goc of dong) {
    // Bảng định mức chỉ ghi số mét, không ghi loại vải: vải chính lấy theo chất liệu khách đặt lần này.
    const i = laChinh(goc) && (doiVai || (!goc.ma && !goc.ten)) ? { ...goc, ma: "", ten: String(chatLieu || "").trim() } : goc;
    const chinh = laChinh(i), ds = dsMaMau(i.mau);
    if (chinh && vaiMoi) them({ ...i, ma: "", mau: "" }); // khách ghi mã vải lần này thì theo mã vải đó
    else if (chinh || laDayKeo(i)) them({ ...i, mau: "" });
    else if (ds.length && mauMoi.length && ds.some((m) => mauCu.has(m))) for (const m of mauMoi) them({ ...i, mau: m });
    else them(i);
  }
  const kq = [...ra.values()], nhieu = kq.filter((i) => laChinh(i) && kq.some((y) => y !== i && laChinh(y) && gon(y.ten) === gon(i.ten) && gon(y.ma) === gon(i.ma)));
  if (nhieu.length) return null; // đơn cũ mỗi màu một mức vải: không đoán màu mới theo mức nào
  return { dinh_muc: kq, tu };
}

// Đơn mới: định mức × số cái từng màu khách đặt, so với tồn kho. Chỉ báo, chưa trừ (trừ khi có sổ cắt).
async function nhuCau(d) {
  const ma = d.ma_hang || d.ten_sp || "này";
  if (!(Array.isArray(d.dinh_muc) && d.dinh_muc.length)) return "⚠ Mã " + ma + " chưa có định mức ở đơn cũ hay bảng định mức nên chưa tính được vải cần mua.";
  const cat = [...(d.chi_tiet || []).reduce((m, c) => m.set(khoaMau(c.mau || c.ma_mau), { mau: c.mau || c.ma_mau, so_cai: ((m.get(khoaMau(c.mau || c.ma_mau)) || {}).so_cai || 0) + c.so_luong }), new Map()).values()].filter((c) => c.so_cai > 0);
  if (!cat.length) {
    const n = d.tong_so_luong, dm = d.dinh_muc.filter((i) => i.so_luong > 0);
    if (!(n > 0)) return "⚠ Phiếu chưa có số lượng nên chưa tính được vải cần.";
    return ["VẬT TƯ CẦN CHO " + n + " CÁI:", ...dm.map((i) => "- " + ([i.ten, i.ma].filter(Boolean).join(" ") || "Vải chính") + ": " + so(i.so_luong * n) + " " + i.don_vi), "⚠ Chưa chia số cái theo màu nên chưa so được kho. " + (TAM_NGUNG ? "" : "Khi có sổ cắt, bot trừ kho theo màu cắt thật.")].join("\n");
  }
  const bangKeo = d.dinh_muc.some(laDayKeo) ? await db("mau_day_keo?select=ma_vai,ma_mau,ma_day_keo,ma_mau_day_keo,so_day,dk25,dk40,dk60,thay_the,gan_mau") : [];
  const { dong, bao } = tinhDong(d.dinh_muc, d.chi_tiet, cat, bangKeo), [ton, gc] = TAM_NGUNG ? [[], []] : await Promise.all([db("ton_kho?select=id,loai,ma_vai,ma_mau,ten,don_vi,ton"), db("vat_tu?select=id,ghi_chu&ghi_chu=like." + e("*Gọi khác:*"))]);
  ton.forEach((t) => { t.ghi_chu = (gc.find((g) => g.id === t.id) || {}).ghi_chu; });
  const lenKho = new Map(); // nhiều màu trên đơn có thể cùng rút một cuộn
  const gom = new Map();
  for (const l of dong) { const k = [gon(l.ma || l.ten), l.keo ? gon(l.keo.vai) : l.chu ? khoaMau(l.chu) : gon(l.mau), l.don_vi].join("|"), g = gom.get(k) || { ...l, luong: 0 }; g.luong += l.moi_cai * l.so_cai; gom.set(k, g); }
  const vaiDa = new Map();
  const ra = [...gom.values()].map((l) => {
    const dau = "- " + tenDong(l) + ": cần " + so(l.luong) + " " + l.don_vi;
    if (l.khach || (l.loai === "vai" && d.loai_don === "khach_dua_vai")) return dau + " (khách đưa vải)";
    if (TAM_NGUNG) return dau;
    const { v, loi, ung, thay = [], gan } = l.keo ? timKeo(ton, l.keo.can, vaiDa.get(l.keo.vai) || { ten: l.keo.vai }, bangKeo) : timVatTu(ton, l, d.chat_lieu);
    if (v && l.chinh) vaiDa.set(l.chu, v);
    if (!v) return dau + ", ⚠ " + loi + (ung && ung.length ? ": " + keRa(ung) + "?" : "");
    if (doiCap(l, v)) l.luong *= 2;
    if (donVi(v.don_vi) !== l.don_vi) return dau + ", kho tính bằng " + v.don_vi;
    const co = +v.ton - (lenKho.get(v.id) || 0), thieu = l.luong - Math.max(0, co);
    lenKho.set(v.id, (lenKho.get(v.id) || 0) + l.luong);
    return dau + ", kho còn " + so(co) + " (" + maDu(v) + ")" + (thieu > 0.005 ? " → ⚠ THIẾU " + so(thieu) + " " + l.don_vi + (thay.some((t) => +t.ton > 0) ? ", dây thay được: " + conThay(thay) : "") : " → đủ") + (gan ? " (gần màu, cần so mẫu)" : "");
  });
  return ["VẬT TƯ CẦN CHO ĐƠN (định mức × số khách đặt):", ...ra, ...bao.map((x) => x.replace(", chưa trừ", ", chưa tính").replace("mới trừ được phần khác", "mới tính được phần khác")), d.dinh_muc.every((i) => i.loai === "vai") && "(Mã này mới có định mức vải, chưa có ren và phụ liệu.)"].filter(Boolean).join("\n");
}

const conThay = (ds) => ds.filter((t) => +t.ton > 0).map((t) => maDu(t) + " còn " + so(+t.ton)).join(", ");
// Phiếu ghi "1 cặp" tăng đơ, mút mà kho đếm cái thì 1 cặp = 2 cái.
function doiCap(l, v) { if (l.don_vi !== "cặp" || donVi(v.don_vi) !== "cái") return false; l.moi_cai *= 2; l.don_vi = "cái"; return true; }
const tenDong = (l) => (l.keo ? [l.keo.can, "cho vải " + l.keo.vai] : [l.loai === "vai" ? l.ma || l.ten || "Vải chính" : [l.ten, l.ma].filter(Boolean).join(" "), l.chu || l.mau]).filter(Boolean).join(" ");

// Tìm vật tư trong kho: đúng mã + màu trước, vải thì tìm tiếp theo tên màu quen gọi. Không rõ thì trả lý do, không tạo mã mới.
function timVatTu(ds, d, goiY) {
  if (d.ma && !(d.chu && MA.test(d.chu))) {
    const r = ds.filter((v) => gon(v.ma_vai) === gon(d.ma) || gon(maDu(v)) === gon(d.ma) || maCu(v).includes(gon(d.ma))), mot = r.filter((v) => gon(maDu(v)) === gon(d.ma) || maCu(v).includes(gon(d.ma)) || gon(v.ma_mau) === gon(d.mau));
    if (mot.length === 1) return { v: mot[0] };
    if (!d.mau && r.length === 1) return { v: r[0] };
    if (!d.mau && r.length > 1) return { loi: "kho có nhiều màu, phiếu chưa ghi mã màu", ung: r };
  }
  if (d.loai === "vai") return timVai(ds, d.chu || d.mau, [d.ten, d.ma].some((x) => loaiVai(x).length) ? [d.ten, d.ma].join(" ") : String(goiY || ""));
  const cung = ds.filter((v) => v.loai === d.loai), r = d.ma ? [] : cung.filter((v) => gon(d.ten) && (gon(v.ten) === gon(d.ten) || gon(v.ma_vai) === gon(d.ten))), mot = d.mau ? r.filter((v) => gon(v.ma_mau) === gon(d.mau)) : r;
  if (mot.length === 1) return { v: mot[0] };
  // Kho chỉ có một dòng ren chung thì mọi loại ren trừ vào đó.
  if (d.loai === "ren" && cung.length === 1) return { v: cung[0] };
  let gan = mot;
  for (const t of [[d.ten, d.ma, d.mau], [d.ten, d.ma]]) for (const x of [t.filter(Boolean).join(" "), t.filter(Boolean).join(" ").replace(/^mút\s+/i, "")]) if (!gan.length) gan = timPhuLieu(cung, x);
  if (gan.length === 1) return { v: gan[0] };
  const con = gan.filter((v) => +v.ton > 0); // nhiều loại mà chỉ một loại còn hàng thì là loại đó
  if (con.length === 1) return { v: con[0] };
  return { loi: gan.length ? "kho có nhiều mã giống nhau, cần ghi rõ mã" : "kho chưa có mã này", ung: gan };
}

// Người gửi đã chỉ "đỏ 26 là G1179-26" thì nhớ lại, lần sau không hỏi nữa.
async function nhoTen(ds, l, v) {
  const goi = String(l.chu || "").replace(new RegExp(MA.source, "gi"), " ").replace(/[()=]/g, " ").replace(/\s+/g, " ").trim(), ten = [loaiVai(goi).length ? "" : loaiVai(v.ten)[0] || "", goi].filter(Boolean).join(" ");
  if (!goi || !tenMau(goi) || goiKhac(v).some((g) => tenMau(g) === tenMau(goi)) || timVai(ds, goi, v.ten).v === v) return;
  const cu = String(v.ghi_chu || "").split("\n").filter((x) => x && !x.startsWith("Gọi khác: "));
  v.ghi_chu = [...cu, "Gọi khác: " + [...goiKhac(v), ten].join("; ")].join("\n");
  await db("vat_tu?id=eq." + v.id, { method: "PATCH", body: { ghi_chu: v.ghi_chu } });
}

async function taoPhieu(row, dong) {
  const dau = "PX-" + row.ngay.slice(2).replace(/-/g, "") + "-";
  for (let lan = 0; ; lan++) {
    const cu = await db("phieu_kho?select=so_phieu&so_phieu=like." + e(dau + "*"));
    const lon = cu.reduce((m, p) => Math.max(m, +p.so_phieu.slice(dau.length) || 0), 0);
    let p;
    try { [p] = await db("phieu_kho", { method: "POST", headers: { Prefer: "return=representation" }, body: { ...row, so_phieu: dau + (lon + 1) } }); }
    catch (err) { if (lan >= 3 || !/duplicate key/.test(err.message)) throw err; continue; }
    try { await db("phieu_kho_dong", { method: "POST", body: dong.map((d) => ({ ...d, phieu_id: p.id })) }); return p; }
    catch (err) { await db("phieu_kho?id=eq." + p.id, { method: "DELETE" }); throw err; }
  }
}

// x = đơn trên bảng, d = bản đọc sổ cắt. Trả { giu: [lý do chưa trừ] } hoặc { text: báo cáo }. ep = người gửi đã xác nhận "đúng".
async function truKho(x, d, ma, ngay, ep) {
  const p = await layPhieu(x.id), tt = Object.assign({}, p.thong_tin), px = await phieuXuat(x.id), daCat = conHieuLuc(tt, px);
  const khoa = (c) => maMau(c.mau) + "|" + c.so_cai + "|" + (c.so_do || "") + "|" + (c.so_lop || 0);
  const daCo = [...daCat, ...(tt.cat_cho || [])].map(khoa), lap = [], moi = [];
  for (const c of catThat(d)) { const i = daCo.indexOf(khoa(c)); if (i >= 0) { daCo.splice(i, 1); lap.push(c); } else moi.push(c); }
  const cat = [...(tt.cat_cho || []), ...moi];
  if (!cat.length) return { text: lap.length ? "Sổ cắt này đã ghi cho đơn " + x.ma_don + " rồi, bot không trừ thêm lần nữa." : "", lap: true };
  const tongMoi = tongCai(daCat) + tongCai(cat);

  const giu = [];
  for (const c of moi) if (c.so_lop > 0 && c.so_do && c.so_lop * caiMoiLop(c.so_do) !== c.so_cai) giu.push(c.mau + ": " + c.so_lop + " lớp " + c.so_do + " không ra " + c.so_cai + " cái");
  const mauDon = new Set((p.chi_tiet || []).map((c) => maMau(c.ma_mau || c.mau)).filter(Boolean));
  if (mauDon.size) for (const c of moi) if (!mauDon.has(maMau(c.mau))) giu.push("màu " + (c.mau || "?") + " không có trong đơn");
  if (x.so_luong && tongMoi > x.so_luong * 1.05) giu.push("tổng cắt " + tongMoi + " cái nhiều hơn số đặt " + x.so_luong + " cái");
  const tay = px.filter((q) => !String(q.ghi_chu || "").includes(THEM) && !daCat.some((c) => c.phieu === q.id) && !((tt.da_cat || []).some((c) => c.phieu === q.id)));
  if (tay.length) giu.push("đơn đã có phiếu xuất kho lập tay " + tay.map((q) => q.so_phieu).join(", ") + ", trừ nữa có thể bị trùng");
  // Đơn đã cắt trước khi chốt tồn thì vải đã trừ trong file kho rồi, trừ nữa là trùng.
  if (!TAM_NGUNG && moi.length && !daCat.length) {
    const [g] = await db("don_hang?select=chang,tao_luc&id=eq." + x.id);
    if (g && g.chang >= 6 && String(g.tao_luc) < MOC_TON) giu.push("đơn này đã ở cột Đã cắt từ trước khi chốt tồn kho 27/12, vải có thể đã trừ rồi. Cắt từ ngày 28/12 trở đi thì mới trừ tiếp");
  }
  if (giu.length && !ep) return { giu };

  const dauBao = [x.ma_don + " · " + [x.san_pham, x.ten_khach].filter(Boolean).join(" · "),
    "Cắt thật: " + tongMoi + (x.so_luong ? " / đặt " + x.so_luong + " cái" + (tongMoi < x.so_luong ? " (thiếu " + (x.so_luong - tongMoi) + ")" : "") : " cái"),
    ...cat.map((c) => "- " + (c.mau || "Chưa rõ màu") + (c.so_do ? " " + c.so_do : "") + ": " + c.so_cai + " cái")];
  if (lap.length) dauBao.push("(Bỏ qua dòng đã trừ trước: " + lap.map((c) => c.mau + " " + c.so_cai).join(", ") + ")");
  const soCat = Math.max(tongMoi, daCat.length ? 0 : p.so_cat || 0);

  if (TAM_NGUNG) {
    await luuThongTin(x.id, { ...tt, da_cat: daCat, cat_cho: cat }, { so_cat: soCat });
    const n = await ghiSoCat(x, soCat);
    return { text: ["ĐÃ LƯU SỔ CẮT, CHƯA TRỪ KHO", ...dauBao, "Kho đang chờ nạp số tồn thật của xưởng. Nạp xong, số cắt này mới được trừ.", "Sai thì báo Quản lý sửa, đừng gửi lại.", n].filter(Boolean).join("\n") };
  }

  const clDon = (String(x.ghi_chu || "").match(/^Chất liệu: (.*)$/m) || [])[1] || "", chatLieu = loaiVai(d.chat_lieu).length || !clDon ? d.chat_lieu || "" : clDon;
  let dmTu = "";
  if (!(Array.isArray(p.dinh_muc) && p.dinh_muc.length)) {
    const ct = (p.chi_tiet || []).length ? p.chi_tiet : cat.map((c) => ({ mau: c.mau }));
    const c = await dinhMucCu(x.san_pham || d.ma_hang, ct, { boDon: x.id, chatLieu });
    if (c) { p.dinh_muc = c.dinh_muc; dmTu = c.tu; }
  }
  if (!(Array.isArray(p.dinh_muc) && p.dinh_muc.length)) {
    await luuThongTin(x.id, { ...tt, da_cat: daCat, cat_cho: cat }, { so_cat: soCat });
    const n = await ghiSoCat(x, soCat);
    return { text: ["ĐÃ GHI SỔ CẮT, CHƯA TRỪ KHO", ...dauBao, "⚠ Đơn này chưa có định mức 1 cái. Gửi Phiếu đầu vào, tick \"Bổ sung\", ghi " + x.ma_don + " và điền mục 3 là bot tự trừ.", n].filter(Boolean).join("\n") };
  }

  const bangKeo = p.dinh_muc.some(laDayKeo) ? await db("mau_day_keo?select=ma_vai,ma_mau,ma_day_keo,ma_mau_day_keo,so_day,dk25,dk40,dk60,thay_the,gan_mau") : [];
  const { dong, bao } = tinhDong(p.dinh_muc, p.chi_tiet, cat, bangKeo);
  const kho = await db("vat_tu?select=id,loai,ma_vai,ma_mau,ten,don_vi,ghi_chu"), ghi = [], hoi = [], vaiDa = new Map(), tonNay = dong.some((l) => l.loai !== "vai") ? await db("ton_kho?select=id,ton") : []; let sot = false; const khachVai = tt.loai_don === "khach_dua_vai";
  for (const t of tonNay) { const v = kho.find((y) => y.id === t.id); if (v) v.ton = +t.ton; }
  for (const l of dong) {
    const nhan = tenDong(l); let luong = tron(l.moi_cai * l.so_cai), tinh = so(l.moi_cai) + " × " + l.so_cai + " = " + so(luong) + " " + l.don_vi;
    if (l.khach || (khachVai && l.loai === "vai")) { bao.push("- " + nhan + ": " + tinh + " (vải khách đưa, không trừ kho mình)"); continue; }
    let { v, loi, ung = [], thay = [], gan } = l.keo ? timKeo(kho, l.keo.can, vaiDa.get(l.keo.vai) || { ten: l.keo.vai }, bangKeo) : timVatTu(kho, l, chatLieu);
    // Dây đúng số không đủ mà có dây thay đủ: xưởng lấy dây nào thì chỉ người gửi biết, nên hỏi.
    if (v && l.keo) { const can = l.moi_cai * l.so_cai, du = thay.filter((t) => +t.ton >= can); if (+v.ton < can && du.length) { loi = "dây " + maDu(v) + " kho còn " + so(+v.ton) + ", không đủ; dây thay được: " + conThay(du); v = null; } else v.ton -= can; }
    if (v && l.chinh) vaiDa.set(l.chu, v);
    if (loi && l.chinh) hoi.push(nhan + ": " + loi + (ung.length ? ", là " + keRa(ung) + "?" : "") + " (nhắn VD: " + (l.chu || l.mau) + " là " + (ung.length ? maDu(ung[0]) : "G1179-26") + ")");
    if (loi) { sot = true; bao.push("⚠ " + nhan + ": " + loi + (ung.length ? " (" + keRa(ung) + ")" : "") + ", chưa trừ " + so(luong) + " " + l.don_vi + "."); continue; }
    if (doiCap(l, v)) { luong = tron(l.moi_cai * l.so_cai); tinh = so(l.moi_cai) + " × " + l.so_cai + " = " + so(luong) + " cái"; }
    if (donVi(v.don_vi) !== l.don_vi) { sot = true; bao.push("⚠ " + nhan + ": kho tính bằng " + v.don_vi + " mà định mức ghi " + l.don_vi + ", chưa trừ."); continue; }
    ghi.push({ v, l, nhan: nhan + " → " + maDu(v) + (l.loai !== "vai" ? " (" + String(v.ten || "").trim() + (gan ? ", gần màu, cần so mẫu" : "") + ")" : ""), tinh, luong, so_cai: l.so_cai });
  }
  if (hoi.length && !ep) return { giu: hoi };
  for (const g of ghi) if (g.l.chu && MA.test(g.l.chu)) await nhoTen(kho, g.l, g.v).catch((err) => console.error("NHO TEN VAI LOI", err.message));
  if (!tt.loai_don && ghi.some((g) => g.v.loai === "vai")) bao.push("(Đơn chưa ghi vải của ai, bot đang tính là vải VAN-SILK.)");
  let phieu = null;
  if (ghi.length) phieu = await taoPhieu({ loai: "xuat", ngay, don_id: x.id, ma_hang: d.ma_hang || null, ghi_chu: "Bot Zalo · " + ma + " · Sổ cắt: " + cat.map((c) => c.mau + " " + c.so_cai).join("; ") },
    ghi.map((g) => ({ vat_tu_id: g.v.id, so_luong: g.luong, so_sp: g.so_cai })));
  try {
    await luuThongTin(x.id, { ...tt, da_cat: [...daCat, ...cat.map((c) => ({ ...c, phieu: phieu ? phieu.id : null }))], cat_cho: [] }, { so_cat: soCat, ...(dmTu && { dinh_muc: p.dinh_muc }) });
  } catch (err) { if (phieu) await db("phieu_kho?id=eq." + phieu.id, { method: "DELETE" }); throw err; } // không nhớ được đã trừ thì gỡ phiếu, tránh trừ hai lần
  // Từ đây đã trừ xong: lỗi phụ chỉ báo, không ném ra kẻo người gửi làm lại.
  const cuoi = [];
  try { const n = await ghiSoCat(x, soCat); if (n) cuoi.push(n); } catch (err) { console.error("GHI SO CAT LOI", err.message); cuoi.push("⚠ Kho đã trừ, nhưng chưa ghi được số cắt lên bảng đơn."); }
  let ton = [];
  if (ghi.length) ton = await db("ton_kho?select=id,ton&id=in.(" + [...new Set(ghi.map((g) => g.v.id))].join(",") + ")").catch(() => []);
  const con = (g) => { const t = ton.find((y) => y.id === g.v.id); return !t ? "" : +t.ton < 0 ? " · ⚠ kho âm " + so(-t.ton) : " · còn " + so(+t.ton); };
  const trai = cat.reduce((t, c) => t + (c.met_lop > 0 && c.so_lop > 0 ? c.met_lop * c.so_lop : 0), 0), duMet = cat.every((c) => c.met_lop > 0 && c.so_lop > 0);
  const dmVai = p.dinh_muc.filter((i) => i.loai === "vai" && (typeof i.vai_chinh === "boolean" ? i.vai_chinh : !/LOT/.test(gon(i.ten))));
  if (duMet && dmVai.length === 1 && donVi(dmVai[0].don_vi) === "m") {
    const chuanMet = dmVai[0].so_luong * tongCai(cat), lech = trai - chuanMet;
    cuoi.push("Sổ cắt trải " + so(trai) + " m, định mức " + so(chuanMet) + " m" + (Math.abs(lech) < 0.05 ? ", khớp." : ": " + (lech > 0 ? "dùng HƠN " : "dùng ÍT hơn ") + so(Math.abs(lech)) + " m."));
  }
  return { text: [phieu ? "ĐÃ TRỪ KHO · phiếu " + phieu.so_phieu : "ĐÃ GHI SỔ CẮT, không có gì trừ kho", ...dauBao, ghi.length && "Trừ kho (định mức" + (dmTu ? " theo " + dmTu : "") + " × số cái cắt):", ...ghi.map((g) => "- " + g.nhan + ": " + g.tinh + con(g)), ...bao, sot && "Món chưa trừ thì nhắn, VD: trừ thêm " + x.ma_don + " DK2561 30, MÓC 8-9 60", ...cuoi,
    phieu && "Sai thì nhắn: huỷ " + phieu.so_phieu].filter(Boolean).join("\n") };
}

// "trừ thêm DH… DK2561 30, MÓC 8-9 60": món bot chưa tự nhận ra thì người gửi chỉ đúng mã trong kho + số lượng.
async function truThem(maDon, chu, ma, ngay) {
  const [x] = await db("don_hang?select=id,ma_don,san_pham&ma_don=eq." + e(maDon));
  if (!x) return "Không thấy đơn " + maDon + ".";
  const kho = await db("vat_tu?select=id,ma_vai,ma_mau,ten,don_vi"), ghi = [], loi = [];
  for (const m of chu.split(/,\s+|;|\n/).map((t) => t.trim()).filter(Boolean)) {
    const k = m.match(/^(.+?)\s+(\d+(?:[.,]\d+)?)\s*(m|cái|sợi|cặp)?$/i), sl = k ? +k[2].replace(",", ".") : 0, v = k ? kho.filter((y) => gon(maDu(y)) === gon(k[1])) : [];
    if (!(sl > 0)) loi.push(m + ": chưa rõ số lượng"); else if (v.length !== 1) loi.push(k[1] + ": kho không có mã này"); else ghi.push({ v: v[0], sl });
  }
  if (loi.length || !ghi.length) return "Chưa trừ gì. " + (loi.join("; ") || "Chưa ghi mã nào") + ".\nNhắn VD: trừ thêm " + x.ma_don + " DK2561 30, MÓC 8-9 60";
  const p = await taoPhieu({ loai: "xuat", ngay, don_id: x.id, ma_hang: maHang(x.san_pham) || null, ghi_chu: "Bot Zalo · " + ma + THEM + ghi.map((g) => maDu(g.v) + " " + so(g.sl)).join("; ") }, ghi.map((g) => ({ vat_tu_id: g.v.id, so_luong: g.sl })));
  const ton = await db("ton_kho?select=id,ton&id=in.(" + ghi.map((g) => g.v.id).join(",") + ")").catch(() => []);
  return ["ĐÃ TRỪ THÊM · phiếu " + p.so_phieu + " · " + x.ma_don, ...ghi.map((g) => { const t = ton.find((y) => y.id === g.v.id); return "- " + maDu(g.v) + " (" + (g.v.ten || "") + "): " + so(g.sl) + " " + g.v.don_vi + (t ? " · còn " + so(+t.ton) : ""); }), "Sai thì nhắn: huỷ " + p.so_phieu].join("\n");
}

// "huỷ PX-…": gỡ phiếu xuất do chính người này gửi qua bot trong 24 giờ, kho cộng lại như cũ.
async function huyPhieu(soPhieu, ma, moc) {
  const [p] = await db("phieu_kho?select=id,so_phieu,don_id,ghi_chu,tao_luc,loai&so_phieu=eq." + e(soPhieu));
  if (!p) return "Không thấy phiếu " + soPhieu + ".";
  if (p.loai !== "xuat" || !String(p.ghi_chu || "").startsWith("Bot Zalo · " + ma + " · ") || p.tao_luc < moc) return "Phiếu " + soPhieu + " không phải phiếu bạn vừa gửi qua bot trong 24 giờ nên bot không tự huỷ. Báo Quản lý xử lý ở trang Kho.";
  await db("phieu_kho?id=eq." + p.id, { method: "DELETE" });
  if (p.don_id) {
    const q = await layPhieu(p.don_id), con = conHieuLuc(q.thong_tin, await phieuXuat(p.don_id)), tong = tongCai(con);
    await luuThongTin(p.don_id, { ...q.thong_tin, da_cat: con }, { so_cat: tong || null });
    await ghiSoCat({ id: p.don_id }, tong);
  }
  return "Đã huỷ phiếu " + soPhieu + ", kho cộng lại như trước. Gửi lại ảnh sổ cắt đúng để bot trừ lại.";
}

// Phiếu chỉ ghi "Vải chính 3 m" mà đơn có đúng một chất liệu thì vải chính là chất liệu đó.
function ganVai(dinhMuc, chatLieu) {
  const c = String(chatLieu || "").trim();
  return !c || /[,;+/&]/.test(c) ? dinhMuc : dinhMuc.map((i) => laChinh(i) && !i.ma && !gon(tenGoc(i.ten).replace(/^vải$/i, "")) ? { ...i, ten: c } : i);
}

module.exports = { ganVai, dinhMucCu, nhuCau, truKho, truThem, huyPhieu, catThat, tongCai, phieuXuat };
