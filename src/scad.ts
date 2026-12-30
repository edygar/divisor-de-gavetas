import { type Analysis, type Connector, type Panel } from "./geometry.ts";
import { JOINT_LENGTH, type PlacedPart } from "./packing.ts";
import { profiles, spliceProfile } from "./profiles.ts";
import template from "./data/model.scad?raw";

export { profiles };

const rotations: Record<number, number> = { 3: 0, 12: 90, 6: 0, 10: 90, 9: 180, 5: 270, 14: 0, 11: 90, 13: 180, 7: 270, 15: 0 };
export const connectorRotation = (mask: number) => rotations[mask] ?? 0;
export type ViewMode = "assembly" | "exploded";

function connectorRow(connector: Connector) {
  return [connector.x, connector.y, connector.kind, connectorRotation(connector.mask)] as const;
}

const panelEnds = (p: Panel) => [p.startConnected, p.endConnected];

export function generateScad(analysis: Analysis, mode: ViewMode | "none" = "exploded") {
  const { document, panels, standaloneConnectors, offsets } = analysis;
  const m = document.manufacturing;
  const variables = {
    render_mode: mode, panel_index: 0, connector_index: 0, offset_index: 0,
    panel_height: document.settings.height, panel_thickness: m.panelThickness,
    connector_clearance: m.connectorClearance, joint_length: JOINT_LENGTH,
    base_thickness: profiles.basePanelThickness, tip_depth: profiles.tipDepth, socket_inset: profiles.socketAxisInset, connector_arm: 11.3,
    tip_profile: profiles.plateEnd, l_profile: profiles.L, t_profile: profiles.T, x_profile: profiles.X, e_profile: spliceProfile,
    panels: panels.map(p => [p.x1, p.y1, p.x2, p.y2, p.length, ...panelEnds(p), p.id]),
    connectors: standaloneConnectors.map(connectorRow),
    offsets: offsets.map(({ a, b, externalMaskA, externalMaskB }) => [connectorRow(a), connectorRow(b), externalMaskA, externalMaskB]),
  };
  const definitions = Object.entries(variables).map(([name, value]) => `${name} = ${JSON.stringify(value)};`).join("\n");
  return "// Divisórias Modulares · milímetros\n// Modos: assembly, exploded, flat, panel, connector, offset\n" + definitions + "\n\n" + template;
}

export function printBatchScad(analysis: Analysis, parts: PlacedPart[]) {
  const commands = parts.map(part => {
    const shift = part.rotated ? part.height : 0;
    const placement = `translate([${part.x + shift},${part.y},0]) rotate([0,0,${part.rotated ? 90 : 0}])`;
    if (part.type === "panel") {
      const args = [part.length, ...panelEnds(analysis.panels[part.panelIndex]), part.start, part.end, part.pieceIndex, part.pieceCount, JSON.stringify(part.id)];
      return `${placement} translate([${-part.minX},profile_lift,0]) panel_piece(${args.join(",")});`;
    }
    if (part.type === "connector") {
      const [, , kind, rotation] = connectorRow(analysis.standaloneConnectors[part.connectorIndex]);
      return `${placement} connector_model(${JSON.stringify([part.width / 2, part.height / 2, kind, rotation])});`;
    }
    const { connectorInset, minSourceX, minSourceY, offsetIndex } = part;
    return `${placement} translate([${connectorInset - minSourceX},${connectorInset - minSourceY},0]) offset_model(offsets[${offsetIndex}]);`;
  });
  return `${generateScad(analysis, "none")}\nunion() {\n  ${commands.join("\n  ")}\n}\n`;
}
