import type { Analysis, Axis, Connector, Junction } from "./geometry.ts";
import { connectorRotation } from "./scad.ts";

export type ConnectorKind = Connector["kind"] | "offset" | "W";
export type ConnectorItem = {
  /** Same identifier the 3MF project uses for the printed part. */
  code: string;
  kind: ConnectorKind;
  x: number;
  y: number;
  rotation: number;
  /** Graph nodes covered by the part: one for L/T/X, two for a composite T–T connector. */
  nodes: Junction[];
  absorbed?: { panelId: string; length: number; axis: Axis };
};

export const connectorNames: Record<ConnectorKind, string> = {
  L: "Canto L",
  T: "Junção T",
  X: "Cruzamento X",
  offset: "Composto T–T",
  W: "Sapata de parede",
};

export function listConnectors(analysis: Analysis): ConnectorItem[] {
  return [
    ...analysis.standaloneConnectors.map((node, index): ConnectorItem => ({
      code: `${node.kind}${index + 1}`, kind: node.kind, x: node.x, y: node.y,
      rotation: connectorRotation(node.mask), nodes: [node],
    })),
    ...analysis.offsets.map((offset, index): ConnectorItem => ({
      code: `X_OFFSET${index + 1}`, kind: "offset", x: offset.x, y: offset.y, rotation: 0, nodes: [offset.a, offset.b],
      absorbed: { panelId: offset.plateId, length: offset.length, axis: offset.axis },
    })),
    ...analysis.wallConnectors.map((wall, index): ConnectorItem => ({
      code: `W${index + 1}`, kind: "W", x: wall.x, y: wall.y, rotation: wall.rotation, nodes: [wall.node],
    })),
  ];
}
