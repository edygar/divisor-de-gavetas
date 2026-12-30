import { printers } from "./model.ts";
import { PRINT_GAP, round, type Analysis, type Rect } from "./geometry.ts";

type Part = { id: string; width: number; height: number; gap: number };
type Orientations = readonly boolean[];
type PanelPart = Part & {
  type: "panel"; panelIndex: number; pieceIndex: number; pieceCount: number; sourceId: string;
  start: number; end: number; minX: number; maxX: number; length: number;
  startConnected: boolean; endConnected: boolean;
};
type ConnectorPart = Part & { type: "connector"; connectorIndex: number };
type OffsetPart = Part & { type: "offset"; offsetIndex: number; connectorInset: number; minSourceX: number; minSourceY: number };
type PrintPart = PanelPart | ConnectorPart | OffsetPart;
export type PlacedPart = PrintPart & { x: number; y: number; placedWidth: number; placedHeight: number; rotated: boolean };
type Bin = { free: Rect[]; items: PlacedPart[] };
type Placement = Rect & { rotated: boolean; shortSide: number; area: number; longSide: number };
export { PRINT_GAP };
export const JOINT_LENGTH = 8;

function findSpace(bin: Bin, part: PrintPart, orientations: Orientations) {
  let best: Placement | undefined;
  for (const rect of bin.free) {
    for (const rotated of orientations) {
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

/** `alignPanels` põe as divisórias ao comprido em Y; por omissão, só nas impressoras cuja cama se move nesse eixo. */
export function planPrint(analysis: Analysis, alignPanels: boolean = printers[analysis.document.manufacturing.printer].bedslinger) {
  const m = analysis.document.manufacturing;
  const { usableWidth, usableDepth } = m;
  const margin = m.bedMargin;
  const gap = PRINT_GAP, jointLength = JOINT_LENGTH;
  const panelFootprintDepth = round(Math.max(m.panelThickness, 3.1 * m.panelThickness));
  const connectorFootprint = round(22.5 * (m.panelThickness / 2));
  const maxLength = Math.max(1, Math.max(usableWidth, usableDepth) - gap - 2 * jointLength);
  const parts: PrintPart[] = [];

  analysis.panels.forEach((panel, panelIndex) => {
    const { length, startConnected, endConnected } = panel;
    // Com conector de emenda, a análise já dividiu a divisória em peças que cabem na placa.
    const pieceCount = m.panelJoint === "connector" ? 1 : Math.max(1, Math.ceil(length / maxLength));
    if (pieceCount > 65_529) throw new Error(`A divisória ${panel.id} excede o número de peças suportado pelo ficheiro 3MF.`);
    for (let pieceIndex = 0; pieceIndex < pieceCount; pieceIndex++) {
      const start = length * pieceIndex / pieceCount;
      const end = length * (pieceIndex + 1) / pieceCount;
      const minX = start - (pieceIndex > 0 ? jointLength : 0);
      const maxX = end + (pieceIndex < pieceCount - 1 ? jointLength : 0);
      parts.push({
        type: "panel", panelIndex, pieceIndex, pieceCount,
        id: pieceCount === 1 ? panel.id : `${panel.id}.${pieceIndex + 1}`, sourceId: panel.id,
        start: round(start), end: round(end), minX: round(minX), maxX: round(maxX),
        width: round(maxX - minX), height: panelFootprintDepth, gap, length, startConnected, endConnected,
      });
    }
  });
  analysis.standaloneConnectors.forEach((node, connectorIndex) => parts.push({
    type: "connector", connectorIndex, id: `${node.kind}${connectorIndex + 1}`,
    width: connectorFootprint, height: connectorFootprint, gap,
  }));
  analysis.offsets.forEach(({ a, b }, offsetIndex) => parts.push({
    type: "offset", offsetIndex, id: `X_OFFSET${offsetIndex + 1}`, gap,
    width: round(Math.abs(a.x - b.x) + connectorFootprint),
    height: round(Math.abs(a.y - b.y) + connectorFootprint),
    connectorInset: connectorFootprint / 2, minSourceX: Math.min(a.x, b.x), minSourceY: Math.min(a.y, b.y),
  }));

  parts.sort((a, b) => Math.max(b.width, b.height) - Math.max(a.width, a.height) ||
    b.width * b.height - a.width * a.height || a.id.localeCompare(b.id));
  const orientationsOf = (part: PrintPart): Orientations => {
    if (part.width === part.height) return [false];
    // Numa cama não quadrada, uma divisória que não cabe em Y fica na orientação possível.
    if (alignPanels && part.type === "panel" && part.width + part.gap <= usableDepth + 0.001) return [true];
    return [false, true];
  };
  const bins: Bin[] = [];
  for (const part of parts) {
    const orientations = orientationsOf(part);
    let best: { bin: Bin; space: Placement } | undefined;
    for (const bin of bins) {
      const space = findSpace(bin, part, orientations);
      if (space && (!best || (space.shortSide - best.space.shortSide || space.area - best.space.area) < 0)) best = { bin, space };
    }
    if (!best) {
      const bin: Bin = { free: [{ x: 0, y: 0, w: usableWidth, h: usableDepth }], items: [] };
      const space = findSpace(bin, part, orientations);
      if (!space) throw new Error(`A peça ${part.id} não cabe orientada na área útil de ${round(usableWidth)} × ${round(usableDepth)} mm.`);
      bins.push(bin);
      best = { bin, space };
    }
    const { bin, space } = best;
    bin.free = remainingSpace(bin.free, space);
    bin.items.push({
      ...part, x: round(margin + space.x + gap / 2), y: round(margin + space.y + gap / 2),
      placedWidth: space.rotated ? part.height : part.width, placedHeight: space.rotated ? part.width : part.height,
      rotated: space.rotated,
    });
  }
  const panelPieceCount = parts.filter(part => part.type === "panel").length;
  return {
    printer: m.printer, printerName: m.printerName, bedWidth: m.bedWidth, bedDepth: m.bedDepth, usableWidth, usableDepth,
    margin, gap, jointLength, panelFootprintDepth, partCount: parts.length, panelPieceCount,
    connectorCount: parts.length - panelPieceCount,
    plates: bins.map(({ items }, index) => ({ index, name: `Placa ${index + 1}`, items })),
  };
}

export type PrintProject = ReturnType<typeof planPrint>;
