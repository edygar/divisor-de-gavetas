import { joint, MIN_SEAT_DEPTH, MIN_WEB } from "./joint.ts";
import { PRINT_GAP, round, type Analysis, type Rect } from "./geometry.ts";

type Part = { id: string; width: number; height: number; gap: number };
type PanelPart = Part & { type: "panel"; panelIndex: number };
type ConnectorPart = Part & { type: "connector"; connectorIndex: number };
type OffsetPart = Part & { type: "offset"; offsetIndex: number; originX: number; originY: number };
type PrintPart = PanelPart | ConnectorPart | OffsetPart;
export type PlacedPart = PrintPart & { x: number; y: number; placedWidth: number; placedHeight: number; rotated: boolean };
type Bin = { free: Rect[]; items: PlacedPart[] };
type Placement = Rect & { rotated: boolean; shortSide: number; area: number; longSide: number };

function findSpace(bin: Bin, part: PrintPart) {
  let best: Placement | undefined;
  for (const rect of bin.free) {
    for (const rotated of part.width === part.height ? [false] : [false, true]) {
      const w = (rotated ? part.height : part.width) + part.gap;
      const h = (rotated ? part.width : part.height) + part.gap;
      if (w > rect.w + 0.001 || h > rect.h + 0.001) continue;
      const shortSide = Math.min(rect.w - w, rect.h - h);
      const area = rect.w * rect.h - w * h;
      const longSide = Math.max(rect.w - w, rect.h - h);
      const score = best && (shortSide - best.shortSide || area - best.area || longSide - best.longSide);
      if (score === undefined || score < 0) best = { x: rect.x, y: rect.y, w, h, rotated, shortSide, area, longSide };
    }
  }
  return best;
}

function remainingSpace(free: Rect[], used: Rect) {
  const right = used.x + used.w, bottom = used.y + used.h;
  const candidates = free.flatMap(rect => {
    const rr = rect.x + rect.w, rb = rect.y + rect.h;
    if (used.x >= rr || right <= rect.x || used.y >= rb || bottom <= rect.y) return [rect];
    return [
      { ...rect, w: used.x - rect.x },
      { ...rect, x: right, w: rr - used.x - used.w },
      { ...rect, h: used.y - rect.y },
      { ...rect, y: bottom, h: rb - used.y - used.h },
    ].filter(remnant => remnant.w > 0.01 && remnant.h > 0.01);
  });
  return candidates.filter((rect, index) => !candidates.some((other, otherIndex) => otherIndex !== index &&
    rect.x >= other.x && rect.y >= other.y && rect.x + rect.w <= other.x + other.w && rect.y + rect.h <= other.y + other.h));
}

function pack(parts: PrintPart[], usableWidth: number, usableDepth: number, margin: number) {
  parts.sort((a, b) => Math.max(b.width, b.height) - Math.max(a.width, a.height) ||
    b.width * b.height - a.width * a.height || a.id.localeCompare(b.id));
  const bins: Bin[] = [];
  for (const part of parts) {
    let best: { bin: Bin; space: Placement } | undefined;
    for (const bin of bins) {
      const space = findSpace(bin, part);
      if (space && (!best || (space.shortSide - best.space.shortSide || space.area - best.space.area) < 0)) best = { bin, space };
    }
    if (!best) {
      const bin: Bin = { free: [{ x: 0, y: 0, w: usableWidth, h: usableDepth }], items: [] };
      const space = findSpace(bin, part);
      if (!space) throw new Error(`A peça ${part.id} (${round(part.width)} × ${round(part.height)} mm) não cabe na área útil de ${round(usableWidth)} × ${round(usableDepth)} mm.`);
      bins.push(bin);
      best = { bin, space };
    }
    const { bin, space } = best;
    bin.free = remainingSpace(bin.free, space);
    bin.items.push({
      ...part, x: round(margin + space.x + part.gap / 2), y: round(margin + space.y + part.gap / 2),
      placedWidth: space.rotated ? part.height : part.width, placedHeight: space.rotated ? part.width : part.height,
      rotated: space.rotated,
    });
  }
  return bins;
}

/** As divisórias vão deitadas; os conectores ficam em placas próprias, porque são muito mais altos. */
export function planPrint(analysis: Analysis) {
  const m = analysis.document.manufacturing;
  const { usableWidth, usableDepth, bedMargin: margin } = m;
  const height = analysis.document.settings.height;
  const gap = PRINT_GAP;
  const { slot, body, arm } = joint(m);

  const panels = analysis.panels.map((panel, panelIndex): PrintPart => {
    if (panel.seat < MIN_SEAT_DEPTH && (panel.startNode ?? panel.endNode) !== undefined) {
      throw new Error(`A divisória ${panel.id} (${panel.length} mm) é curta demais para encaixar nos conectores. Afaste as junções vizinhas ou aumente a consolidação T–T.`);
    }
    return { type: "panel", panelIndex, id: panel.id, width: panel.bodyLength, height, gap };
  });
  const connectors = [
    ...analysis.standaloneConnectors.map((node, connectorIndex): PrintPart => ({
      type: "connector", connectorIndex, id: `${node.kind}${connectorIndex + 1}`, gap,
      // A emenda é estreita: imprime-se de topo, com as ranhuras na vertical.
      width: node.kind === "E" ? height : round(2 * arm), height: node.kind === "E" ? body : round(2 * arm),
    })),
    ...analysis.offsets.map(({ a, b, length, externalMaskA, externalMaskB }, offsetIndex): PrintPart => {
      const sideways = a.y === b.y ? 12 : 3;
      if (externalMaskA & externalMaskB & sideways && length < slot + MIN_WEB) {
        throw new Error(`As divisórias unidas por X_OFFSET${offsetIndex + 1} estão a ${round(length)} mm uma da outra; são precisos pelo menos ${round(slot + MIN_WEB)} mm.`);
      }
      return {
        type: "offset", offsetIndex, id: `X_OFFSET${offsetIndex + 1}`, gap,
        width: round(Math.abs(a.x - b.x) + 2 * arm), height: round(Math.abs(a.y - b.y) + 2 * arm),
        originX: round(arm - Math.min(a.x, b.x)), originY: round(arm - Math.min(a.y, b.y)),
      };
    }),
  ];
  const plates = [["Divisórias", panels], ["Conectores", connectors]] as const;
  return {
    printer: m.printer, printerName: m.printerName, bedWidth: m.bedWidth, bedDepth: m.bedDepth, usableWidth, usableDepth,
    margin, gap, partCount: panels.length + connectors.length, panelPieceCount: panels.length, connectorCount: connectors.length,
    plates: plates.flatMap(([name, parts]) => {
      const bins = pack([...parts], usableWidth, usableDepth, margin);
      return bins.map(({ items }, index) => ({ name: bins.length > 1 ? `${name} ${index + 1}` : name, items }));
    }).map((plate, index) => ({ index, ...plate })),
  };
}

export type PrintProject = ReturnType<typeof planPrint>;
