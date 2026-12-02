import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFString,
  StandardFonts,
  decodePDFRawStream,
  rgb,
} from 'pdf-lib';
import {
  PageInfo,
  ProjectMetadata,
  TextItemBox,
} from '../types/project';
import {
  computeMeasurementDerived,
  formatArea,
  formatLength,
} from './scales';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface LoadedPdfPage {
  pageNumber: number;
  widthPt: number;
  heightPt: number;
  textItems: TextItemBox[];
}

export async function loadPdfMetadataAndText(
  bytes: Uint8Array,
): Promise<{
  doc: pdfjsLib.PDFDocumentProxy;
  pages: LoadedPdfPage[];
}> {
  const copy = bytes.slice();
  const loadingTask = pdfjsLib.getDocument({ data: copy });
  const doc = await loadingTask.promise;
  const pages: LoadedPdfPage[] = [];

  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const viewport = page.getViewport({ scale: 1 });
    const textContent = await page.getTextContent();
    const textItems: TextItemBox[] = [];

    let idx = 0;
    for (const item of textContent.items) {
      if (!('str' in item)) continue;
      const str = item.str.trim();
      if (!str) continue;
      const tx = pdfjsLib.Util.transform(viewport.transform, item.transform);
      const fontHeight = Math.hypot(tx[2], tx[3]) || item.height || 10;
      const x = tx[4];
      const y = tx[5] - fontHeight;
      const width = item.width || str.length * fontHeight * 0.55;
      const height = fontHeight * 1.15;
      textItems.push({
        id: `t-${i}-${idx++}`,
        str,
        x,
        y,
        width: Math.max(width, 6),
        height: Math.max(height, 8),
      });
    }

    pages.push({
      pageNumber: i,
      widthPt: viewport.width,
      heightPt: viewport.height,
      textItems,
    });
  }

  return { doc, pages };
}

export async function renderPdfPageToCanvas(
  doc: pdfjsLib.PDFDocumentProxy,
  pageNumber: number,
  scale: number,
): Promise<HTMLCanvasElement> {
  const page = await doc.getPage(pageNumber);
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Unable to acquire 2D canvas context');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport, canvas }).promise;
  return canvas;
}

export async function joinPdfDocuments(
  sources: Uint8Array[],
): Promise<Uint8Array> {
  const merged = await PDFDocument.create();
  for (const srcBytes of sources) {
    const srcDoc = await PDFDocument.load(srcBytes, { ignoreEncryption: true });
    const indices = srcDoc.getPageIndices();
    const copied = await merged.copyPages(srcDoc, indices);
    copied.forEach((p) => merged.addPage(p));
  }
  return merged.save();
}

export async function extractPdfPages(
  sourceBytes: Uint8Array,
  zeroBasedIndices: number[],
): Promise<Uint8Array> {
  const srcDoc = await PDFDocument.load(sourceBytes, { ignoreEncryption: true });
  const outDoc = await PDFDocument.create();
  const validIndices = zeroBasedIndices.filter(
    (idx) => idx >= 0 && idx < srcDoc.getPageCount(),
  );
  if (validIndices.length === 0) {
    throw new Error('No valid pages selected in this set.');
  }
  const copied = await outDoc.copyPages(srcDoc, validIndices);
  copied.forEach((p) => outDoc.addPage(p));
  return outDoc.save();
}

function hexToRgb01(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [0.15, 0.39, 0.92];
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return [
    Number.isFinite(r) ? r : 0.15,
    Number.isFinite(g) ? g : 0.39,
    Number.isFinite(b) ? b : 0.92,
  ];
}

/**
 * Saves all measurements, categories, processes, regions, scale zones,
 * callout links, and structured metadata directly into a Bluebeam-compatible PDF.
 */
export async function exportAnnotatedPdf(
  sourceBytes: Uint8Array,
  project: ProjectMetadata,
  options: { includeScheduleSheet?: boolean } = { includeScheduleSheet: true },
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.load(sourceBytes, { ignoreEncryption: true });
  const context = pdfDoc.context;
  const pages = pdfDoc.getPages();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const pageRefMap = new Map<string, ReturnType<typeof pages[0]['ref']['valueOf']>>();
  const pageById = new Map<string, PageInfo>();
  project.pages.forEach((p, idx) => {
    pageById.set(p.id, p);
    if (pages[idx]) {
      pageRefMap.set(p.id, pages[idx].ref);
    }
  });

  // Ensure each page has an Annots array
  const getOrCreateAnnots = (pageIndex: number): PDFArray => {
    const page = pages[pageIndex];
    let annots = page.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
    if (!annots) {
      annots = context.obj([]);
      page.node.set(PDFName.of('Annots'), annots);
    }
    return annots;
  };

  // 1. Export Scale Zones as Bluebeam-compatible Square annotations
  for (const sz of project.scaleZones) {
    const pageIdx = project.pages.findIndex((p) => p.id === sz.pageId);
    if (pageIdx < 0 || !pages[pageIdx]) continue;
    const page = pages[pageIdx];
    const H = page.getHeight();
    const x1 = sz.rect.x;
    const y1 = H - (sz.rect.y + sz.rect.height);
    const x2 = sz.rect.x + sz.rect.width;
    const y2 = H - sz.rect.y;
    const annots = getOrCreateAnnots(pageIdx);

    const rectArr = context.obj([x1, y1, x2, y2]);
    const apOps = [
      `q`,
      `0.4 0.45 0.55 RG`,
      `1 w [4 3] 0 d`,
      `${x1.toFixed(2)} ${y1.toFixed(2)} ${(x2 - x1).toFixed(2)} ${(y2 - y1).toFixed(2)} re S`,
      `Q`,
    ].join('\n');
    const apStream = context.flateStream(apOps, {
      Type: PDFName.of('XObject'),
      Subtype: PDFName.of('Form'),
      BBox: context.obj([x1, y1, x2, y2]),
    });
    const apRef = context.register(apStream);

    const annotDict = context.obj({
      Type: PDFName.of('Annot'),
      Subtype: PDFName.of('Square'),
      Rect: rectArr,
      C: context.obj([0.39, 0.45, 0.55]),
      CA: PDFNumber.of(0.85),
      BS: context.obj({ W: PDFNumber.of(1), S: PDFName.of('D') }),
      Subj: PDFString.of('Architectural Scale Zone'),
      T: PDFString.of(sz.name),
      Contents: PDFString.of(`Scale Zone: ${sz.name} (${sz.scaleId})`),
      NM: PDFString.of(sz.id),
      F: PDFNumber.of(4),
      AP: context.obj({ N: apRef }),
    });
    annots.push(context.register(annotDict));
  }

  // 2. Export Regions as dashed Polygon annotations
  for (const reg of project.regions) {
    if (reg.points.length < 3) continue;
    const pageIdx = project.pages.findIndex((p) => p.id === reg.pageId);
    if (pageIdx < 0 || !pages[pageIdx]) continue;
    const page = pages[pageIdx];
    const H = page.getHeight();
    const [r, g, b] = hexToRgb01(reg.color);

    const pdfPts = reg.points.map((pt) => ({ x: pt.x, y: H - pt.y }));
    const xs = pdfPts.map((p) => p.x);
    const ys = pdfPts.map((p) => p.y);
    const minX = Math.min(...xs) - 2;
    const minY = Math.min(...ys) - 2;
    const maxX = Math.max(...xs) + 2;
    const maxY = Math.max(...ys) + 2;

    const vertices: number[] = [];
    pdfPts.forEach((p) => vertices.push(p.x, p.y));

    const pathOps = [
      'q',
      `${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} RG`,
      `${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} rg`,
      `/GS1 gs`,
      `1.5 w [6 3] 0 d`,
      `${pdfPts[0].x.toFixed(2)} ${pdfPts[0].y.toFixed(2)} m`,
      ...pdfPts.slice(1).map((p) => `${p.x.toFixed(2)} ${p.y.toFixed(2)} l`),
      'h S',
      'Q',
    ].join('\n');

    const apStream = context.flateStream(pathOps, {
      Type: PDFName.of('XObject'),
      Subtype: PDFName.of('Form'),
      BBox: context.obj([minX, minY, maxX, maxY]),
      Resources: context.obj({
        ExtGState: context.obj({
          GS1: context.obj({
            Type: PDFName.of('ExtGState'),
            CA: PDFNumber.of(0.85),
            ca: PDFNumber.of(0.08),
          }),
        }),
      }),
    });

    const annots = getOrCreateAnnots(pageIdx);
    const annotDict = context.obj({
      Type: PDFName.of('Annot'),
      Subtype: PDFName.of('Polygon'),
      Rect: context.obj([minX, minY, maxX, maxY]),
      Vertices: context.obj(vertices),
      C: context.obj([r, g, b]),
      IC: context.obj([r, g, b]),
      CA: PDFNumber.of(0.12),
      BS: context.obj({ W: PDFNumber.of(1.5), S: PDFName.of('D') }),
      Subj: PDFString.of(`Region: ${reg.name}`),
      T: PDFString.of(reg.name),
      Contents: PDFString.of(`Takeoff Region: ${reg.name}`),
      NM: PDFString.of(reg.id),
      F: PDFNumber.of(4),
      AP: context.obj({ N: context.register(apStream) }),
    });
    annots.push(context.register(annotDict));
  }

  // 3. Export Measurements as Bluebeam-compatible PolyLine / Polygon annotations
  for (const m of project.measurements) {
    if (m.points.length < 2) continue;
    const pageIdx = project.pages.findIndex((p) => p.id === m.pageId);
    if (pageIdx < 0 || !pages[pageIdx]) continue;
    const page = pages[pageIdx];
    const pageInfo = project.pages[pageIdx];
    const H = page.getHeight();

    const proc = project.processes.find((p) => p.id === m.processId);
    const cat = project.categories.find((c) => c.id === proc?.categoryId);
    const reg = project.regions.find((r) => r.id === m.regionId);
    const derived = computeMeasurementDerived(m, pageInfo, project.scaleZones);

    const [r, g, b] = hexToRgb01(proc?.color ?? '#2563EB');
    const pdfPts = m.points.map((pt) => ({ x: pt.x, y: H - pt.y }));
    const xs = pdfPts.map((p) => p.x);
    const ys = pdfPts.map((p) => p.y);
    const pad = 6;
    const minX = Math.min(...xs) - pad;
    const minY = Math.min(...ys) - pad;
    const maxX = Math.max(...xs) + pad;
    const maxY = Math.max(...ys) + pad;

    const vertices: number[] = [];
    pdfPts.forEach((p) => vertices.push(p.x, p.y));

    const summaryParts: string[] = [];
    if (m.type === 'length') {
      summaryParts.push(`Length: ${formatLength(derived.lengthFt, derived.system)}`);
      if (derived.wallAreaSqFt > 0) {
        summaryParts.push(`Wall H: ${m.specs.wallHeightFt}' (${formatArea(derived.wallAreaSqFt, derived.system)})`);
      }
      if (derived.backerAreaSqFt > 0) {
        summaryParts.push(`Backer H: ${m.specs.backerHeightFt}' (${formatArea(derived.backerAreaSqFt, derived.system)})`);
      }
    } else {
      summaryParts.push(`Area: ${formatArea(derived.areaSqFt, derived.system)}`);
      summaryParts.push(`Perim: ${formatLength(derived.perimeterFt, derived.system)}`);
      if (derived.tileCount > 0) {
        summaryParts.push(`Tiles (${m.specs.tileWidthIn}"x${m.specs.tileHeightIn}"): ${derived.tileCount} pcs`);
      }
    }
    if (m.specs.customSpecs?.length) {
      m.specs.customSpecs.forEach((cs) => summaryParts.push(`${cs.key}: ${cs.value}`));
    }
    if (m.notes.trim()) {
      summaryParts.push(`Notes: ${m.notes.trim()}`);
    }
    summaryParts.push(`Scale: ${derived.scaleLabel}`);

    const subjectStr = `${cat?.name ?? 'General'} - ${proc?.name ?? 'Measurement'}`;
    const regionStr = reg?.name ?? 'Unassigned Region';
    const contentsStr = summaryParts.join(' | ');

    const isArea = m.type === 'area' && pdfPts.length >= 3;
    const pathOps = [
      'q',
      `${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} RG`,
      `${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} rg`,
      `/GS1 gs`,
      `2.2 w 1 J 1 j`,
      `${pdfPts[0].x.toFixed(2)} ${pdfPts[0].y.toFixed(2)} m`,
      ...pdfPts.slice(1).map((p) => `${p.x.toFixed(2)} ${p.y.toFixed(2)} l`),
      isArea ? 'h B' : 'S',
      'Q',
    ].join('\n');

    const apStream = context.flateStream(pathOps, {
      Type: PDFName.of('XObject'),
      Subtype: PDFName.of('Form'),
      BBox: context.obj([minX, minY, maxX, maxY]),
      Resources: context.obj({
        ExtGState: context.obj({
          GS1: context.obj({
            Type: PDFName.of('ExtGState'),
            CA: PDFNumber.of(0.95),
            ca: PDFNumber.of(isArea ? 0.22 : 1.0),
          }),
        }),
      }),
    });

    const annots = getOrCreateAnnots(pageIdx);
    const apRef = context.register(apStream);
    const annotDict = isArea
      ? context.obj({
          Type: PDFName.of('Annot'),
          Subtype: PDFName.of('Polygon'),
          Rect: context.obj([minX, minY, maxX, maxY]),
          Vertices: context.obj(vertices),
          C: context.obj([r, g, b]),
          IC: context.obj([r, g, b]),
          CA: PDFNumber.of(0.25),
          BS: context.obj({ W: PDFNumber.of(2.2), S: PDFName.of('S') }),
          Subj: PDFString.of(subjectStr),
          T: PDFString.of(regionStr),
          Contents: PDFString.of(contentsStr),
          NM: PDFString.of(m.id),
          F: PDFNumber.of(4),
          AP: context.obj({ N: apRef }),
        })
      : context.obj({
          Type: PDFName.of('Annot'),
          Subtype: PDFName.of('PolyLine'),
          Rect: context.obj([minX, minY, maxX, maxY]),
          Vertices: context.obj(vertices),
          C: context.obj([r, g, b]),
          CA: PDFNumber.of(0.95),
          BS: context.obj({ W: PDFNumber.of(2.2), S: PDFName.of('S') }),
          Subj: PDFString.of(subjectStr),
          T: PDFString.of(regionStr),
          Contents: PDFString.of(contentsStr),
          NM: PDFString.of(m.id),
          F: PDFNumber.of(4),
          AP: context.obj({ N: apRef }),
        });
    annots.push(context.register(annotDict));
  }

  // 4. Export Auto-Linked Callouts as clickable PDF /Link annotations
  for (const link of project.calloutLinks) {
    const srcIdx = project.pages.findIndex((p) => p.id === link.sourcePageId);
    const dstIdx = project.pages.findIndex((p) => p.id === link.targetPageId);
    if (srcIdx < 0 || dstIdx < 0 || !pages[srcIdx] || !pages[dstIdx]) continue;

    const srcPage = pages[srcIdx];
    const dstPage = pages[dstIdx];
    const srcH = srcPage.getHeight();
    const dstH = dstPage.getHeight();

    const x1 = link.sourceRect.x - 3;
    const y1 = srcH - (link.sourceRect.y + link.sourceRect.height) - 3;
    const x2 = link.sourceRect.x + link.sourceRect.width + 3;
    const y2 = srcH - link.sourceRect.y + 3;

    const dstLeft = Math.max(0, link.targetRect.x - 40);
    const dstTop = Math.min(dstH, dstH - link.targetRect.y + 40);

    const annots = getOrCreateAnnots(srcIdx);
    const linkDict = context.obj({
      Type: PDFName.of('Annot'),
      Subtype: PDFName.of('Link'),
      Rect: context.obj([x1, y1, x2, y2]),
      Border: context.obj([0, 0, 1]),
      C: context.obj([0.14, 0.39, 0.92]),
      Dest: context.obj([dstPage.ref, PDFName.of('XYZ'), dstLeft, dstTop, null]),
      Contents: PDFString.of(`Go to ${link.detailId}/${link.sheetId}`),
      F: PDFNumber.of(4),
    });
    annots.push(context.register(linkDict));
  }

  // 5. Append clean Takeoff Schedule & Metadata Summary Page (optional)
  if (options.includeScheduleSheet !== false && project.measurements.length > 0) {
    let schedPage = pdfDoc.addPage([792, 612]);
    let cursorY = 564;
    const drawSchedHeader = (p: typeof schedPage, continued = false) => {
      p.drawText(
        `PLANLINE TAKEOFF SCHEDULE${continued ? ' (CONTINUED)' : ''} — ${project.documentName}`,
        { x: 40, y: 572, size: 13, font: fontBold, color: rgb(0.08, 0.12, 0.2) },
      );
      p.drawLine({
        start: { x: 40, y: 562 },
        end: { x: 752, y: 562 },
        thickness: 1.2,
        color: rgb(0.15, 0.39, 0.92),
      });
      // Column headers
      p.drawText('CATEGORY / PROCESS', { x: 40, y: 544, size: 7.5, font: fontBold, color: rgb(0.35, 0.4, 0.5) });
      p.drawText('REGION', { x: 220, y: 544, size: 7.5, font: fontBold, color: rgb(0.35, 0.4, 0.5) });
      p.drawText('SHEET', { x: 330, y: 544, size: 7.5, font: fontBold, color: rgb(0.35, 0.4, 0.5) });
      p.drawText('PRIMARY QTY', { x: 390, y: 544, size: 7.5, font: fontBold, color: rgb(0.35, 0.4, 0.5) });
      p.drawText('ASSEMBLY SPECS', { x: 490, y: 544, size: 7.5, font: fontBold, color: rgb(0.35, 0.4, 0.5) });
      p.drawText('NOTES', { x: 615, y: 544, size: 7.5, font: fontBold, color: rgb(0.35, 0.4, 0.5) });
      p.drawLine({
        start: { x: 40, y: 538 },
        end: { x: 752, y: 538 },
        thickness: 0.6,
        color: rgb(0.8, 0.84, 0.9),
      });
    };

    drawSchedHeader(schedPage);
    cursorY = 524;

    for (const m of project.measurements) {
      if (cursorY < 56) {
        schedPage = pdfDoc.addPage([792, 612]);
        drawSchedHeader(schedPage, true);
        cursorY = 524;
      }
      const proc = project.processes.find((p) => p.id === m.processId);
      const cat = project.categories.find((c) => c.id === proc?.categoryId);
      const reg = project.regions.find((r) => r.id === m.regionId);
      const pg = pageById.get(m.pageId);
      const d = computeMeasurementDerived(m, pg, project.scaleZones);

      const primaryQty =
        m.type === 'length'
          ? `${d.lengthFt.toFixed(2)} LF`
          : `${d.areaSqFt.toFixed(1)} SF`;
      const specBits: string[] = [];
      if (d.wallAreaSqFt > 0) specBits.push(`H:${m.specs.wallHeightFt}' (${d.wallAreaSqFt.toFixed(0)} SF)`);
      if (d.backerAreaSqFt > 0) specBits.push(`Backer:${m.specs.backerHeightFt}' (${d.backerAreaSqFt.toFixed(0)} SF)`);
      if (d.tileCount > 0) specBits.push(`${m.specs.tileWidthIn}x${m.specs.tileHeightIn}" (${d.tileCount} tiles)`);

      const trunc = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

      schedPage.drawText(trunc(`${cat?.name ?? 'General'} / ${proc?.name ?? 'Item'}`, 34), {
        x: 40,
        y: cursorY,
        size: 8,
        font: fontBold,
        color: rgb(0.1, 0.14, 0.22),
      });
      schedPage.drawText(trunc(reg?.name ?? 'Unassigned', 20), {
        x: 220,
        y: cursorY,
        size: 8,
        font,
        color: rgb(0.25, 0.3, 0.38),
      });
      schedPage.drawText(trunc(pg?.label ?? `P${pg?.pageNumber ?? '?'}`, 10), {
        x: 330,
        y: cursorY,
        size: 8,
        font,
        color: rgb(0.25, 0.3, 0.38),
      });
      schedPage.drawText(primaryQty, {
        x: 390,
        y: cursorY,
        size: 8,
        font: fontBold,
        color: rgb(0.14, 0.39, 0.92),
      });
      schedPage.drawText(trunc(specBits.join(', ') || '-', 24), {
        x: 490,
        y: cursorY,
        size: 7.5,
        font,
        color: rgb(0.25, 0.3, 0.38),
      });
      schedPage.drawText(trunc(m.notes || '-', 28), {
        x: 615,
        y: cursorY,
        size: 7.5,
        font,
        color: rgb(0.35, 0.4, 0.48),
      });
      schedPage.drawLine({
        start: { x: 40, y: cursorY - 6 },
        end: { x: 752, y: cursorY - 6 },
        thickness: 0.4,
        color: rgb(0.9, 0.92, 0.95),
      });

      cursorY -= 18;
    }
  }

  // 6. Embed full structured JSON attachment so re-importing into PlanLine restores everything
  const jsonString = JSON.stringify(project);
  const jsonBytes = new TextEncoder().encode(jsonString);
  await pdfDoc.attach(jsonBytes, 'planline-takeoff.json', {
    mimeType: 'application/json',
    description: 'PlanLine architectural takeoff, scale zones, regions, 3D sections, and callout links',
    creationDate: new Date(),
    modificationDate: new Date(),
  });
  pdfDoc.setSubject('Architectural Takeoff & Markups (Bluebeam Compatible)');
  pdfDoc.setProducer('PlanLine PDF Takeoff Studio');
  pdfDoc.setKeywords(['PlanLine', 'Bluebeam', 'Takeoff', 'Architectural']);

  return pdfDoc.save();
}

/**
 * Checks whether an uploaded PDF contains an embedded `planline-takeoff.json`
 * attachment exported earlier, and restores the structured project state.
 */
export async function tryExtractEmbeddedProject(
  bytes: Uint8Array,
): Promise<ProjectMetadata | null> {
  try {
    const pdfDoc = await PDFDocument.load(bytes, { ignoreEncryption: true });
    const catalog = pdfDoc.catalog;
    const names = catalog.lookupMaybe(PDFName.of('Names'), PDFDict);
    if (!names) return null;
    const embeddedFiles = names.lookupMaybe(PDFName.of('EmbeddedFiles'), PDFDict);
    if (!embeddedFiles) return null;
    const namesArr = embeddedFiles.lookupMaybe(PDFName.of('Names'), PDFArray);
    if (!namesArr) return null;

    for (let i = 0; i < namesArr.size(); i += 2) {
      const nameObj = namesArr.get(i);
      const specObj = namesArr.lookup(i + 1, PDFDict);
      const fileName = nameObj instanceof PDFString ? nameObj.decodeText() : '';
      if (fileName === 'planline-takeoff.json' && specObj) {
        const ef = specObj.lookupMaybe(PDFName.of('EF'), PDFDict);
        const fStream = ef?.lookup(PDFName.of('F'));
        if (fStream instanceof PDFRawStream) {
          const decoded = decodePDFRawStream(fStream).decode();
          const text = new TextDecoder().decode(decoded);
          const parsed = JSON.parse(text) as ProjectMetadata;
          if (parsed && parsed.version === 1 && Array.isArray(parsed.pages)) {
            return parsed;
          }
        }
      }
    }
  } catch {
    return null;
  }
  return null;
}
