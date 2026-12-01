import { createEffect, createMemo, For, onSettled, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import type { Analysis, Panel, Region } from "./geometry.ts";
import { aria, Icon, measure } from "./ui.tsx";
import { nodeNames } from "./model.ts";
import { connectorNames, type ConnectorItem } from "./connectors.ts";

type Candidate = [x: number, y: number, angle: number];
const padding = 34;
const positions = [0.50, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74, 0.18, 0.82, 0.10, 0.90];

function panelCandidates(panel: Panel) {
  const dx = panel.x2 - panel.x1, dy = panel.y2 - panel.y1;
  const length = Math.max(0.001, Math.hypot(dx, dy));
  return [10, 14, 18].flatMap(offset => positions.flatMap(fraction => [1, -1].map((side): Candidate => [
    panel.x1 + dx * fraction - dy / length * offset * side,
    panel.y1 + dy * fraction + dx / length * offset * side, 0,
  ])));
}

function dimensionCandidates(cell: Region, vertical: boolean): Candidate[] {
  const { x, y, w, h } = cell;
  const inset = Math.min(8, Math.max(3, Math.min(w, h) * 0.07));
  return vertical
    ? [[x + inset, y + h / 2, -90], [x + w - inset, y + h / 2, -90], [x + inset, y + h * 0.30, -90], [x + w - inset, y + h * 0.70, -90]]
    : [[x + w / 2, y + inset, 0], [x + w / 2, y + h - inset, 0], [x + w * 0.30, y + inset, 0], [x + w * 0.70, y + h - inset, 0]];
}

function transform([x, y, angle]: Candidate) {
  return `translate(${x} ${y}) rotate(${angle})`;
}

function arrangeDiagnostics(svg: SVGSVGElement) {
  if (!svg.getBoundingClientRect().width) return;
  const occupied = [...svg.querySelectorAll(".cell-label,.junction,.outer-dimension")].map(node => node.getBoundingClientRect());
  const labels = svg.querySelectorAll<SVGGElement>(".diagnostic-label");
  for (const label of labels) {
    label.style.display = "";
    const candidates = label.dataset.candidates!.split(";").map(value => value.split(",").map(Number) as Candidate);
    const required = label.dataset.required === "true";
    let placed = false;
    for (const [index, candidate] of candidates.entries()) {
      label.setAttribute("transform", transform(candidate));
      const bounds = label.getBoundingClientRect();
      const collision = occupied.some(box => bounds.left < box.right + 4 && bounds.right > box.left - 4 &&
        bounds.top < box.bottom + 4 && bounds.bottom > box.top - 4);
      if ((!collision && bounds.width > 0) || (required && index === candidates.length - 1)) {
        occupied.push(bounds);
        placed = true;
        break;
      }
    }
    if (!placed) label.style.display = "none";
  }
}

function CellLabel(props: { cell: Region }) {
  const cell = props.cell;
  const label = String(cell.node.label ?? "");
  const inset = Math.min(8, Math.max(1, Math.min(cell.w, cell.h) * 0.15));
  const w = cell.w - 2 * inset, h = cell.h - 2 * inset;
  if (!label || w < 5 || h < 5) return null;
  const estimate = Math.max(12, label.length * 12 * 0.58);
  const horizontal = Math.min(1, w / estimate, h / 12);
  const vertical = Math.min(1, h / estimate, w / 12);
  const rotated = vertical > horizontal * 1.08;
  const size = Math.max(5, 12 * (rotated ? vertical : horizontal));
  const length = rotated ? h : w;
  const compressed = label.length * size * 0.58 > length;
  return <text class="cell-label" font-size={String(size)} transform={transform([cell.x + cell.w / 2, cell.y + cell.h / 2, rotated ? -90 : 0])}
    textLength={compressed ? length : undefined} lengthAdjust={compressed ? "spacingAndGlyphs" : undefined}>
    <title>{label}</title>{label}
  </text>;
}

function keyboard(action: () => void): JSX.EventHandler<SVGElement, KeyboardEvent> {
  return event => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      action();
    }
  };
}

export default function Plan(props: {
  analysis: Analysis; selected: string; selectedPanel: string | undefined; diagnostic: boolean; visible: boolean;
  recenter: number; onSelect: (id: string) => void; onPanel: (id: string) => void;
  connectors: ConnectorItem[]; selectedConnector: string | undefined; onConnector: (code: string) => void;
}) {
  let viewport!: HTMLDivElement;
  let svg!: SVGSVGElement;
  let layoutFrame = 0;
  const width = () => props.analysis.document.settings.width;
  const depth = () => props.analysis.document.settings.depth;
  const measuredCells = createMemo(() => props.analysis.cells.filter(cell => cell.w >= 18 && cell.h >= 18));
  const markers = createMemo(() => props.analysis.junctions.filter(junction => junction.kind !== "I" && junction.kind !== "NONE"));
  const connectorByNode = createMemo(() => new Map(props.connectors.flatMap(item => item.nodes.map(node => [node.id, item] as const))));
  const pickedConnector = createMemo(() => props.connectors.find(item => item.code === props.selectedConnector));
  // A selected row/column group outlines each of its direct children, numbered in layout order.
  const selectedGroup = createMemo(() => props.analysis.regions.find(region => region.node.id === props.selected && region.node.type !== "cell"));
  const groupChildren = createMemo(() => {
    const group = selectedGroup();
    return group ? props.analysis.regions.filter(region => region.parentId === group.node.id) : [];
  });
  const center = () => viewport.scrollTo((viewport.scrollWidth - viewport.clientWidth) / 2, (viewport.scrollHeight - viewport.clientHeight) / 2);
  function scheduleLabels() {
    cancelAnimationFrame(layoutFrame);
    layoutFrame = requestAnimationFrame(() => { if (svg.isConnected) arrangeDiagnostics(svg); });
  }
  onSettled(() => {
    center();
    const observer = new ResizeObserver(scheduleLabels);
    observer.observe(svg);
    void document.fonts.ready.then(() => { if (svg.isConnected) scheduleLabels(); });
    return () => {
      observer.disconnect();
      cancelAnimationFrame(layoutFrame);
    };
  });
  createEffect(() => [props.analysis, props.diagnostic, props.visible], scheduleLabels);
  createEffect(() => props.recenter, () => {
    const frame = requestAnimationFrame(center);
    return () => cancelAnimationFrame(frame);
  });

  return <div class="plan-stage" hidden={!props.visible}>
    <div class="plan-viewport" ref={element => { viewport = element; }}>
      <div class="plan-paper">
        <svg ref={element => { svg = element; }} class="plan-svg" aria-label="Planta da gaveta"
          viewBox={`-${padding} -${padding} ${width() + padding * 2} ${depth() + padding * 2}`}>
          <rect class={["drawer-outline", { "outline-selected": props.selected === props.analysis.document.layout.id }]}
            x="0" y="0" width={width()} height={depth()} rx="2" />
          <For each={props.analysis.regions}>{region =>
            <rect class={["region", { "region-selected": props.selected === region.node.id && Boolean(region.parentId), "is-cell": region.node.type === "cell" }]}
              x={region.x} y={region.y} width={Math.max(0, region.w)} height={Math.max(0, region.h)}
              role={region.node.type === "cell" ? "button" : undefined}
              tabindex={region.node.type === "cell" && region.w > 0 && region.h > 0 ? 0 : undefined}
              aria-label={String(region.node.label || nodeNames[region.node.type])}
              aria-pressed={region.node.type === "cell" ? aria(props.selected === region.node.id) : undefined}
              onClick={() => props.onSelect(region.node.id)} onKeyDown={keyboard(() => props.onSelect(region.node.id))} />
          }</For>
          <For each={props.analysis.dividers}>{line =>
            <line class="divider" x1={line.axis === "h" ? line.a : line.c} y1={line.axis === "h" ? line.c : line.a}
              x2={line.axis === "h" ? line.b : line.c} y2={line.axis === "h" ? line.c : line.b} />
          }</For>
          <For each={props.analysis.panels}>{panel =>
            <line class={["wall-target", { picked: props.selectedPanel === panel.id }]} x1={panel.x1} y1={panel.y1} x2={panel.x2} y2={panel.y2}
              onClick={() => props.onPanel(panel.id)}>
              <title>{panel.id} · {measure(panel.length)} mm</title>
            </line>
          }</For>
          <Show when={selectedGroup()}>{group => <g class="group-outline" aria-hidden="true">
            <rect class="group-selection" x={group().x - 3} y={group().y - 3} width={Math.max(0, group().w + 6)} height={Math.max(0, group().h + 6)} rx="2" />
            <For each={groupChildren()}>{(child, index) => {
              const inset = () => Math.min(2.4, child.w / 4, child.h / 4);
              return <Show when={child.w > 0 && child.h > 0}>
                <rect class="child-outline" x={child.x + inset()} y={child.y + inset()} rx="1.5"
                  width={Math.max(0, child.w - 2 * inset())} height={Math.max(0, child.h - 2 * inset())} />
                <Show when={child.w >= 14 && child.h >= 12}>
                  <g class="child-index" transform={`translate(${child.x + inset() + 6.5} ${child.y + inset() + 5.5})`}>
                    <rect x="-5" y="-4" width="10" height="8" rx="1.5" /><text y=".3">{index() + 1}</text>
                  </g>
                </Show>
              </Show>;
            }}</For>
          </g>}</Show>
          <For each={props.analysis.wallConnectors}>{wall =>
            <rect class="wall-shoe" aria-hidden="true" transform={`translate(${wall.x} ${wall.y}) rotate(${wall.rotation})`}
              x="0.6" y={-wall.half} width="2.4" height={2 * wall.half} rx="0.6" />
          }</For>
          <For each={props.analysis.cells}>{cell => <CellLabel cell={cell} />}</For>
          <g class="outer-dimension">
            <path d={`M0 -9V-21M0 -15H${width()}M${width()} -9V-21M-2 -13L2 -17M${width() - 2} -13L${width() + 2} -17`} />
            <text x={width() / 2} y="-16">{measure(width())} mm</text>
          </g>
          <g class="outer-dimension">
            <path d={`M-8 0H-22M-15 0V${depth()}M-8 ${depth()}H-22M-17 2L-13 -2M-17 ${depth() + 2}L-13 ${depth() - 2}`} />
            <text transform={`translate(-16 ${depth() / 2}) rotate(-90)`}>{measure(depth())} mm</text>
          </g>
          <Show when={pickedConnector()}>{item => <g class="connector-highlight" aria-hidden="true">
            <Show when={item().nodes.length === 2}>
              <line x1={item().nodes[0].x} y1={item().nodes[0].y} x2={item().nodes[1].x} y2={item().nodes[1].y} />
            </Show>
            <For each={item().nodes}>{node => <circle cx={node.x} cy={node.y} r="10" />}</For>
          </g>}</Show>
          <Show when={props.diagnostic}>
            <For each={markers()}>{node => {
              const item = () => connectorByNode().get(node.id);
              const picked = () => Boolean(item()) && item()!.code === props.selectedConnector;
              return <g class={["junction", { endpoint: node.kind === "END", selectable: Boolean(item()), picked: picked() }]}
                transform={transform([node.x, node.y, 0])}
                role={item() ? "button" : undefined} tabindex={item() ? 0 : undefined}
                aria-label={item() ? `${item()!.code} · ${connectorNames[item()!.kind]}` : undefined}
                aria-pressed={item() ? aria(picked()) : undefined}
                onClick={() => { const code = item()?.code; if (code) props.onConnector(code); }}
                onKeyDown={keyboard(() => { const code = item()?.code; if (code) props.onConnector(code); })}>
                <circle r={node.kind === "END" ? 2.4 : 6.4} />
                <Show when={node.kind !== "END"}><text y=".4">{node.kind}</text></Show>
                <title>{item() ? `${item()!.code} · ${connectorNames[item()!.kind]}` : `${node.kind} · máscara ${node.mask}`}</title>
              </g>;
            }}</For>
            <For each={props.analysis.panels}>{panel =>
              <g class={["diagnostic-label", "panel-code", { picked: props.selectedPanel === panel.id }]}
                data-required="true" data-candidates={panelCandidates(panel).map(candidate => candidate.join(",")).join(";")}
                role="button" tabindex="0" aria-label={`${panel.id} · ${measure(panel.length)} mm`}
                aria-pressed={aria(props.selectedPanel === panel.id)}
                onClick={() => props.onPanel(panel.id)} onKeyDown={keyboard(() => props.onPanel(panel.id))}>
                <rect x="-9" y="-5.5" width="18" height="11" rx="2" />
                <text y=".4">{panel.id}</text>
                <title>{panel.id} · {measure(panel.length)} mm</title>
              </g>
            }</For>
            <For each={[false, true]}>{vertical =>
              <For each={measuredCells()}>{cell =>
                <g class="diagnostic-label cell-dimension" data-candidates={dimensionCandidates(cell, vertical).map(candidate => candidate.join(",")).join(";")}
                  font-size={String(Math.max(5, Math.min(8, Math.min(cell.w, cell.h) * 0.1)))}>
                  <text>{measure(vertical ? cell.h : cell.w)} mm</text>
                </g>
              }</For>
            }</For>
          </Show>
        </svg>
      </div>
    </div>
    <button class="button icon-button center-plan" type="button" title="Centrar planta" aria-label="Centrar planta" onClick={center}><Icon name="center" /></button>
  </div>;
}
