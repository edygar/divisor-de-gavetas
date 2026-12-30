import { strToU8, strFromU8, zipSync } from "fflate";
import profiles from "./data/printer-project-settings.json" with { type: "json" };
import { printers } from "./model.ts";
import type { PlacedPart, PrintProject } from "./packing.ts";

type Triple = [number, number, number];
type Mesh = { vertices: Triple[]; triangles: Triple[] };
type ObjectMesh = { mesh: Mesh; part: PlacedPart; plateIndex: number };

export function parseStl(buffer: ArrayBuffer): Mesh {
  const indices = new Map<string, number>();
  const vertices: Triple[] = [];
  const triangles: Triple[] = [];
  let face: number[] = [];
  for (const [, coordinates] of new TextDecoder().decode(buffer).matchAll(/^[ \t]*vertex[ \t]+([^\r\n]+)/gm)) {
    const point = coordinates.trim().split(/\s+/).map(Number);
    if (point.length !== 3 || point.some(value => !Number.isFinite(value))) throw new Error("O STL contém um vértice inválido.");
    const key = point.map(value => Math.round(value * 100_000)).join(",");
    if (!indices.has(key)) {
      indices.set(key, vertices.length);
      vertices.push(point as Triple);
    }
    face.push(indices.get(key)!);
    if (face.length === 3) {
      triangles.push(face as Triple);
      face = [];
    }
  }
  if (!triangles.length || face.length) throw new Error("O OpenSCAD devolveu uma malha STL inválida.");
  return { vertices, triangles };
}

export function separateParts(mesh: Mesh, items: PlacedPart[], plateIndex: number): ObjectMesh[] {
  const adjacency: number[][] = mesh.vertices.map(() => []);
  mesh.triangles.forEach((face, index) => face.forEach(vertex => adjacency[vertex].push(index)));
  const visitedFaces = new Uint8Array(mesh.triangles.length);
  const visitedVertices = new Uint8Array(mesh.vertices.length);
  const assigned: Triple[][] = items.map(() => []);
  for (let start = 0; start < mesh.triangles.length; start++) {
    if (visitedFaces[start]) continue;
    const faces = [start];
    visitedFaces[start] = 1;
    let x = 0, y = 0, count = 0;
    for (let cursor = 0; cursor < faces.length; cursor++) {
      for (const vertex of mesh.triangles[faces[cursor]]) {
        if (visitedVertices[vertex]) continue;
        visitedVertices[vertex] = 1;
        x += mesh.vertices[vertex][0];
        y += mesh.vertices[vertex][1];
        count++;
        for (const neighbour of adjacency[vertex]) {
          if (visitedFaces[neighbour]) continue;
          visitedFaces[neighbour] = 1;
          faces.push(neighbour);
        }
      }
    }
    x /= count;
    y /= count;
    let closest = 0, distance = Infinity;
    items.forEach((part, index) => {
      const dx = Math.max(part.x - x, 0, x - part.x - part.placedWidth);
      const dy = Math.max(part.y - y, 0, y - part.y - part.placedHeight);
      const score = dx * dx + dy * dy;
      if (score < distance) {
        distance = score;
        closest = index;
      }
    });
    for (const index of faces) assigned[closest].push(mesh.triangles[index]);
  }

  return items.map((part, index) => {
    if (!assigned[index].length) throw new Error(`A peça ${part.id} não produziu uma malha separável.`);
    const vertices: Triple[] = [];
    const remap = new Map<number, number>();
    const triangles = assigned[index].map(face => face.map(original => {
      if (!remap.has(original)) {
        remap.set(original, vertices.length);
        vertices.push(mesh.vertices[original]);
      }
      return remap.get(original)!;
    }) as Triple);
    return { mesh: { vertices, triangles }, part, plateIndex };
  });
}

const xml = (value: string) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const header = '<?xml version="1.0" encoding="UTF-8"?>';
const identity = "1 0 0 0 1 0 0 0 1 0 0 0";
const modelRoot = '<model unit="millimeter" xml:lang="pt-PT" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:BambuStudio="http://schemas.bambulab.com/package/2021" xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06" requiredextensions="p">';
const bambuVersion = '<metadata name="BambuStudio:3mfVersion">1</metadata>';
const bambuProjectVersion = "02.00.00.00";
const meshId = (index: number) => index * 2 + 1;
const objectId = (index: number) => meshId(index) + 1;
const meshPath = (index: number) => `3D/Objects/object_${meshId(index)}.model`;
const uuid = (id: number, tag: string) => `${id.toString(16).padStart(8, "0")}-0000-4000-8${tag}00-${id.toString(16).padStart(12, "0")}`;
const metadata = (key: string, value: string | number) => `<metadata key="${key}" value="${xml(String(value))}"/>`;
function relationship(id: number, target: string) {
  return `<Relationship Id="rel-${id}" Target="/${target}" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>`;
}
const relationships = (content: string) => `${header}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${content}</Relationships>`;

function meshModel({ mesh, part }: ObjectMesh, index: number) {
  const vertices = mesh.vertices.map(([x, y, z]) => `<vertex x="${x}" y="${y}" z="${z}"/>`).join("");
  const triangles = mesh.triangles.map(([a, b, c]) => `<triangle v1="${a}" v2="${b}" v3="${c}"/>`).join("");
  const id = meshId(index);
  return `${header}${modelRoot}${bambuVersion}<resources><object id="${id}" p:UUID="${uuid(id, "a")}" type="model" name="${xml(part.id)}"><mesh><vertices>${vertices}</vertices><triangles>${triangles}</triangles></mesh></object></resources><build/></model>`;
}

function mainModel(objects: ObjectMesh[], project: PrintProject) {
  const resources = objects.map(({ part }, index) => {
    const id = objectId(index), component = meshId(index);
    return `<object id="${id}" p:UUID="${uuid(id, "b")}" type="model" name="${xml(part.id)}"><components><component p:path="/${meshPath(index)}" objectid="${component}" p:UUID="${uuid(component, "c")}" transform="${identity}"/></components></object>`;
  }).join("");
  const items = objects.map((_, index) => {
    const id = objectId(index);
    return `<item objectid="${id}" p:UUID="${uuid(id, "d")}" transform="${identity}" printable="1"/>`;
  }).join("");
  // Bambu Studio uses the Application tag to decide whether to load project settings.
  return `${header}${modelRoot}<metadata name="Title">Divisórias modulares — ${xml(project.printerName)}</metadata><metadata name="Description">Gerado pelo Modular.</metadata><metadata name="Application">BambuStudio-${bambuProjectVersion}</metadata>${bambuVersion}<resources>${resources}</resources><build p:UUID="${uuid(1, "f")}">${items}</build></model>`;
}

function modelSettings(objects: ObjectMesh[], project: PrintProject) {
  const entries = objects.map(({ part, mesh }, index) => {
    const faces = mesh.triangles.length;
    return `<object id="${objectId(index)}">${metadata("name", part.id)}${metadata("extruder", 1)}<metadata face_count="${faces}"/>
      <part id="${meshId(index)}" subtype="normal_part" uuid="${uuid(meshId(index), "e")}">${metadata("name", part.id)}${metadata("matrix", "1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 1")}
      <mesh_stat face_count="${faces}" edges_fixed="0" degenerate_facets="0" facets_removed="0" facets_reversed="0" backwards_edges="0"/></part></object>`;
  });
  const plates = project.plates.map(plate => {
    const items = objects.flatMap(({ plateIndex }, index) => plateIndex === plate.index ?
      [`<model_instance>${metadata("object_id", objectId(index))}${metadata("instance_id", 0)}${metadata("identify_id", 1000 + index)}</model_instance>`] : []);
    return `<plate>${metadata("plater_id", plate.index + 1)}${metadata("plater_name", plate.name)}${metadata("locked", "false")}${items.join("")}</plate>`;
  });
  return `${header}<config>\n${entries.join("\n")}\n${plates.join("\n")}\n<assemble/></config>`;
}

const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let i = 0; i < 8; i++) value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0);
  return value;
});

function crc32(bytes: Uint8Array) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
  return (crc ^ 0xffffffff) >>> 0;
}

function validateZip(bytes: Uint8Array, filenames: string[]) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u32 = (offset: number) => view.getUint32(offset, true);
  const u16 = (offset: number) => view.getUint16(offset, true);
  const end = bytes.length - 22;
  if (end < 0 || u32(0) !== 0x04034b50 || u32(end) !== 0x06054b50 || u16(end + 10) !== filenames.length) {
    throw new Error("O projeto 3MF não contém um ZIP completo.");
  }
  let central = u32(end + 16);
  if (central + u32(end + 12) !== end) throw new Error("O diretório do projeto 3MF é inválido.");
  const remaining = new Set(filenames);
  while (central < end) {
    if (u32(central) !== 0x02014b50) throw new Error("A entrada do diretório ZIP é inválida.");
    const size = u32(central + 24);
    const nameSize = u16(central + 28);
    const relative = u32(central + 42);
    const name = strFromU8(bytes.subarray(central + 46, central + 46 + nameSize));
    const dataStart = relative + 30 + u16(relative + 26) + u16(relative + 28);
    if (!remaining.delete(name) || u32(relative) !== 0x04034b50 || u16(central + 10) !== 0 ||
      dataStart + size > u32(end + 16) || crc32(bytes.subarray(dataStart, dataStart + size)) !== u32(central + 16)) {
      throw new Error(`A entrada ${name} do projeto 3MF está incompleta.`);
    }
    central += 46 + nameSize + u16(central + 30) + u16(central + 32);
  }
  if (central !== end || remaining.size) throw new Error("Faltam entradas no projeto 3MF.");
}

export function printerSettings(project: PrintProject) {
  const { printer, bedWidth: w, bedDepth: d } = project;
  const { process, ...profile } = profiles[printer];
  const overrides: Record<string, string> = {
    // Skirt and brim must stay on the bed: parts sit margin + gap/2 from its edge.
    skirt_loops: "0",
    brim_type: "outer_only",
    brim_width: String(Math.max(0, Math.min(8, Math.floor(project.margin + project.gap / 2 - 1)))),
    brim_object_gap: "0.1",
    ...process,
  };
  return {
    ...profile,
    ...overrides,
    // The slicer resets every process setting missing from the first entry to the system preset.
    // Entries: process, each filament, printer.
    different_settings_to_system: [Object.keys(overrides).sort().join(";"), ...profile.filament_settings_id.map(() => ""), ""],
    version: bambuProjectVersion,
    printer_technology: "FFF",
    printer_variant: "0.4",
    layer_height: "0.2",
    printable_height: String(printers[printer].height),
    printable_area: ["0x0", `${w}x0`, `${w}x${d}`, `0x${d}`],
  };
}

// Bambu Studio lays plates out in a grid: ceil(sqrt(n)) columns, 1.2 × bed size apart, rows growing towards -Y.
export function plateOrigin(index: number, count: number, width: number, depth: number): [number, number] {
  const columns = Math.max(1, Math.ceil(Math.sqrt(count) - 1e-9));
  return [(index % columns) * width * 1.2, 0 - Math.floor(index / columns) * depth * 1.2];
}

function placeOnPlate(object: ObjectMesh, project: PrintProject): ObjectMesh {
  const [dx, dy] = plateOrigin(object.plateIndex, project.plates.length, project.bedWidth, project.bedDepth);
  if (!dx && !dy) return object;
  const vertices = object.mesh.vertices.map(([x, y, z]) => [x + dx, y + dy, z] as Triple);
  return { ...object, mesh: { ...object.mesh, vertices } };
}

export function archiveProject(generated: ObjectMesh[], project: PrintProject) {
  if (generated.length !== project.partCount) throw new Error(`Foram gerados ${generated.length} dos ${project.partCount} objetos esperados.`);
  const objects = generated.map(object => placeOnPlate(object, project));
  const files: Record<string, string> = {
    "[Content_Types].xml": `${header}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/><Default Extension="config" ContentType="application/octet-stream"/></Types>`,
    "_rels/.rels": relationships(relationship(0, "3D/3dmodel.model")),
    "3D/3dmodel.model": mainModel(objects, project),
    "3D/_rels/3dmodel.model.rels": relationships(objects.map((_, index) => relationship(index + 1, meshPath(index))).join("")),
    "Metadata/model_settings.config": modelSettings(objects, project),
    "Metadata/project_settings.config": JSON.stringify(printerSettings(project), null, 2),
  };
  objects.forEach((object, index) => { files[meshPath(index)] = meshModel(object, index); });
  const archive = zipSync(Object.fromEntries(Object.entries(files).map(([name, value]) => [name, strToU8(value)])), { level: 0 });
  validateZip(archive, Object.keys(files));
  return archive;
}
