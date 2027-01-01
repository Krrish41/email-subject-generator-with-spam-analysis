// An elastic wire between two walls, and the two loose ends that are left when it snaps.

const NODES = 73;
const WAVE_SPEED = 250; // nodes per second
const DAMPING = 5.5;
const LONGEST_STEP = 1 / 300; // seconds, short enough for the wave speed
const ROPE_STEP = 1 / 120;

export class Wire {
  constructor(width, y) {
    this.width = width;
    this.y = y;
    this.sag = new Float32Array(NODES);
    this.speed = new Float32Array(NODES);
    this.load = new Float32Array(NODES);
    this.ends = null;
    this.rest = 0;
  }

  nodeAt(x) {
    return Math.min(Math.max((x / this.width) * (NODES - 1), 0), NODES - 1);
  }

  /** How far the wire hangs below its straight line at x, in pixels. */
  sagAt(x) {
    const place = this.nodeAt(x);
    const i = Math.min(Math.floor(place), NODES - 2);
    return this.sag[i] + (this.sag[i + 1] - this.sag[i]) * (place - i);
  }

  clearLoad() {
    this.load.fill(0);
  }

  /** Hangs a weight at x. `depth` is how deep this weight alone would pull the middle of the wire. */
  addLoad(x, depth) {
    const place = this.nodeAt(x);
    const i = Math.min(Math.floor(place), NODES - 2);
    const force = (depth * 4 * WAVE_SPEED * WAVE_SPEED) / (NODES - 1);
    this.load[i] += force * (1 - (place - i));
    this.load[i + 1] += force * (place - i);
  }

  pluck(x, speed, reach = 3) {
    const centre = this.nodeAt(x);
    for (let i = 1; i < NODES - 1; i += 1) {
      const distance = (i - centre) / reach;
      this.speed[i] += speed * Math.exp(-distance * distance);
    }
  }

  /** Pulls the whole wire down like a bowstring. */
  draw(speed) {
    for (let i = 1; i < NODES - 1; i += 1) this.speed[i] += speed * Math.sin((Math.PI * i) / (NODES - 1));
  }

  snap(x) {
    const cut = Math.round(Math.min(Math.max(this.nodeAt(x), 8), NODES - 9));
    const gap = this.width / (NODES - 1);
    const points = Array.from(this.sag, (sag, i) => {
      const y = this.y + sag;
      // The tension of the wire turns into speed, away from the cut.
      const back = (i < cut ? -1 : 1) * 5 * Math.exp(-Math.abs(i - cut) / 9);
      return { x: i * gap, y, oldX: i * gap - back, oldY: y - this.speed[i] / 120 };
    });
    // The ends at the walls never move.
    for (const held of [points[0], points[NODES - 1]]) Object.assign(held, { oldX: held.x, oldY: held.y });
    // The first step is owed at once, because before it there is no last place to come from.
    this.ends = { left: points.slice(0, cut), right: points.slice(cut).reverse(), gap, time: 0, owed: ROPE_STEP };
  }

  mend() {
    this.ends = null;
    this.sag.fill(0);
    this.speed.fill(0);
  }

  move(seconds) {
    if (this.ends) {
      this.moveEnds(seconds);
      return;
    }
    const steps = Math.max(1, Math.ceil(seconds / LONGEST_STEP));
    const time = seconds / steps;
    const stiffness = WAVE_SPEED * WAVE_SPEED;
    const { sag, speed, load } = this;
    let energy = 0;
    for (let step = 0; step < steps; step += 1) {
      for (let i = 1; i < NODES - 1; i += 1) {
        const pull = stiffness * (sag[i - 1] - 2 * sag[i] + sag[i + 1]) + load[i];
        speed[i] += (pull - DAMPING * speed[i]) * time;
      }
      for (let i = 1; i < NODES - 1; i += 1) sag[i] += speed[i] * time;
    }
    for (let i = 1; i < NODES - 1; i += 1) energy = Math.max(energy, Math.abs(speed[i]));
    this.rest = energy;
  }

  moveEnds(seconds) {
    const { ends } = this;
    ends.time += seconds;
    this.rest = ends.time < 3.5 ? 100 : 0;
    ends.owed += seconds;
    while (ends.owed >= ROPE_STEP) {
      ends.owed -= ROPE_STEP;
      for (const rope of [ends.left, ends.right]) {
        for (let i = 1; i < rope.length; i += 1) {
          const p = rope[i];
          const dx = (p.x - p.oldX) * 0.992;
          const dy = (p.y - p.oldY) * 0.992;
          p.oldX = p.x;
          p.oldY = p.y;
          p.x += dx;
          p.y += dy + 0.16;
        }
        for (let round = 0; round < 6; round += 1) {
          for (let i = 1; i < rope.length; i += 1) {
            const a = rope[i - 1];
            const b = rope[i];
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const length = Math.hypot(dx, dy) || 1;
            const push = (length - ends.gap) / length;
            const share = i === 1 ? 0 : 0.5;
            a.x += dx * push * share;
            a.y += dy * push * share;
            b.x -= dx * push * (1 - share);
            b.y -= dy * push * (1 - share);
          }
        }
      }
    }
  }

  /** Adds the wire to the current path of a canvas. */
  trace(context) {
    if (this.ends) {
      // Between two steps each point is on its way from the last place to the next.
      const share = Math.min(this.ends.owed / ROPE_STEP, 1);
      const between = ({ x, y, oldX, oldY }) => ({ x: oldX + (x - oldX) * share, y: oldY + (y - oldY) * share });
      for (const rope of [this.ends.left, this.ends.right]) traceThrough(context, rope.map(between));
      return;
    }
    const gap = this.width / (NODES - 1);
    traceThrough(context, Array.from(this.sag, (sag, i) => ({ x: i * gap, y: this.y + sag })));
  }
}

/** Draws a glowing weight that stands on the wire. `colour` is "red green blue". */
export function drawHotWeight(context, wire, x, colour) {
  const y = wire.y + wire.sagAt(x) - 9;
  const light = context.createRadialGradient(x, y, 0, x, y, 60);
  light.addColorStop(0, `rgb(${colour} / 0.75)`);
  light.addColorStop(1, `rgb(${colour} / 0)`);
  context.fillStyle = light;
  context.fillRect(x - 60, y - 60, 120, 120);
  context.fillStyle = `rgb(${colour})`;
  context.fillRect(x - 16, y - 9, 32, 17);
}

function traceThrough(context, points) {
  context.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length - 1; i += 1) {
    const middleX = (points[i].x + points[i + 1].x) / 2;
    const middleY = (points[i].y + points[i + 1].y) / 2;
    context.quadraticCurveTo(points[i].x, points[i].y, middleX, middleY);
  }
  const last = points[points.length - 1];
  context.lineTo(last.x, last.y);
}
