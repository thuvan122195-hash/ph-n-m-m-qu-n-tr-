// Gói file .xlsx / .docx (đều là zip) trên máy chủ, không cần thư viện ngoài.
const zlib = require("zlib");
const BANG = Array.from({ length: 256 }, (_, n) => { for (let i = 0; i < 8; i++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc = (b) => { let c = ~0; for (const v of b) c = BANG[(c ^ v) & 255] ^ (c >>> 8); return ~c >>> 0; };
function goiZip(tep) { // { "đường/dẫn.xml": "nội dung" } → Buffer
  const phan = [], muc = []; let vi = 0, dem = 0;
  for (const [ten, nd] of Object.entries(tep)) {
    const t = Buffer.from(ten), goc = Buffer.from(nd), nen = zlib.deflateRawSync(goc), h = Buffer.alloc(30), m = Buffer.alloc(46);
    const chung = (b, o) => { b.writeUInt16LE(20, o); b.writeUInt16LE(0x800, o + 2); b.writeUInt16LE(8, o + 4); b.writeUInt16LE(33, o + 8); b.writeUInt32LE(crc(goc), o + 10); b.writeUInt32LE(nen.length, o + 14); b.writeUInt32LE(goc.length, o + 18); b.writeUInt16LE(t.length, o + 22); };
    h.writeUInt32LE(0x04034b50, 0); chung(h, 4); m.writeUInt32LE(0x02014b50, 0); m.writeUInt16LE(20, 4); chung(m, 6); m.writeUInt32LE(vi, 42);
    phan.push(h, t, nen); muc.push(m, t); vi += 30 + t.length + nen.length; dem++;
  }
  const c = Buffer.concat(muc), k = Buffer.alloc(22);
  k.writeUInt32LE(0x06054b50, 0); k.writeUInt16LE(dem, 8); k.writeUInt16LE(dem, 10); k.writeUInt32LE(c.length, 12); k.writeUInt32LE(vi, 16);
  return Buffer.concat([...phan, c, k]);
}
module.exports = { goiZip };
