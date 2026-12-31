// The tested mails as strokes on wires, one stroke for each. Those with a medium or high score fall.
// scripts/measure_spam.py --page writes the data.

import { wantsStillness } from "/api.js";

const FALL_SPREAD = 1.1; // seconds between the first and the last one
const GRAVITY = 900;
const PILE_STEP = 14; // pixels from one place in the pile to the next
const LAYER = 3.6;

class MailField {
  constructor(canvas, digits) {
    this.canvas = canvas;
    this.context = canvas.getContext("2d");
    this.mails = Array.from(digits, (digit) => ({
      falls: digit === "1",
      after: Math.random() * FALL_SPREAD,
      lean: (Math.random() - 0.5) * 0.16,
      lying: Math.PI / 2 + (Math.random() - 0.5) * 0.7,
    }));
    this.time = wantsStillness.matches ? Infinity : 0;
    this.pointer = null;
    this.breeze = 0;
    this.isVisible = false;
    new ResizeObserver(() => this.resize()).observe(canvas);
    new IntersectionObserver(
      ([entry]) => {
        this.isVisible = entry.isIntersecting;
        if (entry.intersectionRatio > 0.6) this.hasStarted = true;
        this.wake();
      },
      { threshold: [0, 0.65] },
    ).observe(canvas);
    canvas.addEventListener("pointermove", (event) => {
      if (wantsStillness.matches) return;
      const box = canvas.getBoundingClientRect();
      this.pointer = { x: event.clientX - box.left, y: event.clientY - box.top };
      this.breeze = 1;
      this.wake();
    });
  }

  resize() {
    const { canvas, mails } = this;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || (width === this.width && height === this.height)) return;
    this.width = width;
    this.height = height;
    this.density = Math.min(window.devicePixelRatio || 1, 1.5);
    canvas.width = Math.round(width * this.density);
    canvas.height = Math.round(height * this.density);

    const pitch = width < 600 ? 4 : 5.2;
    const perWire = Math.floor(width / pitch);
    const wires = Math.ceil(mails.length / perWire);
    const fallen = mails.filter((mail) => mail.falls).length;
    const pileHeight = 20 + (fallen / (width / PILE_STEP)) * LAYER * 1.35;
    const gap = Math.min((height - pileHeight - 8) / wires, 42);
    this.stroke = gap * 0.62;
    this.wires = Array.from({ length: wires }, (_, i) => 8 + gap * (i + 0.8));
    const piles = new Map();
    mails.forEach((mail, i) => {
      const wire = Math.floor(i / perWire);
      mail.x = ((i % perWire) + 0.5) * pitch;
      mail.y = this.wires[wire];
      if (!mail.falls) return;
      // It comes to rest at the lowest place nearby, so the pile gets no towers.
      const middle = Math.round(mail.x / PILE_STEP);
      const nearby = [0, -1, 1, -2, 2].map((step) => middle + step).filter((n) => n >= 0 && n <= width / PILE_STEP);
      const place = nearby.reduce((a, b) => ((piles.get(b) ?? 0) < (piles.get(a) ?? 0) ? b : a));
      const below = piles.get(place) ?? 0;
      piles.set(place, below + 1);
      mail.floorX = place * PILE_STEP + (Math.random() - 0.5) * 5;
      mail.floor = height - 4 - below * LAYER;
    });
    this.draw();
  }

  wake() {
    if (this.frame || !this.isVisible || !this.width) return;
    this.last = 0;
    this.frame = requestAnimationFrame((time) => this.tick(time));
  }

  tick(time) {
    this.frame = 0;
    const seconds = this.last ? Math.min((time - this.last) / 1000, 0.034) : 0;
    this.last = time;
    if (this.hasStarted) this.time += seconds;
    this.breeze *= Math.exp(-2.4 * seconds);
    this.draw(time);
    const isFalling = this.hasStarted && this.time < FALL_SPREAD + 1.4;
    if (this.isVisible && (isFalling || this.breeze > 0.01)) {
      this.frame = requestAnimationFrame((next) => this.tick(next));
    }
  }

  draw(time = 0) {
    const { context, width, height, mails, stroke, pointer, breeze } = this;
    context.setTransform(this.density, 0, 0, this.density, 0, 0);
    context.clearRect(0, 0, width, height);

    context.beginPath();
    for (const y of this.wires) {
      context.moveTo(0, y);
      context.lineTo(width, y);
    }
    context.strokeStyle = "rgb(13 39 51 / 0.9)";
    context.lineWidth = 1;
    context.stroke();

    context.beginPath();
    for (const mail of mails) {
      if (mail.falls && this.time > mail.after) continue;
      let lean = mail.lean;
      if (pointer && breeze > 0.01) {
        const dx = mail.x - pointer.x;
        const near = Math.exp(-((dx / 60) ** 2) - ((mail.y - stroke / 2 - pointer.y) / 40) ** 2);
        lean += near * breeze * (Math.sign(dx) * 0.9 + 0.15 * Math.sin(time / 60 + mail.x));
      }
      context.moveTo(mail.x, mail.y);
      context.lineTo(mail.x + Math.sin(lean) * stroke, mail.y - Math.cos(lean) * stroke);
    }
    context.strokeStyle = "rgb(13 39 51)";
    context.lineWidth = width < 600 ? 1.3 : 1.7;
    context.stroke();

    context.beginPath();
    for (const mail of mails) {
      if (!mail.falls || this.time <= mail.after) continue;
      const fallen = this.time - mail.after;
      const y = Math.min(mail.y + (GRAVITY * fallen * fallen) / 2, mail.floor);
      const way = (y - mail.y) / (mail.floor - mail.y);
      const lean = mail.lean + (mail.lying - mail.lean) * way;
      const x = mail.x + (mail.floorX - mail.x) * way;
      context.moveTo(x - Math.sin(lean) * 8, y + Math.cos(lean) * 5);
      context.lineTo(x + Math.sin(lean) * 8, y - Math.cos(lean) * 5);
    }
    context.strokeStyle = "#d9480f";
    context.lineWidth = width < 600 ? 2 : 3;
    context.stroke();
  }
}

export async function showMails() {
  const response = await fetch("/scale/mails.json").catch(() => null);
  // The numbers stand beside the pictures as text, so the page is complete without them.
  if (!response?.ok) return;
  const data = await response.json();
  for (const canvas of document.querySelectorAll("canvas[data-mails]")) {
    new MailField(canvas, data[canvas.dataset.mails]);
  }
}
