// Nối Bot VANSILK vào địa chỉ web này (chạy 1 lần, chạy lại không sao). Không trả mã khoá ra ngoài.
const { goi, webhookSecret } = require("./_zalo");
const { db } = require("./_db");
const { kiemAI, docDon, MA_BAN } = require("./_doc-don");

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
    // Kiểm mã AI: gọi danh sách mô hình (miễn phí), chỉ báo đúng/sai.
    const ak = String(process.env.ANTHROPIC_API_KEY || "").trim();
    const ai = { co_ma: !!ak, dung_dang: ak.startsWith("sk-ant-"), do_dai: ak.length };
    if (ak) {
      const r = await fetch("https://api.anthropic.com/v1/models", { headers: { "x-api-key": ak, "anthropic-version": "2023-06-01" } });
      ai.khuon_don = await kiemAI();
      ai.goi_thu = r.ok ? "được" : "lỗi " + r.status;
    }
    // Đọc thử phiếu mẫu dữ liệu giả bằng AI thật: mỗi bản lời dặn chỉ chạy 1 lần rồi nhớ kết quả (không tốn tiền khi mở lại trang).
    let doc_thu = null;
    if (ak && sk) {
      const [cu] = await db("zalo_tin?select=noi_dung&loai=eq.kiem_doc&zalo_id=eq." + MA_BAN + "&order=id.desc&limit=1");
      if (cu) doc_thu = JSON.parse(cu.noi_dung);
      else {
        const [giu] = await db("zalo_tin", { method: "POST", headers: { Prefer: "return=representation" }, body: { zalo_id: MA_BAN, loai: "kiem_doc", noi_dung: '"đang đọc"' } });
        const luc = Date.now();
        try { const doc = (f) => docDon({ anh: ["https://ph-n-m-m-qu-n-tr-van-db91.vercel.app/mau/" + f], homNay: "2026-12-25" });
          const [kq, so_cat, dat_lai] = await Promise.all([doc("phieu-dau-vao-dien-thu.png"), doc("so-cat-thu.png"), docDon({ chuGui: "TPDAM999 khách thử đỏ 73 20S20M, kem 10S10M", homNay: "2026-12-25" })]); doc_thu = { giay: 0, kq, so_cat, dat_lai }; }
        catch (err) { doc_thu = { loi: err.message }; }
        doc_thu.giay = Math.round((Date.now() - luc) / 1000);
        await db("zalo_tin?id=eq." + giu.id, { method: "PATCH", body: { noi_dung: JSON.stringify(doc_thu) } });
      }
    }
    // Đếm tin bot nhận 3 ngày qua theo loại (chỉ số lượng + giờ, không lộ nội dung hay người gửi).
    const tin_3_ngay = {};
    {
      const ds = await db("zalo_tin?select=loai,ma_nv,tao_luc&order=id.desc&limit=500&tao_luc=gte." + new Date(Date.now() - 3 * 864e5).toISOString());
      for (const t of ds) { const k = t.loai + (t.ma_nv ? "" : " (chưa đăng ký)"); const o = tin_3_ngay[k] = tin_3_ngay[k] || { so: 0, moi_nhat: t.tao_luc }; o.so++; }
    }
    res.status(200).json({
      doc_thu,
      tin_3_ngay,
      ai,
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
