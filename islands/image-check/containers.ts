/**
 * Opens JPEG, PNG and WebP files far enough to hand out their metadata blocks.
 * Only the container is read here; what the blocks say is for the other files
 * in this folder. Every length comes from the file and is checked before use:
 * a truncated or hostile file yields fewer blocks, never an exception.
 */

export type Bytes = Uint8Array<ArrayBuffer>;
export type ImageFormat = "jpeg" | "png" | "webp";

export interface TextEntry {
  keyword: string;
  text: string;
}

export interface RawMetadata {
  format: ImageFormat;
  width: number;
  height: number;
  /** The TIFF structure inside the EXIF block. */
  exif?: Bytes;
  /** XMP packets, a JPEG's extended packet included. */
  xmp: string;
  /** The C2PA manifest store (Content Credentials). */
  c2pa?: Bytes;
  /** PNG text chunks; JPEG comments arrive with an empty keyword. */
  texts: TextEntry[];
}

/** A compressed text chunk may expand to this much, not more. */
const MAX_INFLATED = 4 * 1024 * 1024;

const latin1 = (bytes: Uint8Array) => new TextDecoder("latin1").decode(bytes);
const utf8 = (bytes: Uint8Array) => new TextDecoder("utf-8").decode(bytes);
const viewOf = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
/** Byte by byte: the "latin1" decoder is Windows-1252 and changes 0x80 to 0x9F. */
const startsWith = (bytes: Uint8Array, text: string) => [...text].every((char, i) => bytes[i] === char.charCodeAt(0));

function concat(parts: Uint8Array[]): Bytes {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

export function formatOf(bytes: Uint8Array): ImageFormat | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpeg";
  if (startsWith(bytes, "\x89PNG\r\n\x1a\n")) return "png";
  if (startsWith(bytes, "RIFF") && latin1(bytes.subarray(8, 12)) === "WEBP") return "webp";
  return null;
}

const EXIF = "Exif\0\0";
const XMP = "http://ns.adobe.com/xap/1.0/\0";
const XMP_EXTENDED = "http://ns.adobe.com/xmp/extension/\0";
/** After the signature: a 32-character id, the full length and this part's offset. */
const XMP_EXTENDED_HEADER = XMP_EXTENDED.length + 40;

/**
 * C2PA in APP11 segments (ISO 19566-5, D.2): "JP", a box number, a sequence
 * number, then the box. Every segment repeats the 8-byte box header, which
 * only the first one may contribute.
 */
function joinJumbf(segments: Uint8Array[]): Bytes | undefined {
  let box: number | null = null;
  const parts: Uint8Array[] = [];
  for (const segment of segments) {
    if (segment.length <= 16 || !startsWith(segment, "JP")) continue;
    const number = viewOf(segment).getUint16(2);
    if (box === null && latin1(segment.subarray(24, 28)) === "c2pa") {
      box = number;
      parts.push(segment.subarray(8));
    } else if (box === number) {
      parts.push(segment.subarray(16));
    }
  }
  return parts.length > 0 ? concat(parts) : undefined;
}

/** SOF0 to SOF15 carry the size; C4, C8 and CC in that range are other markers. */
const isFrameHeader = (marker: number) => marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);

function readJpeg(bytes: Bytes): RawMetadata {
  const view = viewOf(bytes);
  const out: RawMetadata = { format: "jpeg", width: 0, height: 0, xmp: "", texts: [] };
  const app11: Uint8Array[] = [];
  const extended: { offset: number; data: Uint8Array }[] = [];
  let at = 2;
  while (at + 4 <= bytes.length && bytes[at] === 0xff) {
    const marker = bytes[at + 1]!;
    if (marker === 0xff) {
      at++; // fill byte
      continue;
    }
    if (marker === 0xda || marker === 0xd9) break;
    const length = view.getUint16(at + 2);
    if (length < 2) break;
    const data = bytes.subarray(at + 4, at + 2 + length);
    if (marker === 0xe1 && startsWith(data, EXIF)) out.exif ??= data.slice(EXIF.length);
    else if (marker === 0xe1 && startsWith(data, XMP)) out.xmp += utf8(data.subarray(XMP.length));
    else if (marker === 0xe1 && startsWith(data, XMP_EXTENDED) && data.length > XMP_EXTENDED_HEADER)
      extended.push({ offset: viewOf(data).getUint32(XMP_EXTENDED_HEADER - 4), data: data.subarray(XMP_EXTENDED_HEADER) });
    else if (marker === 0xeb) app11.push(data);
    else if (marker === 0xfe) out.texts.push({ keyword: "", text: utf8(data) });
    else if (isFrameHeader(marker) && data.length >= 5) {
      out.height = viewOf(data).getUint16(1);
      out.width = viewOf(data).getUint16(3);
    }
    at += 2 + length;
  }
  if (extended.length > 0) out.xmp += utf8(concat(extended.sort((a, b) => a.offset - b.offset).map((part) => part.data)));
  out.c2pa = joinJumbf(app11);
  return out;
}

async function inflate(data: Bytes): Promise<Bytes | null> {
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate")).getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return concat(parts);
      size += value.length;
      if (size > MAX_INFLATED) {
        await reader.cancel();
        return null;
      }
      parts.push(value);
    }
  } catch {
    return null; // damaged chunk: the rest of the file is still worth reading
  }
}

/** The bytes up to the next zero, and where the rest begins. */
function untilZero(data: Bytes, from: number): [Bytes, number] {
  const end = data.indexOf(0, from);
  return end < 0 ? [data.subarray(from), data.length] : [data.subarray(from, end), end + 1];
}

/** `tEXt`, `zTXt` and `iTXt`: keyword, zero, then per type flags and the text. */
async function pngText(type: string, data: Bytes): Promise<TextEntry | null> {
  const [name, next] = untilZero(data, 0);
  const keyword = latin1(name);
  if (type === "tEXt") {
    // Latin-1 by the standard, UTF-8 in many generators' files.
    const body = data.subarray(next);
    const text = utf8(body);
    return { keyword, text: text.includes("\ufffd") ? latin1(body) : text };
  }
  let body: Bytes | null;
  if (type === "zTXt") {
    body = await inflate(data.slice(next + 1));
  } else {
    const [, afterLanguage] = untilZero(data, next + 2);
    const [, start] = untilZero(data, afterLanguage);
    body = data[next] === 1 ? await inflate(data.slice(start)) : data.subarray(start);
  }
  return body && { keyword, text: type === "zTXt" ? latin1(body) : utf8(body) };
}

async function readPng(bytes: Bytes): Promise<RawMetadata> {
  const view = viewOf(bytes);
  const out: RawMetadata = { format: "png", width: 0, height: 0, xmp: "", texts: [] };
  let at = 8;
  while (at + 8 <= bytes.length) {
    const length = view.getUint32(at);
    const type = latin1(bytes.subarray(at + 4, at + 8));
    const data = bytes.subarray(at + 8, at + 8 + length);
    if (type === "IEND") break;
    if (type === "IHDR" && data.length >= 8) {
      out.width = view.getUint32(at + 8);
      out.height = view.getUint32(at + 12);
    } else if (type === "eXIf") out.exif = data.slice();
    else if (type === "caBX") out.c2pa = data.slice();
    else if (type === "tEXt" || type === "zTXt" || type === "iTXt") {
      const entry = await pngText(type, data);
      if (entry?.keyword === "XML:com.adobe.xmp") out.xmp += entry.text;
      else if (entry) out.texts.push(entry);
    }
    at += 12 + length;
  }
  return out;
}

/** The canvas size from whichever of WebP's three image chunks comes first. */
function webpSize(type: string, data: Uint8Array): [number, number] | null {
  const view = viewOf(data);
  if (type === "VP8X" && data.length >= 10)
    return [1 + view.getUint16(4, true) + (data[6]! << 16), 1 + view.getUint16(7, true) + (data[9]! << 16)];
  if (type === "VP8 " && data.length >= 10) return [view.getUint16(6, true) & 0x3fff, view.getUint16(8, true) & 0x3fff];
  if (type === "VP8L" && data.length >= 5) {
    const bits = view.getUint32(1, true);
    return [1 + (bits & 0x3fff), 1 + ((bits >>> 14) & 0x3fff)];
  }
  return null;
}

function readWebp(bytes: Bytes): RawMetadata {
  const view = viewOf(bytes);
  const out: RawMetadata = { format: "webp", width: 0, height: 0, xmp: "", texts: [] };
  let at = 12;
  while (at + 8 <= bytes.length) {
    const type = latin1(bytes.subarray(at, at + 4));
    const length = view.getUint32(at + 4, true);
    const data = bytes.subarray(at + 8, at + 8 + length);
    if (type === "EXIF") out.exif = data.slice(startsWith(data, EXIF) ? EXIF.length : 0);
    else if (type === "XMP ") out.xmp += utf8(data);
    else if (type === "C2PA") out.c2pa = data.slice();
    else if (out.width === 0) [out.width, out.height] = webpSize(type, data) ?? [0, 0];
    at += 8 + length + (length % 2);
  }
  return out;
}

export async function readContainer(bytes: Bytes): Promise<RawMetadata | null> {
  const format = formatOf(bytes);
  if (format === "jpeg") return readJpeg(bytes);
  if (format === "png") return readPng(bytes);
  if (format === "webp") return readWebp(bytes);
  return null;
}
