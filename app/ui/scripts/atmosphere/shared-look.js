// The look also goes to the other devices, through sync.js. It has five parts: the settings of the
// whole app, the picture and Prism of each layout, and which of them is in use ("owner"). Each part
// keeps the moment of its last change, and the later one wins whole. A part that never changed here
// since this exists has no moment: it is not sent, and gives way to any other.
const lookVersion = 1;

// Whether what is stored was already handed to Rust.
let lookSent = false;

function lookMoments() {
  return JSON.parse(localStorage.getItem("mizu.appearance.moments")) ?? {};
}

function storeMoments(moments) {
  localStorage.setItem("mizu.appearance.moments", JSON.stringify(moments));
}

// Always later than every change seen here, even with a slow clock. The end tells apart two devices
// that change in the same millisecond.
function dateLook(parts) {
  const moments = lookMoments();
  const last = Math.max(0, ...Object.values(moments).map((moment) => parseInt(moment, 10)));
  const time = String(Math.max(Date.now(), last + 1)).padStart(15, "0");
  const moment = `${time}-${newId().slice(0, 8)}`;
  storeMoments({ ...moments, ...Object.fromEntries(parts.map((part) => [part, moment])) });
}

// Glass weighs differently on each device, and the framing depends on the shape of its screen.
function dateChanges(before, after, owner) {
  const changed = Object.keys(defaults).filter(
    (key) =>
      ![...placeKeys, "framing", "glass"].includes(key) &&
      JSON.stringify(before[key]) !== JSON.stringify(after[key]),
  );
  const shared = changed.filter((key) => sharedSettings.includes(key));
  const parts = shared.length ? ["app"] : [];
  if (changed.length > shared.length) {
    // The other device has to show this picture, and not the one of another layout.
    parts.push(owner, "owner");
  }
  if (parts.length) {
    dateLook(parts);
  }
}

function lookKey(part) {
  return { app: "mizu.appearance", owner: "mizu.look" }[part] ?? `mizu.appearance.${part}`;
}

// What this device sends, or nothing before the first change.
function sharedLook() {
  const parts = Object.entries(lookMoments()).map(([part, moment]) => {
    const stored = localStorage.getItem(lookKey(part));
    const value = part === "owner" ? stored : { ...JSON.parse(stored), glass: undefined };
    return [part, { moment, value }];
  });
  return parts.length
    ? JSON.stringify({ app: "mizu-look", version: lookVersion, parts: Object.fromEntries(parts) })
    : null;
}

// The same picture stays where it was placed on this screen, and another one is placed anew.
function placedHere(received, here) {
  return here && here.image === received.image
    ? { ...received, ...placeOf(here), framing: here.framing, view: here.view }
    : { ...received, framing: {} };
}

// The text to store for a part that came from another device. Anything this app would not accept as
// its own appearance throws, and leaves what is here as it was.
function receivedPart(part, value) {
  if (part === "owner") {
    if (value !== "each" && !Object.hasOwn(concepts, value)) {
      throw new Error("Invalid owner");
    }
    return value;
  }
  const known = Object.entries(value).filter(
    ([key]) =>
      Object.hasOwn(defaults, key) &&
      key !== "glass" &&
      sharedSettings.includes(key) === (part === "app"),
  );
  const received = Object.fromEntries(known);
  const layout = part === "app" ? concept : part;
  checkedAppearance({ framing: {}, ...received }, layout, initialAppearance(layout));
  const here = JSON.parse(localStorage.getItem(lookKey(part)));
  if (part === "app") {
    return JSON.stringify({ ...here, ...received });
  }
  // Older apps do not say that the same picture moves.
  if (here && here.image === received.image) {
    received.animation ||= here.animation;
  }
  return JSON.stringify(placedHere(received, here));
}

// Older apps joined the looks without the file of an animated picture, so the same change can still
// miss it here.
function missesAnimation(part, { moment, value }) {
  const here = JSON.parse(part === "owner" ? null : localStorage.getItem(lookKey(part)));
  return (
    Boolean(value.animation && here && !here.animation) &&
    moment === lookMoments()[part] &&
    value.image === here.image
  );
}

// Stores what is later in the file of another device. Returns whether anything changed.
function takeLook(contents) {
  const { app: name, version, parts } = JSON.parse(contents);
  if (name !== "mizu-look" || version > lookVersion) {
    throw new Error("Unknown look");
  }
  const later = Object.entries(parts).filter(
    ([part, sent]) =>
      (["app", "owner"].includes(part) || Object.hasOwn(concepts, part)) &&
      /^\d{15}-[0-9a-f]{8}$/.test(sent.moment) &&
      (sent.moment > (lookMoments()[part] ?? "") || missesAnimation(part, sent)),
  );
  // Checks all of them before storing the first.
  const received = later.map(([part, { moment, value }]) => [
    part,
    moment,
    receivedPart(part, value),
  ]);
  for (const [part, moment, value] of received) {
    localStorage.setItem(lookKey(part), value);
    storeMoments({ ...lookMoments(), [part]: moment });
    lookSent = false;
  }
  return received.length > 0;
}
