import type { Analysis, Connector } from "./geometry.ts";
import { joint } from "./joint.ts";
import type { PlacedPart } from "./packing.ts";
import template from "./data/model.scad?raw";

export type ViewMode = "assembly" | "exploded";

const connectorRow = ({ x, y, mask, seats }: Connector) => [x, y, mask, seats];

export function generateScad(analysis: Analysis, mode: ViewMode | "none" = "exploded") {
  const { document, panels, standaloneConnectors, offsets } = analysis;
  const m = document.manufacturing;
  const { slot, body, inset, flare } = joint(m);
  const variables = {
    render_mode: mode, panel_index: 0, connector_index: 0, offset_index: 0,
    panel_height: document.settings.height, panel_thickness: m.panelThickness,
    slot_width: slot, body_width: body, slot_inset: inset, slot_flare: flare,
    panels: panels.map(p => [p.x1, p.y1, p.x2, p.y2, p.bodyStart, p.bodyLength, p.id]),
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
    if (part.type === "panel") return `${placement} flat_panel(${part.width},${JSON.stringify(part.id)});`;
    if (part.type === "offset") return `${placement} translate([${part.originX},${part.originY},0]) offset_model(offsets[${part.offsetIndex}]);`;
    const node = analysis.standaloneConnectors[part.connectorIndex];
    if (node.kind === "E") return `${placement} upright_splice(${JSON.stringify(node.seats)});`;
    return `${placement} connector_model(${JSON.stringify([part.width / 2, part.height / 2, node.mask, node.seats])});`;
  });
  return `${generateScad(analysis, "none")}\nunion() {\n  ${commands.join("\n  ")}\n}\n`;
}
