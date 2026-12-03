import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import {
  Crosshair,
  FolderPlus,
  Hand,
  Layers,
  Maximize2,
  MousePointer,
  PenTool,
  Plus,
  RotateCcw,
  Ruler,
  Scissors,
  Square,
  Upload,
  ZoomIn,
  ZoomOut,
  ArrowLeft,
} from 'lucide-react';
import {
  CalloutLink,
  DrawingTool,
  Measurement,
  PageInfo,
  Point2D,
  ProcessDef,
  Rect2D,
  Region,
  ScaleZone,
  SectionAttachment,
  TextItemBox,
} from '../types/project';
import {
  SCALE_PRESETS,
  computeMeasurementDerived,
  computePolygonAreaPtSq,
  computePolylineLengthPt,
  formatArea,
  formatFeetInches,
  resolveScaleForPoints,
} from '../utils/scales';
import { extractTextInRect } from '../utils/calloutEngine';
import { renderPdfPageToCanvas } from '../utils/pdfService';

interface PdfCanvasWorkspaceProps {
  pdfDoc: pdfjsLib.PDFDocumentProxy | null;
  page: PageInfo | undefined;
  allPages: PageInfo[];
  textItems: TextItemBox[];
  activeTool: DrawingTool;
  onToolChange: (tool: DrawingTool) => void;
  activeProcess: ProcessDef | undefined;
  processes: ProcessDef[];
  scaleZones: ScaleZone[];
  regions: Region[];
  measurements: Measurement[];
  sectionAttachments: SectionAttachment[];
  calloutLinks: CalloutLink[];
  selectedMeasurementId: string | null;
  onSelectMeasurement: (id: string | null) => void;
  onAddMeasurement: (type: 'length' | 'area', points: Point2D[]) => void;
  onUpdateMeasurementPoints: (id: string, points: Point2D[]) => void;
  onAddScaleZone: (rect: Rect2D, scaleId: string, name: string) => void;
  onCalibrateScale: (pixelDistPt: number, realFeet: number) => void;
  onAddRegion: (name: string, points: Point2D[]) => void;
  onAddSectionCut: (start: Point2D, end: Point2D) => void;
  onPickExampleText: (
    mode: 'pick-referring' | 'pick-referent-sheet' | 'pick-referent-detail',
    text: string,
    rect: Rect2D,
  ) => void;
  onJumpToCallout: (link: CalloutLink) => void;
  jumpBackTarget: { pageId: string; label: string } | null;
  onJumpBack: () => void;
  focusRect: Rect2D | null;
  onClearFocusRect: () => void;
  onOpenPdfFile: () => void;
  onJoinPdfFile: () => void;
  onResetSample: () => void;
  onPageChange: (pageId: string) => void;
  onUpdatePageScale: (pageId: string, scaleId: string) => void;
  fitSignal?: number;
  finishDraftSignal?: number;
  cancelDraftSignal?: number;
  onDraftCountChange?: (count: number) => void;
}

export const PdfCanvasWorkspace: React.FC<PdfCanvasWorkspaceProps> = ({
  pdfDoc,
  page,
  allPages,
  textItems,
  activeTool,
  onToolChange,
  activeProcess,
  processes,
  scaleZones,
  regions,
  measurements,
  sectionAttachments,
  calloutLinks,
  selectedMeasurementId,
  onSelectMeasurement,
  onAddMeasurement,
  onUpdateMeasurementPoints,
  onAddScaleZone,
  onCalibrateScale,
  onAddRegion,
  onAddSectionCut,
  onPickExampleText,
  onJumpToCallout,
  jumpBackTarget,
  onJumpBack,
  focusRect,
  onClearFocusRect,
  onOpenPdfFile,
  onJoinPdfFile,
  onResetSample,
  onPageChange,
  onUpdatePageScale,
  fitSignal,
  finishDraftSignal,
  cancelDraftSignal,
  onDraftCountChange,
}) => {
  const viewportRef = useRef<HTMLDivElement>(null);
  const pdfCanvasRef = useRef<HTMLCanvasElement>(null);

  const [zoom, setZoom] = useState(1.0);
  const [pan, setPan] = useState<Point2D>({ x: 36, y: 24 });
  const [isPanning, setIsPanning] = useState(false);
  const panStartRef = useRef<{ clientX: number; clientY: number; panX: number; panY: number } | null>(null);

  // Drawing states
  const [draftPoints, setDraftPoints] = useState<Point2D[]>([]);
  const [cursorPt, setCursorPt] = useState<Point2D | null>(null);
  const [dragBoxStart, setDragBoxStart] = useState<Point2D | null>(null);
  const [dragBoxEnd, setDragBoxEnd] = useState<Point2D | null>(null);
  const [draggingVertex, setDraggingVertex] = useState<{ measId: string; index: number } | null>(null);

  // Inline popovers for calibration, scale zone, and region naming
  const [calibrationPrompt, setCalibrationPrompt] = useState<{ distPt: number; input: string } | null>(null);
  const [scaleZonePrompt, setScaleZonePrompt] = useState<{ rect: Rect2D; scaleId: string; name: string } | null>(null);
  const [regionPrompt, setRegionPrompt] = useState<{ points: Point2D[]; name: string } | null>(null);

  const pageWidth = page?.widthPt ?? 1008;
  const pageHeight = page?.heightPt ?? 648;

  // Render PDF page onto backing canvas when page or zoom changes
  useEffect(() => {
    let cancelled = false;
    if (!pdfDoc || !page || !pdfCanvasRef.current) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const renderScale = Math.min(Math.max(zoom * dpr, 1), 3.5);

    renderPdfPageToCanvas(pdfDoc, page.pageNumber, renderScale)
      .then((offscreen) => {
        if (cancelled || !pdfCanvasRef.current) return;
        const target = pdfCanvasRef.current;
        target.width = offscreen.width;
        target.height = offscreen.height;
        const ctx = target.getContext('2d');
        if (ctx) {
          ctx.clearRect(0, 0, target.width, target.height);
          ctx.drawImage(offscreen, 0, 0);
        }
      })
      .catch(() => {
        // Ignore cancelled renders
      });

    return () => {
      cancelled = true;
    };
  }, [pdfDoc, page, zoom]);

  const handleFitToViewport = useCallback(() => {
    const el = viewportRef.current;
    if (!el || !page) return;
    const vw = el.clientWidth - 64;
    const vh = el.clientHeight - 48;
    const fitZoom = Math.min(vw / page.widthPt, vh / page.heightPt, 1.5);
    const nextZoom = Math.max(0.35, Number(fitZoom.toFixed(2)));
    setZoom(nextZoom);
    setPan({
      x: Math.max(16, (el.clientWidth - page.widthPt * nextZoom) / 2),
      y: Math.max(16, (el.clientHeight - page.heightPt * nextZoom) / 2),
    });
  }, [page]);

  // Fit on initial load or page switch (when no focusRect)
  useEffect(() => {
    if (!focusRect) {
      handleFitToViewport();
    }
  }, [page?.id, handleFitToViewport, focusRect]);

  // Smooth jump-to-rect when navigating via a callout link
  useEffect(() => {
    if (!focusRect || !viewportRef.current || !page) return;
    const el = viewportRef.current;
    const vw = el.clientWidth;
    const vh = el.clientHeight;
    const targetZoom = Math.min(
      Math.max(
        Math.min((vw * 0.7) / Math.max(focusRect.width, 140), (vh * 0.7) / Math.max(focusRect.height, 140)),
        0.9,
      ),
      2.4,
    );
    const cx = focusRect.x + focusRect.width / 2;
    const cy = focusRect.y + focusRect.height / 2;
    setZoom(targetZoom);
    setPan({
      x: vw / 2 - cx * targetZoom,
      y: vh / 2 - cy * targetZoom,
    });
    const timer = window.setTimeout(() => onClearFocusRect(), 2500);
    return () => window.clearTimeout(timer);
  }, [focusRect, page, onClearFocusRect]);

  // Cancel draft on Escape or tool change
  useEffect(() => {
    setDraftPoints([]);
    setDragBoxStart(null);
    setDragBoxEnd(null);
  }, [activeTool, page?.id]);

  const clientToPdf = useCallback(
    (clientX: number, clientY: number): Point2D => {
      const el = viewportRef.current;
      if (!el) return { x: 0, y: 0 };
      const rect = el.getBoundingClientRect();
      return {
        x: (clientX - rect.left - pan.x) / zoom,
        y: (clientY - rect.top - pan.y) / zoom,
      };
    },
    [pan, zoom],
  );

  // Snap cursor orthogonally if Shift held
  const applyOrthoSnap = (rawPt: Point2D, shiftKey: boolean): Point2D => {
    if (!shiftKey || draftPoints.length === 0) return rawPt;
    const prev = draftPoints[draftPoints.length - 1];
    const dx = Math.abs(rawPt.x - prev.x);
    const dy = Math.abs(rawPt.y - prev.y);
    if (dx > dy) return { x: rawPt.x, y: prev.y };
    return { x: prev.x, y: rawPt.y };
  };

  const commitDraft = useCallback(
    (pts: Point2D[]) => {
      if (activeTool === 'measure-length' && pts.length >= 2) {
        onAddMeasurement('length', pts);
      } else if (activeTool === 'measure-area' && pts.length >= 3) {
        onAddMeasurement('area', pts);
      } else if (activeTool === 'region' && pts.length >= 3) {
        setRegionPrompt({
          points: pts,
          name: `Region ${regions.length + 1}`,
        });
      }
      setDraftPoints([]);
    },
    [activeTool, onAddMeasurement, regions.length],
  );

  useEffect(() => {
    onDraftCountChange?.(draftPoints.length);
  }, [draftPoints.length, onDraftCountChange]);

  useEffect(() => {
    if (fitSignal && fitSignal > 0) {
      handleFitToViewport();
    }
  }, [fitSignal, handleFitToViewport]);

  useEffect(() => {
    if (finishDraftSignal && finishDraftSignal > 0 && draftPoints.length >= 2) {
      commitDraft(draftPoints);
    }
  }, [finishDraftSignal, draftPoints, commitDraft]);

  useEffect(() => {
    if (cancelDraftSignal && cancelDraftSignal > 0) {
      setDraftPoints([]);
      setDragBoxStart(null);
      setDragBoxEnd(null);
    }
  }, [cancelDraftSignal]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (e.key === 'Escape') {
        setDraftPoints([]);
        setDragBoxStart(null);
        setDragBoxEnd(null);
        setCalibrationPrompt(null);
        setScaleZonePrompt(null);
        setRegionPrompt(null);
      } else if (e.key === 'Enter' && draftPoints.length >= 2) {
        commitDraft(draftPoints);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [draftPoints, commitDraft]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button === 1 || activeTool === 'pan' || (e.button === 0 && e.altKey)) {
      setIsPanning(true);
      panStartRef.current = {
        clientX: e.clientX,
        clientY: e.clientY,
        panX: pan.x,
        panY: pan.y,
      };
      return;
    }

    if (e.button !== 0 || !page) return;
    const rawPt = clientToPdf(e.clientX, e.clientY);
    const pt = applyOrthoSnap(rawPt, e.shiftKey);

    if (
      activeTool === 'scale-zone' ||
      activeTool === 'pick-referring' ||
      activeTool === 'pick-referent-sheet' ||
      activeTool === 'pick-referent-detail'
    ) {
      setDragBoxStart(pt);
      setDragBoxEnd(pt);
      return;
    }

    if (activeTool === 'calibrate' || activeTool === 'section-cut') {
      if (draftPoints.length === 0) {
        setDraftPoints([pt]);
      } else {
        const start = draftPoints[0];
        if (activeTool === 'calibrate') {
          const distPt = Math.hypot(pt.x - start.x, pt.y - start.y);
          if (distPt > 4) {
            setCalibrationPrompt({ distPt, input: "10'-0\"" });
          }
          setDraftPoints([]);
        } else {
          onAddSectionCut(start, pt);
          setDraftPoints([]);
        }
      }
      return;
    }

    if (
      activeTool === 'measure-length' ||
      activeTool === 'measure-area' ||
      activeTool === 'region'
    ) {
      // Check if clicking near first vertex to close polygon
      if (
        (activeTool === 'measure-area' || activeTool === 'region') &&
        draftPoints.length >= 3
      ) {
        const first = draftPoints[0];
        const distPx = Math.hypot(pt.x - first.x, pt.y - first.y) * zoom;
        if (distPx < 12) {
          commitDraft(draftPoints);
          return;
        }
      }
      setDraftPoints((prev) => [...prev, pt]);
      return;
    }

    if (activeTool === 'select') {
      // Clicking empty canvas deselects
      if (e.target === e.currentTarget || (e.target as HTMLElement).dataset.canvasBg === 'true') {
        onSelectMeasurement(null);
      }
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isPanning && panStartRef.current) {
      setPan({
        x: panStartRef.current.panX + (e.clientX - panStartRef.current.clientX),
        y: panStartRef.current.panY + (e.clientY - panStartRef.current.clientY),
      });
      return;
    }

    const rawPt = clientToPdf(e.clientX, e.clientY);
    const pt = applyOrthoSnap(rawPt, e.shiftKey);
    setCursorPt(pt);

    if (draggingVertex) {
      const m = measurements.find((item) => item.id === draggingVertex.measId);
      if (m) {
        const nextPts = m.points.map((p, idx) =>
          idx === draggingVertex.index ? rawPt : p,
        );
        onUpdateMeasurementPoints(m.id, nextPts);
      }
      return;
    }

    if (dragBoxStart) {
      setDragBoxEnd(rawPt);
    }
  };

  const handlePointerUp = () => {
    if (isPanning) {
      setIsPanning(false);
      panStartRef.current = null;
    }
    if (draggingVertex) {
      setDraggingVertex(null);
    }
    if (dragBoxStart && dragBoxEnd) {
      const rect: Rect2D = {
        x: Math.min(dragBoxStart.x, dragBoxEnd.x),
        y: Math.min(dragBoxStart.y, dragBoxEnd.y),
        width: Math.abs(dragBoxEnd.x - dragBoxStart.x),
        height: Math.abs(dragBoxEnd.y - dragBoxStart.y),
      };
      setDragBoxStart(null);
      setDragBoxEnd(null);

      if (rect.width < 6 && rect.height < 6) {
        // Treat tiny click as 20x20 box around click for example picker
        if (
          activeTool === 'pick-referring' ||
          activeTool === 'pick-referent-sheet' ||
          activeTool === 'pick-referent-detail'
        ) {
          const clickRect = { x: rect.x - 10, y: rect.y - 10, width: 20, height: 20 };
          const picked = extractTextInRect(textItems, clickRect);
          if (picked.text) {
            onPickExampleText(activeTool, picked.text, picked.boundingRect);
          }
        }
        return;
      }

      if (activeTool === 'scale-zone') {
        setScaleZonePrompt({
          rect,
          scaleId: 'imp-1-2',
          name: `Detail Zone ${scaleZones.length + 1}`,
        });
      } else if (
        activeTool === 'pick-referring' ||
        activeTool === 'pick-referent-sheet' ||
        activeTool === 'pick-referent-detail'
      ) {
        const picked = extractTextInRect(textItems, rect);
        if (picked.text) {
          onPickExampleText(activeTool, picked.text, picked.boundingRect);
        }
      }
    }
  };

  const handleDoubleClick = () => {
    if (
      activeTool === 'measure-length' ||
      activeTool === 'measure-area' ||
      activeTool === 'region'
    ) {
      commitDraft(draftPoints);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 1.12 : 0.89;
      const nextZoom = Math.min(Math.max(zoom * delta, 0.25), 4.0);
      const el = viewportRef.current;
      if (el) {
        const rect = el.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        const ratio = nextZoom / zoom;
        setPan({
          x: mx - (mx - pan.x) * ratio,
          y: my - (my - pan.y) * ratio,
        });
      }
      setZoom(nextZoom);
    }
  };

  const pageScaleZones = useMemo(
    () => scaleZones.filter((z) => z.pageId === page?.id),
    [scaleZones, page?.id],
  );
  const pageRegions = useMemo(
    () => regions.filter((r) => r.pageId === page?.id),
    [regions, page?.id],
  );
  const pageMeasurements = useMemo(
    () => measurements.filter((m) => m.pageId === page?.id),
    [measurements, page?.id],
  );
  const pageSections = useMemo(
    () => sectionAttachments.filter((s) => s.floorPlanPageId === page?.id),
    [sectionAttachments, page?.id],
  );
  const pageCallouts = useMemo(
    () => calloutLinks.filter((c) => c.sourcePageId === page?.id),
    [calloutLinks, page?.id],
  );

  // Live preview metric while drawing
  const liveDraftLabel = useMemo(() => {
    if (draftPoints.length === 0 || !cursorPt || !page) return null;
    const pts = [...draftPoints, cursorPt];
    const scale = resolveScaleForPoints(page, scaleZones, pts);
    if (activeTool === 'measure-length' || activeTool === 'calibrate' || activeTool === 'section-cut') {
      const lenFt = computePolylineLengthPt(pts) * scale.feetPerPt;
      return `${formatFeetInches(lenFt)} (${lenFt.toFixed(2)} LF)`;
    }
    if (activeTool === 'measure-area' && pts.length >= 3) {
      const areaSqFt = computePolygonAreaPtSq(pts) * scale.feetPerPt * scale.feetPerPt;
      return formatArea(areaSqFt, scale.system);
    }
    return null;
  }, [draftPoints, cursorPt, page, scaleZones, activeTool]);

  const pickerBanner =
    activeTool === 'pick-referring'
      ? 'Click or drag a box around a referring callout label on this page (e.g. 6/A1.0.2)'
      : activeTool === 'pick-referent-sheet'
        ? 'Click or drag a box around the target Sheet Number in the title block (e.g. A1.0.2)'
        : activeTool === 'pick-referent-detail'
          ? 'Click or drag a box around a target Section/Detail header (e.g. SECTION 6)'
          : activeTool === 'calibrate'
            ? 'Click two points across a known dimension on the drawing to calibrate scale'
            : activeTool === 'section-cut'
              ? 'Click start and end points on the floor plan to define a perpendicular section cut'
              : null;

  return (
    <div className="flex flex-col flex-1 min-w-0 h-full bg-slate-100">
      {/* Compact Workspace Drafting Toolbar */}
      <div className="flex items-center justify-between gap-3 px-4 py-2 bg-white border-b border-slate-200 overflow-x-auto">
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onOpenPdfFile}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-md hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5 text-slate-500" />
            Open PDF
          </button>
          <button
            type="button"
            onClick={onJoinPdfFile}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-md hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
          >
            <FolderPlus className="w-3.5 h-3.5 text-slate-500" />
            Join PDF
          </button>
          <button
            type="button"
            onClick={onResetSample}
            title="Restore built-in architectural blueprint sample"
            className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-slate-500 hover:text-slate-800 rounded-md hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Sample
          </button>

          <div className="h-5 w-px bg-slate-200 mx-1" />

          {/* Drawing Tools */}
          {[
            { id: 'select' as DrawingTool, label: 'Select', icon: MousePointer },
            { id: 'pan' as DrawingTool, label: 'Pan', icon: Hand },
            { id: 'measure-length' as DrawingTool, label: 'Length', icon: Ruler },
            { id: 'measure-area' as DrawingTool, label: 'Area', icon: PenTool },
            { id: 'scale-zone' as DrawingTool, label: 'Scale Zone', icon: Square },
            { id: 'calibrate' as DrawingTool, label: 'Calibrate', icon: Crosshair },
            { id: 'region' as DrawingTool, label: 'Region', icon: Layers },
            { id: 'section-cut' as DrawingTool, label: 'Section Cut', icon: Scissors },
          ].map((t) => {
            const Icon = t.icon;
            const active = activeTool === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => onToolChange(t.id)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Right side: Active Sheet, Default Scale, Zoom */}
        <div className="flex items-center gap-2 shrink-0">
          {page && (
            <>
              <select
                aria-label="Active sheet"
                value={page.id}
                onChange={(e) => onPageChange(e.target.value)}
                className="px-2.5 py-1.5 text-xs font-medium text-slate-800 bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500/30"
              >
                {allPages.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label ? `${p.label} — ${p.title}` : `Page ${p.pageNumber}`}
                  </option>
                ))}
              </select>

              <select
                aria-label="Page architectural scale"
                value={page.defaultScaleId}
                onChange={(e) => onUpdatePageScale(page.id, e.target.value)}
                className="px-2 py-1.5 text-xs font-mono tabular-nums text-slate-700 bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500/30"
              >
                {SCALE_PRESETS.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </>
          )}

          <div className="flex items-center border border-slate-200 rounded-md bg-slate-50">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.25, Number((z - 0.15).toFixed(2))))}
              aria-label="Zoom out"
              className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-l-md"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="px-2 text-xs font-mono tabular-nums text-slate-700 min-w-[46px] text-center">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(4.0, Number((z + 0.15).toFixed(2))))}
              aria-label="Zoom in"
              className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleFitToViewport}
              title="Fit page to screen"
              className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 border-l border-slate-200 rounded-r-md"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Sub-strip for active drawing context / picker guidance */}
      <div className="flex items-center justify-between px-4 py-1.5 bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
        <div className="flex items-center gap-3 min-w-0">
          {pickerBanner ? (
            <span className="font-medium text-blue-700 truncate">{pickerBanner}</span>
          ) : activeTool === 'measure-length' || activeTool === 'measure-area' ? (
            <span className="truncate">
              Active Process:{' '}
              <strong className="font-semibold text-slate-900">
                {activeProcess?.name ?? 'None selected'}
              </strong>
              <span className="mx-1.5 text-slate-400">·</span>
              <span>Click vertices to measure · Hold Shift for ortho · Double-click or Enter to finish</span>
            </span>
          ) : (
            <span className="truncate">
              {page ? `${page.label} · ${page.title}` : 'No PDF loaded'}
              <span className="mx-1.5 text-slate-400">·</span>
              <span className="font-mono tabular-nums">
                {pageMeasurements.length} markups · {pageScaleZones.length} scale zones · {pageCallouts.length} links
              </span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {draftPoints.length >= 2 && (
            <button
              type="button"
              onClick={() => commitDraft(draftPoints)}
              className="px-2.5 py-0.5 text-xs font-medium text-white bg-blue-600 rounded hover:bg-blue-700"
            >
              Finish ({draftPoints.length} pts)
            </button>
          )}
          {jumpBackTarget && (
            <button
              type="button"
              onClick={onJumpBack}
              className="inline-flex items-center gap-1 px-2.5 py-0.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded hover:bg-blue-100"
            >
              <ArrowLeft className="w-3 h-3" />
              Back to {jumpBackTarget.label}
            </button>
          )}
        </div>
      </div>

      {/* Main Drafting Canvas Area */}
      <div
        ref={viewportRef}
        data-canvas-bg="true"
        data-context-canvas="true"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onDoubleClick={handleDoubleClick}
        onWheel={handleWheel}
        className={`relative flex-1 overflow-hidden drafting-backdrop select-none ${
          activeTool === 'pan' || isPanning
            ? 'cursor-grab active:cursor-grabbing'
            : activeTool === 'select'
              ? 'cursor-default'
              : 'cursor-crosshair'
        }`}
      >
        {page ? (
          <div
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px)`,
              width: pageWidth * zoom,
              height: pageHeight * zoom,
            }}
            className="relative bg-white shadow-sm ring-1 ring-slate-300/80 origin-top-left"
          >
            {/* PDF Raster Layer */}
            <canvas
              ref={pdfCanvasRef}
              style={{ width: pageWidth * zoom, height: pageHeight * zoom }}
              className="block pointer-events-none"
            />

            {/* Vector Overlay Layer (PDF Point Coordinate Space) */}
            <svg
              viewBox={`0 0 ${pageWidth} ${pageHeight}`}
              className="absolute inset-0 w-full h-full overflow-visible"
            >
              {/* 1. Scale Zones */}
              {pageScaleZones.map((sz) => (
                <g key={sz.id}>
                  <rect
                    x={sz.rect.x}
                    y={sz.rect.y}
                    width={sz.rect.width}
                    height={sz.rect.height}
                    fill="rgba(71, 85, 105, 0.04)"
                    stroke="#64748B"
                    strokeWidth={1.2 / zoom}
                    strokeDasharray={`${5 / zoom} ${3 / zoom}`}
                  />
                  <text
                    x={sz.rect.x + 4 / zoom}
                    y={sz.rect.y - 4 / zoom}
                    fontSize={9 / zoom}
                    fontFamily="IBM Plex Mono, monospace"
                    fill="#475569"
                    fontWeight="600"
                  >
                    {sz.name} ({SCALE_PRESETS.find((p) => p.id === sz.scaleId)?.label ?? 'Custom'})
                  </text>
                </g>
              ))}

              {/* 2. Regions */}
              {pageRegions.map((reg) => {
                if (reg.points.length < 3) return null;
                const ptsStr = reg.points.map((p) => `${p.x},${p.y}`).join(' ');
                return (
                  <g key={reg.id} className="pointer-events-none">
                    <polygon
                      points={ptsStr}
                      fill={reg.color}
                      fillOpacity={0.07}
                      stroke={reg.color}
                      strokeWidth={1.5 / zoom}
                      strokeDasharray={`${6 / zoom} ${4 / zoom}`}
                    />
                    <text
                      x={reg.points[0].x + 6 / zoom}
                      y={reg.points[0].y + 13 / zoom}
                      fontSize={9.5 / zoom}
                      fontWeight="700"
                      fill={reg.color}
                    >
                      REGION: {reg.name}
                    </text>
                  </g>
                );
              })}

              {/* 3. Focus Highlight Box (from Callout Jump) */}
              {focusRect && (
                <rect
                  x={focusRect.x}
                  y={focusRect.y}
                  width={focusRect.width}
                  height={focusRect.height}
                  fill="rgba(37, 99, 235, 0.08)"
                  stroke="#2563EB"
                  strokeWidth={2.5 / zoom}
                  strokeDasharray={`${6 / zoom} ${4 / zoom}`}
                />
              )}

              {/* 4. Auto-linked Callout Hotspots */}
              {pageCallouts.map((link) => (
                <g
                  key={link.id}
                  data-context-callout-id={link.id}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (activeTool === 'select' || activeTool === 'pan') {
                      onJumpToCallout(link);
                    }
                  }}
                  className="cursor-pointer group"
                >
                  <rect
                    x={link.sourceRect.x - 4}
                    y={link.sourceRect.y - 3}
                    width={link.sourceRect.width + 8}
                    height={link.sourceRect.height + 6}
                    rx={3}
                    fill="rgba(37, 99, 235, 0.12)"
                    stroke="#2563EB"
                    strokeWidth={1.2 / zoom}
                    className="group-hover:fill-blue-500/25 transition-colors"
                  />
                  <title>
                    Jump to {link.detailId} / {link.sheetId}
                  </title>
                </g>
              ))}

              {/* 5. Perpendicular Section Cut Lines */}
              {pageSections.map((sec) => {
                const mx = (sec.cutLineStart.x + sec.cutLineEnd.x) / 2;
                const my = (sec.cutLineStart.y + sec.cutLineEnd.y) / 2;
                return (
                  <g key={sec.id}>
                    <line
                      x1={sec.cutLineStart.x}
                      y1={sec.cutLineStart.y}
                      x2={sec.cutLineEnd.x}
                      y2={sec.cutLineEnd.y}
                      stroke="#7C3AED"
                      strokeWidth={2.2 / zoom}
                      strokeDasharray={`${8 / zoom} ${4 / zoom}`}
                    />
                    <circle
                      cx={sec.cutLineStart.x}
                      cy={sec.cutLineStart.y}
                      r={4 / zoom}
                      fill="#7C3AED"
                    />
                    <circle
                      cx={sec.cutLineEnd.x}
                      cy={sec.cutLineEnd.y}
                      r={4 / zoom}
                      fill="#7C3AED"
                    />
                    <text
                      x={mx + 6 / zoom}
                      y={my - 6 / zoom}
                      fontSize={8.5 / zoom}
                      fontWeight="600"
                      fill="#6D28D9"
                    >
                      3D SEC: {sec.label}
                    </text>
                  </g>
                );
              })}

              {/* 6. Measurements */}
              {pageMeasurements.map((m) => {
                const proc = processes.find((p) => p.id === m.processId);
                if (proc && !proc.visible) return null;
                const color = proc?.color ?? '#2563EB';
                const isSelected = m.id === selectedMeasurementId;
                const derived = computeMeasurementDerived(m, page, scaleZones);
                const ptsStr = m.points.map((p) => `${p.x},${p.y}`).join(' ');
                const labelAnchor = m.points[0] ?? { x: 0, y: 0 };
                const labelText =
                  m.type === 'length'
                    ? `${derived.lengthFt.toFixed(1)} LF${
                        derived.wallAreaSqFt > 0
                          ? ` · ${derived.wallAreaSqFt.toFixed(0)} SF wall`
                          : ''
                      }`
                    : `${derived.areaSqFt.toFixed(1)} SF${
                        derived.tileCount > 0 ? ` · ${derived.tileCount} tiles` : ''
                      }`;

                return (
                  <g
                    key={m.id}
                    data-context-measurement-id={m.id}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (activeTool === 'select') {
                        onSelectMeasurement(m.id);
                      }
                    }}
                    className={activeTool === 'select' ? 'cursor-pointer' : ''}
                  >
                    {m.type === 'area' && m.points.length >= 3 ? (
                      <polygon
                        points={ptsStr}
                        fill={color}
                        fillOpacity={isSelected ? 0.32 : 0.18}
                        stroke={color}
                        strokeWidth={(isSelected ? 3 : 2) / zoom}
                      />
                    ) : (
                      <polyline
                        points={ptsStr}
                        fill="none"
                        stroke={color}
                        strokeWidth={(isSelected ? 3.5 : 2.2) / zoom}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    )}

                    {/* Label Tag */}
                    <g transform={`translate(${labelAnchor.x}, ${labelAnchor.y - 8 / zoom})`}>
                      <rect
                        x={0}
                        y={-12 / zoom}
                        width={(labelText.length * 5.8 + 10) / zoom}
                        height={14 / zoom}
                        rx={2 / zoom}
                        fill={isSelected ? '#0F172A' : '#FFFFFF'}
                        stroke={color}
                        strokeWidth={1 / zoom}
                      />
                      <text
                        x={5 / zoom}
                        y={-2.5 / zoom}
                        fontSize={8.5 / zoom}
                        fontFamily="IBM Plex Mono, monospace"
                        fontWeight="600"
                        fill={isSelected ? '#FFFFFF' : '#0F172A'}
                      >
                        {labelText}
                      </text>
                    </g>

                    {/* Draggable Vertex Handles when selected */}
                    {isSelected &&
                      m.points.map((pt, idx) => (
                        <circle
                          key={`${m.id}-v-${idx}`}
                          cx={pt.x}
                          cy={pt.y}
                          r={4.5 / zoom}
                          fill="#FFFFFF"
                          stroke={color}
                          strokeWidth={1.8 / zoom}
                          className="cursor-move"
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            setDraggingVertex({ measId: m.id, index: idx });
                          }}
                        />
                      ))}
                  </g>
                );
              })}

              {/* 7. Active Draft Polyline / Polygon / Line */}
              {draftPoints.length > 0 && (
                <g className="pointer-events-none">
                  <polyline
                    points={[...draftPoints, ...(cursorPt ? [cursorPt] : [])]
                      .map((p) => `${p.x},${p.y}`)
                      .join(' ')}
                    fill={
                      activeTool === 'measure-area' || activeTool === 'region'
                        ? 'rgba(37, 99, 235, 0.14)'
                        : 'none'
                    }
                    stroke={
                      activeTool === 'calibrate'
                        ? '#D97706'
                        : activeTool === 'section-cut'
                          ? '#7C3AED'
                          : activeProcess?.color ?? '#2563EB'
                    }
                    strokeWidth={2 / zoom}
                    strokeDasharray={`${4 / zoom} ${3 / zoom}`}
                  />
                  {draftPoints.map((pt, i) => (
                    <circle
                      key={`draft-${i}`}
                      cx={pt.x}
                      cy={pt.y}
                      r={3.5 / zoom}
                      fill="#FFFFFF"
                      stroke="#2563EB"
                      strokeWidth={1.5 / zoom}
                    />
                  ))}
                  {cursorPt && liveDraftLabel && (
                    <g transform={`translate(${cursorPt.x + 10 / zoom}, ${cursorPt.y - 10 / zoom})`}>
                      <rect
                        x={0}
                        y={-13 / zoom}
                        width={(liveDraftLabel.length * 6 + 12) / zoom}
                        height={16 / zoom}
                        rx={3 / zoom}
                        fill="#0F172A"
                      />
                      <text
                        x={6 / zoom}
                        y={-2 / zoom}
                        fontSize={9 / zoom}
                        fontFamily="IBM Plex Mono, monospace"
                        fill="#FFFFFF"
                      >
                        {liveDraftLabel}
                      </text>
                    </g>
                  )}
                </g>
              )}

              {/* 8. Drag Box Preview (Scale Zone or Callout Text Picker) */}
              {dragBoxStart && dragBoxEnd && (
                <rect
                  x={Math.min(dragBoxStart.x, dragBoxEnd.x)}
                  y={Math.min(dragBoxStart.y, dragBoxEnd.y)}
                  width={Math.abs(dragBoxEnd.x - dragBoxStart.x)}
                  height={Math.abs(dragBoxEnd.y - dragBoxStart.y)}
                  fill="rgba(37, 99, 235, 0.12)"
                  stroke="#2563EB"
                  strokeWidth={1.5 / zoom}
                  strokeDasharray={`${4 / zoom} ${2 / zoom}`}
                />
              )}
            </svg>
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center h-full text-slate-500 gap-3">
            <Plus className="w-8 h-8 text-slate-400" />
            <p className="text-sm font-medium">Open a PDF blueprint to begin drafting</p>
          </div>
        )}

        {/* Calibration Modal Prompt */}
        {calibrationPrompt && (
          <div className="absolute top-4 left-1/2 -translate-x-1/2 z-20 w-80 bg-white border border-slate-200 rounded-lg shadow-lg p-4">
            <h4 className="text-sm font-semibold text-slate-900">Calibrate Known Distance</h4>
            <p className="text-xs text-slate-500 mt-1">
              Enter the real-world length of the line you just drew (e.g. 12&apos;-6&quot; or 24.5).
            </p>
            <input
              type="text"
              autoFocus
              value={calibrationPrompt.input}
              onChange={(e) =>
                setCalibrationPrompt({ ...calibrationPrompt, input: e.target.value })
              }
              className="mt-3 w-full px-3 py-1.5 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <div className="flex justify-end gap-2 mt-3">
              <button
                type="button"
                onClick={() => setCalibrationPrompt(null)}
                className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-md"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const val = calibrationPrompt.input.trim();
                  const ftIn = val.match(/^(\d+(?:\.\d+)?)\s*'\s*[- ]?\s*(\d+(?:\.\d+)?)\s*"?$/);
                  const ft = ftIn
                    ? parseFloat(ftIn[1]) + parseFloat(ftIn[2]) / 12
                    : parseFloat(val.replace(/['"]/g, ''));
                  if (Number.isFinite(ft) && ft > 0) {
                    onCalibrateScale(calibrationPrompt.distPt, ft);
                    setCalibrationPrompt(null);
                  }
                }}
                className="px-3 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md"
              >
                Apply Scale
              </button>
            </div>
          </div>
        )}

        {/* Scale Zone Modal Prompt */}
        {scaleZonePrompt && (
          <div className="absolute top-4 left-1/2 -translate-x-1/2 z-20 w-84 bg-white border border-slate-200 rounded-lg shadow-lg p-4">
            <h4 className="text-sm font-semibold text-slate-900">Assign Area Scale Zone</h4>
            <p className="text-xs text-slate-500 mt-1">
              Measurements inside this boundary will automatically use this architectural scale.
            </p>
            <div className="space-y-2.5 mt-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Zone Label</label>
                <input
                  type="text"
                  value={scaleZonePrompt.name}
                  onChange={(e) =>
                    setScaleZonePrompt({ ...scaleZonePrompt, name: e.target.value })
                  }
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Scale</label>
                <select
                  value={scaleZonePrompt.scaleId}
                  onChange={(e) =>
                    setScaleZonePrompt({ ...scaleZonePrompt, scaleId: e.target.value })
                  }
                  className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
                >
                  {SCALE_PRESETS.filter((s) => s.id !== 'custom').map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2 mt-3">
              <button
                type="button"
                onClick={() => setScaleZonePrompt(null)}
                className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-md"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onAddScaleZone(
                    scaleZonePrompt.rect,
                    scaleZonePrompt.scaleId,
                    scaleZonePrompt.name.trim() || 'Detail Scale Zone',
                  );
                  setScaleZonePrompt(null);
                  onToolChange('select');
                }}
                className="px-3 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md"
              >
                Create Zone
              </button>
            </div>
          </div>
        )}

        {/* Region Name Prompt */}
        {regionPrompt && (
          <div className="absolute top-4 left-1/2 -translate-x-1/2 z-20 w-80 bg-white border border-slate-200 rounded-lg shadow-lg p-4">
            <h4 className="text-sm font-semibold text-slate-900">Create Takeoff Region</h4>
            <p className="text-xs text-slate-500 mt-1">
              Measurements falling inside this boundary will be grouped under this region.
            </p>
            <input
              type="text"
              autoFocus
              value={regionPrompt.name}
              onChange={(e) => setRegionPrompt({ ...regionPrompt, name: e.target.value })}
              className="mt-3 w-full px-3 py-1.5 text-sm border border-slate-300 rounded-md"
            />
            <div className="flex justify-end gap-2 mt-3">
              <button
                type="button"
                onClick={() => setRegionPrompt(null)}
                className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-md"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onAddRegion(regionPrompt.name.trim() || 'Region', regionPrompt.points);
                  setRegionPrompt(null);
                  onToolChange('select');
                }}
                className="px-3 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md"
              >
                Save Region
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
