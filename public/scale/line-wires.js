// The written lines, each one on its own elastic wire. Their points pull the wire down, like on the scale.

import { wantsStillness } from "/api.js";
import { drawHotWeight, Wire } from "/scale/wire.js";

const COLOUR = "#0d2733";
const GLOW = "255 106 26";
const LAND_MS = 360;
const LEAVE_MS = 340;
const NEXT_ROW_MS = 80;
const WRITE_ROW_MS = 820; // the hot weight runs along one wire
const OWN_WEIGHT = 5; // pixels that a line without points pulls its wire down
const DEEPEST = 26;

export class LineWires {
  /** `box` gets the class is-empty while no line is on the wires. */
  constructor(box, canvas, list) {
    this.box = box;
    this.canvas = canvas;
    this.list = list;
    this.context = canvas.getContext("2d");
    this.rows = [];
    this.writingFrom = null;
    new ResizeObserver(() => this.measure()).observe(list);
  }

  /** Puts new lines on the wires, at once or as soon as the visitor can see them. */
  show(items, { atFirstSight = false } = {}) {
    this.list.replaceChildren(...items);
    this.measure();
    if (!atFirstSight || wantsStillness.matches) {
      this.land();
      return;
    }
    this.box.classList.add("is-empty");
    this.firstSight = new IntersectionObserver(
      ([entry]) => (entry.isIntersecting || entry.boundingClientRect.top < 0) && this.land(),
      { rootMargin: "0px 0px -20% 0px" },
    );
    this.firstSight.observe(this.list);
  }

  /** Lets the lines on the list land on the wires from above. Also brings back lines that had to leave. */
  land() {
    this.firstSight?.disconnect();
    this.writingFrom = null;
    this.box.classList.remove("is-empty");
    this.list.inert = false;
    if (wantsStillness.matches) {
      for (const row of this.rows) row.isOn = true;
      this.settle();
      return;
    }
    this.rows.forEach((row, i) => {
      const fall = row.item.animate([{ transform: "translateY(-3rem)", opacity: 0 }, { transform: "none", opacity: 1 }], {
        duration: LAND_MS,
        delay: i * NEXT_ROW_MS,
        easing: "cubic-bezier(0.55, 0, 0.9, 0.6)",
        fill: "backwards",
      });
      fall.onfinish = () => {
        row.isOn = true;
        row.wire.pluck(row.centre, 260 + 6 * row.points, 6);
        this.wake();
      };
    });
    this.wake();
  }

  /** The wires throw their lines off. Then a hot weight runs along them until new lines land. */
  async letGo() {
    this.firstSight?.disconnect();
    const hadLines = !this.box.classList.contains("is-empty");
    this.box.classList.add("is-empty");
    this.list.inert = true;
    for (const row of this.rows) row.isOn = false;
    if (wantsStillness.matches) {
      this.settle();
      return;
    }
    this.writingFrom = performance.now() + (hadLines ? LEAVE_MS : 0);
    this.wake();
    if (!hadLines) return;
    const leaving = this.rows.map((row, i) => {
      for (const animation of row.item.getAnimations()) animation.cancel();
      row.wire.pluck(row.centre, -640, 7);
      return row.item.animate([{ transform: "none", opacity: 1 }, { transform: "translateY(-3.5rem)", opacity: 0 }], {
        duration: LEAVE_MS,
        delay: i * 30,
        easing: "cubic-bezier(0.5, 0, 0.9, 0.6)",
        fill: "backwards",
      }).finished;
    });
    await Promise.allSettled(leaving);
  }

  measure() {
    const { canvas, list, rows } = this;
    const width = list.clientWidth;
    const height = canvas.clientHeight;
    const density = Math.min(window.devicePixelRatio || 1, 1.5);
    // The canvas is wider than the list, so that the glow is not cut off at the ends of the wires.
    canvas.width = Math.round(canvas.clientWidth * density);
    canvas.height = Math.round(height * density);
    this.context.setTransform(density, 0, 0, density, ((canvas.clientWidth - width) / 2) * density, 0);

    let isNewWidth = false;
    const items = [...list.children].filter((item) => item.offsetHeight > 0);
    this.rows = items.map((item, i) => {
      const y = item.offsetTop + item.offsetHeight - 1;
      const row = rows.find((old) => old.item === item) ?? { item, isOn: false, wire: rows[i]?.wire };
      if (row.wire?.width !== width) {
        row.wire = new Wire(width, y);
        isNewWidth = true;
      }
      const subject = item.querySelector(".subject");
      row.y = y;
      row.parts = Array.from(item.children, (node) => ({ node, from: node.offsetLeft, to: node.offsetLeft + node.offsetWidth }));
      row.centre = subject.offsetLeft + subject.offsetWidth / 2;
      row.points = Number(item.dataset.points);
      row.depth = Math.min(OWN_WEIGHT + 0.4 * row.points, DEEPEST);
      return row;
    });
    if (isNewWidth) this.settle();
    else this.wake();
  }

  /** Shows at once how the wires hang in the end. */
  settle() {
    for (const row of this.rows) {
      row.wire.y = row.y;
      this.load(row);
      for (let i = 0; i < 150; i += 1) row.wire.move(1 / 60);
    }
    this.draw();
    if (this.writingFrom !== null) this.wake();
  }

  load({ wire, isOn, centre, depth }) {
    wire.clearLoad();
    if (isOn) wire.addLoad(centre, depth);
  }

  wake() {
    if (this.frame) return;
    this.last = 0;
    this.frame = requestAnimationFrame((time) => this.tick(time));
  }

  tick(time) {
    const seconds = this.last ? Math.min((time - this.last) / 1000, 0.034) : 1 / 60;
    this.last = time;
    const weight = this.hotWeight(time);
    let isMoving = this.writingFrom !== null;
    for (const row of this.rows) {
      const { wire } = row;
      this.load(row);
      if (weight?.row === row) wire.addLoad(weight.x, 40);
      wire.y += (row.y - wire.y) * Math.min(seconds * 12, 1);
      wire.move(seconds);
      if (wire.rest > 2 || Math.abs(row.y - wire.y) > 0.3) isMoving = true;
    }
    this.draw(weight, isMoving);
    this.frame = isMoving ? requestAnimationFrame((next) => this.tick(next)) : null;
  }

  /** The place of the weight that writes: along the first wire, back along the second, and so on. */
  hotWeight(time) {
    if (this.writingFrom === null || time < this.writingFrom || !this.rows.length) return null;
    const ways = (time - this.writingFrom) / WRITE_ROW_MS;
    const way = Math.floor(ways);
    const t = ways - way;
    const along = t * t * (3 - 2 * t);
    const row = this.rows[way % this.rows.length];
    return { row, x: row.wire.width * (way % 2 ? 1 - along : along) };
  }

  draw(weight = null, isMoving = false) {
    const { context, canvas, rows } = this;
    context.clearRect(-canvas.width, 0, 2 * canvas.width, canvas.height);
    context.beginPath();
    for (const { wire } of rows) wire.trace(context);
    context.strokeStyle = COLOUR;
    context.lineWidth = 2;
    context.stroke();
    if (weight) drawHotWeight(context, weight.row.wire, weight.x, GLOW);
    for (const { wire, parts, y, isOn } of rows) {
      for (const { node, from, to } of parts) {
        // A part lies on the higher end of its piece of wire, so that no wire runs through its letters.
        const down = isOn ? wire.y - y + Math.min(wire.sagAt(from), wire.sagAt(to)) : 0;
        // Whole pixels at rest, so that the letters are sharp.
        node.style.translate = `0 ${isMoving ? down.toFixed(1) : Math.round(down)}px`;
      }
    }
  }
}
