// Trang /hop-dong/ gọi: soạn hợp đồng cho một đơn. Chỉ HCNS và Giám đốc (kiểm bằng phiên đăng nhập của họ).
const { soan, thieu } = require("./_hop-dong");
const KHOA_CONG_KHAI = "sb_publishable_ov_B2wedxoZymZQ-j7DKxA_LOkRqXxl";
module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).json({ loi: "Chỉ nhận POST" });
  try {
    const r = await fetch("https://vulszpepubwjgjfxqbed.supabase.co/rest/v1/rpc/quyen_hop_dong", { method: "POST", headers: { apikey: KHOA_CONG_KHAI, Authorization: String(req.headers.authorization || ""), "Content-Type": "application/json" }, body: "{}" });
    const quyen = r.ok ? await r.json() : "khong";
    if (!["duyet", "sua"].includes(quyen)) return res.status(403).json({ loi: "Chỉ HCNS và Giám đốc soạn được hợp đồng." });
    const b = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    if (!/^[0-9a-f-]{36}$/i.test(b.don_id || "") || (b.loai && !["mua_ban", "gia_cong"].includes(b.loai))) return res.status(400).json({ loi: "Thiếu đơn hàng hoặc loại hợp đồng." });
    const k = await soan({ don_id: b.don_id, loai: b.loai, don_gia: Number(b.don_gia) > 0 ? Number(b.don_gia) : 0, lai: !!b.lai, ma: "Trang hợp đồng" });
    if (k.can) return res.status(200).json({ can: k.can });
    res.status(200).json({ id: k.hd.id, so_hd: k.hd.so_hd, co_san: !!k.co_san, thieu: thieu(k.hd.thong_tin) });
  } catch (err) { console.error("HOP DONG LOI", err.message); res.status(500).json({ loi: "Chưa soạn được hợp đồng, thử lại sau ít phút." }); }
};
