import "server-only";
import { randomInt } from "node:crypto";
import { ImageResponse } from "next/og";

/**
 * The captcha picture: a row of digits, each inside a shape. The person types
 * only the digits inside one kind of shape, so reading every digit off the
 * picture is not enough. Digits are drawn as bent strokes, not with a font.
 */

const WIDTH = 960;
const HEIGHT = 340;
const CELLS = 8;
const MARGIN = 24;
/** How many digits have to be typed. */
export const ANSWER_LENGTH = 4;

const SHAPES = ["circle", "square", "triangle"] as const;
type Shape = (typeof SHAPES)[number];

/** "Введите цифры, которые стоят …" */
const SHAPE_TEXT: Record<Shape, string> = { circle: "в кругах", square: "в квадратах", triangle: "в треугольниках" };

const COLORS = ["#ff8a65", "#ffd54f", "#81c784", "#4fc3f7", "#ba9bff", "#f48fb1"];

type Point = [x: number, y: number];

// Digits as strokes in a box from -1 to 1 (x) and -1.5 to 1.5 (y).
const DIGITS: Point[][][] = [
  [[[0, -1.5], [0.75, -1.1], [0.95, 0], [0.75, 1.1], [0, 1.5], [-0.75, 1.1], [-0.95, 0], [-0.75, -1.1], [0, -1.5]]],
  [[[-0.6, -0.8], [0.1, -1.5], [0.1, 1.5]], [[-0.6, 1.5], [0.8, 1.5]]],
  [[[-0.85, -0.8], [-0.5, -1.4], [0.3, -1.5], [0.85, -0.9], [0.6, -0.1], [-0.9, 1.5], [0.95, 1.5]]],
  [[[-0.8, -1.2], [0, -1.5], [0.75, -1.1], [0.7, -0.4], [0, -0.1], [0.8, 0.3], [0.85, 1], [0.1, 1.5], [-0.85, 1.2]]],
  [[[0.5, 1.5], [0.5, -1.5], [-0.95, 0.6], [1, 0.6]]],
  [[[0.8, -1.5], [-0.7, -1.5], [-0.8, -0.2], [0.2, -0.4], [0.9, 0.3], [0.7, 1.2], [-0.1, 1.5], [-0.9, 1.2]]],
  [[[0.7, -1.4], [-0.3, -1.1], [-0.9, 0], [-0.8, 1], [0, 1.5], [0.8, 1], [0.8, 0.3], [0.1, -0.1], [-0.8, 0.4]]],
  [[[-0.9, -1.5], [0.9, -1.5], [-0.2, 1.5]], [[-0.4, 0.1], [0.7, 0.1]]],
  [[[0, -0.15], [-0.7, -0.6], [-0.6, -1.3], [0, -1.5], [0.6, -1.3], [0.7, -0.6], [0, -0.15], [-0.85, 0.5], [-0.75, 1.25], [0, 1.5], [0.75, 1.25], [0.85, 0.5], [0, -0.15]]],
  [[[0.8, -0.4], [-0.1, 0.1], [-0.8, -0.3], [-0.8, -1], [0, -1.5], [0.8, -1], [0.9, 0], [0.3, 1.1], [-0.7, 1.4]]],
];

const pick = <T,>(items: readonly T[]) => items[randomInt(items.length)];
/** Random number from `min` to `max`. */
const rand = (min: number, max: number) => min + (randomInt(10_001) / 10_000) * (max - min);
const n = (value: number) => value.toFixed(1);

function shuffle<T>(items: T[]) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function shapeSvg(shape: Shape, color: string) {
  const style = `fill="${color}" fill-opacity="${rand(0.1, 0.24).toFixed(2)}" stroke="${color}" stroke-width="5" stroke-linejoin="round"`;
  if (shape === "circle") return `<circle r="${n(rand(48, 53))}" ${style}/>`;
  if (shape === "square") {
    const half = rand(44, 48);
    return `<rect x="${n(-half)}" y="${n(-half)}" width="${n(half * 2)}" height="${n(half * 2)}" ${style}/>`;
  }
  // Lower centre, so that the digit sits in the wide part.
  return `<path d="M0 -76 L63 42 L-63 42 Z" ${style}/>`;
}

function digitSvg(digit: number, scale: number, color: string) {
  const lean = rand(-0.18, 0.18);
  const strokes = DIGITS[digit].map((stroke) => {
    const points = stroke.map(([x, y]) => `${n((x + lean * y + rand(-0.07, 0.07)) * scale)} ${n((y + rand(-0.07, 0.07)) * scale)}`);
    return `M${points.join(" L")}`;
  });
  return `<path d="${strokes.join(" ")}" fill="none" stroke="${color}" stroke-width="${n(rand(6, 8))}" stroke-linecap="round" stroke-linejoin="round"/>`;
}

function noiseSvg() {
  const lines = Array.from({ length: 7 }, () => {
    const y = () => n(rand(10, HEIGHT - 10));
    return `<path d="M-10 ${y()} C${WIDTH / 3} ${y()} ${(WIDTH / 3) * 2} ${y()} ${WIDTH + 10} ${y()}" fill="none" stroke="${pick(COLORS)}" stroke-opacity="0.55" stroke-width="${n(rand(2, 3.5))}"/>`;
  });
  const dots = Array.from(
    { length: 150 },
    () => `<circle cx="${n(rand(0, WIDTH))}" cy="${n(rand(0, HEIGHT))}" r="${n(rand(1, 3))}" fill="${pick(COLORS)}" fill-opacity="0.5"/>`,
  );
  return lines.join("") + dots.join("");
}

export type CaptchaPicture = { png: Blob; answer: string; where: string };

export async function drawCaptcha(): Promise<CaptchaPicture> {
  const target = pick(SHAPES);
  const others = SHAPES.filter((shape) => shape !== target);
  const shapes = shuffle(Array.from({ length: CELLS }, (_, i) => (i < ANSWER_LENGTH ? target : others[i % others.length])));
  const cells = shapes.map((shape) => ({ shape, digit: randomInt(10) }));

  const step = (WIDTH - MARGIN * 2) / CELLS;
  const body = cells.map(({ shape, digit }, i) => {
    const x = MARGIN + step * (i + 0.5) + rand(-4, 4);
    const y = HEIGHT / 2 + rand(-65, 65);
    // Colours say nothing about the shape. The digit leans on its own, a little.
    return [
      `<g transform="translate(${n(x)} ${n(y)})">`,
      `<g transform="rotate(${n(rand(-11, 11))})">${shapeSvg(shape, pick(COLORS))}</g>`,
      `<g transform="rotate(${n(rand(-16, 16))})">${digitSvg(digit, shape === "triangle" ? 17 : 20, "#f3f4f7")}</g>`,
      "</g>",
    ].join("");
  });

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}"><rect width="100%" height="100%" fill="#0b0d12"/>${body.join("")}${noiseSvg()}</svg>`;
  const src = `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
  const image = new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex" }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- ImageResponse renders plain <img> */}
        <img src={src} width={WIDTH} height={HEIGHT} alt="" />
      </div>
    ),
    { width: WIDTH, height: HEIGHT },
  );

  return {
    png: new Blob([await image.arrayBuffer()], { type: "image/png" }),
    answer: cells
      .filter((cell) => cell.shape === target)
      .map((cell) => cell.digit)
      .join(""),
    where: SHAPE_TEXT[target],
  };
}
