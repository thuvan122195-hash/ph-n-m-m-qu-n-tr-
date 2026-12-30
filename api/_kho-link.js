// Kho theo link Google Sheet "Xuất nhập tháng 12" (Sếp dặn 29/12/2026: kho chỉnh trên link thì app theo cho đúng).
// Lấy từ link: tồn cuối ngày 27/12 (đầu kỳ + nhập − xuất) và hàng NHẬP từ 28/12. Hàng XUẤT từ 28/12 do bot trừ theo sổ cắt × định mức,
// link có ghi xuất thì chỉ so và báo lệch, không trừ thêm lần nữa.
const { db } = require("./_db");
const { maCu } = require("./_ten-vai");
const THANG = "12/2026", MOC = 27, NAM_THANG = "2026-12-", DAU_KY = "PN-261228-1", NGUON = "Kiểm kho theo link";
const chu = (v) => String(v == null ? "" : v).normalize("NFC").replace(/\s+/g, " ").trim();
const bo = (s) => chu(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toUpperCase();
const tron = (n) => Math.round(n * 100) / 100;
const so = (v) => { if (typeof v === "number") return isFinite(v) ? v : 0; const t = chu(v); if (!t) return 0; const n = +t.replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", "."); return isFinite(n) ? n : NaN; };
const BO_QUA = /^(VAI KHACH DUA|VAI MAU|KEO VAI TRANG|VAI TO CHAU( XAMS005-3)?|VAI LOT|VAI KT)$/; // dòng không phải một cuộn vải cụ thể

// tabs = { tên trang: [[ô…]…] } → [{ loai, ma_vai, ma_mau, ten, don_vi, dau, nhap: {ngày: số}, xuat: số }]
function docKho(tabs) {
  const ten = Object.keys(tabs), tong = ten.find((t) => /^TON KHO TONG/.test(bo(t)));
  if (!tong) throw new Error("Không thấy trang Tồn kho tổng.");
  const o = tabs[tong], h = o.findIndex((r) => bo(r[0]) === "TEN SAN PHAM" && bo(r[1]) === "MA SAN PHAM");
  if (h < 0 && !o.length) throw new Error("Trang Tồn kho tổng trống.");
  if (!o.slice(0, 3).some((r) => r.some((c) => chu(c).includes(THANG)))) throw new Error("Link không còn là bảng tháng " + THANG + ", chưa đụng gì tới kho.");
  const bao = [], xuat = new Map(), xuatMoi = new Map();
  for (const t of ten) if (t !== tong) for (const r of tabs[t]) {
    const ma = bo(r[1]); if (!ma || ma === "MA SAN PHAM" || /NHAT KY|DAY KEO .*VAI|BANG DAY KEO|VAI - DAY KEO/.test(bo(t))) continue;
    for (let d = 1; d <= 31; d++) { const n = so(r[1 + d]); if (n) (d <= MOC ? xuat : xuatMoi).set(ma, ((d <= MOC ? xuat : xuatMoi).get(ma) || 0) + n); }
  }
  const ds = [], thay = new Set();
  for (const r of o.slice(h + 1)) {
    const tenSp = chu(r[0]), ma = chu(r[1]).toUpperCase(), nhom = bo(r[2]);
    if (!tenSp || !ma || /^CONG CU/.test(nhom) || BO_QUA.test(bo(tenSp))) continue;
    const k = bo(ma), loai = nhom === "VAI" ? "vai" : nhom === "REN" ? "ren" : "phu_lieu", m = loai === "vai" && ma.match(/^([A-Z]*\d+)-(\d+[A-Z]?)$/);
    if (thay.has(k)) { bao.push(ma + " có hai dòng trên link, chỉ lấy dòng đầu"); continue; } thay.add(k);
    const nhap = {}; let dau = so(r[3]) - (xuat.get(k) || 0), hong = isNaN(so(r[3]));
    for (let d = 1; d <= 31; d++) { const n = so(r[3 + d]); if (isNaN(n)) hong = true; else if (d <= MOC) dau += n; else if (n > 0) nhap[d] = tron(n); }
    if (hong || isNaN(dau)) { bao.push(ma + ": có ô không phải số, bỏ qua dòng này"); continue; }
    dau = tron(dau); if (dau < 0) bao.push(ma + " " + tenSp + ": tồn trên link đang âm " + -dau + ", app để 0");
    ds.push({ loai, ma_vai: m ? m[1] : ma, ma_mau: m ? m[2] : "", ten: tenSp, don_vi: loai !== "phu_lieu" || /^(THUN|KEO MUNG)/.test(nhom) ? "m" : "cái", dau: Math.max(0, dau), nhap, xuat: tron(xuatMoi.get(k) || 0) });
  }
  if (ds.length < 100) throw new Error("Link chỉ đọc được " + ds.length + " mã, có thể bảng bị xoá bớt, chưa đụng gì tới kho.");
  return { ds, bao };
}

async function ghiPhieu(so_phieu, ngay, ghi_chu, can) { // can: Map vat_tu_id → số lượng; chỉ sửa dòng nào khác
  let [p] = await db("phieu_kho?select=id,phieu_kho_dong(id,vat_tu_id,so_luong)&so_phieu=eq." + so_phieu);
  if (!p) { if (!can.size) return 0; [p] = await db("phieu_kho", { method: "POST", headers: { Prefer: "return=representation" }, body: { loai: "nhap", ngay, so_phieu, ncc: NGUON, ghi_chu } }); p.phieu_kho_dong = []; }
  const cu = p.phieu_kho_dong; let doi = 0;
  const them = [...can].filter(([id]) => !cu.some((d) => d.vat_tu_id === id)).map(([vat_tu_id, so_luong]) => ({ phieu_id: p.id, vat_tu_id, so_luong }));
  if (them.length) { await db("phieu_kho_dong", { method: "POST", body: them }); doi += them.length; }
  for (const d of cu) {
    const n = can.get(d.vat_tu_id);
    if (n === undefined) await db("phieu_kho_dong?id=eq." + d.id, { method: "DELETE" }); else if (Math.abs(n - d.so_luong) > 0.004) await db("phieu_kho_dong?id=eq." + d.id, { method: "PATCH", body: { so_luong: n } }); else continue;
    doi++;
  }
  return doi;
}

async function napKho(tabs) {
  const { ds, bao } = docKho(tabs), khoa = (v) => v.ma_vai + "|" + (v.ma_mau || "");
  const cot = "vat_tu?select=id,ma_vai,ma_mau,ten,ghi_chu", dsCo = await db(cot), co = new Map(dsCo.map((v) => [khoa(v), v]));
  // Link còn ghi mã trước khi đổi (18501-12) thì vẫn là cuộn đó, không tạo cuộn mới, không đổi tên lại.
  const cu = new Set(); for (const x of ds) if (!co.has(khoa(x))) { const m = bo(x.ma_vai + x.ma_mau).replace(/[^A-Z0-9]/g, ""), v = dsCo.find((y) => maCu(y).includes(m)); if (v) { co.set(khoa(x), v); cu.add(x); } }
  const moi = ds.filter((x) => !co.has(khoa(x)));
  if (moi.length) { await db("vat_tu", { method: "POST", body: moi.map(({ loai, ma_vai, ma_mau, ten, don_vi }) => ({ loai, ma_vai, ma_mau, ten, don_vi })) }); for (const v of await db(cot)) co.set(khoa(v), v); }
  for (const x of ds) { x.id = co.get(khoa(x)).id; if (!cu.has(x) && co.get(khoa(x)).ten !== x.ten) await db("vat_tu?id=eq." + x.id, { method: "PATCH", body: { ten: x.ten } }); }
  let doi = await ghiPhieu(DAU_KY, NAM_THANG + "28", "Tồn cuối ngày 27/12/2026 theo link kho. Mã đang âm trên link để 0.", new Map(ds.filter((x) => x.dau > 0).map((x) => [x.id, x.dau])));
  for (let d = MOC + 1; d <= 31; d++) doi += await ghiPhieu("PN-LINK-2612" + d, NAM_THANG + d, "Hàng nhập ngày " + d + "/12 kho ghi trên link.", new Map(ds.filter((x) => x.nhap[d]).map((x) => [x.id, x.nhap[d]])));
  const daXuat = new Map();
  for (const p of await db("phieu_kho?select=phieu_kho_dong(vat_tu_id,so_luong)&loai=eq.xuat&ngay=gte." + NAM_THANG + (MOC + 1) + "&ngay=lte." + NAM_THANG + "31")) for (const l of p.phieu_kho_dong) daXuat.set(l.vat_tu_id, (daXuat.get(l.vat_tu_id) || 0) + +l.so_luong);
  for (const x of ds) { const a = tron(daXuat.get(x.id) || 0); if (x.xuat && Math.abs(a - x.xuat) > 0.5) bao.push(`${x.ten}: link ghi xuất từ 28/12 là ${x.xuat}, bot đã trừ ${a}, cần xem lại`); }
  await db("danh_ba_nguon?loai=eq.kho", { method: "PATCH", body: { so_dong: ds.length, lan_cuoi: new Date().toISOString(), bao: bao.slice(0, 40) }, headers: { Prefer: "return=minimal" } });
  return { loai: "kho", tong: ds.length, them: moi.length, sua: doi, bao: bao.length };
}
module.exports = { docKho, napKho, DAU_KY, NGUON };
