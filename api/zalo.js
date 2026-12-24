// Webhook Bot VANSILK: Zalo gửi mọi tin nhắn / ảnh tới đây.
// Đăng ký mã ghế · nhật ký · đọc đơn hàng: ảnh/chữ → AI đọc → tóm tắt → người gửi nhắn "đúng" → ghi bảng don_hang.
// Đơn nháp nằm trong zalo_tin (loai = don_nhap, chỉ Quản lý xem được) nên không cần thêm bảng.
const { goi, webhookSecret } = require("./_zalo");
const { db } = require("./_db");
const { docDon } = require("./_doc-don");

const e = encodeURIComponent;
const boDau = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D");
const cho = (ms) => new Promise((r) => setTimeout(r, ms));
const CHO_GOM_ANH = Number(process.env.CHO_GOM_ANH_MS || 7000); // gửi nhiều ảnh liền nhau thì đọc chung một lượt
const truoc = (phut) => new Date(Date.now() - phut * 60000).toISOString();
const homNay = () => new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10); // giờ Việt Nam
const tien = (n) => Number(n).toLocaleString("vi-VN") + "đ";
const ngayVN = (s) => s.split("-").reverse().join("/");
const laNgay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || "") && !isNaN(Date.parse(s));

async function traLoi(chatId, text) {
  if (!chatId) return;
  for (let i = 0; i < text.length; i += 1900) {
    const r = await goi("sendMessage", { chat_id: chatId, text: text.slice(i, i + 1900) });
    if (r && r.ok === false) console.error("ZALO GUI LOI", JSON.stringify(r).slice(0, 300));
  }
}

async function dangKy(zaloId, tenZalo, ma) {
  const ghe = await db("nhan_vien?select=ma_nv,ho_ten,chuc_vu,trang_thai&ma_nv=eq." + e(ma));
  if (!ghe.length || ghe[0].trang_thai !== "dang_lam") return "Không có mã ghế " + ma + ". Hỏi Sếp mã đúng của bạn (VD: QC02, CAT01) rồi nhắn lại: đăng ký QC02";
  const daCo = await db("zalo_lien_ket?select=zalo_id&ma_nv=eq." + e(ma));
  if (daCo.length && daCo[0].zalo_id !== zaloId) return "Mã " + ma + " đã có người khác đăng ký. Nếu đây là ghế của bạn, báo Sếp gỡ đăng ký cũ.";
  await db("zalo_lien_ket?zalo_id=eq." + e(zaloId), { method: "DELETE" });
  await db("zalo_lien_ket", { method: "POST", body: { zalo_id: zaloId, ma_nv: ma, ten_zalo: tenZalo || null } });
  const g = ghe[0];
  return "Đã ghi nhận: Zalo này là ghế " + g.ma_nv + " · " + g.ho_ten + (g.chuc_vu ? " (" + g.chuc_vu + ")" : "") + ".\nTừ giờ chụp phiếu gửi vào đây, bot sẽ ghi đúng tên bạn.";
}

// Cùng luật với bảng đơn: Quản trị, Quản lý, Sale, Điều phối được tạo đơn (kế toán thì không).
function duocTaoDon(g) {
  const cv = String(g.chuc_vu || "").normalize("NFC").toLowerCase();
  if (g.vai_tro === "admin") return true;
  if (cv.includes("kế toán")) return false;
  return g.vai_tro === "quan_ly" || cv.includes("sale") || cv.includes("điều phối");
}

const patch = (path, body) => db(path, { method: "PATCH", body, headers: { Prefer: "return=representation" } });
const layNhap = async (zaloId) => (await db("zalo_tin?select=id,noi_dung&loai=eq.don_nhap&zalo_id=eq." + e(zaloId) + "&tao_luc=gte." + e(truoc(3 * 24 * 60)) + "&order=id.desc&limit=1"))[0] || null;

async function donTrung(d) {
  if (!d.ma_hang) return [];
  const ma = d.ma_hang.replace(/[^\p{L}\p{N}]/gu, "*");
  return db("don_hang?select=ma_don,ten_khach,so_luong&hoan_tat=eq.false&san_pham=ilike." + e("*" + ma + "*") + "&limit=5");
}

function soLuong(d) { return Math.round(d.tong_so_luong || d.chi_tiet.reduce((t, c) => t + c.so_luong, 0)) || null; }

function gomMau(d) {
  const m = new Map();
  for (const c of d.chi_tiet) m.set(c.mau, [...(m.get(c.mau) || []), c.so_luong + (c.size || "")]);
  return [...m].map(([mau, s]) => (mau || "Chưa rõ màu") + ": " + s.join(" · "));
}

async function tomTat(ds) {
  const khoi = [];
  for (let i = 0; i < ds.length; i++) {
    const d = ds[i], thieu = [];
    if (!d.ten_khach) thieu.push("tên khách");
    if (!d.ma_hang && !d.ten_sp) thieu.push("mã hàng / tên sản phẩm");
    if (!soLuong(d)) thieu.push("số lượng");
    if (!laNgay(d.ngay_giao)) thieu.push("ngày giao");
    if (!d.gia_ban) thieu.push("giá bán");
    const cong = d.chi_tiet.reduce((t, c) => t + c.so_luong, 0);
    const lech = cong && d.tong_so_luong && cong !== d.tong_so_luong;
    const trung = await donTrung(d);
    khoi.push([
      (ds.length > 1 ? "ĐƠN " + (i + 1) + ": " : "ĐƠN: ") + [d.ma_hang, d.ten_sp].filter(Boolean).join(" · "),
      d.ten_khach && "Khách: " + d.ten_khach,
      d.chat_lieu && "Chất liệu: " + d.chat_lieu,
      ...gomMau(d),
      soLuong(d) && "Tổng: " + soLuong(d) + " cái",
      d.so_cat_thuc_te && "Đã cắt: " + d.so_cat_thuc_te + " cái",
      laNgay(d.ngay_giao) && "Ngày giao: " + ngayVN(d.ngay_giao),
      d.gia_ban && "Giá bán: " + tien(d.gia_ban),
      d.gia_cong && "Công may: " + tien(d.gia_cong) + "/cái",
      d.ve_tinh && "Vệ tinh: " + d.ve_tinh,
      d.dinh_muc && "Định mức: " + d.dinh_muc,
      d.luu_y && "Lưu ý: " + d.luu_y,
      thieu.length && "⚠ Còn thiếu: " + thieu.join(", "),
      lech && "⚠ Cộng màu × size ra " + cong + " cái, khác tổng " + d.tong_so_luong + " cái.",
      ...d.cho_chua_chac.map((x) => "⚠ Xem lại: " + x),
      trung.length && "⚠ Mã hàng này đã có trên bảng: " + trung.map((t) => t.ma_don + " (" + (t.so_luong || "?") + " cái)").join(", ") + ". Nhắn \"đúng\" sẽ tạo thêm đơn MỚI; nếu trùng thì nhắn \"huỷ\".",
    ].filter(Boolean).join("\n"));
  }
  return "Bot đọc được:\n\n" + khoi.join("\n\n") + "\n\nNhắn \"đúng\" để ghi vào bảng đơn.\nSai hoặc thiếu thì nhắn chỗ cần sửa (VD: tổng 120 cái, giao 15/1).\nNhắn \"huỷ\" để bỏ.";
}

async function xuLyDoc(nguoi, anhIds, anh, chuGui) {
  const { zaloId, chatId, ma } = nguoi;
  const nhap = await layNhap(zaloId);
  const cu = nhap ? JSON.parse(nhap.noi_dung) : null;
  let kq;
  try {
    kq = await docDon({ anh, chuGui, nhap: cu, homNay: homNay() });
  } catch (err) {
    if (anhIds.length) await patch("zalo_tin?id=in.(" + anhIds.join(",") + ")", { loai: "image" }); // trả ảnh lại để "đọc lại" được
    throw err;
  }
  if (kq.loai !== "don_hang" || !kq.don.length) {
    const con = cu ? "\nĐơn đang chờ vẫn còn: nhắn \"đúng\" để ghi hoặc \"huỷ\" để bỏ." : "";
    if (kq.loai === "phieu_khac") return traLoi(chatId, "Bot nhận ra đây là " + (kq.ten_loai || "phiếu khác") + " và đã lưu lại. Hiện bot mới ghi sổ được ĐƠN HÀNG, loại phiếu này chưa tự ghi." + con);
    return traLoi(chatId, "Bot chưa thấy đơn hàng trong tin này. Gửi ảnh phiếu triển khai / thẻ đơn chụp thẳng, đủ 4 góc, hoặc gõ: mã hàng, khách, màu, size, số lượng, ngày giao." + con);
  }
  const noi_dung = JSON.stringify(kq.don);
  if (nhap) {
    const r = await patch("zalo_tin?id=eq." + nhap.id + "&loai=eq.don_nhap", { noi_dung, tao_luc: new Date().toISOString() });
    if (!r.length) return traLoi(chatId, "Đơn trước vừa được ghi hoặc huỷ nên phần bổ sung này chưa ghi vào đâu. Gửi lại giúp bot nhé.");
  } else {
    await db("zalo_tin", { method: "POST", body: { zalo_id: zaloId, ma_nv: ma, loai: "don_nhap", noi_dung } });
  }
  await traLoi(chatId, await tomTat(kq.don));
}

async function maDonMoi() {
  const dau = "DH" + homNay().slice(2).replace(/-/g, "") + "-";
  const r = await db("don_hang?select=ma_don&ma_don=like." + e(dau + "*"));
  const lon = r.reduce((m, x) => { const t = x.ma_don.slice(dau.length); return /^\d{1,3}$/.test(t) ? Math.max(m, +t) : m; }, 0);
  return dau + String(lon + 1).padStart(2, "0");
}

async function ghiMotDon(d, ma) {
  // Giá bán KHÔNG ghi vào đơn: mọi nhân viên đều xem được bảng đơn. Giá vẫn nằm trong bản lưu của bot (chỉ Quản lý xem).
  const ghiChu = [
    ...gomMau(d), d.chat_lieu && "Chất liệu: " + d.chat_lieu, d.so_cat_thuc_te && "Đã cắt: " + d.so_cat_thuc_te + " cái",
    d.ve_tinh && "Vệ tinh: " + d.ve_tinh, d.dinh_muc && "Định mức: " + d.dinh_muc, d.luu_y && "Lưu ý: " + d.luu_y, "Bot Zalo ghi · " + ma,
  ].filter(Boolean).join("\n");
  const row = {
    ten_khach: d.ten_khach, san_pham: [d.ma_hang, d.ten_sp].filter(Boolean).join(" · ") || null, so_luong: soLuong(d), chang: 1,
    han_giao: laNgay(d.ngay_giao) ? d.ngay_giao : null, don_gia_gia_cong: d.gia_cong ? Math.round(d.gia_cong) : null, ghi_chu: ghiChu,
  };
  for (let lan = 0; ; lan++) {
    row.ma_don = await maDonMoi();
    try { await db("don_hang", { method: "POST", body: row }); return row.ma_don; }
    catch (err) { if (lan >= 3 || !/duplicate key/.test(err.message)) throw err; }
  }
}

async function ghiDon(nguoi, nhap) {
  const { chatId, ma } = nguoi;
  const ds = JSON.parse(nhap.noi_dung);
  if (ds.some((d) => !d.ten_khach)) return traLoi(chatId, "Chưa ghi được vì thiếu TÊN KHÁCH. Nhắn tên khách (VD: khách Tiên Phạm) rồi bot ghi.");
  // Giữ chỗ trước để nhắn "đúng" hai lần không ra hai đơn.
  const giu = await patch("zalo_tin?id=eq." + nhap.id + "&loai=eq.don_nhap", { loai: "don_dang_ghi" });
  if (!giu.length) return;
  const xong = [];
  try {
    for (const d of ds) { const m = await ghiMotDon(d, ma); d.ma_don = m; xong.push(m + " · " + [d.ma_hang, d.ten_khach].filter(Boolean).join(" · ")); }
  } catch (err) {
    const con = ds.filter((d) => !d.ma_don);
    await patch("zalo_tin?id=eq." + nhap.id, { loai: "don_nhap", noi_dung: JSON.stringify(con) });
    if (xong.length) await traLoi(chatId, "Đã ghi: " + xong.join("; ") + ". Còn " + con.length + " đơn chưa ghi được.");
    throw err;
  }
  await patch("zalo_tin?id=eq." + nhap.id, { loai: "don_da_ghi", noi_dung: JSON.stringify(ds) });
  await traLoi(chatId, "Đã ghi vào bảng đơn, cột Nhận đơn:\n" + xong.join("\n") + "\nXem ở trang Bảng đơn hàng.");
}

async function xuLy(body) {
  const ev = body.result || body;
  const msg = ev.message || {};
  const loai = ev.event_name || "";
  const zaloId = String((msg.from && msg.from.id) || "");
  const chatId = (msg.chat && msg.chat.id) || zaloId;
  const tenZalo = (msg.from && (msg.from.display_name || msg.from.name)) || "";
  const text = String(msg.text || msg.caption || "").trim();
  const coAnh = loai.includes("image") || !!msg.photo_url;
  if (!zaloId) return;

  try {
    const lk = await db("zalo_lien_ket?select=ma_nv&zalo_id=eq." + e(zaloId));
    const ma = lk.length ? lk[0].ma_nv : null;
    if (coAnh && msg.photo_url) { // Zalo gửi lại cùng một ảnh thì bỏ qua
      const cu = await db("zalo_tin?select=id&zalo_id=eq." + e(zaloId) + "&anh_url=eq." + e(msg.photo_url) + "&tao_luc=gte." + e(truoc(10)) + "&limit=1");
      if (cu.length) return;
    }
    const [tin] = await db("zalo_tin", { method: "POST", headers: { Prefer: "return=representation" }, body: {
      zalo_id: zaloId, ma_nv: ma, loai: coAnh ? "image" : (text ? "text" : "khac"),
      noi_dung: text || (coAnh ? null : JSON.stringify(ev).slice(0, 1500)), anh_url: msg.photo_url || null } });

    const goc = boDau(text).toLowerCase().trim();
    const m = goc.match(/^(?:dang\s*k[yi]|dk)\s*:?\s+([a-z0-9_.-]+)/);
    if (m) return await traLoi(chatId, await dangKy(zaloId, tenZalo, m[1].toUpperCase()));
    if (!ma) return await traLoi(chatId, "Chào " + (tenZalo || "bạn") + "! Bạn chưa đăng ký với Bot VANSILK nên bot chưa đọc phiếu được.\nNhắn: đăng ký <mã ghế của bạn>\nVí dụ: đăng ký QC02 · đăng ký CAT01\n(Mã ghế hỏi Sếp.)\nĐăng ký xong nhắn \"đọc lại\", bot sẽ đọc ảnh đã gửi.");

    const [ghe] = await db("nhan_vien?select=vai_tro,chuc_vu,trang_thai&ma_nv=eq." + e(ma));
    if (!ghe || ghe.trang_thai !== "dang_lam") return await traLoi(chatId, "Mã ghế " + ma + " đang tạm khoá. Báo Sếp mở lại.");
    if (!duocTaoDon(ghe)) return await traLoi(chatId, "Bot đã lưu tin của " + ma + ". Hiện bot mới ghi được ĐƠN HÀNG (Sếp, Quản lý, Sale, Điều phối gửi); phiếu của ghế bạn bot chưa tự ghi sổ.");

    const nguoi = { zaloId, chatId, ma };
    const lenh = goc.replace(/[.!\s"]+$/g, "").replace(/^["\s]+/, "");
    if (!coAnh && /^(dung|dung roi|ok|oke|dong y|xac nhan)$/.test(lenh)) {
      const nhap = await layNhap(zaloId);
      return nhap ? await ghiDon(nguoi, nhap) : await traLoi(chatId, "Không có đơn nào đang chờ ghi. Gửi ảnh đơn vào đây nhé.");
    }
    if (!coAnh && /^(huy|huy don|bo|bo don)$/.test(lenh)) {
      const r = await patch("zalo_tin?loai=eq.don_nhap&zalo_id=eq." + e(zaloId), { loai: "don_huy" });
      return await traLoi(chatId, r.length ? "Đã bỏ đơn đang chờ, chưa ghi gì vào bảng." : "Không có đơn nào đang chờ.");
    }
    const docLai = !coAnh && /^doc lai$/.test(lenh);
    if (!coAnh && !text) return await traLoi(chatId, "Bot mới đọc được ẢNH và CHỮ, chưa đọc được file hay ghi âm. Chụp màn hình phiếu rồi gửi dạng ảnh giúp bot.");
    if (!coAnh && !docLai) return await xuLyDoc(nguoi, [], [], text);

    if (coAnh) {
      if (!msg.photo_url) return await traLoi(chatId, "Bot thấy có ảnh nhưng Zalo không gửi kèm đường dẫn ảnh. Gửi lại giúp bot nhé.");
      await cho(CHO_GOM_ANH);
      const moiHon = await db("zalo_tin?select=id&loai=eq.image&zalo_id=eq." + e(zaloId) + "&id=gt." + tin.id + "&limit=1");
      if (moiHon.length) return; // ảnh gửi sau cùng sẽ đọc cả loạt
    }
    // Nhận phần ảnh chưa đọc: mỗi ảnh chỉ một lượt xử lý giữ được.
    const anh = await patch("zalo_tin?loai=eq.image&anh_url=not.is.null&zalo_id=eq." + e(zaloId) + "&tao_luc=gte." + e(truoc(docLai ? 3 * 24 * 60 : 10)), { loai: "image_da_doc" });
    if (!anh.length) return docLai ? await traLoi(chatId, "Không còn ảnh nào chưa đọc trong 3 ngày qua. Gửi ảnh đơn vào đây nhé.") : undefined;
    anh.sort((a, b) => a.id - b.id);
    const doc = anh.slice(-10), bo = anh.slice(0, -10);
    if (bo.length) await patch("zalo_tin?id=in.(" + bo.map((a) => a.id).join(",") + ")", { loai: "image" });
    await traLoi(chatId, "Bot đang đọc " + doc.length + " ảnh, chờ khoảng 1 phút…");
    await xuLyDoc(nguoi, doc.map((a) => a.id), doc.map((a) => a.anh_url), doc.map((a) => a.noi_dung).filter(Boolean).join("\n"));
  } catch (err) {
    console.error("ZALO LOI", err.message);
    await db("zalo_tin", { method: "POST", body: { zalo_id: zaloId, loai: "loi", noi_dung: err.message.slice(0, 500) } }).catch(() => {});
    const m = err.message;
    await traLoi(chatId, /credit balance|billing/i.test(m) ? "Tài khoản AI đọc ảnh đã hết tiền, cần nạp thêm rồi nhắn \"đọc lại\"."
      : m.startsWith("ANH:") ? "Bot không mở được ảnh này. Gửi lại ảnh giúp bot nhé."
      : "Bot gặp lỗi khi xử lý tin này, chưa ghi gì thêm. Chờ ít phút rồi gửi lại (ảnh thì nhắn \"đọc lại\").");
  }
}

module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(200).send("Bot VANSILK webhook");
  if (req.headers["x-bot-api-secret-token"] !== webhookSecret()) return res.status(401).json({ ok: false });
  const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
  const viec = xuLy(body).catch((err) => console.error("ZALO LOI NGOAI", err.message));
  // Trả lời Zalo ngay, đọc ảnh chạy tiếp phía sau (nếu máy chủ hỗ trợ) để Zalo không gửi lại tin.
  const ctx = globalThis[Symbol.for("@vercel/request-context")];
  const c = ctx && ctx.get && ctx.get();
  if (c && c.waitUntil) c.waitUntil(viec); else await viec;
  res.status(200).json({ ok: true });
};
