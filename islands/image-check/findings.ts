import { readC2pa } from "./c2pa";
import type { RawMetadata } from "./containers";
import { exifTime, readExif } from "./exif";
import { readXmp } from "./xmp";

/**
 * What the metadata allows to be said about a picture. Everything here repeats
 * a statement found in the file; nothing is guessed from the pixels, and
 * finding nothing is not a statement that the picture is unedited.
 */

/** statement: the file says so. hint: fits an edit, has harmless causes too. info: neutral. */
export type Level = "statement" | "hint" | "info";
export type Source = "c2pa" | "xmp" | "exif" | "text";

export type FindingId = keyof typeof LEVELS;

const LEVELS = {
  aiGenerated: "statement",
  aiPartly: "statement",
  aiIngredient: "statement",
  aiProgram: "statement",
  aiPrompt: "statement",
  aiNote: "statement",
  editor: "statement",
  editedMedia: "statement",
  editSteps: "statement",
  history: "statement",
  modifiedLater: "hint",
  sizeDiffers: "hint",
  credentials: "info",
  capture: "info",
  camera: "info",
  captured: "info",
  software: "info",
  location: "info",
} as const satisfies Record<string, Level>;

export interface Finding {
  id: FindingId;
  level: Level;
  sources: Source[];
  /** Taken from the file as it stands: a program, a note, a time. */
  values: string[];
}

export type Verdict = "ai" | "edited" | "hint" | "nothing";

/** IPTC digital source types: https://cv.iptc.org/newscodes/digitalsourcetype/ */
const SOURCE_TYPES: Record<string, FindingId> = {
  trainedAlgorithmicMedia: "aiGenerated",
  compositeWithTrainedAlgorithmicMedia: "aiPartly",
  compositeSynthetic: "aiPartly",
  composite: "editedMedia",
  compositeCapture: "editedMedia",
  humanEdits: "editedMedia",
  minorHumanEdits: "editedMedia",
  algorithmicallyEnhanced: "editedMedia",
  digitalCapture: "capture",
  computationalCapture: "capture",
};

const AI_PROGRAMS =
  /\b(?:midjourney|dall[·\-. ]?e|chatgpt|openai|stable diffusion|novelai|comfyui|invokeai|automatic1111|adobe firefly|leonardo\.ai|ideogram|made with google ai)\b/i;

/** Phones and cameras write their firmware into the same field, so only known editors count. */
const EDITORS =
  /\b(?:photoshop|lightroom|adobe express|adobe illustrator|adobe indesign|camera raw|gimp|affinity|pixelmator|snapseed|canva|capture one|darktable|rawtherapee|luminar|picsart|facetune|faceapp|vsco|paint\.net|paintshop|krita|photopea|photoscape|polarr|photoroom|remini|topaz|dxo|meitu|beautyplus|fotor|pixlr|acdsee|irfanview|xnview|imagemagick|windows photo)/i;

const AI_NOTE =
  /\b(?:KI|AI)[- ](?:generiert|erzeugt|erstellt|bearbeitet|generated|created|edited)|\bmit (?:KI|künstlicher Intelligenz) (?:generiert|erzeugt|erstellt|bearbeitet)|\b(?:generated|created|made|edited) (?:with|by|using) (?:AI|artificial intelligence)\b/i;

/** C2PA actions that change what the picture shows; saving and converting do not. */
export const EDIT_ACTIONS = [
  "adjustedColor",
  "color_adjustments",
  "cropped",
  "deleted",
  "drawing",
  "edited",
  "enhanced",
  "filtered",
  "placed",
  "removed",
  "resized",
] as const;
export type EditAction = (typeof EDIT_ACTIONS)[number];
const isEditAction = (name: string): name is EditAction => (EDIT_ACTIONS as readonly string[]).includes(name);

/** Two exposures of one shot may lie seconds apart; an edit takes longer. */
const SAME_SHOT_MS = 60_000;

/** The name of the generator whose settings a text entry holds, or null. */
function promptOwner(keyword: string, text: string): string | null {
  if (keyword.startsWith("invokeai_")) return "InvokeAI";
  if (keyword === "prompt" && text.includes('"class_type"')) return "ComfyUI";
  if (/\bSteps: \d+/.test(text) && /\bSampler: /.test(text)) return "Stable Diffusion";
  return null;
}

/** Whether a program name stands for AI or editing. Signers write "Adobe_Photoshop/25.1". */
function programKind(name: string): "aiProgram" | "editor" | null {
  const words = name.replace(/_/g, " ");
  if (AI_PROGRAMS.test(words)) return "aiProgram";
  return EDITORS.test(words) ? "editor" : null;
}

export function findTraces(raw: RawMetadata): Finding[] {
  const found = new Map<string, Finding>();
  /** The same statement from two places is one finding with two sources. */
  const add = (id: FindingId, source: Source, ...values: string[]) => {
    const key = [id, ...values].join("\0");
    const known = found.get(key);
    if (!known) found.set(key, { id, level: LEVELS[id], sources: [source], values });
    else if (!known.sources.includes(source)) known.sources.push(source);
  };
  const addProgram = (name: string | undefined, source: Source) => {
    if (name) add(programKind(name) ?? "software", source, name);
  };

  if (raw.c2pa) {
    const { generators, actions } = readC2pa(raw.c2pa);
    for (const { action, agent, sourceType, own } of actions) {
      const id = SOURCE_TYPES[sourceType ?? ""];
      const by = agent ? [agent] : [];
      if (id === "aiGenerated" && !own) add("aiIngredient", "c2pa", ...by);
      else if (id === "aiGenerated" && action !== "c2pa.created") add("aiPartly", "c2pa", ...by);
      else if (id) add(id, "c2pa", ...by);
    }
    const steps = actions.map((step) => step.action.replace(/^c2pa\./, "")).filter(isEditAction);
    if (steps.length > 0) add("editSteps", "c2pa", ...new Set(steps));
    // Names the source types above have not covered; unknown ones may be cameras.
    const aiKnown = [...found.values()].some((finding) => finding.id.startsWith("ai"));
    for (const name of new Set([...generators, ...actions.flatMap((step) => step.agent ?? [])])) {
      const kind = programKind(name);
      if (kind === "editor" || (kind === "aiProgram" && !aiKnown)) add(kind, "c2pa", name);
    }
    add("credentials", "c2pa", ...generators);
  }

  const xmp = readXmp(raw.xmp);
  for (const type of xmp.sourceTypes) {
    const id = SOURCE_TYPES[type];
    if (id) add(id, "xmp");
  }
  if (xmp.credit && /edited with google ai/i.test(xmp.credit)) add("aiPartly", "xmp", "Google AI");
  else if (xmp.credit && AI_PROGRAMS.test(xmp.credit)) add("aiProgram", "xmp", xmp.credit);
  addProgram(xmp.creatorTool, "xmp");
  if (xmp.history.length > 0) {
    const agents = xmp.history.flatMap((step) => step.agent ?? []);
    add("history", "xmp", String(xmp.history.length), ...new Set(agents));
  }

  const exif = raw.exif && readExif(raw.exif);
  if (exif) {
    addProgram(exif.software, "exif");
    const camera = [exif.make, exif.model].filter(Boolean).join(" ");
    if (camera) add("camera", "exif", camera);
    const captured = exifTime(exif.captured);
    const modified = exifTime(exif.modified);
    if (captured !== null) add("captured", "exif", exif.captured!);
    if (captured !== null && modified !== null && modified - captured > SAME_SHOT_MS)
      add("modifiedLater", "exif", exif.captured!, exif.modified!);
    if (exif.width && exif.height && raw.width && raw.height) {
      const stated = [exif.width, exif.height].sort((a, b) => a - b).join();
      const actual = [raw.width, raw.height].sort((a, b) => a - b).join();
      if (stated !== actual) add("sizeDiffers", "exif", `${exif.width} × ${exif.height}`, `${raw.width} × ${raw.height}`);
    }
    if (exif.hasLocation) add("location", "exif");
  }

  const notes = [
    ...raw.texts.map((entry) => ({ ...entry, source: "text" as const })),
    ...[exif?.description, exif?.comment].flatMap((text) => (text ? [{ keyword: "", text, source: "exif" as const }] : [])),
  ];
  for (const { keyword, text, source } of notes) {
    const owner = promptOwner(keyword, text);
    if (owner) add("aiPrompt", source, owner);
    else if (keyword === "Software") addProgram(text, source);
    else if (AI_NOTE.test(text)) add("aiNote", source, text.slice(0, 200));
  }

  const order: Level[] = ["statement", "hint", "info"];
  return [...found.values()].sort((a, b) => order.indexOf(a.level) - order.indexOf(b.level));
}

export function verdictOf(findings: Finding[]): Verdict {
  if (findings.some((finding) => finding.id.startsWith("ai"))) return "ai";
  if (findings.some((finding) => finding.level === "statement")) return "edited";
  return findings.some((finding) => finding.level === "hint") ? "hint" : "nothing";
}
