import type { LayoutNode, Manufacturing, ProjectDocument } from "./model.ts";
import { joint } from "./joint.ts";

export type Axis = "h" | "v";
export type Point = { x: number; y: number };
export type Rect = Point & { w: number; h: number };
export type Region = Rect & { node: LayoutNode; parentId?: string };
export type Divider = { axis: Axis; c: number; a: number; b: number; id: string };
/** "E" é a emenda reta que une duas peças de uma divisória maior que a placa. */
type JunctionKind = "END" | "I" | "L" | "T" | "X" | "E" | "NONE";
export type Junction = Point & { id: string; mask: number; kind: JunctionKind };
/** `seats`: profundidade da ranhura em cada direção da máscara (+x, -x, +y, -y), em mm. */
export type Connector = Junction & { kind: "L" | "T" | "X" | "E"; seats?: Seats };
export type Seats = [number, number, number, number];
type GraphNode = Junction & { edges: Edge[] };
type Edge = { a: GraphNode; b: GraphNode };
type LogicalPanel = {
  id: string; axis: Axis; x1: number; y1: number; x2: number; y2: number; length: number; path: string[];
};
export type Panel = LogicalPanel & {
  sourceId: string;
  /** Conectores onde a divisória encaixa; ausentes nas pontas livres, encostadas à parede. */
  startNode?: string; endNode?: string;
  /** Profundidade das ranhuras onde encaixa, em mm. */
  seat: number;
  /** Placa a imprimir: começa a `bodyStart` da origem da divisória e mede `bodyLength`. */
  bodyStart: number; bodyLength: number;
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

/** Distância da parede da gaveta ao eixo da moldura exterior: os conectores ficam rentes à parede. */
export function frameInset(m: Manufacturing) {
  return m.outerFrame ? joint(m).inset : 0;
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

/** Limite de peças por divisória; acima dele não se divide e o plano de impressão acusa a falta de espaço. */
const MAX_PIECES = 200;

export function analyze(document: ProjectDocument) {
  const { regions, dividers } = layout(document);
  const { logicalPanels, junctions, connectors } = topology(dividers);
  const m = document.manufacturing;
  const { inset, depth, endGap } = joint(m);
  const { offsets, absorbed, standaloneConnectors, connectorIds } = consolidate(logicalPanels, connectors, m.connectorMergeDistance);
  // Uma divisória maior que a placa divide-se em peças iguais; cada corte leva uma emenda reta.
  const limit = Math.max(1, Math.max(m.usableWidth, m.usableDepth) - PRINT_GAP);
  const splices: Connector[] = [];
  const pieces = logicalPanels.filter(panel => !absorbed.has(panel.id)).flatMap((panel, index) => {
    const needed = Math.ceil(panel.length / limit - tolerance);
    const count = needed > MAX_PIECES ? 1 : Math.max(1, needed);
    const at = (k: number) => ({ x: round(panel.x1 + (panel.x2 - panel.x1) * k / count), y: round(panel.y1 + (panel.y2 - panel.y1) * k / count) });
    const nodes = [panel.path[0], panel.path.at(-1)!].map(id => connectorIds.has(id) ? id : undefined);
    const cuts = Array.from({ length: count - 1 }, (_, k): Connector =>
      ({ id: `e${splices.length + k + 1}`, ...at(k + 1), mask: panel.axis === "h" ? 3 : 12, kind: "E" }));
    splices.push(...cuts);
    return Array.from({ length: count }, (_, k) => {
      const { x: x1, y: y1 } = at(k), { x: x2, y: y2 } = at(k + 1);
      return {
        ...panel, id: count > 1 ? `P${index + 1}.${k + 1}` : `P${index + 1}`, sourceId: panel.id, x1, y1, x2, y2,
        length: count > 1 ? round(Math.hypot(x2 - x1, y2 - y1)) : panel.length,
        startNode: k > 0 ? cuts[k - 1].id : nodes[0], endNode: k < count - 1 ? cuts[k].id : nodes[1],
      };
    });
  });

  const seats = new Map<string, Seats>();
  const panels = pieces.map((panel): Panel => {
    const connected = Number(panel.startNode !== undefined) + Number(panel.endNode !== undefined);
    // Entre conectores próximos os braços encurtam, para não se tocarem a meio da divisória.
    const seat = connected ? round(Math.max(0, Math.min(depth, (panel.length - connected * inset - endGap) / connected))) : 0;
    const forward = panel.axis === "h" ? (panel.x2 > panel.x1 ? 0 : 1) : panel.y2 > panel.y1 ? 2 : 3;
    for (const [node, direction] of [[panel.startNode, forward], [panel.endNode, forward ^ 1]] as const) {
      if (node === undefined) continue;
      if (!seats.has(node)) seats.set(node, [0, 0, 0, 0]);
      seats.get(node)![direction] = seat;
    }
    const bodyStart = panel.startNode === undefined ? 0 : round(inset + endGap);
    const bodyEnd = panel.length - (panel.endNode === undefined ? 0 : inset + endGap);
    return { ...panel, seat, bodyStart, bodyLength: round(Math.max(0, bodyEnd - bodyStart)) };
  });
  const seated = <T extends Connector>(node: T): T => ({ ...node, seats: seats.get(node.id) ?? [0, 0, 0, 0] });
  const connectorsToPrint = [...standaloneConnectors, ...splices].map(seated);
  return {
    document, regions, dividers, junctions: [...junctions, ...splices], logicalPanels, panels,
    offsets: offsets.map(offset => ({ ...offset, a: seated(offset.a), b: seated(offset.b) })),
    standaloneConnectors: connectorsToPrint, splices,
    cells: regions.filter(region => region.node.type === "cell"),
    physicalConnectorCount: connectorsToPrint.length + offsets.length,
  };
}

export type Analysis = ReturnType<typeof analyze>;
