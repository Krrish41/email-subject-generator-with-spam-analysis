// Letter shapes that can have any weight between light and heavy, and their drawing as solid blocks.

const FALLBACK_FONT = '"Science Gothic", system-ui, sans-serif';
const CURVE_STEPS = 3;

export class Letters {
  static async load() {
    const response = await fetch("/scale/letters.json");
    if (!response.ok) throw new Error(`The letter shapes are missing (HTTP ${response.status}).`);
    return new Letters(await response.json());
  }

  constructor(data) {
    this.unit = 1 / data.unitsPerEm;
    this.capHeight = data.capHeight * this.unit;
    this.shapes = data.letters;
    this.measured = new Map();
    this.blended = new Float32Array(2000);
    this.ruler = document.createElement("canvas").getContext("2d");
  }

  has(letter) {
    return letter in this.shapes;
  }

  /** Width in parts of the font size. */
  width(letter, weight) {
    const shape = this.shapes[letter];
    if (shape) return (shape[0] + (shape[1] - shape[0]) * weight) * this.unit;
    if (!this.measured.has(letter)) {
      this.ruler.font = `400 100px ${FALLBACK_FONT}`;
      this.measured.set(letter, this.ruler.measureText(letter).width / 100);
    }
    return this.measured.get(letter);
  }

  /**
   * Calculates where the letter is on the screen. `place(x, y)` turns a point of the letter, measured in
   * parts of the font size from the left end of its baseline, into a point on the screen.
   */
  outline(letter, weight, place) {
    const [, , commands, light, heavy] = this.shapes[letter];
    const { blended, unit } = this;
    const point = { x: 0, y: 0 };
    for (let i = 0; i < light.length; i += 2) {
      place(
        (light[i] + (heavy[i] - light[i]) * weight) * unit,
        (light[i + 1] + (heavy[i + 1] - light[i + 1]) * weight) * unit,
        point,
      );
      blended[i] = point.x;
      blended[i + 1] = point.y;
    }
    return commands;
  }

  /** The front of the letter as a path. Call it after `outline`. */
  front(commands) {
    const path = new Path2D();
    const p = this.blended;
    let i = 0;
    for (const command of commands) {
      if (command === "M") path.moveTo(p[i++], p[i++]);
      else if (command === "L") path.lineTo(p[i++], p[i++]);
      else if (command === "Q") path.quadraticCurveTo(p[i++], p[i++], p[i++], p[i++]);
      else path.closePath();
    }
    return path;
  }

  /**
   * The visible sides of the block, which run towards the vanishing point: one path for those that
   * face up and one for those that face down. Call it after `outline`.
   */
  sides(commands, vanishX, vanishY, depth) {
    const up = new Path2D();
    const down = new Path2D();
    const p = this.blended;
    let i = 0;
    let startX = 0;
    let startY = 0;
    let x = 0;
    let y = 0;

    const side = (toX, toY) => {
      const alongX = toX - x;
      const alongY = toY - y;
      const backX = (vanishX - x) * depth;
      const backY = (vanishY - y) * depth;
      if (backX * alongY - backY * alongX > 0) {
        const path = alongX > 0 ? up : down;
        path.moveTo(x, y);
        path.lineTo(toX, toY);
        path.lineTo(toX + (vanishX - toX) * depth, toY + (vanishY - toY) * depth);
        path.lineTo(x + backX, y + backY);
        path.closePath();
      }
      x = toX;
      y = toY;
    };

    for (const command of commands) {
      if (command === "M") {
        startX = x = p[i++];
        startY = y = p[i++];
      } else if (command === "L") {
        side(p[i++], p[i++]);
      } else if (command === "Q") {
        const fromX = x;
        const fromY = y;
        const controlX = p[i++];
        const controlY = p[i++];
        const toX = p[i++];
        const toY = p[i++];
        for (let step = 1; step <= CURVE_STEPS; step += 1) {
          const t = step / CURVE_STEPS;
          const a = (1 - t) * (1 - t);
          const b = 2 * t * (1 - t);
          side(a * fromX + b * controlX + t * t * toX, a * fromY + b * controlY + t * t * toY);
        }
      } else {
        side(startX, startY);
      }
    }
    return { up, down };
  }

  /** The corners of the letter for the collision shape, in parts of the font size, y downwards. */
  corners(letter, weight) {
    if (!this.has(letter)) {
      const width = this.width(letter, weight);
      return [
        { x: 0, y: -0.75 },
        { x: width, y: -0.75 },
        { x: width, y: 0.1 },
        { x: 0, y: 0.1 },
      ];
    }
    const points = [];
    this.outline(letter, weight, (x, y, point) => {
      points.push({ x, y: -y });
      point.x = 0;
      point.y = 0;
    });
    return points;
  }
}
