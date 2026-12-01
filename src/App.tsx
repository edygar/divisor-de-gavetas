import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { ExportEditor, LayoutEditor, PrintEditor, type EditNode, type Format, type Progress, type Section } from "./Editor.tsx";
import { copy, download, downloadPortable } from "./files.ts";
import { analyze } from "./geometry.ts";
import { decodeHash, encodeHash, normalizeDocument, parseDocument, printers, updateNode,
  type Dimension, type Manufacturing, type Printer, type ProjectDocument } from "./model.ts";
import { planPrint } from "./packing.ts";
import { listConnectors } from "./connectors.ts";
import Plan from "./Plan.tsx";
import { generateScad, type ViewMode } from "./scad.ts";
import { aria, Icon, measure } from "./ui.tsx";
import Viewer, { type SceneRequest } from "./Viewer.tsx";

const tabs = [
  { id: "layout", label: "Layout", icon: "plan" },
  { id: "printing", label: "Impressão", icon: "print" },
  { id: "export", label: "Exportação", icon: "export" },
] as const;
type Tab = (typeof tabs)[number]["id"];

function syncHash(document: ProjectDocument) {
  const hash = encodeHash(document);
  if (location.hash !== hash) history.replaceState(history.state, "", hash);
}

function initialDocument() {
  try { return { document: decodeHash(location.hash) ?? normalizeDocument(), invalid: false }; }
  catch { return { document: normalizeDocument(), invalid: true }; }
}

export default function App() {
  const initial = initialDocument();
  const [projectDocument, setProjectDocument] = createSignal(initial.document);
  const [name, setName] = createSignal("Organizador de gaveta — Cozinha");
  const [node, setNode] = createSignal(initial.document.layout.id);
  const [collapsed, setCollapsed] = createSignal<ReadonlySet<string>>(new Set());
  const [sections, setSections] = createSignal<ReadonlySet<Section>>(new Set<Section>(["topology"]));
  const [tab, setTab] = createSignal<Tab>("layout");
  const [format, setFormat] = createSignal<Format>("project");
  const [exportText, setExportText] = createSignal("");
  const [selectedPanel, setSelectedPanel] = createSignal<string>();
  const [selectedConnector, setSelectedConnector] = createSignal<string>();
  const [diagnostic, setDiagnostic] = createSignal(true);
  const [scene, setScene] = createSignal<SceneRequest>();
  const [viewMode, setViewMode] = createSignal<ViewMode>("assembly");
  const [recenter, setRecenter] = createSignal(0);
  const [progress, setProgress] = createSignal<Progress>();
  const [toast, setToast] = createSignal<{ message: string; tone: "info" | "success" | "error" }>();
  const media = matchMedia("(max-width: 900px)");
  const [compact, setCompact] = createSignal(media.matches);
  const [sheet, setSheet] = createSignal(false);
  const sheetOpen = () => compact() && sheet();
  const analysis = createMemo(() => analyze(projectDocument()));
  const connectors = createMemo(() => listConnectors(analysis()));
  const planning = createMemo(() => {
    try { return { project: planPrint(analysis()), error: undefined }; }
    catch (error) { return { project: undefined, error: error instanceof Error ? error.message : String(error) }; }
  });
  let noticeTimer: ReturnType<typeof setTimeout>;
  let revealTimer: ReturnType<typeof setTimeout> | undefined;
  let sheetTrigger: HTMLElement | null = null;
  let panel!: HTMLElement;
  let panelBody!: HTMLElement;
  let close!: HTMLButtonElement;
  let busy = false;

  function notify(message: string, tone: "info" | "success" | "error" = "info") {
    clearTimeout(noticeTimer);
    setToast({ message, tone });
    noticeTimer = setTimeout(() => setToast(undefined), tone === "error" ? 8000 : 3500);
  }

  function commit(value: ProjectDocument, draft = false) {
    const next = normalizeDocument(value);
    syncHash(next);
    if (draft) return;
    setProjectDocument(next);
    setFormat("project");
    const id = selectedPanel();
    if (id && !analysis().panels.some(panel => panel.id === id)) setSelectedPanel(undefined);
    // Connector codes are positional, so an edit may point an old code at a different part.
    setSelectedConnector(undefined);
  }

  const editNode: EditNode = (id, update, draft) => {
    const layout = updateNode(projectDocument().layout, id, update);
    if (layout) commit({ ...projectDocument(), layout }, draft);
  };
  function setDimension(key: Dimension, value: string, draft: boolean) {
    if (value === "" && draft) return;
    const document = projectDocument();
    commit({ ...document, settings: { ...document.settings, [key]: Number(value) } }, draft);
  }
  function setManufacturing(key: keyof Manufacturing, value: string | number, draft?: boolean) {
    const document = projectDocument();
    commit({ ...document, manufacturing: { ...document.manufacturing, [key]: value } }, draft);
  }
  function setPreset(printer: Printer) {
    const document = projectDocument();
    const { width, depth, margin } = printers[printer];
    commit({ ...document, manufacturing: { ...document.manufacturing, printer, bedWidth: width, bedDepth: depth, bedMargin: margin } });
  }

  function load(document: ProjectDocument, center: boolean) {
    commit(document);
    setNode(document.layout.id);
    if (center) setRecenter(value => value + 1);
  }

  function selectNode(id: string) {
    setNode(id);
    const parents = new Set<string>();
    let region = analysis().regions.find(item => item.node.id === id);
    while (region?.parentId && !parents.has(region.parentId)) {
      parents.add(region.parentId);
      region = analysis().regions.find(item => item.node.id === region?.parentId);
    }
    if (parents.size) setCollapsed(previous => new Set([...previous].filter(item => !parents.has(item))));
    requestAnimationFrame(() => panel.querySelector(".tree-selected")?.scrollIntoView({ block: "nearest", inline: "nearest" }));
  }

  // Reveals a list row in the Layout tab, opening its section first (and waiting for the open animation).
  function reveal(section: Section, selector: string) {
    if (tab() !== "layout" || (compact() && !sheet())) return;
    const opening = !sections().has(section);
    if (opening) setSections(previous => new Set([...previous, section]));
    const show = () => panel.querySelector(selector)?.scrollIntoView({ block: "nearest", behavior: opening ? "smooth" : "auto" });
    clearTimeout(revealTimer);
    if (opening) revealTimer = setTimeout(show, 240);
    else requestAnimationFrame(show);
  }

  function selectPanel(id: string) {
    setSelectedPanel(id);
    setSelectedConnector(undefined);
    reveal("panels", `[data-part="${CSS.escape(id)}"]`);
  }

  function selectConnector(code: string) {
    setSelectedConnector(code);
    setSelectedPanel(undefined);
    reveal("connectors", `[data-connector="${CSS.escape(code)}"]`);
  }

  function showScene(mode = viewMode()) {
    setViewMode(mode);
    setScene({ mode, analysis: analysis() });
  }

  function switchTab(next: Tab) {
    if (next === "export" && tab() !== "export") setFormat("project");
    setTab(next);
    panelBody.scrollTop = 0;
    if (next === "layout" && sections().has("panels") && selectedPanel()) selectPanel(selectedPanel()!);
    if (next === "layout" && sections().has("connectors") && selectedConnector()) selectConnector(selectedConnector()!);
  }

  function openSheet() {
    if (!compact() || sheet()) return;
    sheetTrigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setSheet(true);
    requestAnimationFrame(() => { if (!panel.contains(document.activeElement)) close.focus(); });
  }

  function closeSheet() {
    if (!sheet()) return;
    setSheet(false);
    requestAnimationFrame(() => sheetTrigger?.focus({ preventScroll: true }));
  }

  onSettled(() => {
    syncHash(initial.document);
    if (initial.invalid) notify("O estado do link era inválido. Foi carregado o layout inicial.", "error");
    const onHash = () => {
      try {
        const shared = decodeHash(location.hash);
        if (!shared) return;
        load(shared, true);
        notify("Layout carregado pelo link.", "success");
      } catch { notify("O estado presente no link é inválido.", "error"); }
    };
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape" && sheetOpen()) closeSheet(); };
    const onMedia = (event: MediaQueryListEvent) => {
      setCompact(event.matches);
      if (!event.matches) setSheet(false);
    };
    window.addEventListener("hashchange", onHash);
    window.addEventListener("keydown", onKey);
    media.addEventListener("change", onMedia);
    return () => {
      window.removeEventListener("hashchange", onHash);
      window.removeEventListener("keydown", onKey);
      media.removeEventListener("change", onMedia);
      clearTimeout(noticeTimer);
      clearTimeout(revealTimer);
    };
  });
  createEffect(sheetOpen, open => {
    document.body.classList.toggle("sheet-open", open);
    return () => document.body.classList.remove("sheet-open");
  });

  function selectFormat(next: Format) {
    if (next === "json") setExportText(JSON.stringify(projectDocument(), null, 2));
    if (next === "scad") setExportText(generateScad(analysis()));
    setFormat(next);
  }

  function importJson() {
    switchTab("export");
    selectFormat("json");
    openSheet();
    requestAnimationFrame(() => document.getElementById("export-text")?.focus({ preventScroll: true }));
    notify("Cole o documento e escolha Aplicar JSON.");
  }

  function applyJson() {
    try {
      load(parseDocument(exportText()), false);
      selectFormat("json");
      notify("JSON aplicado.", "success");
    } catch (error) {
      notify(`JSON inválido: ${error instanceof Error ? error.message : String(error)}`, "error");
    }
  }

  async function copyValue(value: string, confirmation: string) {
    try {
      await copy(value);
      notify(confirmation, "success");
    } catch { notify("Não foi possível copiar. Verifique a permissão da área de transferência.", "error"); }
  }

  async function generate() {
    if (busy) return;
    const { project, error } = planning();
    if (!project) {
      notify(error ?? "Não foi possível preparar as placas.", "error");
      return;
    }
    const snapshot = analysis();
    busy = true;
    setProgress({ done: 0, total: 0 });
    setFormat("project");
    try {
      const { makeProject } = await import("./generate-project.ts");
      const blob = await makeProject(snapshot, project, (done, total) => setProgress({ done, total }));
      download(`divisorias-${project.printer}-${project.plates.length}-placas.3mf`, blob);
      notify(`Projeto 3MF gerado · ${project.plates.length} ${project.plates.length === 1 ? "placa" : "placas"}.`, "success");
    } catch (error) {
      notify(`Falha ao gerar 3MF: ${error instanceof Error ? error.message : String(error)}`, "error");
    } finally {
      busy = false;
      setProgress(undefined);
    }
  }

  return <>
    <header class="topbar" inert={sheetOpen()}>
      <div class="topbar-inner">
        <div class="brand"><span class="brand-symbol"><Icon name="brand" size={16} /></span><span class="brand-name">Modular<small>Divisórias de gaveta</small></span></div>
        <div class="project-name"><input aria-label="Nome do projeto" value={name()} onInput={event => setName(event.currentTarget.value)} /></div>
        <div class="header-actions">
          <button type="button" class="button header-button" title="Copiar link" aria-label="Copiar link"
            onClick={() => { syncHash(projectDocument()); void copyValue(location.href, "Link do layout copiado."); }}>
            <Icon name="link" size={16} /><span>Copiar link</span>
          </button>
          <button type="button" class="button header-button" title="Importar" aria-label="Importar" onClick={importJson}>
            <Icon name="import" size={16} /><span>Importar</span>
          </button>
          <span class="header-sep" aria-hidden="true" />
          <button type="button" class="button primary header-button" title="Projeto 3MF" aria-label="Projeto 3MF" disabled={Boolean(progress())} onClick={() => void generate()}>
            <Icon name="export" size={16} /><span>{progress() ? "A gerar 3MF…" : "Projeto 3MF"}</span>
          </button>
        </div>
      </div>
    </header>

    <main class="workspace">
      <section class="canvas-card" inert={sheetOpen()} aria-labelledby="plan-title">
        <div class="canvas-header">
          <div class="canvas-title">
            <div><h1 id="plan-title">Planta da gaveta</h1>
              <p>{measure(projectDocument().settings.width)} × {measure(projectDocument().settings.depth)} × {measure(projectDocument().settings.height)} mm</p>
            </div>
          </div>
          <div class="canvas-actions">
            <div class="segments view-switch" role="group" aria-label="Vista">
              <button type="button" aria-pressed={aria(!scene())} onClick={() => setScene(undefined)}>2D</button>
              <button type="button" aria-pressed={aria(Boolean(scene()))} onClick={() => showScene()}>3D</button>
            </div>
            <Show when={scene()} fallback={<button type="button" class="button diagnostic-button" aria-label="Diagnóstico" aria-pressed={aria(diagnostic())}
              title="Diagnóstico" onClick={() => setDiagnostic(value => !value)}><Icon name="eye" size={15} /><span>Diagnóstico</span></button>}>
              <div class="segments model-switch" role="group" aria-label="Disposição 3D">
                <button type="button" aria-pressed={aria(viewMode() === "assembly")} onClick={() => showScene("assembly")}>Assembly</button>
                <button type="button" aria-pressed={aria(viewMode() === "exploded")} onClick={() => showScene("exploded")}>Exploded</button>
              </div>
            </Show>
            <button type="button" class="button edit-trigger" aria-controls="editor-panel" aria-expanded={aria(sheetOpen())} onClick={openSheet}><Icon name="sliders" size={15} />Editar</button>
          </div>
        </div>
        <Plan analysis={analysis()} selected={node()} selectedPanel={selectedPanel()} diagnostic={diagnostic()} visible={!scene()}
          recenter={recenter()} onSelect={selectNode} onPanel={selectPanel}
          connectors={connectors()} selectedConnector={selectedConnector()} onConnector={selectConnector} />
        <Viewer request={scene()} />
        <footer class="canvas-footer">
          <div class="plan-statistics">
            <span><i class="legend-wall" />{analysis().panels.length} {analysis().panels.length === 1 ? "divisória" : "divisórias"}</span>
            <span><i class="legend-joint" />{analysis().physicalConnectorCount} {analysis().physicalConnectorCount === 1 ? "conector" : "conectores"}
              <Show when={analysis().offsets.length}><small> · {analysis().offsets.length} {analysis().offsets.length === 1 ? "composto" : "compostos"}</small></Show>
            </span>
          </div>
          <span class="units">Unidades: mm</span>
        </footer>
      </section>

      <Show when={sheetOpen()}><button type="button" class="sheet-backdrop" tabindex="-1" aria-label="Fechar edição" onClick={closeSheet} /></Show>
      <aside id="editor-panel" class={["editor-panel", { "drawer-open": sheetOpen() }]} ref={element => { panel = element; }}
        role={sheetOpen() ? "dialog" : undefined} aria-modal={sheetOpen() ? "true" : undefined} aria-label="Editar projeto">
        <div class="sheet-heading"><h2>Editar projeto</h2><button type="button" class="button icon-button" aria-label="Fechar painel"
          ref={element => { close = element; }} onClick={closeSheet}><Icon name="close" /></button></div>
        <div class="editor-tabs" role="tablist" aria-label="Editor" onKeyDown={event => {
          const current = tabs.findIndex(item => item.id === tab());
          const next = event.key === "ArrowRight" ? (current + 1) % tabs.length : event.key === "ArrowLeft" ? (current + tabs.length - 1) % tabs.length :
            event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : undefined;
          if (next !== undefined) {
            event.preventDefault();
            switchTab(tabs[next].id);
            panel.querySelector<HTMLElement>(`#tab-${tabs[next].id}`)?.focus();
          }
        }}>
          <For each={tabs}>{item => <button type="button" role="tab" id={`tab-${item.id}`} aria-controls="tab-panel"
            aria-selected={aria(tab() === item.id)} tabindex={tab() === item.id ? 0 : -1} onClick={() => switchTab(item.id)}>
            <Icon name={item.icon} size={15} />{item.label}
          </button>}</For>
        </div>
        <div id="tab-panel" class="editor-body" role="tabpanel" aria-labelledby={`tab-${tab()}`} ref={element => { panelBody = element; }}>
          <Show when={tab() === "layout"}><LayoutEditor analysis={analysis()} selected={node()} collapsed={collapsed()} sections={sections()}
            onSelect={selectNode} onToggle={id => setCollapsed(previous => {
              const next = new Set(previous);
              if (!next.delete(id)) next.add(id);
              return next;
            })} toggleSection={id => setSections(previous => {
              const next = new Set(previous);
              if (!next.delete(id)) next.add(id);
              return next;
            })} edit={editNode} setting={setDimension}
            selectedPanel={selectedPanel()} selectPanel={selectPanel}
            connectors={connectors()} selectedConnector={selectedConnector()} selectConnector={selectConnector} /></Show>
          <Show when={tab() === "printing"}><PrintEditor analysis={analysis()} project={planning().project} preset={setPreset} update={setManufacturing} /></Show>
          <Show when={tab() === "export"}><ExportEditor project={planning().project} error={planning().error} format={format()} text={exportText()}
            progress={progress()} setFormat={selectFormat} update={setExportText} apply={applyJson}
            copy={() => void copyValue(exportText(), "Texto copiado.")} download={() => {
              const json = format() === "json";
              download(json ? "divisorias.json" : "divisorias.scad", exportText(), json ? "application/json" : undefined);
            }} portable={() => void downloadPortable().catch(error => notify(error.message, "error"))}
            generate={() => void generate()} /></Show>
        </div>
      </aside>
    </main>
    <div class="announcements" aria-live="polite">
      <Show when={toast()}>{notice => <div class={["toast", notice().tone]}>
        <Icon name={notice().tone === "success" ? "check" : "info"} size={16} /><span>{notice().message}</span>
      </div>}</Show>
    </div>
  </>;
}
