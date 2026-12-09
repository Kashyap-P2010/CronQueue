const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i += 1) {
  let c = i;
  for (let k = 0; k < 8; k += 1) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC_TABLE[i] = c >>> 0;
}


export function crc32Hex(input) {
  const buf = typeof input === "string" ? Buffer.from(input, "utf8") : input;
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return ((crc ^ 0xffffffff) >>> 0).toString(16).padStart(8, "0");
}


export function encodeFrame(record) {
  const json = JSON.stringify(record);
  return `${crc32Hex(json)}|${json}\n`;
}


export function decodeFrame(line) {
  const sep = line.indexOf("|");
  if (sep !== 8) {
    throw new Error("[CronQueue] Corrupted WAL frame header");
  }
  const sum = line.slice(0, sep);
  const body = line.slice(sep + 1);
  if (crc32Hex(body) !== sum) {
    throw new Error("[CronQueue] WAL CRC checksum mismatch");
  }
  return JSON.parse(body);
}


export function verifyFrameLine(line) {
  const parsed = decodeFrame(line);
  return { valid: true, seq: parsed.seq, op: parsed.op };
}


export function crc32Buffer(buf) {
  return crc32Hex(Buffer.isBuffer(buf) ? buf : Buffer.from(String(buf), "utf8"));
}
