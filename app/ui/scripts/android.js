// What the page and Android have to tell each other: the back button and the system bars.
const onAndroid = /Android/.test(navigator.userAgent);
let paintedBars;

// The symbols of the bars follow the theme of the app, which can differ from the system's.
function paintBars() {
  const dark = document.body.dataset.theme === "ink";
  if (!onAndroid || paintedBars === dark) {
    return;
  }
  paintedBars = dark;
  invoke("paint_bars", { dark }).catch((error) => console.error("paint_bars", error));
}

// Without the root of the shared storage, which no file manager shows.
function shownPath(path) {
  return path.replace(/^\/storage\/emulated\/\d+\//, "");
}

// Closes what is open, then returns to Hoje and only then leaves the app.
function goBack() {
  const picture = document.querySelector("#full-picture:popover-open");
  if (sorting?.active) {
    skipClick = true;
    cancelSorting();
  } else if (picture) {
    picture.hidePopover();
  } else if (mention) {
    showMentions(null);
  } else if (shownMenu) {
    closeMenu();
  } else if (picker.open) {
    picker.close();
  } else if (dialog.open) {
    dialog.close();
  } else if (screenId === "ajustes") {
    location.hash = `${concept}/${lastScreen}`;
  } else if (screenId && screenId !== "hoje") {
    location.hash = `${concept}/hoje`;
  } else {
    invoke("leave").catch((error) => console.error("leave", error));
  }
}

// The webview redraws the whole screen for any movement, which keeps two cores busy. The light moves
// while the phone is in use and rests a while after the last touch.
let pause;

function wakeLight() {
  untouched = false;
  restLight();
  clearTimeout(pause);
  pause = setTimeout(() => {
    untouched = true;
    restLight();
  }, 10_000);
}

if (onAndroid) {
  for (const event of ["pointerdown", "scroll", "keydown"]) {
    window.addEventListener(event, wakeLight, { capture: true, passive: true });
  }
  wakeLight();
  window.__TAURI__.app
    .onBackButtonPress(goBack)
    .catch((error) => console.error("back-button", error));
}
