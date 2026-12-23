// Dùng chung cho các hàm Zalo Bot. Mã khoá bot chỉ nằm trong Vercel (ZALO_BOT_TOKEN), không bao giờ ở code.
const crypto = require("crypto");

const API = "https://bot-api.zaloplatforms.com/bot";

function token() {
  const t = process.env.ZALO_BOT_TOKEN;
  if (!t) throw new Error("Chưa có ZALO_BOT_TOKEN trong Vercel");
  return t.trim();
}

// Mã bí mật webhook suy ra từ mã khoá bot: không cần lưu thêm biến nào, người ngoài không đoán được.
function webhookSecret() {
  return crypto.createHash("sha256").update("vansilk-webhook:" + token()).digest("hex").slice(0, 48);
}

async function goi(method, body) {
  const r = await fetch(API + token() + "/" + method, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body || {}),
  });
  const txt = await r.text();
  try { return JSON.parse(txt); } catch { return { ok: false, http: r.status, raw: txt.slice(0, 300) }; }
}

module.exports = { goi, webhookSecret };
