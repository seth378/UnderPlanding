import React, { useEffect, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import {
  ArrowLeft,
  ArrowRight,
  Download,
  FolderPlus,
  Plus,
  Scissors,
  Trash2,
  Upload,
} from 'lucide-react';
import { PageInfo, PageRole, PageSplitSet } from '../types/project';
import { parsePageRangeExpression } from '../utils/scales';
import { renderPdfPageToCanvas } from '../utils/pdfService';

interface PagesSplitViewProps {
  pdfDoc: pdfjsLib.PDFDocumentProxy | null;
  pages: PageInfo[];
  splitSets: PageSplitSet[];
  onOpenPdfFile: () => void;
  onJoinPdfFile: () => void;
  onUpdatePageInfo: (pageId: string, patch: Partial<PageInfo>) => void;
  onMovePage: (index: number, direction: -1 | 1) => void;
  onDeletePage: (index: number) => void;
  onAddSplitSet: (name: string, pageRangeExpr: string) => void;
  onUpdateSplitSet: (id: string, patch: Partial<PageSplitSet>) => void;
  onDeleteSplitSet: (id: string) => void;
  onDownloadSplitSet: (set: PageSplitSet) => void;
  onSelectPageInDrafting: (pageId: string) => void;
}

export const PagesSplitView: React.FC<PagesSplitViewProps> = ({
  pdfDoc,
  pages,
  splitSets,
  onOpenPdfFile,
  onJoinPdfFile,
  onUpdatePageInfo,
  onMovePage,
  onDeletePage,
  onAddSplitSet,
  onUpdateSplitSet,
  onDeleteSplitSet,
  onDownloadSplitSet,
  onSelectPageInDrafting,
}) => {
  const [thumbnails, setThumbnails] = useState<Record<string, string>>({});
  const [newSetName, setNewSetName] = useState('');
  const [newSetExpr, setNewSetExpr] = useState('1');

  useEffect(() => {
    let cancelled = false;
    if (!pdfDoc) return;

    const loadThumbs = async () => {
      const next: Record<string, string> = {};
      for (const p of pages) {
        try {
          const scale = Math.min(220 / p.widthPt, 160 / p.heightPt);
          const canvas = await renderPdfPageToCanvas(pdfDoc, p.pageNumber, Math.max(0.2, scale));
          if (cancelled) return;
          next[p.id] = canvas.toDataURL('image/jpeg', 0.82);
        } catch {
          // ignore
        }
      }
      if (!cancelled) setThumbnails(next);
    };
    loadThumbs();

    return () => {
      cancelled = true;
    };
  }, [pdfDoc, pages]);

  return (
    <div className="flex-1 h-full overflow-y-auto bg-slate-50 p-6">
      <div className="max-w-7xl mx-auto space-y-8">
        {/* Top Action Strip */}
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Pages, Join &amp; Split Sets
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Combine multiple PDF files, organize sheet labels and roles, or separate the document into independent page sets.
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onOpenPdfFile}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50"
            >
              <Upload className="w-3.5 h-3.5" />
              Replace with PDF
            </button>
            <button
              type="button"
              onClick={onJoinPdfFile}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              Join Another PDF
            </button>
          </div>
        </div>

        {/* Section 1: Visual Page Organizer */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">
              Document Pages ({pages.length})
            </h3>
            <span className="text-xs text-slate-500">
              Assign Sheet IDs (e.g. A1.0.1) for automated callout linking and 3D section mounting
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {pages.map((p, idx) => (
              <div
                key={p.id}
                className="bg-white border border-slate-200 rounded-lg overflow-hidden flex flex-col"
              >
                {/* Thumbnail preview */}
                <div
                  onClick={() => onSelectPageInDrafting(p.id)}
                  className="h-44 bg-slate-100 border-b border-slate-200 flex items-center justify-center p-3 cursor-pointer hover:bg-slate-200/50 transition-colors relative"
                >
                  {thumbnails[p.id] ? (
                    <img
                      src={thumbnails[p.id]}
                      alt={p.label || `Page ${p.pageNumber}`}
                      className="max-h-full max-w-full object-contain shadow-sm bg-white"
                    />
                  ) : (
                    <span className="text-xs text-slate-400">Rendering page {p.pageNumber}...</span>
                  )}
                  <span className="absolute top-2 left-2 px-1.5 py-0.5 text-[11px] font-mono tabular-nums font-semibold bg-slate-900/80 text-white rounded">
                    P{p.pageNumber}
                  </span>
                </div>

                {/* Page Metadata Editor */}
                <div className="p-3 space-y-2 flex-1 flex flex-col justify-between">
                  <div className="space-y-2">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-0.5">Sheet ID</label>
                        <input
                          type="text"
                          value={p.label}
                          onChange={(e) => onUpdatePageInfo(p.id, { label: e.target.value })}
                          placeholder="A1.0.1"
                          className="w-full px-2 py-1 text-xs font-mono border border-slate-200 rounded"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-0.5">Role</label>
                        <select
                          value={p.role}
                          onChange={(e) =>
                            onUpdatePageInfo(p.id, { role: e.target.value as PageRole })
                          }
                          className="w-full px-2 py-1 text-xs border border-slate-200 rounded bg-white"
                        >
                          <option value="floorplan">Floor Plan</option>
                          <option value="section">Section</option>
                          <option value="detail">Detail</option>
                          <option value="ceiling">Ceiling Plan</option>
                          <option value="other">Other</option>
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] text-slate-500 mb-0.5">Sheet Title</label>
                      <input
                        type="text"
                        value={p.title}
                        onChange={(e) => onUpdatePageInfo(p.id, { title: e.target.value })}
                        placeholder="First Floor Plan"
                        className="w-full px-2 py-1 text-xs border border-slate-200 rounded"
                      />
                    </div>
                  </div>

                  {/* Reorder & Remove Controls */}
                  <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => onMovePage(idx, -1)}
                        title="Move page earlier"
                        className="p-1.5 text-slate-600 hover:bg-slate-100 rounded disabled:opacity-30"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === pages.length - 1}
                        onClick={() => onMovePage(idx, 1)}
                        title="Move page later"
                        className="p-1.5 text-slate-600 hover:bg-slate-100 rounded disabled:opacity-30"
                      >
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectPageInDrafting(p.id)}
                        className="text-xs font-medium text-blue-600 hover:text-blue-700"
                      >
                        Open
                      </button>
                      {pages.length > 1 && (
                        <button
                          type="button"
                          onClick={() => onDeletePage(idx)}
                          title="Delete page"
                          className="p-1 text-slate-400 hover:text-red-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Section 2: Separate into Sets of Pages */}
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <Scissors className="w-4 h-4 text-blue-600" />
                Separate PDF into Sets of Pages
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Define named page sets using page numbers or ranges (e.g. <span className="font-mono">1-2, 4</span>) and export each set as its own PDF.
              </p>
            </div>
            {splitSets.length > 0 && (
              <button
                type="button"
                onClick={() => splitSets.forEach((s) => onDownloadSplitSet(s))}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md"
              >
                <Download className="w-3.5 h-3.5" />
                Download All Sets ({splitSets.length})
              </button>
            )}
          </div>

          <div className="divide-y divide-slate-200 border border-slate-200 rounded-md">
            {splitSets.map((set) => {
              const resolvedIndices = parsePageRangeExpression(set.pageRangeExpr, pages.length);
              const resolvedLabels = resolvedIndices
                .map((i) => pages[i]?.label || `P${i + 1}`)
                .join(', ');
              return (
                <div
                  key={set.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                >
                  <div className="flex flex-wrap items-center gap-3 flex-1 min-w-0">
                    <input
                      type="text"
                      value={set.name}
                      onChange={(e) => onUpdateSplitSet(set.id, { name: e.target.value })}
                      className="px-2.5 py-1.5 text-xs font-medium border border-slate-200 rounded w-52"
                      placeholder="Set Name"
                    />
                    <input
                      type="text"
                      value={set.pageRangeExpr}
                      onChange={(e) =>
                        onUpdateSplitSet(set.id, { pageRangeExpr: e.target.value })
                      }
                      className="px-2.5 py-1.5 text-xs font-mono tabular-nums border border-slate-200 rounded w-36"
                      placeholder="e.g. 1-2, 4"
                    />
                    <span className="text-xs text-slate-500 truncate">
                      {resolvedIndices.length > 0
                        ? `${resolvedIndices.length} pages (${resolvedLabels})`
                        : 'No matching pages'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={resolvedIndices.length === 0}
                      onClick={() => onDownloadSplitSet(set)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded disabled:opacity-40"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Export Set PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteSplitSet(set.id)}
                      className="p-1.5 text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Add New Page Set */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <input
              type="text"
              value={newSetName}
              onChange={(e) => setNewSetName(e.target.value)}
              placeholder="New set name (e.g. Permit Submittal)"
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-md w-60"
            />
            <input
              type="text"
              value={newSetExpr}
              onChange={(e) => setNewSetExpr(e.target.value)}
              placeholder="Pages (e.g. 1-2)"
              className="px-3 py-1.5 text-xs font-mono border border-slate-300 rounded-md w-32"
            />
            <button
              type="button"
              onClick={() => {
                if (!newSetName.trim() || !newSetExpr.trim()) return;
                onAddSplitSet(newSetName.trim(), newSetExpr.trim());
                setNewSetName('');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Page Set
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
