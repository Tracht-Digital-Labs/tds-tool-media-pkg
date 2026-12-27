import type { EditAction, Finding, FindingId, Source, Verdict } from "./findings";
import { exifTime } from "./exif";

export type Lang = "de" | "en";

interface Entry {
  title: string;
  text: string;
}

export interface CheckStrings {
  choose: string;
  dropHint: string;
  dropActive: string;
  reading: string;
  unsupported: string;
  unreadable: string;
  previewAlt: (name: string) => string;
  resultHeading: string;
  verdict: Record<Verdict, string>;
  limits: string;
  details: string;
  foundIn: string;
  sources: Record<Source, string>;
  describe: Record<FindingId, (values: string[]) => Entry>;
  levelsHeading: string;
  levelsIntro: string;
  levelsStart: string;
  levelsBusy: string;
  levelsFailed: string;
  levelsAlt: (name: string) => string;
  levelsReading: string;
  note: string;
}

const when = (lang: Lang) => (value: string) => {
  const time = exifTime(value);
  const format = new Intl.DateTimeFormat(lang === "de" ? "de-DE" : "en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });
  return time === null ? value : format.format(time);
};
const whenDe = when("de");
const whenEn = when("en");

const ACTIONS: Record<EditAction, Record<Lang, string>> = {
  adjustedColor: { de: "Farben angepasst", en: "colours adjusted" },
  color_adjustments: { de: "Farben angepasst", en: "colours adjusted" },
  cropped: { de: "zugeschnitten", en: "cropped" },
  deleted: { de: "Bereiche gelöscht", en: "areas deleted" },
  drawing: { de: "gemalt oder radiert", en: "painted or erased" },
  edited: { de: "Inhalt bearbeitet", en: "content edited" },
  enhanced: { de: "geschärft oder entrauscht", en: "sharpened or denoised" },
  filtered: { de: "Filter angewendet", en: "filter applied" },
  placed: { de: "Elemente eingefügt", en: "elements added" },
  removed: { de: "Elemente entfernt", en: "elements removed" },
  resized: { de: "Größe geändert", en: "resized" },
};
const actionList = (values: string[], lang: Lang) => [...new Set(values.map((value) => ACTIONS[value as EditAction][lang]))].join(", ");

export const STRINGS: Record<Lang, CheckStrings> = {
  de: {
    choose: "Bild auswählen",
    dropHint: "oder hierher ziehen. JPEG, PNG oder WebP, am besten die Originaldatei.",
    dropActive: "Loslassen zum Prüfen",
    reading: "Bild wird gelesen …",
    unsupported:
      "Dieses Format kann das Werkzeug nicht lesen. Es prüft JPEG, PNG und WebP. HEIC-Fotos vom iPhone lassen sich als JPEG exportieren, dabei können aber Spuren verloren gehen.",
    unreadable: "Die Datei konnte nicht gelesen werden.",
    previewAlt: (name) => `Geprüftes Bild: ${name}`,
    resultHeading: "Ergebnis",
    verdict: {
      ai: "Die Datei enthält Angaben zu künstlicher Intelligenz.",
      edited: "Die Datei enthält Angaben zu einem Bearbeitungsprogramm oder einer Bearbeitung.",
      hint: "Es gibt Hinweise auf eine Änderung, aber keine klare Angabe.",
      nothing: "Keine Spuren gefunden. Das beweist nicht, dass das Bild echt oder unverändert ist.",
    },
    limits:
      "Ausgewertet wird, was in der Datei steht. Solche Angaben lassen sich entfernen und fälschen. Messenger, soziale Netzwerke und Bildschirmfotos löschen sie meist.",
    details: "Angaben in der Datei",
    foundIn: "Fundort",
    sources: { c2pa: "Content Credentials", xmp: "XMP", exif: "EXIF", text: "Textfeld der Datei" },
    describe: {
      aiGenerated: ([by]) => ({
        title: "Als KI-erzeugt gekennzeichnet",
        text: `Laut Datei stammt das Bild aus einem KI-Bildgenerator${by ? `: ${by}` : ""}.`,
      }),
      aiPartly: ([by]) => ({
        title: "Mit KI bearbeitet",
        text: `Laut Datei wurden Teile des Bildes mit KI erzeugt oder verändert${by ? `: ${by}` : ""}.`,
      }),
      aiIngredient: ([by]) => ({
        title: "KI-Bild als Ausgangsmaterial",
        text: `Im Verlauf steht ein mit KI erzeugtes Bild, aus dem dieses hier entstanden ist${by ? `: ${by}` : ""}.`,
      }),
      aiProgram: ([name]) => ({ title: "KI-Programm eingetragen", text: `Als Programm oder Urheber steht in der Datei: ${name}` }),
      aiPrompt: ([name]) => ({ title: "Einstellungen eines Bildgenerators", text: `Die Datei enthält Eingaben, wie ${name} sie speichert.` }),
      aiNote: ([note]) => ({ title: "Hinweis auf KI im Text", text: `In der Datei steht: „${note}“` }),
      editor: ([name]) => ({
        title: "Mit einem Bildprogramm gespeichert",
        text: `Eingetragen ist ${name}. Was damit verändert wurde, steht nicht dabei. Auch Zuschneiden oder Umwandeln hinterlässt diesen Eintrag.`,
      }),
      editedMedia: ([by]) => ({
        title: "Als bearbeitet gekennzeichnet",
        text: `Laut Datei wurde das Bild bearbeitet oder aus mehreren Bildern zusammengesetzt${by ? `: ${by}` : ""}.`,
      }),
      editSteps: (values) => ({ title: "Bearbeitungsschritte", text: `Im Verlauf stehen: ${actionList(values, "de")}.` }),
      history: ([count, ...agents]) => ({
        title: "Bearbeitungsprotokoll",
        text: `Die Datei führt ein Protokoll mit ${count} ${count === "1" ? "Eintrag" : "Einträgen"}${agents.length ? `. Beteiligt: ${agents.join(", ")}` : ""}.`,
      }),
      modifiedLater: ([captured, modified]) => ({
        title: "Nach der Aufnahme geändert",
        text: `Aufgenommen am ${whenDe(captured!)}, geändert am ${whenDe(modified!)}. Auch Drehen oder ein Import kann das Datum ändern.`,
      }),
      sizeDiffers: ([stated, actual]) => ({
        title: "Andere Bildgröße als angegeben",
        text: `Eingetragen sind ${stated} Pixel, das Bild hat ${actual}. Es wurde vermutlich zugeschnitten oder verkleinert.`,
      }),
      credentials: (by) => ({
        title: "Content Credentials vorhanden",
        text: `Die Datei bringt einen Herkunftsnachweis mit${by.length ? `, erstellt von ${by.join(", ")}` : ""}. Ob die Signatur gültig ist, prüft dieses Werkzeug nicht.`,
      }),
      capture: () => ({ title: "Als Kameraaufnahme gekennzeichnet", text: "Laut Datei wurde das Bild mit einer Kamera aufgenommen." }),
      camera: ([name]) => ({ title: "Kamera", text: name! }),
      captured: ([time]) => ({ title: "Aufnahmezeit", text: whenDe(time!) }),
      software: ([name]) => ({ title: "Software", text: `${name}. Kameras und Handys tragen hier oft ihre eigene Version ein.` }),
      location: () => ({ title: "Aufnahmeort", text: "Die Datei enthält Ortsdaten. Wer das Bild weitergibt, gibt sie mit." }),
    },
    levelsHeading: "Fehlerstufen ansehen",
    levelsIntro:
      "Das Bild wird noch einmal als JPEG gespeichert, und die Abweichungen werden verstärkt angezeigt. Das ist eine Sehhilfe, kein Nachweis.",
    levelsStart: "Fehlerstufen berechnen",
    levelsBusy: "Wird berechnet …",
    levelsFailed: "Die Fehlerstufen ließen sich nicht berechnen. Das Bild ist beschädigt oder zu groß für dieses Gerät.",
    levelsAlt: (name) => `Fehlerstufen von ${name}`,
    levelsReading:
      "Kanten, Schrift und feine Muster leuchten immer. Auffällig ist eine Fläche, die deutlich heller oder dunkler ist als vergleichbare Flächen im selben Bild. Nach mehrfachem Speichern ist oft nichts mehr zu sehen.",
    note: "Das Bild wird nur in Ihrem Browser gelesen und nicht hochgeladen.",
  },
  en: {
    choose: "Choose an image",
    dropHint: "or drag it here. JPEG, PNG or WebP, ideally the original file.",
    dropActive: "Release to check",
    reading: "Reading the image …",
    unsupported:
      "The tool cannot read this format. It checks JPEG, PNG and WebP. HEIC photos from an iPhone can be exported as JPEG, but traces may get lost on the way.",
    unreadable: "The file could not be read.",
    previewAlt: (name) => `Checked image: ${name}`,
    resultHeading: "Result",
    verdict: {
      ai: "The file contains statements about artificial intelligence.",
      edited: "The file contains statements about an editing program or an edit.",
      hint: "There are hints of a change, but no clear statement.",
      nothing: "No traces found. This does not prove that the image is genuine or unchanged.",
    },
    limits:
      "The check reads what the file says. Such details can be removed and forged. Messengers, social networks and screenshots usually delete them.",
    details: "Details in the file",
    foundIn: "Found in",
    sources: { c2pa: "Content Credentials", xmp: "XMP", exif: "EXIF", text: "Text field of the file" },
    describe: {
      aiGenerated: ([by]) => ({
        title: "Marked as AI-generated",
        text: `According to the file, the image comes from an AI image generator${by ? `: ${by}` : ""}.`,
      }),
      aiPartly: ([by]) => ({
        title: "Edited with AI",
        text: `According to the file, parts of the image were created or changed with AI${by ? `: ${by}` : ""}.`,
      }),
      aiIngredient: ([by]) => ({
        title: "AI image as source material",
        text: `The history lists an AI-generated image that this one was made from${by ? `: ${by}` : ""}.`,
      }),
      aiProgram: ([name]) => ({ title: "AI program recorded", text: `The file names this program or author: ${name}` }),
      aiPrompt: ([name]) => ({ title: "Settings of an image generator", text: `The file contains input in the form ${name} stores it.` }),
      aiNote: ([note]) => ({ title: "Text mentioning AI", text: `The file says: “${note}”` }),
      editor: ([name]) => ({
        title: "Saved with an image program",
        text: `The entry reads ${name}. It does not say what was changed. Cropping or converting leaves this entry too.`,
      }),
      editedMedia: ([by]) => ({
        title: "Marked as edited",
        text: `According to the file, the image was edited or put together from several images${by ? `: ${by}` : ""}.`,
      }),
      editSteps: (values) => ({ title: "Editing steps", text: `The history lists: ${actionList(values, "en")}.` }),
      history: ([count, ...agents]) => ({
        title: "Editing log",
        text: `The file keeps a log with ${count} ${count === "1" ? "entry" : "entries"}${agents.length ? `. Involved: ${agents.join(", ")}` : ""}.`,
      }),
      modifiedLater: ([captured, modified]) => ({
        title: "Changed after it was taken",
        text: `Taken on ${whenEn(captured!)}, changed on ${whenEn(modified!)}. Rotating or importing can change the date as well.`,
      }),
      sizeDiffers: ([stated, actual]) => ({
        title: "Different size than stated",
        text: `The entry says ${stated} pixels, the image has ${actual}. It was probably cropped or scaled down.`,
      }),
      credentials: (by) => ({
        title: "Content Credentials present",
        text: `The file carries a record of its origin${by.length ? `, created by ${by.join(", ")}` : ""}. This tool does not check whether the signature is valid.`,
      }),
      capture: () => ({ title: "Marked as a camera picture", text: "According to the file, the image was taken with a camera." }),
      camera: ([name]) => ({ title: "Camera", text: name! }),
      captured: ([time]) => ({ title: "Time taken", text: whenEn(time!) }),
      software: ([name]) => ({ title: "Software", text: `${name}. Cameras and phones often enter their own version here.` }),
      location: () => ({ title: "Location", text: "The file contains location data. Anyone you send the image to receives it as well." }),
    },
    levelsHeading: "View error levels",
    levelsIntro: "The image is saved as JPEG once more and the deviations are shown amplified. This is a viewing aid, not evidence.",
    levelsStart: "Calculate error levels",
    levelsBusy: "Calculating …",
    levelsFailed: "The error levels could not be calculated. The image is damaged or too large for this device.",
    levelsAlt: (name) => `Error levels of ${name}`,
    levelsReading:
      "Edges, lettering and fine patterns always light up. What stands out is an area that is clearly brighter or darker than comparable areas in the same image. After repeated saving there is often nothing left to see.",
    note: "The image is only read in your browser and is not uploaded.",
  },
};

export const describe = (finding: Finding, t: CheckStrings): Entry => t.describe[finding.id](finding.values);
