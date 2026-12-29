// Đọc 3 link Google Sheet (khách hàng, nhà cung cấp, vệ tinh) rồi so với app: ai mới thì thêm, ô nào Sheet vừa đổi thì sửa.
// Không bao giờ xoá ai. Ô người ta sửa trên app được giữ, trừ khi chính ô đó đổi trên Sheet.
const bo = (s) => String(s == null ? "" : s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D");
const gon = (s) => bo(s).toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();
const chu = (v) => String(v == null ? "" : v).replace(/\u00a0/g, " ").replace(/[ \t]+/g, " ").trim();
const DAU = /[\u0300\u0301\u0303\u0309\u0323]/g;
const coDau = (s) => gon(s) + "|" + (chu(s).normalize("NFD").match(DAU) || []).join(""); // Thùy, Thúy, Thủy là ba người

// Sheet hay nuốt số 0 đầu khi ô là dạng số: 912345678 → 0912345678. Trả { sdt, la } (la = số lạ, cần xem lại)
function dienThoai(v) {
  const t = chu(v), so = typeof v === "number" ? String(Math.round(v)) : t.replace(/[\s.]/g, "");
  if (!t) return { sdt: "" };
  if (/^\d+$/.test(so)) { const s = so[0] === "0" ? so : "0" + so; return { sdt: s, la: !/^0\d{9}$/.test(s) && !/^02\d{9}$/.test(s) }; }
  return { sdt: t };
}
// Chỉ nhận mã số thuế doanh nghiệp (10 số, có thể kèm -001). Số căn cước cá nhân không đưa lên app.
function maSoThue(v) { const s = chu(v).replace(/[\s.]/g, ""); return /^\d{10}(-\d{3})?$/.test(s) ? s : ""; }

function bang(o, can) {
  const h = o.findIndex((r) => can.every((re) => r.some((c) => re.test(gon(c))))); if (h < 0) throw new Error("Không thấy dòng tiêu đề trong Sheet, có thể tên cột đã đổi.");
  const dau = o[h].map(gon);
  return { cot: (re) => dau.findIndex((c) => re.test(c)), hang: o.slice(h + 1).map((r, i) => ({ r, so: h + i + 2 })) };
}
const lay = (r, i) => (i < 0 ? "" : r[i]);
const KHONG = /^KHONG (NHAN|HD|HOA DON|LAY HD|LAY HOA DON)$/;

function docKhach(o) {
  const b = bang(o, [/^MA KH/, /^KHACH HANG/]), c = { ma: b.cot(/^MA KH/), ten: b.cot(/^KHACH HANG/), nhan: b.cot(/^NHAN/), hd: b.cot(/^TEN HKD/), dc: b.cot(/^DIA CHI$/), mst: b.cot(/^MA SO THUE/), sdt: b.cot(/DIEN THOAI/), mail: b.cot(/^G?E?MAIL/), giao: b.cot(/^DIA CHI GIAO/) };
  const ds = [], bao = [];
  for (const { r } of b.hang) {
    const ma = chu(lay(r, c.ma)).toUpperCase(), ten = chu(lay(r, c.ten)); if (!ma || !ten) continue;
    const p = dienThoai(lay(r, c.sdt)), nhan = chu(lay(r, c.nhan)), hd = chu(lay(r, c.hd)).replace(/\s*-\s*$/, "");
    const cu = ds.find((x) => gon(x.ten) === gon(ten) && x.sdt === p.sdt && p.sdt);
    if (cu) { bao.push(`${ma} trùng ${cu.ma} (${ten}, cùng số điện thoại), chỉ giữ ${cu.ma}`); continue; }
    if (p.la) bao.push(`${ma} ${ten}: số điện thoại ${chu(lay(r, c.sdt))} không đúng 10 số`);
    ds.push({ ma, ten, nhan: KHONG.test(gon(nhan)) ? "" : nhan, ten_hd: KHONG.test(gon(hd)) ? "" : hd, dia_chi: chu(lay(r, c.dc)), mst: maSoThue(lay(r, c.mst)), sdt: p.sdt, email: chu(lay(r, c.mail)), dia_chi_giao: chu(lay(r, c.giao)), ghi_chu: [nhan, hd].some((x) => /^KHONG (HD|HOA DON|LAY)/.test(gon(x))) ? "Không lấy hoá đơn" : "" });
  }
  return { ds, bao };
}

const NHOM = [[/^VAI/, "Vải"], [/^REN/, "Ren"], [/^DAY KEO/, "Dây kéo"], [/^CHI/, "Chỉ, tơ sợi"], [/^NHAN MAC/, "Nhãn mác"], [/^MUT/, "Mút, tăng đơ, móc, nút"], [/^BANG KEO/, "Băng keo"], [/^THUN/, "Thun"], [/^KEO/, "Keo giấy, keo mùng"], [/^PHU LIEU/, "Phụ liệu khác"]];
function docNcc(o) {
  const b = bang(o, [/^NHOM SAN PHAM/, /^TEN NHA CUNG CAP/]), c = { nhom: b.cot(/^NHOM/), ten: b.cot(/^TEN NHA/), hang: b.cot(/^SAN PHAM/), gia: b.cot(/^DON GIA/), dc: b.cot(/^DIA CHI/), sdt: b.cot(/DIEN THOAI/), gc: b.cot(/^GHI CHU/) };
  const ds = [], bao = [];
  for (const { r, so } of b.hang) {
    const n = gon(lay(r, c.nhom)), ten = chu(lay(r, c.ten)), hang = chu(lay(r, c.hang)).replace(/\s*\n\s*/g, " / ");
    if (/LOAI TRU/.test(n)) continue;
    if (!ten) { if (hang) bao.push(`Dòng ${so} (${hang}): chưa có tên nhà cung cấp`); continue; }
    if (ds.some((x) => gon(x.ten) === gon(ten))) { bao.push(`Dòng ${so}: ${ten} trùng tên dòng trên, đã bỏ qua`); continue; }
    const p = dienThoai(lay(r, c.sdt)), nhom = (NHOM.find(([re]) => re.test(n)) || [0, chu(lay(r, c.nhom))])[1], g = lay(r, c.gia);
    if (p.la) bao.push(`${ten}: số điện thoại ${p.sdt} không đúng, cần xem lại`);
    ds.push({ ten, nhom, mat_hang: hang || nhom, gia_tham_khao: typeof g === "number" ? Math.round(g < 1000 ? g * 1000 : g).toLocaleString("vi-VN") : chu(g).replace(/\s*\n\s*/g, " / ").replace(/^-$/, ""), dia_chi: chu(lay(r, c.dc)), sdt: p.sdt, ghi_chu: chu(lay(r, c.gc)) });
  }
  return { ds, bao };
}

const boGoi = (s) => chu(s).replace(/^(chị|anh|cô|c|a)\s+/iu, "");
function docVeTinh(o) {
  const b = bang(o, [/^DON VI GIA CONG/, /DIEN THOAI/]), c = { goi: b.cot(/^DON VI/), tho: b.cot(/^NGUOI/), gio: b.cot(/^SO GIO/), sl: b.cot(/^SO LUONG/), diem: b.cot(/^DANH GIA/), dc: b.cot(/^DIA CHI/), sdt: b.cot(/DIEN THOAI/) };
  const so = (v) => { if (typeof v === "number") return v; const t = chu(v); if (!t) return null; const n = parseFloat(t.replace(/^(\d{1,3})(\.\d{3})+$/, (x) => x.replace(/\./g, "")).replace(",", ".")); return isFinite(n) ? n : null; };
  if (c.gio < 0) { c.gio = c.sl; c.sl = -1; } // 29/12/2026 Sếp ghi số giờ vào cột "Số lượng trung bình", tên cột chưa đổi
  const ds = [], bao = [];
  for (const { r } of b.hang) {
    const goi = chu(lay(r, c.goi)); if (!goi) continue;
    const p = dienThoai(lay(r, c.sdt)), sl = so(lay(r, c.sl)), diem = so(lay(r, c.diem));
    if (p.la) bao.push(`${goi}: số điện thoại ${p.sdt} không đúng 10 số`);
    ds.push({ goi, sdt: p.sdt, dia_chi: chu(lay(r, c.dc)), so_tho: chu(lay(r, c.tho)).replace(/^0$/, ""), so_gio: so(lay(r, c.gio)) || null, sl_trung_binh: sl ? Math.round(sl) : null, diem: diem || null });
  }
  return { ds, bao };
}

const trong = (v) => v == null || v === "";
// Ô nào cần ghi: Sheet đổi so với lần trước thì theo Sheet; lần đầu gặp thì chỉ điền ô còn trống (đè = true thì theo Sheet luôn).
function oDoi(moi, cu, cot, de) {
  const p = {}, truoc = cu.nguon_sheet;
  for (const k of cot) {
    if (trong(moi[k]) || String(moi[k]) === String(cu[k] == null ? "" : cu[k])) continue;
    if (truoc ? String(truoc[k] == null ? "" : truoc[k]) !== String(moi[k]) : trong(cu[k]) || (de && de(k, moi[k], cu[k]))) p[k] = moi[k];
  }
  return p;
}
const khac = (a, b) => JSON.stringify(Object.entries(a || {}).sort()) !== JSON.stringify(Object.entries(b || {}).sort());
const sach = (r) => Object.fromEntries(Object.entries(r).filter(([, v]) => !trong(v)));
const soNha = (s) => (bo(s).match(/\d+[A-Za-z]?(\/\d+[A-Za-z]?)*/) || [""])[0].toUpperCase();

function ghep(loai, doc, cu) {
  const them = [], sua = [], bao = [...doc.bao], dung = new Set();
  const day = (x, m, p) => { dung.add(x.id); const n = sach(m); if (khac(n, x.nguon_sheet)) p.nguon_sheet = n; if (Object.keys(p).length) sua.push({ id: x.id, p, x }); };
  if (loai === "khach") {
    const coTen = new Set(cu.map((x) => gon(x.ten))), COT = ["nhan", "ten_hd", "dia_chi", "mst", "sdt", "email", "dia_chi_giao", "ghi_chu"];
    for (const m of [...doc.ds].reverse()) { // trùng tên khác người: dòng mới nhất giữ tên trơn, dòng cũ kèm nhãn
      const x = cu.find((k) => k.ma === m.ma) || cu.find((k) => !k.ma && gon(k.ten) === gon(m.ten));
      const goi = [m.nhan, m.ten].filter((t) => t && (!x || gon(t) !== gon(x.ten)) && (x || t !== m.ten));
      if (x) {
        const p = oDoi(m, x, COT), tk = x.ten_khac || [], daCo = new Set([x.ten, ...tk].map(gon));
        const moiTen = x.nguon_sheet && x.nguon_sheet.ten === m.ten ? [] : goi.filter((t) => !daCo.has(gon(t)) && !coTen.has(gon(t))); // đổi tên trên Sheet thì thành tên gọi khác, đơn cũ vẫn khớp
        if (!x.ma) p.ma = m.ma; if (moiTen.length) p.ten_khac = [...tk, ...moiTen];
        day(x, m, p); continue;
      }
      let ten = m.ten; if (coTen.has(gon(ten))) { ten = `${m.ten} (${m.nhan || m.ma})`; bao.push(`Có hai khách tên ${m.ten}: ${m.ma} đang ghi là "${ten}"`); }
      coTen.add(gon(ten)); them.unshift({ ...sach(m), ten, ten_khac: goi.filter((t) => gon(t) !== gon(ten)), nguon_sheet: sach(m) });
    }
  } else if (loai === "ncc") {
    for (const m of doc.ds) {
      const x = cu.find((k) => [k.ten, (k.nguon_sheet || {}).ten, ...(k.ten_khac || [])].some((t) => t && gon(t) === gon(m.ten)));
      if (x) day(x, m, oDoi(m, x, ["nhom", "mat_hang", "gia_tham_khao", "dia_chi", "sdt", "ghi_chu"])); else them.push({ ...sach(m), nguon_sheet: sach(m) });
    }
  } else {
    const con = cu.filter((v) => !/Không dùng/i.test(v.ghi_chu || "")), nhan = (v) => (String(v.ghi_chu || "").match(/Nhãn (?:Trello|Sheet): ([^.\n]+)/i) || ["", ""])[1];
    const ro = (f) => (m) => { const d = con.filter((v) => !dung.has(v.id) && f(v, m)); return d.length === 1 ? d[0] : null; }, chon = new Map();
    const chuCuoi = (v, m) => [chu(v.ten).split(" ").pop(), chu(v.ten).split(" ")[0]].some((t) => coDau(t) === coDau(boGoi(m.goi).replace(/\(.*/, "")));
    for (const f of [ // chắc trước, đoán sau; đoán theo tên thì phải trùng số nhà hoặc trên app chưa có gì
      ro((v, m) => (v.nguon_sheet || {}).goi && gon(v.nguon_sheet.goi) === gon(m.goi)),
      ro((v, m) => [v.ten, nhan(v)].some((t) => t && coDau(boGoi(t)) === coDau(boGoi(m.goi)))),
      ro((v, m) => m.sdt && v.sdt === m.sdt),
      ro((v, m) => chuCuoi(v, m) && (soNha(m.dia_chi) ? soNha(v.dia_chi).startsWith(soNha(m.dia_chi)) : false)),
      ro((v, m) => chuCuoi(v, m) && !v.sdt && !v.dia_chi),
    ]) for (const m of doc.ds) if (!chon.has(m)) { const v = f(m); if (v) { chon.set(m, v); dung.add(v.id); } }
    let so = Math.max(0, ...cu.map((v) => +(String(v.ma || "").match(/^XM(\d+)$/) || [0, 0])[1]));
    for (const m of doc.ds) {
      const v = chon.get(m), ten = boGoi(m.goi);
      if (!v) { them.push({ ...sach({ ...m, goi: "" }), ma: "XM" + ++so, ten: ten[0].toUpperCase() + ten.slice(1), ghi_chu: "Thêm tự động theo link Sheet. Chưa có họ tên đầy đủ.", nguon_sheet: sach(m) }); continue; }
      const trung = m.sdt && con.find((k) => k.id !== v.id && k.sdt === m.sdt && k.dang_lam !== false);
      if (trung) bao.push(`${v.ma} ${v.ten} cùng số điện thoại với ${trung.ma} ${trung.ten}, có thể là một người`);
      const p = oDoi(m, v, ["sdt", "dia_chi", "so_tho", "so_gio", "sl_trung_binh", "diem"], (k, a, b) => k !== "dia_chi" || !soNha(a) || !String(soNha(b)).startsWith(soNha(a)));
      const cuGiu = ["sdt", "dia_chi"].filter((k) => p[k] && v[k]).map((k) => (k === "sdt" ? "Số cũ: " : "Địa chỉ cũ: ") + v[k]);
      if (cuGiu.length) p.ghi_chu = [v.ghi_chu, ...cuGiu].filter(Boolean).join("\n");
      day(v, m, p);
    }
  }
  return { them, sua, bao };
}
const DOC = { khach: docKhach, ncc: docNcc, ve_tinh: docVeTinh }, BANG = { khach: "khach_hang", ncc: "nha_cung_cap", ve_tinh: "ve_tinh" };
module.exports = { DOC, BANG, ghep, dienThoai, maSoThue };
