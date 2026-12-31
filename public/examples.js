// Plays a few subject lines on the scale until the visitor takes over. The scores come from the real check.

const EXAMPLES = [
  "FREE gift!!! Act now, limited offer",
  "Your order arrives on Thursday",
  "Hurry, last seats for Friday",
  "Minutes from Tuesday's meeting",
];
const LETTER_MS = 46;
const LOOK_MS = { low: 1300, medium: 2300, high: 4200 };

export class Examples {
  /**
   * `type(text)` puts a text into the field and on the wire, `check()` weighs it and resolves to its risk,
   * or to nothing if the check failed. `send()` shoots it off the wire.
   */
  constructor({ stage, type, check, send, onEnd }) {
    this.type = type;
    this.check = check;
    this.send = send;
    this.onEnd = onEnd;
    this.run = 0;
    this.isOnScreen = true;
    this.onScreen = [];
    new IntersectionObserver(
      ([entry]) => {
        this.isOnScreen = entry.intersectionRatio >= 0.5;
        this.goOn();
      },
      { threshold: [0, 0.5, 1] },
    ).observe(stage);
    document.addEventListener("visibilitychange", () => this.goOn());
  }

  get isRunning() {
    return this.run > 0;
  }

  goOn() {
    if (!this.isOnScreen || document.hidden) return;
    for (const resume of this.onScreen.splice(0)) resume();
  }

  /** Waits, and waits longer while nobody can see the scale. */
  async pause(milliseconds, run) {
    await new Promise((resolve) => setTimeout(resolve, milliseconds));
    if (!this.isOnScreen || document.hidden) await new Promise((resolve) => this.onScreen.push(resolve));
    if (this.run !== run) throw new Stopped();
  }

  async start() {
    const run = (this.run = Date.now());
    try {
      for (let i = 0; ; i = (i + 1) % EXAMPLES.length) {
        const text = EXAMPLES[i];
        await this.write(text, run, i === 0 && !this.hasPlayed);
        this.hasPlayed = true;
        const risk = await this.check();
        if (this.run !== run) return;
        if (!risk) {
          this.stop();
          return;
        }
        await this.pause(LOOK_MS[risk], run);
        if (risk !== "high") {
          this.send();
          await this.pause(risk === "low" ? 1700 : 1900, run);
        }
      }
    } catch (error) {
      if (!(error instanceof Stopped)) {
        this.stop();
        throw error;
      }
    }
  }

  async write(text, run, isThereAlready) {
    if (isThereAlready) {
      this.type(text);
      await this.pause(700, run);
      return;
    }
    this.type("");
    await this.check();
    await this.pause(350, run);
    for (let end = 1; end <= text.length; end += 1) {
      this.type(text.slice(0, end));
      await this.pause(text[end - 1] === " " ? LETTER_MS * 2.2 : LETTER_MS, run);
      // The scale answers after each word, as it does for a visitor.
      if (text[end] === " ") this.check();
    }
  }

  stop() {
    this.run = 0;
    this.onEnd();
    this.goOn();
  }
}

class Stopped extends Error {}
