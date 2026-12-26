// Điền số vào 3 biểu mẫu Sếp đang dùng (khuôn ở _khuon-phieu.js): phiếu nhập kho, phiếu xuất kho (.xlsx), biên bản bàn giao (.docx).
// Bố cục, màu, cỡ chữ lấy đúng từ mẫu. Đơn có size ngoài S/M/L thì thêm cột size; dòng màu và sản phẩm thêm theo đơn.
const { goiZip } = require("./_zip");
const K = require("./_khuon-phieu");
const esc = (s) => String(s == null ? "" : s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const D = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', O = "http://schemas.openxmlformats.org/";
const THU_TU = ["XXS", "XS", "S", "M", "L", "XL", "2XL", "3XL", "4XL", "5XL"];
const viTri = (s) => { const i = THU_TU.indexOf(s); return i < 0 ? 99 : i; };
const cacSize = (sp) => [...new Set(["S", "M", "L", ...sp.flatMap((x) => x.mau.flatMap((m) => [...Object.keys(m.dat), ...Object.keys(m.loi || {})]))])].sort((a, b) => viTri(a) - viTri(b) || a.localeCompare(b));
const cot = (i) => String.fromCharCode(64 + i); // 1 → A; phiếu không bao giờ quá 26 cột
const cong = (ds) => ds.reduce((a, b) => a + b, 0);
const taLoi = (o) => Object.entries(o || {}).filter(([, n]) => n).sort((a, b) => viTri(a[0]) - viTri(b[0])).map(([s, n]) => n + (/^\d/.test(s) ? " cái " : "") + s).join(", ");
const gopLoi = (ds) => { const r = {}; ds.forEach((o) => Object.entries(o || {}).forEach(([s, n]) => { r[s] = (r[s] || 0) + n; })); return r; };

// ---- Phiếu nhập / xuất: chỉ số kiểu ô (style) là của file mẫu ----
const M = {
  nhap: { ten: "Phieu nhap kho", dong1: 18, tieuDe: [20, 17], chuSo: [18, 24, 18], rong: [4.45, 10.2, 15.2, 0, 0, 12.2, 7.4, 7.6, 8.3, 9.8, 12.6], an: [4, 5], cao: [16.5, 15, 19],
    o: { stt: [37, 38, 39], ma: [34, 35, 36], ten: [[25, 26, 27], [28, 29, 30], [31, 32, 33]], chu: 2, so: 2, tong: 5, cuoi: 3 }, t: { nhan: [40, 41, 41, 42], o: 7, cuoi: 6 }, c: { nhan: [43, 44, 44, 45, 10], o: 11, cuoi: 10 } },
  xuat: { ten: "Phieu xuat kho", dong1: 15, tieuDe: [30, 13], chuSo: [14, 49, 14], rong: [4.23, 8.9, 0, 12.2, 7.4, 8.07, 5.7, 4.3, 7.1, 8.6], an: [3], cao: [16.5, 16.5, 19],
    o: { stt: [31, 32, 33], ma: [34, 35, 36], ten: [[37, 38, 39], [40, 41, 42], [43, 44, 45]], chu: 4, so: 4, tong: 5, cuoi: 15 }, t: { nhan: [46, 47, 47, 48], o: 7, so: 17, cuoi: 6 }, c: { nhan: [51, 52, 52, 53, 9], o: 10, cuoi: 9 } },
};

function bangTinh(loai, p) {
  const m = M[loai], nhap = loai === "nhap", size = cacSize(p.sp), ns = size.length, H = 8, T = H + ns, G = T + 1, Q = nhap ? G + 1 : G; // T Tổng · G Ghi chú / hàng lỗi · Q ký QC
  const hang = {}, gop = [], cao = {}, chuoi = [], viChuoi = new Map(); let nChu = 0;
  const o = (r, c, s, v, f) => { (hang[r] = hang[r] || {})[c] = { s, v, f }; };
  const day = (r, c1, c2, s) => { for (let c = c1; c <= c2; c++) if (!(hang[r] || {})[c]) o(r, c, s); };
  const noi = (r1, c1, r2, c2) => { if (r1 !== r2 || c1 !== c2) gop.push(cot(c1) + r1 + ":" + cot(c2) + r2); };
  const trai = (r, c1, c2, s, v, f) => { o(r, c1, s, v, f); day(r, c1, c2, s); noi(r, c1, r, c2); };
  let r;
  if (nhap) {
    o(1, 1, 1, "CÔNG TY TNHH VANSILK"); o(2, 1, 1, p.dia_chi_cty);
    trai(5, 1, Q, 19, "PHIẾU NHẬP KHO"); cao[5] = 21; trai(6, 1, Q, 21, p.ngayNhap); trai(7, 1, Q, 46, "Số : " + p.so);
    trai(9, 1, 3, 51, "Họ và tên người giao:"); trai(9, 6, 7, 52, p.ky.qc_giao);
    o(10, 1, 1, "Địa chỉ: Tổ QC"); o(11, 1, 1, "Diễn giải: Sau QC"); o(12, 1, 1, p.theo); o(13, 1, 1, "Nhập tại kho: Thành Phẩm, Khách hàng " + p.khach + "."); r = 15;
  } else {
    trai(1, 1, T, 20, "CÔNG TY TNHH VANSILK"); trai(2, 1, G, 22, p.dia_chi_cty); cao[1] = cao[2] = 15.75; cao[3] = 7.5;
    trai(4, 4, T - 1, 23, "PHIẾU XUẤT KHO"); cao[4] = 21; trai(5, 4, T - 1, 25, p.ngayXuat); trai(5, T, G, 26, "Nợ:  154"); cao[5] = 23.25;
    trai(6, 4, T - 1, 19, "Số : " + p.so); trai(6, T, G, 26, "Có:  152"); cao[6] = 24; cao[7] = 5.25;
    trai(8, 1, 5, 27, "- Họ và tên người nhận hàng: "); trai(8, 6, T - 1, 28, p.ky.nhan_hang); trai(9, 1, T, 18, "- Địa chỉ (bộ phận):");
    trai(10, 1, G, 18, "- Lý do xuất: " + p.ly_do); trai(11, 1, 7, 18, "- Xuất tại kho (ngăn lô) : " + p.kho); trai(11, H, G, 29, "Địa điểm:…......................."); [8, 9, 10, 11].forEach((i) => { cao[i] = 17.25; });
    cao[10] = p.ly_do.length > 62 ? 34 : 17.25; r = 12;
  }
  // Đầu bảng
  const dau = [[1, 1, "STT"], [2, 2, "Mã hàng"], [3, 5, "Tên sản phẩm"], [6, 6, "Mã quy cách"], [7, 7, "Đơn vị tính"], [T, T, "Tổng"], [G, G, nhap ? "Nhập kho hàng lỗi" : "Ghi chú"], ...(nhap ? [[Q, Q, "Nhân viên QC\n(Ký, ghi rõ họ tên)"]] : [])];
  for (const [a, b, v] of dau) { o(r, a, m.tieuDe[0], v); day(r, a, b, m.tieuDe[0]); day(r + 1, a, b, m.tieuDe[0]); noi(r, a, r + 1, b); }
  trai(r, H, T - 1, m.tieuDe[0], "Bảng size"); size.forEach((s, i) => o(r + 1, H + i, m.tieuDe[1], s)); cao[r] = 25; cao[r + 1] = 20.15; r += 2;
  o(r, 1, m.chuSo[0], "A"); o(r, 2, m.chuSo[0], "B"); trai(r, 3, 5, m.chuSo[1], "C"); for (let c = 6; c <= T; c++) o(r, c, m.chuSo[2], String(c - 5)); o(r, G, m.chuSo[2]); if (nhap) o(r, Q, 13); r++;
  const dau1 = r, tongSP = [];
  // Từng sản phẩm: mỗi màu một dòng, cuối là dòng TỔNG
  p.sp.forEach((x, i) => {
    const a = r, n = x.mau.length, chuDong = Math.ceil((x.ten || "").length / (nhap ? 15 : 17)) || 1, moi = Math.max(m.cao[1], Math.ceil(chuDong * 16 / n));
    x.mau.forEach((q, j) => {
      const k = j === n - 1 && n > 1 ? 2 : j ? 1 : 0, kt = n === 1 ? 0 : k;
      o(r, 1, m.o.stt[j ? 1 : 0], j ? null : i + 1); o(r, 2, m.o.ma[kt], j ? null : x.ma); [0, 1, 2].forEach((c) => o(r, 3 + c, m.o.ten[kt][c], j || c ? null : x.ten));
      o(r, 6, m.o.chu, q.ten); o(r, 7, m.o.chu, "Cái"); size.forEach((s, c) => o(r, H + c, m.o.so, q.dat[s] || null));
      o(r, T, m.o.tong, cong(Object.values(q.dat)), `SUM(${cot(H)}${r}:${cot(T - 1)}${r})`); o(r, G, m.o.cuoi, nhap ? taLoi(q.loi) || null : q.ghi_chu || null);
      if (nhap) o(r, Q, j ? (k === 2 ? 49 : 48) : 47);
      cao[r] = Math.max(j ? m.cao[1] : m.cao[0], moi); r++;
    });
    noi(a, 1, r, 1); noi(a, 2, r - 1, 2); noi(a, 3, r - 1, 5); if (nhap) noi(a, Q, r - 1, Q);
    o(r, 1, m.o.stt[2]); m.t.nhan.forEach((s, c) => o(r, 2 + c, s, c ? null : "TỔNG ")); noi(r, 2, r, 5); o(r, 6, m.t.o); o(r, 7, m.t.o);
    for (let c = H; c <= T; c++) { const v = c === T ? cong(x.mau.map((q) => cong(Object.values(q.dat)))) : cong(x.mau.map((q) => q.dat[size[c - H]] || 0)); o(r, c, m.t.so || m.t.o, v, `SUBTOTAL(9,${cot(c)}${a}:${cot(c)}${r - 1})`); }
    o(r, G, m.t.cuoi, nhap ? taLoi(gopLoi(x.mau.map((q) => q.loi))) || null : null); if (nhap) o(r, Q, 14); cao[r] = m.cao[2]; tongSP.push(r); r++;
  });
  m.c.nhan.forEach((s, c) => o(r, 1 + c, s, c ? null : "TỔNG CỘNG")); noi(r, 1, r, 4); o(r, 6, m.c.o); o(r, 7, m.c.o);
  for (let c = H; c <= T; c++) o(r, c, m.c.o, cong(tongSP.map((t) => hang[t][c].v)), `SUBTOTAL(9,${cot(c)}${dau1}:${cot(c)}${r - 1})`);
  o(r, G, m.c.cuoi, nhap ? taLoi(gopLoi(p.sp.flatMap((x) => x.mau.map((q) => q.loi)))) || null : null); if (nhap) o(r, Q, 15); cao[r] = nhap && (hang[r][G].v || "").length > 8 ? 36 : 19; r++;
  // Chân phiếu
  if (nhap) {
    o(r, 1, 1, "- Tổng số tiền (Viết bằng chữ):"); o(r + 1, 1, 1, "- Số chứng từ gốc kèm theo:" + (p.chung_tu ? " " + p.chung_tu : "")); r += 3; trai(r, T, Q, 21, p.ngayNhap); r++; cao[r] = 48;
    const k = [[1, 3, "Người lập phiếu", p.ky.lap_phieu], [5, 7, "Người giao hàng", p.ky.qc_giao], [T - 2, T - 1, "Thủ kho", p.ky.thu_kho], [G, Q, "Kế toán trưởng\n/Bộ phận có nhu cầu nhập kho", ""]];
    for (const [a, b, v, ten] of k) { trai(r, a, b, 23, v); trai(r + 1, a, b, 21, "(Ký, họ tên)"); trai(r + 5, a, b, 23, ten); } r += 5;
  } else {
    trai(r, 1, T, 19, "- Số tiền bằng chữ:"); trai(r + 1, 1, G, 19, "- Số chứng từ gốc kèm theo:" + (p.chung_tu ? " " + p.chung_tu : "")); cao[r] = cao[r + 1] = 16.5; r += 2; trai(r, 1, T, 56, p.ngayXuat); cao[r] = 20.15; r++;
    const k = [[1, 4, "Người lập biểu", p.ky.lap_phieu, "(Ký, họ tên)"], [5, 6, "Người nhận hàng", p.ky.nhan_hang, "(Ký, họ tên)"], [7, T - 2, "Thủ Kho ", p.ky.thu_kho, "(Ký, họ tên)"], [T - 1, G, "Giám đốc", p.ky.giam_doc, "(Ký, họ tên, đóng dấu)"]];
    for (const [a, b, v, ten, ky] of k) { trai(r, a, b, 55, v); trai(r + 1, a, b, 57, ky); trai(r + 6, a, b, b === G ? 55 : 54, ten); } cao[r] = 16.5; cao[r + 1] = 14.25; cao[r + 6] = 16.5; r += 6;
  }
  const xChu = (v) => { nChu++; if (!viChuoi.has(v)) { viChuoi.set(v, chuoi.length); chuoi.push(v); } return viChuoi.get(v); };
  const than = Object.keys(hang).map(Number).concat(Object.keys(cao).map(Number)).filter((x, i, a) => a.indexOf(x) === i).sort((a, b) => a - b).map((i) =>
    `<row r="${i}"${cao[i] ? ` ht="${cao[i]}" customHeight="1"` : ""}>` + Object.entries(hang[i] || {}).sort((a, b) => a[0] - b[0]).map(([c, x]) => {
      const dc = `r="${cot(+c)}${i}" s="${x.s}"`;
      if (x.f) return `<c ${dc}><f>${x.f}</f><v>${x.v}</v></c>`;
      if (x.v == null || x.v === "") return `<c ${dc}/>`;
      return typeof x.v === "number" ? `<c ${dc}><v>${x.v}</v></c>` : `<c ${dc} t="s"><v>${xChu(x.v)}</v></c>`;
    }).join("") + "</row>").join("");
  const w = [...m.rong.slice(0, 7), ...size.map(() => m.rong[7]), ...m.rong.slice(8)];
  const cols = w.map((v, i) => `<col min="${i + 1}" max="${i + 1}" width="${v || 0.2}"${m.an.includes(i + 1) ? ' hidden="1"' : ""} customWidth="1"/>`).join("");
  const le = nhap ? '<pageMargins left="0.31" right="0.28" top="0.35" bottom="0.46" header="0.3" footer="0.3"/>' : '<printOptions horizontalCentered="1"/><pageMargins left="0.45" right="0.45" top="0.25" bottom="0.25" header="0.3" footer="0.3"/>';
  const ten = nhap ? "Phiếu nhập kho" : "Phiếu xuất kho";
  return goiZip({
    "[Content_Types].xml": D + `<Types xmlns="${O}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>` + [["workbook", "sheet.main"], ["worksheets/sheet1", "worksheet"], ["styles", "styles"], ["sharedStrings", "sharedStrings"]].map(([f, k]) => `<Override PartName="/xl/${f}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.${k}+xml"/>`).join("") + '<Override PartName="/xl/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/></Types>',
    "_rels/.rels": D + `<Relationships xmlns="${O}package/2006/relationships"><Relationship Id="rId1" Type="${O}officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": D + `<workbook xmlns="${O}spreadsheetml/2006/main" xmlns:r="${O}officeDocument/2006/relationships"><sheets><sheet name="${ten}" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="_xlnm.Print_Area" localSheetId="0">'${ten}'!$A$1:$${cot(Q)}$${r + 1}</definedName></definedNames><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`,
    "xl/_rels/workbook.xml.rels": D + `<Relationships xmlns="${O}package/2006/relationships">` + [["worksheet", "worksheets/sheet1"], ["styles", "styles"], ["theme", "theme/theme1"], ["sharedStrings", "sharedStrings"]].map(([k, f], i) => `<Relationship Id="rId${i + 1}" Type="${O}officeDocument/2006/relationships/${k}" Target="${f}.xml"/>`).join("") + "</Relationships>",
    "xl/worksheets/sheet1.xml": D + `<worksheet xmlns="${O}spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0"/></sheetViews><sheetFormatPr defaultRowHeight="${nhap ? 14.5 : 16.5}"/><cols>${cols}</cols><sheetData>${than}</sheetData><mergeCells count="${gop.length}">${gop.map((g) => `<mergeCell ref="${g}"/>`).join("")}</mergeCells>${le}<pageSetup paperSize="9" orientation="portrait" fitToWidth="1" fitToHeight="0"/></worksheet>`,
    "xl/styles.xml": K[loai].styles, "xl/theme/theme1.xml": K[loai].theme,
    "xl/sharedStrings.xml": D + `<sst xmlns="${O}spreadsheetml/2006/main" count="${nChu}" uniqueCount="${chuoi.length}">${chuoi.map((s) => `<si><t xml:space="preserve">${esc(s)}</t></si>`).join("")}</sst>`,
  });
}

// ---- Biên bản bàn giao ----
function bienBan(p) {
  const size = cacSize(p.sp), them = size.length - 3, rong = Math.min(them, 3) * 330, W = [700, 1420, 2560 - rong, ...size.map(() => Math.floor((2550 + rong) / size.length)), 1110, 0];
  W[W.length - 1] = 10368 - cong(W);
  const vien = ["top", "left", "bottom", "right"].map((c) => `<w:${c} w:val="single" w:sz="4" w:space="0" w:color="000000"/>`).join("");
  const o = (v, w, { dam, nen, trai, gop } = {}) => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${gop ? `<w:gridSpan w:val="${gop}"/>` : ""}<w:tcBorders>${vien}</w:tcBorders>${nen ? `<w:shd w:val="clear" w:color="auto" w:fill="${nen}"/>` : ""}<w:vAlign w:val="center"/></w:tcPr><w:p><w:pPr><w:spacing w:before="20" w:after="20" w:line="240" w:lineRule="auto"/><w:jc w:val="${trai ? "left" : "center"}"/></w:pPr><w:r><w:rPr><w:rFonts w:cs="Times New Roman"/>${dam ? "<w:b/>" : ""}<w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr><w:t xml:space="preserve">${esc(v)}</w:t></w:r></w:p></w:tc>`;
  const dong = (c, dau) => `<w:tr><w:trPr><w:cantSplit/>${dau ? '<w:trHeight w:val="700"/><w:tblHeader/>' : ""}<w:jc w:val="center"/></w:trPr>${c.join("")}</w:tr>`;
  const sl = p.sp.map((x) => size.map((s) => cong(x.mau.map((q) => q.dat[s] || 0)))), n = W.length;
  const bang = `<w:tbl><w:tblPr><w:tblW w:w="10368" w:type="dxa"/><w:jc w:val="center"/><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="50" w:type="dxa"/><w:right w:w="50" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${W.map((w) => `<w:gridCol w:w="${w}"/>`).join("")}</w:tblGrid>` +
    dong(["STT", "Mã hàng", "Tên sản phẩm", ...size, "Tổng SL giao", "Ghi chú (Hàng đạt / Hàng lỗi vải)"].map((v, i) => o(v, W[i], { dam: 1, nen: "E8ECEF" })), true) +
    p.sp.map((x, i) => dong([o(i + 1, W[0]), o(x.ma, W[1]), o(x.ten, W[2], { trai: 1 }), ...sl[i].map((v, c) => o(v || "", W[3 + c])), o(cong(sl[i]), W[n - 2], { dam: 1 }), o(x.ghi_chu || "", W[n - 1], { trai: 1 })])).join("") +
    dong([o("TỔNG CỘNG THÀNH PHẨM GIAO", W[0] + W[1] + W[2], { dam: 1, nen: "F4F6F8", gop: 3 }), ...size.map((_, c) => o(cong(sl.map((d) => d[c])), W[3 + c], { dam: 1, nen: "F4F6F8" })), o(cong(sl.flat()), W[n - 2], { dam: 1, nen: "F4F6F8" }), o("", W[n - 1], { nen: "F4F6F8" })]) +
    '</w:tbl><w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="160" w:lineRule="exact"/></w:pPr></w:p>';
  const tep = { ...K.bb };
  tep["word/document.xml"] = tep["word/document.xml"].replace("{{BANG}}", () => bang).replace(/\{\{([A-Z_]+)\}\}/g, (_, k) => esc(p.o[k] == null ? "" : p.o[k]));
  return goiZip(tep);
}
module.exports = { bangTinh, bienBan, cacSize, taLoi };
