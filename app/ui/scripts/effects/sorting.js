// Direct reordering on Hoje. The mouse lifts on movement, touch lifts after a short hold
// so that swiping over the cards still scrolls the page.
const holdTime = 320;
const sortableLists = ".habits .tiles, .tasks ul";
let sorting = null;
let skipClick = false;

function sortableItem(target) {
  const item = target.closest?.("[data-sort]");
  return item?.parentElement.matches(sortableLists) ? item : null;
}

function layoutBox(item) {
  const translate = item.style.translate;
  item.style.translate = "none";
  const box = item.getBoundingClientRect();
  item.style.translate = translate;
  return box;
}

function followPointer() {
  const { item, x, y, grabX, grabY } = sorting;
  const box = layoutBox(item);
  // Cards can change width between slots, so keep the grip at the same proportion.
  item.style.translate = `${x - box.x - box.width * grabX}px ${y - box.y - box.height * grabY}px`;
}

function lift() {
  const { item, x, y } = sorting;
  const box = item.getBoundingClientRect();
  sorting.active = true;
  sorting.grabX = (x - box.x) / box.width;
  sorting.grabY = (y - box.y) / box.height;
  sorting.order = [...item.parentElement.children];
  item.classList.add("lifted");
  document.body.classList.add("sorting");
  if (sorting.touch) {
    navigator.vibrate?.(12);
  }
  followPointer();
  sorting.frame = requestAnimationFrame(scrollNearEdges);
}

// Move the neighbors around the lifted item, which keeps its touch events intact.
function makeRoom() {
  const { item, x, y } = sorting;
  const siblings = [...item.parentElement.children];
  const over = siblings.find((sibling) => {
    const box = sibling.getBoundingClientRect();
    const settled = !sibling.getAnimations().some(({ id }) => id === "make-room");
    return (
      sibling !== item && settled && x > box.left && x < box.right && y > box.top && y < box.bottom
    );
  });
  if (!over) {
    return;
  }
  const from = siblings.indexOf(item);
  const to = siblings.indexOf(over);
  const before = new Map(siblings.map((sibling) => [sibling, sibling.getBoundingClientRect()]));
  if (to > from) {
    item.before(...siblings.slice(from + 1, to + 1));
  } else {
    item.after(...siblings.slice(to, from));
  }
  if (calm.matches) {
    return;
  }
  for (const [sibling, old] of before) {
    const box = sibling.getBoundingClientRect();
    if (sibling !== item && (old.x !== box.x || old.y !== box.y)) {
      sibling.animate(
        [{ transform: `translate(${old.x - box.x}px, ${old.y - box.y}px)` }, { transform: "none" }],
        { id: "make-room", duration: 240, easing: "cubic-bezier(0.2, 0.8, 0.25, 1)" },
      );
    }
  }
}

function scrollNearEdges() {
  if (!sorting?.active) {
    return;
  }
  const edge = 90;
  const bottom = innerHeight - edge;
  const speed = sorting.y < edge ? sorting.y - edge : Math.max(0, sorting.y - bottom);
  if (speed) {
    scrollBy(0, speed / 7);
    makeRoom();
    followPointer();
  }
  sorting.frame = requestAnimationFrame(scrollNearEdges);
}

function stopSorting() {
  const finished = sorting;
  clearTimeout(finished.timer);
  cancelAnimationFrame(finished.frame);
  document.body.classList.remove("sorting");
  sorting = null;
  return finished;
}

function cancelSorting() {
  const { item, active, order } = stopSorting();
  if (active) {
    item.parentElement.append(...order);
    item.style.translate = "";
    item.classList.remove("lifted");
  }
}

async function dropItem() {
  const { item, order } = stopSorting();
  const list = item.parentElement;
  const sequence = [...list.children].map((child) => Number(child.dataset.sort));
  const changed = order.some((child, index) => child !== list.children[index]);
  const translate = item.style.translate;
  item.style.translate = "";
  if (!calm.matches) {
    const settle = item.animate([{ translate }, { translate: "0 0" }], {
      duration: 200,
      easing: "cubic-bezier(0.2, 0.8, 0.25, 1)",
    });
    // Rendering replaces the card. A cancelled animation must not lose the new order.
    await settle.finished.catch(() => {});
  }
  item.classList.remove("lifted");
  if (changed) {
    saveOrder(list.matches(".tiles") ? "habits" : "tasks", sequence, item.dataset.sort);
  }
}

function saveOrder(kind, sequence, moved) {
  const list = kind === "habits" ? habits : tasks;
  const { name } = list[moved];
  // What is not on screen keeps its place in the shared list.
  const slots = [...sequence].sort((a, b) => a - b);
  const ordered = sequence.map((index) => list[index]);
  slots.forEach((slot, index) => (list[slot] = ordered[index]));
  if (kind === "habits") {
    save("order_habits", { ids: habits.map((habit) => habit.id) });
  } else {
    manualDays.add(today);
    save("order_tasks", { ids: tasks.map((task) => task.id), day: today });
  }
  render();
  const position = sequence.indexOf(Number(moved)) + 1;
  document.querySelector('.sr-only[role="status"]').textContent = t(
    "{name}: posição {position} de {total}.",
    { name, position, total: (kind === "habits" ? habitsOn(today) : tasksOn(today)).length },
  );
}

app.addEventListener("pointerdown", (event) => {
  skipClick = false;
  const item = sortableItem(event.target);
  if (!item || event.button || !event.isPrimary || sorting || app.querySelector(".lifted")) {
    return;
  }
  const touch = event.pointerType !== "mouse";
  sorting = { item, touch, x: event.clientX, y: event.clientY };
  sorting.startX = event.clientX;
  sorting.startY = event.clientY;
  sorting.startTime = event.timeStamp;
  if (touch) {
    sorting.timer = setTimeout(lift, holdTime);
  }
});

addEventListener("pointermove", (event) => {
  if (!sorting || !event.isPrimary) {
    return;
  }
  const distance = Math.hypot(event.clientX - sorting.startX, event.clientY - sorting.startY);
  // On a busy page the hold can fire before an earlier swipe is delivered. Trust the event time.
  if (sorting.touch && distance >= 7 && event.timeStamp - sorting.startTime < holdTime) {
    cancelSorting();
    return;
  }
  sorting.x = event.clientX;
  sorting.y = event.clientY;
  if (!sorting.active) {
    if (distance < 7) {
      return;
    }
    if (sorting.touch) {
      cancelSorting();
      return;
    }
    lift();
  }
  makeRoom();
  followPointer();
});

addEventListener("pointerup", (event) => {
  if (!sorting || !event.isPrimary) {
    return;
  }
  if (sorting.active) {
    skipClick = true;
    dropItem();
  } else {
    stopSorting();
  }
});

addEventListener("pointercancel", () => {
  if (sorting) {
    cancelSorting();
  }
});

// Once an item is lifted, the gesture belongs to it and not to scrolling or long-press menus.
app.addEventListener(
  "touchmove",
  (event) => {
    if (sorting?.active) {
      event.preventDefault();
    }
  },
  { passive: false },
);
app.addEventListener("contextmenu", (event) => {
  if (sorting?.touch) {
    event.preventDefault();
  }
});

// Releasing over a button should not also press it.
addEventListener(
  "click",
  (event) => {
    if (skipClick) {
      skipClick = false;
      event.preventDefault();
      event.stopPropagation();
    }
  },
  true,
);

addEventListener("keydown", (event) => {
  if (event.key === "Escape" && sorting) {
    skipClick = sorting.active;
    cancelSorting();
    return;
  }
  const item = sortableItem(event.target);
  if (!item || !event.altKey || !["ArrowUp", "ArrowDown"].includes(event.key)) {
    return;
  }
  event.preventDefault();
  const list = item.parentElement;
  const position = [...list.children].indexOf(item);
  const next = position + (event.key === "ArrowUp" ? -1 : 1);
  if (next < 0 || next >= list.children.length) {
    return;
  }
  const habit = list.matches(".tiles");
  const sequence = [...list.children].map((child) => Number(child.dataset.sort));
  const [moved] = sequence.splice(position, 1);
  sequence.splice(next, 0, moved);
  saveOrder(habit ? "habits" : "tasks", sequence, moved);
  const lists = app.querySelector(habit ? ".habits .tiles" : ".tasks ul");
  lists.children[next].querySelector(habit ? ".habit-info" : ".task-title").focus();
});
