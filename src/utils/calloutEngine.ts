import {
  CalloutFormatConfig,
  CalloutLink,
  PageInfo,
  Rect2D,
  TextItemBox,
} from '../types/project';

/**
 * Collects all text items overlapping a user-dragged box on the PDF canvas
 * and concatenates them in reading order (left-to-right, top-to-bottom).
 */
export function extractTextInRect(
  textItems: TextItemBox[],
  rect: Rect2D,
): { text: string; boundingRect: Rect2D } {
  const hits = textItems.filter((item) => {
    const cx = item.x + item.width / 2;
    const cy = item.y + item.height / 2;
    return (
      cx >= rect.x - 4 &&
      cx <= rect.x + rect.width + 4 &&
      cy >= rect.y - 4 &&
      cy <= rect.y + rect.height + 4
    );
  });

  if (hits.length === 0) {
    return { text: '', boundingRect: rect };
  }

  hits.sort((a, b) => {
    const rowDiff = Math.abs(a.y - b.y);
    if (rowDiff > 6) return a.y - b.y;
    return a.x - b.x;
  });

  const text = hits.map((h) => h.str).join(' ').replace(/\s+/g, ' ').trim();
  const minX = Math.min(...hits.map((h) => h.x));
  const minY = Math.min(...hits.map((h) => h.y));
  const maxX = Math.max(...hits.map((h) => h.x + h.width));
  const maxY = Math.max(...hits.map((h) => h.y + h.height));

  return {
    text,
    boundingRect: {
      x: minX,
      y: minY,
      width: Math.max(10, maxX - minX),
      height: Math.max(10, maxY - minY),
    },
  };
}

/**
 * Infers a flexible regex from an example referring callout string
 * such as "6/A1.0.2", "3-A2.1", "A4 / S1.01", or "DETAIL 6 / A1.0.2".
 */
export function inferReferringPatternFromExample(example: string): {
  regex: string;
  detailGroupIndex: number;
  sheetGroupIndex: number;
} {
  const trimmed = example.trim();

  // Check common separator "/" or "-"
  const slashMatch = trimmed.match(/^([A-Za-z0-9.]+)\s*\/\s*([A-Za-z0-9.-]+)$/);
  if (slashMatch) {
    return {
      regex: '([A-Za-z0-9]+)\\s*\\/\\s*([A-Za-z]\\d+(?:\\.\\d+)*)',
      detailGroupIndex: 1,
      sheetGroupIndex: 2,
    };
  }

  const dashMatch = trimmed.match(/^([A-Za-z0-9.]+)\s*-\s*([A-Za-z0-9.-]+)$/);
  if (dashMatch) {
    return {
      regex: '([A-Za-z0-9]+)\\s*-\\s*([A-Za-z]\\d+(?:\\.\\d+)*)',
      detailGroupIndex: 1,
      sheetGroupIndex: 2,
    };
  }

  // Fallback generalized token splitter: look for two alphanumeric tokens separated by punctuation/space
  const twoTokens = trimmed.match(/^.*?([A-Za-z0-9.]+)\s*([\/\-|:,])\s*([A-Za-z0-9.]+).*$/);
  if (twoTokens) {
    const sep = twoTokens[2].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return {
      regex: `([A-Za-z0-9]+)\\s*${sep}\\s*([A-Za-z0-9]+(?:\\.[A-Za-z0-9]+)*)`,
      detailGroupIndex: 1,
      sheetGroupIndex: 2,
    };
  }

  return {
    regex: '([A-Za-z0-9]+)\\/([A-Za-z]\\d+(?:\\.\\d+)*)',
    detailGroupIndex: 1,
    sheetGroupIndex: 2,
  };
}

/**
 * Infers a sheet identifier regex from an example selected on a referent page (e.g. "A1.0.2").
 */
export function inferReferentSheetRegex(example: string): string {
  const clean = example.trim();
  if (/^[A-Za-z]\d+(?:\.\d+)*$/.test(clean)) {
    return '\\b([A-Za-z]\\d+(?:\\.\\d+)*)\\b';
  }
  if (/^[A-Za-z]{1,3}-?\d+(?:\.\d+)*$/.test(clean)) {
    return '\\b([A-Za-z]{1,3}-?\\d+(?:\\.\\d+)*)\\b';
  }
  return '\\b([A-Za-z0-9]+(?:[.-][A-Za-z0-9]+)*)\\b';
}

/**
 * Infers a detail/section header template from an example selected on a referent page
 * (e.g. "SECTION 6", "DETAIL 3", or "6").
 */
export function inferReferentDetailTemplate(example: string): string {
  const clean = example.trim().toUpperCase();
  if (clean.includes('SECTION')) {
    return '(?:SECTION)\\s*{DETAIL}\\b';
  }
  if (clean.includes('DETAIL')) {
    return '(?:DETAIL)\\s*{DETAIL}\\b';
  }
  return '(?:SECTION|DETAIL)?\\s*\\b{DETAIL}\\b';
}

/**
 * Scans all PDF pages using the configured Referring & Referent format rules
 * and produces clickable CalloutLinks with exact source & target coordinates.
 */
export function scanAndBuildCalloutLinks(
  pages: PageInfo[],
  textByPageId: Record<string, TextItemBox[]>,
  config: CalloutFormatConfig,
): CalloutLink[] {
  let refRegex: RegExp;
  let sheetRegex: RegExp;
  try {
    refRegex = new RegExp(config.referringRegex, 'gi');
    sheetRegex = new RegExp(config.referentSheetRegex, 'i');
  } catch {
    return [];
  }

  // Step 1: Identify sheet IDs on every page (using page.label OR matching referentSheetRegex in text items)
  const pageBySheetId = new Map<string, PageInfo>();
  for (const page of pages) {
    if (page.label) {
      pageBySheetId.set(page.label.trim().toUpperCase(), page);
    }
    const items = textByPageId[page.id] ?? [];
    for (const item of items) {
      const m = item.str.match(sheetRegex);
      if (m && m[1]) {
        const key = m[1].trim().toUpperCase();
        if (!pageBySheetId.has(key)) {
          pageBySheetId.set(key, page);
        }
      }
    }
  }

  // Helper to locate a detail section on a target page
  const findDetailRectOnPage = (
    targetPage: PageInfo,
    detailId: string,
  ): { rect: Rect2D; text: string } => {
    const items = textByPageId[targetPage.id] ?? [];
    const escapedDetail = detailId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const patternStr = config.referentDetailTemplate.replace(
      /\{DETAIL\}/g,
      escapedDetail,
    );

    let detailRegex: RegExp;
    try {
      detailRegex = new RegExp(patternStr, 'i');
    } catch {
      detailRegex = new RegExp(`\\b${escapedDetail}\\b`, 'i');
    }

    // First look for explicit "SECTION 6" or "DETAIL 6" phrase or exact standalone token
    const candidates = items.filter((item) => {
      const s = item.str.trim();
      if (s.toUpperCase().includes(`/${targetPage.label.toUpperCase()}`)) {
        return false; // ignore back-references
      }
      return detailRegex.test(s) || s.toUpperCase() === detailId.toUpperCase();
    });

    if (candidates.length > 0) {
      // Prefer items whose text matches "SECTION X" or "DETAIL X" or standalone exact token
      candidates.sort((a, b) => {
        const aExact = a.str.trim().toUpperCase() === detailId.toUpperCase() ? 1 : 0;
        const bExact = b.str.trim().toUpperCase() === detailId.toUpperCase() ? 1 : 0;
        const aPrefix = /(?:SECTION|DETAIL)/i.test(a.str) ? 2 : 0;
        const bPrefix = /(?:SECTION|DETAIL)/i.test(b.str) ? 2 : 0;
        return bPrefix + bExact - (aPrefix + aExact);
      });
      const hit = candidates[0];
      return {
        rect: {
          x: Math.max(0, hit.x - 40),
          y: Math.max(0, hit.y - 180),
          width: Math.min(targetPage.widthPt, 320),
          height: Math.min(targetPage.heightPt, 260),
        },
        text: hit.str,
      };
    }

    // Fallback: zoom to full target sheet
    return {
      rect: {
        x: 0,
        y: 0,
        width: targetPage.widthPt,
        height: targetPage.heightPt,
      },
      text: targetPage.label,
    };
  };

  // Step 2: Scan all referring text items across all pages
  const links: CalloutLink[] = [];
  const seen = new Set<string>();

  for (const sourcePage of pages) {
    const items = textByPageId[sourcePage.id] ?? [];
    for (const item of items) {
      refRegex.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = refRegex.exec(item.str)) !== null) {
        const detailId = (match[config.detailGroupIndex] ?? '').trim();
        const sheetId = (match[config.sheetGroupIndex] ?? '').trim();
        if (!detailId || !sheetId) continue;

        const targetPage = pageBySheetId.get(sheetId.toUpperCase());
        if (!targetPage) continue;

        // Skip self-referencing sheet title block match unless detail exists
        const dedupKey = `${sourcePage.id}:${Math.round(item.x)}:${Math.round(item.y)}:${detailId}/${sheetId}`;
        if (seen.has(dedupKey)) continue;
        seen.add(dedupKey);

        const targetHit = findDetailRectOnPage(targetPage, detailId);
        links.push({
          id: `link-${links.length + 1}-${sourcePage.pageNumber}-${detailId}`,
          sourcePageId: sourcePage.id,
          sourceRect: {
            x: item.x,
            y: item.y,
            width: item.width,
            height: item.height,
          },
          sourceText: match[0],
          detailId,
          sheetId,
          targetPageId: targetPage.id,
          targetRect: targetHit.rect,
          targetText: targetHit.text,
          manual: false,
        });
      }
    }
  }

  return links;
}
