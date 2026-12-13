/**
 * "On this page": the section in view has more weight (board UiSite, frame 9), and the current
 * page in the navigation is in view when the page loads.
 */
const list = document.querySelector<HTMLElement>("[data-toc]");
if (list !== null) {
  const links = new Map<string, HTMLAnchorElement>();
  for (const link of list.querySelectorAll<HTMLAnchorElement>("a[href^='#']")) {
    links.set(decodeURIComponent(link.hash.slice(1)), link);
  }
  const visible = new Set<string>();
  const mark = () => {
    const first = [...links.keys()].find((id) => visible.has(id));
    for (const [id, link] of links) {
      if (id === first) link.setAttribute("aria-current", "true");
      else link.removeAttribute("aria-current");
    }
  };
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) visible.add(entry.target.id);
        else visible.delete(entry.target.id);
      }
      mark();
    },
    { rootMargin: "-56px 0px -55% 0px" },
  );
  for (const id of links.keys()) {
    const target = document.getElementById(id);
    if (target !== null) observer.observe(target);
  }
}

// Only the navigation's own box scrolls, never the page.
const nav = document.querySelector<HTMLElement>(".s-page__nav");
const current = nav?.querySelector<HTMLElement>("[aria-current='page']");
if (nav && current) {
  const offset = current.offsetTop - nav.offsetTop - nav.clientHeight / 2;
  if (offset > 0) nav.scrollTop = offset;
}
