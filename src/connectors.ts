import type { Analysis, Axis, Connector } from "./geometry.ts";

/** Rotação face à orientação base de cada tipo, em graus. */
const rotations: Record<number, number> = { 12: 90, 10: 90, 9: 180, 5: 270, 11: 90, 13: 180, 7: 270 };

export type ConnectorKind = Connector["kind"] | "offset";
export type ConnectorItem = {
  /** Same identifier the 3MF project uses for the printed part. */
  code: string;
  kind: ConnectorKind;
  x: number;
  y: number;
  rotation: number;
  /** Graph nodes covered by the part: one for L/T/X, two for a composite T–T connector. */
  nodes: Connector[];
  absorbed?: { panelId: string; length: number; axis: Axis };
};

export const connectorNames: Record<ConnectorKind, string> = {
  L: "Canto L",
  T: "Junção T",
  X: "Cruzamento X",
  E: "Emenda reta",
  offset: "Composto T–T",
};

export function listConnectors(analysis: Analysis): ConnectorItem[] {
  return [
    ...analysis.standaloneConnectors.map((node, index): ConnectorItem => ({
      code: `${node.kind}${index + 1}`, kind: node.kind, x: node.x, y: node.y,
      rotation: rotations[node.mask] ?? 0, nodes: [node],
    })),
    ...analysis.offsets.map((offset, index): ConnectorItem => ({
      code: `X_OFFSET${index + 1}`, kind: "offset", x: offset.x, y: offset.y, rotation: 0, nodes: [offset.a, offset.b],
      absorbed: { panelId: offset.plateId, length: offset.length, axis: offset.axis },
    })),
  ];
}
