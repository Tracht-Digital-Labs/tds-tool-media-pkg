import { describe, expect, it } from "vitest";
import { readContainer, type Bytes } from "./containers";
import { amplifyDifference } from "./errorLevels";
import { findTraces, verdictOf } from "./findings";
import { SOURCE_TYPE, app14, c2pa, c2paBy, exif, jpeg, join, png, pngChunk, webp, xmp } from "./testFiles";

const SOFTWARE = 0x0131;
const MODIFIED = 0x0132;
const CAPTURED = 0x9003;
const COMMENT = 0x9286;

async function check(file: Bytes) {
  const raw = await readContainer(file);
  if (!raw) throw new Error("not read");
  const findings = findTraces(raw);
  return { raw, findings, ids: findings.map((finding) => finding.id), verdict: verdictOf(findings) };
}

const created = { action: "c2pa.created", digitalSourceType: `${SOURCE_TYPE}trainedAlgorithmicMedia`, softwareAgent: { name: "Generator" } };
const sourceTypeXmp = (type: string) => xmp(`<Iptc4xmpExt:DigitalSourceType>${SOURCE_TYPE}${type}</Iptc4xmpExt:DigitalSourceType>`);

describe("what must not count as a trace", () => {
  it("finds nothing in a file without metadata and does not call it genuine", async () => {
    for (const file of [jpeg({}), png(), webp()]) expect(await check(file)).toMatchObject({ ids: [], verdict: "nothing" });
  });

  it("ignores the Adobe marker that ordinary encoders write", async () => {
    expect((await check(jpeg({ extra: [app14] }))).ids).toEqual([]);
  });

  it("ignores the XMP toolkit's name", async () => {
    expect((await check(jpeg({ xmp: xmp("") }))).ids).toEqual([]);
  });

  it("treats phone firmware in the software field as neutral", async () => {
    const { ids, verdict } = await check(jpeg({ exif: exif({ 0x010f: "Apple", 0x0110: "iPhone 17", [SOFTWARE]: "26.1" }, { [CAPTURED]: "2026:12:01 10:00:00" }) }));
    expect(ids).toEqual(["software", "camera", "captured"]);
    expect(verdict).toBe("nothing");
  });

  it("treats a camera's signed original as neutral", async () => {
    const { ids, verdict } = await check(jpeg({ c2pa: c2pa([{ action: "c2pa.created", digitalSourceType: `${SOURCE_TYPE}digitalCapture` }]) }));
    expect(ids).toEqual(["capture", "credentials"]);
    expect(verdict).toBe("nothing");
  });

  it("accepts the few seconds between capture and saving, and a turned picture", async () => {
    const file = jpeg({
      width: 30,
      height: 40,
      exif: exif({ [MODIFIED]: "2026:12:01 10:00:20" }, { [CAPTURED]: "2026:12:01 10:00:00", 0xa002: 40, 0xa003: 30 }),
    });
    expect((await check(file)).ids).toEqual(["captured"]);
  });
});

describe("AI statements", () => {
  it("tells generated from partly generated", async () => {
    expect((await check(webp(["XMP ", join(sourceTypeXmp("trainedAlgorithmicMedia"))]))).ids).toEqual(["aiGenerated"]);
    expect((await check(webp(["XMP ", join(sourceTypeXmp("compositeWithTrainedAlgorithmicMedia"))]))).ids).toEqual(["aiPartly"]);
  });

  it("reads Content Credentials from JPEG, PNG and WebP, also split over segments", async () => {
    const store = c2pa([created]);
    for (const file of [jpeg({ c2pa: store }), jpeg({ c2pa: store, c2paPart: 100 }), png(pngChunk("caBX", store)), webp(["C2PA", store])]) {
      const { findings, verdict } = await check(file);
      expect(findings.map(({ id, values }) => [id, values])).toEqual([
        ["aiGenerated", ["Generator"]],
        ["credentials", ["Test Signer"]],
      ]);
      expect(verdict).toBe("ai");
    }
  });

  it("does not call a picture generated because one of its sources was", async () => {
    const { ids } = await check(jpeg({ c2pa: c2pa([created], [{ action: "c2pa.opened" }, { action: "c2pa.cropped" }]) }));
    expect(ids).toEqual(["aiIngredient", "editSteps", "credentials"]);
  });

  it("calls a generated element placed into a picture an edit with AI", async () => {
    expect((await check(jpeg({ c2pa: c2pa([{ ...created, action: "c2pa.placed" }]) }))).ids).toContain("aiPartly");
  });

  it("knows an AI program by name when the source type is missing", async () => {
    const { ids, verdict } = await check(jpeg({ c2pa: c2pa([{ action: "c2pa.created", softwareAgent: "DALL·E" }]) }));
    expect(ids).toEqual(["aiProgram", "credentials"]);
    expect(verdict).toBe("ai");
  });

  it("does not repeat a generator the source type already named", async () => {
    expect((await check(jpeg({ c2pa: c2paBy("OpenAI Media Service API", [{ ...created, softwareAgent: "ChatGPT" }]) }))).ids).toEqual(["aiGenerated", "credentials"]);
  });

  it("recognises generator settings by content, not by the keyword alone", async () => {
    const text = (keyword: string, body: string) => png(pngChunk("tEXt", join(keyword, [0], body)));
    expect((await check(text("parameters", "a cat\nSteps: 20, Sampler: Euler a, Seed: 1"))).findings[0]).toMatchObject({ id: "aiPrompt", values: ["Stable Diffusion"] });
    expect((await check(text("prompt", '{"3":{"class_type":"KSampler"}}'))).findings[0]).toMatchObject({ id: "aiPrompt", values: ["ComfyUI"] });
    expect((await check(text("prompt", "Please write"))).ids).toEqual([]);
  });

  it("reads generator settings from an EXIF comment in UTF-16", async () => {
    const utf16 = [..."Steps: 20, Sampler: Euler"].flatMap((c) => [0, c.charCodeAt(0)]);
    expect((await check(jpeg({ exif: exif({}, { [COMMENT]: join("UNICODE\0", utf16) }) }))).ids).toEqual(["aiPrompt"]);
  });

  it("recognises the note our own labelling tool writes", async () => {
    const note = "AI-generated image. Symbolbild";
    expect((await check(jpeg({ comment: `${note}: Tool` }))).ids).toEqual(["aiNote"]);
    expect((await check(png(pngChunk("iTXt", join("Description", [0, 0, 0, 0, 0], note))))).findings[0]).toMatchObject({ id: "aiNote", values: [note] });
    expect((await check(jpeg({ comment: "Dieses Bild wurde mit künstlicher Intelligenz erzeugt (Symbolbild)." }))).ids).toEqual(["aiNote"]);
  });

  it("reads compressed text chunks", async () => {
    const stream = new Blob(["AI-generated"]).stream().pipeThrough(new CompressionStream("deflate"));
    const packed = new Uint8Array(await new Response(stream).arrayBuffer());
    expect((await check(png(pngChunk("zTXt", join("Comment", [0, 0], packed))))).ids).toEqual(["aiNote"]);
    expect((await check(png(pngChunk("iTXt", join("Comment", [0, 1, 0, 0, 0], packed))))).ids).toEqual(["aiNote"]);
  });
});

describe("editing statements", () => {
  it("names an editor once, with every place it was found", async () => {
    const { findings, verdict } = await check(
      jpeg({ exif: exif({ [SOFTWARE]: "Adobe Photoshop 27.0" }), xmp: xmp('<rdf:Description xmp:CreatorTool="Adobe Photoshop 27.0"/>') }),
    );
    expect(findings).toEqual([{ id: "editor", level: "statement", sources: ["xmp", "exif"], values: ["Adobe Photoshop 27.0"] }]);
    expect(verdict).toBe("edited");
  });

  it("knows an editor that only signed the credentials, but not a camera", async () => {
    const opened = [{ action: "c2pa.opened" }];
    expect(await check(jpeg({ c2pa: c2paBy("Adobe_Photoshop/25.1", opened) }))).toMatchObject({ ids: ["editor", "credentials"], verdict: "edited" });
    expect(await check(jpeg({ c2pa: c2paBy("Leica M11-P", opened) }))).toMatchObject({ ids: ["credentials"], verdict: "nothing" });
  });

  it("reads the history written as attributes or as elements", async () => {
    const attributes = '<rdf:li stEvt:action="saved" stEvt:softwareAgent="Adobe Photoshop 27.0"/>';
    const elements = '<rdf:li rdf:parseType="Resource"><stEvt:action>saved</stEvt:action><stEvt:softwareAgent>GIMP 3</stEvt:softwareAgent></rdf:li>';
    const { findings } = await check(jpeg({ xmp: xmp(`<xmpMM:History><rdf:Seq>${attributes}${elements}</rdf:Seq></xmpMM:History>`) }));
    expect(findings[0]).toMatchObject({ id: "history", values: ["2", "Adobe Photoshop 27.0", "GIMP 3"] });
  });

  it("reports a later date and another size as hints only", async () => {
    const file = jpeg({ exif: exif({ [MODIFIED]: "2026:12:02 09:00:00" }, { [CAPTURED]: "2026:12:01 10:00:00", 0xa002: 4000, 0xa003: 3000 }) });
    const { ids, verdict } = await check(file);
    expect(ids).toEqual(["modifiedLater", "sizeDiffers", "captured"]);
    expect(verdict).toBe("hint");
  });
});

describe("damaged and foreign files", () => {
  it("survives a file cut off at any byte", async () => {
    const files = [
      jpeg({ c2pa: c2pa([created]), exif: exif({ [SOFTWARE]: "GIMP 3" }), xmp: sourceTypeXmp("composite") }),
      png(pngChunk("caBX", c2pa([created])), pngChunk("iTXt", join("Comment", [0, 1, 0, 0, 0], "broken"))),
      webp(["EXIF", exif({ [SOFTWARE]: "GIMP 3" })], ["C2PA", c2pa([created])]),
    ];
    for (const file of files) {
      for (let end = 12; end < file.length; end++) {
        const raw = await readContainer(file.slice(0, end));
        if (raw) expect(() => findTraces(raw)).not.toThrow();
      }
    }
  });

  it("does not read other formats", async () => {
    expect(await readContainer(join([0, 0, 0, 24], "ftypheic"))).toBeNull();
    expect(await readContainer(new Uint8Array(0))).toBeNull();
  });

  it("reads the size of each format", async () => {
    for (const file of [jpeg({}), png(), webp()]) expect((await check(file)).raw).toMatchObject({ width: 40, height: 30 });
  });
});

describe("error levels", () => {
  it("amplifies the difference and keeps the result opaque", () => {
    const after = new Uint8ClampedArray([12, 10, 250, 0]);
    amplifyDifference(new Uint8ClampedArray([10, 10, 100, 255]), after);
    expect([...after]).toEqual([60, 0, 255, 255]);
  });
});
