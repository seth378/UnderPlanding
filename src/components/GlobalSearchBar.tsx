import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  FileText,
  Layers,
  Link2,
  MapPin,
  Ruler,
  Scissors,
  Search,
  Square,
  X,
} from 'lucide-react';
import { ProjectMetadata, TextItemBox } from '../types/project';
import {
  SearchResultItem,
  SearchResultKind,
  searchProjectAndPdf,
} from '../utils/searchEngine';

interface GlobalSearchBarProps {
  project: ProjectMetadata | null;
  textByPageId: Record<string, TextItemBox[]>;
  externalOpenSignal: number;
  externalInitialQuery?: string;
  onSelectResult: (item: SearchResultItem) => void;
}

type FilterBucket = 'all' | 'pdf-text' | 'takeoff' | 'sheets' | 'links';

const KIND_ICON: Record<SearchResultKind, React.ComponentType<{ className?: string }>> = {
  'pdf-text': FileText,
  measurement: Ruler,
  process: Layers,
  page: FileText,
  region: MapPin,
  'scale-zone': Square,
  callout: Link2,
  'section-3d': Scissors,
};

export const GlobalSearchBar: React.FC<GlobalSearchBarProps> = ({
  project,
  textByPageId,
  externalOpenSignal,
  externalInitialQuery,
  onSelectResult,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<FilterBucket>('all');
  const [activeIndex, setActiveIndex] = useState(0);

  // Focus & open when triggered from Right-Click Context Menu or Ctrl+F
  useEffect(() => {
    if (externalOpenSignal > 0) {
      if (externalInitialQuery !== undefined) {
        setQuery(externalInitialQuery);
      }
      setOpen(true);
      window.setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      }, 10);
    }
  }, [externalOpenSignal, externalInitialQuery]);

  // Global Ctrl+F / Cmd+F / Ctrl+K shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'f' || e.key.toLowerCase() === 'k')) {
        e.preventDefault();
        setOpen(true);
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Close dropdown on outside click
  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, []);

  const allResults = useMemo(
    () => searchProjectAndPdf(query, project, textByPageId),
    [query, project, textByPageId],
  );

  const filteredResults = useMemo(() => {
    if (filter === 'all') return allResults;
    if (filter === 'pdf-text') return allResults.filter((r) => r.kind === 'pdf-text');
    if (filter === 'takeoff') {
      return allResults.filter(
        (r) =>
          r.kind === 'measurement' ||
          r.kind === 'process' ||
          r.kind === 'region' ||
          r.kind === 'scale-zone',
      );
    }
    if (filter === 'sheets') return allResults.filter((r) => r.kind === 'page');
    return allResults.filter((r) => r.kind === 'callout' || r.kind === 'section-3d');
  }, [allResults, filter]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, filter]);

  const handleChoose = (item: SearchResultItem) => {
    onSelectResult(item);
    setOpen(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      setOpen(false);
      inputRef.current?.blur();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => Math.min(i + 1, Math.max(0, filteredResults.length - 1)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter' && filteredResults[activeIndex]) {
      e.preventDefault();
      handleChoose(filteredResults[activeIndex]);
    }
  };

  return (
    <div
      ref={containerRef}
      className="relative shrink-0 px-6 py-1.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-4 z-30"
    >
      <div className="relative flex-1 max-w-2xl">
        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder="Search PDF text, sheets, processes, measurements, notes, callouts... (Ctrl+F or Right-Click)"
          aria-label="Global project search"
          className="w-full pl-8 pr-20 py-1.5 text-xs bg-white border border-slate-200 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-400"
        />
        <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              aria-label="Clear search"
              className="p-0.5 text-slate-400 hover:text-slate-700"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <span className="text-[11px] font-mono text-slate-400 select-none">Ctrl+F</span>
        </div>

        {/* Search Results Dropdown */}
        {open && (
          <div className="absolute left-0 right-0 top-full mt-1.5 bg-white border border-slate-200 rounded-lg shadow-xl overflow-hidden z-50">
            {/* Category filter strip */}
            <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-slate-50 border-b border-slate-200">
              <div className="flex items-center gap-1">
                {(
                  [
                    { id: 'all', label: `All (${allResults.length})` },
                    { id: 'pdf-text', label: 'PDF Text' },
                    { id: 'takeoff', label: 'Takeoff & Notes' },
                    { id: 'sheets', label: 'Sheets' },
                    { id: 'links', label: 'Callouts & 3D' },
                  ] as const
                ).map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setFilter(b.id)}
                    className={`px-2 py-1 text-[11px] font-medium rounded transition-colors ${
                      filter === b.id
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {b.label}
                  </button>
                ))}
              </div>
              <span className="text-[11px] text-slate-400">Enter to jump · Esc to close</span>
            </div>

            {!query.trim() ? (
              <div className="p-4 text-xs text-slate-500">
                Type a sheet number (<span className="font-mono">A1.0.2</span>), callout (
                <span className="font-mono">6/A1.0.2</span>), process, note keyword (
                <span className="font-mono">backer</span>), or any text drawn on the PDF.
              </div>
            ) : filteredResults.length === 0 ? (
              <div className="p-4 text-xs text-slate-500">
                No matches found for &quot;{query}&quot;.
              </div>
            ) : (
              <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                {filteredResults.map((item, idx) => {
                  const Icon = KIND_ICON[item.kind];
                  const isActive = idx === activeIndex;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => handleChoose(item)}
                      className={`w-full text-left px-3.5 py-2 flex items-center justify-between gap-3 transition-colors ${
                        isActive ? 'bg-blue-50/80' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="w-2 h-2 rounded-sm shrink-0"
                          style={{ backgroundColor: item.color ?? '#64748B' }}
                        />
                        <Icon className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-slate-900 truncate">
                            {item.title}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate">
                            {item.subtitle}
                          </div>
                        </div>
                      </div>
                      <span className="text-[11px] font-mono text-slate-500 shrink-0">
                        {item.badge}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="hidden md:flex items-center gap-3 text-[11px] text-slate-500 shrink-0">
        <span>{project?.documentName ?? 'No document'}</span>
        <span aria-hidden="true">·</span>
        <span className="font-mono tabular-nums">
          {project ? `${project.pages.length} sheets` : '0 sheets'}
        </span>
        <span aria-hidden="true">·</span>
        <span>Right-click anywhere for quick actions</span>
      </div>
    </div>
  );
};
