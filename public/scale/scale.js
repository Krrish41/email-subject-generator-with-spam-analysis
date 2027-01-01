// The scale: the subject line stands on an elastic wire, and its points are weight.
// Below 45 points the wire holds. From 45 points, which the check calls "high", it snaps.

import { Letters } from "/scale/letters.js";
import { Wire } from "/scale/wire.js";

const HIGH_FROM = 45;
const FULL_WEIGHT_POINTS = 32;
const MAX_PIXEL_DENSITY = 1.5;
const HOLDS_FOR = 0.62; // seconds between the weighing and the snap
const FLIGHT = 0.72; // seconds
const PHYSICS_STEP = 1000 / 60;
const WALL = 10; // pixels between the edge of the canvas and the walls of the heap
const GLOW_SCALE = 8;

const COLD = { day: [13, 39, 51], night: [226, 235, 239] };
const COLD_SIDES = {
  day: [
    [118, 152, 168],
    [58, 92, 107],
  ],
  night: [
    [104, 124, 133],
    [40, 58, 67],
  ],
};
const HOT_TOP = [
  [140, 30, 8],
  [255, 186, 104],
];
const HOT_BOTTOM = [
  [112, 20, 5],
  [255, 84, 18],
];
const HOT_SIDES = [
  [186, 48, 10],
  [92, 20, 6],
];

const mix = (a, b, t) => a.map((value, i) => value + (b[i] - value) * t);
const css = (colour, alpha = 1) =>
  `rgb(${Math.round(colour[0])} ${Math.round(colour[1])} ${Math.round(colour[2])} / ${alpha})`;
const clamp = (value, low, high) => Math.min(Math.max(value, low), high);
const segmenter = "Segmenter" in Intl ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null;

function split(text) {
  return segmenter ? Array.from(segmenter.segment(text), (part) => part.segment) : Array.from(text);
}

/** Points of each letter: every finding shares its points among the letters it matched. */
function pointsPerLetter(signs, findings) {
  const starts = [];
  let position = 0;
  for (const sign of signs) {
    starts.push(position);
    position += Array.from(sign).length;
  }
  const load = signs.map(() => 0);
  const weight = signs.map(() => 0);
  const labels = [];
  for (const finding of findings) {
    const hit = signs
      .map((sign, i) => i)
      .filter((i) => finding.matches.some((m) => starts[i] >= m.start && starts[i] < m.end));
    const visible = hit.filter((i) => signs[i].trim());
    if (!visible.length) continue;
    const isWholeLine = finding.rule === "all_capitals" || finding.rule === "length";
    for (const i of visible) {
      load[i] += finding.points / visible.length;
      const share = finding.points / FULL_WEIGHT_POINTS;
      weight[i] = Math.max(weight[i], clamp(isWholeLine ? share * 0.4 : 0.25 + 0.75 * share, 0, 1));
    }
    if (!isWholeLine) labels.push({ letters: visible, text: `+${finding.points}` });
  }
  return { load, weight, labels };
}

export class Scale {
  static async create(canvas, options) {
    return new Scale(canvas, await Letters.load(), options);
  }

  /**
   * `area()` gives the free part of the canvas, `inbox()` the point the letters fly to, `spamTray()` the box
   * at the lower edge that the letters of a heap must not hide behind.
   * `onSpam` is called when the wire snaps, `onInbox` when the letters arrive, `onImpact` on hard hits,
   * `onGrab` when the visitor takes a letter, `onBackground` on a click beside the letters.
   */
  constructor(
    canvas,
    letters,
    { still, area, inbox, spamTray, onSpam, onInbox, onImpact, onGrab, onBackground },
  ) {
    this.canvas = canvas;
    this.letters = letters;
    this.still = still;
    this.area = area;
    this.inbox = inbox;
    this.spamTray = spamTray;
    this.onSpam = onSpam;
    this.onInbox = onInbox;
    this.onImpact = onImpact;
    this.onGrab = onGrab;
    this.onBackground = onBackground;
    this.context = canvas.getContext("2d");
    this.glow = document.createElement("canvas").getContext("2d");
    this.softGlow = document.createElement("canvas").getContext("2d");

    this.signs = [];
    this.rows = [];
    this.labels = [];
    this.leaving = [];
    this.score = 0;
    this.size = 0;
    this.goalSize = 0;
    this.night = 0;
    this.goalNight = 0;
    this.isBroken = false;
    this.breakIn = Infinity;
    this.sending = null;
    this.shake = 0;
    this.lookX = 0;
    this.lookY = 0;
    this.goalLookX = 0;
    this.goalLookY = 0;
    this.frame = 0;
    this.isVisible = true;
    this.calmFor = 0;

    this.setUpPhysics();
    this.resize();
    new ResizeObserver(() => this.resize()).observe(canvas);
    new IntersectionObserver(([entry]) => {
      this.isVisible = entry.isIntersecting;
      if (this.isVisible) this.wake();
    }).observe(canvas);
    document.addEventListener("visibilitychange", () => this.wake());
    this.listen();
    this.warmUp();
  }

  /**
   * Paints a glowing letter once, too faint to be seen. The first use of gradients and glow takes the
   * graphics card up to half a second, and here nobody is waiting for it yet.
   */
  warmUp() {
    const sign = { ...this.newSign("R"), weight: 1, heat: 1, alpha: 0.004, x: this.width / 2, y: this.height / 2 };
    this.night = 1;
    this.leaving = [sign];
    this.size = this.goalSize || 100;
    this.draw();
    this.night = 0;
    this.leaving = [];
  }

  // ---------------------------------------------------------------- what the page calls

  /** The text has changed. Its points are not known yet. `isThere` puts it on the wire without a drop. */
  write(text, isThere = false) {
    const next = split(text);
    const old = this.signs;
    let head = 0;
    while (head < next.length && head < old.length && next[head] === old[head].char) head += 1;
    let tail = 0;
    while (
      tail < next.length - head &&
      tail < old.length - head &&
      next[next.length - 1 - tail] === old[old.length - 1 - tail].char
    ) {
      tail += 1;
    }
    for (const sign of old.slice(head, old.length - tail)) this.dismiss(sign);
    const added = next.slice(head, next.length - tail).map((char) => this.newSign(char));
    this.signs = [...old.slice(0, head), ...added, ...old.slice(old.length - tail)];
    this.labels = [];
    this.breakIn = Infinity;
    this.sending = null;
    this.arrange();
    added.forEach((sign, i) => {
      if (isThere) sign.x = sign.homeX;
      else this.placeNew(sign, i, added.length);
    });
    if (isThere) this.size = this.goalSize;
    this.wake();
  }

  /** The answer of the check for the text that stands on the wire. */
  weigh({ subject, score, risk, findings }) {
    if (subject !== this.signs.map((sign) => sign.char).join("")) this.write(subject);
    const { load, weight, labels } = pointsPerLetter(
      this.signs.map((sign) => sign.char),
      findings,
    );
    this.signs.forEach((sign, i) => {
      sign.load = load[i];
      sign.goal = weight[i];
      sign.wait = this.still ? 0 : (i / this.signs.length) * 0.16;
    });
    this.labels = labels.map((label) => ({ ...label, letters: label.letters.map((i) => this.signs[i]) }));
    this.score = score;
    this.goalNight = { low: 0, medium: 0.8, high: 1 }[risk];
    this.arrange();

    if (score >= HIGH_FROM) {
      if (!this.isBroken) this.breakIn = HOLDS_FOR;
    } else if (this.isBroken) {
      this.mend();
    }
    if (this.still) this.settle();
    this.wake();
  }

  clear() {
    this.write("");
    this.goalNight = 0;
    this.score = 0;
    if (this.isBroken) this.mend();
    if (this.still) this.settle();
  }

  /** Shoots the letters off the wire. How far they get depends on the score. */
  send() {
    if (this.sending || !this.signs.length) return;
    if (this.isBroken || this.score >= HIGH_FROM) {
      for (const { body } of this.signs) if (body) this.kick(body, 0.5);
    } else if (this.still) {
      this.onInbox(this.goalNight > 0 ? "back" : "inbox");
    } else {
      this.sending = { time: 0, goesFar: this.goalNight === 0, isLoose: false, arrived: 0 };
    }
    this.wake();
  }

  setStill(still) {
    this.still = still;
    if (still) this.settle();
    this.wake();
  }

  // ---------------------------------------------------------------- letters

  newSign(char) {
    return {
      char,
      load: 0,
      weight: 0,
      weightSpeed: 0,
      goal: 0,
      heat: 0,
      wait: 0,
      x: 0,
      y: 0,
      homeX: 0,
      row: 0,
      turn: 0,
      lift: 0,
      liftSpeed: 0,
      onWire: 1,
      scale: 1,
      flight: null,
      body: null,
    };
  }

  placeNew(sign, i, count) {
    sign.x = sign.homeX;
    if (this.still) return;
    if (this.isBroken) {
      sign.lift = 0;
      this.makeBody(sign, clamp(sign.homeX, 20, this.width - 40), this.area().top);
      return;
    }
    const { y } = this.rows[sign.row];
    const room = Math.max(y - this.goalSize * 0.76 - this.area().top, this.goalSize * 0.12);
    sign.lift = Math.min(this.goalSize * (count > 3 ? 0.35 + 0.3 * Math.sin(i * 1.7) ** 2 : 0.55), room);
    sign.liftSpeed = 0;
  }

  dismiss(sign) {
    if (this.still) {
      this.removeBody(sign);
      return;
    }
    const at = this.originOf(sign);
    this.removeBody(sign);
    this.leaving.push({ ...sign, body: null, x: at.x, y: at.y, onWire: 0, speed: -90, alpha: 1 });
  }

  originOf(sign) {
    if (sign.body) {
      const place = this.placeInHeap(sign);
      const { x, y } = sign.offset;
      return {
        x: place.x + x * Math.cos(place.turn) - y * Math.sin(place.turn),
        y: place.y + x * Math.sin(place.turn) + y * Math.cos(place.turn),
      };
    }
    const row = this.rows[sign.row];
    if (!row) return { x: sign.x, y: sign.y };
    const middle = sign.x + (this.letters.width(sign.char, sign.weight) * this.size) / 2;
    const onWire = row.wire.y + row.wire.sagAt(middle);
    return { x: sign.x, y: (sign.y - sign.lift) * (1 - sign.onWire) + (onWire - sign.lift) * sign.onWire };
  }

  // ---------------------------------------------------------------- arrangement

  resize() {
    const box = this.canvas.getBoundingClientRect();
    const width = Math.round(box.width);
    const height = Math.round(box.height);
    if (!width || !height || (width === this.width && height === this.height)) return;
    this.width = width;
    this.height = height;
    this.density = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_DENSITY);
    this.canvas.width = Math.round(width * this.density);
    this.canvas.height = Math.round(height * this.density);
    for (const { canvas } of [this.glow, this.softGlow]) {
      canvas.width = Math.ceil(width / GLOW_SCALE);
      canvas.height = Math.ceil(height / GLOW_SCALE);
    }
    // A small picture is blurred quickly. Browsers that can't blur a canvas show a harder glow.
    this.softGlow.filter = `blur(${clamp(width / GLOW_SCALE / 34, 2, 6)}px)`;
    this.lookX = this.goalLookX = width / 2;
    this.lookY = this.goalLookY = height * 0.36;
    this.buildWalls();
    this.rows = [];
    this.arrange();
    this.size = this.goalSize;
    for (const sign of this.signs) if (!sign.body) sign.x = sign.homeX;
    if (this.still || this.isBroken) this.settle();
    this.wake();
  }

  wrap(size, width) {
    const rows = [[]];
    let isCut = false;
    let words = [];
    let used = 0;
    let wordWidth = 0;
    const place = () => {
      if (used > 0 && used + wordWidth > width) {
        rows.push([]);
        used = 0;
      }
      for (const { sign, wide } of words) {
        if (used > 0 && used + wide > width) {
          rows.push([]);
          used = 0;
          isCut = true;
        }
        rows[rows.length - 1].push({ sign, x: used });
        used += wide;
      }
      words = [];
      wordWidth = 0;
    };
    for (const sign of this.signs) {
      const wide = this.letters.width(sign.char, sign.goal) * size;
      if (sign.char.trim()) {
        words.push({ sign, wide });
        wordWidth += wide;
      } else {
        place();
        rows[rows.length - 1].push({ sign, x: used });
        used += wide;
      }
    }
    place();
    return { rows, isCut };
  }

  /** Finds the largest size at which all rows fit and no word is cut, with room below each row for the sag. */
  arrange() {
    if (!this.width) return;
    const { left, right, top, bottom } = this.area();
    const width = right - left;
    const height = bottom - top;
    let size = Math.min(height * 0.52, width * 0.26);
    let rows;
    let gaps;
    for (; size > 12; size *= 0.965) {
      const wrapped = this.wrap(size, width);
      rows = wrapped.rows;
      gaps = rows.map((row) => {
        const points = row.reduce((sum, { sign }) => sum + sign.load, 0);
        return size * (1.2 + 0.6 * Math.min(points / HIGH_FROM, 1));
      });
      const used = gaps.reduce((sum, gap) => sum + gap, 0) - size * 0.15;
      // Only a very long word may go over two rows.
      if (used <= height && !(wrapped.isCut && size > 34)) break;
    }
    this.goalSize = size;
    const total = gaps.reduce((sum, gap) => sum + gap, 0);
    let y = top + Math.max(0, (height - total) * 0.42) + size * 0.86;
    rows.forEach((row, i) => {
      if (!this.rows[i]) this.rows[i] = { wire: new Wire(this.width, y), y };
      this.rows[i].y = y;
      row.forEach(({ sign, x }) => {
        sign.homeX = left + x;
        sign.row = i;
      });
      y += gaps[i];
    });
    this.rows.length = rows.length;
    if (this.size === 0) this.size = size;
  }

  // ---------------------------------------------------------------- the heap

  setUpPhysics() {
    const { Engine, Events } = window.Matter;
    this.engine = Engine.create({ enableSleeping: true, positionIterations: 8 });
    this.engine.gravity.scale = 0.0024;
    this.walls = [];
    this.owed = 0;
    Events.on(this.engine, "collisionStart", ({ pairs }) => {
      let hardest = 0;
      for (const { bodyA, bodyB } of pairs) {
        const speed = Math.max(bodyA.isStatic ? 0 : bodyA.speed, bodyB.isStatic ? 0 : bodyB.speed);
        const mass = Math.max(bodyA.isStatic ? 0 : bodyA.mass, bodyB.isStatic ? 0 : bodyB.mass);
        if (bodyA.isStatic || bodyB.isStatic) hardest = Math.max(hardest, speed * Math.sqrt(mass));
      }
      if (hardest > 25) {
        this.shake = Math.min(this.shake + hardest * 0.03, 7);
        this.onImpact(Math.min(hardest / 120, 1));
      }
    });
  }

  buildWalls() {
    const { Bodies, Composite } = window.Matter;
    Composite.remove(this.engine.world, this.walls);
    const { width, height } = this;
    const thick = 200;
    const solid = { isStatic: true, friction: 0.7 };
    const tray = (this.tray = this.spamTray());
    const depth = height - tray.top + thick;
    this.walls = [
      Bodies.rectangle(width / 2, height + thick / 2, width + 2 * thick, thick, solid),
      Bodies.rectangle(WALL - thick / 2, 0, thick, height * 4, solid),
      Bodies.rectangle(width - WALL + thick / 2, 0, thick, height * 4, solid),
      Bodies.rectangle((tray.left + tray.right) / 2, tray.top + depth / 2, tray.right - tray.left, depth, solid),
    ];
    Composite.add(this.engine.world, this.walls);
  }

  /** The heap moves in fixed steps. Between two of them a letter is on its way from the last place to the next. */
  placeInHeap({ body, before }) {
    const share = this.owed / PHYSICS_STEP;
    return {
      x: before.x + (body.position.x - before.x) * share,
      y: before.y + (body.position.y - before.y) * share,
      turn: before.turn + (body.angle - before.turn) * share,
    };
  }

  keepPlace(sign) {
    if (sign.body) sign.before = { x: sign.body.position.x, y: sign.body.position.y, turn: sign.body.angle };
  }

  moveHeap() {
    const { Engine, Body } = window.Matter;
    for (const sign of this.signs) this.keepPlace(sign);
    Engine.update(this.engine, PHYSICS_STEP);
    const { width, height, tray, grip } = this;
    for (const { body } of this.signs) {
      if (!body || body === grip?.bodyB) continue;
      const { x, y } = body.position;
      const isInTray = x > tray.left && x < tray.right && y > tray.top;
      if (x > 0 && x < width && y < height && !isInTray) continue;
      // The weight of the others can press a thin letter through the floor. It falls onto the heap again.
      const top = Math.min(...this.signs.map((sign) => (sign.body && sign.body !== body ? sign.body.bounds.min.y : height)));
      Body.setPosition(body, { x: clamp(x, WALL + 20, width - WALL - 20), y: top - this.goalSize / 2 });
      Body.setVelocity(body, { x: 0, y: 0 });
      this.keepPlace(body.sign);
    }
  }

  makeBody(sign, x, y) {
    if (!sign.char.trim()) return;
    const { Bodies, Vertices, Composite, Body } = window.Matter;
    const size = this.goalSize;
    const corners = this.letters
      .corners(sign.char, sign.goal)
      .map((corner) => ({ x: corner.x * size, y: corner.y * size }));
    const hull = Vertices.hull(corners.map((corner) => ({ ...corner })));
    const centre = Vertices.centre(hull);
    const turn = sign.turn;
    const cos = Math.cos(turn);
    const sin = Math.sin(turn);
    const body = Bodies.fromVertices(
      x + centre.x * cos - centre.y * sin,
      y + centre.x * sin + centre.y * cos,
      [hull],
      {
        density: 0.0006 + 0.0028 * sign.goal,
        friction: 0.6,
        frictionStatic: 0.9,
        frictionAir: 0.006 + 0.014 * (1 - sign.goal),
        restitution: 0.22 - 0.12 * sign.goal,
        slop: 0.5,
        sleepThreshold: 45,
      },
    );
    Body.setAngle(body, turn);
    sign.offset = { x: -centre.x, y: -centre.y };
    sign.body = body;
    sign.bodySize = size;
    sign.flight = null;
    body.sign = sign;
    this.keepPlace(sign);
    Composite.add(this.engine.world, body);
  }

  removeBody(sign) {
    if (!sign.body) return;
    if (this.grip?.sign === sign) this.letGo();
    window.Matter.Composite.remove(this.engine.world, sign.body);
    sign.body = null;
  }

  kick(body, strength) {
    const { Body, Sleeping } = window.Matter;
    Sleeping.set(body, false);
    Body.setVelocity(body, { x: (Math.random() - 0.5) * 14 * strength, y: -(9 + Math.random() * 12) * strength * 2 });
    Body.setAngularVelocity(body, (Math.random() - 0.5) * 0.2 * strength);
  }

  snap() {
    const { Body } = window.Matter;
    if (!this.isBroken) this.onSpam();
    this.isBroken = true;
    this.breakIn = Infinity;
    this.sending = null;
    this.rows.forEach((row, i) => {
      const members = this.signs.filter((sign) => sign.row === i);
      const pull = members.reduce((sum, sign) => sum + sign.load, 0);
      const middle = pull
        ? members.reduce((sum, sign) => sum + sign.x * sign.load, 0) / pull
        : this.width * (0.4 + 0.2 * Math.random());
      for (const sign of members) {
        const at = this.originOf(sign);
        this.makeBody(sign, at.x, at.y);
        if (!sign.body) continue;
        const away = clamp((sign.x - middle) / this.width, -1, 1);
        Body.setVelocity(sign.body, {
          x: away * 5 + (Math.random() - 0.5) * 2,
          y: sign.goal ? 3 + 5 * sign.goal : -2 - Math.random() * 5,
        });
        Body.setAngularVelocity(sign.body, (Math.random() - 0.5) * 0.07 + away * 0.04);
      }
      row.wire.snap(middle);
    });
    this.shake = 3;
    this.canvas.style.cursor = "grab";
  }

  mend() {
    this.isBroken = false;
    for (const sign of this.signs) {
      const at = this.originOf(sign);
      if (sign.body) {
        const { turn } = this.placeInHeap(sign);
        sign.turn = Math.atan2(Math.sin(turn), Math.cos(turn));
        sign.x = at.x;
        sign.y = at.y;
        sign.onWire = 0;
        sign.lift = 0;
        sign.liftSpeed = 0;
      }
      this.removeBody(sign);
    }
    for (const row of this.rows) row.wire.mend();
    this.mendTime = 0;
    this.canvas.style.cursor = "";
  }

  // ---------------------------------------------------------------- pointer

  listen() {
    const { canvas } = this;
    const at = (event) => {
      const box = canvas.getBoundingClientRect();
      return { x: event.clientX - box.left, y: event.clientY - box.top };
    };
    let last = null;
    canvas.addEventListener("pointermove", (event) => {
      if (this.still) return;
      const now = { ...at(event), time: event.timeStamp };
      if (event.pointerType === "mouse") {
        this.goalLookX = this.width / 2 + (now.x - this.width / 2) * 0.45;
        this.goalLookY = this.height * 0.36 + (now.y - this.height / 2) * 0.3;
      }
      if (this.grip) {
        this.grip.pointA = { x: now.x, y: now.y };
      } else if (last && !this.isBroken && now.time - last.time < 120) {
        const speed = clamp(((now.y - last.y) / Math.max(now.time - last.time, 4)) * 1000, -1500, 1500);
        for (const { wire } of this.rows) {
          const before = last.y - wire.y - wire.sagAt(last.x);
          const after = now.y - wire.y - wire.sagAt(now.x);
          if (before * after < 0) wire.pluck(now.x, speed * 0.42);
        }
      }
      last = now;
      this.wake();
    });
    let hasGrabbed = false;
    canvas.addEventListener("pointerdown", (event) => {
      hasGrabbed = false;
      if (this.still || !this.isBroken) return;
      const { Query, Constraint, Composite, Sleeping } = window.Matter;
      const point = at(event);
      const bodies = this.signs.map((sign) => sign.body).filter(Boolean);
      const body = Query.point(bodies, point)[0];
      if (!body) return;
      hasGrabbed = true;
      this.onGrab();
      if (event.pointerType !== "mouse") {
        this.kick(body, 1);
        this.wake();
        return;
      }
      event.preventDefault();
      canvas.setPointerCapture(event.pointerId);
      for (const other of bodies) Sleeping.set(other, false);
      this.grip = Constraint.create({
        pointA: point,
        bodyB: body,
        pointB: { x: point.x - body.position.x, y: point.y - body.position.y },
        length: 0.01,
        stiffness: 0.12,
        damping: 0.1,
      });
      this.grip.sign = body.sign;
      Composite.add(this.engine.world, this.grip);
      this.wake();
    });
    canvas.addEventListener("click", (event) => {
      if (!hasGrabbed && event.pointerType === "mouse") this.onBackground();
    });
    for (const type of ["pointerup", "pointercancel"]) canvas.addEventListener(type, () => this.letGo());
  }

  letGo() {
    if (!this.grip) return;
    window.Matter.Composite.remove(this.engine.world, this.grip);
    this.grip = null;
  }

  // ---------------------------------------------------------------- time

  wake() {
    this.calmFor = 0;
    if (this.frame || !this.isVisible || document.hidden) return;
    this.lastTime = 0;
    this.frame = requestAnimationFrame((time) => this.tick(time));
  }

  tick(time) {
    this.frame = 0;
    const seconds = this.lastTime ? Math.min((time - this.lastTime) / 1000, 0.034) : 1 / 60;
    this.lastTime = time;
    if (!this.still) this.move(seconds);
    this.draw();
    if (!this.isVisible || document.hidden || this.still) return;
    this.calmFor = this.isMoving() ? 0 : this.calmFor + seconds;
    if (this.calmFor < 0.4) this.frame = requestAnimationFrame((next) => this.tick(next));
  }

  isMoving() {
    return (
      this.breakIn < Infinity ||
      this.sending !== null ||
      this.leaving.length > 0 ||
      this.grip ||
      this.shake > 0.05 ||
      Math.abs(this.night - this.goalNight) > 0.004 ||
      Math.abs(this.lookX - this.goalLookX) > 0.5 ||
      Math.abs(this.size - this.goalSize) > 0.1 ||
      this.rows.some(({ wire }) => wire.rest > 1.5) ||
      this.signs.some(
        (sign) =>
          Math.abs(sign.weight - sign.goal) > 0.004 ||
          sign.flight ||
          (sign.body
            ? !sign.body.isSleeping
            : Math.abs(sign.x - sign.homeX) > 0.3 || sign.lift > 0.3 || sign.onWire < 0.995),
      )
    );
  }

  /** Jumps to the end of all movement, for visitors who want a still page. */
  settle() {
    const wasStill = this.still;
    this.night = this.goalNight;
    this.size = this.goalSize;
    this.mendTime = 1;
    this.leaving = [];
    for (const sign of this.signs) {
      // Letters of an old heap start again from the wire, because the walls may have moved.
      this.removeBody(sign);
      sign.weight = sign.goal;
      sign.heat = sign.goal ? 0.35 + 0.65 * sign.goal : 0;
      sign.wait = 0;
      Object.assign(sign, { x: sign.homeX, turn: 0, lift: 0, onWire: 1, scale: 1, flight: null });
    }
    for (const row of this.rows) row.wire.y = row.y;
    if (this.score >= HIGH_FROM && this.signs.length) {
      for (const row of this.rows) row.wire.mend();
      this.snap();
      for (let i = 0; i < 260; i += 1) this.moveHeap();
      for (const sign of this.signs) this.keepPlace(sign);
      for (let i = 0; i < 200; i += 1) for (const { wire } of this.rows) wire.move(1 / 60);
    } else {
      for (let i = 0; i < 150; i += 1) this.moveWires(1 / 60);
    }
    this.shake = 0;
    this.still = wasStill;
  }

  moveWires(seconds) {
    const perPoint = (0.92 * Math.min(this.size, 190)) / HIGH_FROM;
    const bow = this.sending && !this.sending.isLoose ? 1 : 0;
    this.rows.forEach(({ wire }) => wire.clearLoad());
    for (const sign of this.signs) {
      if (sign.body || sign.flight || sign.lift > 1 || sign.onWire < 0.5) continue;
      const row = this.rows[sign.row];
      if (!row) continue;
      const wide = this.letters.width(sign.char, sign.weight) * this.size;
      const heavy = sign.goal > 0 ? sign.load * clamp(sign.weight / sign.goal, 0, 1.1) : 0;
      row.wire.addLoad(sign.x + wide / 2, Math.min(heavy, HIGH_FROM * 1.3) * perPoint + (sign.char.trim() ? 0.12 : 0));
    }
    if (bow) {
      const depth = Math.min(this.size * 0.9, 130);
      for (const { wire } of this.rows) for (let i = 1; i < 24; i += 1) wire.addLoad((wire.width * i) / 24, depth / 12);
    }
    this.rows.forEach(({ wire }) => wire.move(seconds));
  }

  move(seconds) {
    const ease = (rate) => 1 - Math.exp(-rate * seconds);
    this.night += (this.goalNight - this.night) * ease(4.5);
    this.size += (this.goalSize - this.size) * ease(11);
    this.lookX += (this.goalLookX - this.lookX) * ease(5);
    this.lookY += (this.goalLookY - this.lookY) * ease(5);
    this.shake *= Math.exp(-9 * seconds);
    for (const row of this.rows) row.wire.y += (row.y - row.wire.y) * ease(11);
    if (this.mendTime !== undefined) this.mendTime += seconds;

    for (const sign of this.signs) this.moveSign(sign, seconds, ease);
    for (const sign of this.leaving) {
      sign.speed += 1900 * seconds;
      sign.y += sign.speed * seconds;
      sign.turn += seconds * 1.1;
      sign.alpha -= seconds * 2.6;
    }
    this.leaving = this.leaving.filter((sign) => sign.alpha > 0);
    this.moveWires(seconds);
    this.moveSending(seconds);

    if (this.isBroken) {
      this.owed = Math.min(this.owed + seconds * 1000, 3 * PHYSICS_STEP);
      while (this.owed >= PHYSICS_STEP) {
        this.moveHeap();
        this.owed -= PHYSICS_STEP;
      }
    } else if (this.breakIn < Infinity) {
      this.breakIn -= seconds;
      if (this.breakIn <= 0) this.snap();
    }
  }

  moveSign(sign, seconds, ease) {
    if (sign.wait > 0) {
      sign.wait -= seconds;
    } else {
      sign.weightSpeed += ((sign.goal - sign.weight) * 170 - sign.weightSpeed * 17) * seconds;
      sign.weight = clamp(sign.weight + sign.weightSpeed * seconds, 0, 1.12);
    }
    const goalHeat = sign.goal ? 0.35 + 0.65 * sign.goal : 0;
    sign.heat += (goalHeat - sign.heat) * ease(goalHeat > sign.heat ? 4.5 : 7);
    if (sign.body || sign.flight) return;
    sign.x += (sign.homeX - sign.x) * ease(sign.onWire < 1 ? 6 : 12);
    sign.turn += (0 - sign.turn) * ease(7);
    if (sign.onWire < 1) {
      sign.onWire = Math.min(1, sign.onWire + (1.02 - sign.onWire) * ease(6));
      const row = this.rows[sign.row];
      if (row && sign.onWire >= 0.9 && !sign.hasLanded) {
        sign.hasLanded = true;
        row.wire.pluck(sign.x, 40, 2);
      }
    } else {
      sign.hasLanded = false;
    }
    if (sign.lift > 0 || sign.liftSpeed > 0) {
      sign.liftSpeed -= 3400 * seconds;
      sign.lift += sign.liftSpeed * seconds;
      if (sign.lift <= 0) {
        this.rows[sign.row]?.wire.pluck(sign.x, -sign.liftSpeed * 0.22, 2.2);
        sign.lift = 0;
        sign.liftSpeed = 0;
      }
    }
  }

  moveSending(seconds) {
    const { sending } = this;
    if (!sending) return;
    sending.time += seconds;
    if (!sending.isLoose && sending.time > 0.34) {
      sending.isLoose = true;
      const target = this.inbox();
      for (const sign of this.signs) {
        const at = this.originOf(sign);
        if (sending.goesFar) {
          sign.flight = {
            fromX: at.x,
            fromY: at.y,
            toX: target.x,
            toY: target.y,
            time: -Math.abs(sign.x - this.width / 2) / this.width / 2.6,
            bend: (Math.random() - 0.5) * 160,
          };
        } else {
          const middle = 1 - Math.abs(sign.x / this.width - 0.5);
          sign.liftSpeed = (900 + 420 * middle) * (1 - 0.45 * sign.goal);
          sign.lift = 1;
        }
      }
    }
    if (sending.isLoose && sending.goesFar) {
      let left = 0;
      for (const sign of this.signs) {
        if (!sign.flight) continue;
        sign.flight.time += seconds;
        const t = clamp(sign.flight.time / FLIGHT, 0, 1);
        const { fromX, fromY, toX, toY, bend } = sign.flight;
        const rise = 1 - (1 - t) ** 2.2;
        const pull = t ** 2.1;
        sign.x = fromX + (toX - fromX) * pull + bend * Math.sin(Math.PI * t) * 0.4;
        sign.y = fromY + (toY - fromY) * rise - Math.sin(Math.PI * t) * 26;
        sign.scale = 1 - 0.94 * t ** 1.7;
        sign.turn = (bend / 160) * t * 1.6;
        sign.onWire = 0;
        if (t < 1) left += 1;
      }
      if (left === 0) {
        if (!sending.arrivedAt) {
          sending.arrivedAt = sending.time;
          this.onInbox("inbox");
        } else if (sending.time - sending.arrivedAt > 1.1) {
          this.sending = null;
          this.signs.forEach((sign, i) => {
            Object.assign(sign, { flight: null, scale: 1, turn: 0, onWire: 1, x: sign.homeX });
            this.placeNew(sign, i, this.signs.length);
          });
        }
      }
    } else if (sending.isLoose && sending.time > 1) {
      this.sending = null;
      this.onInbox("back");
    }
  }

  // ---------------------------------------------------------------- picture

  colours(sign) {
    const { night } = this;
    const heat = sign.heat;
    const cold = mix(COLD.day, COLD.night, night);
    if (heat < 0.01) {
      return {
        top: cold,
        bottom: cold,
        up: mix(COLD_SIDES.day[0], COLD_SIDES.night[0], night),
        down: mix(COLD_SIDES.day[1], COLD_SIDES.night[1], night),
      };
    }
    // Iron turns dark red first and orange later.
    const first = clamp(heat / 0.35, 0, 1);
    const later = clamp((heat - 0.35) / 0.65, 0, 1);
    return {
      top: mix(cold, mix(HOT_TOP[0], HOT_TOP[1], later), first),
      bottom: mix(cold, mix(HOT_BOTTOM[0], HOT_BOTTOM[1], later), first),
      up: mix(mix(COLD_SIDES.day[0], COLD_SIDES.night[0], night), HOT_SIDES[0], first),
      down: mix(mix(COLD_SIDES.day[1], COLD_SIDES.night[1], night), HOT_SIDES[1], first),
    };
  }

  /** Collects everything that is needed to paint one letter. */
  shape(sign) {
    const { letters } = this;
    const size = (sign.body ? sign.bodySize : this.size) * sign.scale;
    const turn = sign.body ? this.placeInHeap(sign).turn : sign.turn;
    const at = sign.body ? this.originOf(sign) : { x: sign.x, y: sign.y };
    const cos = Math.cos(turn);
    const sin = Math.sin(turn);
    const row = this.rows[sign.row];
    const isBent = !sign.body && !sign.flight && row && !row.wire.ends && sign.alpha === undefined;
    const hold = isBent ? sign.onWire : 0;
    const wireY = isBent ? row.wire.y : 0;

    if (!letters.has(sign.char)) {
      const y = isBent ? at.y * (1 - hold) + (wireY + row.wire.sagAt(at.x)) * hold - sign.lift : at.y;
      return { sign, size, turn, x: at.x, y };
    }
    const commands = letters.outline(sign.char, sign.weight, (gx, gy, point) => {
      const dx = gx * size * cos + gy * size * sin;
      const dy = gx * size * sin - gy * size * cos;
      point.x = at.x + dx;
      point.y = isBent ? (at.y + dy) * (1 - hold) + (wireY + dy + row.wire.sagAt(at.x + dx)) * hold - sign.lift : at.y + dy;
    });
    const thick = size * (0.035 + 0.3 * Math.min(sign.weight, 1));
    const depth = thick / (thick + this.width * 0.5 + 180);
    const front = letters.front(commands);
    const { up, down } = letters.sides(commands, this.lookX, this.lookY, depth);
    const baseline = isBent ? wireY + row.wire.sagAt(at.x) - sign.lift : at.y;
    return { sign, size, turn, front, up, down, x: at.x, y: baseline };
  }

  draw() {
    const { context, density, width, height } = this;
    context.setTransform(density, 0, 0, density, 0, 0);
    context.clearRect(0, 0, width, height);
    if (this.shake > 0.05) {
      const angle = performance.now() / 23;
      context.translate(Math.sin(angle) * this.shake * 0.5, Math.cos(angle * 1.3) * this.shake);
    }

    const shapes = [];
    for (const sign of [...this.signs, ...this.leaving]) {
      if (sign.char.trim() && !(sign.flight && sign.flight.time >= FLIGHT)) shapes.push(this.shape(sign));
    }
    this.drawGlow(shapes);
    this.drawWires();
    shapes.sort((a, b) => a.sign.weight - b.sign.weight);
    for (const shape of shapes) this.drawShape(shape);
    this.drawLabels();
    context.globalAlpha = 1;
  }

  drawShape(shape) {
    const { context, night } = this;
    const { sign, size } = shape;
    const colours = this.colours(sign);
    context.globalAlpha = clamp(sign.alpha ?? 1, 0, 1);
    if (!shape.front) {
      context.save();
      context.translate(shape.x, shape.y);
      context.rotate(shape.turn);
      context.font = `400 ${size}px "Science Gothic", system-ui, sans-serif`;
      context.fillStyle = css(colours.top);
      context.fillText(sign.char, 0, 0);
      context.restore();
      return;
    }
    // By day the light comes from above, at night from the heap below.
    const isLitFromBelow = night > 0.6;
    context.fillStyle = css(isLitFromBelow ? colours.up : colours.down);
    context.fill(shape.down);
    context.fillStyle = css(isLitFromBelow ? colours.down : colours.up);
    context.fill(shape.up);
    if (sign.heat > 0.02) {
      const { x, y, turn } = shape;
      const height = size * 0.74;
      const fade = context.createLinearGradient(x + Math.sin(turn) * height, y - Math.cos(turn) * height, x, y);
      fade.addColorStop(0, css(colours.top));
      fade.addColorStop(sign.body ? 0.55 : 1, css(colours.bottom));
      if (sign.body) fade.addColorStop(1, css(mix(colours.bottom, HOT_SIDES[0], 0.6)));
      context.fillStyle = fade;
    } else {
      context.fillStyle = css(colours.top);
    }
    context.fill(shape.front);
    if (sign.weight > 0.2 && size > 30) {
      context.strokeStyle = `rgb(255 232 200 / ${0.42 * Math.min(sign.weight, 1)})`;
      context.lineWidth = Math.max(size * 0.009, 0.75);
      context.stroke(shape.front);
    }
  }

  drawGlow(shapes) {
    const hot = shapes.filter(({ sign, front }) => sign.heat > 0.05 && front);
    if (!hot.length) return;
    const { glow, softGlow, context, width, height, night } = this;
    const small = glow.canvas;
    const tiny = softGlow.canvas;
    glow.setTransform(1, 0, 0, 1, 0, 0);
    glow.clearRect(0, 0, small.width, small.height);
    glow.scale(small.width / width, small.height / height);
    for (const { sign, front } of hot) {
      glow.fillStyle = `rgb(255 ${Math.round(70 + 40 * sign.heat)} 16 / ${sign.heat * (sign.alpha ?? 1)})`;
      glow.fill(front);
    }
    softGlow.clearRect(0, 0, tiny.width, tiny.height);
    softGlow.drawImage(small, 0, 0, tiny.width, tiny.height);
    context.save();
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.globalCompositeOperation = night > 0.5 ? "lighter" : "source-over";
    context.globalAlpha = 0.2 + 0.6 * night;
    context.drawImage(tiny, 0, 0, width, height);
    context.restore();
  }

  drawWires() {
    const { context, night } = this;
    const plain = mix(COLD.day, COLD.night, night);
    context.lineCap = "round";
    context.lineJoin = "round";
    this.rows.forEach(({ wire }, i) => {
      let paint = css(plain, 0.9);
      const hot = this.signs.filter((sign) => sign.row === i && sign.heat > 0.05 && !sign.body);
      if (hot.length && !wire.ends) {
        paint = context.createLinearGradient(0, 0, this.width, 0);
        const stops = 24;
        for (let s = 0; s <= stops; s += 1) {
          const x = (s / stops) * this.width;
          const near = Math.max(...hot.map((sign) => sign.heat * Math.exp(-(((sign.x - x) / (this.size * 0.7)) ** 2))));
          paint.addColorStop(s / stops, css(mix(plain, [255, 104, 24], near), 0.95));
        }
      }
      context.beginPath();
      wire.trace(context);
      context.strokeStyle = paint;
      context.lineWidth = Math.max(2, this.size * 0.017);
      context.globalAlpha = this.mendTime < 0.5 && !this.isBroken ? this.mendTime / 0.5 : 1;
      context.stroke();
    });
  }

  drawLabels() {
    if (this.isBroken || this.size < 26) return;
    const { context } = this;
    const size = clamp(this.size * 0.16, 14, 24);
    context.font = `600 ${size}px "Science Gothic", system-ui, sans-serif`;
    context.textAlign = "center";
    context.textBaseline = "top";
    context.fillStyle = css(mix([166, 43, 11], [255, 190, 130], this.night));
    for (const { letters, text } of this.labels) {
      const first = letters[0];
      const row = this.rows[first.row];
      const inRow = letters.filter((sign) => sign.row === first.row);
      if (!row || inRow.some((sign) => sign.flight || sign.onWire < 0.9)) continue;
      const last = inRow[inRow.length - 1];
      const middle = (first.x + last.x + this.letters.width(last.char, last.weight) * this.size) / 2;
      context.globalAlpha = clamp((first.weight / (first.goal || 1) - 0.3) * 1.6, 0, 1);
      context.fillText(text, middle, row.wire.y + row.wire.sagAt(middle) - first.lift + this.size * 0.07 + 8);
    }
    context.textAlign = "left";
    context.textBaseline = "alphabetic";
  }
}
