import type { Bytes } from "./containers";

/** Builds small image files byte by byte for the tests; not part of the tool. */

const utf8 = (text: string) => new TextEncoder().encode(text);

export function join(...parts: (Uint8Array | number[] | string)[]): Bytes {
  return new Uint8Array(parts.flatMap((part) => [...(typeof part === "string" ? utf8(part) : part)]));
}

const u16 = (n: number) => [(n >> 8) & 255, n & 255];
const u32 = (n: number) => [...u16(n >>> 16), ...u16(n & 0xffff)];
const little = (n: number) => u32(n).reverse();

const segment = (marker: number, data: Uint8Array) => join([0xff, marker], u16(data.length + 2), data);

export interface JpegParts {
  width?: number;
  height?: number;
  exif?: Uint8Array;
  xmp?: string;
  comment?: string;
  /** Split over APP11 segments of at most `c2paPart` bytes. */
  c2pa?: Uint8Array;
  c2paPart?: number;
  extra?: Uint8Array[];
}

/** APP14 as every Adobe-style encoder writes it, edited or not. */
export const app14 = segment(0xee, join("Adobe", [0, 100, 0, 0, 0, 0, 1]));

export function jpeg({ width = 40, height = 30, exif, xmp, comment, c2pa, c2paPart = 60_000, extra = [] }: JpegParts): Bytes {
  const parts: Uint8Array[] = [new Uint8Array([0xff, 0xd8]), ...extra];
  if (exif) parts.push(segment(0xe1, join("Exif\0\0", exif)));
  if (xmp) parts.push(segment(0xe1, join("http://ns.adobe.com/xap/1.0/\0", xmp)));
  if (c2pa) {
    const header = c2pa.subarray(0, 8);
    for (let at = 8, n = 1; at < c2pa.length; at += c2paPart, n++)
      parts.push(segment(0xeb, join("JP", u16(7), u32(n), header, c2pa.subarray(at, at + c2paPart))));
  }
  if (comment) parts.push(segment(0xfe, utf8(comment)));
  parts.push(segment(0xc0, join([8], u16(height), u16(width), [1, 1, 0x11, 0])), new Uint8Array([0xff, 0xda, 0, 2, 0xff, 0xd9]));
  return join(...parts);
}

export const pngChunk = (type: string, data: Uint8Array) => join(u32(data.length), type, data, [0, 0, 0, 0]);

export const png = (...chunks: Uint8Array[]): Bytes =>
  join(
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    pngChunk("IHDR", join(u32(40), u32(30), [8, 2, 0, 0, 0])),
    pngChunk("IDAT", new Uint8Array(4)),
    ...chunks,
    pngChunk("IEND", new Uint8Array(0)),
  );

export function webp(...chunks: [string, Uint8Array][]): Bytes {
  const size = join([0, 0, 0, 0], [39, 0, 0], [29, 0, 0]);
  const body = join("WEBP", ...([["VP8X", size], ...chunks] as [string, Uint8Array][]).map(([type, data]) => join(type, little(data.length), data, data.length % 2 ? [0] : [])));
  return join("RIFF", little(body.length), body);
}

/** A big-endian TIFF block: tag → text or number, main directory and photo directory. */
export function exif(main: Record<number, string | number>, photo: Record<number, string | number | Uint8Array> = {}): Bytes {
  const directory = (tags: [number, string | number | Uint8Array][], start: number) => {
    let dataAt = start + 2 + tags.length * 12 + 4;
    const entries: Uint8Array[] = [];
    const data: Uint8Array[] = [];
    for (const [tag, value] of tags) {
      if (typeof value === "number") {
        entries.push(join(u16(tag), u16(4), u32(1), u32(value)));
        continue;
      }
      const bytes = typeof value === "string" ? join(value, [0]) : value;
      const padded = join(bytes, new Uint8Array(Math.max(0, 4 - bytes.length)));
      const inline = bytes.length <= 4;
      entries.push(join(u16(tag), u16(typeof value === "string" ? 2 : 7), u32(bytes.length), inline ? padded : u32(dataAt)));
      if (!inline) {
        data.push(bytes);
        dataAt += bytes.length;
      }
    }
    return join(u16(tags.length), ...entries, u32(0), ...data);
  };
  const list = (tags: object) => Object.entries(tags).map(([tag, value]) => [Number(tag), value] as [number, string | number | Uint8Array]);
  const pointer = 0x8769;
  const length = directory([...list(main), [pointer, 0]], 8).length;
  const first = directory([...list(main), [pointer, 8 + length]], 8);
  return join("MM", u16(42), u32(8), first, directory(list(photo), 8 + length));
}

export const xmp = (body: string) => `<x:xmpmeta xmlns:x="adobe:ns:meta/" x:xmptk="Adobe XMP Core 9.1"><rdf:RDF>${body}</rdf:RDF></x:xmpmeta>`;

type Value = string | Value[] | { [key: string]: Value };

function cbor(value: Value): Uint8Array {
  const head = (major: number, n: number) => (n < 24 ? [(major << 5) | n] : [(major << 5) | 25, ...u16(n)]);
  if (typeof value === "string") return join(head(3, utf8(value).length), value);
  if (Array.isArray(value)) return join(head(4, value.length), ...value.map(cbor));
  const entries = Object.entries(value);
  return join(head(5, entries.length), ...entries.flatMap(([key, item]) => [cbor(key), cbor(item)]));
}

const box = (type: string, body: Uint8Array) => join(u32(body.length + 8), type, body);
const superbox = (label: string, ...children: Uint8Array[]) => box("jumb", join(box("jumd", join("c2pa", new Uint8Array(12), [3], label, [0])), ...children));

export interface TestAction {
  action: string;
  digitalSourceType?: string;
  softwareAgent?: string | { name: string };
}

/** A manifest store; the last list of actions belongs to the picture itself. */
export const c2pa = (...manifests: TestAction[][]): Bytes => c2paBy("Test Signer", ...manifests);

export const c2paBy = (generator: string, ...manifests: TestAction[][]): Bytes =>
  join(
    superbox(
      "c2pa",
      ...manifests.map((actions, i) =>
        superbox(
          `urn:c2pa:${i}`,
          superbox("c2pa.assertions", superbox("c2pa.actions.v2", box("cbor", cbor({ actions: actions as unknown as Value })))),
          superbox("c2pa.claim.v2", box("cbor", cbor({ claim_generator_info: { name: generator } }))),
        ),
      ),
    ),
  );

export const SOURCE_TYPE = "http://cv.iptc.org/newscodes/digitalsourcetype/";
