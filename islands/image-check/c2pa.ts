import type { Bytes } from "./containers";
import { sourceTypeTerm } from "./xmp";

/**
 * Reads what Content Credentials (C2PA) say about a picture's making: JUMBF
 * boxes holding CBOR. The signature is NOT checked, that takes certificates
 * and a trust list. The page says so wherever it shows these statements.
 */

export interface C2paAction {
  action: string;
  agent?: string;
  when?: string;
  sourceType?: string;
  /** False for a step from the history of a picture that went into this one. */
  own: boolean;
}

export interface C2pa {
  generators: string[];
  actions: C2paAction[];
}

type Cbor = string | number | boolean | null | Uint8Array | Cbor[] | Map<Cbor, Cbor>;

const MAX_DEPTH = 32;

/** RFC 8949, reduced to what manifests use. Throws on damaged input. */
function decodeCbor(data: Uint8Array): Cbor {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let at = 0;
  const length = (info: number): number => {
    if (info < 24) return info;
    const start = at;
    if (info === 24) return (at += 1), view.getUint8(start);
    if (info === 25) return (at += 2), view.getUint16(start);
    if (info === 26) return (at += 4), view.getUint32(start);
    if (info === 27) return (at += 8), Number(view.getBigUint64(start));
    throw new RangeError("unsupported CBOR length");
  };
  const take = (size: number) => {
    if (at + size > data.length) throw new RangeError("CBOR ends early");
    return data.subarray(at, (at += size));
  };
  const item = (depth: number): Cbor => {
    if (depth > MAX_DEPTH) throw new RangeError("CBOR too deep");
    const head = view.getUint8(at++);
    const major = head >> 5;
    const info = head & 31;
    const open = info === 31;
    const ended = () => open && data[at] === 0xff && ++at > 0;
    if (major === 7) {
      if (info >= 24) take(2 ** (info - 24)); // floats and simple values: skipped
      return info === 20 ? false : info === 21 ? true : null;
    }
    if (open && major >= 2 && major <= 5) {
      const items: Cbor[] = [];
      while (!ended()) items.push(item(depth + 1));
      if (major === 4) return items;
      if (major === 5) return new Map(Array.from({ length: items.length >> 1 }, (_, i) => [items[2 * i]!, items[2 * i + 1]!]));
      return major === 3 ? items.join("") : null;
    }
    const n = length(info);
    if (major === 0) return n;
    if (major === 1) return -1 - n;
    if (major === 2) return take(n);
    if (major === 3) return new TextDecoder().decode(take(n));
    if (major === 6) return item(depth + 1);
    const list: Cbor[] = [];
    for (let i = 0; i < n * (major === 5 ? 2 : 1); i++) list.push(item(depth + 1));
    return major === 4 ? list : new Map(Array.from({ length: n }, (_, i) => [list[2 * i]!, list[2 * i + 1]!]));
  };
  return item(0);
}

interface LabelledCbor {
  label: string;
  value: Cbor;
  /** Position of the manifest it belongs to; the last manifest is the picture's own. */
  manifest: number;
}

/** Every CBOR box with the label of the superbox around it: store, manifest, assertion. */
function cborBoxes(data: Uint8Array, depth = 0, manifest = 0): LabelledCbor[] {
  if (depth > MAX_DEPTH) return [];
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const out: LabelledCbor[] = [];
  let label = "";
  let at = 0;
  while (at + 8 <= data.length) {
    const size = view.getUint32(at) || data.length - at;
    if (size < 8) break;
    const type = new TextDecoder("latin1").decode(data.subarray(at + 4, at + 8));
    const body = data.subarray(at + 8, at + size);
    if (type === "jumd") {
      // 16 bytes of type id, one byte of flags, then the label up to a zero.
      const end = body.indexOf(0, 17);
      label = new TextDecoder().decode(body.subarray(17, end < 0 ? undefined : end));
    } else if (type === "jumb") {
      out.push(...cborBoxes(body, depth + 1, depth === 1 ? at : manifest));
    } else if (type === "cbor") {
      try {
        out.push({ label, manifest, value: decodeCbor(body) });
      } catch {
        // One unreadable assertion must not hide the others.
      }
    }
    at += size;
  }
  return out;
}

const get = (value: Cbor | undefined, key: string) => (value instanceof Map ? value.get(key) : undefined);
const asText = (value: Cbor | undefined) => (typeof value === "string" && value !== "" ? value : undefined);
const asList = (value: Cbor | undefined): Cbor[] => (Array.isArray(value) ? value : value === undefined ? [] : [value]);

export function readC2pa(store: Bytes): C2pa {
  const out: C2pa = { generators: [], actions: [] };
  const boxes = cborBoxes(store);
  const ownManifest = Math.max(...boxes.map((box) => box.manifest));
  for (const { label, value, manifest } of boxes) {
    if (/^c2pa\.claim(\.v\d+)?$/.test(label)) {
      const named = asList(get(value, "claim_generator_info")).map((info) => asText(get(info, "name")));
      const names = named.some(Boolean) ? named : [asText(get(value, "claim_generator"))];
      for (const name of names) if (name && !out.generators.includes(name)) out.generators.push(name);
    } else if (/^c2pa\.actions(\.v\d+)?(__\d+)?$/.test(label)) {
      for (const entry of asList(get(value, "actions"))) {
        const agent = get(entry, "softwareAgent");
        const source = asText(get(entry, "digitalSourceType"));
        out.actions.push({
          action: asText(get(entry, "action")) ?? "",
          agent: asText(agent) ?? asText(get(agent, "name")),
          when: asText(get(entry, "when")),
          sourceType: source && sourceTypeTerm(source),
          own: manifest === ownManifest,
        });
      }
    }
  }
  return out;
}
