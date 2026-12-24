// Windows without a system frame are moved, minimized and closed from the top of the page.
const titleBar = document.querySelector("#title-bar");

async function showTitleBar() {
  const frameless = await invoke("frameless");
  titleBar.hidden = !frameless;
  document.body.classList.toggle("frameless", frameless);
}

function nameWindowControls() {
  const names = {
    minimize: t("Minimizar"),
    toggleMaximize: t("Maximizar ou restaurar"),
    close: t("Fechar"),
  };
  for (const button of titleBar.querySelectorAll("button")) {
    button.title = names[button.dataset.window];
    button.setAttribute("aria-label", button.title);
  }
}

titleBar.addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (button) {
    window.__TAURI__.window.getCurrentWindow()[button.dataset.window]();
  }
});

// An open dialog blocks the rest of the page, so its backdrop answers for the title bar.
function reachTitleBar(event) {
  const { target, clientX, clientY } = event;
  if (titleBar.hidden || target.tagName !== "DIALOG" || clientY >= titleBar.offsetHeight) {
    return;
  }
  event.stopPropagation();
  const control = [...titleBar.querySelectorAll("button")].find((button) => {
    const { left, right } = button.getBoundingClientRect();
    return clientX >= left && clientX < right;
  });
  if (event.type === "click") {
    control?.click();
  } else if (!control && event.button === 0) {
    window.__TAURI__.window.getCurrentWindow().startDragging();
  }
}

document.addEventListener("mousedown", reachTitleBar, true);
document.addEventListener("click", reachTitleBar, true);
