// Đổi nội dung hợp đồng (HTML trong khung xem) thành file Word .docx ngay trên máy người tải.
window.taoDocx = function (body) {
  const W = 9638, x = (s) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const KHOI = /^(P|H1|H2|H3|DIV|TABLE|UL|OL|LI|BODY)$/;
  const rpr = (k) => `<w:rPr>${k.b ? "<w:b/>" : ""}${k.i ? "<w:i/>" : ""}${k.o ? '<w:highlight w:val="yellow"/>' : ""}${k.sz ? `<w:sz w:val="${k.sz}"/><w:szCs w:val="${k.sz}"/>` : ""}</w:rPr>`;
  function chay(n, k) { // chữ trong dòng → các mẩu chữ
    if (n.nodeType === 3) { const t = n.data.replace(/[ \t\r\n]+/g, " "); return t ? `<w:r>${rpr(k)}<w:t xml:space="preserve">${x(t)}</w:t></w:r>` : ""; }
    if (n.nodeType !== 1) return "";
    if (n.tagName === "BR") return "<w:r><w:br/></w:r>";
    if (n.dataset && n.dataset.o === "so_trang") return `<w:fldSimple w:instr=" NUMPAGES "><w:r>${rpr(k)}<w:t>8</w:t></w:r></w:fldSimple>`;
    const s = n.style || {}, k2 = { ...k, b: k.b || /^(B|STRONG)$/.test(n.tagName) || +s.fontWeight >= 600 || s.fontWeight === "bold", i: k.i || /^(I|EM)$/.test(n.tagName) || s.fontStyle === "italic", o: k.o || n.classList.contains("o") };
    return [...n.childNodes].map((c) => chay(c, k2)).join("");
  }
  function doan(nodes, k, canh, cach) {
    const r = nodes.map((c) => chay(c, k)).join("").replace(/^(<w:r><w:rPr>(?:(?!<w:t).)*<w:t xml:space="preserve">) +/, "$1");
    return r ? `<w:p><w:pPr>${k.giu ? "<w:keepNext/>" : ""}${k.ngat ? "<w:pageBreakBefore/>" : ""}<w:spacing w:before="${cach || 40}" w:after="40"/><w:jc w:val="${canh}"/></w:pPr>${r}</w:p>` : "";
  }
  let ngat = false;
  function khoi(el, k, canh) { // phần tử khối → các đoạn, bảng
    let ra = "", dong = [];
    const xa = () => { if (dong.some((d) => d.nodeType === 1 || d.data.trim())) { ra += doan(dong, { ...k, ngat }, canh); ngat = false; } dong = []; };
    for (const n of el.childNodes) {
      if (n.nodeType !== 1 || !KHOI.test(n.tagName)) { if (n.nodeType === 1 || n.nodeType === 3) dong.push(n); continue; }
      xa();
      if (n.classList.contains("pb")) { ngat = true; continue; }
      if (n.tagName === "TABLE") { ra += bang(n, k); continue; }
      const h1 = n.tagName === "H1", h2 = /^H[23]$/.test(n.tagName), a = n.style.textAlign;
      const k2 = { ...k, b: k.b || h1 || h2, i: k.i || n.classList.contains("i"), sz: h1 ? 30 : k.sz, giu: h2 };
      const c2 = h1 || n.classList.contains("c") || a === "center" ? "center" : a === "left" ? "left" : a === "right" ? "right" : h2 ? "left" : canh;
      if ([...n.children].some((c) => KHOI.test(c.tagName))) ra += khoi(n, k2, c2);
      else { ra += doan([...n.childNodes], { ...k2, ngat }, c2, h2 ? 200 : 0); ngat = false; }
    }
    xa(); return ra;
  }
  function bang(t, k) {
    const hang = [...t.rows], nhieu = Math.max(...hang.map((r) => [...r.cells].reduce((s, c) => s + c.colSpan, 0)));
    const mau = hang.find((r) => r.cells.length === nhieu), rong = mau && t.offsetWidth ? [...mau.cells].map((c) => Math.round(c.offsetWidth / t.offsetWidth * W)) : Array(nhieu).fill(Math.floor(W / nhieu));
    const nb = t.classList.contains("nb"), v = nb ? "nil" : "single", vien = ["top", "left", "bottom", "right", "insideH", "insideV"].map((c) => `<w:${c} w:val="${v}" w:sz="4" w:space="0" w:color="666666"/>`).join("");
    const o = (c, i) => { const w = rong.slice(i, i + c.colSpan).reduce((a, b) => a + b, 0), th = c.tagName === "TH", k2 = { ...k, b: k.b || th, sz: 23 };
      const nd = khoi(c, k2, c.classList.contains("c") || th ? "center" : "left") || "<w:p/>";
      return `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${c.colSpan > 1 ? `<w:gridSpan w:val="${c.colSpan}"/>` : ""}${th ? '<w:shd w:val="clear" w:color="auto" w:fill="EEEEEE"/>' : ""}</w:tcPr>${nd.endsWith("</w:tbl>") ? nd + "<w:p/>" : nd}</w:tc>`; };
    return `<w:tbl><w:tblPr><w:tblW w:w="${W}" w:type="dxa"/><w:tblBorders>${vien}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="90" w:type="dxa"/><w:right w:w="90" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${rong.map((w) => `<w:gridCol w:w="${w}"/>`).join("")}</w:tblGrid>` +
      hang.map((r) => { let i = 0; return `<w:tr><w:trPr><w:cantSplit/></w:trPr>${[...r.cells].map((c) => { const s = o(c, i); i += c.colSpan; return s; }).join("")}</w:tr>`; }).join("") + `</w:tbl><w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="120" w:lineRule="exact"/></w:pPr></w:p>`;
  }
  const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"', D = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', K = "http://schemas.openxmlformats.org/", O = "application/vnd.openxmlformats-officedocument.wordprocessingml.";
  const tep = {
    "[Content_Types].xml": `${D}<Types xmlns="${K}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="${O}document.main+xml"/><Override PartName="/word/styles.xml" ContentType="${O}styles+xml"/><Override PartName="/word/footer1.xml" ContentType="${O}footer+xml"/></Types>`,
    "_rels/.rels": `${D}<Relationships xmlns="${K}package/2006/relationships"><Relationship Id="rId1" Type="${K}officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
    "word/_rels/document.xml.rels": `${D}<Relationships xmlns="${K}package/2006/relationships"><Relationship Id="rId1" Type="${K}officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="${K}officeDocument/2006/relationships/footer" Target="footer1.xml"/></Relationships>`,
    "word/styles.xml": `${D}<w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="Times New Roman" w:cs="Times New Roman"/><w:sz w:val="25"/><w:szCs w:val="25"/><w:lang w:val="vi-VN"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>`,
    "word/footer1.xml": `${D}<w:ftr ${NS}><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:t xml:space="preserve">Trang </w:t></w:r><w:fldSimple w:instr=" PAGE "><w:r><w:t>1</w:t></w:r></w:fldSimple></w:p></w:ftr>`,
    "word/document.xml": `${D}<w:document ${NS}><w:body>${khoi(body, {}, "both")}<w:sectPr><w:footerReference w:type="default" r:id="rId2"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr></w:body></w:document>`,
  };
  // Gói zip không nén
  const bang32 = Array.from({ length: 256 }, (_, n) => { for (let i = 0; i < 8; i++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const crc = (b) => { let c = ~0; for (const v of b) c = bang32[(c ^ v) & 255] ^ (c >>> 8); return ~c >>> 0; };
  const so = (ds) => { const b = []; for (const [v, n] of ds) for (let i = 0; i < n; i++) b.push((v >>> (8 * i)) & 255); return Uint8Array.from(b); };
  const phan = [], muc = []; let vi = 0, dem = 0;
  for (const [ten, nd] of Object.entries(tep)) {
    const t = new TextEncoder().encode(ten), b = new TextEncoder().encode(nd), chung = [[20, 2], [0x800, 2], [0, 2], [0, 2], [33, 2], [crc(b), 4], [b.length, 4], [b.length, 4], [t.length, 2], [0, 2]];
    const dau = so([[0x04034b50, 4], ...chung]); phan.push(dau, t, b);
    muc.push(so([[0x02014b50, 4], [20, 2], ...chung, [0, 2], [0, 2], [0, 2], [0, 4], [vi, 4]]), t); vi += dau.length + t.length + b.length; dem++;
  }
  const dai = muc.reduce((s, m) => s + m.length, 0);
  return new Blob([...phan, ...muc, so([[0x06054b50, 4], [0, 2], [0, 2], [dem, 2], [dem, 2], [dai, 4], [vi, 4], [0, 2]])], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
};
