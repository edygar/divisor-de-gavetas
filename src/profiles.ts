import reference from "./data/profiles.json" with { type: "json" };

type Point = [number, number];
/**
 * Os perfis L e T de referência estão deslocados do eixo da junção: os canais dos braços
 * ficam descentrados (0,35 mm no T a 2 mm) e as divisórias entram com interferência.
 * Medido pelas arestas do canal na boca de cada braço; depois disto todos os braços
 * terminam a 10,954, como no X.
 */
const profileShift: Record<"L" | "T", Point> = { L: [0.4252, 0.1225], T: [0.3492, 0.2796] };
const recenter = (points: number[][], [dx, dy]: Point) =>
  points.map(([x, y]) => [Math.round((x - dx) * 1e4) / 1e4, Math.round((y - dy) * 1e4) / 1e4]);
/**
 * Com o recuo de referência (3,10) os ombros da ponta em âncora sobrepõem-se ~0,25 mm aos
 * da cavidade e a peça, que entra a deslizar na vertical, não encaixa. A 2,77 a ponta fica
 * centrada entre o fundo da cavidade (2,70) e os ombros; a folga de encaixe soma-se a isto.
 */
const SEATED_SOCKET_INSET = 2.77;
export const profiles = {
  ...reference,
  socketAxisInset: SEATED_SOCKET_INSET,
  L: recenter(reference.L, profileShift.L),
  T: recenter(reference.T, profileShift.T),
};

/**
 * Quanto os conectores T e L passam para trás do eixo da junção (lado sem braço), na espessura
 * de referência. Numa moldura exterior é a distância mínima da parede da gaveta ao eixo.
 */
export const connectorBackReach = Math.max(
  ...profiles.T.map(([x]) => x), ...profiles.L.map(([x]) => x), ...profiles.L.map(([, y]) => -y));
