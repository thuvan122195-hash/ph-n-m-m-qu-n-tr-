// Đọc Google Sheet "GIÁ GIA CÔNG" (mảng ô của từng tab) → giá gia công theo mã hàng + định mức nguyên liệu 1 cái.
// Không tự chọn khi một mã có nhiều mức: việc chọn nằm ở hàm gia_theo_bang() trong Supabase, mã nhiều mức thì để kế toán bấm.
const boDau = (s) => String(s == null ? "" : s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D");
const gon = (s) => boDau(s).toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();
const maHang = (s) => (gon(s).replace(/ /g, "").match(/^[A-Z]{2,6}\d+/) || [""])[0];
const so = (v) => { const n = typeof v === "number" ? v : parseFloat(String(v == null ? "" : v).trim().replace(/\s/g, "").replace(/^(\d{1,3})([.,]\d{3})+$/, (x) => x.replace(/[.,]/g, "")).replace(",", ".")); return n > 0 && isFinite(n) ? n : 0; };
const dong = (v) => { const n = so(v); return !n ? 0 : Math.round(n < 1000 ? n * 1000 : n); }; // 28 = 28.000đ

// Tên gọi trong Sheet → các mã XM có thể là người đó. Ra đúng 1 mã mới coi là chắc.
function veTinh(ten, ds) {
  const boGoi = (s) => gon(s).replace(/^(C|A|CHI|ANH) /, ""), t = boGoi(String(ten).replace(/\(.*/, "")); // "thuỷ(ko khoá)" → thuỷ
  if (!t) return [];
  const nhan = (v) => (String(v.ghi_chu || "").match(/Nhãn (?:Trello|Sheet): ([^.\n]+)/i) || ["", ""])[1].trim();
  const co = ds.filter((v) => !/Không dùng/i.test(v.ghi_chu || ""));
  // "THÙY", "THUỶ", "THÚY" là ba người: luôn so cả dấu thanh.
  const dau = (x) => String(x).normalize("NFD").replace(/[^\u0300\u0301\u0303\u0309\u0323]/g, "");
  const goi = String(ten).replace(/\(.*/, "").trim();
  const dung = co.filter((v) => [nhan(v), v.ten].some((x) => boGoi(x) === t && dau(x).endsWith(dau(goi))));
  if (dung.length) return dung.map((v) => v.ma);
  if (t.includes(" ")) return []; // "HUỆ BT" mà không ai mang nhãn đó thì chưa biết là ai
  // Trùng nhiều người (HUỆ) thì trả đủ để biết là chưa chắc.
  const chu = goi.split(/\s+/).pop();
  const cum = (v) => [String(v.ten).split(" ").pop(), String(v.ten).split(" ")[0], nhan(v).replace(/^(chị|anh|c|a) /i, "").split(" ")[0]];
  return co.filter((v) => cum(v).some((x) => x && gon(x) === gon(chu) && dau(x) === dau(chu))).map((v) => v.ma);
}

function docBang(tabs, dsVT) {
  const gia = [], dm = [], bao = [];
  const them = (ma, ten, g, vt, nguon) => { ma = maHang(ma); if (ma && g >= 500 && g <= 500000) gia.push({ ma_hang: ma, ten: String(ten || "").trim().slice(0, 120), gia: g, ve_tinh: vt && !/SET/.test(ma) ? vt.ma : [], // set ghi giá từng món (áo, quần) nên không lấy một dòng làm giá cả set
      goi: vt ? vt.goi : "", nguon }); };
  for (const [tab, o] of Object.entries(tabs)) {
    const hang = o.findIndex((r) => r.some((c) => /^MA (SP|HANG|SAN PHAM)$/.test(gon(c)))); if (hang < 0) continue;
    const dau = o[hang].map(gon), cot = (re, tu = 0) => dau.findIndex((c, i) => i >= tu && re.test(c)), A = cot(/^MA (SP|HANG|SAN PHAM)$/);
    const nl = cot(/NGUYEN LIEU|VAT TU|TEN VAI/), dl = cot(/^DINH MUC|LUONG/);
    if (nl >= 0 && dl >= 0) { // tab định mức nguyên liệu: mỗi dòng một thứ cho 1 cái
      const lo = cot(/^LOAI/), mv = cot(/^MA (VAI|NGUYEN LIEU|VAT TU)/), mm = cot(/^(MA )?MAU/), dv = cot(/DON VI|DVT/);
      let truoc = "";
      for (const r of o.slice(hang + 1)) {
        if (String(r[A] || "").trim()) truoc = maHang(r[A]); // ô mã để trống = cùng mã dòng trên
        const l = so(r[dl]), ten = String(r[nl] || "").trim(); if (!truoc || !ten) continue;
        if (!l) { bao.push(truoc + " · " + ten + ": chưa có số định mức"); continue; }
        const k = gon((lo >= 0 ? r[lo] : "") + " " + ten), loai = /REN/.test(gon(lo >= 0 ? r[lo] : ten)) ? "ren" : /DAY KEO|KHOA|NUT|NHAN|KEO|CHI|MUT|MOC|KHOEN|PHU LIEU|TUI|TAG|DAY/.test(gon(lo >= 0 && String(r[lo]).trim() ? r[lo] : ten)) ? "phu_lieu" : "vai";
        dm.push({ ma_hang: truoc, ten, loai, ma: mv >= 0 ? String(r[mv] || "").trim() : "", mau: mm >= 0 ? String(r[mm] || "").trim() : "", so_luong: l, don_vi: (dv >= 0 && String(r[dv] || "").trim().toLowerCase()) || (loai === "phu_lieu" ? "cái" : "m"), vai_chinh: loai === "vai" && !/LOT/.test(k) });
      }
      continue;
    }
    const chinh = cot(/^GIA CHINH$/), B = cot(/^MA (SP|HANG|SAN PHAM)$/, A + 1);
    if (B > A) { // tab "RẬP ĐỊNH MỨC": hai danh sách cạnh nhau, cột tên vệ tinh thuộc danh sách bên trái
      const g1 = cot(/^GIA GIA CONG$/), g2 = cot(/^GIA GIA CONG$/, B), t2 = cot(/^TEN/, B);
      const cotVT = dau.map((c, i) => ({ i, goi: String(o[hang][i] || "").trim() })).filter((c) => c.i > g2 && c.goi && !/^GHI CHU/.test(gon(c.goi)));
      o.slice(hang + 1).forEach((r, n) => { const d = hang + n + 2;
        them(r[A], r[A + 1], dong(r[chinh]) || dong(r[g1]), null, tab + " dòng " + d);
        them(r[B], r[t2], dong(r[g2]), null, tab + " dòng " + d);
        for (const c of cotVT) if (so(r[c.i])) them(r[A], r[A + 1], dong(r[c.i]), { ma: veTinh(c.goi, dsVT), goi: c.goi }, tab + " dòng " + d);
      });
    } else { // danh sách mã: giá gia công + tên vệ tinh ở cột kế bên
      const g = cot(/^GIA GIA CONG$/), t = cot(/^TEN/); if (g < 0) continue;
      o.slice(hang + 1).forEach((r, n) => { const goi = String(r[g + 1] || "").trim(); them(r[A], r[t], dong(r[g]), /\p{L}/u.test(goi) ? { ma: veTinh(goi, dsVT), goi } : null, tab + " dòng " + (hang + n + 2)); });
    }
  }
  return { gia, dm, bao };
}
module.exports = { docBang, maHang, veTinh };
