// Phần dùng chung cho máy chủ (bot soạn hợp đồng) và trang /hop-dong/ (HCNS sửa).
(function (goc, tao) { const x = tao(); if (typeof module === "object" && module.exports) module.exports = x; else goc.HopDong = x; })(typeof self !== "undefined" ? self : this, function () {
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const tien = (n) => Math.round(n).toLocaleString("vi-VN");
  const CHU = ["không", "một", "hai", "ba", "bốn", "năm", "sáu", "bảy", "tám", "chín"];
  function baSo(n, day) {
    const t = Math.floor(n / 100), c = Math.floor(n / 10) % 10, d = n % 10, r = [];
    if (t || day) r.push(CHU[t] + " trăm");
    if (c === 1) r.push("mười"); else if (c > 1) r.push(CHU[c] + " mươi"); else if (d && (t || day)) r.push("lẻ");
    if (d) r.push(c > 1 && d === 1 ? "mốt" : c > 0 && d === 5 ? "lăm" : CHU[d]);
    return r.join(" ");
  }
  function bangChu(n) {
    n = Math.round(n); if (!n) return "Không đồng";
    const nhom = []; for (let x = n; x > 0; x = Math.floor(x / 1000)) nhom.push(x % 1000);
    const DV = ["", " nghìn", " triệu", " tỷ", " nghìn tỷ"], r = [];
    for (let i = nhom.length - 1; i >= 0; i--) if (nhom[i]) r.push(baSo(nhom[i], i < nhom.length - 1) + DV[i]);
    const s = r.join(" "); return s[0].toUpperCase() + s.slice(1) + " đồng";
  }
  // Từ số lượng, đơn giá chưa thuế, thuế suất → các ô tiền.
  function tinhTien(tt) {
    const cong = Math.round((+tt.so_luong || 0) * (+tt.don_gia || 0)), thue = Math.round(cong * (+tt.thue_suat || 0) / 100);
    return Object.assign({}, tt, { thanh_tien: cong, cong, tien_thue: thue, tong: cong + thue, bang_chu: cong ? bangChu(cong + thue) : "" });
  }
  const LA_TIEN = ["so_luong", "don_gia", "thanh_tien", "cong", "tien_thue", "tong"];
  const hien = (k, v) => (v === 0 && LA_TIEN.includes(k)) || v == null || v === "" ? "" : LA_TIEN.includes(k) ? tien(v) : String(v).replace(/^(\d+)\.(\d+)$/, "$1,$2");
  const dienKhuon = (html, tt) => html.replace(/<span data-o="(\w+)"[^>]*>[\s\S]*?<\/span>/g, (m, k) => {
    const v = hien(k, tt[k]); return `<span data-o="${k}"${v || k === "so_trang" ? "" : ' class="o"'}>${v ? esc(v) : "……………"}</span>`; });
  function bangSize(ct) {
    const thu = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "2XL", "3XL"], vt = (s) => { const i = thu.indexOf(s.toUpperCase()); return i < 0 ? 99 : i; };
    const co = [...new Set((ct || []).map((c) => c.size || "Free size"))].sort((a, b) => vt(a) - vt(b)), mau = [...new Set((ct || []).map((c) => c.mau || "Chưa ghi màu"))];
    const cot = co.length ? co : ["S", "M", "L", "XL"], o = '<td><span class="o">…</span></td>';
    const dem = (m, s) => ct.filter((c) => (m == null || (c.mau || "Chưa ghi màu") === m) && (s == null || (c.size || "Free size") === s)).reduce((t, c) => t + (+c.so_luong || 0), 0);
    const than = mau.length ? mau.map((m) => `<tr><td>${esc(m)}</td>${cot.map((s) => `<td>${dem(m, s) || "–"}</td>`).join("")}<td>${dem(m)}</td></tr>`).join("") +
      `<tr><td><b>Tổng</b></td>${cot.map((s) => `<td>${dem(null, s)}</td>`).join("")}<td><b>${dem()}</b></td></tr>` : `<tr>${o.repeat(cot.length + 2)}</tr>`;
    return `<table><tr><th>Màu (mã màu)</th>${cot.map((s) => `<th>${esc(s)}</th>`).join("")}<th>Cộng</th></tr>${than}</table>`;
  }
  const NHAN = { ten_a: "tên pháp lý bên khách", mst_a: "MST/CCCD", dia_chi_a: "địa chỉ khách", dai_dien_a: "người đại diện khách", sdt_a: "SĐT khách", sdt_b: "SĐT VAN-SILK", thuong_hieu: "thương hiệu", dia_diem: "nơi giao hàng", don_gia: "đơn giá", so_luong: "số lượng", coc_ngay: "hạn trả cọc" };
  const thieu = (tt) => Object.keys(NHAN).filter((k) => !tt[k]).map((k) => NHAN[k]);
  return { esc, tien, bangChu, tinhTien, dienKhuon, bangSize, thieu, hien };
});
