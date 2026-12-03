import {
  ProjectMetadata,
  Rect2D,
  TextItemBox,
} from '../types/project';
import { computeMeasurementDerived, formatArea, formatLength } from './scales';

export type SearchResultKind =
  | 'pdf-text'
  | 'measurement'
  | 'process'
  | 'page'
  | 'region'
  | 'scale-zone'
  | 'callout'
  | 'section-3d';

export interface SearchResultItem {
  id: string;
  kind: SearchResultKind;
  title: string;
  subtitle: string;
  badge: string;
  pageId?: string;
  rect?: Rect2D;
  measurementId?: string;
  processId?: string;
  calloutId?: string;
  color?: string;
}

function boundingRectFromPoints(points: Array<{ x: number; y: number }>): Rect2D | undefined {
  if (points.length === 0) return undefined;
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const maxX = Math.max(...xs);
  const maxY = Math.max(...ys);
  return {
    x: minX - 24,
    y: minY - 24,
    width: Math.max(80, maxX - minX + 48),
    height: Math.max(80, maxY - minY + 48),
  };
}

export function searchProjectAndPdf(
  query: string,
  project: ProjectMetadata | null,
  textByPageId: Record<string, TextItemBox[]>,
): SearchResultItem[] {
  const q = query.trim().toLowerCase();
  if (!q || !project) return [];

  const results: SearchResultItem[] = [];
  const pageMap = new Map(project.pages.map((p) => [p.id, p]));

  // 1. Pages / Sheets
  for (const p of project.pages) {
    const hay = `${p.label} ${p.title} ${p.role}`.toLowerCase();
    if (hay.includes(q)) {
      results.push({
        id: `res-page-${p.id}`,
        kind: 'page',
        title: `${p.label || `Page ${p.pageNumber}`} — ${p.title}`,
        subtitle: `Sheet ${p.pageNumber} · Role: ${p.role}`,
        badge: 'Sheet',
        pageId: p.id,
      });
    }
  }

  // 2. Processes & Categories
  for (const proc of project.processes) {
    const cat = project.categories.find((c) => c.id === proc.categoryId);
    const hay = `${proc.name} ${cat?.name ?? ''} ${proc.defaultMode} ${proc.specTemplate}`.toLowerCase();
    if (hay.includes(q)) {
      results.push({
        id: `res-proc-${proc.id}`,
        kind: 'process',
        title: proc.name,
        subtitle: `${cat?.name ?? 'Uncategorized'} · ${proc.defaultMode === 'length' ? 'Length (LF)' : 'Area (SF)'}`,
        badge: 'Process',
        processId: proc.id,
        color: proc.color,
      });
    }
  }

  // 3. Measurements & Notes
  for (const m of project.measurements) {
    const pg = pageMap.get(m.pageId);
    const proc = project.processes.find((p) => p.id === m.processId);
    const reg = project.regions.find((r) => r.id === m.regionId);
    const derived = computeMeasurementDerived(m, pg, project.scaleZones);
    const qtyLabel =
      m.type === 'length'
        ? formatLength(derived.lengthFt, derived.system)
        : formatArea(derived.areaSqFt, derived.system);

    const specText = [
      m.specs.wallHeightFt ? `wall ${m.specs.wallHeightFt}ft` : '',
      m.specs.backerHeightFt ? `backer ${m.specs.backerHeightFt}ft` : '',
      m.specs.tileWidthIn && m.specs.tileHeightIn
        ? `${m.specs.tileWidthIn}x${m.specs.tileHeightIn}`
        : '',
    ].join(' ');

    const hay = `${proc?.name ?? ''} ${reg?.name ?? ''} ${m.notes} ${qtyLabel} ${specText} ${pg?.label ?? ''}`.toLowerCase();
    if (hay.includes(q)) {
      results.push({
        id: `res-meas-${m.id}`,
        kind: 'measurement',
        title: `${proc?.name ?? 'Measurement'} (${qtyLabel})`,
        subtitle: `${pg?.label ?? `P${pg?.pageNumber ?? '?'}`} · ${reg?.name ?? 'Unassigned'}${m.notes ? ` · "${m.notes.slice(0, 60)}"` : ''}`,
        badge: 'Takeoff',
        pageId: m.pageId,
        measurementId: m.id,
        rect: boundingRectFromPoints(m.points),
        color: proc?.color,
      });
    }
  }

  // 4. Regions
  for (const reg of project.regions) {
    const pg = pageMap.get(reg.pageId);
    if (`${reg.name} ${pg?.label ?? ''}`.toLowerCase().includes(q)) {
      results.push({
        id: `res-reg-${reg.id}`,
        kind: 'region',
        title: reg.name,
        subtitle: `Region on ${pg?.label ?? `Page ${pg?.pageNumber ?? '?'}`}`,
        badge: 'Region',
        pageId: reg.pageId,
        rect: boundingRectFromPoints(reg.points),
        color: reg.color,
      });
    }
  }

  // 5. Scale Zones
  for (const sz of project.scaleZones) {
    const pg = pageMap.get(sz.pageId);
    if (`${sz.name} ${sz.scaleId} ${pg?.label ?? ''}`.toLowerCase().includes(q)) {
      results.push({
        id: `res-sz-${sz.id}`,
        kind: 'scale-zone',
        title: sz.name,
        subtitle: `Scale Zone on ${pg?.label ?? `Page ${pg?.pageNumber ?? '?'}`}`,
        badge: 'Scale Zone',
        pageId: sz.pageId,
        rect: sz.rect,
      });
    }
  }

  // 6. Callout Links
  for (const link of project.calloutLinks) {
    const srcPg = pageMap.get(link.sourcePageId);
    const dstPg = pageMap.get(link.targetPageId);
    const hay = `${link.sourceText} ${link.detailId} ${link.sheetId} ${link.targetText} ${srcPg?.label ?? ''} ${dstPg?.label ?? ''}`.toLowerCase();
    if (hay.includes(q)) {
      results.push({
        id: `res-link-${link.id}`,
        kind: 'callout',
        title: `Callout ${link.sourceText} → ${dstPg?.label ?? link.sheetId}`,
        subtitle: `From ${srcPg?.label ?? '?'} to ${link.targetText}`,
        badge: 'Callout',
        pageId: link.targetPageId,
        rect: link.targetRect,
        calloutId: link.id,
      });
    }
  }

  // 7. 3D Perpendicular Sections
  for (const sec of project.sectionAttachments) {
    const fp = pageMap.get(sec.floorPlanPageId);
    const sp = pageMap.get(sec.sectionPageId);
    if (`${sec.label} ${fp?.label ?? ''} ${sp?.label ?? ''}`.toLowerCase().includes(q)) {
      results.push({
        id: `res-sec-${sec.id}`,
        kind: 'section-3d',
        title: sec.label,
        subtitle: `3D Section on ${fp?.label ?? '?'} (from ${sp?.label ?? '?'})`,
        badge: '3D Section',
        pageId: sec.floorPlanPageId,
      });
    }
  }

  // 8. PDF Text Content (across all pages, capped cleanly for responsiveness)
  let pdfHitCount = 0;
  for (const pg of project.pages) {
    const items = textByPageId[pg.id] ?? [];
    for (const item of items) {
      if (item.str.toLowerCase().includes(q)) {
        results.push({
          id: `res-txt-${pg.id}-${item.id}`,
          kind: 'pdf-text',
          title: item.str,
          subtitle: `PDF Text on ${pg.label || `Page ${pg.pageNumber}`} — ${pg.title}`,
          badge: 'PDF Text',
          pageId: pg.id,
          rect: {
            x: Math.max(0, item.x - 28),
            y: Math.max(0, item.y - 28),
            width: Math.max(110, item.width + 56),
            height: Math.max(70, item.height + 56),
          },
        });
        pdfHitCount++;
        if (pdfHitCount >= 40) break;
      }
    }
    if (pdfHitCount >= 40) break;
  }

  return results;
}
