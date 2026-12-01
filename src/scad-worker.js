const engineUrl = "https://cdn.jsdelivr.net/npm/openscad-wasm-prebuilt@1.2.0/dist/openscad.js";

globalThis.onmessage = async ({ data: { scad, font } }) => {
  const messages = [];
  try {
    const [{ createOpenSCAD }, fontResponse] = await Promise.all([import(engineUrl), fetch(font)]);
    if (!fontResponse.ok) throw new Error("Não foi possível carregar a fonte de gravação.");
    const engine = await createOpenSCAD({ print() {}, printErr: message => messages.push(message) });
    const instance = engine.getInstance();
    const { FS } = instance;
    for (const directory of ["/etc", "/etc/fonts", "/fonts"]) FS.mkdir(directory);
    FS.writeFile("/etc/fonts/fonts.conf",
      '<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "fonts.dtd"><fontconfig><dir>/fonts</dir><cachedir>/tmp</cachedir></fontconfig>');
    FS.writeFile("/fonts/LiberationSans-Bold.ttf", new Uint8Array(await fontResponse.arrayBuffer()));
    FS.writeFile("/input.scad", scad);
    const exitCode = instance.callMain(["--backend=Manifold", "--export-format=asciistl", "-o", "/output.stl", "/input.scad"]);
    if (exitCode !== 0) throw new Error(`O OpenSCAD terminou com código ${exitCode}.`);
    const stl = FS.readFile("/output.stl", { encoding: "utf8" });
    const buffer = new TextEncoder().encode(stl).buffer;
    globalThis.postMessage({ buffer }, [buffer]);
  } catch (error) {
    const cause = messages.find(message => /ERROR:|empty|WARNING:/.test(message)) || error?.message || String(error);
    globalThis.postMessage({ error: cause });
  }
};
