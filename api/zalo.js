// Webhook Bot VANSILK: Zalo gửi mọi tin nhắn / ảnh tới đây.
// Bước 2: đăng ký mã ghế + ghi nhật ký. Đọc ảnh phiếu bằng AI sẽ nối ở bước sau.
const { goi, webhookSecret } = require("./_zalo");
const { db } = require("./_db");

const boDau = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D");

async function traLoi(chatId, text) { if (chatId) await goi("sendMessage", { chat_id: chatId, text: text.slice(0, 1900) }); }

async function dangKy(zaloId, tenZalo, ma) {
  const ghe = await db("nhan_vien?select=ma_nv,ho_ten,chuc_vu,trang_thai&ma_nv=eq." + encodeURIComponent(ma));
  if (!ghe.length || ghe[0].trang_thai !== "dang_lam") return "Không có mã ghế " + ma + ". Hỏi Sếp mã đúng của bạn (VD: QC02, CAT01) rồi nhắn lại: đăng ký QC02";
  const daCo = await db("zalo_lien_ket?select=zalo_id&ma_nv=eq." + encodeURIComponent(ma));
  if (daCo.length && daCo[0].zalo_id !== zaloId) return "Mã " + ma + " đã có người khác đăng ký. Nếu đây là ghế của bạn, báo Sếp gỡ đăng ký cũ.";
  await db("zalo_lien_ket?zalo_id=eq." + encodeURIComponent(zaloId), { method: "DELETE" });
  await db("zalo_lien_ket", { method: "POST", body: { zalo_id: zaloId, ma_nv: ma, ten_zalo: tenZalo || null } });
  const g = ghe[0];
  return "Đã ghi nhận: Zalo này là ghế " + g.ma_nv + " · " + g.ho_ten + (g.chuc_vu ? " (" + g.chuc_vu + ")" : "") + ".\nTừ giờ chụp phiếu gửi vào đây, bot sẽ ghi đúng tên bạn.";
}

module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(200).send("Bot VANSILK webhook");
  if (req.headers["x-bot-api-secret-token"] !== webhookSecret()) return res.status(401).json({ ok: false });

  const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
  const ev = body.result || body;
  const msg = ev.message || {};
  const loai = ev.event_name || "";
  const zaloId = String((msg.from && msg.from.id) || "");
  const chatId = (msg.chat && msg.chat.id) || zaloId;
  const tenZalo = (msg.from && (msg.from.display_name || msg.from.name)) || "";
  const text = String(msg.text || msg.caption || "").trim();
  const coAnh = loai.includes("image") || !!msg.photo_url;

  try {
    const lk = zaloId ? await db("zalo_lien_ket?select=ma_nv&zalo_id=eq." + encodeURIComponent(zaloId)) : [];
    const ma = lk.length ? lk[0].ma_nv : null;
    await db("zalo_tin", { method: "POST", body: { zalo_id: zaloId, ma_nv: ma, loai: coAnh ? "image" : (text ? "text" : "khac"), noi_dung: text || null, anh_url: msg.photo_url || null } });

    const m = boDau(text).toLowerCase().match(/^(?:dang\s*k[yi]|dk)\s*:?\s+([a-z0-9_.-]+)/);
    if (m) return await traLoi(chatId, await dangKy(zaloId, tenZalo, m[1].toUpperCase())), res.status(200).json({ ok: true });

    if (!ma) {
      await traLoi(chatId, "Chào " + (tenZalo || "bạn") + "! Bạn chưa đăng ký với Bot VANSILK.\nNhắn: đăng ký <mã ghế của bạn>\nVí dụ: đăng ký QC02 · đăng ký CAT01\n(Mã ghế hỏi Sếp.)");
    } else if (coAnh) {
      await traLoi(chatId, "Bot đã nhận ảnh của " + ma + " và lưu lại. Bot đang được dạy đọc phiếu; khi xong bot sẽ gửi lại tóm tắt để bạn trả lời \"đúng\".");
    } else {
      await traLoi(chatId, "Bot đã nhận tin của " + ma + ". Gửi ảnh phiếu (PYC, PC, PM, PG, QC) chụp thẳng, đủ 4 góc vào đây.");
    }
  } catch (e) {
    console.error("ZALO LOI", e.message);
    await traLoi(chatId, "Bot đang gặp lỗi, đã báo người quản lý. Bạn gửi lại sau ít phút nhé.");
  }
  res.status(200).json({ ok: true });
};
