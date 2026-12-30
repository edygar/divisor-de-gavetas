import { createMemo, For, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { boundaryInset, type Analysis, type Region } from "./geometry.ts";
import { changeType, jointNames, newCell, nodeNames, printers, structureNames, type Dimension, type LayoutNode, type Manufacturing, type NodeType, type Printer } from "./model.ts";
import type { PrintProject } from "./packing.ts";
import { connectorNames, type ConnectorItem } from "./connectors.ts";
import { aria, Field, Icon, measure } from "./ui.tsx";

export type Section = "drawer" | "topology" | "panels" | "connectors";
export type EditNode = (id: string, update: (node: LayoutNode) => LayoutNode | undefined, draft?: boolean) => void;
export type Format = "project" | "scad" | "json";
export type Progress = { done: number; total: number };
type ManufacturingNumber = "bedMargin" | "panelThickness" | "connectorClearance" | "wallClearance" | "connectorMergeDistance";

const typeIcons = { h: "rows", v: "columns", cell: "cell" } as const;
const dimensions: [Dimension, string][] = [["width", "Largura (mm)"], ["depth", "Profundidade (mm)"],
  ["height", "Altura (mm)"], ["thickness", "Espessura legada (mm)"]];
const parameters: [ManufacturingNumber, string, number, number][] = [
  ["bedMargin", "Margem (mm)", 0, 0.1],
  ["panelThickness", "Espessura física (mm)", 0.5, 0.1],
  ["connectorClearance", "Folga de encaixe (mm)", 0, 0.05],
  ["wallClearance", "Folga à parede (mm)", 0, 0.1],
  ["connectorMergeDistance", "Consolidação T–T (mm)", 0, 0.1],
];

function NumberField(props: { label: string; value: number | undefined; min: number; step?: number; placeholder?: string;
  update: (value: string, draft: boolean) => void }) {
  return <Field label={props.label}>
    <input type="number" step={props.step ?? "any"} min={props.min} value={props.value ?? ""} placeholder={props.placeholder}
      onInput={event => props.update(event.currentTarget.value, true)}
      onChange={event => {
        props.update(event.currentTarget.value, false);
        event.currentTarget.value = String(props.value ?? "");
      }} />
  </Field>;
}

type TreeProps = {
  selected: string; collapsed: ReadonlySet<string>; onToggle: (id: string) => void; onSelect: (id: string) => void;
};

function NodeTree(props: TreeProps & { node: LayoutNode; level: number }) {
  const isGroup = () => props.node.type !== "cell";
  const collapsed = () => props.collapsed.has(props.node.id);
  const label = () => String(props.node.label || nodeNames[props.node.type]);
  return <>
    <div class={["tree-row", { "tree-selected": props.selected === props.node.id }]} style={{ "--level": props.level }}>
      <Show when={isGroup()} fallback={<span class="tree-spacer" />}>
        <button type="button" class={["tree-toggle", { expanded: !collapsed() }]}
          onClick={() => props.onToggle(props.node.id)} aria-expanded={aria(!collapsed())} aria-label={`${collapsed() ? "Expandir" : "Recolher"} ${label()}`}>
          <Icon name="chevron" size={13} />
        </button>
      </Show>
      <button type="button" class="tree-item" aria-pressed={aria(props.selected === props.node.id)} onClick={() => props.onSelect(props.node.id)}>
        <Icon name={typeIcons[props.node.type]} size={15} />
        <span class="tree-label" title={label()}>{label()}</span>
        <span class="tree-size">{props.node.fixed === undefined ? "auto" : `${measure(props.node.fixed)} mm`}</span>
      </button>
    </div>
    <Show when={isGroup() && !collapsed()}>
      <For each={props.node.children} keyed={node => node.id}>{node =>
        <NodeTree node={node()} level={props.level + 1} selected={props.selected} collapsed={props.collapsed}
          onToggle={props.onToggle} onSelect={props.onSelect} />
      }</For>
    </Show>
  </>;
}

function NodeEditor(props: { region: Region; edit: EditNode; select: (id: string) => void }) {
  const node = () => props.region.node;
  const edit = (update: (item: LayoutNode) => LayoutNode | undefined, draft = false) => props.edit(node().id, update, draft);
  const setType = (type: NodeType) => edit(item => changeType(item, type));
  function setFixed(value: string, draft: boolean) {
    edit(item => {
      const next = { ...item };
      if (value === "") delete next.fixed;
      else next.fixed = Math.max(0, Number(value));
      return next;
    }, draft);
  }
  return <section class="node-editor" aria-label="Editar nó selecionado">
    <div class="section-heading">
      <h3>Propriedades do nó</h3>
      <span class="node-type"><Icon name={typeIcons[node().type]} size={13} />{nodeNames[node().type]}</span>
    </div>
    <div class="form-grid node-fields">
      <Field label="Etiqueta" full>
        <input value={String(node().label ?? "")} placeholder="Sem etiqueta"
          onInput={event => { const label = event.currentTarget.value; edit(item => ({ ...item, label }), true); }}
          onChange={event => { const label = event.currentTarget.value; edit(item => ({ ...item, label })); }} />
      </Field>
      <NumberField label="Tamanho fixo (mm)" value={node().fixed} min={0} placeholder="Automático" update={setFixed} />
      <Field label="Tipo">
        <select value={node().type} onChange={event => setType(event.currentTarget.value as NodeType)}>
          <option value="cell">Célula</option><option value="h">Linhas (h)</option><option value="v">Colunas (v)</option>
        </select>
      </Field>
    </div>
    <div class="node-actions">
      <Show when={node().type === "cell"} fallback={<>
        <button type="button" class="button small" onClick={() => edit(item => ({ ...item, children: [...(item.children ?? []), newCell()] }))}>
          <Icon name="plus" size={15} />Compartimento
        </button>
        <button type="button" class="button small" onClick={() => setType(node().type === "h" ? "v" : "h")}>
          <Icon name="swap" size={15} />Trocar h ↔ v
        </button>
      </>}>
        <button type="button" class="button small" onClick={() => setType("h")}><Icon name="rows" size={15} />Dividir em linhas</button>
        <button type="button" class="button small" onClick={() => setType("v")}><Icon name="columns" size={15} />Dividir em colunas</button>
      </Show>
      <Show when={props.region.parentId}>{parent => <>
        <button type="button" class="button small" onClick={() => props.select(parent())}><Icon name="up" size={15} />Selecionar pai</button>
        <button type="button" class="button small danger" onClick={() => {
          const parentId = parent();
          edit(() => undefined);
          props.select(parentId);
        }}><Icon name="trash" size={15} />Remover</button>
      </>}</Show>
    </div>
  </section>;
}

function PanelList(props: { analysis: Analysis; selected: string | undefined; select: (id: string) => void }) {
  const joints = createMemo(() => props.analysis.panels.reduce((total, panel) => total + panel.manufacturingJoints, 0));
  return <div class="accordion-body panel-list-body" id="panel-fields">
    <div class="section-heading"><span class="muted text-small">Comprimento · orientação · ajuste à placa</span><span class="muted text-small">Rotação a 0,1°</span></div>
    <div class="part-list">
      <For each={props.analysis.panels} fallback={<p class="note">Adicione divisórias para estimar a impressão.</p>}>{panel =>
        <button type="button" class={["part-row", { selected: props.selected === panel.id }]} data-part={panel.id}
          aria-pressed={aria(props.selected === panel.id)} onClick={() => props.select(panel.id)}>
          <span class="part-code">{panel.id}</span>
          <span><strong>{measure(panel.length)} mm</strong><small>{panel.axis === "h" ? "Horizontal" : "Vertical"} · {measure(panel.fit.angle)}°</small></span>
          <span class={["badge", { cut: !panel.fit.fits }]}>{panel.fit.fits ? "cabe" : `${panel.pieceCount} ${panel.pieceCount === 1 ? "peça" : "peças"}`}</span>
        </button>
      }</For>
    </div>
    <Show when={props.analysis.offsets.length}><p class="note">{props.analysis.offsets.length} {props.analysis.offsets.length === 1 ? "conector composto absorve" : "conectores compostos absorvem"} divisórias entre pares T próximos.</p></Show>
    <Show when={props.analysis.document.manufacturing.panelJoint === "connector"} fallback={
      <p class="note">{joints()} {joints() === 1 ? "junta de fabrico prevista" : "juntas de fabrico previstas"}. O 3MF usa a sua própria segmentação e disposição em placas.</p>
    }>
      <p class="note">{props.analysis.splices.length} {props.analysis.splices.length === 1 ? "emenda reta une" : "emendas retas unem"} as peças das divisórias maiores que a placa.</p>
    </Show>
  </div>;
}

function ConnectorList(props: { connectors: ConnectorItem[]; selected: string | undefined; select: (code: string) => void }) {
  return <div class="accordion-body panel-list-body" id="connector-fields">
    <div class="section-heading"><span class="muted text-small">Tipo · posição na gaveta · rotação</span><span class="muted text-small">IDs do 3MF</span></div>
    <div class="part-list connector-list">
      <For each={props.connectors} fallback={<p class="note">Sem conectores: as divisórias não se cruzam nem tocam nas paredes.</p>}>{item =>
        <button type="button" class={["part-row", { selected: props.selected === item.code }]} data-connector={item.code}
          aria-pressed={aria(props.selected === item.code)} onClick={() => props.select(item.code)}>
          <span class="part-code">{item.code}</span>
          <span><strong class="connector-name">{connectorNames[item.kind]}</strong>
            <small>x {measure(item.x)} · y {measure(item.y)} mm{item.absorbed ? "" : ` · ${measure(item.rotation)}°`}</small></span>
          <Show when={item.absorbed} fallback={<span class="badge">{item.kind}</span>}>{absorbed =>
            <span class="badge" title={`Absorve a divisória ${absorbed().panelId} (${measure(absorbed().length)} mm)`}>{absorbed().panelId} · {measure(absorbed().length)} mm</span>
          }</Show>
        </button>
      }</For>
    </div>
  </div>;
}

type IconName = Parameters<typeof Icon>[0]["name"];

function Accordion(props: {
  id: Section; open: boolean; toggle: (section: Section) => void; icon: IconName; title: string; summary: JSX.Element;
  controls: string; children: JSX.Element;
}) {
  return <section class={["accordion", { open: props.open }]}>
    <button type="button" class="accordion-heading" aria-expanded={aria(props.open)} aria-controls={props.controls} onClick={() => props.toggle(props.id)}>
      <Icon name={props.icon} /><strong>{props.title}</strong><span>{props.summary}</span><Icon name="chevron" size={15} />
    </button>
    {/* Always mounted so the height can animate; inert keeps collapsed content out of focus and the accessibility tree. */}
    <div class="accordion-panel" inert={!props.open}><div class="accordion-inner">{props.children}</div></div>
  </section>;
}

export function LayoutEditor(props: TreeProps & {
  analysis: Analysis; sections: ReadonlySet<Section>; toggleSection: (section: Section) => void;
  edit: EditNode; setting: (key: Dimension, value: string, draft: boolean) => void;
  selectedPanel: string | undefined; selectPanel: (id: string) => void;
  connectors: ConnectorItem[]; selectedConnector: string | undefined; selectConnector: (code: string) => void;
}) {
  const settings = () => props.analysis.document.settings;
  const region = createMemo(() => props.analysis.regions.find(item => props.selected === item.node.id) ?? props.analysis.regions[0]);
  const count = (value: number, one: string, many: string) => `${value} ${value === 1 ? one : many}`;
  return <div class="panel-content layout-editor">
    <Accordion id="drawer" open={props.sections.has("drawer")} toggle={props.toggleSection} icon="drawer" title="Gaveta"
      summary={`${measure(settings().width)} × ${measure(settings().depth)} mm`} controls="drawer-fields">
      <div class="form-grid accordion-body" id="drawer-fields">
        <For each={dimensions}>{([key, label]) => <NumberField label={label} value={settings()[key]} min={1}
          update={(value, draft) => props.setting(key, value, draft)} />}</For>
      </div>
    </Accordion>
    <Accordion id="topology" open={props.sections.has("topology")} toggle={props.toggleSection} icon="plan" title="Topologia"
      summary={count(props.analysis.cells.length, "célula", "células")} controls="topology-fields">
      <div id="topology-fields">
        <div class="tree-scroll" aria-label="Árvore de compartimentos">
          <NodeTree node={props.analysis.document.layout} level={0} selected={props.selected} collapsed={props.collapsed}
            onToggle={props.onToggle} onSelect={props.onSelect} />
        </div>
        <NodeEditor region={region()} edit={props.edit} select={props.onSelect} />
      </div>
    </Accordion>
    <Accordion id="panels" open={props.sections.has("panels")} toggle={props.toggleSection} icon="columns" title="Divisórias"
      summary={count(props.analysis.panels.length, "divisória", "divisórias")} controls="panel-fields">
      <PanelList analysis={props.analysis} selected={props.selectedPanel} select={props.selectPanel} />
    </Accordion>
    <Accordion id="connectors" open={props.sections.has("connectors")} toggle={props.toggleSection} icon="joint" title="Conectores"
      summary={count(props.connectors.length, "conector", "conectores")} controls="connector-fields">
      <ConnectorList connectors={props.connectors} selected={props.selectedConnector} select={props.selectConnector} />
    </Accordion>
  </div>;
}

const structureNotes = {
  solid: "Corpo preenchido em toda a espessura.",
  hollow: "Duas capas contínuas ligadas por moldura e nervuras internas.",
  honeycomb: "Duas capas e uma rede hexagonal com células vazias no interior.",
};

export function PrintEditor(props: {
  analysis: Analysis; project: PrintProject | undefined; preset: (printer: Printer) => void;
  update: (key: keyof Manufacturing, value: string | number | boolean, draft?: boolean) => void;
}) {
  const manufacturing = () => props.analysis.document.manufacturing;
  return <div class="panel-content print-editor">
    <section>
      <h3>Resumo de fabrico</h3>
      <div class="metrics">
        <div><strong>{props.analysis.panels.length}</strong><span>Divisórias físicas</span></div>
        <div><strong>{props.analysis.physicalConnectorCount}</strong><span>Conectores físicos</span></div>
        <div><strong>{props.project?.plates.length ?? "—"}</strong><span>Placas de impressão</span></div>
      </div>
    </section>
    <section>
      <h3>Impressora</h3>
      <div class="form-grid">
        <Field label="Preset" full>
          <select value={manufacturing().printer} onChange={event => props.preset(event.currentTarget.value as Printer)}>
            <For each={Object.keys(printers) as Printer[]}>{key =>
              <option value={key}>{printers[key].name} · {printers[key].width} × {printers[key].depth}</option>
            }</For>
          </select>
        </Field>
        <For each={parameters}>{([key, label, min, step]) =>
          <NumberField label={label} value={manufacturing()[key] ?? 0} min={min} step={step} update={(value, draft) => {
            if (value !== "" || !draft) props.update(key, Number(value), draft);
          }} />
        }</For>
        <Field label="Área útil"><input value={`${measure(manufacturing().usableWidth)} × ${measure(manufacturing().usableDepth)} mm`} readonly /></Field>
        <Field label="Altura dos conectores"><input value={`${measure(manufacturing().connectorHeight)} mm`} readonly /></Field>
        <Field label="Estrutura da divisória" full>
          <select value={manufacturing().panelStructure} onChange={event => props.update("panelStructure", event.currentTarget.value)}>
            <For each={Object.entries(structureNames)}>{([value, label]) => <option value={value}>{label}</option>}</For>
          </select>
        </Field>
      </div>
      <p class="note">{structureNotes[manufacturing().panelStructure]}</p>
      <div class="form-grid">
        <Field label="Moldura exterior" full>
          <select value={manufacturing().outerFrame ? "on" : "off"} onChange={event => props.update("outerFrame", event.currentTarget.value === "on")}>
            <option value="off">Sem moldura</option>
            <option value="on">Com moldura</option>
          </select>
        </Field>
      </div>
      <p class="note">{manufacturing().outerFrame
        ? `Quatro divisórias encostadas às paredes fecham a grelha numa caixa. As divisórias que chegam à parede encaixam num T da moldura e os cantos levam conectores L. O eixo da moldura fica a ${measure(boundaryInset(manufacturing()))} mm de cada parede.`
        : `As divisórias que chegam à parede terminam numa ponta livre${manufacturing().wallClearance ? ` a ${measure(manufacturing().wallClearance!)} mm da parede` : " encostada à gaveta"}.`}</p>
      <div class="form-grid">
        <Field label="Divisórias maiores que a placa" full>
          <select value={manufacturing().panelJoint ?? "chevron"} onChange={event => props.update("panelJoint", event.currentTarget.value)}>
            <For each={Object.entries(jointNames)}>{([value, label]) => <option value={value}>{label}</option>}</For>
          </select>
        </Field>
      </div>
      <p class="note">{manufacturing().panelJoint === "connector"
        ? "A divisória divide-se em peças iguais (P1.1, P1.2…) e cada corte leva uma emenda reta impressa à parte, onde as duas pontas encaixam como num conector."
        : "As peças encaixam uma na outra por uma emenda em chevron moldada na própria divisória."}</p>
    </section>
  </div>;
}

const formats: [Format, string][] = [["project", "Projeto 3MF"], ["scad", "OpenSCAD"], ["json", "JSON"]];

export function ExportEditor(props: {
  project: PrintProject | undefined; error: string | undefined; format: Format; text: string; progress: Progress | undefined;
  setFormat: (format: Format) => void; update: (text: string) => void; apply: () => void; copy: () => void;
  download: () => void; portable: () => void; generate: () => void;
}) {
  return <div class="panel-content export-editor">
    <div class="segments export-formats" role="group" aria-label="Formato de exportação">
      <For each={formats}>{([key, label]) =>
        <button type="button" aria-pressed={aria(props.format === key)} onClick={() => props.setFormat(key)}>{label}</button>
      }</For>
    </div>
    <Show when={props.format === "project"} fallback={<>
      <Field label={props.format === "json" ? "Documento JSON" : "OpenSCAD autocontido"}>
        <textarea id="export-text" class="code-field" spellcheck={false} value={props.text} onInput={event => props.update(event.currentTarget.value)} />
      </Field>
      <div class="node-actions">
        <button type="button" class="button small" onClick={props.copy}>Copiar</button>
        <button type="button" class="button small" onClick={props.download}>Descarregar</button>
        <button type="button" class="button small" onClick={props.portable}>HTML portátil</button>
        <Show when={props.format === "json"}><button type="button" class="button primary small" onClick={props.apply}>Aplicar JSON</button></Show>
      </div>
    </>}>
      <Show when={props.project} fallback={<p class="error-box" role="status">{props.error}</p>}>{project => <>
        <div class="export-intro"><span class="export-symbol"><Icon name="cube" size={24} /></span><div><h3>Projeto para Bambu Studio</h3>
          <p>As peças são segmentadas e posicionadas nas placas de impressão.</p></div></div>
        <div class="metrics project-facts">
          <div><strong>{project().printerName}</strong><span>{measure(project().bedWidth)} × {measure(project().bedDepth)} mm</span></div>
          <div><strong>{project().plates.length}</strong><span>Placas</span></div>
          <div><strong>{project().partCount}</strong><span>Peças</span></div>
        </div>
        <div class="plate-list">
          <For each={project().plates} fallback={<p class="note">O projeto ainda não tem peças de impressão.</p>}>{plate =>
            <div class="plate-row"><strong>{plate.name}</strong><span>{plate.items.length} {plate.items.length === 1 ? "peça" : "peças"}</span>
              <small>{plate.items.map(item => item.id).join(" · ")}</small></div>
          }</For>
        </div>
        <button type="button" class="button primary generate-button" disabled={Boolean(props.progress)} onClick={props.generate}>
          <Icon name="export" />{props.progress ? "A gerar projeto…" : "Gerar projeto 3MF"}
        </button>
        <Show when={props.progress}>{progress => <div class="generation-progress" role="status">
          <progress value={progress().done} max={Math.max(1, progress().total)} />
          <span>{progress().total ? `Lotes concluídos · ${progress().done} de ${progress().total}` : "A preparar as peças…"}</span>
        </div>}</Show>
      </>}</Show>
    </Show>
  </div>;
}
