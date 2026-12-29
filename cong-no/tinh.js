// Tính doanh thu, công nợ, cảnh báo hoá đơn và lỗi vệ tinh. Dùng chung cho trang web và bot.
(function (goc, tao) { const x = tao(); if (typeof module === "object" && module.exports) module.exports = x; else goc.CongNo = x; })(typeof self !== "undefined" ? self : this, function () {
  const GIAO_KHACH = 11, NGUONG_DO = 15, NGUONG_VANG = 5, KIEM_TOI_THIEU = 10, SO_NGAY_XET = 90;
  const bo = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase();
  const khoa = (s) => bo(s).replace(/^\s*(chi|anh|co|khach|shop)\s+(?=\S)/, "").replace(/[^a-z0-9]+/g, "");
  const maHang = (s) => { const m = bo(s).toUpperCase().match(/TP\s*[A-Z]+\s*\d+/); return m ? m[0].replace(/\s/g, "") : ""; };
  const cachNgay = (tu, den) => Math.round((Date.parse(den) - Date.parse(tu)) / 864e5);
  const ngayCua = (luc) => new Date(Date.parse(luc) + 7 * 36e5).toISOString().slice(0, 10); // giờ Việt Nam
  const cong = (ds, k) => ds.reduce((t, x) => t + (+(k ? x[k] : x) || 0), 0);
  const thueSuat = (ngay) => (ngay <= "2026-12-31" ? 8 : 10); // giảm thuế còn 8% tới hết 31/12/2026, cùng luật với hợp đồng

  function timTen(ds) { const m = {}; (ds || []).forEach((k) => [k.ten, ...(k.ten_khac || [])].forEach((t) => { if (khoa(t)) m[khoa(t)] = k; })); return (t) => m[khoa(t)] || null; }

  // S: { don, phieu, thu, lichSu, khach, homNay } → mỗi đơn kèm tiền, đã giao chưa, còn nợ bao nhiêu
  function tinhDon(S) {
    const khachCua = timTen(S.khach), phieu = {}, thu = {}, giao = {};
    (S.phieu || []).forEach((p) => { phieu[p.don_id] = p; });
    (S.thu || []).forEach((t) => { if (t.don_id) (thu[t.don_id] = thu[t.don_id] || []).push(t); });
    (S.lichSu || []).forEach((l) => { if (l.den_chang >= GIAO_KHACH && !(l.tu_chang >= GIAO_KHACH) && !(giao[l.don_id] > l.luc)) giao[l.don_id] = l.luc; });
    return S.don.map((d) => {
      const p = phieu[d.id] || {}, vat = (p.thong_tin || {}).vat || "", gia = +p.gia_ban || 0, sl = d.so_giao != null ? d.so_giao : d.so_luong;
      const daGiao = d.chang >= GIAO_KHACH, ngayGiao = daGiao ? ngayCua(giao[d.id] || d.vao_chang_luc) : null;
      const ts = thueSuat(d.ngay_hoa_don || ngayGiao || S.homNay), coTien = gia > 0 && sl != null;
      const doanhThu = !coTien ? null : Math.round(vat === "da_gom" ? gia * sl / (1 + ts / 100) : gia * sl);
      const tong = !coTien ? null : vat === "da_gom" ? Math.round(gia * sl) : vat === "chua_gom" ? doanhThu + Math.round(doanhThu * ts / 100) : doanhThu;
      const k = khachCua(d.ten_khach), tra = cong(thu[d.id] || [], "so_tien"), daThu = d.da_thu_du ? Math.max(tra, tong || 0) : tra;
      const trongDauKy = !!((p.thong_tin || {}).trong_dau_ky || (daGiao && k && k.ngay_dau_ky && ngayGiao < k.ngay_dau_ky)); // đã nằm trong nợ đầu kỳ (kể cả đơn ghi nợ trước khi giao), không tính hai lần
      const con = trongDauKy ? 0 : d.da_thu_du ? 0 : tong == null ? null : tong - daThu;
      const tuoi = daGiao ? cachNgay(ngayGiao, S.homNay) : null, han = k ? k.han_no_ngay : 15;
      return { d, gia, vat, sl, doanhThu, tong, daThu, con, daGiao, ngayGiao, tuoi, khoaKhach: k ? khoa(k.ten) : khoa(d.ten_khach), tenKhach: k ? k.ten : d.ten_khach, trongDauKy, phieuThu: thu[d.id] || [],
        thieuGia: !coTien, chuaRoThue: coTien && !vat, thieuHoaDon: daGiao && !d.da_xuat_hd, quaHan: daGiao && con > 0 && tuoi > han };
    });
  }

  // Doanh thu tính theo ngày giao khách; đơn chưa giao để riêng, không cộng vào doanh thu.
  function theoKhach(S, dong, tu, den) {
    const m = {}, o = (kh, ten) => m[kh] || (m[kh] = { khoa: kh, ten, doanhThu: 0, soCai: 0, donGiao: 0, dangLam: 0, donLam: 0, no: 0, quaHan: 0, traTruoc: 0, chuaRo: 0, thieuHD: 0 });
    dong.forEach((x) => {
      const r = o(x.khoaKhach, x.tenKhach);
      if (x.daGiao) {
        if (x.ngayGiao >= tu && x.ngayGiao <= den) { r.donGiao++; r.soCai += x.sl || 0; r.doanhThu += x.doanhThu || 0; if (x.thieuGia) r.chuaRo++; }
        if (x.con != null) { r.no += x.con; if (x.quaHan) r.quaHan += x.con; } else r.noChuaRo = (r.noChuaRo || 0) + 1;
        if (x.thieuHoaDon) r.thieuHD++;
      } else if (!x.d.hoan_tat) { r.donLam++; r.dangLam += x.doanhThu || 0; r.traTruoc += x.daThu; if (x.thieuGia) r.lamChuaGia = (r.lamChuaGia || 0) + 1; }
    });
    (S.khach || []).forEach((k) => { const r = o(khoa(k.ten), k.ten); r.khach = k; r.dauKy = +k.no_dau_ky || 0; r.traNoCu = cong((S.thu || []).filter((t) => t.khach_id === k.id), "so_tien"); r.no += r.dauKy - r.traNoCu; });
    return Object.values(m).sort((a, b) => b.doanhThu - a.doanhThu || b.no - a.no || b.dangLam - a.dangLam);
  }

  // Nợ nhà cung cấp = nợ đầu kỳ + phiếu nhập kho ghi đúng tên (gồm thuế) + mua ngoài kho − đã trả
  function theoNCC(S) {
    const tim = timTen(S.ncc), m = {}, la = {};
    (S.ncc || []).forEach((n) => { m[n.id] = { ncc: n, dauKy: +n.no_dau_ky || 0, mua: 0, tra: 0, dong: [], thieuGia: 0 }; });
    (S.nhap || []).forEach((p) => {
      const n = tim(p.ncc), ten = String(p.ncc || "").trim();
      if (!n) { if (ten && !/^(ton dau|dau ky|kiem kho)/.test(bo(ten))) la[ten] = (la[ten] || 0) + 1; return; }
      if (n.ngay_dau_ky && p.ngay < n.ngay_dau_ky) return;
      const ds = p.phieu_kho_dong || [], tien = Math.round(ds.reduce((t, d) => t + (+d.so_luong || 0) * (+d.don_gia || 0), 0)) + (+p.tien_thue || 0);
      if (ds.some((d) => !+d.don_gia)) m[n.id].thieuGia++;
      m[n.id].mua += tien; m[n.id].dong.push({ loai: "mua", ngay: p.ngay, so_tien: tien, so_hoa_don: p.so_hoa_don, ghi_chu: "Phiếu " + p.so_phieu });
    });
    (S.soNcc || []).forEach((x) => { const r = m[x.ncc_id]; if (!r || (r.ncc.ngay_dau_ky && x.ngay < r.ncc.ngay_dau_ky)) return; r[x.loai] += +x.so_tien; r.dong.push(x); });
    const ds = Object.values(m);
    ds.forEach((r) => {
      r.no = r.dauKy + r.mua - r.tra; r.quaHan = 0;
      r.dong.sort((a, b) => (a.ngay < b.ngay ? 1 : -1));
      if (r.ncc.han_no_ngay != null) { // tiền trả trừ vào khoản nợ cũ nhất trước
        const chuaDenHan = cong(r.dong.filter((x) => x.loai === "mua" && cachNgay(x.ngay, S.homNay) <= r.ncc.han_no_ngay), "so_tien") + (r.ncc.ngay_dau_ky && cachNgay(r.ncc.ngay_dau_ky, S.homNay) <= r.ncc.han_no_ngay ? r.dauKy : 0);
        r.quaHan = Math.max(0, r.no - Math.max(0, chuaDenHan));
      }
    });
    return { ds: ds.sort((a, b) => b.no - a.no), la: Object.keys(la) };
  }

  // Lỗi vệ tinh: chỉ tính lỗi do may (cần sửa + hư do may). Hư do vải không tính cho vệ tinh.
  function gomLoi(lan) {
    const kiem = cong(lan, "so_nhan") - cong(lan, "hu_xuong"), tra = cong(lan, "so_sua") + cong(lan, "hu_may"), loai = {};
    lan.forEach((q) => { if (q.so_sua + q.hu_may > 0) (q.loai_loi || []).forEach((l) => { loai[l] = (loai[l] || 0) + 1; }); });
    const tiLe = kiem ? Math.round(tra * 1000 / kiem) / 10 : null;
    return { kiem, tra, tiLe, soLan: lan.length, lanTra: lan.filter((q) => q.so_sua + q.hu_may > 0).length, loai: Object.entries(loai).sort((a, b) => b[1] - a[1]).map(([t, n]) => ({ t, n })),
      lyDo: [...new Set(lan.filter((q) => q.so_sua + q.hu_may > 0).map((q) => q.ly_do).filter(Boolean))],
      muc: !kiem ? "" : tiLe >= NGUONG_DO && kiem >= KIEM_TOI_THIEU ? "do" : tiLe >= NGUONG_VANG ? "vang" : "xanh" };
  }
  function loiVeTinh(S) {
    const gm = {}, don = {}, vt = {}, tu = new Date(Date.parse(S.homNay) - SO_NGAY_XET * 864e5).toISOString().slice(0, 10);
    S.giao.forEach((g) => { gm[g.id] = g; }); S.don.forEach((d) => { don[d.id] = d; }); S.veTinh.forEach((v) => { vt[v.id] = { vt: v, lan: [], ma: {} }; });
    S.qc.filter((q) => q.ngay >= tu).forEach((q) => {
      const g = gm[q.giao_may_id], r = g && vt[g.ve_tinh_id]; if (!r) return;
      const sp = (don[g.don_id] || {}).san_pham || "?", ma = maHang(sp) || sp;
      r.lan.push(q); (r.ma[ma] = r.ma[ma] || { ma, sp, lan: [] }).lan.push(q);
    });
    return Object.values(vt).map((r) => Object.assign(gomLoi(r.lan), { vt: r.vt, theoMa: Object.values(r.ma).map((x) => Object.assign(gomLoi(x.lan), { ma: x.ma, sp: x.sp })).sort((a, b) => b.tiLe - a.tiLe) }))
      .sort((a, b) => (b.tiLe == null ? -1 : b.tiLe) - (a.tiLe == null ? -1 : a.tiLe));
  }
  // Gợi ý giao cho ai: tránh người đang lỗi nhiều (nhất là đúng mã này), rồi tránh người trễ hạn, ưu tiên đã may mã này đạt, rồi ai đang giữ ít.
  function goiY(S, sanPham, loi) {
    const ma = maHang(sanPham), don = {}; S.don.forEach((d) => { don[d.id] = d; });
    return (loi || loiVeTinh(S)).filter((l) => l.vt.dang_lam !== false).map((l) => {
      const g = S.giao.filter((x) => x.ve_tinh_id === l.vt.id), con = g.filter((x) => x.so_dat < x.so_luong_giao);
      const giu = con.reduce((t, x) => t + x.so_luong_giao - x.so_dat, 0), tre = con.filter((x) => x.han_tra && x.han_tra < S.homNay).length;
      const dung = ma && l.theoMa.find((x) => x.ma === ma), daMay = !!(ma && g.some((x) => x.so_dat > 0 && maHang((don[x.don_id] || {}).san_pham) === ma));
      const xau = !!(dung && dung.muc === "do"), diem = (xau ? 1000 : 0) + (l.muc === "do" ? 500 : 0) + tre * 50 + (l.muc === "vang" ? 20 : 0) + (daMay && !xau ? -30 : 0) + giu / 20;
      return { vt: l.vt, loi: l, dungMa: dung || null, daMay, giu, tre, diem, tranh: xau || l.muc === "do" };
    }).sort((a, b) => a.diem - b.diem || String(a.vt.ma).localeCompare(String(b.vt.ma), "vi", { numeric: true }));
  }
  const taLoi = (l) => l.tra + "/" + l.kiem + " cái bị trả (" + String(l.tiLe).replace(".", ",") + "%)" + (l.loai.length ? ", hay bị: " + l.loai.slice(0, 3).map((x) => x.t.toLowerCase()).join(", ") : l.lyDo.length ? ", QC ghi: " + l.lyDo.slice(0, 2).join("; ") : "");
  return { tinhDon, theoKhach, theoNCC, loiVeTinh, goiY, taLoi, khoa, maHang, bo, cong, cachNgay, ngayCua, GIAO_KHACH, NGUONG_DO, NGUONG_VANG, KIEM_TOI_THIEU, SO_NGAY_XET,
    LOAI_LOI: ["Đường may", "Lệch thông số", "Sót chỉ / dơ", "Khoá – nút – móc", "Nhăn / rút vải", "Không đều hai bên", "Sai mẫu", "Khác"] };
});
