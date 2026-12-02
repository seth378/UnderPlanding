import { Measurement, PageInfo, Point2D, Rect2D, ScaleZone } from '../types/project';

export interface ScalePreset {
  id: string;
  label: string;
  system: 'imperial' | 'metric';
  /** Real-world feet represented by 1 PDF point (1/72 inch on paper) */
  feetPerPdfPt: number;
}

// 1 PDF point = 1/72 inch on paper.
// If paper scale is X inches = 1 foot:
//   X * 72 PDF points = 1 foot  =>  feetPerPdfPt = 1 / (X * 72)
// If metric ratio 1 : R (e.g. 1:100):
//   1 pt on paper = R pts in real world = (R / 72) inches = (R / 72) / 12 feet
export const SCALE_PRESETS: ScalePreset[] = [
  { id: 'imp-1-16', label: '1/16" = 1\'-0"', system: 'imperial', feetPerPdfPt: 1 / ((1 / 16) * 72) },
  { id: 'imp-3-32', label: '3/32" = 1\'-0"', system: 'imperial', feetPerPdfPt: 1 / ((3 / 32) * 72) },
  { id: 'imp-1-8', label: '1/8" = 1\'-0"', system: 'imperial', feetPerPdfPt: 1 / ((1 / 8) * 72) },
  { id: 'imp-3-16', label: '3/16" = 1\'-0"', system: 'imperial', feetPerPdfPt: 1 / ((3 / 16) * 72) },
  { id: 'imp-1-4', label: '1/4" = 1\'-0"', system: 'imperial', feetPerPdfPt: 1 / ((1 / 4) * 72) },
  { id: 'imp-3-8', label: '3/8" = 1\'-0"', system: 'imperial', feetPerPdfPt: 1 / ((3 / 8) * 72) },
  { id: 'imp-1-2', label: '1/2" = 1\'-0"', system: 'imperial', feetPerPdfPt: 1 / ((1 / 2) * 72) },
  { id: 'imp-3-4', label: '3/4" = 1\'-0"', system: 'imperial', feetPerPdfPt: 1 / ((3 / 4) * 72) },
  { id: 'imp-1', label: '1" = 1\'-0"', system: 'imperial', feetPerPdfPt: 1 / (1 * 72) },
  { id: 'imp-1-1-2', label: '1-1/2" = 1\'-0"', system: 'imperial', feetPerPdfPt: 1 / (1.5 * 72) },
  { id: 'imp-3', label: '3" = 1\'-0"', system: 'imperial', feetPerPdfPt: 1 / (3 * 72) },
  { id: 'eng-10', label: '1" = 10\'-0"', system: 'imperial', feetPerPdfPt: 10 / 72 },
  { id: 'eng-20', label: '1" = 20\'-0"', system: 'imperial', feetPerPdfPt: 20 / 72 },
  { id: 'eng-50', label: '1" = 50\'-0"', system: 'imperial', feetPerPdfPt: 50 / 72 },
  { id: 'met-1-10', label: '1:10 (Metric)', system: 'metric', feetPerPdfPt: 10 / 72 / 12 },
  { id: 'met-1-20', label: '1:20 (Metric)', system: 'metric', feetPerPdfPt: 20 / 72 / 12 },
  { id: 'met-1-50', label: '1:50 (Metric)', system: 'metric', feetPerPdfPt: 50 / 72 / 12 },
  { id: 'met-1-100', label: '1:100 (Metric)', system: 'metric', feetPerPdfPt: 100 / 72 / 12 },
  { id: 'met-1-200', label: '1:200 (Metric)', system: 'metric', feetPerPdfPt: 200 / 72 / 12 },
  { id: 'custom', label: 'Custom Calibrated', system: 'imperial', feetPerPdfPt: 1 / 18 },
];

export function getScalePreset(scaleId: string): ScalePreset {
  return SCALE_PRESETS.find((s) => s.id === scaleId) ?? SCALE_PRESETS[4];
}

export function pointInRect(pt: Point2D, rect: Rect2D): boolean {
  return (
    pt.x >= rect.x &&
    pt.x <= rect.x + rect.width &&
    pt.y >= rect.y &&
    pt.y <= rect.y + rect.height
  );
}

export function pointInPolygon(pt: Point2D, polygon: Point2D[]): boolean {
  if (polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].x;
    const yi = polygon[i].y;
    const xj = polygon[j].x;
    const yj = polygon[j].y;
    const intersect =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function getCentroid(points: Point2D[]): Point2D {
  if (points.length === 0) return { x: 0, y: 0 };
  const sum = points.reduce(
    (acc, p) => ({ x: acc.x + p.x, y: acc.y + p.y }),
    { x: 0, y: 0 },
  );
  return { x: sum.x / points.length, y: sum.y / points.length };
}

export function resolveScaleForPoints(
  page: PageInfo | undefined,
  scaleZones: ScaleZone[],
  points: Point2D[],
): { feetPerPt: number; scaleLabel: string; system: 'imperial' | 'metric'; zoneName?: string } {
  const centroid = getCentroid(points);
  if (page) {
    // Check scale zones on this page (last added wins if overlapping)
    const matchingZones = scaleZones.filter(
      (z) => z.pageId === page.id && pointInRect(centroid, z.rect),
    );
    if (matchingZones.length > 0) {
      const zone = matchingZones[matchingZones.length - 1];
      const preset = getScalePreset(zone.scaleId);
      const feetPerPt =
        zone.scaleId === 'custom' && zone.customFeetPerPt
          ? zone.customFeetPerPt
          : preset.feetPerPdfPt;
      return {
        feetPerPt,
        scaleLabel:
          zone.scaleId === 'custom' && zone.customFeetPerPt
            ? `Custom (${(1 / (zone.customFeetPerPt * 72)).toFixed(3)}" = 1')`
            : preset.label,
        system: preset.system,
        zoneName: zone.name,
      };
    }

    const preset = getScalePreset(page.defaultScaleId);
    const feetPerPt =
      page.defaultScaleId === 'custom' && page.customFeetPerPt
        ? page.customFeetPerPt
        : preset.feetPerPdfPt;
    return {
      feetPerPt,
      scaleLabel:
        page.defaultScaleId === 'custom' && page.customFeetPerPt
          ? `Custom (${(1 / (page.customFeetPerPt * 72)).toFixed(3)}" = 1')`
          : preset.label,
      system: preset.system,
    };
  }
  return { feetPerPt: 1 / 18, scaleLabel: '1/4" = 1\'-0"', system: 'imperial' };
}

export function computePolylineLengthPt(points: Point2D[]): number {
  let len = 0;
  for (let i = 1; i < points.length; i++) {
    const dx = points[i].x - points[i - 1].x;
    const dy = points[i].y - points[i - 1].y;
    len += Math.hypot(dx, dy);
  }
  return len;
}

export function computePolygonAreaPtSq(points: Point2D[]): number {
  if (points.length < 3) return 0;
  let area = 0;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    area += points[j].x * points[i].y - points[i].x * points[j].y;
  }
  return Math.abs(area) / 2;
}

export function computePolygonPerimeterPt(points: Point2D[]): number {
  if (points.length < 2) return 0;
  let perim = computePolylineLengthPt(points);
  if (points.length >= 3) {
    perim += Math.hypot(
      points[0].x - points[points.length - 1].x,
      points[0].y - points[points.length - 1].y,
    );
  }
  return perim;
}

export interface MeasurementDerived {
  feetPerPt: number;
  scaleLabel: string;
  zoneName?: string;
  system: 'imperial' | 'metric';
  lengthFt: number;
  perimeterFt: number;
  areaSqFt: number;
  wallAreaSqFt: number;
  backerAreaSqFt: number;
  tileCount: number;
}

export function computeMeasurementDerived(
  measurement: Measurement,
  page: PageInfo | undefined,
  scaleZones: ScaleZone[],
): MeasurementDerived {
  const { feetPerPt, scaleLabel, system, zoneName } = resolveScaleForPoints(
    page,
    scaleZones,
    measurement.points,
  );

  const lengthPt = computePolylineLengthPt(measurement.points);
  const lengthFt = lengthPt * feetPerPt;
  const perimeterFt =
    measurement.type === 'area'
      ? computePolygonPerimeterPt(measurement.points) * feetPerPt
      : lengthFt;
  const areaSqFt =
    measurement.type === 'area'
      ? computePolygonAreaPtSq(measurement.points) * feetPerPt * feetPerPt
      : 0;

  const wallH = measurement.specs.wallHeightFt ?? 0;
  const backerH = measurement.specs.backerHeightFt ?? 0;
  const wallAreaSqFt = measurement.type === 'length' && wallH > 0 ? lengthFt * wallH : 0;
  const backerAreaSqFt =
    measurement.type === 'length' && backerH > 0 ? lengthFt * backerH : 0;

  let tileCount = 0;
  const tw = measurement.specs.tileWidthIn ?? 0;
  const th = measurement.specs.tileHeightIn ?? 0;
  if (tw > 0 && th > 0) {
    const tileAreaSqFt = (tw * th) / 144;
    const targetArea = areaSqFt > 0 ? areaSqFt : backerAreaSqFt > 0 ? backerAreaSqFt : wallAreaSqFt;
    if (targetArea > 0 && tileAreaSqFt > 0) {
      tileCount = Math.ceil(targetArea / tileAreaSqFt);
    }
  }

  return {
    feetPerPt,
    scaleLabel,
    zoneName,
    system,
    lengthFt,
    perimeterFt,
    areaSqFt,
    wallAreaSqFt,
    backerAreaSqFt,
    tileCount,
  };
}

export function formatFeetInches(totalFeet: number): string {
  if (!Number.isFinite(totalFeet) || totalFeet < 0) return `0'-0"`;
  const totalInches = Math.round(totalFeet * 12 * 4) / 4; // quarter-inch precision
  const feet = Math.floor(totalInches / 12);
  const remInches = totalInches - feet * 12;
  const wholeInches = Math.floor(remInches);
  const quarter = Math.round((remInches - wholeInches) * 4);
  const fracMap: Record<number, string> = {
    0: '',
    1: ' 1/4',
    2: ' 1/2',
    3: ' 3/4',
  };
  if (quarter === 4) {
    return `${feet}'-${wholeInches + 1}"`;
  }
  return `${feet}'-${wholeInches}${fracMap[quarter]}"`;
}

export function formatLength(feet: number, system: 'imperial' | 'metric'): string {
  if (system === 'metric') {
    const meters = feet * 0.3048;
    return `${meters.toFixed(2)} m`;
  }
  return `${formatFeetInches(feet)} (${feet.toFixed(2)} LF)`;
}

export function formatArea(sqFt: number, system: 'imperial' | 'metric'): string {
  if (system === 'metric') {
    const sqM = sqFt * 0.092903;
    return `${sqM.toFixed(2)} m²`;
  }
  return `${sqFt.toFixed(1)} SF`;
}

/**
 * Parses strings like `12'-6"`, `12.5`, `12.5'`, `150"`, `10'` into decimal feet.
 */
export function parseFeetInchesInput(raw: string): number | null {
  const s = raw.trim();
  if (!s) return null;

  // Pattern: 12'-6" or 12' 6" or 12'-6.5"
  const ftInMatch = s.match(/^(\d+(?:\.\d+)?)\s*'\s*[- ]?\s*(\d+(?:\.\d+)?)\s*"?$/);
  if (ftInMatch) {
    return parseFloat(ftInMatch[1]) + parseFloat(ftInMatch[2]) / 12;
  }

  // Pattern: 12'
  const ftOnly = s.match(/^(\d+(?:\.\d+)?)\s*'$/);
  if (ftOnly) {
    return parseFloat(ftOnly[1]);
  }

  // Pattern: 72"
  const inOnly = s.match(/^(\d+(?:\.\d+)?)\s*"$/);
  if (inOnly) {
    return parseFloat(inOnly[1]) / 12;
  }

  // Plain decimal feet
  const num = Number(s);
  if (Number.isFinite(num) && num > 0) {
    return num;
  }
  return null;
}

export function parsePageRangeExpression(expr: string, maxPages: number): number[] {
  const indices = new Set<number>();
  const parts = expr.split(',').map((p) => p.trim()).filter(Boolean);
  for (const part of parts) {
    const rangeMatch = part.match(/^(\d+)\s*-\s*(\d+)$/);
    if (rangeMatch) {
      const a = Math.max(1, parseInt(rangeMatch[1], 10));
      const b = Math.min(maxPages, parseInt(rangeMatch[2], 10));
      for (let i = Math.min(a, b); i <= Math.max(a, b); i++) {
        indices.add(i - 1);
      }
    } else if (/^\d+$/.test(part)) {
      const n = parseInt(part, 10);
      if (n >= 1 && n <= maxPages) {
        indices.add(n - 1);
      }
    }
  }
  return Array.from(indices).sort((a, b) => a - b);
}
