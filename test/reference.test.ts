import { deepStrictEqual, equal, throws } from "node:assert/strict";
import { test } from "node:test";
import reference from "./fixtures/referencia-divisorias-modulares.json" with { type: "json" };
import { analyze, boundaryInset, frameInset } from "../src/geometry.ts";
import { changeType, decodeHash, encodeHash, newCell, normalizeDocument, parseDocument, updateNode } from "../src/model.ts";
import { joint } from "../src/joint.ts";
import { planPrint } from "../src/packing.ts";
import { plateOrigin, printerSettings } from "../src/three-mf.ts";

/** A referência foi calculada com os valores de fabrico antigos (A1 mini, 2 mm). */
const referenceDefaults = (input: unknown) => {
  const value = (input ?? {}) as { manufacturing?: Record<string, unknown> };
  return { ...value, manufacturing: { printer: "a1-mini", panelThickness: 2, ...value.manufacturing } };
};
/** A referência guarda parâmetros do encaixe em âncora e da estrutura oca, que deixaram de existir. */
const withStraightJoint = <T extends { manufacturing: object }>(document: T) => {
  const { panelStructure, lightweightPanels, connectorClearance, clearance, ...manufacturing } = document.manufacturing as Record<string, unknown>;
  return { ...document, manufacturing: { ...manufacturing, slotClearance: 0.15 } };
};
const DEFAULT_HASH = "#state=eyJ2ZXJzaW9uIjoxLCJzZXR0aW5ncyI6eyJ3aWR0aCI6NDM2LCJkZXB0aCI6NDgwLCJoZWlnaHQiOjUwLCJ0aGlja25lc3MiOjN9LCJsYXlvdXQiOnsiaWQiOiJyb290IiwidHlwZSI6ImgiLCJjaGlsZHJlbiI6W3siaWQiOiJsZWZ0LXN0cmlwIiwidHlwZSI6InYiLCJmaXhlZCI6ODAsImNoaWxkcmVuIjpbeyJpZCI6ImxlZnQtdG9wIiwidHlwZSI6ImNlbGwifSx7ImlkIjoibGVmdC1taWRkbGUiLCJ0eXBlIjoiY2VsbCIsImZpeGVkIjoyOTN9LHsiaWQiOiJsZWZ0LWJvdHRvbSIsInR5cGUiOiJjZWxsIiwiZml4ZWQiOjB9XX0seyJpZCI6Im1haW4tYXJlYSIsInR5cGUiOiJ2IiwiY2hpbGRyZW4iOlt7ImlkIjoidG9wLXJvdyIsInR5cGUiOiJoIiwiZml4ZWQiOjYyLCJjaGlsZHJlbiI6W3siaWQiOiJ0b3AtZW1wdHkiLCJ0eXBlIjoiY2VsbCJ9LHsiaWQiOiJ0YWJsZS1rbml2ZXMiLCJ0eXBlIjoiY2VsbCIsImZpeGVkIjoyNDAsImxhYmVsIjoiRmFjYXMgZGUgbWVzYSJ9XX0seyJpZCI6Im1haW4tcm93IiwidHlwZSI6ImgiLCJjaGlsZHJlbiI6W3siaWQiOiJkZXNzZXJ0LWFyZWEiLCJ0eXBlIjoidiIsImZpeGVkIjoyMDAsImNoaWxkcmVuIjpbeyJpZCI6ImRlc3NlcnQtc3RhY2siLCJ0eXBlIjoidiIsImNoaWxkcmVuIjpbeyJpZCI6ImRlc3NlcnQtZm9ya3MiLCJ0eXBlIjoiY2VsbCIsImxhYmVsIjoiR2FyZm9zIHNvYnJlbWVzYSJ9LHsiaWQiOiJkZXNzZXJ0LXNwb29ucyIsInR5cGUiOiJjZWxsIiwibGFiZWwiOiJDb2xoZXJlcyBzb2JyZW1lc2EifSx7ImlkIjoiZGVzc2VydC1rbml2ZXMiLCJ0eXBlIjoiY2VsbCIsImxhYmVsIjoiRmFjYXMgc29icmVtZXNhIn0seyJpZCI6ImJ1dHRlci1zcGF0dWxhIiwidHlwZSI6ImNlbGwiLCJsYWJlbCI6IkVzcMOhdHVsYSBkZSBtYW50ZWlnYSJ9XX0seyJpZCI6InNtYWxsLXNwb29ucyIsInR5cGUiOiJoIiwiZml4ZWQiOjE0MCwiY2hpbGRyZW4iOlt7ImlkIjoic21hbGwtZW1wdHkiLCJ0eXBlIjoiY2VsbCJ9LHsiaWQiOiJjb2ZmZWUtc3Bvb25zIiwidHlwZSI6ImNlbGwiLCJsYWJlbCI6IkNvbGhlcmVzIGRlIGNhZsOpIn0seyJpZCI6InRlYS1zcG9vbnMiLCJ0eXBlIjoiY2VsbCIsImxhYmVsIjoiQ29saGVyZXMgZGUgY2jDoSJ9XX1dfSx7ImlkIjoidGFibGUtYXJlYSIsInR5cGUiOiJ2IiwiZml4ZWQiOjIwMCwiY2hpbGRyZW4iOlt7ImlkIjoidGFibGUtZm9ya3MiLCJ0eXBlIjoiY2VsbCIsImxhYmVsIjoiR2FyZm9zIGRlIG1lc2EifSx7ImlkIjoidGFibGUtc3Bvb25zIiwidHlwZSI6ImNlbGwiLCJsYWJlbCI6IkNvbGhlcmVzIGRlIG1lc2EifSx7ImlkIjoiY2hpbGQta25pdmVzIiwidHlwZSI6ImNlbGwiLCJsYWJlbCI6IkZhY2FzIGluZmFudGlzIn0seyJpZCI6ImNoaWxkLWZvcmtzIiwidHlwZSI6ImNlbGwiLCJsYWJlbCI6IkdhcmZvcyBpbmZhbnRpcyJ9LHsiaWQiOiJjaGlsZC1zcG9vbnMiLCJ0eXBlIjoiY2VsbCIsImxhYmVsIjoiQ29saGVyZXMgaW5mYW50aXMifSx7ImlkIjoibG9uZy1zcG9vbnMiLCJ0eXBlIjoiY2VsbCIsImxhYmVsIjoiQ29saGVyZXMgYWxvbmdhZGFzIn1dfV19XX1dfSwibWFudWZhY3R1cmluZyI6eyJwcmludGVyIjoia29icmEteCIsInByaW50ZXJOYW1lIjoiQW55Y3ViaWMgS29icmEgWCIsImJlZFdpZHRoIjoyNjAsImJlZERlcHRoIjoyNjAsImJlZE1hcmdpbiI6NywidXNhYmxlV2lkdGgiOjI0NiwidXNhYmxlRGVwdGgiOjI0NiwicGFuZWxUaGlja25lc3MiOjEuNCwic2xvdENsZWFyYW5jZSI6MC4xNSwiY29ubmVjdG9ySGVpZ2h0Ijo1MCwiY29ubmVjdG9yTWVyZ2VEaXN0YW5jZSI6MTgsIm1pbmltdW1QYW5lbFNlZ21lbnQiOjE2fX0";

for (const { id, input, expected } of reference.cases) {
  test(`Geometria: ${id}`, () => {
    const document = normalizeDocument(referenceDefaults(input));
    const analysis = analyze(document);
    deepStrictEqual(document, withStraightJoint(expected.document));
    deepStrictEqual(analysis.cells.map(({ node, x, y, w, h }) => ({ id: node.id, x, y, w, h })), expected.cells);
    deepStrictEqual(analysis.dividers, expected.dividers);
    deepStrictEqual(analysis.junctions.filter(node => node.kind !== "E"), expected.junctions);
    // As divisórias maiores que a placa já vêm divididas; a topologia compara-se antes da divisão.
    const absorbed = new Set(analysis.offsets.map(offset => offset.plateId));
    const line = ({ x1, y1, x2, y2, length }: { x1: number; y1: number; x2: number; y2: number; length: number }) => ({ x1, y1, x2, y2, length });
    deepStrictEqual(analysis.logicalPanels.filter(panel => !absorbed.has(panel.id)).map(line), expected.panels.map(line));
    deepStrictEqual(analysis.offsets.map(({ id, plateId, x, y, length, externalMaskA, externalMaskB }) =>
      ({ id, plateId, x, y, length, externalMaskA, externalMaskB })), expected.offsets);
    equal(analysis.logicalPanels.length, expected.logicalPanelCount);
    equal(analysis.physicalConnectorCount - analysis.splices.length, expected.physicalConnectorCount);
    if (expected.planningError) throws(() => planPrint(analysis));
    else planPrint(analysis);
  });
}

test("Fragmento compatível com a referência e etiquetas Unicode", () => {
  deepStrictEqual(decodeHash(reference.defaultHash), normalizeDocument(referenceDefaults({})));
  equal(encodeHash(normalizeDocument()), DEFAULT_HASH);
  const document = parseDocument('{"layout":{"id":"root","label":"Açúcar • chá","fixed":0},"extra":{"preservar":true}}');
  deepStrictEqual(decodeHash(encodeHash(document)), document);
  throws(() => decodeHash("#state=%%%%"));
  throws(() => parseDocument("[]"));
});

test("Alterar eixo conserva filhos e remover recompõe o grupo", () => {
  const original = changeType(newCell(), "h");
  original.children![0].fixed = 0;
  const group = changeType(original, "v");
  deepStrictEqual(group.children, original.children);
  equal(group.id, original.id);
  const reduced = updateNode(group, group.children![1].id, () => undefined);
  const { layout } = normalizeDocument({ layout: reduced });
  equal(layout.children?.length, 2);
  equal(layout.children![0].fixed, 0);
  equal(layout.children![1].fixed, undefined);
});

test("Placas 3MF seguem a grelha do Bambu Studio", () => {
  deepStrictEqual(plateOrigin(0, 1, 180, 180), [0, 0]);
  deepStrictEqual(plateOrigin(1, 2, 180, 180), [216, 0]);
  deepStrictEqual(plateOrigin(2, 4, 256, 256), [0, -307.2]);
  deepStrictEqual(plateOrigin(4, 5, 256, 256), [307.2, -307.2]);
});

test("Moldura exterior opcional fecha a grelha junto às paredes", () => {
  const document = normalizeDocument();
  equal(document.manufacturing.outerFrame, undefined);
  equal(normalizeDocument({ manufacturing: { outerFrame: "sim" } }).manufacturing.outerFrame, undefined);
  const framed = normalizeDocument({ manufacturing: { outerFrame: true } });
  equal(framed.manufacturing.outerFrame, true);
  const inset = frameInset(framed.manufacturing);
  equal(inset, 2.45);
  const analysis = analyze(framed);
  const { width, depth } = framed.settings;
  // Sem pontas livres: tudo termina num conector, e os quatro cantos são L.
  equal(analysis.junctions.some(node => node.kind === "END"), false);
  const corners = analysis.junctions.filter(node => node.kind === "L");
  deepStrictEqual(corners.map(({ x, y }) => [x, y]).sort(), [[inset, inset], [inset, depth - inset], [width - inset, inset], [width - inset, depth - inset]].sort());
  for (const node of analysis.junctions) {
    equal(node.x >= inset && node.x <= width - inset && node.y >= inset && node.y <= depth - inset, true);
  }
  equal(analysis.panels.every(panel => panel.startNode !== undefined && panel.endNode !== undefined), true);
  planPrint(analysis);
});

test("Folga à parede afasta a grelha das paredes, com e sem moldura", () => {
  equal(normalizeDocument().manufacturing.wallClearance, undefined);
  equal(normalizeDocument({ manufacturing: { wallClearance: -1 } }).manufacturing.wallClearance, undefined);
  for (const outerFrame of [false, true]) {
    const document = normalizeDocument({ manufacturing: { outerFrame, wallClearance: 0.5 } });
    const inset = boundaryInset(document.manufacturing);
    equal(inset, outerFrame ? 2.95 : 0.5);
    const { width, depth } = document.settings;
    const analysis = analyze(document);
    const xs = analysis.junctions.map(node => node.x), ys = analysis.junctions.map(node => node.y);
    deepStrictEqual([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)], [inset, width - inset, inset, depth - inset]);
    equal(analysis.junctions.some(node => node.kind === "END"), !outerFrame);
  }
});

test("Divisórias maiores que a placa dividem-se em peças unidas por emendas retas", () => {
  const layout = { id: "root", type: "h", children: [{ id: "a", type: "cell" }, { id: "b", type: "v", children: [{ id: "c", type: "cell" }, { id: "d", type: "cell" }] }] };
  const document = normalizeDocument({ settings: { width: 600, depth: 520 }, layout });
  const limit = document.manufacturing.usableWidth - 4;
  const analysis = analyze(document);
  const long = analysis.logicalPanels.filter(panel => panel.length > limit);
  equal(long.length > 0, true);
  equal(analysis.splices.length, long.reduce((total, panel) => total + Math.ceil(panel.length / limit) - 1, 0));
  for (const source of long) {
    const pieces = analysis.panels.filter(panel => panel.sourceId === source.id);
    equal(pieces.length > 1 && pieces.every(piece => piece.length <= limit), true);
    equal(Math.abs(pieces.reduce((total, piece) => total + piece.length, 0) - source.length) < 0.01, true);
    for (const [a, b] of pieces.slice(1).map((piece, k) => [pieces[k], piece])) {
      const splice = analysis.splices.find(node => node.id === a.endNode)!;
      equal(a.endNode, b.startNode);
      deepStrictEqual([splice.x, splice.y], [a.x2, a.y2]);
    }
  }
  planPrint(analysis);
});

test("As divisórias são placas deitadas que cabem nas ranhuras, com folga nas pontas", () => {
  for (const outerFrame of [false, true]) {
    const analysis = analyze(normalizeDocument({ manufacturing: { outerFrame } }));
    const { inset, depth, arm, slot, body } = joint(analysis.document.manufacturing);
    deepStrictEqual([slot, body, inset, depth, arm], [1.7, 4.9, 2.45, 8, 10.45]);
    const nodes = new Map([...analysis.standaloneConnectors, ...analysis.offsets.flatMap(({ a, b }) => [a, b])].map(node => [node.id, node]));
    for (const panel of analysis.panels) {
      const ends = [panel.bodyStart, panel.length - panel.bodyStart - panel.bodyLength];
      [panel.startNode, panel.endNode].forEach((id, index) => {
        equal(Math.abs(ends[index] - (id === undefined ? 0 : inset + 0.3)) < 0.002, true);
        if (id !== undefined) equal(nodes.get(id)!.seats!.includes(panel.seat), true);
      });
      equal(panel.seat >= 3, true);
    }
    const project = planPrint(analysis);
    for (const plate of project.plates) {
      // Divisórias deitadas e conectores altos nunca partilham a placa.
      equal(new Set(plate.items.map(item => item.type === "panel")).size, 1);
      for (const item of plate.items) {
        if (item.type === "panel") equal(item.height, analysis.document.settings.height);
        equal(item.x >= project.margin && item.x + item.placedWidth <= project.bedWidth - project.margin, true);
        equal(item.y >= project.margin && item.y + item.placedHeight <= project.bedDepth - project.margin, true);
      }
    }
  }
});

test("Entre conectores próximos os braços encurtam; perto demais, o plano avisa", () => {
  const between = (fixed: number) => analyze(normalizeDocument({
    settings: { width: 200, depth: 200 }, manufacturing: { connectorMergeDistance: 0 },
    layout: { id: "r", type: "v", children: [{ id: "a", type: "cell" }, { id: "b", type: "h", fixed, children: [{ id: "c", type: "cell" }, { id: "d", type: "cell" }] }, { id: "e", type: "cell" }] },
  }));
  const close = between(16);
  const panel = close.panels.find(item => item.length === 16)!;
  equal(panel.seat, 5.4);
  planPrint(close);
  throws(() => planPrint(between(8)), /curta demais/);
});

test("A espessura arredonda para camadas inteiras e a folga antiga não passa para a ranhura", () => {
  const { manufacturing } = normalizeDocument({ manufacturing: { panelThickness: 1.3, connectorClearance: 0.4, panelJoint: "chevron" } });
  equal(manufacturing.panelThickness, 1.4);
  equal(manufacturing.slotClearance, 0.15);
  equal("connectorClearance" in manufacturing || "panelJoint" in manufacturing, false);
});

test("O 3MF declara todas as definições de processo que altera, sem brim nem suportes", () => {
  for (const printer of ["kobra-x", "a1-mini", "a1", "p1s", "x1c"] as const) {
    const project = planPrint(analyze(normalizeDocument({ manufacturing: { printer } })));
    const settings: Record<string, unknown> = printerSettings(project);
    const [process, ...others] = settings.different_settings_to_system as string[];
    const declared = process.split(";");
    for (const key of ["brim_type", "skirt_loops", "enable_support"]) equal(declared.includes(key), true);
    for (const key of declared) equal(typeof settings[key], "string");
    equal(others.length, (settings.filament_settings_id as string[]).length + 1);
    deepStrictEqual([settings.brim_type, settings.enable_support], ["no_brim", "0"]);
  }
});

test("Documentos antigos com estrutura oca passam a maciços", () => {
  const { manufacturing } = normalizeDocument({ manufacturing: { panelStructure: "honeycomb", lightweightPanels: true } });
  equal("panelStructure" in manufacturing || "lightweightPanels" in manufacturing, false);
});
