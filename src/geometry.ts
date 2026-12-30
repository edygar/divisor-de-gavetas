import type { LayoutNode, Manufacturing, ProjectDocument } from "./model.ts";
import { connectorBackReach, profiles } from "./profiles.ts";

export type Axis = "h" | "v";
export type Point = { x: number; y: number };
export type Rect = Point & { w: number; h: number };
export type Region = Rect & { node: LayoutNode; parentId?: string };
export type Divider = { axis: Axis; c: number; a: number; b: number; id: string };
/** "E" é a emenda reta que une duas peças de uma divisória maior que a placa. */
type JunctionKind = "END" | "I" | "L" | "T" | "X" | "E" | "NONE";
export type Junction = Point & { id: string; mask: number; kind: JunctionKind };
export type Connector = Junction & { kind: "L" | "T" | "X" | "E" };
type GraphNode = Junction & { edges: Edge[] };
type Edge = { a: GraphNode; b: GraphNode };
type LogicalPanel = {
  id: string; axis: Axis; x1: number; y1: number; x2: number; y2: number; length: number; path: string[];
};
export type Panel = LogicalPanel & {
  sourceId: string; startConnected: boolean; endConnected: boolean;
  fit: ReturnType<typeof bestBedFit>; pieceCount: number; manufacturingJoints: number;
};
export type Offset = Point & {
  id: string; plateId: string; axis: Axis; length: number;
  a: Connector; b: Connector; externalMaskA: number; externalMaskB: number;
};

const tolerance = 0.001;
/** Espaço entre peças na placa de impressão, em mm. */
export const PRINT_GAP = 4;
export const round = (value: number) => Math.round(value * 1000) / 1000;
const key = (n: number) => n.toFixed(3);

/** Distância da parede da gaveta ao eixo da moldura exterior: os conectores T e L ficam rentes à parede. */
export function frameInset(m: Manufacturing) {
  return m.outerFrame ? round(connectorBackReach * m.panelThickness / profiles.basePanelThickness) : 0;
}

/** Distância de cada parede da gaveta ao contorno da grelha: folga à parede mais a moldura, se houver. */
export function boundaryInset(m: Manufacturing) {
  return round((m.wallClearance ?? 0) + frameInset(m));
}

function layout(document: ProjectDocument) {
  const regions: Region[] = [];
  const segments: Omit<Divider, "id">[] = [];
  function visit(node: LayoutNode, rect: Rect, parentId?: string) {
    regions.push({ node, ...rect, parentId });
    const children = node.children;
    if (node.type === "cell" || !children?.length) return;
    const horizontal = node.type === "h";
    const size = horizontal ? rect.h : rect.w;
    const origin = horizontal ? rect.y : rect.x;
    const fixed = children.reduce((sum, item) => sum + (item.fixed ?? 0), 0);
    const automatic = children.filter(item => item.fixed === undefined).length;
    const share = automatic ? Math.max(0, size - fixed) / automatic : 0;
    const factor = fixed > size ? size / fixed : 1;
    let cursor = origin;
    const rectangles = children.map((child, index): Rect => {
      const length = index === children.length - 1
        ? origin + size - cursor
        : child.fixed === undefined ? share : child.fixed * factor;
      const next = horizontal ? { ...rect, y: cursor, h: length } : { ...rect, x: cursor, w: length };
      cursor += length;
      if (index < children.length - 1) segments.push(horizontal
        ? { axis: "h", c: round(cursor), a: round(rect.x), b: round(rect.x + rect.w) }
        : { axis: "v", c: round(cursor), a: round(rect.y), b: round(rect.y + rect.h) });
      return next;
    });
    children.forEach((child, index) => visit(child, rectangles[index], node.id));
  }
  const { width, depth } = document.settings;
  const inset = boundaryInset(document.manufacturing);
  const inner = { x: inset, y: inset, w: Math.max(0, width - 2 * inset), h: Math.max(0, depth - 2 * inset) };
  visit(document.layout, inner);
  if (document.manufacturing.outerFrame) {
    // A moldura são quatro divisórias no contorno interior: cada divisória que chega à parede
    // passa a terminar num T da moldura, e os cantos ficam com conectores L.
    const [x0, y0, x1, y1] = [inner.x, inner.y, inner.x + inner.w, inner.y + inner.h].map(round);
    segments.push({ axis: "h", c: y0, a: x0, b: x1 }, { axis: "h", c: y1, a: x0, b: x1 },
      { axis: "v", c: x0, a: y0, b: y1 }, { axis: "v", c: x1, a: y0, b: y1 });
  }
  return { regions, dividers: mergeSegments(segments) };
}

function mergeSegments(segments: Omit<Divider, "id">[]): Divider[] {
  const groups = new Map<string, typeof segments>();
  for (const segment of segments) {
    const group = `${segment.axis}:${key(segment.c)}`;
    const interval = { ...segment, a: Math.min(segment.a, segment.b), b: Math.max(segment.a, segment.b) };
    if (groups.has(group)) groups.get(group)!.push(interval);
    else groups.set(group, [interval]);
  }
  const merged: typeof segments = [];
  for (const group of groups.values()) {
    let current: (typeof segments)[number] | undefined;
    for (const interval of group.sort((a, b) => a.a - b.a)) {
      if (current && interval.a <= current.b + tolerance) current.b = Math.max(current.b, interval.b);
      else {
        current = interval;
        merged.push(current);
      }
    }
  }
  return merged.map(segment => ({ ...segment, id: `${segment.axis}_${key(segment.c)}_${key(segment.a)}_${key(segment.b)}` }));
}

const junctionTypes: JunctionKind[] = ["NONE", "END", "END", "I", "END", "L", "L", "T", "END", "L", "L", "T", "I", "T", "T", "X"];
const inRange = (point: number, segment: Divider) => point >= segment.a - tolerance && point <= segment.b + tolerance;
const isConnector = (node: Junction): node is Connector => node.kind === "L" || node.kind === "T" || node.kind === "X";

function topology(dividers: Divider[]) {
  const cuts = new Map(dividers.map(segment => [segment, new Set([segment.a, segment.b])]));
  const horizontal = dividers.filter(segment => segment.axis === "h");
  const vertical = dividers.filter(segment => segment.axis === "v");
  for (const h of horizontal) {
    for (const v of vertical) {
      if (!inRange(v.c, h) || !inRange(h.c, v)) continue;
      cuts.get(h)!.add(v.c);
      cuts.get(v)!.add(h.c);
    }
  }

  const nodes = new Map<string, GraphNode>();
  function endpoint(x: number, y: number, direction: number) {
    const coordinate = `${key(x)},${key(y)}`;
    let node = nodes.get(coordinate);
    if (!node) {
      node = { id: `j${nodes.size}`, x, y, mask: 0, kind: "NONE", edges: [] };
      nodes.set(coordinate, node);
    }
    node.mask |= direction;
    return node;
  }
  for (const [segment, positions] of cuts) {
    const sorted = [...positions].sort((a, b) => a - b);
    for (let index = 1; index < sorted.length; index++) {
      const lo = sorted[index - 1], hi = sorted[index];
      if (hi - lo < tolerance) continue;
      const [a, b] = segment.axis === "h"
        ? [endpoint(lo, segment.c, 1), endpoint(hi, segment.c, 2)]
        : [endpoint(segment.c, lo, 4), endpoint(segment.c, hi, 8)];
      const edge = { a, b };
      a.edges.push(edge);
      b.edges.push(edge);
    }
  }
  for (const node of nodes.values()) node.kind = junctionTypes[node.mask];

  const traversed = new Set<Edge>();
  const logicalPanels: LogicalPanel[] = [];
  for (const start of nodes.values()) {
    if (start.kind === "I") continue;
    for (const first of start.edges) {
      if (traversed.has(first)) continue;
      let end = start;
      let edge: Edge | undefined = first;
      const path = [start.id];
      while (edge) {
        traversed.add(edge);
        end = edge.a === end ? edge.b : edge.a;
        path.push(end.id);
        edge = end.kind === "I" ? end.edges.find(part => !traversed.has(part)) : undefined;
      }
      if (end === start) continue;
      logicalPanels.push({
        id: `P${logicalPanels.length + 1}`, axis: Math.abs(start.x - end.x) > tolerance ? "h" : "v",
        x1: start.x, y1: start.y, x2: end.x, y2: end.y,
        length: round(Math.hypot(end.x - start.x, end.y - start.y)), path,
      });
    }
  }
  const junctions: Junction[] = [...nodes.values()].map(({ id, x, y, mask, kind }) => ({ id, x, y, mask, kind }));
  return { logicalPanels, junctions, connectors: junctions.filter(isConnector) };
}

function consolidate(panels: LogicalPanel[], connectors: Connector[], limit: number) {
  const byId = new Map(connectors.map(node => [node.id, node]));
  const used = new Set<string>();
  const absorbed = new Set<string>();
  const offsets: Offset[] = [];
  for (const panel of [...panels].sort((a, b) => a.length - b.length)) {
    if (panel.length <= tolerance || panel.length > limit) continue;
    const a = byId.get(panel.path[0]), b = byId.get(panel.path.at(-1)!);
    if (a?.kind !== "T" || b?.kind !== "T" || used.has(a.id) || used.has(b.id)) continue;
    const [ab, ba] = a.x < b.x ? [1, 2] : a.x > b.x ? [2, 1] : a.y < b.y ? [4, 8] : [8, 4];
    if (!(a.mask & ab) || !(b.mask & ba)) continue;
    used.add(a.id);
    used.add(b.id);
    absorbed.add(panel.id);
    offsets.push({
      id: `XO${offsets.length + 1}`, plateId: panel.id, axis: panel.axis, length: panel.length,
      x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, a, b,
      externalMaskA: a.mask & ~ab, externalMaskB: b.mask & ~ba,
    });
  }
  return { offsets, absorbed, standaloneConnectors: connectors.filter(node => !used.has(node.id)), connectorIds: byId };
}

function bestBedFit(length: number, m: Manufacturing) {
  const breadth = Math.max(3.1 * m.panelThickness, 6.18);
  let best = { fits: false, angle: 0, width: 0, depth: 0, overflow: Infinity };
  for (let step = 0; step <= 900; step++) {
    const angle = step / 10;
    const radians = angle * Math.PI / 180;
    const width = Math.abs(length * Math.cos(radians)) + Math.abs(breadth * Math.sin(radians));
    const depth = Math.abs(length * Math.sin(radians)) + Math.abs(breadth * Math.cos(radians));
    const overflow = Math.max(0, width - m.usableWidth) + Math.max(0, depth - m.usableDepth);
    if (overflow < best.overflow) best = { fits: overflow <= tolerance, angle, width: round(width), depth: round(depth), overflow };
    if (best.fits) break;
  }
  return best;
}

export function analyze(document: ProjectDocument) {
  const { regions, dividers } = layout(document);
  const { logicalPanels, junctions, connectors } = topology(dividers);
  const m = document.manufacturing;
  const { offsets, absorbed, standaloneConnectors, connectorIds } = consolidate(logicalPanels, connectors, m.connectorMergeDistance);
  // Com conector de emenda, uma divisória maior que a placa divide-se em peças iguais que
  // cabem a direito na área útil; cada corte leva uma emenda reta e as pontas encaixam nela.
  const spliceLimit = Math.max(1, Math.max(m.usableWidth, m.usableDepth) - PRINT_GAP);
  const splices: Connector[] = [];
  const panels: Panel[] = logicalPanels.filter(panel => !absorbed.has(panel.id)).flatMap((panel, index) => {
    const id = `P${index + 1}`;
    const startConnected = connectorIds.has(panel.path[0]), endConnected = connectorIds.has(panel.path.at(-1)!);
    const splits = m.panelJoint === "connector" ? Math.ceil(panel.length / spliceLimit - tolerance) : 1;
    if (splits <= 1) {
      const fit = bestBedFit(panel.length, m);
      const pieceCount = fit.fits ? 1 : Math.ceil(panel.length / Math.max(1, Math.max(m.usableWidth, m.usableDepth) - 10));
      return [{
        ...panel, id, sourceId: panel.id, fit, pieceCount,
        manufacturingJoints: Math.max(0, pieceCount - 1), startConnected, endConnected,
      }];
    }
    const at = (k: number) => ({ x: round(panel.x1 + (panel.x2 - panel.x1) * k / splits), y: round(panel.y1 + (panel.y2 - panel.y1) * k / splits) });
    for (let k = 1; k < splits; k++) {
      splices.push({ id: `e${splices.length + 1}`, ...at(k), mask: panel.axis === "h" ? 3 : 12, kind: "E" });
    }
    return Array.from({ length: splits }, (_, k): Panel => {
      const { x: x1, y: y1 } = at(k), { x: x2, y: y2 } = at(k + 1);
      const length = round(Math.hypot(x2 - x1, y2 - y1));
      return {
        ...panel, id: `${id}.${k + 1}`, sourceId: panel.id, x1, y1, x2, y2, length,
        fit: bestBedFit(length, m), pieceCount: 1, manufacturingJoints: 0,
        startConnected: k > 0 || startConnected, endConnected: k < splits - 1 || endConnected,
      };
    });
  });
  const connectorsToPrint = [...standaloneConnectors, ...splices];
  return {
    document, regions, dividers, junctions: [...junctions, ...splices], logicalPanels, panels, offsets,
    standaloneConnectors: connectorsToPrint, splices,
    cells: regions.filter(region => region.node.type === "cell"),
    physicalConnectorCount: connectorsToPrint.length + offsets.length,
  };
}

export type Analysis = ReturnType<typeof analyze>;
