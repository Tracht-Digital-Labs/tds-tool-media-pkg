import { defineToolPack, defineTool } from "@tracht-digital-labs/tds-tools-contract";

/**
 * Media utilities: a free client-side image compressor (batch, target size,
 * ZIP download), a free check of what a picture's metadata says about AI and
 * editing, and a premium PDF toolkit
 * (merge / split / rotate). The PDF tool ships the `premiumDefault` flag; the
 * admin catalog decides the final gating + price.
 */
export default defineToolPack({
  id: "media",
  name: "Medien",
  version: "0.1.0",
  tools: [
    defineTool({
      id: "image-compress",
      slug: "bild-komprimieren",
      name: "Bild komprimieren",
      category: "media",
      description:
        "Bilder komprimieren und JPG-Größe verkleinern: mehrere Fotos auf einmal, auf Wunsch bis zu einer Zielgröße in KB. JPG, PNG, WebP und AVIF, ohne Upload.",
      icon: "image",
      keywords: [
        "bild komprimieren",
        "bilder komprimieren",
        "bildkomprimierung",
        "jpg verkleinern",
        "jpg größe verkleinern",
        "jpeg verkleinern",
        "bildgröße ändern",
        "kb verkleinern",
        "webp",
        "avif",
      ],
      component: "@tracht-digital-labs/tds-tool-media/tools/ImageCompress.astro",
      seo: {
        title: "Bilder komprimieren & JPG-Größe verkleinern, kostenlos",
        description:
          "Bilder komprimieren und JPG-Größe verkleinern: mehrere Fotos auf einmal, Zielgröße in KB, JPG, WebP, PNG, AVIF. Kostenlos, ohne Upload im Browser.",
      },
    }),
    defineTool({
      id: "image-check",
      slug: "bild-auf-bearbeitung-pruefen",
      name: "Bild auf Bearbeitung prüfen",
      category: "media",
      description:
        "Prüfen, ob ein Bild bearbeitet oder mit KI erzeugt wurde: liest Content Credentials, XMP und EXIF aus JPEG, PNG und WebP. Kostenlos, ohne Upload.",
      icon: "image-search",
      keywords: [
        "bild auf bearbeitung prüfen",
        "ki bild erkennen",
        "ki bilder erkennen",
        "bild bearbeitet erkennen",
        "photoshop erkennen",
        "bild metadaten auslesen",
        "exif auslesen",
        "content credentials prüfen",
        "c2pa",
        "error level analysis",
      ],
      component: "@tracht-digital-labs/tds-tool-media/tools/ImageCheck.astro",
      seo: {
        title: "Bild auf Bearbeitung und KI prüfen, kostenlos",
        description:
          "Wurde ein Bild bearbeitet oder mit KI erzeugt? Das Werkzeug liest Content Credentials, XMP und EXIF aus JPEG, PNG und WebP. Kostenlos, ohne Upload.",
      },
    }),
    defineTool({
      id: "pdf-tools",
      slug: "pdf-werkzeuge",
      name: "PDF-Werkzeuge",
      category: "media",
      description:
        "PDFs zusammenführen, aufteilen und Seiten drehen, schnell und lokal im Browser, ohne Upload.",
      icon: "file-text",
      keywords: ["pdf", "merge", "split", "zusammenführen", "teilen", "drehen"],
      component: "@tracht-digital-labs/tds-tool-media/tools/PdfTools.astro",
      premiumDefault: true,
      priceCentsDefault: 500,
      seo: {
        title: "PDF-Werkzeuge, zusammenführen, teilen, drehen",
        description:
          "PDF-Werkzeuge: mehrere PDFs zusammenführen, aufteilen und Seiten drehen. Direkt im Browser, kein Upload.",
      },
    }),
  ],
  i18n: {
    de: { "media.image": "Bild komprimieren", "media.check": "Bild auf Bearbeitung prüfen", "media.pdf": "PDF-Werkzeuge" },
    en: { "media.image": "Compress Image", "media.check": "Check Image for Edits", "media.pdf": "PDF Tools" },
  },
});
