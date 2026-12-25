// 8 giờ sáng mỗi ngày: nhắn cảnh báo cho Quản trị đã đăng ký bot. Mỗi ngày một lần, gọi lại không gửi thêm.
const { db } = require("./_db"), { goi } = require("./_zalo"), { lay, canhBao } = require("./_bao-cao");
module.exports = async (req, res) => {
  try {
    const dau = new Date(new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10) + "T00:00:00+07:00").toISOString();
    const [da, ghe, lk] = await Promise.all([db("zalo_tin?select=id&loai=eq.nhac_viec&tao_luc=gte." + encodeURIComponent(dau) + "&limit=1"), db("nhan_vien?select=ma_nv&vai_tro=eq.admin&trang_thai=eq.dang_lam"), db("zalo_lien_ket?select=zalo_id,ma_nv")]);
    if (da.length) return res.status(200).json({ ok: true });
    const chu = canhBao(await lay()), toi = chu ? lk.filter((l) => ghe.some((g) => g.ma_nv === l.ma_nv)) : [];
    if (toi.length) await db("zalo_tin", { method: "POST", body: { loai: "nhac_viec", noi_dung: chu.slice(0, 4000) } });
    for (const l of toi) for (let i = 0; i < chu.length; i += 1900) { const r = await goi("sendMessage", { chat_id: l.zalo_id, text: (i ? "" : "Cảnh báo hôm nay\n\n") + chu.slice(i, i + 1900) }); if (r && r.ok === false) console.error("NHAC VIEC GUI LOI", JSON.stringify(r).slice(0, 300)); }
    res.status(200).json({ ok: true });
  } catch (err) { console.error("NHAC VIEC LOI", err.message); res.status(500).json({ ok: false }); }
};
