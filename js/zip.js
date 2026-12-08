/* PH3c: a small ZIP writer for the album download. Photos are already compressed (JPEG), so files are stored as
   they are ("stored", method 0): no compression library, and a part of 200 photos is built quickly. Names are UTF-8
   (flag bit 11), so Georgian names open correctly. Without ZIP64: a part stays far below 4 GB and 65,535 files. */
const CRC = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC[n] = c >>> 0;
}
function crc32(u8) {
  let c = 0xffffffff;
  for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
// MS-DOS time and date from local parts {y, mo, d, h, mi, s}
function dos(t) {
  return {
    time: (t.h << 11) | (t.mi << 5) | (t.s >> 1),
    date: (Math.max(0, t.y - 1980) << 9) | (t.mo << 5) | t.d
  };
}
/* files: [{name, data: Uint8Array, at: {y, mo, d, h, mi, s}}] → a Blob (application/zip) */
function makeZip(files) {
  const enc = new TextEncoder(),
    out = [],
    dir = [];
  let at = 0;
  for (const f of files) {
    const name = enc.encode(f.name),
      crc = crc32(f.data),
      size = f.data.length,
      { time, date } = dos(f.at),
      head = new DataView(new ArrayBuffer(30));
    head.setUint32(0, 0x04034b50, true);
    head.setUint16(4, 20, true); // version needed
    head.setUint16(6, 0x0800, true); // UTF-8 names
    head.setUint16(8, 0, true); // stored
    head.setUint16(10, time, true);
    head.setUint16(12, date, true);
    head.setUint32(14, crc, true);
    head.setUint32(18, size, true);
    head.setUint32(22, size, true);
    head.setUint16(26, name.length, true);
    head.setUint16(28, 0, true);
    out.push(head, name, f.data);
    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true);
    cd.setUint16(4, 20, true); // made by
    cd.setUint16(6, 20, true);
    cd.setUint16(8, 0x0800, true);
    cd.setUint16(10, 0, true);
    cd.setUint16(12, time, true);
    cd.setUint16(14, date, true);
    cd.setUint32(16, crc, true);
    cd.setUint32(20, size, true);
    cd.setUint32(24, size, true);
    cd.setUint16(28, name.length, true);
    // extra, comment, disk, internal and external attributes stay 0
    cd.setUint32(42, at, true);
    dir.push(cd, name);
    at += 30 + name.length + size;
  }
  const dirSize = dir.reduce((n, x) => n + x.byteLength, 0),
    end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, dirSize, true);
  end.setUint32(16, at, true);
  return new Blob([...out, ...dir, end], { type: 'application/zip' });
}

export { crc32, makeZip };
