import { readChoice } from "../islands/themeChoice";

/** The caption under the bento grid names the theme the examples show now. */
const name = document.querySelector<HTMLElement>("[data-theme-name]");
if (name !== null) {
  const names = JSON.parse(name.dataset.themeName ?? "{}") as Record<string, string>;
  const show = () => {
    name.textContent = names[readChoice()] ?? name.textContent;
  };
  show();
  window.addEventListener("storage", show);
  // The header's menu in this page writes the choice without a storage event here.
  new MutationObserver(show).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-choice"],
  });
}
