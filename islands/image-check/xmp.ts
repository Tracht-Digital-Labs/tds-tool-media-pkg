/**
 * Reads single properties from an XMP packet. XMP may write each property as
 * an attribute or as an element, and lists wrap their values once more. A few
 * named properties are all this tool needs, so there is no XML parser here.
 */

export interface HistoryStep {
  action?: string;
  agent?: string;
  when?: string;
}

export interface Xmp {
  creatorTool?: string;
  credit?: string;
  /** Last path segments of the IPTC digital source types. */
  sourceTypes: string[];
  history: HistoryStep[];
}

const ENTITIES: Record<string, string> = { "&lt;": "<", "&gt;": ">", "&quot;": '"', "&apos;": "'", "&amp;": "&" };
const unescape = (text: string) => text.replace(/&(?:lt|gt|quot|apos|amp);/g, (entity) => ENTITIES[entity]!);

function values(xml: string, property: string): string[] {
  const pattern = new RegExp(
    `${property}\\s*=\\s*(?:"([^"]*)"|'([^']*)')|<${property}\\b[^>]*?rdf:resource\\s*=\\s*["']([^"']*)["'][^>]*>|<${property}\\b[^>]*>([\\s\\S]*?)</${property}>`,
    "g",
  );
  return [...xml.matchAll(pattern)]
    .map((m) => unescape((m[1] ?? m[2] ?? m[3] ?? m[4] ?? "").replace(/<[^>]*>/g, " ")).trim())
    .filter(Boolean);
}

/** The vocabulary term at the end of a source type's address. */
export const sourceTypeTerm = (uri: string): string => uri.trim().split(/[/:]/).at(-1) ?? "";

export function readXmp(xml: string): Xmp {
  const history = /<xmpMM:History\b[\s\S]*?<\/xmpMM:History>/.exec(xml)?.[0] ?? "";
  // Each step is one list item; its properties are attributes or elements within.
  const steps = history.match(/<rdf:li\b[\s\S]*?(?:\/>|<\/rdf:li>)/g) ?? [];
  return {
    creatorTool: values(xml, "xmp:CreatorTool")[0],
    credit: values(xml, "photoshop:Credit")[0],
    sourceTypes: values(xml, "Iptc4xmpExt:DigitalSourceType").map(sourceTypeTerm),
    history: steps.map((step) => ({
      action: values(step, "stEvt:action")[0],
      agent: values(step, "stEvt:softwareAgent")[0],
      when: values(step, "stEvt:when")[0],
    })),
  };
}
