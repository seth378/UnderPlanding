export type WorkspaceTab = 'drafting' | 'pages' | 'isometric' | 'callouts';

export type DrawingTool =
  | 'select'
  | 'pan'
  | 'measure-length'
  | 'measure-area'
  | 'scale-zone'
  | 'calibrate'
  | 'region'
  | 'section-cut'
  | 'pick-referring'
  | 'pick-referent-sheet'
  | 'pick-referent-detail';

export type PageRole = 'floorplan' | 'section' | 'detail' | 'ceiling' | 'other';

export interface Point2D {
  x: number; // PDF points from top-left
  y: number; // PDF points from top-left
}

export interface Rect2D {
  x: number; // PDF points from top-left
  y: number; // PDF points from top-left
  width: number;
  height: number;
}

export interface TextItemBox {
  id: string;
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PageInfo {
  id: string;
  pageNumber: number; // 1-indexed
  widthPt: number;
  heightPt: number;
  label: string; // e.g., A1.0.1
  title: string; // e.g., First Floor Plan
  role: PageRole;
  defaultScaleId: string;
  customFeetPerPt?: number;
}

export interface ScaleZone {
  id: string;
  pageId: string;
  name: string;
  rect: Rect2D;
  scaleId: string;
  customFeetPerPt?: number;
}

export interface Category {
  id: string;
  name: string;
  color: string;
}

export type SpecTemplate = 'wall' | 'ceiling' | 'backer' | 'general';

export interface ProcessDef {
  id: string;
  name: string;
  categoryId: string;
  color: string;
  defaultMode: 'length' | 'area';
  specTemplate: SpecTemplate;
  defaultSpecs?: MeasurementSpecs;
  visible: boolean;
}

export interface CustomSpecItem {
  key: string;
  value: string;
}

export interface MeasurementSpecs {
  wallHeightFt?: number;
  backerHeightFt?: number;
  tileWidthIn?: number;
  tileHeightIn?: number;
  ceilingElevationFt?: number;
  customSpecs?: CustomSpecItem[];
}

export interface Measurement {
  id: string;
  pageId: string;
  processId: string;
  regionId: string | null;
  type: 'length' | 'area';
  points: Point2D[];
  specs: MeasurementSpecs;
  notes: string;
  createdAt: number;
}

export interface Region {
  id: string;
  pageId: string;
  name: string;
  color: string;
  points: Point2D[];
}

export interface SectionAttachment {
  id: string;
  label: string;
  floorPlanPageId: string;
  sectionPageId: string;
  sectionCrop?: Rect2D; // optional crop region on section page
  cutLineStart: Point2D; // on floor plan (PDF pts)
  cutLineEnd: Point2D; // on floor plan (PDF pts)
  baseElevationFt: number;
  flipDirection: boolean;
  scaleId?: string;
}

export interface CalloutFormatConfig {
  referringExampleText: string;
  referringRegex: string; // regex string with 2 capture groups (detail, sheet) or named
  detailGroupIndex: number; // 1 or 2
  sheetGroupIndex: number; // 1 or 2
  referentSheetExampleText: string;
  referentSheetRegex: string;
  referentDetailExampleText: string;
  referentDetailTemplate: string; // e.g. "(?:DETAIL|SECTION)?\\s*{DETAIL}\\b" or exact token
}

export interface CalloutLink {
  id: string;
  sourcePageId: string;
  sourceRect: Rect2D;
  sourceText: string;
  detailId: string;
  sheetId: string;
  targetPageId: string;
  targetRect: Rect2D;
  targetText: string;
  manual?: boolean;
}

export interface PageSplitSet {
  id: string;
  name: string;
  pageRangeExpr: string; // e.g., "1-2, 4"
}

export interface ProjectMetadata {
  version: 1;
  documentName: string;
  pages: PageInfo[];
  scaleZones: ScaleZone[];
  categories: Category[];
  processes: ProcessDef[];
  regions: Region[];
  measurements: Measurement[];
  sectionAttachments: SectionAttachment[];
  calloutConfig: CalloutFormatConfig;
  calloutLinks: CalloutLink[];
  splitSets: PageSplitSet[];
}
