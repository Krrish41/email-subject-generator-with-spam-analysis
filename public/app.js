import { ApiError, byId, callApi, element, showRisk, showWeight, wantsStillness } from "/api.js";
import { showCall } from "/assistant-call.js";
import { copyOnClick, showOwnAddress } from "/copy.js";
import { Examples } from "/examples.js";
import { LineWires } from "/scale/line-wires.js";
import { showMails } from "/scale/mails.js";
import { Scale } from "/scale/scale.js";

const TYPING_PAUSE_MS = 220;
const WRITE_TIMEOUT_MS = 45_000;
const REMEMBERED_ANSWERS = 200;

const stage = byId("stage");
const desk = byId("check-form");
const subjectInput = byId("subject");
const textInput = byId("email-text");
const checkMessage = byId("check-message");
const examplesButton = byId("examples");
const writerStatus = byId("writer-status");
const writeForm = byId("write-form");
const productInput = writeForm.elements.product;
const writeButton = byId("write-button");
const writeMessage = byId("write-message");
const written = byId("written");
const linesTitle = byId("lines-title");
const lineWires = new LineWires(written, byId("line-wires"), byId("lines"));

let scale = null;
let examples = null;
let lastResult = null;

// ------------------------------------------------------------------ results

// The API counts Unicode characters, JavaScript strings count UTF-16 units. An array of characters fits the API.
function markWords(target, subject, findings) {
  const characters = Array.from(subject);
  const isMarked = characters.map(() => false);
  for (const { matches } of findings) {
    for (const { start, end } of matches) isMarked.fill(true, start, end);
  }
  target.replaceChildren();
  let start = 0;
  for (let i = 1; i <= characters.length; i += 1) {
    if (i < characters.length && isMarked[i] === isMarked[start]) continue;
    const part = characters.slice(start, i).join("");
    target.append(isMarked[start] ? element("mark", "", part) : part);
    start = i;
  }
}

function findingItem(finding, label) {
  const words = [...new Set(finding.matches.map((match) => match.text))].slice(0, 6).join(", ");
  const item = element("li");
  const details = element("div");
  const isWholeLine = finding.rule === "all_capitals" || finding.rule === "length";
  const points = element("span", "points", label);
  showWeight(points, finding.points * 2.5);
  details.append(
    element("p", "title", isWholeLine ? finding.title : `${finding.title}: ${words}`),
    element("p", "", `${finding.why} ${finding.fix}`),
  );
  item.append(points, details);
  return item;
}

const MEANING = {
  low: (score) => `${score} points, the wire holds. At 45 it snaps.`,
  medium: (score) => `${score} points, the wire sags. At 45 it snaps.`,
  high: (score) => `${score} points. The wire snaps at 45.`,
};

function showScore(score, risk) {
  byId("score").textContent = score;
  showWeight(byId("score"), score);
  showRisk(byId("risk"), risk);
  stage.dataset.risk = risk;
  byId("meaning").textContent = MEANING[risk](score);
}

function showSubject(result) {
  lastResult = result;
  showScore(result.score, result.risk);
  scale?.weigh(result);
  markWords(byId("marked"), result.subject, result.findings);
  byId("findings").replaceChildren(
    ...result.findings.map((finding) => findingItem(finding, `+${finding.points}`)),
    ...result.advice.map((finding) => findingItem(finding, "Tip")),
  );
  checkMessage.textContent = "Nothing. No rule found a word that costs points.";
  checkMessage.hidden = result.findings.length + result.advice.length > 0;
  byId("subject-result").hidden = false;
}

function clearSubject() {
  lastResult = null;
  showScore(0, "low");
  scale?.clear();
  byId("subject-result").hidden = true;
  checkMessage.textContent = "Type a subject line to see its score.";
  checkMessage.hidden = false;
}

function showText(result) {
  const summary = byId("text-summary");
  const risk = element("span");
  showRisk(risk, result.risk);
  const phrases = result.hits === 1 ? "1 spam phrase" : `${result.hits} spam phrases`;
  const words = result.words === 1 ? "1 word" : `${result.words} words`;
  summary.replaceChildren(`${phrases} in ${words}, ${result.density} per 100: `, risk);
  byId("text-findings").replaceChildren(
    ...result.findings.map((finding) => findingItem(finding, `${finding.matches.length}×`)),
  );
  byId("text-result").hidden = false;
}

// ------------------------------------------------------------------ fields

function watchField(input, path, field, show, clear) {
  const known = new Map();
  let pause;
  let running;

  async function check() {
    clearTimeout(pause);
    running?.abort();
    running = null;
    const text = input.value;
    if (!text.trim()) {
      clear();
      return;
    }
    if (known.has(text)) {
      show(known.get(text));
      return;
    }
    const current = new AbortController();
    running = current;
    try {
      const result = await callApi(path, { [field]: text }, current.signal);
      if (known.size >= REMEMBERED_ANSWERS) known.clear();
      known.set(text, result);
      if (running === current) show(result);
    } catch (error) {
      if (error.name === "AbortError") return;
      if (!(error instanceof ApiError)) throw error;
      clear();
      checkMessage.textContent = error.message;
      checkMessage.hidden = false;
    }
  }

  input.addEventListener("input", () => {
    clearTimeout(pause);
    pause = setTimeout(check, TYPING_PAUSE_MS);
  });
  return check;
}

const checkSubject = watchField(subjectInput, "/api/score", "subject", showSubject, clearSubject);
const checkText = watchField(textInput, "/api/check-email", "text", showText, () => {
  byId("text-result").hidden = true;
});

subjectInput.addEventListener("input", () => scale?.write(subjectInput.value));

// The letters need a moment to load. Whoever is faster gets the flight as soon as they are there.
let isWaitingToSend = false;
desk.addEventListener("submit", async (event) => {
  event.preventDefault();
  takeOver();
  const isEarly = !scale;
  isWaitingToSend = isEarly;
  await checkSubject();
  if (!isEarly) scale.send();
});

// ------------------------------------------------------------------ the scene

function count(id) {
  const number = byId(id);
  number.textContent = Number(number.textContent) + 1;
  const tray = number.parentElement;
  tray.classList.remove("gets-mail");
  requestAnimationFrame(() => tray.classList.add("gets-mail"));
}

async function setUpScale() {
  const opening = stage.querySelector(".opening");
  const inbox = stage.querySelector(".inbox");
  const spam = stage.querySelector(".spam");
  const canvas = stage.querySelector("canvas");
  const measureDesk = () => stage.style.setProperty("--desk-height", `${desk.offsetHeight}px`);
  measureDesk();
  new ResizeObserver(measureDesk).observe(desk);

  scale = await Scale.create(canvas, {
    still: wantsStillness.matches,
    area() {
      const edge = parseFloat(getComputedStyle(opening).paddingLeft);
      return {
        left: edge,
        right: canvas.clientWidth - edge,
        top: opening.offsetTop + opening.offsetHeight + 8,
        bottom: spam.offsetTop - 4,
      };
    },
    inbox: () => ({ x: inbox.offsetLeft + inbox.offsetWidth / 2, y: inbox.offsetTop + inbox.offsetHeight - 4 }),
    spamTray: () => ({ left: spam.offsetLeft, right: spam.offsetLeft + spam.offsetWidth, top: spam.offsetTop }),
    onInbox: (where) => where === "inbox" && count("inbox-count"),
    onSpam: () => count("spam-count"),
    onImpact(strength) {
      desk.animate([{ transform: `translateY(${2 + 7 * strength}px)` }, { transform: "none" }], {
        duration: 260,
        easing: "cubic-bezier(0.16, 1, 0.3, 1)",
      });
    },
    onGrab: takeOver,
    onBackground: () => subjectInput.focus({ preventScroll: true }),
  });
  scale.write(subjectInput.value, true);
  stage.classList.add("is-ready");
  wantsStillness.addEventListener("change", () => {
    examplesButton.hidden = wantsStillness.matches;
    if (wantsStillness.matches) takeOver();
    scale.setStill(wantsStillness.matches);
  });
}

function setUpExamples() {
  examples = new Examples({
    stage,
    type(text) {
      subjectInput.value = text;
      scale.write(text);
    },
    async check() {
      await checkSubject();
      return lastResult?.risk;
    },
    send: () => scale.send(),
    onEnd: () => {
      examplesButton.textContent = "Play the examples";
    },
  });
  examplesButton.hidden = wantsStillness.matches;
  examplesButton.addEventListener("click", () => (examples.isRunning ? takeOver() : play()));
  subjectInput.addEventListener("focus", () => {
    if (!examples.isRunning) return;
    takeOver();
    const example = subjectInput.value;
    // On a busy computer the first letters may be there before this runs.
    requestAnimationFrame(() => subjectInput.value === example && subjectInput.select());
  });
  subjectInput.addEventListener("input", takeOver);
}

function play() {
  examplesButton.textContent = "Stop the examples";
  examples.start();
}

/** From here on the field belongs to the visitor. */
function takeOver() {
  byId("result").setAttribute("aria-live", "polite");
  if (!examples?.isRunning) return;
  examples.stop();
  checkSubject();
}

// ------------------------------------------------------------------ writer

function lineItem(result) {
  const item = element("li");
  item.dataset.points = result.score;
  const rating = element("span", "rating", result.score);
  const risk = element("span");
  showWeight(rating, result.score);
  showRisk(risk, result.risk);
  rating.append(risk);
  const subject = element("span", "subject");
  markWords(subject, result.subject, result.findings);

  const weighButton = element("button", "", "Weigh it");
  weighButton.type = "button";
  weighButton.addEventListener("click", () => {
    takeOver();
    subjectInput.value = result.subject;
    scale?.write(result.subject);
    checkSubject();
    subjectInput.focus({ preventScroll: true });
    stage.scrollIntoView();
  });
  const copyButton = element("button", "", "Copy");
  copyButton.type = "button";
  copyOnClick(copyButton, () => result.subject);

  const actions = element("span", "actions");
  actions.append(weighButton, copyButton);
  item.append(rating, subject, actions);
  return item;
}

function showWriteMessage(text) {
  writeMessage.textContent = text;
  writeMessage.hidden = !text;
}

/** Real lines of the model, written by scripts/write_example.py. They stand here until the visitor asks for own ones. */
async function showExample() {
  const { request, result, written_on: day } = await callApi("/example-lines.json");
  if (written.ariaLive) return;
  const date = new Date(day).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  written.classList.add("is-example");
  linesTitle.textContent = "An example from Granite";
  byId("written-by").textContent = `Written by ${result.model} on ${result.provider} on ${date} for “${request.product}”.`;
  lineWires.show(result.subjects.map(lineItem), { atFirstSight: true });
}

const hasProduct = () => productInput.value.trim().length >= productInput.minLength;

function showProductProblem(text) {
  byId("product-problem").textContent = text;
  if (text) productInput.setAttribute("aria-invalid", "true");
  else productInput.removeAttribute("aria-invalid");
}

productInput.addEventListener("input", () => hasProduct() && showProductProblem(""));

writeForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!hasProduct()) {
    showProductProblem("Say in a few words what the e-mail is about.");
    productInput.focus();
    return;
  }
  const fields = new FormData(writeForm);
  const titleBefore = linesTitle.textContent;
  written.ariaLive = "polite";
  writeButton.disabled = true;
  showWriteMessage("");
  linesTitle.textContent = "Granite is writing your lines";
  // On a phone the wires lie below the form, so the button moves to the top and they come into view.
  if (written.offsetTop > writeButton.offsetTop) writeButton.scrollIntoView();
  const wiresAreEmpty = lineWires.letGo();
  try {
    const result = await callApi(
      "/api/write",
      {
        product: fields.get("product").trim(),
        audience: fields.get("audience").trim(),
        tone: fields.get("tone"),
        email_text: textInput.value,
      },
      AbortSignal.timeout(WRITE_TIMEOUT_MS),
    );
    await wiresAreEmpty;
    showWriteMessage(result.notes.join(" "));
    written.classList.remove("is-example");
    linesTitle.textContent = "Your lines";
    lineWires.show(result.subjects.map(lineItem));
    byId("written-by").textContent = `Written by ${result.model} on ${result.provider} in ${result.seconds} seconds.`;
  } catch (error) {
    await wiresAreEmpty;
    linesTitle.textContent = titleBefore;
    lineWires.land();
    if (!(error instanceof ApiError)) throw error;
    showWriteMessage(error.message);
  } finally {
    writeButton.disabled = false;
  }
});

async function showWriter() {
  try {
    const status = await callApi("/api/status");
    writeForm.hidden = !status.writer_available;
    writerStatus.hidden = status.writer_available;
    writerStatus.textContent = "The writer isn't connected to a model yet. The spam check works without it.";
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    writerStatus.textContent = error.message;
  }
}

// ------------------------------------------------------------------ start

showOwnAddress();
showWriter();
showExample();
showMails();
showCall();
checkText();
try {
  await setUpScale();
} catch (error) {
  // The check works without the scene, so the page goes on with the plain line.
  console.error(error);
}
if (scale) setUpExamples();
if (scale && !wantsStillness.matches && !isWaitingToSend && document.activeElement !== subjectInput) {
  play();
} else {
  await checkSubject();
  if (isWaitingToSend) scale?.send();
  isWaitingToSend = false;
}
