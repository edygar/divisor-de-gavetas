import type { JSX } from "@solidjs/web";

const paths = {
  brand: "M3 3h18v18H3zM3 9h18M10 9v12m5-12v6h6",
  link: "M10 13a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1m2 6a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1",
  import: "M12 3v12m-4-4 4 4 4-4M5 15v5h14v-5",
  export: "M12 4v12m-4-8 4-4 4 4M5 15v5h14v-5",
  plan: "M3 4h18v16H3zM3 9h18m-9 0v11m5-11v5h4",
  cube: "m12 2 9 5v10l-9 5-9-5V7l9-5Zm0 10 9-5m-9 5L3 7m9 5v10",
  print: "M6 8V3h12v5M6 17H3V8h18v9h-3M6 14h12v7H6zm11-3h1",
  chevron: "m9 5 7 7-7 7",
  plus: "M12 5v14M5 12h14",
  close: "m6 6 12 12M6 18 18 6",
  sliders: "M4 7h6m4 0h6M4 17h10m4 0h2M10 4v6m4-6v6m0 4v6m4-6v6",
  eye: "M2 12S6 5 12 5s10 7 10 7-4 7-10 7S2 12 2 12Zm10-3a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z",
  drawer: "M4 4h16v16H4zm0 7h16m-10 4h4",
  rows: "M4 5h16v14H4zm0 7h16",
  columns: "M4 5h16v14H4zm8 0v14",
  cell: "M5 5h14v14H5z",
  joint: "M12 3v6m0 6v6M3 12h6m6 0h6M9 9h6v6H9z",
  up: "M12 20V4m-6 6 6-6 6 6",
  swap: "M4 8h15m-4-4 4 4-4 4m5 4H5m4-4-4 4 4 4",
  trash: "M4 6h16M9 6V3h6v3m3 0-1 15H7L6 6m4 4v7m4-7v7",
  center: "M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5m-4-12a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z",
  check: "m5 12 4 4L19 6",
  info: "M12 11v5m0-8h.01M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0Z",
} as const;

export function Icon(props: { name: keyof typeof paths; size?: number }) {
  return <svg aria-hidden="true" width={props.size ?? 18} height={props.size ?? 18} viewBox="0 0 24 24"
    fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
    <path d={paths[props.name]} />
  </svg>;
}

const formatter = new Intl.NumberFormat("pt-PT", { maximumFractionDigits: 2, useGrouping: false });
export const measure = (value: number) => formatter.format(value);
export const aria = (value: boolean) => value ? "true" : "false";

export function Field(props: { label: string; children: JSX.Element; full?: boolean }) {
  return <label class={["field", { full: props.full }]}><span>{props.label}</span>{props.children}</label>;
}
