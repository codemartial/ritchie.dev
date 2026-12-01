// Marks the section being read in a document's table of contents (see
// "The table of contents" in site.css).
//
// The current section is the last one whose heading has scrolled to the top
// of the window, where a heading lands when its link is followed
// (scroll-padding-top), or the first section before any heading gets there.
// Once the page is scrolled to its end, the last section is current, because
// a short last section can never bring its heading to the top. The current
// section's link is marked aria-current="location", and the pointer on the
// track beside the links is moved to it with a translation, which needs no
// layout; site.css sizes the pointer to a link's first line. The headings'
// places on the page are measured when the page's layout changes, so that a
// frame of scrolling does not read layout.
(() => {
  const toc = document.querySelector(".toc ol");
  if (!toc) return;
  const links = [...toc.querySelectorAll("a[href^='#']")];
  const headings = links.map((link) => document.getElementById(decodeURIComponent(link.hash.slice(1))));
  if (links.length === 0 || headings.includes(null)) return;

  const root = document.documentElement;
  const marker = document.createElement("span");
  marker.className = "toc-marker";
  marker.setAttribute("aria-hidden", "true");
  toc.append(marker);

  let tops = [];
  let end = 0;
  let current = -1;

  const show = (index) => {
    if (index === current) return;
    links[current]?.removeAttribute("aria-current");
    links[index].setAttribute("aria-current", "location");
    current = index;
    marker.style.translate = `0 ${links[index].offsetTop}px`;
  };

  let frame = 0;
  const update = () => {
    frame = 0;
    const y = window.scrollY;
    let index = 0;
    if (y >= end - 1) {
      index = links.length - 1;
    } else {
      while (index + 1 < tops.length && tops[index + 1] <= y + 1) index += 1;
    }
    show(index);
  };

  const measure = () => {
    const offset = parseFloat(getComputedStyle(root).scrollPaddingTop) || 0;
    tops = headings.map((heading) => heading.getBoundingClientRect().top + window.scrollY - offset);
    end = root.scrollHeight - window.innerHeight;
    // The links may have wrapped differently, so the pointer is placed again.
    const index = current;
    current = -1;
    if (index >= 0) show(index);
    update();
  };

  window.addEventListener("scroll", () => {
    if (!frame) frame = window.requestAnimationFrame(update);
  }, { passive: true });
  new ResizeObserver(measure).observe(document.body);
  document.fonts?.ready.then(measure);
  measure();
})();
