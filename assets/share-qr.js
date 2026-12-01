// Keeps the screen on while the QR code for the site's address is shown
// (see "The QR code for the site's address" in site.css), and closes the
// QR code when it is tapped.
//
// A web page cannot change the screen's brightness, but it can hold a
// screen wake lock, which stops the screen dimming and locking. The lock is
// requested when the QR code opens and released when it closes. The browser
// also releases the lock when the page is hidden, for example when the tab
// is switched or the phone is locked, so the lock is requested again if the
// QR code is still open when the page is shown again. A request that
// completes after the QR code has closed is released at once, so the lock
// is never held without the QR code on screen.
(() => {
  const qr = document.getElementById("share-qr");
  if (!qr) return;
  let lock = null;
  let requesting = false;

  const isOpen = () => qr.matches(":popover-open");

  const release = () => {
    const held = lock;
    lock = null;
    held?.release().catch(() => {});
  };

  const acquire = async () => {
    if (lock || requesting || !navigator.wakeLock) return;
    requesting = true;
    try {
      const sentinel = await navigator.wakeLock.request("screen");
      if (!isOpen()) {
        sentinel.release().catch(() => {});
        return;
      }
      lock = sentinel;
      sentinel.addEventListener("release", () => {
        if (lock === sentinel) lock = null;
      });
    } catch {
      // The browser refused the lock, for example to save battery; the QR
      // code is shown without it.
    } finally {
      requesting = false;
    }
  };

  qr.addEventListener("toggle", (event) => {
    if (event.newState === "open") acquire();
    else release();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && isOpen()) acquire();
  });
  // On a phone the QR code fills the screen, so there is nothing outside it
  // to tap; a tap anywhere on it closes it.
  qr.addEventListener("click", () => qr.hidePopover());
})();
