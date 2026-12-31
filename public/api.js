// Calls to this server, and the small helpers that every part of the page needs.

export const byId = (id) => document.getElementById(id);
export const wantsStillness = window.matchMedia("(prefers-reduced-motion: reduce)");

export class ApiError extends Error {}

export async function callApi(path, body, signal) {
  let response;
  try {
    response = await fetch(path, {
      method: body ? "POST" : "GET",
      headers: body ? { "Content-Type": "application/json", Accept: "application/json, text/event-stream" } : {},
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

export function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function showRisk(node, risk) {
  node.textContent = `${risk} risk`;
  node.className = `risk-${risk}`;
}

/** More points, bolder numbers: 0 points are light, 100 points are as heavy as the font can be. */
export function showWeight(node, points) {
  node.style.fontWeight = Math.round(300 + 6 * Math.min(points, 100));
}
