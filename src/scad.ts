import { type Analysis, type Connector, type Panel } from "./geometry.ts";
import { wallMode } from "./model.ts";
import { WALL, wallInset } from "./wall.ts";
import { JOINT_LENGTH, type PlacedPart } from "./packing.ts";
import reference from "./data/profiles.json" with { type: "json" };
import template from "./data/model.scad?raw";

type Point = [number, number];
/**
 * Os perfis L e T de referência estão deslocados do eixo da junção: os canais dos braços
 * ficam descentrados (0,35 mm no T a 2 mm) e as divisórias entram com interferência.
 * Medido pelas arestas do canal na boca de cada braço; depois disto todos os braços
 * terminam a 10,954, como no X.
 */
const profileShift: Record<"L" | "T", Point> = { L: [0.4252, 0.1225], T: [0.3492, 0.2796] };
const recenter = (points: number[][], [dx, dy]: Point) =>
  points.map(([x, y]) => [Math.round((x - dx) * 1e4) / 1e4, Math.round((y - dy) * 1e4) / 1e4]);
/**
 * Com o recuo de referência (3,10) os ombros da ponta em âncora sobrepõem-se ~0,25 mm aos
 * da cavidade e a peça, que entra a deslizar na vertical, não encaixa. A 2,77 a ponta fica
 * centrada entre o fundo da cavidade (2,70) e os ombros; a folga de encaixe soma-se a isto.
 */
const SEATED_SOCKET_INSET = 2.77;
export const profiles = {
  ...reference,
  socketAxisInset: SEATED_SOCKET_INSET,
  L: recenter(reference.L, profileShift.L),
  T: recenter(reference.T, profileShift.T),
};
const rotations: Record<number, number> = { 6: 0, 10: 90, 9: 180, 5: 270, 14: 0, 11: 90, 13: 180, 7: 270, 15: 0 };
export const connectorRotation = (mask: number) => rotations[mask] ?? 0;
export type ViewMode = "assembly" | "exploded";

function connectorRow(connector: Connector) {
  return [connector.x, connector.y, connector.kind, connectorRotation(connector.mask)] as const;
}

/** Tipo de cada ponta para o SCAD: 0 livre, 1 conector, 2 sapata de parede. */
const endKind = (connected: boolean, wall: boolean) => wall ? 2 : connected ? 1 : 0;
const panelEnds = (p: Panel) => [endKind(p.startConnected, p.startWall), endKind(p.endConnected, p.endWall)];

export function generateScad(analysis: Analysis, mode: ViewMode | "none" = "exploded") {
  const { document, panels, standaloneConnectors, offsets, wallConnectors } = analysis;
  const m = document.manufacturing;
  const variables = {
    render_mode: mode, panel_index: 0, connector_index: 0, offset_index: 0,
    panel_height: document.settings.height, panel_thickness: m.panelThickness,
    panel_structure: m.panelStructure, connector_clearance: m.connectorClearance, joint_length: JOINT_LENGTH,
    base_thickness: profiles.basePanelThickness, tip_depth: profiles.tipDepth, socket_inset: profiles.socketAxisInset, connector_arm: 11.3,
    tip_profile: profiles.plateEnd, l_profile: profiles.L, t_profile: profiles.T, x_profile: profiles.X,
    wall_spring: wallMode(m) === "spring", wall_inset: wallInset(m), wall_plate: WALL.plate, wall_preload: WALL.preload,
    wall_leaf: WALL.leaf, wall_boss_wall: WALL.bossWall, wall_collar: WALL.collar,
    panels: panels.map(p => [p.x1, p.y1, p.x2, p.y2, p.length, ...panelEnds(p), p.id]),
    connectors: standaloneConnectors.map(connectorRow),
    offsets: offsets.map(({ a, b }) => [connectorRow(a), connectorRow(b)]),
    walls: wallConnectors.map(({ x, y, rotation, half }) => [x, y, rotation, half]),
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
    if (part.type === "wall") return `${placement} translate([${-part.minX},${part.half},0]) wall_model([0,0,0,${part.half}]);`;
    const { connectorInset, minSourceX, minSourceY, offsetIndex } = part;
    return `${placement} translate([${connectorInset - minSourceX},${connectorInset - minSourceY},0]) offset_model(offsets[${offsetIndex}]);`;
  });
  return `${generateScad(analysis, "none")}\nunion() {\n  ${commands.join("\n  ")}\n}\n`;
}
