import { deepStrictEqual, equal, throws } from "node:assert/strict";
import { test } from "node:test";
import reference from "./fixtures/referencia-divisorias-modulares.json" with { type: "json" };
import { analyze } from "../src/geometry.ts";
import { changeType, decodeHash, encodeHash, newCell, normalizeDocument, parseDocument, updateNode, type ProjectDocument } from "../src/model.ts";
import { planPrint } from "../src/packing.ts";
import { plateOrigin } from "../src/three-mf.ts";

const withWalls = (document: ProjectDocument, wallConnectors: "spring" | "plate" = "spring"): ProjectDocument =>
  ({ ...document, manufacturing: { ...document.manufacturing, wallConnectors } });

/** A referência foi calculada com os valores de fabrico antigos (A1 mini, 2 mm, folga 0,2). */
const referenceDefaults = (input: unknown) => {
  const value = (input ?? {}) as { manufacturing?: Record<string, unknown> };
  const m = value.manufacturing ?? {};
  return { ...value, manufacturing: { printer: "a1-mini", panelThickness: 2,
    ...(m.clearance === undefined ? { connectorClearance: 0.2 } : {}), ...m } };
};
const DEFAULT_HASH = "#state=eyJ2ZXJzaW9uIjoxLCJzZXR0aW5ncyI6eyJ3aWR0aCI6NDM2LCJkZXB0aCI6NDgwLCJoZWlnaHQiOjUwLCJ0aGlja25lc3MiOjN9LCJsYXlvdXQiOnsiaWQiOiJyb290IiwidHlwZSI6ImgiLCJjaGlsZHJlbiI6W3siaWQiOiJsZWZ0LXN0cmlwIiwidHlwZSI6InYiLCJmaXhlZCI6ODAsImNoaWxkcmVuIjpbeyJpZCI6ImxlZnQtdG9wIiwidHlwZSI6ImNlbGwifSx7ImlkIjoibGVmdC1taWRkbGUiLCJ0eXBlIjoiY2VsbCIsImZpeGVkIjoyOTN9LHsiaWQiOiJsZWZ0LWJvdHRvbSIsInR5cGUiOiJjZWxsIiwiZml4ZWQiOjB9XX0seyJpZCI6Im1haW4tYXJlYSIsInR5cGUiOiJ2IiwiY2hpbGRyZW4iOlt7ImlkIjoidG9wLXJvdyIsInR5cGUiOiJoIiwiZml4ZWQiOjYyLCJjaGlsZHJlbiI6W3siaWQiOiJ0b3AtZW1wdHkiLCJ0eXBlIjoiY2VsbCJ9LHsiaWQiOiJ0YWJsZS1rbml2ZXMiLCJ0eXBlIjoiY2VsbCIsImZpeGVkIjoyNDAsImxhYmVsIjoiRmFjYXMgZGUgbWVzYSJ9XX0seyJpZCI6Im1haW4tcm93IiwidHlwZSI6ImgiLCJjaGlsZHJlbiI6W3siaWQiOiJkZXNzZXJ0LWFyZWEiLCJ0eXBlIjoidiIsImZpeGVkIjoyMDAsImNoaWxkcmVuIjpbeyJpZCI6ImRlc3NlcnQtc3RhY2siLCJ0eXBlIjoidiIsImNoaWxkcmVuIjpbeyJpZCI6ImRlc3NlcnQtZm9ya3MiLCJ0eXBlIjoiY2VsbCIsImxhYmVsIjoiR2FyZm9zIHNvYnJlbWVzYSJ9LHsiaWQiOiJkZXNzZXJ0LXNwb29ucyIsInR5cGUiOiJjZWxsIiwibGFiZWwiOiJDb2xoZXJlcyBzb2JyZW1lc2EifSx7ImlkIjoiZGVzc2VydC1rbml2ZXMiLCJ0eXBlIjoiY2VsbCIsImxhYmVsIjoiRmFjYXMgc29icmVtZXNhIn0seyJpZCI6ImJ1dHRlci1zcGF0dWxhIiwidHlwZSI6ImNlbGwiLCJsYWJlbCI6IkVzcMOhdHVsYSBkZSBtYW50ZWlnYSJ9XX0seyJpZCI6InNtYWxsLXNwb29ucyIsInR5cGUiOiJoIiwiZml4ZWQiOjE0MCwiY2hpbGRyZW4iOlt7ImlkIjoic21hbGwtZW1wdHkiLCJ0eXBlIjoiY2VsbCJ9LHsiaWQiOiJjb2ZmZWUtc3Bvb25zIiwidHlwZSI6ImNlbGwiLCJsYWJlbCI6IkNvbGhlcmVzIGRlIGNhZsOpIn0seyJpZCI6InRlYS1zcG9vbnMiLCJ0eXBlIjoiY2VsbCIsImxhYmVsIjoiQ29saGVyZXMgZGUgY2jDoSJ9XX1dfSx7ImlkIjoidGFibGUtYXJlYSIsInR5cGUiOiJ2IiwiZml4ZWQiOjIwMCwiY2hpbGRyZW4iOlt7ImlkIjoidGFibGUtZm9ya3MiLCJ0eXBlIjoiY2VsbCIsImxhYmVsIjoiR2FyZm9zIGRlIG1lc2EifSx7ImlkIjoidGFibGUtc3Bvb25zIiwidHlwZSI6ImNlbGwiLCJsYWJlbCI6IkNvbGhlcmVzIGRlIG1lc2EifSx7ImlkIjoiY2hpbGQta25pdmVzIiwidHlwZSI6ImNlbGwiLCJsYWJlbCI6IkZhY2FzIGluZmFudGlzIn0seyJpZCI6ImNoaWxkLWZvcmtzIiwidHlwZSI6ImNlbGwiLCJsYWJlbCI6IkdhcmZvcyBpbmZhbnRpcyJ9LHsiaWQiOiJjaGlsZC1zcG9vbnMiLCJ0eXBlIjoiY2VsbCIsImxhYmVsIjoiQ29saGVyZXMgaW5mYW50aXMifSx7ImlkIjoibG9uZy1zcG9vbnMiLCJ0eXBlIjoiY2VsbCIsImxhYmVsIjoiQ29saGVyZXMgYWxvbmdhZGFzIn1dfV19XX1dfSwibWFudWZhY3R1cmluZyI6eyJwcmludGVyIjoiYTEiLCJwcmludGVyTmFtZSI6IkJhbWJ1IExhYiBBMSIsImJlZFdpZHRoIjoyNTYsImJlZERlcHRoIjoyNTYsImJlZE1hcmdpbiI6NSwidXNhYmxlV2lkdGgiOjI0NiwidXNhYmxlRGVwdGgiOjI0NiwicGFuZWxUaGlja25lc3MiOjEuMywiY29ubmVjdG9yQ2xlYXJhbmNlIjowLjQsImNvbm5lY3RvckhlaWdodCI6NTAsImNvbm5lY3Rvck1lcmdlRGlzdGFuY2UiOjE4LCJtaW5pbXVtUGFuZWxTZWdtZW50IjoxNiwicGFuZWxTdHJ1Y3R1cmUiOiJzb2xpZCIsImxpZ2h0d2VpZ2h0UGFuZWxzIjpmYWxzZX19";

for (const { id, input, expected } of reference.cases) {
  test(`Geometria e plano de impressão: ${id}`, () => {
    const document = normalizeDocument(referenceDefaults(input));
    const analysis = analyze(document);
    deepStrictEqual(document, expected.document);
    deepStrictEqual(analysis.cells.map(({ node, x, y, w, h }) => ({ id: node.id, x, y, w, h })), expected.cells);
    deepStrictEqual(analysis.dividers, expected.dividers);
    deepStrictEqual(analysis.junctions, expected.junctions);
    deepStrictEqual(analysis.panels.map(({ id, sourceId, x1, y1, x2, y2, length, fit, pieceCount }) =>
      ({ id, sourceId, x1, y1, x2, y2, length, fit, pieceCount })), expected.panels);
    deepStrictEqual(analysis.offsets.map(({ id, plateId, x, y, length, externalMaskA, externalMaskB }) =>
      ({ id, plateId, x, y, length, externalMaskA, externalMaskB })), expected.offsets);
    equal(analysis.logicalPanels.length, expected.logicalPanelCount);
    equal(analysis.physicalConnectorCount, expected.physicalConnectorCount);
    if (expected.planningError) throws(() => planPrint(analysis), { message: expected.planningError });
    else deepStrictEqual(planPrint(analysis), expected.project);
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

test("Sapatas de parede opcionais nas pontas livres encostadas à gaveta", () => {
  const document = normalizeDocument();
  equal(document.manufacturing.wallConnectors, undefined);
  const base = analyze(document);
  equal(base.wallConnectors.length, 0);
  const analysis = analyze(withWalls(document));
  const ends = base.junctions.filter(node => node.kind === "END");
  equal(analysis.wallConnectors.length, ends.length);
  equal(analysis.physicalConnectorCount, base.physicalConnectorCount + ends.length);
  for (const wall of analysis.wallConnectors) {
    const { width, depth } = document.settings;
    // A sapata fica na parede de onde a divisória parte e aponta para dentro da gaveta.
    const side = { 0: wall.x, 180: width - wall.x, 90: wall.y, 270: depth - wall.y }[wall.rotation];
    equal(side, 0, `sapata em ${wall.x},${wall.y}`);
    equal(wall.half >= 5 && wall.half <= 12, true);
  }
  const wallEnds = analysis.panels.filter(panel => panel.startWall || panel.endWall).length;
  equal(wallEnds > 0, true);
  const project = planPrint(analysis);
  equal(project.partCount, planPrint(base).partCount + ends.length);
  equal(project.plates.flatMap(plate => plate.items).filter(item => item.type === "wall").length, ends.length);
  equal(normalizeDocument({ manufacturing: { wallConnectors: "x" } }).manufacturing.wallConnectors, undefined);
  equal(normalizeDocument({ manufacturing: { wallConnectors: "plate" } }).manufacturing.wallConnectors, "plate");
});
