// Shows how an assistant asks the MCP server. The call is a real one, sent by this page to /mcp.

import { ApiError, byId, callApi, wantsStillness } from "/api.js";
import { Wire } from "/scale/wire.js";

const SUBJECTS = ["Hurry, last seats for Friday", "Two seats left on Friday"];
const CALL = {
  jsonrpc: "2.0",
  id: 1,
  method: "tools/call",
  params: { name: "compare_subject_lines", arguments: { subjects: SUBJECTS } },
};
const TRAVEL_MS = 620;

const wait = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

class CallWire {
  constructor(canvas) {
    this.canvas = canvas;
    this.context = canvas.getContext("2d");
    this.packet = null;
    new ResizeObserver(() => this.resize()).observe(canvas);
  }

  resize() {
    const { canvas } = this;
    const density = Math.min(window.devicePixelRatio || 1, 1.5);
    this.width = canvas.clientWidth;
    this.height = canvas.clientHeight;
    canvas.width = Math.round(this.width * density);
    canvas.height = Math.round(this.height * density);
    this.context.setTransform(density, 0, 0, density, 0, 0);
    this.wire = new Wire(this.width, this.height * 0.42);
    this.draw();
  }

  /** Sends a glowing weight along the wire, from left to right or back. */
  async send(direction, colour) {
    if (wantsStillness.matches) return;
    const { wire, width } = this;
    wire.pluck(direction > 0 ? width * 0.05 : width * 0.95, 900, 3);
    await new Promise((resolve) => {
      this.packet = { start: performance.now(), direction, colour, resolve };
      this.wake();
    });
  }

  wake() {
    this.last = 0;
    this.frame ??= requestAnimationFrame((time) => this.tick(time));
  }

  tick(time) {
    this.frame = null;
    const seconds = this.last ? Math.min((time - this.last) / 1000, 0.034) : 1 / 60;
    this.last = time;
    const { wire, packet } = this;
    wire.clearLoad();
    if (packet) {
      const t = Math.min((time - packet.start) / TRAVEL_MS, 1);
      const way = 1 - (1 - Math.max(t, 0)) ** 2;
      packet.x = this.width * (packet.direction > 0 ? way : 1 - way);
      wire.addLoad(packet.x, 46);
      if (t >= 1) {
        this.packet = null;
        packet.resolve();
      }
    }
    wire.move(seconds);
    this.draw();
    if (this.packet || wire.rest > 2) this.frame = requestAnimationFrame((next) => this.tick(next));
  }

  draw() {
    const { context, wire, packet, width, height } = this;
    context.clearRect(0, 0, width, height);
    context.beginPath();
    wire.trace(context);
    context.strokeStyle = "#dfeaee";
    context.lineWidth = 2.5;
    context.stroke();
    if (!packet?.x) return;
    const y = wire.y + wire.sagAt(packet.x) - 9;
    const light = context.createRadialGradient(packet.x, y, 0, packet.x, y, 60);
    light.addColorStop(0, `rgb(${packet.colour} / 0.75)`);
    light.addColorStop(1, `rgb(${packet.colour} / 0)`);
    context.fillStyle = light;
    context.fillRect(packet.x - 60, y - 60, 120, 120);
    context.fillStyle = `rgb(${packet.colour})`;
    context.fillRect(packet.x - 16, y - 9, 32, 17);
  }
}

function shortAnswer(answer) {
  const lines = answer.result.structuredContent.ranking.map(
    ({ subject, score, findings }) =>
      `  { "subject": ${JSON.stringify(subject)}, "score": ${score}, "findings": ${
        findings.length ? `[${findings.map((finding) => `"${finding.title}"`).join(", ")}]` : "[]"
      } }`,
  );
  return `"ranking": [\n${lines.join(",\n")}\n]`;
}

export function showCall() {
  const wire = new CallWire(byId("call-wire"));
  const request = byId("call-request");
  const answer = byId("call-answer");
  const status = byId("call-status");
  const button = byId("call-again");
  request.textContent = `compare_subject_lines({\n  "subjects": [\n    "${SUBJECTS[0]}",\n    "${SUBJECTS[1]}"\n  ]\n})`;
  answer.textContent = "";

  async function send() {
    button.disabled = true;
    answer.textContent = "";
    status.textContent = "The call is on its way.";
    const start = performance.now();
    let took;
    try {
      const [result] = await Promise.all([
        callApi("/mcp", CALL).then((value) => {
          took = Math.round(performance.now() - start);
          return value;
        }),
        wire.send(1, "207 224 232"),
      ]);
      await wait(wantsStillness.matches ? 0 : 160);
      await wire.send(-1, "255 138 61");
      answer.textContent = shortAnswer(result);
      status.textContent = `Answered by this server in ${took} milliseconds, shortened to the main fields.`;
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      status.textContent = error.message;
    } finally {
      button.disabled = false;
      button.textContent = "Send it again";
    }
  }

  button.addEventListener("click", send);
  const firstLook = new IntersectionObserver(
    ([entry]) => {
      if (!entry.isIntersecting) return;
      firstLook.disconnect();
      send();
    },
    { threshold: 0.8 },
  );
  firstLook.observe(button);
}
