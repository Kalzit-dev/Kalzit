/*
 * “Copy” next to a code block: copies the block's text as it stands (the code line follows the
 * example's options), then says “Copied” for a moment. The button names its block in data-copy.
 */
for (const button of document.querySelectorAll<HTMLButtonElement>("button[data-copy]")) {
  const label = button.textContent ?? "";
  let timer: number | undefined;
  button.addEventListener("click", async () => {
    const code = document.getElementById(button.dataset.copy ?? "");
    if (code === null) return;
    try {
      await navigator.clipboard.writeText(code.textContent ?? "");
    } catch {
      // No clipboard (an insecure address, a denied permission): the code stays to select.
      return;
    }
    button.textContent = button.dataset.copied ?? label;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      button.textContent = label;
    }, 2000);
  });
}
