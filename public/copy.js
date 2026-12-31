const SHOWN_FOR_MS = 2000;

export function copyOnClick(button, getText) {
  const label = button.textContent;
  let reset;
  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(getText());
      button.textContent = "Copied";
    } catch {
      button.textContent = "Select and copy it";
    }
    clearTimeout(reset);
    reset = setTimeout(() => {
      button.textContent = label;
    }, SHOWN_FOR_MS);
  });
}

// A copy that runs somewhere else, for example in Docker, shows its own address.
export function showOwnAddress() {
  const address = `${location.origin}/mcp`;
  for (const node of document.querySelectorAll("[data-mcp-url]")) node.textContent = address;
  for (const node of document.querySelectorAll("[data-with-url]")) {
    node.textContent = node.textContent.replace("https://email-subject-check.vercel.app/mcp", address);
  }
  for (const button of document.querySelectorAll("[data-copy='mcp-url']")) copyOnClick(button, () => address);
  for (const button of document.querySelectorAll("[data-copy='block']")) {
    copyOnClick(button, () => button.previousElementSibling.textContent.trim());
  }
}
