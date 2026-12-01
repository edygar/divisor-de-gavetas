import workerSource from "./scad-worker.js?raw";
import font from "./data/LiberationSans-Bold.ttf?inline";

export function renderStl(scad: string, signal?: AbortSignal): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    // A worker created from a Blob also works in the standalone HTML export.
    const url = URL.createObjectURL(new Blob([workerSource], { type: "text/javascript" }));
    let worker: Worker;
    try {
      worker = new Worker(url, { type: "module" });
    } finally {
      URL.revokeObjectURL(url);
    }
    const cleanup = () => {
      worker.terminate();
      signal?.removeEventListener("abort", abort);
    };
    const abort = () => {
      cleanup();
      reject(signal?.reason);
    };
    worker.onmessage = ({ data }: MessageEvent<{ buffer?: ArrayBuffer; error?: string }>) => {
      cleanup();
      if (data.buffer) resolve(data.buffer);
      else reject(new Error(data.error ?? "O OpenSCAD devolveu uma resposta inválida."));
    };
    worker.onerror = event => {
      cleanup();
      reject(new Error(event.message || "Não foi possível iniciar o motor OpenSCAD."));
    };
    signal?.addEventListener("abort", abort, { once: true });
    worker.postMessage({ scad, font });
  });
}
