import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import {
  Box,
  Crosshair,
  Download,
  ExternalLink,
  Eye,
  FolderPlus,
  Hand,
  Layers,
  Link2,
  Maximize2,
  MousePointer,
  PenTool,
  Ruler,
  Scissors,
  Search,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  CalloutFormatConfig,
  CalloutLink,
  DrawingTool,
  Measurement,
  PageInfo,
  PageSplitSet,
  Point2D,
  ProjectMetadata,
  Rect2D,
  SectionAttachment,
  TextItemBox,
  WorkspaceTab,
} from './types/project';
import {
  exportAnnotatedPdf,
  extractPdfPages,
  joinPdfDocuments,
  loadPdfMetadataAndText,
  tryExtractEmbeddedProject,
} from './utils/pdfService';
import { generateSampleArchitecturalPdf } from './utils/sampleBlueprint';
import {
  getCentroid,
  parsePageRangeExpression,
  pointInPolygon,
} from './utils/scales';
import {
  inferReferentDetailTemplate,
  inferReferentSheetRegex,
  inferReferringPatternFromExample,
  scanAndBuildCalloutLinks,
} from './utils/calloutEngine';
import { SearchResultItem } from './utils/searchEngine';
import { LeftSidebar, SidebarTab } from './components/LeftSidebar';
import { PdfCanvasWorkspace } from './components/PdfCanvasWorkspace';
import { PagesSplitView } from './components/PagesSplitView';
import { Isometric3DView } from './components/Isometric3DView';
import { CalloutLinkerView } from './components/CalloutLinkerView';
import { GlobalSearchBar } from './components/GlobalSearchBar';
import { ContextMenu, ContextMenuSection } from './components/ContextMenu';

function triggerDownload(bytes: Uint8Array, filename: string) {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('drafting');
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [project, setProject] = useState<ProjectMetadata | null>(null);
  const [textByPageId, setTextByPageId] = useState<Record<string, TextItemBox[]>>({});

  const [activePageId, setActivePageId] = useState<string>('');
  const [activeTool, setActiveTool] = useState<DrawingTool>('select');
  const [activeProcessId, setActiveProcessId] = useState<string>('');
  const [selectedMeasurementId, setSelectedMeasurementId] = useState<string | null>(null);

  // Navigation & jump-to-section state
  const [focusRect, setFocusRect] = useState<Rect2D | null>(null);
  const [jumpBackTarget, setJumpBackTarget] = useState<{
    pageId: string;
    label: string;
  } | null>(null);

  // Section cut attachment prompt after drawing a cut line on floor plan
  const [pendingSectionCut, setPendingSectionCut] = useState<{
    floorPlanPageId: string;
    start: Point2D;
    end: Point2D;
    sectionPageId: string;
    label: string;
    scaleId: string;
  } | null>(null);

  // Export modal
  const [showExportModal, setShowExportModal] = useState(false);
  const [includeScheduleSheet, setIncludeScheduleSheet] = useState(true);
  const [isExporting, setIsExporting] = useState(false);

  // Everpresent search + Right-click context menu state
  const [searchOpenSignal, setSearchOpenSignal] = useState(0);
  const [searchInitialQuery, setSearchInitialQuery] = useState<string | undefined>(undefined);
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>('processes');
  const [fitSignal, setFitSignal] = useState(0);
  const [finishDraftSignal, setFinishDraftSignal] = useState(0);
  const [cancelDraftSignal, setCancelDraftSignal] = useState(0);
  const [draftPointCount, setDraftPointCount] = useState(0);
  const [contextMenuState, setContextMenuState] = useState<{
    x: number;
    y: number;
    measurementId: string | null;
    processId: string | null;
    calloutId: string | null;
    inCanvas: boolean;
    selectedText: string;
  } | null>(null);

  // Quiet transient notification banner
  const [notice, setNotice] = useState<string | null>(null);
  const showNotice = useCallback((msg: string) => {
    setNotice(msg);
    window.setTimeout(() => {
      setNotice((prev) => (prev === msg ? null : prev));
    }, 3500);
  }, []);

  const openFileInputRef = useRef<HTMLInputElement>(null);
  const joinFileInputRef = useRef<HTMLInputElement>(null);

  const loadDocumentState = useCallback(
    async (
      bytes: Uint8Array,
      presetProject?: ProjectMetadata,
      fileNameFallback = 'Blueprint.pdf',
    ) => {
      const { doc, pages: loadedPages } = await loadPdfMetadataAndText(bytes);

      let nextProject = presetProject ?? (await tryExtractEmbeddedProject(bytes));

      if (!nextProject) {
        const pageInfos: PageInfo[] = loadedPages.map((lp, idx) => ({
          id: `page-${idx + 1}-${Date.now()}`,
          pageNumber: lp.pageNumber,
          widthPt: lp.widthPt,
          heightPt: lp.heightPt,
          label: `A1.0.${lp.pageNumber}`,
          title: `Sheet ${lp.pageNumber}`,
          role: idx === 0 ? 'floorplan' : 'section',
          defaultScaleId: 'imp-1-4',
        }));

        nextProject = {
          version: 1,
          documentName: fileNameFallback,
          pages: pageInfos,
          scaleZones: [],
          categories: [
            { id: 'cat-framing', name: 'Framing & Drywall', color: '#2563EB' },
            { id: 'cat-ceilings', name: 'Acoustical Ceilings', color: '#0891B2' },
            { id: 'cat-tile', name: 'Tile & Waterproofing', color: '#0D9488' },
          ],
          processes: [
            {
              id: 'proc-wall',
              name: 'Interior Partition Wall',
              categoryId: 'cat-framing',
              color: '#2563EB',
              defaultMode: 'length',
              specTemplate: 'wall',
              defaultSpecs: { wallHeightFt: 10 },
              visible: true,
            },
            {
              id: 'proc-act',
              name: 'Acoustic Ceiling Tile',
              categoryId: 'cat-ceilings',
              color: '#0891B2',
              defaultMode: 'area',
              specTemplate: 'ceiling',
              defaultSpecs: { tileWidthIn: 24, tileHeightIn: 48, ceilingElevationFt: 9 },
              visible: true,
            },
          ],
          regions: [],
          measurements: [],
          sectionAttachments: [],
          calloutConfig: {
            referringExampleText: '6/A1.0.2',
            referringRegex: '([A-Za-z0-9]+)\\/([A-Za-z]\\d+(?:\\.\\d+)*)',
            detailGroupIndex: 1,
            sheetGroupIndex: 2,
            referentSheetExampleText: 'A1.0.2',
            referentSheetRegex: '\\b([A-Za-z]\\d+(?:\\.\\d+)*)\\b',
            referentDetailExampleText: 'SECTION 6',
            referentDetailTemplate: '(?:SECTION|DETAIL)?\\s*{DETAIL}\\b',
          },
          calloutLinks: [],
          splitSets: [
            {
              id: 'set-all',
              name: 'Full Set',
              pageRangeExpr: pageInfos.length > 1 ? `1-${pageInfos.length}` : '1',
            },
          ],
        };
      }

      // Map extracted text items to project page IDs
      const textMap: Record<string, TextItemBox[]> = {};
      nextProject.pages.forEach((pg, idx) => {
        if (loadedPages[idx]) {
          textMap[pg.id] = loadedPages[idx].textItems;
          pg.widthPt = loadedPages[idx].widthPt;
          pg.heightPt = loadedPages[idx].heightPt;
          pg.pageNumber = loadedPages[idx].pageNumber;
        }
      });

      // Run initial callout scan if none exist yet
      if (nextProject.calloutLinks.length === 0) {
        nextProject = {
          ...nextProject,
          calloutLinks: scanAndBuildCalloutLinks(
            nextProject.pages,
            textMap,
            nextProject.calloutConfig,
          ),
        };
      }

      setPdfBytes(bytes);
      setPdfDoc(doc);
      setTextByPageId(textMap);
      setProject(nextProject);
      setActivePageId(nextProject.pages[0]?.id ?? '');
      setActiveProcessId(nextProject.processes[0]?.id ?? '');
      setSelectedMeasurementId(null);
      setFocusRect(null);
      setJumpBackTarget(null);
    },
    [],
  );

  const loadSampleBlueprint = useCallback(async () => {
    const { bytes, initialProject } = await generateSampleArchitecturalPdf();
    await loadDocumentState(bytes, initialProject, initialProject.documentName);
  }, [loadDocumentState]);

  useEffect(() => {
    loadSampleBlueprint();
  }, [loadSampleBlueprint]);

  const activePage = useMemo(
    () => project?.pages.find((p) => p.id === activePageId) ?? project?.pages[0],
    [project, activePageId],
  );

  const activeProcess = useMemo(
    () =>
      project?.processes.find((p) => p.id === activeProcessId) ??
      project?.processes[0],
    [project, activeProcessId],
  );

  // File Handlers: Open & Join
  const handleOpenFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const buf = new Uint8Array(await file.arrayBuffer());
    await loadDocumentState(buf, undefined, file.name);
    showNotice(`Opened ${file.name}`);
  };

  const handleJoinFilesChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0 || !pdfBytes || !project) return;

    const newBuffers: Uint8Array[] = [];
    for (const f of files) {
      newBuffers.push(new Uint8Array(await f.arrayBuffer()));
    }

    const combinedBytes = await joinPdfDocuments([pdfBytes, ...newBuffers]);
    const { doc, pages: loadedPages } = await loadPdfMetadataAndText(combinedBytes);

    const existingCount = project.pages.length;
    const appendedPages: PageInfo[] = loadedPages.slice(existingCount).map((lp, i) => ({
      id: `page-${existingCount + i + 1}-${Date.now()}`,
      pageNumber: lp.pageNumber,
      widthPt: lp.widthPt,
      heightPt: lp.heightPt,
      label: `A1.0.${existingCount + i + 1}`,
      title: `Joined Sheet ${existingCount + i + 1}`,
      role: 'section',
      defaultScaleId: 'imp-1-4',
    }));

    const nextPages = [...project.pages, ...appendedPages];
    const textMap: Record<string, TextItemBox[]> = {};
    nextPages.forEach((pg, idx) => {
      if (loadedPages[idx]) {
        textMap[pg.id] = loadedPages[idx].textItems;
      }
    });

    setPdfBytes(combinedBytes);
    setPdfDoc(doc);
    setTextByPageId(textMap);
    setProject((prev) =>
      prev
        ? {
            ...prev,
            pages: nextPages,
            calloutLinks: scanAndBuildCalloutLinks(
              nextPages,
              textMap,
              prev.calloutConfig,
            ),
          }
        : prev,
    );
    showNotice(`Joined ${appendedPages.length} new page(s) into document`);
  };

  // Page Reorder / Delete / Split
  const handleMovePage = async (index: number, direction: -1 | 1) => {
    if (!pdfBytes || !project) return;
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= project.pages.length) return;

    const reordered = [...project.pages];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIdx, 0, moved);

    const zeroIndices = reordered.map((p) => p.pageNumber - 1);
    const nextBytes = await extractPdfPages(pdfBytes, zeroIndices);
    const updatedPages = reordered.map((p, i) => ({ ...p, pageNumber: i + 1 }));
    const { doc, pages: loadedPages } = await loadPdfMetadataAndText(nextBytes);
    const textMap: Record<string, TextItemBox[]> = {};
    updatedPages.forEach((pg, idx) => {
      if (loadedPages[idx]) textMap[pg.id] = loadedPages[idx].textItems;
    });

    setPdfBytes(nextBytes);
    setPdfDoc(doc);
    setTextByPageId(textMap);
    setProject((prev) => (prev ? { ...prev, pages: updatedPages } : prev));
  };

  const handleDeletePage = async (index: number) => {
    if (!pdfBytes || !project || project.pages.length <= 1) return;
    const removedPage = project.pages[index];
    const remaining = project.pages.filter((_, i) => i !== index);
    const zeroIndices = remaining.map((p) => p.pageNumber - 1);
    const nextBytes = await extractPdfPages(pdfBytes, zeroIndices);
    const updatedPages = remaining.map((p, i) => ({ ...p, pageNumber: i + 1 }));
    const { doc, pages: loadedPages } = await loadPdfMetadataAndText(nextBytes);
    const textMap: Record<string, TextItemBox[]> = {};
    updatedPages.forEach((pg, idx) => {
      if (loadedPages[idx]) textMap[pg.id] = loadedPages[idx].textItems;
    });

    setPdfBytes(nextBytes);
    setPdfDoc(doc);
    setTextByPageId(textMap);
    setProject((prev) =>
      prev
        ? {
            ...prev,
            pages: updatedPages,
            measurements: prev.measurements.filter((m) => m.pageId !== removedPage.id),
            scaleZones: prev.scaleZones.filter((z) => z.pageId !== removedPage.id),
            regions: prev.regions.filter((r) => r.pageId !== removedPage.id),
            sectionAttachments: prev.sectionAttachments.filter(
              (s) =>
                s.floorPlanPageId !== removedPage.id &&
                s.sectionPageId !== removedPage.id,
            ),
            calloutLinks: prev.calloutLinks.filter(
              (l) =>
                l.sourcePageId !== removedPage.id &&
                l.targetPageId !== removedPage.id,
            ),
          }
        : prev,
    );
    if (activePageId === removedPage.id) {
      setActivePageId(updatedPages[0]?.id ?? '');
    }
    showNotice(`Removed page ${removedPage.label || removedPage.pageNumber}`);
  };

  const handleDownloadSplitSet = async (set: PageSplitSet) => {
    if (!pdfBytes || !project) return;
    const indices = parsePageRangeExpression(set.pageRangeExpr, project.pages.length);
    if (indices.length === 0) return;
    const subsetBytes = await extractPdfPages(pdfBytes, indices);
    const safeName = set.name.replace(/[^a-z0-9_-]+/gi, '-').toLowerCase() || 'split-set';
    triggerDownload(subsetBytes, `${safeName}.pdf`);
    showNotice(`Exported "${set.name}" (${indices.length} pages)`);
  };

  // Measurement, Scale, Region & Process CRUD
  const handleAddMeasurement = (type: 'length' | 'area', points: Point2D[]) => {
    if (!project || !activePage) return;
    const proc = activeProcess ?? project.processes[0];
    if (!proc) return;

    // Auto-detect region if centroid falls inside a region polygon on this page
    const centroid = getCentroid(points);
    const matchingRegion = project.regions.find(
      (r) => r.pageId === activePage.id && pointInPolygon(centroid, r.points),
    );

    const newMeas: Measurement = {
      id: `meas-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      pageId: activePage.id,
      processId: proc.id,
      regionId: matchingRegion?.id ?? null,
      type,
      points,
      specs: { ...(proc.defaultSpecs ?? {}) },
      notes: '',
      createdAt: Date.now(),
    };

    setProject((prev) =>
      prev ? { ...prev, measurements: [...prev.measurements, newMeas] } : prev,
    );
    setSelectedMeasurementId(newMeas.id);
  };

  const handleCalibrateScale = (pixelDistPt: number, realFeet: number) => {
    if (!activePage || pixelDistPt <= 0 || realFeet <= 0) return;
    const feetPerPt = realFeet / pixelDistPt;
    setProject((prev) =>
      prev
        ? {
            ...prev,
            pages: prev.pages.map((p) =>
              p.id === activePage.id
                ? { ...p, defaultScaleId: 'custom', customFeetPerPt: feetPerPt }
                : p,
            ),
          }
        : prev,
    );
    setActiveTool('select');
    showNotice(`Calibrated ${activePage.label}: ${realFeet.toFixed(2)} ft reference applied`);
  };

  const handleAddRegion = (name: string, points: Point2D[]) => {
    if (!activePage || !project) return;
    const palette = ['#3B82F6', '#0D9488', '#D97706', '#7C3AED', '#DC2626'];
    const regId = `reg-${Date.now()}`;
    const newReg = {
      id: regId,
      pageId: activePage.id,
      name,
      color: palette[project.regions.length % palette.length],
      points,
    };

    // Auto-assign any existing measurements on this page inside this new region
    setProject((prev) => {
      if (!prev) return prev;
      const updatedMeas = prev.measurements.map((m) => {
        if (m.pageId !== activePage.id) return m;
        const c = getCentroid(m.points);
        if (pointInPolygon(c, points)) {
          return { ...m, regionId: regId };
        }
        return m;
      });
      return {
        ...prev,
        regions: [...prev.regions, newReg],
        measurements: updatedMeas,
      };
    });
    showNotice(`Created region "${name}"`);
  };

  // Callout Example Picker Handler
  const handlePickExampleText = (
    mode: 'pick-referring' | 'pick-referent-sheet' | 'pick-referent-detail',
    text: string,
  ) => {
    if (!project) return;
    let nextConfig: CalloutFormatConfig = { ...project.calloutConfig };

    if (mode === 'pick-referring') {
      const inferred = inferReferringPatternFromExample(text);
      nextConfig = {
        ...nextConfig,
        referringExampleText: text,
        referringRegex: inferred.regex,
        detailGroupIndex: inferred.detailGroupIndex,
        sheetGroupIndex: inferred.sheetGroupIndex,
      };
      showNotice(`Captured referring example: "${text}"`);
    } else if (mode === 'pick-referent-sheet') {
      nextConfig = {
        ...nextConfig,
        referentSheetExampleText: text,
        referentSheetRegex: inferReferentSheetRegex(text),
      };
      showNotice(`Captured target sheet example: "${text}"`);
    } else if (mode === 'pick-referent-detail') {
      nextConfig = {
        ...nextConfig,
        referentDetailExampleText: text,
        referentDetailTemplate: inferReferentDetailTemplate(text),
      };
      showNotice(`Captured target detail example: "${text}"`);
    }

    const updatedLinks = scanAndBuildCalloutLinks(
      project.pages,
      textByPageId,
      nextConfig,
    );
    setProject((prev) =>
      prev ? { ...prev, calloutConfig: nextConfig, calloutLinks: updatedLinks } : prev,
    );
    setActiveTool('select');
    setActiveTab('callouts');
  };

  // Jump to callout destination
  const handleJumpToCallout = (link: CalloutLink) => {
    if (activePage) {
      setJumpBackTarget({
        pageId: activePage.id,
        label: activePage.label || `Page ${activePage.pageNumber}`,
      });
    }
    setActivePageId(link.targetPageId);
    setFocusRect(link.targetRect);
    setActiveTab('drafting');
  };

  // Bluebeam-compatible PDF Export
  const handleExportAnnotatedPdf = async () => {
    if (!pdfBytes || !project) return;
    setIsExporting(true);
    try {
      const outBytes = await exportAnnotatedPdf(pdfBytes, project, {
        includeScheduleSheet,
      });
      const baseName = project.documentName.replace(/\.pdf$/i, '') || 'Blueprint';
      triggerDownload(outBytes, `${baseName}-takeoff-bluebeam.pdf`);
      setShowExportModal(false);
      showNotice('Exported Bluebeam-compatible PDF with markups, links, and metadata');
    } finally {
      setIsExporting(false);
    }
  };

  // Search Result Selection Handler
  const handleSelectSearchResult = useCallback(
    (item: SearchResultItem) => {
      if (item.kind === 'section-3d') {
        setActiveTab('isometric');
        return;
      }
      if (item.kind === 'process' && item.processId) {
        setActiveProcessId(item.processId);
        const proc = project?.processes.find((p) => p.id === item.processId);
        setSidebarTab('processes');
        setActiveTab('drafting');
        if (proc) {
          setActiveTool(
            proc.defaultMode === 'length' ? 'measure-length' : 'measure-area',
          );
        }
        return;
      }
      if (item.pageId) {
        setActivePageId(item.pageId);
      }
      if (item.measurementId) {
        setSelectedMeasurementId(item.measurementId);
        setSidebarTab('takeoff');
      }
      if (item.rect) {
        setFocusRect(item.rect);
      } else {
        setFocusRect(null);
      }
      setActiveTab('drafting');
    },
    [project],
  );

  // Open Search programmatically (from Right-Click Context Menu)
  const triggerSearch = useCallback((prefill?: string) => {
    setSearchInitialQuery(prefill);
    setSearchOpenSignal((n) => n + 1);
  }, []);

  // Global Right-Click Context Menu Builder (functions available in 2 places: visible UI + rclick menu)
  const handleGlobalContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    // Allow native spellcheck/copy-paste inside text inputs & textareas
    if (
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement
    ) {
      return;
    }

    e.preventDefault();
    const measEl = target.closest('[data-context-measurement-id]') as HTMLElement | null;
    const procEl = target.closest('[data-context-process-id]') as HTMLElement | null;
    const calloutEl = target.closest('[data-context-callout-id]') as HTMLElement | null;
    const canvasEl = target.closest('[data-context-canvas="true"]');
    const selectedText = window.getSelection()?.toString().trim() ?? '';

    const measurementId = measEl?.dataset.contextMeasurementId ?? null;
    if (measurementId) {
      setSelectedMeasurementId(measurementId);
    }

    setContextMenuState({
      x: e.clientX,
      y: e.clientY,
      measurementId,
      processId: procEl?.dataset.contextProcessId ?? null,
      calloutId: calloutEl?.dataset.contextCalloutId ?? null,
      inCanvas: Boolean(canvasEl),
      selectedText,
    });
  };

  const contextMenuSections = useMemo((): ContextMenuSection[] => {
    if (!contextMenuState || !project) return [];
    const sections: ContextMenuSection[] = [];

    // 1. Everpresent Search Section (always at the top of rclick menu)
    const searchItems = [
      {
        id: 'ctx-search-all',
        label: 'Search PDF, Takeoff & Notes...',
        shortcut: 'Ctrl+F',
        icon: Search,
        onSelect: () => triggerSearch(undefined),
      },
    ];
    if (contextMenuState.selectedText) {
      const snippet = contextMenuState.selectedText.slice(0, 24);
      searchItems.push({
        id: 'ctx-search-selection',
        label: `Search for "${snippet}"`,
        shortcut: '',
        icon: Search,
        onSelect: () => triggerSearch(contextMenuState.selectedText),
      });
    }
    sections.push({ items: searchItems });

    // 2. Contextual Target Actions (Measurement / Callout / Process)
    if (contextMenuState.measurementId) {
      const m = project.measurements.find((x) => x.id === contextMenuState.measurementId);
      const proc = project.processes.find((p) => p.id === m?.processId);
      if (m) {
        sections.push({
          title: `Measurement · ${proc?.name ?? 'Item'}`,
          items: [
            {
              id: 'ctx-meas-specs',
              label: 'Edit Specs & Notes',
              icon: Ruler,
              onSelect: () => {
                setActivePageId(m.pageId);
                setSelectedMeasurementId(m.id);
                setSidebarTab('takeoff');
                setActiveTab('drafting');
              },
            },
            {
              id: 'ctx-meas-focus',
              label: 'Zoom to Measurement',
              icon: Maximize2,
              onSelect: () => {
                setActivePageId(m.pageId);
                const xs = m.points.map((p) => p.x);
                const ys = m.points.map((p) => p.y);
                setFocusRect({
                  x: Math.min(...xs) - 30,
                  y: Math.min(...ys) - 30,
                  width: Math.max(80, Math.max(...xs) - Math.min(...xs) + 60),
                  height: Math.max(80, Math.max(...ys) - Math.min(...ys) + 60),
                });
                setActiveTab('drafting');
              },
            },
            {
              id: 'ctx-meas-delete',
              label: 'Delete Measurement',
              icon: Trash2,
              danger: true,
              onSelect: () => {
                setProject((prev) =>
                  prev
                    ? {
                        ...prev,
                        measurements: prev.measurements.filter((x) => x.id !== m.id),
                      }
                    : prev,
                );
                if (selectedMeasurementId === m.id) setSelectedMeasurementId(null);
              },
            },
          ],
        });
      }
    }

    if (contextMenuState.calloutId) {
      const link = project.calloutLinks.find((l) => l.id === contextMenuState.calloutId);
      if (link) {
        sections.push({
          title: `Callout · ${link.sourceText}`,
          items: [
            {
              id: 'ctx-callout-jump',
              label: `Jump to ${link.detailId}/${link.sheetId}`,
              icon: ExternalLink,
              onSelect: () => handleJumpToCallout(link),
            },
            {
              id: 'ctx-callout-search',
              label: `Search for "${link.sourceText}"`,
              icon: Search,
              onSelect: () => triggerSearch(link.sourceText),
            },
          ],
        });
      }
    }

    if (contextMenuState.processId) {
      const proc = project.processes.find((p) => p.id === contextMenuState.processId);
      if (proc) {
        sections.push({
          title: `Process · ${proc.name}`,
          items: [
            {
              id: 'ctx-proc-use',
              label: 'Measure with This Process',
              icon: proc.defaultMode === 'length' ? Ruler : PenTool,
              onSelect: () => {
                setActiveProcessId(proc.id);
                setActiveTool(
                  proc.defaultMode === 'length' ? 'measure-length' : 'measure-area',
                );
              },
            },
            {
              id: 'ctx-proc-vis',
              label: proc.visible ? 'Hide Process on Plan & 3D' : 'Show Process on Plan & 3D',
              icon: Eye,
              onSelect: () => {
                setProject((prev) =>
                  prev
                    ? {
                        ...prev,
                        processes: prev.processes.map((p) =>
                          p.id === proc.id ? { ...p, visible: !p.visible } : p,
                        ),
                      }
                    : prev,
                );
              },
            },
          ],
        });
      }
    }

    // 3. Drafting Tools (available in Toolbar AND Right-Click Menu)
    if (activeTab === 'drafting') {
      if (draftPointCount >= 2) {
        sections.push({
          title: 'Active Drawing',
          items: [
            {
              id: 'ctx-finish-draft',
              label: `Finish Measurement (${draftPointCount} pts)`,
              shortcut: 'Enter',
              icon: PenTool,
              onSelect: () => setFinishDraftSignal((n) => n + 1),
            },
            {
              id: 'ctx-cancel-draft',
              label: 'Cancel Drawing',
              shortcut: 'Esc',
              icon: Trash2,
              onSelect: () => setCancelDraftSignal((n) => n + 1),
            },
          ],
        });
      }

      sections.push({
        title: 'Drafting Tools',
        items: [
          {
            id: 'ctx-tool-select',
            label: 'Select / Inspect',
            icon: MousePointer,
            onSelect: () => setActiveTool('select'),
          },
          {
            id: 'ctx-tool-pan',
            label: 'Pan Canvas',
            icon: Hand,
            onSelect: () => setActiveTool('pan'),
          },
          {
            id: 'ctx-tool-len',
            label: 'Measure Length',
            icon: Ruler,
            onSelect: () => setActiveTool('measure-length'),
          },
          {
            id: 'ctx-tool-area',
            label: 'Measure Area',
            icon: PenTool,
            onSelect: () => setActiveTool('measure-area'),
          },
          {
            id: 'ctx-tool-sz',
            label: 'Assign Scale Zone',
            icon: Square,
            onSelect: () => setActiveTool('scale-zone'),
          },
          {
            id: 'ctx-tool-cal',
            label: 'Calibrate Scale',
            icon: Crosshair,
            onSelect: () => setActiveTool('calibrate'),
          },
          {
            id: 'ctx-tool-reg',
            label: 'Draw Region',
            icon: Layers,
            onSelect: () => setActiveTool('region'),
          },
          {
            id: 'ctx-tool-sec',
            label: 'Draw 3D Section Cut',
            icon: Scissors,
            onSelect: () => setActiveTool('section-cut'),
          },
          {
            id: 'ctx-fit-screen',
            label: 'Fit Page to Screen',
            icon: Maximize2,
            onSelect: () => setFitSignal((n) => n + 1),
          },
        ],
      });
    }

    // 4. Workspace Views & File Actions (2nd place alongside Top Bar / Toolbar)
    sections.push({
      title: 'Workspace & File',
      items: [
        {
          id: 'ctx-view-drafting',
          label: 'Switch to Drafting',
          icon: Ruler,
          onSelect: () => setActiveTab('drafting'),
        },
        {
          id: 'ctx-view-pages',
          label: 'Switch to Pages & Split',
          icon: Scissors,
          onSelect: () => setActiveTab('pages'),
        },
        {
          id: 'ctx-view-iso',
          label: 'Switch to Isometric 3D',
          icon: Box,
          onSelect: () => setActiveTab('isometric'),
        },
        {
          id: 'ctx-view-callouts',
          label: 'Switch to Callouts',
          icon: Link2,
          onSelect: () => setActiveTab('callouts'),
        },
        {
          id: 'ctx-open-pdf',
          label: 'Open PDF...',
          icon: Upload,
          onSelect: () => openFileInputRef.current?.click(),
        },
        {
          id: 'ctx-join-pdf',
          label: 'Join Another PDF...',
          icon: FolderPlus,
          onSelect: () => joinFileInputRef.current?.click(),
        },
        {
          id: 'ctx-export-pdf',
          label: 'Export Annotated PDF...',
          icon: Download,
          onSelect: () => setShowExportModal(true),
        },
      ],
    });

    return sections;
  }, [
    contextMenuState,
    project,
    activeTab,
    draftPointCount,
    selectedMeasurementId,
    triggerSearch,
  ]);

  return (
    <div
      onContextMenu={handleGlobalContextMenu}
      className="h-screen w-screen flex flex-col overflow-hidden bg-slate-50 text-slate-900"
    >
      {/* Hidden File Inputs */}
      <input
        ref={openFileInputRef}
        type="file"
        accept="application/pdf"
        onChange={handleOpenFileChange}
        className="hidden"
      />
      <input
        ref={joinFileInputRef}
        type="file"
        accept="application/pdf"
        multiple
        onChange={handleJoinFilesChange}
        className="hidden"
      />

      {/* Strict 3-Zone Top Bar Contract */}
      <header className="h-14 shrink-0 px-6 bg-white border-b border-slate-200 flex items-center justify-between gap-8">
        {/* Zone 1: Single text element wordmark */}
        <span className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
          PlanLine
        </span>

        {/* Zone 2: 4 clean single-line workspace tabs */}
        <nav className="flex items-center gap-6 text-sm font-medium">
          {(
            [
              { id: 'drafting', label: 'Drafting' },
              { id: 'pages', label: 'Pages & Split' },
              { id: 'isometric', label: 'Isometric 3D' },
              { id: 'callouts', label: 'Callouts' },
            ] as const
          ).map((navItem) => {
            const active = activeTab === navItem.id;
            return (
              <button
                key={navItem.id}
                type="button"
                onClick={() => setActiveTab(navItem.id)}
                className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                  active
                    ? 'text-blue-600 border-blue-600 font-semibold'
                    : 'text-slate-600 border-transparent hover:text-slate-900 hover:border-slate-300'
                }`}
              >
                {navItem.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: 1 primary action */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setShowExportModal(true)}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Export PDF
          </button>
        </div>
      </header>

      {/* Everpresent Search Bar (Visible across all workspace tabs + triggered from Right-Click Menu) */}
      <GlobalSearchBar
        project={project}
        textByPageId={textByPageId}
        externalOpenSignal={searchOpenSignal}
        externalInitialQuery={searchInitialQuery}
        onSelectResult={handleSelectSearchResult}
      />

      {/* Main Workspace Viewport */}
      <main className="flex-1 flex min-h-0 overflow-hidden relative">
        {activeTab === 'drafting' && project && (
          <>
            <LeftSidebar
              sidebarTab={sidebarTab}
              onSidebarTabChange={setSidebarTab}
              pages={project.pages}
              activePage={activePage}
              categories={project.categories}
              processes={project.processes}
              activeProcessId={activeProcessId}
              onSelectProcess={(pid) => {
                setActiveProcessId(pid);
                const proc = project.processes.find((p) => p.id === pid);
                if (proc) {
                  setActiveTool(
                    proc.defaultMode === 'length' ? 'measure-length' : 'measure-area',
                  );
                }
              }}
              onAddCategory={(name, color) => {
                const newCat = { id: `cat-${Date.now()}`, name, color };
                setProject((prev) =>
                  prev ? { ...prev, categories: [...prev.categories, newCat] } : prev,
                );
              }}
              onDeleteCategory={(id) => {
                setProject((prev) => {
                  if (!prev || prev.categories.length <= 1) return prev;
                  const fallbackCatId = prev.categories.find((c) => c.id !== id)?.id ?? '';
                  return {
                    ...prev,
                    categories: prev.categories.filter((c) => c.id !== id),
                    processes: prev.processes.map((p) =>
                      p.categoryId === id ? { ...p, categoryId: fallbackCatId } : p,
                    ),
                  };
                });
              }}
              onAddProcess={(procInput) => {
                const newProc = {
                  ...procInput,
                  id: `proc-${Date.now()}`,
                  visible: true,
                };
                setProject((prev) =>
                  prev ? { ...prev, processes: [...prev.processes, newProc] } : prev,
                );
                setActiveProcessId(newProc.id);
                setActiveTool(
                  newProc.defaultMode === 'length' ? 'measure-length' : 'measure-area',
                );
              }}
              onToggleProcessVisibility={(pid) => {
                setProject((prev) =>
                  prev
                    ? {
                        ...prev,
                        processes: prev.processes.map((p) =>
                          p.id === pid ? { ...p, visible: !p.visible } : p,
                        ),
                      }
                    : prev,
                );
              }}
              onDeleteProcess={(pid) => {
                setProject((prev) =>
                  prev
                    ? {
                        ...prev,
                        processes: prev.processes.filter((p) => p.id !== pid),
                        measurements: prev.measurements.filter((m) => m.processId !== pid),
                      }
                    : prev,
                );
              }}
              measurements={project.measurements}
              selectedMeasurementId={selectedMeasurementId}
              onSelectMeasurement={(id) => {
                setSelectedMeasurementId(id);
                if (id) {
                  const m = project.measurements.find((x) => x.id === id);
                  if (m && m.pageId !== activePage?.id) {
                    setActivePageId(m.pageId);
                  }
                }
              }}
              onUpdateMeasurement={(id, patch) => {
                setProject((prev) =>
                  prev
                    ? {
                        ...prev,
                        measurements: prev.measurements.map((m) =>
                          m.id === id ? { ...m, ...patch } : m,
                        ),
                      }
                    : prev,
                );
              }}
              onDeleteMeasurement={(id) => {
                setProject((prev) =>
                  prev
                    ? {
                        ...prev,
                        measurements: prev.measurements.filter((m) => m.id !== id),
                      }
                    : prev,
                );
                if (selectedMeasurementId === id) setSelectedMeasurementId(null);
              }}
              regions={project.regions}
              onDeleteRegion={(id) => {
                setProject((prev) =>
                  prev
                    ? {
                        ...prev,
                        regions: prev.regions.filter((r) => r.id !== id),
                        measurements: prev.measurements.map((m) =>
                          m.regionId === id ? { ...m, regionId: null } : m,
                        ),
                      }
                    : prev,
                );
              }}
              scaleZones={project.scaleZones}
              onDeleteScaleZone={(id) => {
                setProject((prev) =>
                  prev
                    ? {
                        ...prev,
                        scaleZones: prev.scaleZones.filter((z) => z.id !== id),
                      }
                    : prev,
                );
              }}
              onUpdateScaleZoneScale={(id, scaleId) => {
                setProject((prev) =>
                  prev
                    ? {
                        ...prev,
                        scaleZones: prev.scaleZones.map((z) =>
                          z.id === id ? { ...z, scaleId } : z,
                        ),
                      }
                    : prev,
                );
              }}
              onStartDrawRegion={() => setActiveTool('region')}
              onStartDrawScaleZone={() => setActiveTool('scale-zone')}
            />

            <PdfCanvasWorkspace
              pdfDoc={pdfDoc}
              page={activePage}
              allPages={project.pages}
              textItems={activePage ? textByPageId[activePage.id] ?? [] : []}
              activeTool={activeTool}
              onToolChange={setActiveTool}
              activeProcess={activeProcess}
              processes={project.processes}
              scaleZones={project.scaleZones}
              regions={project.regions}
              measurements={project.measurements}
              sectionAttachments={project.sectionAttachments}
              calloutLinks={project.calloutLinks}
              selectedMeasurementId={selectedMeasurementId}
              onSelectMeasurement={setSelectedMeasurementId}
              onAddMeasurement={handleAddMeasurement}
              onUpdateMeasurementPoints={(id, points) => {
                setProject((prev) =>
                  prev
                    ? {
                        ...prev,
                        measurements: prev.measurements.map((m) =>
                          m.id === id ? { ...m, points } : m,
                        ),
                      }
                    : prev,
                );
              }}
              onAddScaleZone={(rect, scaleId, name) => {
                if (!activePage) return;
                setProject((prev) =>
                  prev
                    ? {
                        ...prev,
                        scaleZones: [
                          ...prev.scaleZones,
                          {
                            id: `sz-${Date.now()}`,
                            pageId: activePage.id,
                            name,
                            rect,
                            scaleId,
                          },
                        ],
                      }
                    : prev,
                );
                showNotice(`Scale zone "${name}" added`);
              }}
              onCalibrateScale={handleCalibrateScale}
              onAddRegion={handleAddRegion}
              onAddSectionCut={(start, end) => {
                if (!activePage) return;
                const defaultSecPage =
                  project.pages.find(
                    (p) => p.id !== activePage.id && p.role === 'section',
                  ) ??
                  project.pages.find((p) => p.id !== activePage.id) ??
                  activePage;
                setPendingSectionCut({
                  floorPlanPageId: activePage.id,
                  start,
                  end,
                  sectionPageId: defaultSecPage.id,
                  label: `Section on ${activePage.label}`,
                  scaleId: defaultSecPage.defaultScaleId,
                });
              }}
              onPickExampleText={handlePickExampleText}
              onJumpToCallout={handleJumpToCallout}
              jumpBackTarget={jumpBackTarget}
              onJumpBack={() => {
                if (!jumpBackTarget) return;
                setActivePageId(jumpBackTarget.pageId);
                setFocusRect(null);
                setJumpBackTarget(null);
              }}
              focusRect={focusRect}
              onClearFocusRect={() => setFocusRect(null)}
              onOpenPdfFile={() => openFileInputRef.current?.click()}
              onJoinPdfFile={() => joinFileInputRef.current?.click()}
              onResetSample={() => {
                loadSampleBlueprint();
                showNotice('Restored sample architectural drawing set');
              }}
              onPageChange={(pid) => {
                setActivePageId(pid);
                setFocusRect(null);
                setSelectedMeasurementId(null);
              }}
              onUpdatePageScale={(pid, scaleId) => {
                setProject((prev) =>
                  prev
                    ? {
                        ...prev,
                        pages: prev.pages.map((p) =>
                          p.id === pid ? { ...p, defaultScaleId: scaleId } : p,
                        ),
                      }
                    : prev,
                );
              }}
              fitSignal={fitSignal}
              finishDraftSignal={finishDraftSignal}
              cancelDraftSignal={cancelDraftSignal}
              onDraftCountChange={setDraftPointCount}
            />
          </>
        )}

        {activeTab === 'pages' && project && (
          <PagesSplitView
            pdfDoc={pdfDoc}
            pages={project.pages}
            splitSets={project.splitSets}
            onOpenPdfFile={() => openFileInputRef.current?.click()}
            onJoinPdfFile={() => joinFileInputRef.current?.click()}
            onUpdatePageInfo={(pageId, patch) => {
              setProject((prev) =>
                prev
                  ? {
                      ...prev,
                      pages: prev.pages.map((p) =>
                        p.id === pageId ? { ...p, ...patch } : p,
                      ),
                    }
                  : prev,
              );
            }}
            onMovePage={handleMovePage}
            onDeletePage={handleDeletePage}
            onAddSplitSet={(name, pageRangeExpr) => {
              setProject((prev) =>
                prev
                  ? {
                      ...prev,
                      splitSets: [
                        ...prev.splitSets,
                        { id: `set-${Date.now()}`, name, pageRangeExpr },
                      ],
                    }
                  : prev,
              );
            }}
            onUpdateSplitSet={(id, patch) => {
              setProject((prev) =>
                prev
                  ? {
                      ...prev,
                      splitSets: prev.splitSets.map((s) =>
                        s.id === id ? { ...s, ...patch } : s,
                      ),
                    }
                  : prev,
              );
            }}
            onDeleteSplitSet={(id) => {
              setProject((prev) =>
                prev
                  ? {
                      ...prev,
                      splitSets: prev.splitSets.filter((s) => s.id !== id),
                    }
                  : prev,
              );
            }}
            onDownloadSplitSet={handleDownloadSplitSet}
            onSelectPageInDrafting={(pid) => {
              setActivePageId(pid);
              setActiveTab('drafting');
            }}
          />
        )}

        {activeTab === 'isometric' && project && (
          <Isometric3DView
            pdfDoc={pdfDoc}
            pages={project.pages}
            scaleZones={project.scaleZones}
            processes={project.processes}
            regions={project.regions}
            measurements={project.measurements}
            sectionAttachments={project.sectionAttachments}
            onToggleProcessVisibility={(pid) => {
              setProject((prev) =>
                prev
                  ? {
                      ...prev,
                      processes: prev.processes.map((p) =>
                        p.id === pid ? { ...p, visible: !p.visible } : p,
                      ),
                    }
                  : prev,
              );
            }}
            onAddSectionAttachment={(att) => {
              const newSec: SectionAttachment = {
                ...att,
                id: `sec-att-${Date.now()}`,
              };
              setProject((prev) =>
                prev
                  ? {
                      ...prev,
                      sectionAttachments: [...prev.sectionAttachments, newSec],
                    }
                  : prev,
              );
              showNotice(`Mounted section "${att.label}" perpendicularly in 3D`);
            }}
            onDeleteSectionAttachment={(id) => {
              setProject((prev) =>
                prev
                  ? {
                      ...prev,
                      sectionAttachments: prev.sectionAttachments.filter(
                        (s) => s.id !== id,
                      ),
                    }
                  : prev,
              );
            }}
            onStartDrawSectionCutOnPlan={(fpId) => {
              if (fpId) setActivePageId(fpId);
              setActiveTool('section-cut');
              setActiveTab('drafting');
            }}
          />
        )}

        {activeTab === 'callouts' && project && (
          <CalloutLinkerView
            pages={project.pages}
            config={project.calloutConfig}
            links={project.calloutLinks}
            onUpdateConfig={(patch) => {
              setProject((prev) =>
                prev
                  ? {
                      ...prev,
                      calloutConfig: { ...prev.calloutConfig, ...patch },
                    }
                  : prev,
              );
            }}
            onStartPickOnPage={(mode) => {
              setActiveTool(mode);
              setActiveTab('drafting');
            }}
            onRunAutoScan={() => {
              const found = scanAndBuildCalloutLinks(
                project.pages,
                textByPageId,
                project.calloutConfig,
              );
              setProject((prev) => (prev ? { ...prev, calloutLinks: found } : prev));
              showNotice(`Scan complete: ${found.length} cross-sheet callout link(s) active`);
            }}
            onJumpToLinkTarget={handleJumpToCallout}
            onJumpToLinkSource={(link) => {
              setActivePageId(link.sourcePageId);
              setFocusRect(link.sourceRect);
              setActiveTab('drafting');
            }}
            onDeleteLink={(id) => {
              setProject((prev) =>
                prev
                  ? {
                      ...prev,
                      calloutLinks: prev.calloutLinks.filter((l) => l.id !== id),
                    }
                  : prev,
              );
            }}
          />
        )}

        {/* Pending Section Cut Attachment Modal */}
        {pendingSectionCut && project && (
          <div className="fixed inset-0 z-40 bg-slate-900/35 flex items-center justify-center p-4">
            <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-xl p-5 space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Attach Perpendicular Section to Cut Line
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  Choose which section sheet to stand perpendicularly along this cut line in the 3D Isometric view.
                </p>
              </div>
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Section Sheet
                  </label>
                  <select
                    value={pendingSectionCut.sectionPageId}
                    onChange={(e) =>
                      setPendingSectionCut({
                        ...pendingSectionCut,
                        sectionPageId: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                  >
                    {project.pages.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label} — {p.title}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Section Label
                  </label>
                  <input
                    type="text"
                    value={pendingSectionCut.label}
                    onChange={(e) =>
                      setPendingSectionCut({
                        ...pendingSectionCut,
                        label: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPendingSectionCut(null)}
                  className="px-3.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-md"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const newSec: SectionAttachment = {
                      id: `sec-att-${Date.now()}`,
                      label: pendingSectionCut.label.trim() || 'Section',
                      floorPlanPageId: pendingSectionCut.floorPlanPageId,
                      sectionPageId: pendingSectionCut.sectionPageId,
                      cutLineStart: pendingSectionCut.start,
                      cutLineEnd: pendingSectionCut.end,
                      baseElevationFt: 0,
                      flipDirection: false,
                      scaleId: pendingSectionCut.scaleId,
                    };
                    setProject((prev) =>
                      prev
                        ? {
                            ...prev,
                            sectionAttachments: [...prev.sectionAttachments, newSec],
                          }
                        : prev,
                    );
                    setPendingSectionCut(null);
                    setActiveTool('select');
                    setActiveTab('isometric');
                    showNotice('Mounted perpendicular section in 3D Isometric view');
                  }}
                  className="px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md"
                >
                  Mount &amp; View in 3D
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Bluebeam-Compatible Export Modal */}
        {showExportModal && project && (
          <div className="fixed inset-0 z-40 bg-slate-900/35 flex items-center justify-center p-4">
            <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-xl p-5 space-y-4">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Export Bluebeam-Compatible PDF
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  Saves all measurements, categories, processes, regions, scale zones, notes, and clickable callout hyperlinks as native PDF annotations.
                </p>
              </div>

              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-700 space-y-1 font-mono tabular-nums">
                <div>Pages: {project.pages.length} sheets</div>
                <div>
                  Markups: {project.measurements.length} measurements · {project.regions.length} regions · {project.scaleZones.length} scale zones
                </div>
                <div>Hyperlinks: {project.calloutLinks.length} clickable callouts</div>
              </div>

              <label className="flex items-center gap-2.5 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeScheduleSheet}
                  onChange={(e) => setIncludeScheduleSheet(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                <span>Append Takeoff Quantity &amp; Notes Schedule page at end of PDF</span>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowExportModal(false)}
                  className="px-3.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-md"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isExporting}
                  onClick={handleExportAnnotatedPdf}
                  className="px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md disabled:opacity-50"
                >
                  {isExporting ? 'Exporting...' : 'Download Annotated PDF'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Quiet Transient Notice */}
        {notice && (
          <div className="fixed bottom-4 right-4 z-50 px-3.5 py-2 bg-slate-900 text-white text-xs font-medium rounded-lg shadow-lg">
            {notice}
          </div>
        )}

        {/* Global Right-Click Context Menu */}
        {contextMenuState && (
          <ContextMenu
            x={contextMenuState.x}
            y={contextMenuState.y}
            sections={contextMenuSections}
            onClose={() => setContextMenuState(null)}
          />
        )}
      </main>
    </div>
  );
}
