// The looks the user keeps: everything Aparência and Personalizar can change, picture included. They
// live in SQLite, because the preferences have no room for more than a few pictures. With Sincronizar
// aparência on, the other devices have them too.
const longestLookName = 40;
let savedLooks = [];

function savedLooksControls() {
  return `<button class="pill" data-action="save-look">${t("Salvar")}</button>
    <button class="pill" data-action="saved-looks">${t("Abrir")}</button>`;
}

// The message replaces the detail of the row until the next change.
function looksFeedback(message) {
  const button = app.querySelector('[data-action="save-look"]');
  if (button) {
    button.closest(".setting").querySelector("small").textContent = message;
  }
}

// A small Hoje in the look in use: its background, its title and two cards.
async function drawLook() {
  const [width, height, header] = [480, 320, 190];
  const canvas = newCanvas(width, height);
  const context = canvas.getContext("2d");
  const style = getComputedStyle(document.body);
  const color = (name) => style.getPropertyValue(`--${name}`).trim();
  context.fillStyle = color("paper");
  context.fillRect(0, 0, width, height);
  if (appearance.source === "image" && appearance.mode !== "essence") {
    const image = new Image();
    image.src = appearance.image;
    await image.decode();
    const picture = newCanvas(width, header);
    composePhoto(picture, image, appearance, 0.5);
    context.globalAlpha = appearance.visibility / 100;
    context.drawImage(picture, 0, 0);
  } else if (appearance.source === "prism") {
    context.globalAlpha = (appearance.opacity / 100) * 0.8;
    const unit = header / 130;
    positions[appearance.distribution].slice(0, appearance.count).forEach(([x, y, size], index) => {
      context.fillStyle = color(`tint-${index}`);
      context.beginPath();
      context.arc(350 + x * unit, 92 + y * unit, (size / 2) * unit, 0, 2 * Math.PI);
      context.fill();
    });
  }
  context.globalAlpha = 1;
  context.fillStyle = color("ink");
  context.font = `600 44px ${getComputedStyle(app.querySelector("h1")).fontFamily}`;
  context.fillText(t("Hoje"), 30, 118);
  for (const [index, left] of [30, 250].entries()) {
    context.fillStyle = color("panel");
    context.beginPath();
    context.roundRect(left, 200, 200, 140, 24);
    context.fill();
    context.fillStyle = color(`tint-${index}`);
    context.beginPath();
    context.arc(left + 38, 238, 15, 0, 2 * Math.PI);
    context.fill();
    context.fillStyle = color(index ? "selected" : "quiet");
    context.beginPath();
    context.roundRect(left + 22, 278, index ? 90 : 130, 12, 6);
    context.fill();
  }
  return canvas.toDataURL("image/webp", 0.86);
}

// The first number that no look has yet.
function nextLookName() {
  const names = new Set(savedLooks.map(({ name }) => name));
  let number = savedLooks.length + 1;
  while (names.has(t("Visual {number}", { number }))) {
    number += 1;
  }
  return t("Visual {number}", { number });
}

async function keepLook() {
  // What is saved is the look of this moment, even if it changes while the picture is drawn.
  const settings = JSON.stringify(appearance);
  try {
    const thumbnail = await drawLook();
    savedLooks = await invoke("looks");
    const look = { id: newId(), name: nextLookName(), saved: Date.now(), thumbnail, settings };
    await invoke("save_look", { look });
  } catch (error) {
    console.error("save_look", error);
    looksFeedback(t("Não foi possível salvar o visual."));
    return;
  }
  await openLooks();
}

async function openLooks() {
  try {
    savedLooks = await invoke("looks");
  } catch (error) {
    console.error("looks", error);
    looksFeedback(t("Não foi possível abrir os visuais salvos."));
    return;
  }
  // Reading takes a moment, in which the page can change.
  if (screenId === "ajustes") {
    showLooks();
  }
}

function lookCard(look, index) {
  const name = escapeText(look.name);
  if (look.settings) {
    return `<li class="saved-look discarded"><p>${t("{name} apagado.", { name })}</p>
      <button class="plain" data-action="recover-${index}">${t("Desfazer")}</button></li>`;
  }
  const label = t("Usar {name}", { name });
  return `<li class="saved-look">
    <button class="look-view" data-action="wear-${index}" aria-label="${label}" title="${label}">
      <img src="${escapeText(look.thumbnail)}" alt=""></button>
    <div><input data-look="${index}" maxlength="${longestLookName}" value="${name}"
        aria-label="${t("Nome do visual")}" autocomplete="off">
      ${actionButton(`discard-${index}`, t("Apagar {name}", { name }), "trash")}</div></li>`;
}

function showLooks(message = "") {
  const cards = savedLooks.map(lookCard).join("");
  const contents = cards
    ? `<p>${t("Toque em um visual para usar.")}</p>
      <ul class="saved-looks">${cards}</ul>`
    : `<p>${t("Nenhum visual salvo. Ajuste a aparência e use Salvar.")}</p>`;
  openDialog(t("Visuais salvos"), `${contents}<p class="feedback" role="status">${message}</p>`);
}

// Glass and framing belong to each device, so a look saved on another one brings neither.
async function wearLook(index) {
  const layout = concept;
  const { id, device } = savedLooks[index];
  let look;
  try {
    let settings = JSON.parse(await invoke("look_settings", { id }));
    if (device) {
      settings = { ...placedHere(settings, appearance), glass: appearance.glass };
    }
    look = checkedAppearance(settings, layout, initialAppearance(layout));
  } catch (error) {
    console.error("look_settings", error);
    showLooks(t("Não foi possível usar este visual."));
    return;
  }
  if (concept !== layout) {
    return;
  }
  const before = appearance;
  dialog.close();
  saveAppearance(look);
  showToast(t("Visual aplicado."), () => saveAppearance(before));
}

// The card stays with a way back until the list closes.
async function discardLook(index) {
  const look = savedLooks[index];
  let message = "";
  try {
    const settings = await invoke("look_settings", { id: look.id });
    await invoke("delete_look", { id: look.id });
    look.settings = settings;
  } catch (error) {
    console.error("delete_look", error);
    message = t("Não foi possível mudar este visual.");
  }
  showLooks(message);
  dialog.querySelector(`[data-action="recover-${index}"]`)?.focus();
}

async function recoverLook(index) {
  const look = savedLooks[index];
  let message = "";
  try {
    await invoke("save_look", { look });
    delete look.settings;
  } catch (error) {
    console.error("save_look", error);
    message = t("Não foi possível mudar este visual.");
  }
  showLooks(message);
  dialog.querySelector(`[data-action="wear-${index}"]`)?.focus();
}

dialog.addEventListener("change", async ({ target }) => {
  const look = savedLooks[target.dataset.look];
  if (!look) {
    return;
  }
  const name = target.value.trim();
  if (!name) {
    target.value = look.name;
    return;
  }
  try {
    await invoke("rename_look", { id: look.id, name });
    look.name = name;
  } catch (error) {
    console.error("rename_look", error);
    target.value = look.name;
    dialog.querySelector(".feedback").textContent = t("Não foi possível mudar este visual.");
  }
});
