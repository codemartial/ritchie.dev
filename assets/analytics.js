// Reports downloads to Umami, whose script base.html loads. Umami counts
// page views itself, and run-key.js and playground/app.js report the runs
// of programs.
//
// Umami's own data-umami-event attribute is not used on the links, because
// it cancels the click and follows the link only once its request to Umami
// has ended. Where Umami's script is blocked, window.umami is not defined
// and nothing is reported.
document.addEventListener("click", (event) => {
  if (!(event.target instanceof Element)) return;
  const link = event.target.closest("a[download]");
  if (link) window.umami?.track("download", { file: link.pathname.split("/").pop() });
});
