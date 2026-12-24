// The interface is written in Portuguese and every other language maps those sentences.
const languages = {
  pt: { name: "Português", locale: "pt-BR" },
  en: { name: "English", locale: "en-US" },
  es: { name: "Español", locale: "es-ES" },
  fr: { name: "Français", locale: "fr-FR" },
  de: { name: "Deutsch", locale: "de-DE" },
  it: { name: "Italiano", locale: "it-IT" },
  ru: { name: "Русский", locale: "ru-RU" },
  ja: { name: "日本語", locale: "ja-JP" },
  zh: { name: "简体中文", locale: "zh-CN" },
};
const translations = {};

function systemLanguage() {
  const codes = navigator.languages.map((tag) => tag.slice(0, 2).toLowerCase());
  return codes.find((code) => Object.hasOwn(languages, code)) || "en";
}

function savedLanguage() {
  try {
    const stored = localStorage.getItem("mizu.language");
    return Object.hasOwn(languages, stored) ? stored : "system";
  } catch {
    return "system";
  }
}

let languageChoice = savedLanguage();

function language() {
  return languageChoice === "system" ? systemLanguage() : languageChoice;
}

// Names in braces are replaced by the given values, which may change places between languages.
function t(text, values = {}) {
  const translated = translations[language()]?.[text] ?? text;
  return translated.replace(/\{(\w+)\}/g, (match, name) => values[name] ?? match);
}

function applyLanguage() {
  document.documentElement.lang = languages[language()].locale;
  document.querySelector(".skip").textContent = t("Ir para o conteúdo");
  nameWindowControls();
  document.querySelector("#toast button").textContent = t("Desfazer");
}
