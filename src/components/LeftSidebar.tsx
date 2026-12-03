import React, { useMemo, useState } from 'react';
import {
  Eye,
  EyeOff,
  Plus,
  Trash2,
  Ruler,
  PenTool,
} from 'lucide-react';
import {
  Category,
  Measurement,
  MeasurementSpecs,
  PageInfo,
  ProcessDef,
  Region,
  ScaleZone,
  SpecTemplate,
} from '../types/project';
import {
  SCALE_PRESETS,
  computeMeasurementDerived,
  formatArea,
  formatLength,
} from '../utils/scales';

interface LeftSidebarProps {
  pages: PageInfo[];
  activePage: PageInfo | undefined;
  categories: Category[];
  processes: ProcessDef[];
  activeProcessId: string;
  onSelectProcess: (processId: string) => void;
  onAddCategory: (name: string, color: string) => void;
  onDeleteCategory: (id: string) => void;
  onAddProcess: (proc: Omit<ProcessDef, 'id' | 'visible'>) => void;
  onToggleProcessVisibility: (id: string) => void;
  onDeleteProcess: (id: string) => void;
  measurements: Measurement[];
  selectedMeasurementId: string | null;
  onSelectMeasurement: (id: string | null) => void;
  onUpdateMeasurement: (id: string, patch: Partial<Measurement>) => void;
  onDeleteMeasurement: (id: string) => void;
  regions: Region[];
  onDeleteRegion: (id: string) => void;
  scaleZones: ScaleZone[];
  onDeleteScaleZone: (id: string) => void;
  onUpdateScaleZoneScale: (id: string, scaleId: string) => void;
  onStartDrawRegion: () => void;
  onStartDrawScaleZone: () => void;
  sidebarTab?: SidebarTab;
  onSidebarTabChange?: (tab: SidebarTab) => void;
}

export type SidebarTab = 'processes' | 'takeoff' | 'scales';

const PALETTE = ['#2563EB', '#0891B2', '#0D9488', '#D97706', '#DC2626', '#7C3AED', '#4F46E5'];

export const LeftSidebar: React.FC<LeftSidebarProps> = ({
  pages,
  activePage,
  categories,
  processes,
  activeProcessId,
  onSelectProcess,
  onAddCategory,
  onDeleteCategory,
  onAddProcess,
  onToggleProcessVisibility,
  onDeleteProcess,
  measurements,
  selectedMeasurementId,
  onSelectMeasurement,
  onUpdateMeasurement,
  onDeleteMeasurement,
  regions,
  onDeleteRegion,
  scaleZones,
  onDeleteScaleZone,
  onUpdateScaleZoneScale,
  onStartDrawRegion,
  onStartDrawScaleZone,
  sidebarTab,
  onSidebarTabChange,
}) => {
  const [internalTab, setInternalTab] = useState<SidebarTab>('processes');
  const tab = sidebarTab ?? internalTab;
  const setTab = (next: SidebarTab) => {
    setInternalTab(next);
    onSidebarTabChange?.(next);
  };
  const [groupBy, setGroupBy] = useState<'process' | 'region'>('process');
  const [filterRegionId, setFilterRegionId] = useState<string>('all');

  // New Category form
  const [showNewCat, setShowNewCat] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatColor, setNewCatColor] = useState('#2563EB');

  // New Process form
  const [showNewProc, setShowNewProc] = useState(false);
  const [newProcName, setNewProcName] = useState('');
  const [newProcCatId, setNewProcCatId] = useState(categories[0]?.id ?? '');
  const [newProcMode, setNewProcMode] = useState<'length' | 'area'>('length');
  const [newProcTemplate, setNewProcTemplate] = useState<SpecTemplate>('wall');
  const [newProcColor, setNewProcColor] = useState('#2563EB');

  const selectedMeas = useMemo(
    () => measurements.find((m) => m.id === selectedMeasurementId) ?? null,
    [measurements, selectedMeasurementId],
  );

  // Totals by process or region
  const filteredMeasurements = useMemo(() => {
    if (filterRegionId === 'all') return measurements;
    if (filterRegionId === 'unassigned') return measurements.filter((m) => !m.regionId);
    return measurements.filter((m) => m.regionId === filterRegionId);
  }, [measurements, filterRegionId]);

  const groupedTakeoff = useMemo(() => {
    const groups = new Map<
      string,
      {
        title: string;
        subtitle: string;
        color: string;
        items: Array<{ meas: Measurement; derived: ReturnType<typeof computeMeasurementDerived> }>;
        totalLF: number;
        totalSF: number;
        totalWallSF: number;
        totalBackerSF: number;
        totalTiles: number;
      }
    >();

    for (const m of filteredMeasurements) {
      const page = pages.find((p) => p.id === m.pageId);
      const proc = processes.find((p) => p.id === m.processId);
      const cat = categories.find((c) => c.id === proc?.categoryId);
      const reg = regions.find((r) => r.id === m.regionId);
      const derived = computeMeasurementDerived(m, page, scaleZones);

      const key =
        groupBy === 'process' ? m.processId : m.regionId ?? 'unassigned';
      const title =
        groupBy === 'process'
          ? proc?.name ?? 'Unknown Process'
          : reg?.name ?? 'Unassigned Region';
      const subtitle =
        groupBy === 'process'
          ? cat?.name ?? 'Uncategorized'
          : `${filteredMeasurements.filter((x) => (x.regionId ?? 'unassigned') === key).length} items`;
      const color =
        groupBy === 'process' ? proc?.color ?? '#2563EB' : reg?.color ?? '#64748B';

      if (!groups.has(key)) {
        groups.set(key, {
          title,
          subtitle,
          color,
          items: [],
          totalLF: 0,
          totalSF: 0,
          totalWallSF: 0,
          totalBackerSF: 0,
          totalTiles: 0,
        });
      }
      const g = groups.get(key)!;
      g.items.push({ meas: m, derived });
      if (m.type === 'length') g.totalLF += derived.lengthFt;
      if (m.type === 'area') g.totalSF += derived.areaSqFt;
      g.totalWallSF += derived.wallAreaSqFt;
      g.totalBackerSF += derived.backerAreaSqFt;
      g.totalTiles += derived.tileCount;
    }

    return Array.from(groups.entries());
  }, [filteredMeasurements, groupBy, pages, processes, categories, regions, scaleZones]);

  const updateSelectedSpec = (patch: Partial<MeasurementSpecs>) => {
    if (!selectedMeas) return;
    onUpdateMeasurement(selectedMeas.id, {
      specs: { ...selectedMeas.specs, ...patch },
    });
  };

  return (
    <aside className="w-[310px] shrink-0 h-full bg-white border-r border-slate-200 flex flex-col">
      {/* Segmented Navigation Tabs */}
      <div className="p-2.5 border-b border-slate-200">
        <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg">
          {(
            [
              { id: 'processes', label: 'Processes' },
              { id: 'takeoff', label: `Takeoff (${measurements.length})` },
              { id: 'scales', label: 'Scales & Regions' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`px-2 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap truncate ${
                tab === item.id
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* TAB 1: PROCESSES & CATEGORIES */}
      {tab === 'processes' && (
        <div className="flex-1 overflow-y-auto p-3 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-slate-900">Categories & Processes</h3>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowNewCat((v) => !v)}
                className="px-2 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded"
              >
                + Category
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!newProcCatId && categories[0]) setNewProcCatId(categories[0].id);
                  setShowNewProc((v) => !v);
                }}
                className="px-2 py-1 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded"
              >
                + Process
              </button>
            </div>
          </div>

          {showNewCat && (
            <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
              <input
                type="text"
                placeholder="Category name (e.g. Flooring)"
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded"
              />
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1">
                  {PALETTE.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setNewCatColor(c)}
                      style={{ backgroundColor: c }}
                      className={`w-4 h-4 rounded-sm ${
                        newCatColor === c ? 'ring-2 ring-offset-1 ring-slate-900' : ''
                      }`}
                    />
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (!newCatName.trim()) return;
                    onAddCategory(newCatName.trim(), newCatColor);
                    setNewCatName('');
                    setShowNewCat(false);
                  }}
                  className="px-2.5 py-1 text-xs font-medium text-white bg-slate-900 rounded"
                >
                  Save
                </button>
              </div>
            </div>
          )}

          {showNewProc && (
            <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
              <input
                type="text"
                placeholder="Process name (e.g. 6ft Tile Backer)"
                value={newProcName}
                onChange={(e) => setNewProcName(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded"
              />
              <div className="grid grid-cols-2 gap-1.5">
                <select
                  value={newProcCatId || categories[0]?.id || ''}
                  onChange={(e) => setNewProcCatId(e.target.value)}
                  className="px-2 py-1.5 text-xs bg-white border border-slate-300 rounded"
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <select
                  value={newProcMode}
                  onChange={(e) =>
                    setNewProcMode(e.target.value as 'length' | 'area')
                  }
                  className="px-2 py-1.5 text-xs bg-white border border-slate-300 rounded"
                >
                  <option value="length">Length (LF)</option>
                  <option value="area">Area (SF)</option>
                </select>
              </div>
              <select
                value={newProcTemplate}
                onChange={(e) => setNewProcTemplate(e.target.value as SpecTemplate)}
                className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded"
              >
                <option value="wall">Wall Assembly (Wall Height)</option>
                <option value="backer">Wall + Tile Backer Coverage</option>
                <option value="ceiling">Acoustic Ceiling (Tile W × H)</option>
                <option value="general">General Measurement</option>
              </select>
              <div className="flex items-center justify-between pt-1">
                <div className="flex items-center gap-1">
                  {PALETTE.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setNewProcColor(c)}
                      style={{ backgroundColor: c }}
                      className={`w-4 h-4 rounded-sm ${
                        newProcColor === c ? 'ring-2 ring-offset-1 ring-slate-900' : ''
                      }`}
                    />
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (!newProcName.trim()) return;
                    const catId = newProcCatId || categories[0]?.id;
                    if (!catId) return;
                    const defaultSpecs: MeasurementSpecs =
                      newProcTemplate === 'wall'
                        ? { wallHeightFt: 10 }
                        : newProcTemplate === 'backer'
                          ? { wallHeightFt: 10, backerHeightFt: 6 }
                          : newProcTemplate === 'ceiling'
                            ? { tileWidthIn: 24, tileHeightIn: 48, ceilingElevationFt: 9 }
                            : {};
                    onAddProcess({
                      name: newProcName.trim(),
                      categoryId: catId,
                      color: newProcColor,
                      defaultMode: newProcMode,
                      specTemplate: newProcTemplate,
                      defaultSpecs,
                    });
                    setNewProcName('');
                    setShowNewProc(false);
                  }}
                  className="px-2.5 py-1 text-xs font-medium text-white bg-blue-600 rounded"
                >
                  Create
                </button>
              </div>
            </div>
          )}

          {/* Category Groups */}
          <div className="space-y-4">
            {categories.map((cat) => {
              const catProcs = processes.filter((p) => p.categoryId === cat.id);
              return (
                <div key={cat.id} className="space-y-1.5">
                  <div className="flex items-center justify-between px-1">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-sm shrink-0"
                        style={{ backgroundColor: cat.color }}
                      />
                      <span className="text-xs font-semibold text-slate-700 truncate">
                        {cat.name}
                      </span>
                    </div>
                    {categories.length > 1 && (
                      <button
                        type="button"
                        onClick={() => onDeleteCategory(cat.id)}
                        title="Delete category"
                        className="text-slate-400 hover:text-red-600 p-0.5"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>

                  {catProcs.length === 0 ? (
                    <p className="text-xs text-slate-400 px-2 py-1">No processes in category</p>
                  ) : (
                    <div className="space-y-1">
                      {catProcs.map((proc) => {
                        const isActive = proc.id === activeProcessId;
                        const count = measurements.filter((m) => m.processId === proc.id).length;
                        return (
                          <div
                            key={proc.id}
                            data-context-process-id={proc.id}
                            onClick={() => onSelectProcess(proc.id)}
                            className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-md border cursor-pointer transition-colors ${
                              isActive
                                ? 'bg-blue-50/70 border-blue-300 text-slate-900'
                                : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-700'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className="w-2.5 h-2.5 rounded-sm shrink-0"
                                style={{ backgroundColor: proc.color }}
                              />
                              <div className="min-w-0">
                                <div className="text-xs font-medium truncate">{proc.name}</div>
                                <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
                                  <span>{proc.defaultMode === 'length' ? 'Length' : 'Area'}</span>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-mono tabular-nums">{count} items</span>
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              {proc.defaultMode === 'length' ? (
                                <Ruler className="w-3.5 h-3.5 text-slate-400" />
                              ) : (
                                <PenTool className="w-3.5 h-3.5 text-slate-400" />
                              )}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onToggleProcessVisibility(proc.id);
                                }}
                                title={proc.visible ? 'Hide on plan' : 'Show on plan'}
                                className="p-1 text-slate-400 hover:text-slate-700"
                              >
                                {proc.visible ? (
                                  <Eye className="w-3.5 h-3.5" />
                                ) : (
                                  <EyeOff className="w-3.5 h-3.5" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onDeleteProcess(proc.id);
                                }}
                                title="Delete process"
                                className="p-1 text-slate-400 hover:text-red-600"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 2: TAKEOFF LIST + INDIVIDUAL MEASUREMENT SPECS & NOTES */}
      {tab === 'takeoff' && (
        <div className="flex-1 flex flex-col min-h-0">
          {/* Group & Region Filters */}
          <div className="p-3 border-b border-slate-200 space-y-2 bg-slate-50/70">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-600">Group by</span>
              <div className="flex items-center gap-1 p-0.5 bg-slate-200/70 rounded">
                <button
                  type="button"
                  onClick={() => setGroupBy('process')}
                  className={`px-2 py-0.5 text-xs font-medium rounded ${
                    groupBy === 'process' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  Process
                </button>
                <button
                  type="button"
                  onClick={() => setGroupBy('region')}
                  className={`px-2 py-0.5 text-xs font-medium rounded ${
                    groupBy === 'region' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  Region
                </button>
              </div>
            </div>
            <select
              aria-label="Filter by region"
              value={filterRegionId}
              onChange={(e) => setFilterRegionId(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
            >
              <option value="all">All Regions ({measurements.length})</option>
              <option value="unassigned">Unassigned Region</option>
              {regions.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-3">
            {groupedTakeoff.length === 0 ? (
              <div className="text-center py-8 text-xs text-slate-500">
                No measurements yet. Select a process and use the Length or Area tool on the PDF.
              </div>
            ) : (
              groupedTakeoff.map(([key, group]) => (
                <div key={key} className="border border-slate-200 rounded-lg overflow-hidden">
                  <div className="px-3 py-2 bg-slate-50 border-b border-slate-200">
                    <div className="flex items-center gap-2">
                      <span
                        className="w-2.5 h-2.5 rounded-sm shrink-0"
                        style={{ backgroundColor: group.color }}
                      />
                      <span className="text-xs font-semibold text-slate-900 truncate">
                        {group.title}
                      </span>
                    </div>
                    <div className="mt-1 text-[11px] font-mono tabular-nums text-slate-600 flex flex-wrap gap-x-2">
                      <span>{group.subtitle}</span>
                      {group.totalLF > 0 && <span>· {group.totalLF.toFixed(1)} LF</span>}
                      {group.totalSF > 0 && <span>· {group.totalSF.toFixed(1)} SF</span>}
                      {group.totalWallSF > 0 && <span>· {group.totalWallSF.toFixed(0)} Wall SF</span>}
                      {group.totalBackerSF > 0 && (
                        <span>· {group.totalBackerSF.toFixed(0)} Backer SF</span>
                      )}
                      {group.totalTiles > 0 && <span>· {group.totalTiles} tiles</span>}
                    </div>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {group.items.map(({ meas, derived }) => {
                      const isSel = meas.id === selectedMeasurementId;
                      const proc = processes.find((p) => p.id === meas.processId);
                      const reg = regions.find((r) => r.id === meas.regionId);
                      const pg = pages.find((p) => p.id === meas.pageId);

                      return (
                        <div
                          key={meas.id}
                          data-context-measurement-id={meas.id}
                          onClick={() => onSelectMeasurement(meas.id)}
                          className={`px-3 py-2 cursor-pointer transition-colors ${
                            isSel ? 'bg-blue-50/80' : 'hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-medium text-slate-800 truncate">
                              {groupBy === 'region' ? proc?.name : reg?.name ?? 'Unassigned'}
                            </span>
                            <span className="text-xs font-mono tabular-nums font-semibold text-blue-700 shrink-0">
                              {meas.type === 'length'
                                ? formatLength(derived.lengthFt, derived.system)
                                : formatArea(derived.areaSqFt, derived.system)}
                            </span>
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-500 flex items-center justify-between">
                            <span>
                              {pg?.label ?? `P${pg?.pageNumber}`} · {derived.scaleLabel}
                            </span>
                            {derived.backerAreaSqFt > 0 && (
                              <span className="font-mono tabular-nums text-teal-700">
                                Backer: {derived.backerAreaSqFt.toFixed(0)} SF
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Individual Measurement Assembly Specs & Notes Inspector */}
          {selectedMeas && (
            <div className="border-t border-slate-200 bg-slate-50 p-3 space-y-2.5 max-h-[48%] overflow-y-auto">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold text-slate-900">
                  Individual Measurement Specs
                </h4>
                <button
                  type="button"
                  onClick={() => onDeleteMeasurement(selectedMeas.id)}
                  className="text-xs text-red-600 hover:text-red-700 font-medium"
                >
                  Delete
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-0.5">
                    Process
                  </label>
                  <select
                    value={selectedMeas.processId}
                    onChange={(e) =>
                      onUpdateMeasurement(selectedMeas.id, { processId: e.target.value })
                    }
                    className="w-full px-2 py-1 text-xs bg-white border border-slate-300 rounded"
                  >
                    {processes.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-0.5">
                    Region
                  </label>
                  <select
                    value={selectedMeas.regionId ?? ''}
                    onChange={(e) =>
                      onUpdateMeasurement(selectedMeas.id, {
                        regionId: e.target.value || null,
                      })
                    }
                    className="w-full px-2 py-1 text-xs bg-white border border-slate-300 rounded"
                  >
                    <option value="">Unassigned</option>
                    {regions.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {selectedMeas.type === 'length' ? (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-0.5">
                      Wall Height (ft)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      value={selectedMeas.specs.wallHeightFt ?? ''}
                      placeholder="e.g. 10"
                      onChange={(e) =>
                        updateSelectedSpec({
                          wallHeightFt: e.target.value ? Number(e.target.value) : undefined,
                        })
                      }
                      className="w-full px-2 py-1 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-0.5">
                      Tile Backer Height (ft)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      value={selectedMeas.specs.backerHeightFt ?? ''}
                      placeholder="e.g. 6"
                      onChange={(e) =>
                        updateSelectedSpec({
                          backerHeightFt: e.target.value ? Number(e.target.value) : undefined,
                        })
                      }
                      className="w-full px-2 py-1 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded"
                    />
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-1.5">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-0.5">
                      Tile W (in)
                    </label>
                    <input
                      type="number"
                      min="1"
                      value={selectedMeas.specs.tileWidthIn ?? ''}
                      placeholder="24"
                      onChange={(e) =>
                        updateSelectedSpec({
                          tileWidthIn: e.target.value ? Number(e.target.value) : undefined,
                        })
                      }
                      className="w-full px-2 py-1 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-0.5">
                      Tile H (in)
                    </label>
                    <input
                      type="number"
                      min="1"
                      value={selectedMeas.specs.tileHeightIn ?? ''}
                      placeholder="48"
                      onChange={(e) =>
                        updateSelectedSpec({
                          tileHeightIn: e.target.value ? Number(e.target.value) : undefined,
                        })
                      }
                      className="w-full px-2 py-1 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-0.5">
                      Elev (ft)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      value={selectedMeas.specs.ceilingElevationFt ?? ''}
                      placeholder="9"
                      onChange={(e) =>
                        updateSelectedSpec({
                          ceilingElevationFt: e.target.value ? Number(e.target.value) : undefined,
                        })
                      }
                      className="w-full px-2 py-1 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-0.5">
                  Notes
                </label>
                <textarea
                  rows={2}
                  value={selectedMeas.notes}
                  placeholder="Material specs, finish notes, waterproofing details..."
                  onChange={(e) =>
                    onUpdateMeasurement(selectedMeas.id, { notes: e.target.value })
                  }
                  className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded resize-none focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: ARCHITECTURAL SCALE ZONES & REGIONS */}
      {tab === 'scales' && (
        <div className="flex-1 overflow-y-auto p-3 space-y-5">
          {/* Area Scale Zones */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-900">
                Area Scale Zones ({activePage?.label ?? 'Sheet'})
              </h3>
              <button
                type="button"
                onClick={onStartDrawScaleZone}
                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded"
              >
                <Plus className="w-3 h-3" />
                Draw Zone
              </button>
            </div>
            <p className="text-[11px] text-slate-500">
              Assign specific areas of a sheet their own architectural scale (e.g. enlarged details).
            </p>
            <div className="space-y-1.5">
              {scaleZones
                .filter((z) => z.pageId === activePage?.id)
                .map((z) => (
                  <div
                    key={z.id}
                    className="p-2 bg-slate-50 border border-slate-200 rounded-md space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-slate-800 truncate">{z.name}</span>
                      <button
                        type="button"
                        onClick={() => onDeleteScaleZone(z.id)}
                        className="text-slate-400 hover:text-red-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <select
                      value={z.scaleId}
                      onChange={(e) => onUpdateScaleZoneScale(z.id, e.target.value)}
                      className="w-full px-2 py-1 text-xs font-mono bg-white border border-slate-300 rounded"
                    >
                      {SCALE_PRESETS.filter((s) => s.id !== 'custom').map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              {scaleZones.filter((z) => z.pageId === activePage?.id).length === 0 && (
                <p className="text-xs text-slate-400 py-1">
                  No custom scale zones on this page; using default page scale.
                </p>
              )}
            </div>
          </div>

          <hr className="border-slate-200" />

          {/* Regions */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-900">Takeoff Regions</h3>
              <button
                type="button"
                onClick={onStartDrawRegion}
                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded"
              >
                <Plus className="w-3 h-3" />
                Draw Region
              </button>
            </div>
            <div className="space-y-1.5">
              {regions.map((r) => {
                const count = measurements.filter((m) => m.regionId === r.id).length;
                return (
                  <div
                    key={r.id}
                    className="flex items-center justify-between px-2.5 py-2 bg-white border border-slate-200 rounded-md"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-sm shrink-0"
                        style={{ backgroundColor: r.color }}
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-slate-800 truncate">{r.name}</div>
                        <div className="text-[11px] font-mono tabular-nums text-slate-500">
                          {count} measurements
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeleteRegion(r.id)}
                      className="text-slate-400 hover:text-red-600 p-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </aside>
  );
};
