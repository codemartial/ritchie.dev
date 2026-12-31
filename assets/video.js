// Adds the large play key and the jumps between chapters to a video page
// (templates/video.html). The browser's own player shows the stream where it
// can. Elsewhere the host's player replaces it when the video is started.
const frame = document.querySelector(".video-frame");
const video = frame.querySelector("video");
const chapters = [...document.querySelectorAll(".video-chapters button")];
const startOf = (chapter) => Number(chapter.dataset.start);

let native = video.canPlayType("application/vnd.apple.mpegurl") !== "";
let wanted = 0;

const playKey = document.createElement("button");
playKey.type = "button";
playKey.className = "video-play";
playKey.setAttribute("aria-label", "Play the video");
playKey.innerHTML = '<svg viewBox="0 0 96 96" aria-hidden="true" focusable="false"><circle cx="48" cy="48" r="46" fill="#f4f5fa"/><path fill="#08090f" d="M36.5 29.5v37a2 2 0 0 0 3 1.7l31-18.5a2 2 0 0 0 0-3.4l-31-18.5a2 2 0 0 0-3 1.7z"/></svg>';

function markChapter(time) {
  const current = chapters.findLast((chapter) => startOf(chapter) <= time);
  for (const chapter of chapters) {
    if (chapter === current) chapter.setAttribute("aria-current", "true");
    else chapter.removeAttribute("aria-current");
  }
}

// The host's player takes its start time from its address, so a jump loads it
// again. It does not report its position, so no chapter is marked.
function playInHostPlayer(start) {
  const player = document.createElement("iframe");
  const options = new URLSearchParams({ "start-time": start, autoplay: "true", poster: video.poster });
  player.src = `${frame.dataset.player}?${options}`;
  player.setAttribute("aria-label", frame.dataset.title);
  player.allow = "autoplay; fullscreen; picture-in-picture";
  player.allowFullscreen = true;
  frame.replaceChildren(player);
  markChapter(-1);
}

function play(start) {
  if (!native) {
    playInHostPlayer(start ?? 0);
    return;
  }
  if (start !== undefined) {
    wanted = start;
    if (video.readyState > 0) video.currentTime = start;
  }
  playKey.remove();
  video.controls = true;
  // A refusal to play leaves the browser's controls on show, and a stream
  // that fails raises the error event below.
  video.play().catch(() => {});
}

video.addEventListener("loadedmetadata", () => {
  if (wanted) video.currentTime = wanted;
});
video.addEventListener("timeupdate", () => markChapter(video.currentTime));
video.addEventListener("error", () => {
  native = false;
  playInHostPlayer(Math.floor(video.currentTime || wanted));
}, { once: true });

video.controls = false;
frame.append(playKey);
playKey.addEventListener("click", () => {
  play();
  if (native) video.focus();
});
for (const chapter of chapters) {
  chapter.disabled = false;
  chapter.addEventListener("click", () => {
    play(startOf(chapter));
    frame.scrollIntoView({ block: "nearest" });
  });
}
