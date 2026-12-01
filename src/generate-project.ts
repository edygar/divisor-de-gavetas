import type { Analysis } from "./geometry.ts";
import type { PrintProject } from "./packing.ts";
import { printBatchScad } from "./scad.ts";
import { archiveProject, parseStl, separateParts } from "./three-mf.ts";
import { renderStl } from "./wasm.ts";

export async function makeProject(analysis: Analysis, project: PrintProject, progress: (done: number, total: number) => void) {
  const batchSize = 8;
  const batches = project.plates.flatMap(plate =>
    Array.from({ length: Math.ceil(plate.items.length / batchSize) }, (_, index) => ({
      plateIndex: plate.index,
      items: plate.items.slice(index * batchSize, (index + 1) * batchSize),
    })));
  const objects: ReturnType<typeof separateParts> = [];
  progress(0, batches.length);
  for (const [index, batch] of batches.entries()) {
    try {
      const stl = await renderStl(printBatchScad(analysis, batch.items));
      objects.push(...separateParts(parseStl(stl), batch.items, batch.plateIndex));
    } catch (error) {
      throw new Error(`Placa ${batch.plateIndex + 1} (${batch.items.map(part => part.id).join(", ")}). ${error instanceof Error ? error.message : String(error)}`);
    }
    progress(index + 1, batches.length);
  }
  const archive = archiveProject(objects, project);
  return new Blob([new Uint8Array(archive)], { type: "model/3mf" });
}
