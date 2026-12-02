import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { ProjectMetadata } from '../types/project';

/**
 * Generates a realistic 3-sheet architectural PDF drawing set in-memory
 * so the user immediately has a complete Floor Plan (A1.0.1), Wall & Ceiling
 * Sections (A1.0.2), and Reflected Ceiling Plan (A1.0.3) with real vector
 * text callouts, scales, and regions to explore, edit, measure, or replace.
 */
export async function generateSampleArchitecturalPdf(): Promise<{
  bytes: Uint8Array;
  initialProject: ProjectMetadata;
}> {
  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  // Sheet dimensions: Architectural D-size scaled proportionally to 11x17 landscape (792 x 612 or 1008 x 648)
  // Using 1008 x 648 pt (14" x 9"): at 1/4" = 1'-0" (18 pt = 1 ft), sheet spans 56' x 36'!
  const W = 1008;
  const H = 648;

  const ink = rgb(0.1, 0.14, 0.22);
  const muted = rgb(0.42, 0.48, 0.56);
  const lineLight = rgb(0.78, 0.82, 0.88);
  const accent = rgb(0.14, 0.39, 0.92);
  const wallFill = rgb(0.88, 0.91, 0.95);

  const drawTitleBlock = (
    page: ReturnType<typeof pdfDoc.addPage>,
    sheetId: string,
    sheetTitle: string,
    scaleText: string,
  ) => {
    // Outer sheet border
    page.drawRectangle({
      x: 24,
      y: 24,
      width: W - 48,
      height: H - 48,
      borderColor: ink,
      borderWidth: 1.5,
    });
    // Title block strip on right
    page.drawRectangle({
      x: W - 180,
      y: 24,
      width: 156,
      height: H - 48,
      borderColor: ink,
      borderWidth: 1,
      color: rgb(0.975, 0.98, 0.99),
    });
    page.drawLine({
      start: { x: W - 180, y: 140 },
      end: { x: W - 24, y: 140 },
      thickness: 1,
      color: ink,
    });
    page.drawLine({
      start: { x: W - 180, y: 210 },
      end: { x: W - 24, y: 210 },
      thickness: 1,
      color: ink,
    });
    page.drawText('OAKRIDGE PAVILION', {
      x: W - 168,
      y: H - 64,
      size: 10,
      font: fontBold,
      color: ink,
    });
    page.drawText('TENANT IMPROVEMENT', {
      x: W - 168,
      y: H - 80,
      size: 8,
      font,
      color: muted,
    });
    page.drawText('SCALE:', {
      x: W - 168,
      y: 188,
      size: 7,
      font: fontBold,
      color: muted,
    });
    page.drawText(scaleText, {
      x: W - 168,
      y: 172,
      size: 9,
      font: fontBold,
      color: ink,
    });
    page.drawText('SHEET NO.', {
      x: W - 168,
      y: 118,
      size: 7,
      font: fontBold,
      color: muted,
    });
    page.drawText(sheetId, {
      x: W - 168,
      y: 86,
      size: 22,
      font: fontBold,
      color: accent,
    });
    page.drawText(sheetTitle, {
      x: W - 168,
      y: 50,
      size: 9,
      font: fontBold,
      color: ink,
    });
  };

  // =========================================================================
  // PAGE 1: A1.0.1 FIRST FLOOR PLAN (Scale: 1/4" = 1'-0" -> 18 pt = 1 ft)
  // =========================================================================
  const p1 = pdfDoc.addPage([W, H]);
  drawTitleBlock(p1, 'A1.0.1', 'FIRST FLOOR PLAN', '1/4" = 1\'-0"');

  // Plan origin in PDF bottom-left coords: (90, 120)
  // 34 ft wide = 612 pt, 24 ft deep = 432 pt
  const ox = 90;
  const oy = 120;
  const S = 18; // 1/4" = 1'-0" -> 18 pt/ft

  // Subtle structural grid
  for (let gx = 0; gx <= 34; gx += 17) {
    const x = ox + gx * S;
    p1.drawLine({
      start: { x, y: oy - 30 },
      end: { x, y: oy + 24 * S + 30 },
      thickness: 0.5,
      color: lineLight,
      dashArray: [4, 4],
    });
    p1.drawCircle({ x, y: oy + 24 * S + 40, size: 10, borderColor: ink, borderWidth: 0.8 });
    p1.drawText(gx === 0 ? 'A' : gx === 17 ? 'B' : 'C', {
      x: x - 3.5,
      y: oy + 24 * S + 36.5,
      size: 9,
      font: fontBold,
      color: ink,
    });
  }
  for (let gy = 0; gy <= 24; gy += 12) {
    const y = oy + gy * S;
    p1.drawLine({
      start: { x: ox - 30, y },
      end: { x: ox + 34 * S + 30, y },
      thickness: 0.5,
      color: lineLight,
      dashArray: [4, 4],
    });
    p1.drawCircle({ x: ox - 40, y, size: 10, borderColor: ink, borderWidth: 0.8 });
    p1.drawText(gy === 0 ? '3' : gy === 12 ? '2' : '1', {
      x: ox - 43,
      y: y - 3,
      size: 9,
      font: fontBold,
      color: ink,
    });
  }

  // Outer building walls (34' x 24')
  p1.drawRectangle({
    x: ox,
    y: oy,
    width: 34 * S,
    height: 24 * S,
    borderColor: ink,
    borderWidth: 2,
  });
  p1.drawRectangle({
    x: ox + 8,
    y: oy + 8,
    width: 34 * S - 16,
    height: 24 * S - 16,
    borderColor: ink,
    borderWidth: 1,
    color: rgb(1, 1, 1),
  });

  // Interior partition dividing Lobby/Studio (West 20') and Wet Core / Restrooms (East 14')
  p1.drawRectangle({
    x: ox + 20 * S - 4,
    y: oy + 8,
    width: 8,
    height: 24 * S - 16,
    borderColor: ink,
    borderWidth: 1,
    color: wallFill,
  });

  // Horizontal partition in Wet Core at 12' (Restroom 101 South, Break/Prep 102 North)
  p1.drawRectangle({
    x: ox + 20 * S + 4,
    y: oy + 12 * S - 4,
    width: 14 * S - 12,
    height: 8,
    borderColor: ink,
    borderWidth: 1,
    color: wallFill,
  });

  // Room labels
  p1.drawText('100 STUDIO / LOBBY', {
    x: ox + 7.5 * S,
    y: oy + 13 * S,
    size: 11,
    font: fontBold,
    color: ink,
  });
  p1.drawText('ACT CEILING @ 9\'-0"', {
    x: ox + 7.5 * S,
    y: oy + 11.8 * S,
    size: 8,
    font,
    color: muted,
  });

  p1.drawText('101 RESTROOM CORE', {
    x: ox + 22.8 * S,
    y: oy + 6.5 * S,
    size: 10,
    font: fontBold,
    color: ink,
  });
  p1.drawText('TILE BACKER TO 6\'-0"', {
    x: ox + 22.8 * S,
    y: oy + 5.3 * S,
    size: 8,
    font,
    color: muted,
  });

  p1.drawText('102 PREP / COFFEE', {
    x: ox + 22.8 * S,
    y: oy + 18.5 * S,
    size: 10,
    font: fontBold,
    color: ink,
  });

  // Dimension strings
  p1.drawText('34\'-0"', { x: ox + 16.5 * S, y: oy - 18, size: 8, font: fontBold, color: ink });
  p1.drawText('20\'-0"', { x: ox + 9.5 * S, y: oy + 24 * S + 14, size: 8, font: fontBold, color: ink });
  p1.drawText('14\'-0"', { x: ox + 26.5 * S, y: oy + 24 * S + 14, size: 8, font: fontBold, color: ink });

  // Section Cut Line A (North-South through Partition Wall at x = 20') -> Callout 6/A1.0.2
  const cutX = ox + 20 * S;
  p1.drawLine({
    start: { x: cutX, y: oy - 14 },
    end: { x: cutX, y: oy + 24 * S + 14 },
    thickness: 1.5,
    color: accent,
    dashArray: [8, 4],
  });
  p1.drawCircle({ x: cutX, y: oy - 30, size: 16, borderColor: accent, borderWidth: 1.2, color: rgb(0.95, 0.97, 1) });
  p1.drawText('6/A1.0.2', {
    x: cutX - 18,
    y: oy - 33,
    size: 8.5,
    font: fontBold,
    color: accent,
  });

  // Section Cut Line B (East-West through Restroom Core at y = 6') -> Callout 7/A1.0.2
  const cutY = oy + 6 * S;
  p1.drawLine({
    start: { x: ox + 19 * S, y: cutY },
    end: { x: ox + 35 * S, y: cutY },
    thickness: 1.5,
    color: accent,
    dashArray: [8, 4],
  });
  p1.drawCircle({ x: ox + 36.2 * S, y: cutY, size: 16, borderColor: accent, borderWidth: 1.2, color: rgb(0.95, 0.97, 1) });
  p1.drawText('7/A1.0.2', {
    x: ox + 36.2 * S - 18,
    y: cutY - 3,
    size: 8.5,
    font: fontBold,
    color: accent,
  });

  // Inset Enlarged Detail Callout Box on Floor Plan (Scale Zone example: 1/2" = 1'-0")
  p1.drawRectangle({
    x: ox + 2 * S,
    y: oy + 1.5 * S,
    width: 11 * S,
    height: 6.5 * S,
    borderColor: muted,
    borderWidth: 0.9,
  });
  p1.drawText('ENLARGED RECEPTION DESK ZONE (SCALE 1/2" = 1\'-0")', {
    x: ox + 2.3 * S,
    y: oy + 7.2 * S,
    size: 7.5,
    font: fontBold,
    color: muted,
  });
  p1.drawText('3/A1.0.2', {
    x: ox + 6.5 * S,
    y: oy + 4 * S,
    size: 8.5,
    font: fontBold,
    color: accent,
  });

  // =========================================================================
  // PAGE 2: A1.0.2 WALL & CEILING SECTIONS (Scale: 1/4" = 1'-0" & 1/2" = 1'-0")
  // =========================================================================
  const p2 = pdfDoc.addPage([W, H]);
  drawTitleBlock(p2, 'A1.0.2', 'WALL & CEILING SECTIONS', 'AS NOTED');

  // Section 6 (Left half: x = 70..460, y = 110..560) at 1/4" = 1'-0" (18 pt = 1 ft)
  // Represents a 24' long section cut height 12' (18 * 12 = 216 pt tall)
  const s6x = 80;
  const s6y = 140;
  // Floor slab
  p2.drawRectangle({
    x: s6x,
    y: s6y - 14,
    width: 24 * S,
    height: 14,
    color: rgb(0.84, 0.86, 0.9),
    borderColor: ink,
    borderWidth: 1,
  });
  // Full 10' partition wall elevation
  p2.drawRectangle({
    x: s6x + 2 * S,
    y: s6y,
    width: 20 * S,
    height: 10 * S,
    borderColor: ink,
    borderWidth: 1.4,
    color: rgb(0.96, 0.97, 0.985),
  });
  // Tile backer zone up to 6'-0"
  p2.drawRectangle({
    x: s6x + 2 * S,
    y: s6y,
    width: 20 * S,
    height: 6 * S,
    borderColor: accent,
    borderWidth: 1,
    color: rgb(0.89, 0.94, 0.99),
  });
  // Ceiling soffit line at 9'-0"
  p2.drawLine({
    start: { x: s6x, y: s6y + 9 * S },
    end: { x: s6x + 24 * S, y: s6y + 9 * S },
    thickness: 1.5,
    color: ink,
    dashArray: [5, 3],
  });
  p2.drawText('10\'-0" METAL STUD WALL', { x: s6x + 6 * S, y: s6y + 7.4 * S, size: 8.5, font: fontBold, color: ink });
  p2.drawText('6\'-0" TILE BACKER ZONE', { x: s6x + 6 * S, y: s6y + 3 * S, size: 8.5, font: fontBold, color: accent });
  p2.drawText('ACT CEILING @ 9\'-0"', { x: s6x + 1 * S, y: s6y + 9.4 * S, size: 8, font, color: muted });
  p2.drawCircle({ x: s6x + 18, y: s6y - 42, size: 14, borderColor: ink, borderWidth: 1.2 });
  p2.drawText('6', { x: s6x + 15, y: s6y - 46, size: 11, font: fontBold, color: ink });
  p2.drawText('SECTION 6 - CORE PARTITION ELEVATION', {
    x: s6x + 40,
    y: s6y - 42,
    size: 10,
    font: fontBold,
    color: ink,
  });
  p2.drawText('SCALE: 1/4" = 1\'-0"', {
    x: s6x + 40,
    y: s6y - 56,
    size: 8,
    font,
    color: muted,
  });

  // Detail 7 (Right half: x = 550..810)
  const d7x = 550;
  const d7y = 140;
  p2.drawRectangle({
    x: d7x,
    y: d7y - 14,
    width: 14 * S,
    height: 14,
    color: rgb(0.84, 0.86, 0.9),
    borderColor: ink,
    borderWidth: 1,
  });
  p2.drawRectangle({
    x: d7x + 1 * S,
    y: d7y,
    width: 12 * S,
    height: 10 * S,
    borderColor: ink,
    borderWidth: 1.4,
    color: rgb(0.97, 0.98, 0.99),
  });
  p2.drawRectangle({
    x: d7x + 1 * S,
    y: d7y,
    width: 12 * S,
    height: 6 * S,
    borderColor: rgb(0.05, 0.58, 0.53),
    borderWidth: 1,
    color: rgb(0.9, 0.98, 0.96),
  });
  p2.drawText('WET WALL BACKER 6\'-0" H', { x: d7x + 2.5 * S, y: d7y + 3 * S, size: 8.5, font: fontBold, color: rgb(0.05, 0.45, 0.42) });
  p2.drawCircle({ x: d7x + 18, y: d7y - 42, size: 14, borderColor: ink, borderWidth: 1.2 });
  p2.drawText('7', { x: d7x + 15, y: d7y - 46, size: 11, font: fontBold, color: ink });
  p2.drawText('SECTION 7 - RESTROOM WET WALL', {
    x: d7x + 40,
    y: d7y - 42,
    size: 10,
    font: fontBold,
    color: ink,
  });
  p2.drawText('SCALE: 1/4" = 1\'-0"', {
    x: d7x + 40,
    y: d7y - 56,
    size: 8,
    font,
    color: muted,
  });

  // Detail 3 (Top right area at 1/2" = 1'-0")
  const d3x = 550;
  const d3y = 390;
  p2.drawRectangle({
    x: d3x,
    y: d3y,
    width: 220,
    height: 140,
    borderColor: ink,
    borderWidth: 1.2,
    color: rgb(0.98, 0.985, 0.995),
  });
  p2.drawCircle({ x: d3x + 18, y: d3y - 24, size: 14, borderColor: ink, borderWidth: 1.2 });
  p2.drawText('3', { x: d3x + 15, y: d3y - 28, size: 11, font: fontBold, color: ink });
  p2.drawText('DETAIL 3 - RECEPTION COUNTER', {
    x: d3x + 40,
    y: d3y - 24,
    size: 9.5,
    font: fontBold,
    color: ink,
  });
  p2.drawText('SCALE: 1/2" = 1\'-0"', {
    x: d3x + 40,
    y: d3y - 36,
    size: 8,
    font,
    color: muted,
  });

  // =========================================================================
  // PAGE 3: A1.0.3 REFLECTED CEILING PLAN (Scale: 1/4" = 1'-0")
  // =========================================================================
  const p3 = pdfDoc.addPage([W, H]);
  drawTitleBlock(p3, 'A1.0.3', 'REFLECTED CEILING PLAN', '1/4" = 1\'-0"');
  p3.drawRectangle({
    x: ox,
    y: oy,
    width: 34 * S,
    height: 24 * S,
    borderColor: ink,
    borderWidth: 1.8,
  });
  // Draw 2x4 ceiling grid inside Studio 100 (20' x 24')
  for (let gx = 2; gx < 20; gx += 2) {
    p3.drawLine({
      start: { x: ox + gx * S, y: oy },
      end: { x: ox + gx * S, y: oy + 24 * S },
      thickness: 0.4,
      color: lineLight,
    });
  }
  for (let gy = 4; gy < 24; gy += 4) {
    p3.drawLine({
      start: { x: ox, y: oy + gy * S },
      end: { x: ox + 20 * S, y: oy + gy * S },
      thickness: 0.4,
      color: lineLight,
    });
  }
  p3.drawText('24"x48" ACT GRID - STUDIO 100', {
    x: ox + 5 * S,
    y: oy + 12 * S,
    size: 10,
    font: fontBold,
    color: ink,
  });
  p3.drawText('REF: 6/A1.0.2', {
    x: ox + 17 * S,
    y: oy + 12 * S,
    size: 8.5,
    font: fontBold,
    color: accent,
  });

  const bytes = await pdfDoc.save();

  // Helper converting PDF bottom-left coords -> top-left PDF pts used in app state
  const toTopY = (pdfBottomY: number) => H - pdfBottomY;

  const initialProject: ProjectMetadata = {
    version: 1,
    documentName: 'Oakridge-Pavilion-TI.pdf',
    pages: [
      {
        id: 'page-1',
        pageNumber: 1,
        widthPt: W,
        heightPt: H,
        label: 'A1.0.1',
        title: 'First Floor Plan',
        role: 'floorplan',
        defaultScaleId: 'imp-1-4',
      },
      {
        id: 'page-2',
        pageNumber: 2,
        widthPt: W,
        heightPt: H,
        label: 'A1.0.2',
        title: 'Wall & Ceiling Sections',
        role: 'section',
        defaultScaleId: 'imp-1-4',
      },
      {
        id: 'page-3',
        pageNumber: 3,
        widthPt: W,
        heightPt: H,
        label: 'A1.0.3',
        title: 'Reflected Ceiling Plan',
        role: 'ceiling',
        defaultScaleId: 'imp-1-4',
      },
    ],
    scaleZones: [
      {
        id: 'sz-1',
        pageId: 'page-1',
        name: 'Enlarged Reception Zone',
        rect: {
          x: ox + 2 * S,
          y: toTopY(oy + 8 * S),
          width: 11 * S,
          height: 6.5 * S,
        },
        scaleId: 'imp-1-2',
      },
      {
        id: 'sz-2',
        pageId: 'page-2',
        name: 'Detail 3 Viewport',
        rect: {
          x: d3x - 10,
          y: toTopY(d3y + 150),
          width: 240,
          height: 170,
        },
        scaleId: 'imp-1-2',
      },
    ],
    categories: [
      { id: 'cat-framing', name: 'Framing & Drywall', color: '#2563EB' },
      { id: 'cat-ceilings', name: 'Acoustical Ceilings', color: '#0891B2' },
      { id: 'cat-tile', name: 'Tile & Waterproofing', color: '#0D9488' },
    ],
    processes: [
      {
        id: 'proc-wall-10',
        name: '3-5/8" Metal Stud Partition',
        categoryId: 'cat-framing',
        color: '#2563EB',
        defaultMode: 'length',
        specTemplate: 'wall',
        defaultSpecs: { wallHeightFt: 10 },
        visible: true,
      },
      {
        id: 'proc-act-2x4',
        name: '2x4 ACT Grid Ceiling',
        categoryId: 'cat-ceilings',
        color: '#0891B2',
        defaultMode: 'area',
        specTemplate: 'ceiling',
        defaultSpecs: { tileWidthIn: 24, tileHeightIn: 48, ceilingElevationFt: 9 },
        visible: true,
      },
      {
        id: 'proc-backer-6',
        name: 'Cement Tile Backer Wall',
        categoryId: 'cat-tile',
        color: '#0D9488',
        defaultMode: 'length',
        specTemplate: 'backer',
        defaultSpecs: { wallHeightFt: 10, backerHeightFt: 6 },
        visible: true,
      },
    ],
    regions: [
      {
        id: 'reg-studio',
        pageId: 'page-1',
        name: 'Studio & Lobby (100)',
        color: '#3B82F6',
        points: [
          { x: ox + 8, y: toTopY(oy + 24 * S - 8) },
          { x: ox + 20 * S - 6, y: toTopY(oy + 24 * S - 8) },
          { x: ox + 20 * S - 6, y: toTopY(oy + 8) },
          { x: ox + 8, y: toTopY(oy + 8) },
        ],
      },
      {
        id: 'reg-restroom',
        pageId: 'page-1',
        name: 'Restroom Core (101)',
        color: '#0D9488',
        points: [
          { x: ox + 20 * S + 6, y: toTopY(oy + 12 * S - 6) },
          { x: ox + 34 * S - 8, y: toTopY(oy + 12 * S - 6) },
          { x: ox + 34 * S - 8, y: toTopY(oy + 8) },
          { x: ox + 20 * S + 6, y: toTopY(oy + 8) },
        ],
      },
    ],
    measurements: [
      {
        id: 'meas-1',
        pageId: 'page-1',
        processId: 'proc-wall-10',
        regionId: 'reg-studio',
        type: 'length',
        points: [
          { x: ox + 20 * S, y: toTopY(oy + 24 * S - 8) },
          { x: ox + 20 * S, y: toTopY(oy + 8) },
        ],
        specs: { wallHeightFt: 10 },
        notes: 'Full-height acoustic demising wall between Studio 100 and Wet Core; STC-48 batt insulation.',
        createdAt: Date.now() - 300000,
      },
      {
        id: 'meas-2',
        pageId: 'page-1',
        processId: 'proc-backer-6',
        regionId: 'reg-restroom',
        type: 'length',
        points: [
          { x: ox + 20 * S + 8, y: toTopY(oy + 12 * S - 4) },
          { x: ox + 34 * S - 8, y: toTopY(oy + 12 * S - 4) },
          { x: ox + 34 * S - 8, y: toTopY(oy + 8) },
        ],
        specs: { wallHeightFt: 10, backerHeightFt: 6 },
        notes: '1/2" cementitious tile backer installed up to 6\'-0" AFF on wet walls; gypsum board above to 10\'-0".',
        createdAt: Date.now() - 200000,
      },
      {
        id: 'meas-3',
        pageId: 'page-1',
        processId: 'proc-act-2x4',
        regionId: 'reg-studio',
        type: 'area',
        points: [
          { x: ox + 10, y: toTopY(oy + 24 * S - 10) },
          { x: ox + 20 * S - 8, y: toTopY(oy + 24 * S - 10) },
          { x: ox + 20 * S - 8, y: toTopY(oy + 10) },
          { x: ox + 10, y: toTopY(oy + 10) },
        ],
        specs: { tileWidthIn: 24, tileHeightIn: 48, ceilingElevationFt: 9 },
        notes: 'Armstrong Ultima 24"x48" Tegular ACT ceiling @ 9\'-0" AFF; include perimeter wall angle.',
        createdAt: Date.now() - 100000,
      },
    ],
    sectionAttachments: [
      {
        id: 'sec-att-1',
        label: 'Section 6 / A1.0.2 (Core Demising Wall)',
        floorPlanPageId: 'page-1',
        sectionPageId: 'page-2',
        sectionCrop: {
          x: s6x,
          y: toTopY(s6y + 12 * S),
          width: 24 * S,
          height: 12 * S,
        },
        cutLineStart: { x: ox + 20 * S, y: toTopY(oy + 24 * S) },
        cutLineEnd: { x: ox + 20 * S, y: toTopY(oy) },
        baseElevationFt: 0,
        flipDirection: false,
        scaleId: 'imp-1-4',
      },
      {
        id: 'sec-att-2',
        label: 'Section 7 / A1.0.2 (Restroom Wet Wall)',
        floorPlanPageId: 'page-1',
        sectionPageId: 'page-2',
        sectionCrop: {
          x: d7x,
          y: toTopY(d7y + 12 * S),
          width: 14 * S,
          height: 12 * S,
        },
        cutLineStart: { x: ox + 20 * S, y: toTopY(oy + 6 * S) },
        cutLineEnd: { x: ox + 34 * S, y: toTopY(oy + 6 * S) },
        baseElevationFt: 0,
        flipDirection: false,
        scaleId: 'imp-1-4',
      },
    ],
    calloutConfig: {
      referringExampleText: '6/A1.0.2',
      referringRegex: '([A-Z0-9]+)\\/([A-Z]\\d+(?:\\.\\d+)*)',
      detailGroupIndex: 1,
      sheetGroupIndex: 2,
      referentSheetExampleText: 'A1.0.2',
      referentSheetRegex: '\\b([A-Z]\\d+(?:\\.\\d+)*)\\b',
      referentDetailExampleText: 'SECTION 6',
      referentDetailTemplate: '(?:SECTION|DETAIL)?\\s*{DETAIL}\\b',
    },
    calloutLinks: [],
    splitSets: [
      { id: 'set-1', name: 'Floor & Ceiling Plans', pageRangeExpr: '1, 3' },
      { id: 'set-2', name: 'Sections & Details', pageRangeExpr: '2' },
    ],
  };

  return { bytes, initialProject };
}
