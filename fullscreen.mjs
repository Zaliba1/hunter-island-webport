import {button} from './ui.mjs';

// The document survives scene changes and also contains the game's modal dialogs.
export function fullscreenControls(translate) {
  const surface = document.documentElement;
  const leave = document.querySelector('#leave-fullscreen');
  let windowMode = false;
  let pending = false;
  let opener;

  function nativeActive() {
    return (document.fullscreenElement || document.webkitFullscreenElement) === surface;
  }

  function label(active) {
    return active ? translate('Vollbild beenden', 'Exit full screen') : translate('Vollbild', 'Full screen');
  }

  function update() {
    const active = windowMode || nativeActive();
    const changed = surface.classList.contains('game-fullscreen') !== active;
    surface.classList.toggle('game-fullscreen', active);
    for (const control of document.querySelectorAll('.fullscreen-toggle')) control.textContent = label(active);
    leave.setAttribute('aria-label', label(true));
    leave.title = label(true);
    if (changed && active) window.scrollTo(0, 0);
    if (changed && !active && opener?.isConnected) opener.focus({preventScroll:true});
  }

  async function toggle(event) {
    if (pending) return;
    document.querySelector('dialog[open]')?.close();
    pending = true;
    try {
      if (nativeActive()) {
        const exit = document.exitFullscreen || document.webkitExitFullscreen;
        await exit.call(document);
      } else if (windowMode) {
        windowMode = false;
      } else {
        opener = event.currentTarget;
        const request = document.fullscreenEnabled !== false && surface.requestFullscreen ||
          document.webkitFullscreenEnabled !== false && surface.webkitRequestFullscreen;
        // Keep the entire visible tab usable on browsers which lack or decline element fullscreen.
        windowMode = true;
        if (request) await request.call(surface);
      }
    } catch {
      // The window layout is also usable after a denied request. A failed exit keeps the native control.
    } finally {
      pending = false;
      if (nativeActive()) windowMode = false;
      update();
    }
  }

  function browserChanged() {
    windowMode = false;
    update();
  }
  document.addEventListener('fullscreenchange', browserChanged);
  document.addEventListener('webkitfullscreenchange', browserChanged);
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && windowMode && !document.querySelector('dialog[open]')) {
      windowMode = false;
      update();
    }
  });
  leave.addEventListener('click', toggle);
  return function control() {
    // Language can also change while the title screen is in fullscreen.
    leave.setAttribute('aria-label', label(true));
    leave.title = label(true);
    return button(label(windowMode || nativeActive()), toggle, 'fullscreen-toggle');
  };
}
