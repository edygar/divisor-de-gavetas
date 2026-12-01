import { deepStrictEqual, equal, throws } from "node:assert/strict";
import { test } from "node:test";
import reference from "./fixtures/referencia-divisorias-modulares.json" with { type: "json" };
import { analyze } from "../src/geometry.ts";
import { changeType, decodeHash, encodeHash, newCell, normalizeDocument, parseDocument, updateNode, type ProjectDocument } from "../src/model.ts";
import { planPrint } from "../src/packing.ts";
import { plateOrigin } from "../src/three-mf.ts";

const withWalls = (document: ProjectDocument, wallConnectors: "spring" | "plate" = "spring"): ProjectDocument =>
  ({ ...document, manufacturing: { ...document.manufacturing, wallConnectors } });

for (const { id, input, expected } of reference.cases) {
  test(`Geometria e plano de impressão: ${id}`, () => {
    const document = normalizeDocument(input);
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
  deepStrictEqual(decodeHash(reference.defaultHash), normalizeDocument());
  equal(encodeHash(normalizeDocument()), reference.defaultHash);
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
