import { writeClipboard } from "@solid-primitives/clipboard";

export function download(filename: string, data: Blob | string, type = "text/plain;charset=utf-8") {
  const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  // WebKit can open the download asynchronously, after this handler returns.
  setTimeout(() => URL.revokeObjectURL(url), 300_000);
}

/** Fora de um contexto seguro (ex.: http na rede local) a API do clipboard falha; recorre a execCommand. */
export async function copy(text: string) {
  try {
    await writeClipboard(text);
  } catch {
    const active = document.activeElement;
    const field = document.createElement("textarea");
    field.value = text;
    field.setAttribute("readonly", "");
    field.style.cssText = "position:fixed;left:0;top:0;opacity:0";
    document.body.append(field);
    field.select();
    try {
      if (!document.execCommand("copy")) throw new Error("A cópia foi bloqueada pelo navegador.");
    } finally {
      field.remove();
      if (active instanceof HTMLElement) active.focus({ preventScroll: true });
    }
  }
}

export async function downloadPortable() {
  const filename = "editor-divisorias-modulares.html";
  let html: string;
  if (import.meta.env.MODE === "portable") {
    const clone = document.documentElement.cloneNode(true) as HTMLElement;
    clone.querySelector("#root")?.replaceChildren();
    html = "<!doctype html>\n" + clone.outerHTML;
  } else {
    const response = await fetch(new URL(filename, location.href));
    if (!response.ok) throw new Error("Não foi possível obter o HTML portátil.");
    html = await response.text();
  }
  download(filename, html, "text/html;charset=utf-8");
}
