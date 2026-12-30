import demo from "./data/demo.json" with { type: "json" };

/**
 * `bedslinger`: a cama move-se em Y. As divisórias, altas e finas, ficam com o comprimento em Y
 * para que a aceleração da cama as empurre no sentido rígido e não as faça abanar.
 */
export const printers = {
  "kobra-x": { name: "Anycubic Kobra X", width: 260, depth: 260, height: 260, margin: 7, bedslinger: true, slicer: "Anycubic Slicer Next" },
  "a1-mini": { name: "Bambu Lab A1 mini", width: 180, depth: 180, height: 180, margin: 4, bedslinger: true, slicer: "Bambu Studio" },
  a1: { name: "Bambu Lab A1", width: 256, depth: 256, height: 256, margin: 5, bedslinger: true, slicer: "Bambu Studio" },
  p1s: { name: "Bambu Lab P1S", width: 256, depth: 256, height: 256, margin: 5, bedslinger: false, slicer: "Bambu Studio" },
  x1c: { name: "Bambu Lab X1 Carbon", width: 256, depth: 256, height: 256, margin: 5, bedslinger: false, slicer: "Bambu Studio" },
} as const;

export const nodeNames = { cell: "Compartimento", h: "Linhas", v: "Colunas" } as const;
export const jointNames = { chevron: "Emenda em chevron", connector: "Conector de emenda" } as const;
export type PanelJoint = keyof typeof jointNames;
export type NodeType = keyof typeof nodeNames;
export type Printer = keyof typeof printers;
type Extra = Record<string, unknown>;

export type LayoutNode = Extra & {
  id: string;
  type: NodeType;
  label?: string;
  fixed?: number;
  children?: LayoutNode[];
};

const defaultSettings = { width: 436, depth: 480, height: 50, thickness: 3 };
/** Valores de fabrico de um projeto novo. */
export const defaultManufacturing = { printer: "kobra-x", panelThickness: 1.3, connectorClearance: 0.4 } as const;
export type Dimension = keyof typeof defaultSettings;
export type Settings = Extra & typeof defaultSettings;
export type Manufacturing = Extra & {
  printer: Printer;
  printerName: string;
  bedWidth: number;
  bedDepth: number;
  bedMargin: number;
  usableWidth: number;
  usableDepth: number;
  panelThickness: number;
  connectorClearance: number;
  connectorHeight: number;
  connectorMergeDistance: number;
  minimumPanelSegment: number;
  /** Moldura exterior encostada às paredes da gaveta. Opcional; ausente equivale a desligada. */
  outerFrame?: boolean;
  /** Folga entre a grelha e cada parede da gaveta, em mm. Opcional; ausente equivale a 0. */
  wallClearance?: number;
  /** Como se unem as peças de uma divisória maior que a placa. Opcional; ausente equivale a "chevron". */
  panelJoint?: PanelJoint;
};

export type ProjectDocument = Extra & {
  version: 1;
  settings: Settings;
  layout: LayoutNode;
  manufacturing: Manufacturing;
};

export const newCell = (): LayoutNode => ({ id: crypto.randomUUID?.() ?? Math.random().toString(36).slice(2), type: "cell" });
const fields = (value: unknown): Extra => value && typeof value === "object" && !Array.isArray(value) ? value as Extra : {};
const bounded = (value: unknown, fallback: number, min: number) => {
  const parsed = Number(value ?? fallback);
  return Math.max(min, Number.isFinite(parsed) ? parsed : fallback);
};

function normalizeNode(value: unknown): LayoutNode {
  const data = fields(value);
  const type = data.type === "h" || data.type === "v" ? data.type : "cell";
  const node = { ...data, id: data.id ? String(data.id) : newCell().id, type } as LayoutNode;
  const fixed = Number(data.fixed);
  if (Number.isFinite(fixed) && fixed >= 0) node.fixed = fixed;
  else delete node.fixed;
  if (type === "cell") delete node.children;
  else {
    node.children = Array.isArray(data.children) ? data.children.map(normalizeNode) : [];
    if (node.children.length < 2) node.children.push(newCell());
  }
  return node;
}

export function normalizeDocument(value: unknown = {}): ProjectDocument {
  const input = fields(value);
  const settings = { ...defaultSettings, ...fields(input.settings) };
  for (const key of Object.keys(defaultSettings) as Dimension[]) {
    const number = Number(settings[key]);
    settings[key] = Math.max(1, (Number.isFinite(number) && number) || defaultSettings[key]);
  }
  const raw = fields(input.manufacturing);
  const printer = typeof raw.printer === "string" && Object.hasOwn(printers, raw.printer) ? raw.printer as Printer : defaultManufacturing.printer;
  const preset = printers[printer];
  const bedWidth = bounded(raw.bedWidth, preset.width, 1);
  const bedDepth = bounded(raw.bedDepth, preset.depth, 1);
  const bedMargin = bounded(raw.bedMargin, preset.margin, 0);
  const document: ProjectDocument = {
    ...input,
    version: 1,
    settings,
    layout: normalizeNode(input.layout || demo),
    manufacturing: {
      ...raw,
      printer,
      printerName: preset.name,
      bedWidth,
      bedDepth,
      bedMargin,
      usableWidth: Math.max(1, bedWidth - 2 * bedMargin),
      usableDepth: Math.max(1, bedDepth - 2 * bedMargin),
      panelThickness: bounded(raw.panelThickness, defaultManufacturing.panelThickness, 0.5),
      connectorClearance: bounded(raw.connectorClearance ?? raw.clearance, defaultManufacturing.connectorClearance, 0),
      connectorHeight: settings.height,
      connectorMergeDistance: bounded(raw.connectorMergeDistance, 18, 0),
      minimumPanelSegment: bounded(raw.minimumPanelSegment, 16, 0),
    },
  };
  // As divisórias são sempre maciças; o enchimento fica a cargo da fatiadora.
  delete document.manufacturing.panelStructure;
  delete document.manufacturing.lightweightPanels;
  // Só fica no documento quando ligada, para manter intactos os documentos de referência.
  if (raw.outerFrame !== true) delete document.manufacturing.outerFrame;
  if (raw.panelJoint !== "connector") delete document.manufacturing.panelJoint;
  const wallClearance = Number(raw.wallClearance);
  if (Number.isFinite(wallClearance) && wallClearance > 0) document.manufacturing.wallClearance = Math.min(20, Math.round(wallClearance * 1000) / 1000);
  else delete document.manufacturing.wallClearance;
  return document;
}

export function encodeHash(document: ProjectDocument) {
  const bytes = new TextEncoder().encode(JSON.stringify(document));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return "#state=" + btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

export function decodeHash(hash: string) {
  if (!hash.startsWith("#state=")) return;
  const encoded = hash.slice(7).replaceAll("-", "+").replaceAll("_", "/");
  const bytes = Uint8Array.from(atob(encoded.padEnd(Math.ceil(encoded.length / 4) * 4, "=")), character => character.charCodeAt(0));
  return parseDocument(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
}

export function parseDocument(text: string) {
  const value: unknown = JSON.parse(text);
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("O documento deve ser um objeto.");
  return normalizeDocument(value);
}

export function updateNode(root: LayoutNode, id: string, update: (node: LayoutNode) => LayoutNode | undefined): LayoutNode | undefined {
  if (root.id === id) return update(root);
  if (!root.children) return root;
  return { ...root, children: root.children.flatMap(child => updateNode(child, id, update) ?? []) };
}

export function changeType(node: LayoutNode, type: NodeType): LayoutNode {
  if (type === node.type) return node;
  if (type === "cell") {
    const cell = { ...node, type };
    delete cell.children;
    return cell;
  }
  return { ...node, type, children: node.children ?? [newCell(), newCell()] };
}
