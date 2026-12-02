import React from 'react';
import {
  Crosshair,
  ExternalLink,
  Link2,
  ScanSearch,
  Trash2,
} from 'lucide-react';
import {
  CalloutFormatConfig,
  CalloutLink,
  PageInfo,
} from '../types/project';

interface CalloutLinkerViewProps {
  pages: PageInfo[];
  config: CalloutFormatConfig;
  links: CalloutLink[];
  onUpdateConfig: (patch: Partial<CalloutFormatConfig>) => void;
  onStartPickOnPage: (
    mode: 'pick-referring' | 'pick-referent-sheet' | 'pick-referent-detail',
  ) => void;
  onRunAutoScan: () => void;
  onJumpToLinkTarget: (link: CalloutLink) => void;
  onJumpToLinkSource: (link: CalloutLink) => void;
  onDeleteLink: (id: string) => void;
}

export const CalloutLinkerView: React.FC<CalloutLinkerViewProps> = ({
  pages,
  config,
  links,
  onUpdateConfig,
  onStartPickOnPage,
  onRunAutoScan,
  onJumpToLinkTarget,
  onJumpToLinkSource,
  onDeleteLink,
}) => {
  const getPageLabel = (pageId: string) => {
    const p = pages.find((pg) => pg.id === pageId);
    return p ? `${p.label || `P${p.pageNumber}`}` : 'Unknown';
  };

  return (
    <div className="flex-1 h-full overflow-y-auto bg-slate-50 p-6">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Automated Callout &amp; Section Linker
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Select example callouts directly on your referring and referent pages to teach PlanLine your sheet format, then scan to create interactive jump links.
            </p>
          </div>
          <button
            type="button"
            onClick={onRunAutoScan}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700"
          >
            <ScanSearch className="w-4 h-4" />
            Scan &amp; Auto-Link All Pages
          </button>
        </div>

        {/* 2-Column Format Configuration by Page Example */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Card 1: Referring Page Format */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  1. Referring Callout Format
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  How callouts appear on floor plans or schedules (e.g. <span className="font-mono">6/A1.0.2</span>).
                </p>
              </div>
              <button
                type="button"
                onClick={() => onStartPickOnPage('pick-referring')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 shrink-0"
              >
                <Crosshair className="w-3.5 h-3.5" />
                Pick Example on Page
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Selected Example Text
                </label>
                <input
                  type="text"
                  value={config.referringExampleText}
                  onChange={(e) =>
                    onUpdateConfig({ referringExampleText: e.target.value })
                  }
                  className="w-full px-3 py-1.5 text-xs font-mono bg-slate-50 border border-slate-200 rounded"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Inferred Callout Pattern (Regex)
                </label>
                <input
                  type="text"
                  value={config.referringRegex}
                  onChange={(e) => onUpdateConfig({ referringRegex: e.target.value })}
                  className="w-full px-3 py-1.5 text-xs font-mono border border-slate-200 rounded"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Detail / Section Group #
                  </label>
                  <select
                    value={config.detailGroupIndex}
                    onChange={(e) =>
                      onUpdateConfig({ detailGroupIndex: Number(e.target.value) })
                    }
                    className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded bg-white"
                  >
                    <option value={1}>Group 1 (e.g. 6)</option>
                    <option value={2}>Group 2</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Target Sheet Group #
                  </label>
                  <select
                    value={config.sheetGroupIndex}
                    onChange={(e) =>
                      onUpdateConfig({ sheetGroupIndex: Number(e.target.value) })
                    }
                    className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded bg-white"
                  >
                    <option value={2}>Group 2 (e.g. A1.0.2)</option>
                    <option value={1}>Group 1</option>
                  </select>
                </div>
              </div>
            </div>
          </div>

          {/* Card 2: Referent Page Format */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                2. Referent (Target) Page Format
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                How the target sheet ID and section/detail title appear on destination sheets.
              </p>
            </div>

            <div className="space-y-3">
              <div className="flex items-end gap-2">
                <div className="flex-1">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Sheet Number Example (Title Block)
                  </label>
                  <input
                    type="text"
                    value={config.referentSheetExampleText}
                    onChange={(e) =>
                      onUpdateConfig({ referentSheetExampleText: e.target.value })
                    }
                    className="w-full px-3 py-1.5 text-xs font-mono bg-slate-50 border border-slate-200 rounded"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => onStartPickOnPage('pick-referent-sheet')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 shrink-0"
                >
                  <Crosshair className="w-3.5 h-3.5" />
                  Pick Sheet ID
                </button>
              </div>

              <div className="flex items-end gap-2">
                <div className="flex-1">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Detail / Section Header Example
                  </label>
                  <input
                    type="text"
                    value={config.referentDetailExampleText}
                    onChange={(e) =>
                      onUpdateConfig({ referentDetailExampleText: e.target.value })
                    }
                    className="w-full px-3 py-1.5 text-xs font-mono bg-slate-50 border border-slate-200 rounded"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => onStartPickOnPage('pick-referent-detail')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 shrink-0"
                >
                  <Crosshair className="w-3.5 h-3.5" />
                  Pick Detail Title
                </button>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Referent Detail Match Template
                </label>
                <input
                  type="text"
                  value={config.referentDetailTemplate}
                  onChange={(e) =>
                    onUpdateConfig({ referentDetailTemplate: e.target.value })
                  }
                  className="w-full px-3 py-1.5 text-xs font-mono border border-slate-200 rounded"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Discovered Links Table */}
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Link2 className="w-4 h-4 text-blue-600" />
              Active Callout Links ({links.length})
            </h3>
            <span className="text-xs text-slate-500">
              All links are clickable on the drafting canvas and exported as native PDF hyperlinks
            </span>
          </div>

          {links.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              No callout links detected yet. Click &quot;Scan &amp; Auto-Link All Pages&quot; above.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                    <th className="py-2.5 px-4">Callout Text</th>
                    <th className="py-2.5 px-4">Source Sheet</th>
                    <th className="py-2.5 px-4">Parsed Detail / Sheet</th>
                    <th className="py-2.5 px-4">Target Destination</th>
                    <th className="py-2.5 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {links.map((link) => (
                    <tr key={link.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono font-semibold text-blue-700">
                        {link.sourceText}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-slate-700">
                        {getPageLabel(link.sourcePageId)}
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600">
                        Detail {link.detailId} → Sheet {link.sheetId}
                      </td>
                      <td className="py-2.5 px-4 text-slate-700">
                        {getPageLabel(link.targetPageId)} ·{' '}
                        <span className="font-mono text-slate-500">{link.targetText}</span>
                      </td>
                      <td className="py-2.5 px-4 text-right space-x-2 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onJumpToLinkSource(link)}
                          className="text-xs font-medium text-slate-600 hover:text-slate-900"
                        >
                          View Source
                        </button>
                        <button
                          type="button"
                          onClick={() => onJumpToLinkTarget(link)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700"
                        >
                          Jump to Target
                          <ExternalLink className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteLink(link.id)}
                          className="p-1 text-slate-400 hover:text-red-600 align-middle"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
