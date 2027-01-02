// The Markdown of a day, drawn with the type and colors of the app. It covers what people write in
// notes: titles, lists, boxes, quotes, code, links and emphasis. Anything else stays as text.
const inlineMark =
  /\[\[#(\^[\da-z]{1,8})\|([^\]]*)\]\]|`([^`]+)`|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|https?:\/\/[^\s<>"]+|\*\*(.+?)\*\*|~~(.+?)~~|([*_])([^\s*_](?:[^*_]*[^\s*_])?)\8/g;

// An address opens like the ones below the text of a day, so it follows the same rules.
function markdownLink(url, label) {
  return memoLinks(url).includes(url)
    ? `<button type="button" class="text-link" data-action="link-${escapeText(url)}"
        title="${escapeText(url)}">${escapeText(label)}</button>`
    : escapeText(label);
}

function inlineMarkdown(text) {
  let html = "";
  let end = 0;
  for (const match of text.matchAll(inlineMark)) {
    const [whole, mentioned, name, code, label, url, strong, struck, sign, emphasis] = match;
    const near = (text[match.index - 1] ?? " ") + (text[match.index + whole.length] ?? " ");
    let drawn;
    if (mentioned) {
      drawn = mentionMark(mentioned, name);
    } else if (code) {
      drawn = `<code>${escapeText(code)}</code>`;
    } else if (label) {
      drawn = markdownLink(url, label);
    } else if (strong) {
      drawn = `<strong>${inlineMarkdown(strong)}</strong>`;
    } else if (struck) {
      drawn = `<del>${inlineMarkdown(struck)}</del>`;
    } else if (sign) {
      // Inside a word or a sum, like snake_case and 2*3*4, the signs are only text.
      drawn = /\w/.test(near) ? escapeText(whole) : `<em>${escapeText(emphasis)}</em>`;
    } else {
      const [address = whole] = memoLinks(whole);
      drawn = markdownLink(address, address) + escapeText(whole.slice(address.length));
    }
    html += escapeText(text.slice(end, match.index)) + drawn;
    end = match.index + whole.length;
  }
  return html + escapeText(text.slice(end));
}

// The habits and tasks of the note carry a code, which here becomes their symbol.
function markdownItem(indent, sign, box, text) {
  const [, words, code] = text.match(/^(.*?)(?: (\^[\da-z]{1,8}))?$/);
  const item = code && [...habits, ...tasks].find((item) => itemCode(item) === code);
  const contents = item
    ? `<span style="--symbol-color:${symbolColor(item)}">${activityIcon(item)}</span>
      <span>${inlineMarkdown(words)}</span>`
    : `<span>${inlineMarkdown(text)}</span>`;
  const done = /x/i.test(box ?? "");
  const mark = box
    ? `<i class="box" role="img" aria-label="${done ? t("Feita") : t("A fazer")}">${done ? icon("check", 14) : ""}</i>`
    : `<i>${/\d/.test(sign) ? sign : "•"}</i>`;
  const depth = Math.min(4, Math.floor(indent.replaceAll("\t", "  ").length / 2));
  return `<li class="${done ? "done" : ""}" style="--depth:${depth}">${mark}${contents}</li>`;
}

function markdown(source) {
  const blocks = [];
  let open = { kind: "", lines: [] };
  const wrap = {
    text: (lines) => `<p>${lines.join("<br>")}</p>`,
    quote: (lines) => `<blockquote>${lines.join("<br>")}</blockquote>`,
    list: (lines) => `<ul>${lines.join("")}</ul>`,
    code: (lines) => `<pre>${lines.join("\n")}</pre>`,
  };
  const close = () => {
    if (open.kind) {
      blocks.push(wrap[open.kind](open.lines));
    }
    open = { kind: "", lines: [] };
  };
  const add = (kind, line) => {
    if (open.kind !== kind) {
      close();
      open.kind = kind;
    }
    open.lines.push(line);
  };
  for (const line of source.split("\n")) {
    const title = line.match(/^(#{1,6}) +(.+)$/);
    const item = line.match(/^(\s*)([-*+]|\d+[.)]) (?:\[([ xX])\] )?(.+)$/);
    const quote = line.match(/^> ?(.*)$/);
    if (/^```/.test(line)) {
      const closing = open.kind === "code";
      close();
      open.kind = closing ? "" : "code";
    } else if (open.kind === "code") {
      open.lines.push(escapeText(line));
    } else if (!line.trim()) {
      close();
    } else if (title) {
      close();
      // The title of the day is the only one above them.
      const level = Math.min(6, title[1].length + 1);
      blocks.push(`<h${level}>${inlineMarkdown(title[2])}</h${level}>`);
    } else if (/^ {0,3}([-*_])( *\1){2,} *$/.test(line)) {
      close();
      blocks.push("<hr>");
    } else if (item) {
      add("list", markdownItem(...item.slice(1)));
    } else if (quote) {
      add("quote", inlineMarkdown(quote[1]));
    } else {
      add("text", inlineMarkdown(line));
    }
  }
  close();
  return blocks.join("");
}

// Only the words of a text, in one line.
function plainText(source) {
  const page = document.createElement("template");
  page.innerHTML = markdown(source).replace(/<br>|<\/(?:i|p|li|h\d|blockquote|pre)>/g, " $&");
  return page.content.textContent.replace(/\s+/g, " ").trim();
}
