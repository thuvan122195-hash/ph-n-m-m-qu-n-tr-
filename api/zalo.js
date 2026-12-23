// Webhook Bot VANSILK: Zalo gửi mọi tin nhắn / ảnh tới đây.
// Bản đầu: kiểm mã bí mật, ghi nhật ký, trả lời xác nhận. Đọc ảnh phiếu + ghi sổ sẽ nối ở bước sau.
const { goi, webhookSecret } = require("./_zalo");

module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(200).send("Bot VANSILK webhook");
  const h = req.headers["x-bot-api-secret-token"];
  if (h !== webhookSecret()) return res.status(401).json({ ok: false });

  const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
  const ev = body.result || body;
  const msg = ev.message || {};
  const loai = ev.event_name || "";
  const chatId = (msg.chat && msg.chat.id) || (msg.from && msg.from.id);
  const ten = (msg.from && (msg.from.display_name || msg.from.name)) || "";
  console.log("ZALO", loai, JSON.stringify({ chat: msg.chat, from: msg.from && { id: msg.from.id }, text: msg.text, coAnh: !!msg.photo_url }));

  if (chatId) {
    let tl;
    if (loai.includes("image") || msg.photo_url) {
      tl = "Bot VANSILK đã nhận ảnh. Bot đang chạy thử: từ tuần này bot sẽ tự đọc phiếu, gửi lại tóm tắt để bạn trả lời \"đúng\" rồi ghi sổ.";
    } else {
      tl = "Chào " + (ten || "bạn") + "! Bot VANSILK đã nhận tin: \"" + String(msg.text || "").slice(0, 200) + "\". Bot đang chạy thử, sắp nhận ảnh phiếu xưởng.";
    }
    await goi("sendMessage", { chat_id: chatId, text: tl });
  }
  res.status(200).json({ ok: true });
};
