import type { Manufacturing } from "./model.ts";

/** Parede de cada lado da ranhura, em mm: quatro linhas de um bico de 0,4 mm. */
const WALL = 1.6;
/** Comprimento de divisória que entra em cada braço, em mm. */
const SEAT_DEPTH = 8;
/** Folga entre o topo da divisória e o fundo da ranhura, em mm. */
const END_GAP = 0.3;
/** Alargamento a 45° nas entradas da ranhura: guia a divisória e absorve o alargamento da primeira camada. */
const FLARE = 0.4;
/** Abaixo disto a divisória não fica segura no braço. */
export const MIN_SEAT_DEPTH = 3;
/** Plástico mínimo entre duas ranhuras paralelas de um conector composto. */
export const MIN_WEB = 0.8;

const round = (value: number) => Math.round(value * 1000) / 1000;

/**
 * Encaixe reto: a divisória é uma placa retangular que entra numa ranhura de paredes paralelas.
 * `inset` é a distância do eixo da junção ao fundo da ranhura; `body`, a largura do braço.
 */
export function joint(m: Manufacturing) {
  const slot = round(m.panelThickness + 2 * m.slotClearance);
  const body = round(slot + 2 * WALL);
  const inset = round(body / 2);
  return { wall: WALL, slot, body, inset, depth: SEAT_DEPTH, arm: round(inset + SEAT_DEPTH), endGap: END_GAP, flare: FLARE };
}

/** Direções da máscara de uma junção: bit, ângulo em graus. A ordem é a dos braços no OpenSCAD. */
export const directions = [[1, 0], [2, 180], [4, 90], [8, 270]] as const;
