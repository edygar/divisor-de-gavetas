import { deepStrictEqual, equal, throws } from "node:assert/strict";
import { test } from "node:test";
import reference from "./fixtures/referencia-divisorias-modulares.json" with { type: "json" };
import { analyze, boundaryInset, frameInset } from "../src/geometry.ts";
import { changeType, decodeHash, encodeHash, newCell, normalizeDocument, parseDocument, updateNode } from "../src/model.ts";
import { planPrint } from "../src/packing.ts";
import { plateOrigin, printerSettings } from "../src/three-mf.ts";

/** A referência foi calculada com os valores de fabrico antigos (A1 mini, 2 mm, folga 0,2). */
const referenceDefaults = (input: unknown) => {
  const value = (input ?? {}) as { manufacturing?: Record<string, unknown> };
  const m = value.manufacturing ?? {};
  return { ...value, manufacturing: { printer: "a1-mini", panelThickness: 2,
    ...(m.clearance === undefined ? { connectorClearance: 0.2 } : {}), ...m } };
};
/** A referência ainda guardava a estrutura da divisória, que deixou de existir: são sempre maciças. */
const withoutStructure = <T extends { manufacturing: object }>(document: T) => {
  const { panelStructure, lightweightPanels, ...manufacturing } = document.manufacturing as Record<string, unknown>;
  return { ...document, manufacturing };
};
const DEFAULT_HASH = "#state=eyJ2ZXJzaW9uIjoxLCJzZXR0aW5ncyI6eyJ3aWR0aCI6NDM2LCJkZXB0aCI6NDgwLCJoZWlnaHQiOjUwLCJ0aGlja25lc3MiOjN9LCJsYXlvdXQiOnsiaWQiOiJyb290IiwidHlwZSI6ImgiLCJjaGlsZHJlbiI6W3siaWQiOiJsZWZ0LXN0cmlwIiwidHlwZSI6InYiLCJmaXhlZCI6ODAsImNoaWxkcmVuIjpbeyJpZCI6ImxlZnQtdG9wIiwidHlwZSI6ImNlbGwifSx7ImlkIjoibGVmdC1taWRkbGUiLCJ0eXBlIjoiY2VsbCIsImZpeGVkIjoyOTN9LHsiaWQiOiJsZWZ0LWJvdHRvbSIsInR5cGUiOiJjZWxsIiwiZml4ZWQiOjB9XX0seyJpZCI6Im1haW4tYXJlYSIsInR5cGUiOiJ2IiwiY2hpbGRyZW4iOlt7ImlkIjoidG9wLXJvdyIsInR5cGUiOiJoIiwiZml4ZWQiOjYyLCJjaGlsZHJlbiI6W3siaWQiOiJ0b3AtZW1wdHkiLCJ0eXBlIjoiY2VsbCJ9LHsiaWQiOiJ0YWJsZS1rbml2ZXMiLCJ0eXBlIjoiY2VsbCIsImZpeGVkIjoyNDAsImxhYmVsIjoiRmFjYXMgZGUgbWVzYSJ9XX0seyJpZCI6Im1haW4tcm93IiwidHlwZSI6ImgiLCJjaGlsZHJlbiI6W3siaWQiOiJkZXNzZXJ0LWFyZWEiLCJ0eXBlIjoidiIsImZpeGVkIjoyMDAsImNoaWxkcmVuIjpbeyJpZCI6ImRlc3NlcnQtc3RhY2siLCJ0eXBlIjoidiIsImNoaWxkcmVuIjpbeyJpZCI6ImRlc3NlcnQtZm9ya3MiLCJ0eXBlIjoiY2VsbCIsImxhYmVsIjoiR2FyZm9zIHNvYnJlbWVzYSJ9LHsiaWQiOiJkZXNzZXJ0LXNwb29ucyIsInR5cGUiOiJjZWxsIiwibGFiZWwiOiJDb2xoZXJlcyBzb2JyZW1lc2EifSx7ImlkIjoiZGVzc2VydC1rbml2ZXMiLCJ0eXBlIjoiY2VsbCIsImxhYmVsIjoiRmFjYXMgc29icmVtZXNhIn0seyJpZCI6ImJ1dHRlci1zcGF0dWxhIiwidHlwZSI6ImNlbGwiLCJsYWJlbCI6IkVzcMOhdHVsYSBkZSBtYW50ZWlnYSJ9XX0seyJpZCI6InNtYWxsLXNwb29ucyIsInR5cGUiOiJoIiwiZml4ZWQiOjE0MCwiY2hpbGRyZW4iOlt7ImlkIjoic21hbGwtZW1wdHkiLCJ0eXBlIjoiY2VsbCJ9LHsiaWQiOiJjb2ZmZWUtc3Bvb25zIiwidHlwZSI6ImNlbGwiLCJsYWJlbCI6IkNvbGhlcmVzIGRlIGNhZsOpIn0seyJpZCI6InRlYS1zcG9vbnMiLCJ0eXBlIjoiY2VsbCIsImxhYmVsIjoiQ29saGVyZXMgZGUgY2jDoSJ9XX1dfSx7ImlkIjoidGFibGUtYXJlYSIsInR5cGUiOiJ2IiwiZml4ZWQiOjIwMCwiY2hpbGRyZW4iOlt7ImlkIjoidGFibGUtZm9ya3MiLCJ0eXBlIjoiY2VsbCIsImxhYmVsIjoiR2FyZm9zIGRlIG1lc2EifSx7ImlkIjoidGFibGUtc3Bvb25zIiwidHlwZSI6ImNlbGwiLCJsYWJlbCI6IkNvbGhlcmVzIGRlIG1lc2EifSx7ImlkIjoiY2hpbGQta25pdmVzIiwidHlwZSI6ImNlbGwiLCJsYWJlbCI6IkZhY2FzIGluZmFudGlzIn0seyJpZCI6ImNoaWxkLWZvcmtzIiwidHlwZSI6ImNlbGwiLCJsYWJlbCI6IkdhcmZvcyBpbmZhbnRpcyJ9LHsiaWQiOiJjaGlsZC1zcG9vbnMiLCJ0eXBlIjoiY2VsbCIsImxhYmVsIjoiQ29saGVyZXMgaW5mYW50aXMifSx7ImlkIjoibG9uZy1zcG9vbnMiLCJ0eXBlIjoiY2VsbCIsImxhYmVsIjoiQ29saGVyZXMgYWxvbmdhZGFzIn1dfV19XX1dfSwibWFudWZhY3R1cmluZyI6eyJwcmludGVyIjoia29icmEteCIsInByaW50ZXJOYW1lIjoiQW55Y3ViaWMgS29icmEgWCIsImJlZFdpZHRoIjoyNjAsImJlZERlcHRoIjoyNjAsImJlZE1hcmdpbiI6NywidXNhYmxlV2lkdGgiOjI0NiwidXNhYmxlRGVwdGgiOjI0NiwicGFuZWxUaGlja25lc3MiOjEuMywiY29ubmVjdG9yQ2xlYXJhbmNlIjowLjQsImNvbm5lY3RvckhlaWdodCI6NTAsImNvbm5lY3Rvck1lcmdlRGlzdGFuY2UiOjE4LCJtaW5pbXVtUGFuZWxTZWdtZW50IjoxNn19";

for (const { id, input, expected } of reference.cases) {
  test(`Geometria e plano de impressão: ${id}`, () => {
    const document = normalizeDocument(referenceDefaults(input));
    const analysis = analyze(document);
    deepStrictEqual(document, withoutStructure(expected.document));
    deepStrictEqual(analysis.cells.map(({ node, x, y, w, h }) => ({ id: node.id, x, y, w, h })), expected.cells);
    deepStrictEqual(analysis.dividers, expected.dividers);
    deepStrictEqual(analysis.junctions, expected.junctions);
    deepStrictEqual(analysis.panels.map(({ id, sourceId, x1, y1, x2, y2, length, fit, pieceCount }) =>
      ({ id, sourceId, x1, y1, x2, y2, length, fit, pieceCount })), expected.panels);
    deepStrictEqual(analysis.offsets.map(({ id, plateId, x, y, length, externalMaskA, externalMaskB }) =>
      ({ id, plateId, x, y, length, externalMaskA, externalMaskB })), expected.offsets);
    equal(analysis.logicalPanels.length, expected.logicalPanelCount);
    equal(analysis.physicalConnectorCount, expected.physicalConnectorCount);
    if (expected.planningError) throws(() => planPrint(analysis, false), { message: expected.planningError });
    // A referência rodava as divisórias livremente, sem as alinhar com o movimento da cama.
    else deepStrictEqual(planPrint(analysis, false), expected.project);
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
  equal(inset, 2.6);
  const analysis = analyze(framed);
  const { width, depth } = framed.settings;
  // Sem pontas livres: tudo termina num conector, e os quatro cantos são L.
  equal(analysis.junctions.some(node => node.kind === "END"), false);
  const corners = analysis.junctions.filter(node => node.kind === "L");
  deepStrictEqual(corners.map(({ x, y }) => [x, y]).sort(), [[inset, inset], [inset, depth - inset], [width - inset, inset], [width - inset, depth - inset]].sort());
  for (const node of analysis.junctions) {
    equal(node.x >= inset && node.x <= width - inset && node.y >= inset && node.y <= depth - inset, true);
  }
  equal(analysis.panels.every(panel => panel.startConnected && panel.endConnected), true);
  planPrint(analysis);
});

test("Folga à parede afasta a grelha das paredes, com e sem moldura", () => {
  equal(normalizeDocument().manufacturing.wallClearance, undefined);
  equal(normalizeDocument({ manufacturing: { wallClearance: -1 } }).manufacturing.wallClearance, undefined);
  for (const outerFrame of [false, true]) {
    const document = normalizeDocument({ manufacturing: { outerFrame, wallClearance: 0.5 } });
    const inset = boundaryInset(document.manufacturing);
    equal(inset, outerFrame ? 3.1 : 0.5);
    const { width, depth } = document.settings;
    const analysis = analyze(document);
    const xs = analysis.junctions.map(node => node.x), ys = analysis.junctions.map(node => node.y);
    deepStrictEqual([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)], [inset, width - inset, inset, depth - inset]);
    equal(analysis.junctions.some(node => node.kind === "END"), !outerFrame);
  }
});

test("Conector de emenda divide divisórias maiores que a placa em peças com emenda reta", () => {
  equal(normalizeDocument().manufacturing.panelJoint, undefined);
  equal(normalizeDocument({ manufacturing: { panelJoint: "outra" } }).manufacturing.panelJoint, undefined);
  // Gaveta de 600 × 520 com uma linha a meio e duas colunas: divisórias de 600 e 520 mm.
  const layout = { id: "root", type: "h", children: [{ id: "a", type: "cell" }, { id: "b", type: "v", children: [{ id: "c", type: "cell" }, { id: "d", type: "cell" }] }] };
  const input = { settings: { width: 600, depth: 520 }, layout };
  const chevron = analyze(normalizeDocument(input));
  const document = normalizeDocument({ ...input, manufacturing: { panelJoint: "connector" } });
  const analysis = analyze(document);
  const long = chevron.panels.filter(panel => panel.length > document.manufacturing.usableWidth - 4);
  equal(long.length > 0, true);
  equal(analysis.splices.length, long.reduce((total, panel) => total + Math.ceil(panel.length / (document.manufacturing.usableWidth - 4)) - 1, 0));
  for (const source of long) {
    const pieces = analysis.panels.filter(panel => panel.sourceId === source.sourceId);
    equal(pieces.length > 1, true);
    equal(pieces.every(piece => piece.fit.fits && piece.length <= document.manufacturing.usableWidth - 4), true);
    equal(Math.abs(pieces.reduce((total, piece) => total + piece.length, 0) - source.length) < 0.01, true);
    // As pontas interiores encaixam numa emenda que fica exatamente no corte.
    for (const [a, b] of pieces.slice(1).map((piece, k) => [pieces[k], piece])) {
      equal(a.endConnected && b.startConnected, true);
      equal(analysis.splices.some(node => node.x === a.x2 && node.y === a.y2 && node.x === b.x1 && node.y === b.y1), true);
    }
  }
  const project = planPrint(analysis);
  equal(project.panelPieceCount, analysis.panels.length);
  equal(project.connectorCount, analysis.physicalConnectorCount);
});

test("Impressoras com cama móvel dispõem as divisórias ao comprido em Y", () => {
  for (const [printer, aligned] of [["kobra-x", true], ["a1", true], ["a1-mini", true], ["p1s", false]] as const) {
    const project = planPrint(analyze(normalizeDocument({ manufacturing: { printer } })));
    const panels = project.plates.flatMap(plate => plate.items).filter(item => item.type === "panel");
    equal(panels.every(item => item.rotated), aligned);
    for (const item of project.plates.flatMap(plate => plate.items)) {
      equal(item.x >= project.margin && item.x + item.placedWidth <= project.bedWidth - project.margin, true);
      equal(item.y >= project.margin && item.y + item.placedHeight <= project.bedDepth - project.margin, true);
    }
  }
  // Numa cama pouco profunda, o que não cabe em Y continua a ser colocado em X.
  const shallow = planPrint(analyze(normalizeDocument({ manufacturing: { bedDepth: 120 } })));
  equal(shallow.plates.flatMap(plate => plate.items).some(item => item.type === "panel" && !item.rotated), true);
});

test("O 3MF declara todas as definições de processo que altera e mantém o brim na placa", () => {
  for (const printer of ["kobra-x", "a1-mini", "a1", "p1s", "x1c"] as const) {
    const project = planPrint(analyze(normalizeDocument({ manufacturing: { printer } })));
    const settings: Record<string, unknown> = printerSettings(project);
    const [process, ...others] = settings.different_settings_to_system as string[];
    const declared = process.split(";");
    for (const key of ["brim_type", "brim_width", "brim_object_gap", "skirt_loops", "enable_support"]) equal(declared.includes(key), true);
    for (const key of declared) equal(typeof settings[key], "string");
    equal(others.length, (settings.filament_settings_id as string[]).length + 1);
    equal(Number(settings.brim_width) < project.margin + project.gap / 2, true);
  }
});

test("Documentos antigos com estrutura oca passam a maciços", () => {
  const { manufacturing } = normalizeDocument({ manufacturing: { panelStructure: "honeycomb", lightweightPanels: true } });
  equal("panelStructure" in manufacturing || "lightweightPanels" in manufacturing, false);
});
