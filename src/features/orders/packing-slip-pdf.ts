import "server-only";

import { readFileSync } from "node:fs";
import { join } from "node:path";
import PdfPrinter from "pdfmake";
import fonts from "pdfmake/build/vfs_fonts";
import type { Content, ContentText, TableCell, TDocumentDefinitions, TFontDictionary } from "pdfmake/interfaces";
import { readBoundedBody } from "@/integrations/shopify/bounded-body";
import type { PackingLine, PackingSlip } from "./packing-slip";

const ink = "#172026";
const rule = "#cbd1d3";
const font = (name: string) => Buffer.from(fonts[name], "base64");
const graphemes = new Intl.Segmenter("en", { granularity: "grapheme" });
const scriptFonts = [
  ["telugu", /\p{Script=Telugu}/u], ["devanagari", /\p{Script=Devanagari}/u],
  ["tamil", /\p{Script=Tamil}/u], ["kannada", /\p{Script=Kannada}/u],
  ["malayalam", /\p{Script=Malayalam}/u], ["bengali", /\p{Script=Bengali}/u],
  ["gujarati", /\p{Script=Gujarati}/u], ["gurmukhi", /\p{Script=Gurmukhi}/u], ["oriya", /\p{Script=Oriya}/u],
] as const;

function localizedText(value: string): string | ContentText[] {
  if (!scriptFonts.some(([, script]) => script.test(value))) return value;
  const parts: { font: string; text: string }[] = [];
  for (const { segment } of graphemes.segment(value)) {
    const family = scriptFonts.find(([, script]) => script.test(segment))?.[0] ?? "Roboto";
    const previous = parts.at(-1);
    if (previous?.font === family) previous.text += segment;
    else parts.push({ font: family, text: segment });
  }
  return parts;
}

function printFonts(): TFontDictionary {
  const faces: TFontDictionary = { Roboto: {
    normal: font("Roboto-Regular.ttf"), bold: font("Roboto-Medium.ttf"),
    italics: font("Roboto-Italic.ttf"), bolditalics: font("Roboto-MediumItalic.ttf"),
  } };
  for (const [script] of scriptFonts) {
    const family = script === "gurmukhi" ? "noto-serif-gurmukhi" : `noto-sans-${script}`;
    const face = (weight: number) => readFileSync(join(process.cwd(), "node_modules", "@fontsource",
      family, "files", `${family}-${script}-${weight}-normal.woff`));
    faces[script] = { normal: face(400), bold: face(600) };
  }
  return faces;
}

function formatOrderDate(value: string) {
  return new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(value));
}

async function loadPrintableImage(url: string, signal: AbortSignal) {
  try {
    // Callers only supply validated Shopify CDN image URLs.
    const response = await fetch(url, { redirect: "error", signal, cache: "no-store" });
    const type = response.headers.get("Content-Type")?.split(";")[0];
    if (!response.ok || (type !== "image/png" && type !== "image/jpeg")) {
      void response.body?.cancel().catch(() => undefined);
      return null;
    }
    const bytes = await readBoundedBody(response.body, 512 * 1024, signal);
    const valid = type === "image/png" ? bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
      : bytes[0] === 255 && bytes[1] === 216;
    return valid ? `data:${type};base64,${bytes.toString("base64")}` : null;
  } catch {
    return null;
  }
}

export async function renderPackingSlipPdf(slip: PackingSlip) {
  const images = new Map<string, string>();
  const urls = [...new Set(slip.groups.flatMap((group) => group.items.map((item) => item.image))
    .filter((url): url is string => Boolean(url)))].slice(0, 24);
  const signal = AbortSignal.timeout(4000);
  for (let index = 0; index < urls.length && !signal.aborted; index += 6) {
    await Promise.all(urls.slice(index, index + 6).map(async (url) => {
      const source = await loadPrintableImage(url, signal);
      if (source) images.set(url, source);
    }));
  }

  function makeDocument(withImages: boolean): TDocumentDefinitions {
    const content: Content[] = [
      { columns: [
        { text: localizedText(slip.store), bold: true, fontSize: 13 },
        { stack: [
          { text: localizedText(slip.reference || slip.number), fontSize: 17, bold: true },
          ...(slip.reference ? [{ text: slip.number }] : []),
          ...(slip.date ? [{ text: formatOrderDate(slip.date) }] : []),
        ], alignment: "right" },
      ] },
      { text: "Packing slip", bold: true, fontSize: 20, margin: [0, 20, 0, 12] },
    ];
    if (!slip.groups.length) content.push({ text: "No items to pack." });
    for (const group of slip.groups) {
      content.push({ text: group.label, bold: true, margin: [0, 10, 0, 5] });
      const addresses = [group.address, slip.billing].filter((address): address is NonNullable<typeof address> => Boolean(address));
      if (addresses.length) content.push({ columns: addresses.map((address) => ({ stack: [
        { text: address.label, bold: true }, ...address.lines.map((text) => ({ text: localizedText(text) })),
      ] })), columnGap: 18, margin: [0, 0, 0, 10] });
      const row = (item: PackingLine): TableCell[] => {
        const image = withImages && item.image ? images.get(item.image) : undefined;
        return [
          { columns: [...(image ? [{ image, fit: [38, 38] as [number, number], width: 46 }] : []), { stack: [
            { text: localizedText(item.name), bold: true }, ...(item.variant ? [{ text: localizedText(item.variant), margin: [0, 3, 0, 0] as [number, number, number, number] }] : []),
          ] }] },
          { text: String(item.quantity), alignment: "right" },
        ];
      };
      content.push({
        table: {
          headerRows: 1, dontBreakRows: true, widths: ["*", 62],
          body: [[{ text: "Items", bold: true }, { text: "Quantity", bold: true, alignment: "right" }], ...group.items.map(row)],
        },
        layout: { vLineWidth: () => 0, hLineWidth: () => 0.5, hLineColor: () => rule, paddingTop: () => 7, paddingBottom: () => 7 },
      });
    }
    if (slip.billing && !slip.groups.length) content.push({ text: localizedText(slip.billing.lines.join("\n")) });
    content.push({ text: `${slip.quantity} ${slip.quantity === 1 ? "item" : "items"}`, bold: true, margin: [0, 14, 0, 0] });
    return {
      pageSize: "A4", pageMargins: [36, 36, 36, 70],
      defaultStyle: { font: "Roboto", fontSize: 10, color: ink },
      info: { title: `Packing slip ${slip.reference || slip.number}` },
      content,
      footer: (page, pages) => ({
        margin: [36, 7, 36, 0], fontSize: 8,
        stack: [
          { canvas: [{ type: "line", x1: 0, x2: 523, y1: 0, y2: 0, lineColor: rule, lineWidth: 0.5 }] },
          { columns: [{ text: localizedText(`Thank you for shopping with ${slip.store}.`), bold: true }, { text: `${page} / ${pages}`, width: 38, alignment: "right" }], margin: [0, 5, 0, 2] },
          ...(slip.storeAddress ? [{ text: localizedText(slip.storeAddress.replace(/\s+/g, " ").slice(0, 220)) }] : []),
        ],
      }),
    };
  }

  const printer = new PdfPrinter(printFonts());
  function render(withImages: boolean) {
    return new Promise<Buffer>((resolve, reject) => {
      const document = printer.createPdfKitDocument(makeDocument(withImages));
      const chunks: Buffer[] = [];
      document.on("data", (chunk: Buffer) => chunks.push(chunk));
      document.on("end", () => resolve(Buffer.concat(chunks)));
      document.on("error", reject);
      document.end();
    });
  }
  return render(images.size > 0).catch((error) => {
    if (!images.size) throw error;
    return render(false);
  });
}
