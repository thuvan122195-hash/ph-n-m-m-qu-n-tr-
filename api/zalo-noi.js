// Nối Bot VANSILK vào địa chỉ web này (chạy 1 lần, chạy lại không sao). Không trả mã khoá ra ngoài.
const { goi, webhookSecret } = require("./_zalo");

module.exports = async (req, res) => {
  try {
    const host = req.headers["x-forwarded-host"] || req.headers.host;
    const url = "https://" + host + "/api/zalo";
    const me = await goi("getMe");
    const dat = await goi("setWebhook", { url, secret_token: webhookSecret() });
    const xem = await goi("getWebhookInfo");
    res.status(200).json({
      bot: me && me.result ? (me.result.account_name || me.result.display_name || me.result.id) : me,
      noi_vao: url,
      ket_qua: dat,
      kiem_tra: xem && xem.result ? { url: xem.result.url } : xem,
    });
  } catch (e) {
    res.status(500).json({ loi: e.message });
  }
};
