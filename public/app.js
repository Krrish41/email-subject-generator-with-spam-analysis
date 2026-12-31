import { copyOnClick, showOwnAddress } from "/copy.js";

const TYPING_PAUSE_MS = 250;
const WRITE_TIMEOUT_MS = 45_000;

const byId = (id) => document.getElementById(id);
const subjectInput = byId("subject");
const textInput = byId("email-text");
const checkMessage = byId("check-message");
const writer = byId("writer");
const writerStatus = byId("writer-status");
const writeForm = byId("write-form");
const writeButton = byId("write-button");
const writeMessage = byId("write-message");

class ApiError extends Error {}

async function callApi(path, body, signal) {
  let response;
  try {
    response = await fetch(path, {
      method: body ? "POST" : "GET",
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
      signal,
    });
  } catch (error) {
    if (error.name === "AbortError") throw error;
    if (error.name === "TimeoutError") throw new ApiError("The model took longer than 45 seconds. Your input is still here.");
    throw new ApiError("The server can't be reached. Check your connection. Your input is still here.");
  }
  const answer = await response.json().catch(() => ({}));
  if (!response.ok) {
    const reason = typeof answer.detail === "string" ? answer.detail : `The server refused the request (HTTP ${response.status}).`;
    throw new ApiError(reason);
  }
  return answer;
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function showRisk(node, risk) {
  node.textContent = `${risk} risk`;
  node.className = `risk-${risk}`;
}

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
  details.append(
    element("p", "title", isWholeLine ? finding.title : `${finding.title}: ${words}`),
    element("p", "", `${finding.why} ${finding.fix}`),
  );
  item.append(element("span", "points", label), details);
  return item;
}

function showSubject(result) {
  byId("score").textContent = result.score;
  showRisk(byId("risk"), result.risk);
  markWords(byId("marked"), result.subject, result.findings);
  byId("findings").replaceChildren(
    ...result.findings.map((finding) => findingItem(finding, `+${finding.points}`)),
    ...result.advice.map((finding) => findingItem(finding, "Tip")),
  );
  checkMessage.textContent = "No rule fired.";
  checkMessage.hidden = result.findings.length + result.advice.length > 0;
  byId("subject-result").hidden = false;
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

function watchField(input, path, field, show, clear) {
  let pause;
  let running;

  async function check() {
    running?.abort();
    if (!input.value.trim()) {
      clear();
      return;
    }
    const current = new AbortController();
    running = current;
    try {
      const result = await callApi(path, { [field]: input.value }, current.signal);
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

const checkSubject = watchField(subjectInput, "/api/score", "subject", showSubject, () => {
  byId("subject-result").hidden = true;
  checkMessage.textContent = "Type a subject line to see its score.";
  checkMessage.hidden = false;
});
const checkText = watchField(textInput, "/api/check-email", "text", showText, () => {
  byId("text-result").hidden = true;
});

byId("check-form").addEventListener("submit", (event) => {
  event.preventDefault();
  checkSubject();
  checkText();
});

function lineItem(result) {
  const item = element("li");
  const rating = element("span");
  const risk = element("span");
  showRisk(risk, result.risk);
  rating.append(`${result.score}, `, risk);

  const useButton = element("button", "", "See why");
  useButton.type = "button";
  useButton.addEventListener("click", () => {
    subjectInput.value = result.subject;
    checkSubject();
    subjectInput.focus();
  });
  const copyButton = element("button", "", "Copy");
  copyButton.type = "button";
  copyOnClick(copyButton, () => result.subject);

  const actions = element("span", "actions");
  if (result.findings.length + result.advice.length > 0) actions.append(useButton);
  actions.append(copyButton);
  item.append(rating, element("span", "subject", result.subject), actions);
  return item;
}

function showWriteMessage(text) {
  writeMessage.textContent = text;
  writeMessage.hidden = !text;
}

writeForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const fields = new FormData(writeForm);
  writeButton.disabled = true;
  showWriteMessage("Granite is writing. This takes a few seconds.");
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
    showWriteMessage(result.notes.join(" "));
    byId("lines").replaceChildren(...result.subjects.map(lineItem));
    byId("written-by").textContent = `Written by ${result.model} on ${result.provider} in ${result.seconds} seconds.`;
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    showWriteMessage(error.message);
  } finally {
    writeButton.disabled = false;
  }
});

async function showWriter() {
  try {
    const status = await callApi("/api/status");
    writer.hidden = !status.writer_available;
    writerStatus.hidden = status.writer_available;
    writerStatus.textContent = "The writer isn't connected to a model yet. The spam check works without it.";
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    writerStatus.textContent = error.message;
  }
}

showOwnAddress();
checkSubject();
checkText();
showWriter();
