import { createEffect, createSignal, Show } from "solid-js";
import type { Analysis } from "./geometry.ts";
import { generateScad, type ViewMode } from "./scad.ts";
import { Icon } from "./ui.tsx";

export type SceneRequest = { analysis: Analysis; mode: ViewMode };

export default function Viewer(props: { request: SceneRequest | undefined }) {
  let mount!: HTMLDivElement;
  let cache: { key: string; buffer: ArrayBuffer } | undefined;
  const [status, setStatus] = createSignal("");
  const [warning, setWarning] = createSignal(false);

  createEffect(() => props.request, request => {
    if (!request) return;
    const controller = new AbortController();
    const { signal } = controller;
    let scene: ReturnType<typeof import("./viewer-scene.ts").mountViewer> | undefined;
    setWarning(false);
    setStatus("A carregar o visor 3D…");
    const key = request.mode + JSON.stringify(request.analysis.document);
    void (async () => {
      try {
        const { mountViewer } = await import("./viewer-scene.ts");
        if (signal.aborted) return;
        const buffer = cache?.key === key ? cache.buffer : undefined;
        scene = mountViewer(mount, request, buffer);
        if (!request.analysis.panels.length && !request.analysis.physicalConnectorCount) {
          setStatus("Adicione uma divisória para visualizar o modelo.");
        } else if (buffer) setStatus("");
        else {
          setStatus("Pré-visualização · a refinar com OpenSCAD…");
          try {
            const { renderStl } = await import("./wasm.ts");
            signal.throwIfAborted();
            const mesh = await renderStl(generateScad(request.analysis, request.mode), signal);
            if (signal.aborted) return;
            scene.refine(mesh);
            cache = { key, buffer: mesh };
            setStatus("");
          } catch (error) {
            if (signal.aborted) return;
            setWarning(true);
            setStatus(`Pré-visualização disponível. O refinamento falhou. ${error instanceof Error ? error.message : String(error)}`);
          }
        }
      } catch {
        if (signal.aborted) return;
        setWarning(true);
        setStatus("O visor 3D está indisponível neste navegador. Pode continuar na vista 2D.");
      }
    })();
    return () => {
      controller.abort();
      scene?.dispose();
    };
  });

  return <div class="viewer-stage" hidden={!props.request}>
    <div class="viewer-canvas" ref={element => { mount = element; }} />
    <Show when={status()}>
      <div class={["viewer-status", { warning: warning() }]} role="status"><Icon name="info" size={16} />{status()}</div>
    </Show>
    <Show when={props.request && !warning()}>
      <p class="viewer-controls">Arrastar para orbitar · Roda para aproximar · Botão direito para deslocar</p>
    </Show>
  </div>;
}
