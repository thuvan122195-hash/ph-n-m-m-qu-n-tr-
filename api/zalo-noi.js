// Nối Bot VANSILK vào địa chỉ web này (chạy 1 lần, chạy lại không sao). Không trả mã khoá ra ngoài.
const { goi, webhookSecret } = require("./_zalo");

module.exports = async (req, res) => {
  try {
    const host = req.headers["x-forwarded-host"] || req.headers.host;
    const url = "https://" + host + "/api/zalo";
    const me = await goi("getMe");
    const dat = await goi("setWebhook", { url, secret_token: webhookSecret() });
    const xem = await goi("getWebhookInfo");
    // Chỉ báo HÌNH DẠNG mã (độ dài, có dấu ":" không) để dò lỗi dán sai — không lộ mã.
    const t = String(process.env.ZALO_BOT_TOKEN || "");
    const dang = { do_dai: t.length, co_dau_hai_cham: t.includes(":"), dau_la_so: /^\d+:/.test(t.trim()),
      co_khoang_trang: /\s/.test(t), co_ngoac_kep: /["']/.test(t), la_duong_link: /^https?:/i.test(t.trim()) };
    // Kiểm mã Supabase: chỉ báo đọc được bao nhiêu ghế, không lộ mã.
    const sk = String(process.env.SUPABASE_SECRET_KEY || "").trim();
    let supa = { co_ma: !!sk, dung_dang: sk.startsWith("sb_secret_"), do_dai: sk.length,
      giong: sk.startsWith("sb_publishable_") ? "mã publishable (sai)" : /^\d+:/.test(sk) ? "mã bot Zalo (sai)" : sk.includes("•") || sk.includes("*") ? "bản bị che dấu chấm (sai)" : sk.startsWith("eyJ") ? "mã kiểu cũ" : "khác" };
    if (sk) {
      const r = await fetch("https://vulszpepubwjgjfxqbed.supabase.co/rest/v1/nhan_vien?select=ma_nv", { headers: { apikey: sk, Authorization: "Bearer " + sk } });
      const d = await r.json().catch(() => null);
      supa.doc_duoc_so_ghe = Array.isArray(d) ? d.length : ("lỗi " + r.status);
    }
    res.status(200).json({
      supabase: supa,
      hinh_dang_ma: dang,
      bot: me && me.result ? (me.result.account_name || me.result.display_name || me.result.id) : me,
      noi_vao: url,
      ket_qua: dat,
      kiem_tra: xem && xem.result ? { url: xem.result.url } : xem,
    });
  } catch (e) {
    res.status(500).json({ loi: e.message });
  }
};
