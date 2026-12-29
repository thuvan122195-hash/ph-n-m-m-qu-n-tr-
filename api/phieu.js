// Tải phiếu kho thành phẩm (đường tải bot gửi, có chữ ký + hạn 7 ngày) và nhận lệnh từ trang /kho-tp/ (kiểm phiên đăng nhập).
const P = require("./_phieu");
const { db } = require("./_db");
const KHOA_CONG_KHAI = "sb_publishable_ov_B2wedxoZymZQ-j7DKxA_LOkRqXxl";
const RE_SO = /^(NKTP|XKTP|BBTP)-\d{6}-\d+$/, RE_ID = /^[0-9a-f-]{36}$/i;
module.exports = async (req, res) => {
  try {
    if (req.method === "GET") {
      const { so = "", han = "", k = "" } = req.query || {};
      if (!RE_SO.test(so) || !P.dungKy(so, String(han), k)) return res.status(403).send("Đường tải không đúng hoặc đã hết hạn 7 ngày. Nhắn bot số phiếu để lấy lại.");
      const f = await P.taoFile(so);
      res.setHeader("Content-Type", f.kieu); res.setHeader("Content-Disposition", 'attachment; filename="' + f.ten + '"'); res.setHeader("Cache-Control", "private, no-store");
      return res.status(200).send(f.tep);
    }
    if (req.method !== "POST") return res.status(405).json({ loi: "Chỉ nhận POST" });
    const u = await fetch("https://vulszpepubwjgjfxqbed.supabase.co/auth/v1/user", { headers: { apikey: KHOA_CONG_KHAI, Authorization: String(req.headers.authorization || "") } });
    const id = u.ok ? (await u.json()).id : null; if (!RE_ID.test(id || "")) return res.status(401).json({ loi: "Đăng nhập lại giúp em." });
    const [ghe] = await db("nhan_vien?select=ma_nv,vai_tro,chuc_vu,trang_thai&id=eq." + id), Q = ghe ? P.quyen(ghe) : {};
    const b = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {}, cam = () => res.status(403).json({ loi: "Ghế của bạn không làm được việc này." });
    if (b.viec === "quyen") return res.status(200).json(Q);
    if (!Q.tai) return cam();
    if (b.viec === "don") {
      if (!RE_ID.test(b.don_id || "")) return res.status(400).json({ loi: "Chưa chọn đơn." });
      const t = await P.tinhHinh(b.don_id); return res.status(200).json({ dat: t.dat, ton: t.ton, cho_nhap: P.conNhap(t), qc_dat: t.qcDat, qc_ct: t.qcCt, theo_qc: P.theoQC(t) });
    }
    if (b.viec === "tai") return RE_SO.test(b.so || "") ? res.status(200).json({ link: P.duongTai(b.so) }) : res.status(400).json({ loi: "Số phiếu không đúng." });
    if (b.viec === "huy") { if (!RE_SO.test(b.so || "")) return res.status(400).json({ loi: "Số phiếu không đúng." }); if (!(b.so.startsWith("NKTP") ? Q.nhap : Q.xuat)) return cam(); return res.status(200).json({ bao: await P.huy(b.so, ghe.ma_nv, Q.ql) }); }
    if (b.viec === "xac_nhan") { if (!Q.nhan) return cam(); if (!/^NKTP-/.test(b.so || "") || !RE_SO.test(b.so) || !Array.isArray(b.dem)) return res.status(400).json({ loi: "Ghi số đếm được trước đã." }); const p = await P.demNhap(b.so, ghe.ma_nv, b.dem.slice(0, 500)); return res.status(200).json({ so: p.so, xac_nhan: p.xac_nhan, lech: p.lech }); }
    const tt = {}; for (const k of ["kien", "shipper", "sdt", "dia_chi", "ghi_chu"]) if (b.tt && b.tt[k]) tt[k] = String(b.tt[k]).trim().slice(0, 200);
    if (b.viec === "ban_giao") { if (!Q.xuat) return cam(); if (!/^XKTP-/.test(b.so || "") || !RE_SO.test(b.so)) return res.status(400).json({ loi: "Chưa chọn phiếu xuất." }); const p = await P.lapBienBan(b.so, tt, ghe.ma_nv); return res.status(200).json({ so: p.so, link: P.duongTai(p.so) }); }
    if (!["nhap", "xuat"].includes(b.viec)) return res.status(400).json({ loi: "Không rõ việc cần làm." });
    if (!Q[b.viec]) return cam();
    const dong = (Array.isArray(b.dong) ? b.dong : []).slice(0, 500).map((c) => ({ mau: String(c.mau || "").trim().slice(0, 60), size: P.chuanSize(c.size).slice(0, 10), kho: c.kho === "thanh_ly" ? "thanh_ly" : "thanh_pham", so_luong: Number(c.so_luong) }));
    if (!RE_ID.test(b.don_id || "") || !dong.length || dong.some((c) => !Number.isInteger(c.so_luong) || c.so_luong < 1 || c.so_luong > 100000)) return res.status(400).json({ loi: "Kiểm lại số lượng: phải là số nguyên lớn hơn 0." });
    if (b.viec === "xuat" && new Set(dong.map((c) => c.kho)).size > 1) return res.status(400).json({ loi: "Hàng thành phẩm và hàng thanh lý phải xuất riêng phiếu." });
    const { p, canh } = await P.lapPhieu(b.viec, [{ t: await P.tinhHinh(b.don_id), dong }], tt, ghe.ma_nv);
    res.status(200).json({ so: p.so, canh, link: P.duongTai(p.so) });
  } catch (err) {
    const l = P.loiGon(err); if (!l) console.error("PHIEU LOI", err.message);
    const s = l || "Chưa làm được, thử lại sau ít phút."; return req.method === "GET" ? res.status(l ? 404 : 500).send(s) : res.status(l ? 400 : 500).json({ loi: s });
  }
};
