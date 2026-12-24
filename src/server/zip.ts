// A small ZIP writer (no compression: photos and PDFs do not shrink). Files are written
// one at a time, so a package of hundreds of photos never sits in memory.
const TABLE = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
export function crc32(d: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < d.length; i++) c = TABLE[(c ^ d[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export interface ZipFile {
  name: string;
  data: Uint8Array;
}

/** `big` is where the ZIP64 fields start; tests lower it. */
export async function* zipChunks(files: AsyncIterable<ZipFile>, at = new Date(), big = 0xffffffff): AsyncGenerator<Uint8Array> {
  const enc = new TextEncoder();
  const time = (at.getUTCHours() << 11) | (at.getUTCMinutes() << 5) | (at.getUTCSeconds() >> 1);
  const date = ((at.getUTCFullYear() - 1980) << 9) | ((at.getUTCMonth() + 1) << 5) | at.getUTCDate();
  const central: Uint8Array[] = [];
  let offset = 0;
  for await (const f of files) {
    const name = enc.encode(f.name);
    const head = (local: boolean) => {
      const far = !local && offset >= big;
      const b = new DataView(new ArrayBuffer(local ? 30 : far ? 58 : 46));
      let p = 0;
      const u16 = (v: number) => (b.setUint16(p, v, true), (p += 2));
      const u32 = (v: number) => (b.setUint32(p, v, true), (p += 4));
      u32(local ? 0x04034b50 : 0x02014b50);
      if (!local) u16(45);
      u16(far ? 45 : 20);
      u16(0x0800); // names are UTF-8
      u16(0);
      u16(time);
      u16(date);
      u32(crc);
      u32(f.data.length);
      u32(f.data.length);
      u16(name.length);
      u16(far ? 12 : 0);
      if (!local) (u16(0), u16(0), u16(0), u32(0), u32(far ? 0xffffffff : offset));
      const fixed = p;
      if (far) (u16(1), u16(8), b.setBigUint64(p, BigInt(offset), true)); // ZIP64: the place of this file, past 4 GB
      const out = new Uint8Array(b.byteLength + name.length);
      out.set(new Uint8Array(b.buffer, 0, fixed));
      out.set(name, fixed);
      out.set(new Uint8Array(b.buffer, fixed), fixed + name.length);
      return out;
    };
    const crc = crc32(f.data);
    const local = head(true);
    central.push(head(false));
    offset += local.length + f.data.length;
    yield local;
    yield f.data;
  }
  const size = central.reduce((n, c) => n + c.length, 0);
  yield* central;
  const far = offset >= big || central.length >= 0xffff || size >= big;
  if (far) {
    const e = new DataView(new ArrayBuffer(76));
    e.setUint32(0, 0x06064b50, true);
    e.setBigUint64(4, 44n, true);
    e.setUint16(12, 45, true);
    e.setUint16(14, 45, true);
    e.setBigUint64(24, BigInt(central.length), true);
    e.setBigUint64(32, BigInt(central.length), true);
    e.setBigUint64(40, BigInt(size), true);
    e.setBigUint64(48, BigInt(offset), true);
    e.setUint32(56, 0x07064b50, true);
    e.setBigUint64(64, BigInt(offset + size), true);
    e.setUint32(72, 1, true);
    yield new Uint8Array(e.buffer);
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, far ? 0xffff : central.length, true);
  end.setUint16(10, far ? 0xffff : central.length, true);
  end.setUint32(12, far ? 0xffffffff : size, true);
  end.setUint32(16, far ? 0xffffffff : offset, true);
  yield new Uint8Array(end.buffer);
}

export function toStream(chunks: AsyncGenerator<Uint8Array>): ReadableStream<Uint8Array> {
  return new ReadableStream({
    async pull(c) {
      try {
        const { value, done } = await chunks.next();
        if (done) c.close();
        else c.enqueue(value);
      } catch (e) {
        c.error(e);
      }
    },
    async cancel() {
      await chunks.return(undefined);
    },
  });
}
