import type { Bytes } from "./containers";

export interface Exif {
  make?: string;
  model?: string;
  software?: string;
  description?: string;
  comment?: string;
  /** `YYYY:MM:DD HH:MM:SS`, local time of the device, as EXIF stores it. */
  modified?: string;
  captured?: string;
  width?: number;
  height?: number;
  hasLocation: boolean;
  /** 1 to 8, how the stored pixels have to be turned for display. */
  orientation: number;
}

const TYPE_SIZE: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };

interface Entry {
  type: number;
  data: Bytes;
}

/** One directory as tag → raw value. */
function readDirectory(tiff: Bytes, view: DataView, offset: number, little: boolean): Map<number, Entry> {
  const entries = new Map<number, Entry>();
  if (offset + 2 > tiff.length) return entries;
  const count = view.getUint16(offset, little);
  for (let i = 0; i < count; i++) {
    const at = offset + 2 + i * 12;
    if (at + 12 > tiff.length) return entries;
    const type = view.getUint16(at + 2, little);
    const size = (TYPE_SIZE[type] ?? 0) * view.getUint32(at + 4, little);
    const start = size <= 4 ? at + 8 : view.getUint32(at + 8, little);
    if (size > 0 && start + size <= tiff.length) entries.set(view.getUint16(at, little), { type, data: tiff.subarray(start, start + size) });
  }
  return entries;
}

/** UserComment: eight bytes name the encoding; its UTF-16 comes in either byte order. */
function decodeComment(data: Bytes): string {
  const encoding = new TextDecoder("latin1").decode(data.subarray(0, 8));
  const body = data.subarray(8);
  if (!encoding.startsWith("UNICODE")) return new TextDecoder().decode(body);
  const zerosFirst = body.filter((byte, i) => byte === 0 && i % 2 === 0).length;
  return new TextDecoder(zerosFirst > body.length / 4 ? "utf-16be" : "utf-16le").decode(body);
}

const clean = (text: string) => text.replace(/\0[\s\S]*$/, "").trim() || undefined;

export function readExif(tiff: Bytes): Exif | null {
  const order = new TextDecoder("latin1").decode(tiff.subarray(0, 2));
  if (tiff.length < 8 || (order !== "II" && order !== "MM")) return null;
  const little = order === "II";
  const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength);

  const number = (entry?: Entry) => {
    if (!entry || (entry.type !== 3 && entry.type !== 4)) return undefined;
    const v = new DataView(entry.data.buffer, entry.data.byteOffset, entry.data.byteLength);
    return entry.type === 3 ? v.getUint16(0, little) : v.getUint32(0, little);
  };
  const text = (entry?: Entry) => (entry ? clean(new TextDecoder().decode(entry.data)) : undefined);

  const main = readDirectory(tiff, view, view.getUint32(4, little), little);
  const pointer = number(main.get(0x8769));
  const photo = pointer ? readDirectory(tiff, view, pointer, little) : new Map<number, Entry>();
  const comment = photo.get(0x9286);

  return {
    make: text(main.get(0x010f)),
    model: text(main.get(0x0110)),
    software: text(main.get(0x0131)),
    description: text(main.get(0x010e)),
    comment: comment ? clean(decodeComment(comment.data)) : undefined,
    modified: text(main.get(0x0132)),
    captured: text(photo.get(0x9003)),
    width: number(photo.get(0xa002)),
    height: number(photo.get(0xa003)),
    orientation: number(main.get(0x0112)) ?? 1,
    hasLocation: main.has(0x8825),
  };
}

/** Milliseconds for comparing two EXIF times of the same file; the zone cancels out. */
export function exifTime(value?: string): number | null {
  const m = value?.match(/^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)/);
  if (!m || m[1] === "0000") return null;
  return Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!, +m[6]!);
}
