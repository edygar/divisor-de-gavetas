import reference from "./data/profiles.json" with { type: "json" };
import { wallMode, type Manufacturing } from "./model.ts";

/**
 * Sapata de parede: recebe a ponta de uma divisória que toca a parede da gaveta.
 * Referencial local: parede em x = 0, divisória a sair em +x, em milímetros.
 *
 *   mola (arco)  base   bossa com a cavidade da ponta
 *      (|        ||====[ ≺ ]=========  divisória
 */
export const WALL = {
  /** Espessura da base plana que se apoia na parede (ou na mola). */
  plate: 2.4,
  /** Distância da base à parede no modo com mola: espaço para a lâmina fletir. */
  springGap: 2,
  /** Quanto a lâmina, em repouso, ultrapassa a parede; fica comprimida ao montar. */
  preload: 1,
  /** Espessura da lâmina: duas linhas com bico de 0,4 mm. */
  leaf: 0.9,
  /** Material à volta da cavidade da ponta. */
  bossWall: 1.2,
  /** Comprimento da bossa para lá do pescoço da ponta. */
  collar: 1.6,
  /** Meia largura da base: máxima e mínima. */
  maxHalf: 12,
  minHalf: 5,
} as const;

/** Distância da parede ao nariz da ponta da divisória. */
export function wallInset(m: Manufacturing) {
  return (wallMode(m) === "spring" ? WALL.springGap : 0) + WALL.plate;
}

/** Limites da peça no referencial local, para o planeamento das placas. */
export function wallBounds(m: Manufacturing, half: number) {
  const scale = m.panelThickness / reference.basePanelThickness;
  const minX = wallMode(m) === "spring" ? -WALL.preload : 0;
  const maxX = wallInset(m) + reference.tipDepth * scale + WALL.collar;
  return { minX, maxX, half };
}
