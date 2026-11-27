/* LIT English — Aprender */

const studentNameEl = document.getElementById("student-name");
const roleLabelEl = document.getElementById("role-label");
const toastEl = document.getElementById("toast");
const frontHintEl = document.getElementById("front-hint");
const frontInput = document.getElementById("flashcard-front");
const frontCounter = document.getElementById("front-counter");
const backInput = document.getElementById("flashcard-back");
const backCounter = document.getElementById("back-counter");
const descriptionInput = document.getElementById("flashcard-description");
const descriptionCounter = document.getElementById("description-counter");
const form = document.getElementById("flashcard-form");
const errorBox = document.getElementById("form-error");
const createBtn = document.getElementById("create-flashcard-btn");

const LANGUAGE_NAMES = {
  pt: "português", "pt-br": "português", portugues: "português", português: "português",
  en: "inglês", ingles: "inglês", inglês: "inglês",
  it: "italiano", italiano: "italiano",
  fr: "francês", frances: "francês", francês: "francês",
  zh: "mandarim", mandarim: "mandarim", chinese: "mandarim",
  es: "espanhol", espanhol: "espanhol",
  de: "alemão", alemao: "alemão", alemão: "alemão",
};

const TARGET_GREETING_EXAMPLES = {
  ingles: "Hello",
  italiano: "Ciao",
  frances: "Bonjour",
  espanhol: "Hola",
  alemão: "Hallo",
  mandarim: "你好",
};

function languageLabel(value, fallback) {
  const key = String(value || "").trim().toLowerCase();
  return LANGUAGE_NAMES[key] || fallback;
}

function getNativeLanguage(user) {
  return user?.native_language || "pt";
}

function getTargetLanguage(user) {
  return user?.target_language || "ingles";
}

function getTargetKey(user) {
  const raw = String(getTargetLanguage(user) || "ingles").trim().toLowerCase();
  return raw === "mandarim" || raw === "zh" || raw === "chinese" ? "mandarim"
    : raw === "italiano" || raw === "it" ? "italiano"
    : raw === "frances" || raw === "francês" || raw === "fr" ? "frances"
    : raw === "espanhol" || raw === "es" ? "espanhol"
    : raw === "alemão" || raw === "alemao" || raw === "de" ? "alemão"
    : "ingles";
}

function updateFrontHint(user) {
  const nativeLabel = languageLabel(getNativeLanguage(user), "português");
  const targetLabel = languageLabel(getTargetLanguage(user), "inglês");
  const targetKey = getTargetKey(user);
  const greeting = TARGET_GREETING_EXAMPLES[targetKey] || "Hello";

  const cap = (t) => t.charAt(0).toLocaleUpperCase("pt-BR") + t.slice(1);
  // Mantém o <br>: a primeira linha lista os idiomas, a segunda diz onde salva.
  frontHintEl.innerHTML = `${escapeHtml(cap(targetLabel))} ou ${escapeHtml(nativeLabel === "português" ? "PT" : cap(nativeLabel))}.<br>A palavra será salva em ${escapeHtml(targetLabel)}.`;
  frontInput.placeholder = `Ex: ${greeting} ou olá`;
}

let toastTimer = null;
function showToast(message) {
  toastEl.textContent = message;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.hidden = true; }, 2600);
}

function updateCounter(input, counter, max = 200) {
  if (!counter) return;
  counter.textContent = `${input.value.length}/${max}`;
}

frontInput.addEventListener("input", () => updateCounter(frontInput, frontCounter));
backInput.addEventListener("input", () => updateCounter(backInput, backCounter));
descriptionInput.addEventListener("input", () => updateCounter(descriptionInput, descriptionCounter, 300));

document.getElementById("logout-btn").addEventListener("click", () => {
  if (window.confirm("Deseja sair da sua conta?")) Auth.logout();
});

function bookmarkIcon(saved) {
  return saved
    ? `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6.2 3.5h11.6c.9 0 1.7.8 1.7 1.7v15.3c0 .5-.6.8-1 .5L12 17.4l-6.5 3.6c-.4.2-1-.1-1-.5V5.2c0-.9.8-1.7 1.7-1.7Z"/></svg>`
    : `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6.2 3.5h11.6c.9 0 1.7.8 1.7 1.7v15.3c0 .5-.6.8-1 .5L12 17.4l-6.5 3.6c-.4.2-1-.1-1-.5V5.2c0-.9.8-1.7 1.7-1.7Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>`;
}

// ---------------------------------------------------------------------------
// Abas "Vocabulário" / "Criar"
// ---------------------------------------------------------------------------
// "Vocabulário" por enquanto é só o template visual (ver aprender.html) --
// ainda não busca flashcards de verdade, só reaproveita o mesmo padrão de
// card já usado em Revisar. "Criar" é o formulário de criação direto (a tela
// de escolha/exemplos da versão anterior foi removida).
const vocabTabBtn = document.getElementById("learn-tab-vocab-btn");
const criarTabBtn = document.getElementById("learn-tab-criar-btn");
const vocabPanel = document.getElementById("learn-tab-vocab");
const criarPanel = document.getElementById("learn-tab-criar");
const FLAG_SVG = {
  ingles: `<svg viewBox="0 0 24 16" aria-hidden="true"><rect width="24" height="16" rx="2" fill="#fff"/><rect y="0.000" width="24" height="1.231" fill="#B22234"/><rect y="2.462" width="24" height="1.231" fill="#B22234"/><rect y="4.923" width="24" height="1.231" fill="#B22234"/><rect y="7.385" width="24" height="1.231" fill="#B22234"/><rect y="9.846" width="24" height="1.231" fill="#B22234"/><rect y="12.308" width="24" height="1.231" fill="#B22234"/><rect y="14.769" width="24" height="1.231" fill="#B22234"/><rect width="9.6" height="8.615" fill="#3C3B6E"/><circle cx="0.80" cy="0.86" r="0.36" fill="#fff"/><circle cx="2.40" cy="0.86" r="0.36" fill="#fff"/><circle cx="4.00" cy="0.86" r="0.36" fill="#fff"/><circle cx="5.60" cy="0.86" r="0.36" fill="#fff"/><circle cx="7.20" cy="0.86" r="0.36" fill="#fff"/><circle cx="8.80" cy="0.86" r="0.36" fill="#fff"/><circle cx="1.60" cy="1.72" r="0.36" fill="#fff"/><circle cx="3.20" cy="1.72" r="0.36" fill="#fff"/><circle cx="4.80" cy="1.72" r="0.36" fill="#fff"/><circle cx="6.40" cy="1.72" r="0.36" fill="#fff"/><circle cx="8.00" cy="1.72" r="0.36" fill="#fff"/><circle cx="0.80" cy="2.58" r="0.36" fill="#fff"/><circle cx="2.40" cy="2.58" r="0.36" fill="#fff"/><circle cx="4.00" cy="2.58" r="0.36" fill="#fff"/><circle cx="5.60" cy="2.58" r="0.36" fill="#fff"/><circle cx="7.20" cy="2.58" r="0.36" fill="#fff"/><circle cx="8.80" cy="2.58" r="0.36" fill="#fff"/><circle cx="1.60" cy="3.45" r="0.36" fill="#fff"/><circle cx="3.20" cy="3.45" r="0.36" fill="#fff"/><circle cx="4.80" cy="3.45" r="0.36" fill="#fff"/><circle cx="6.40" cy="3.45" r="0.36" fill="#fff"/><circle cx="8.00" cy="3.45" r="0.36" fill="#fff"/><circle cx="0.80" cy="4.31" r="0.36" fill="#fff"/><circle cx="2.40" cy="4.31" r="0.36" fill="#fff"/><circle cx="4.00" cy="4.31" r="0.36" fill="#fff"/><circle cx="5.60" cy="4.31" r="0.36" fill="#fff"/><circle cx="7.20" cy="4.31" r="0.36" fill="#fff"/><circle cx="8.80" cy="4.31" r="0.36" fill="#fff"/><circle cx="1.60" cy="5.17" r="0.36" fill="#fff"/><circle cx="3.20" cy="5.17" r="0.36" fill="#fff"/><circle cx="4.80" cy="5.17" r="0.36" fill="#fff"/><circle cx="6.40" cy="5.17" r="0.36" fill="#fff"/><circle cx="8.00" cy="5.17" r="0.36" fill="#fff"/><circle cx="0.80" cy="6.03" r="0.36" fill="#fff"/><circle cx="2.40" cy="6.03" r="0.36" fill="#fff"/><circle cx="4.00" cy="6.03" r="0.36" fill="#fff"/><circle cx="5.60" cy="6.03" r="0.36" fill="#fff"/><circle cx="7.20" cy="6.03" r="0.36" fill="#fff"/><circle cx="8.80" cy="6.03" r="0.36" fill="#fff"/><circle cx="1.60" cy="6.89" r="0.36" fill="#fff"/><circle cx="3.20" cy="6.89" r="0.36" fill="#fff"/><circle cx="4.80" cy="6.89" r="0.36" fill="#fff"/><circle cx="6.40" cy="6.89" r="0.36" fill="#fff"/><circle cx="8.00" cy="6.89" r="0.36" fill="#fff"/><circle cx="0.80" cy="7.75" r="0.36" fill="#fff"/><circle cx="2.40" cy="7.75" r="0.36" fill="#fff"/><circle cx="4.00" cy="7.75" r="0.36" fill="#fff"/><circle cx="5.60" cy="7.75" r="0.36" fill="#fff"/><circle cx="7.20" cy="7.75" r="0.36" fill="#fff"/><circle cx="8.80" cy="7.75" r="0.36" fill="#fff"/></svg>`,
  italiano: `<svg viewBox="0 0 24 16" aria-hidden="true"><rect width="24" height="16" rx="2" fill="#fff"/><rect x="0" width="8" height="16" fill="#009246"/><rect x="16" width="8" height="16" fill="#CE2B37"/></svg>`,
  frances: `<svg viewBox="0 0 24 16" aria-hidden="true"><rect width="24" height="16" rx="2" fill="#fff"/><rect width="8" height="16" fill="#0055A4"/><rect x="16" width="8" height="16" fill="#EF4135"/></svg>`,
  mandarim: `<svg viewBox="0 0 24 16" aria-hidden="true"><rect width="24" height="16" rx="2" fill="#DE2910"/><path d="M5 2.2l.8 2.3 2.4.1-1.9 1.4.7 2.3L5 7l-2 1.3.7-2.3L1.8 4.6l2.4-.1z" fill="#FFDE00"/></svg>`,
};

const learnCreateArea = document.querySelector(".main-learn-create");

function setLearnTab(tab) {
  const isVocab = tab === "vocab";
  vocabTabBtn.classList.toggle("active", isVocab);
  criarTabBtn.classList.toggle("active", !isVocab);
  vocabTabBtn.setAttribute("aria-selected", String(isVocab));
  criarTabBtn.setAttribute("aria-selected", String(!isVocab));
  vocabPanel.hidden = !isVocab;
  criarPanel.hidden = isVocab;
  learnCreateArea?.classList.toggle("tab-criar-active", !isVocab);

}

vocabTabBtn?.addEventListener("click", () => setLearnTab("vocab"));
criarTabBtn?.addEventListener("click", () => setLearnTab("criar"));

if (vocabTabBtn) vocabTabBtn.querySelector(".learn-tab-icon").innerHTML = Icons.bookOpen;
if (criarTabBtn) criarTabBtn.querySelector(".learn-tab-icon").innerHTML = Icons.edit;

const vocabListenBtn = document.getElementById("vocab-listen-btn");
const vocabMoreExamplesBtn = document.getElementById("vocab-more-examples-btn");
const vocabMoreExamplesLabel = document.getElementById("vocab-more-examples-label");
const vocabMoreExamplesBox = document.getElementById("vocab-more-examples");
const vocabMoreExamplesText = document.getElementById("vocab-more-examples-text");
const vocabSaveBtn = document.getElementById("vocab-save-btn");
const vocabSaveLabel = document.getElementById("vocab-save-label");
const vocabWordEl = document.getElementById("vocab-browse-word");
const vocabPinyinEl = document.getElementById("vocab-browse-pinyin");
const vocabTranslationEl = document.getElementById("vocab-browse-translation");
const vocabExampleEl = document.getElementById("vocab-browse-example");
const vocabOptionsEl = document.getElementById("vocab-browse-options");
const vocabCounterEl = document.getElementById("vocab-browse-counter");
const vocabFlagEl = document.getElementById("vocab-browse-flag");

if (vocabListenBtn) vocabListenBtn.querySelector(".vocab-browse-action-icon").innerHTML = `
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M4 10v4h4l5 4V6l-5 4H4Z" fill="currentColor" stroke="none"/>
    <path d="M16 9.5a4 4 0 0 1 0 5M18.5 7a7.5 7.5 0 0 1 0 10"/>
  </svg>`;
if (vocabMoreExamplesBtn) vocabMoreExamplesBtn.querySelector(".vocab-browse-action-icon").innerHTML = Icons.listCheck;
if (vocabSaveBtn) vocabSaveBtn.querySelector(".vocab-browse-action-icon").innerHTML = bookmarkIcon(false);

const vocabMoreExamplesIcon = document.getElementById("vocab-more-examples-icon");
if (vocabMoreExamplesIcon) vocabMoreExamplesIcon.innerHTML = Icons.infoCircle;

let vocabCards = [];
let vocabIndex = 0;
let vocabAudioCache = null;
let vocabAnswered = false;
let vocabStorageKey = "lit_vocab_active_card";
let vocabExamples = [];
let vocabMainSentences = [];
let vocabMainIdx = 0;
let vocabSavedExamples = new Set();
let vocabWordAudio = null;
let vocabPendingAutoplay = null;
const vocabWordAudioCache = new Map();

// Todas as frases distintas do card (a principal + os exemplos), na ordem.
function getSentencePool(card) {
  const raw = [card?.example_sentence, ...(Array.isArray(card?.example_sentences) ? card.example_sentences : [])];
  const seen = new Set();
  return raw
    .map(sentence => String(sentence || "").trim())
    .filter(sentence => {
      const key = sentence.toLowerCase();
      if (!sentence || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

// "Mais exemplos": as frases que NÃO estão sendo mostradas como principal.
function getDistinctExamples(card, mainSentence = "") {
  const main = String(mainSentence || "").trim().toLowerCase();
  return getSentencePool(card).filter(sentence => sentence.toLowerCase() !== main).slice(0, 3);
}

function sentenceSourceIndex(card, sentence) {
  const list = Array.isArray(card?.example_sentences) ? card.example_sentences : [];
  const idx = list.findIndex(item => String(item || "").trim() === sentence);
  if (idx >= 0) return idx;
  return sentence === String(card?.example_sentence || "").trim() ? 0 : -1;
}

function currentMainSentence() {
  return vocabMainSentences[vocabMainIdx] || "";
}

// Português: adjetivos aparecem nas duas formas ("bonito" -> "bonito/a").
function formatPtTranslation(text, partOfSpeech) {
  const t = String(text || "").trim();
  if (!t || String(partOfSpeech || "").toLowerCase() !== "adjective") return t;
  if (t.includes("/") || /\s/.test(t)) return t;
  if (/o$/i.test(t)) return `${t}/a`;
  if (/(or|ês|ol)$/i.test(t)) return `${t}/a`;
  return t;
}

async function playVocabWord(word) {
  const text = String(word || "").trim();
  if (!text || vocabPanel?.hidden) return;
  vocabPendingAutoplay = null;
  try {
    if (vocabWordAudio) { vocabWordAudio.pause(); vocabWordAudio = null; }
    let url = vocabWordAudioCache.get(text);
    if (!url) {
      const blob = await apiFetchBlob(`/tts/speak?text=${encodeURIComponent(text)}`);
      url = URL.createObjectURL(blob);
      vocabWordAudioCache.set(text, url);
    }
    if (vocabCards[vocabIndex]?.word !== text) return;
    const audio = new Audio(url);
    vocabWordAudio = audio;
    await audio.play();
  } catch (err) {
    if (err && err.name === "NotAllowedError") vocabPendingAutoplay = text;
  }
}

function flushPendingVocabAutoplay() {
  if (!vocabPendingAutoplay) return;
  const word = vocabPendingAutoplay;
  vocabPendingAutoplay = null;
  playVocabWord(word);
}
document.addEventListener("pointerdown", flushPendingVocabAutoplay);
document.addEventListener("keydown", flushPendingVocabAutoplay);

function setVocabFlag(language) {
  if (vocabFlagEl) vocabFlagEl.innerHTML = FLAG_SVG[getTargetKey({target_language: language})] || FLAG_SVG.ingles;
}

// Divide um trecho de texto em palavras. Retorna [{text, isWord}], onde os
// trechos que não são palavra (espaços, pontuação) vêm intactos.
const CJK_RE = /[㐀-鿿]/;
let cjkSegmenter = null;
function splitIntoTokens(text) {
  if (!text) return [];
  if (CJK_RE.test(text) && typeof Intl !== "undefined" && Intl.Segmenter) {
    cjkSegmenter = cjkSegmenter || new Intl.Segmenter("zh", { granularity: "word" });
    return Array.from(cjkSegmenter.segment(text), part => ({ text: part.segment, isWord: !!part.isWordLike }));
  }
  const tokens = [];
  const re = /[\p{L}\p{M}\p{N}]+(?:['’\-][\p{L}\p{M}\p{N}]+)*/gu;
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index > last) tokens.push({ text: text.slice(last, m.index), isWord: false });
    tokens.push({ text: m[0], isWord: true });
    last = m.index + m[0].length;
  }
  if (last < text.length) tokens.push({ text: text.slice(last), isWord: false });
  return tokens;
}

// Cada palavra (exceto a principal) vira clicável para mostrar a tradução.
function clickableWordsHtml(text) {
  return splitIntoTokens(text).map(tok =>
    tok.isWord
      ? `<span class="vocab-word" role="button" tabindex="0" data-word="${escapeHtml(tok.text)}">${escapeHtml(tok.text)}</span>`
      : escapeHtml(tok.text)
  ).join("");
}

// Destaca a palavra principal (em vermelho, NÃO clicável) e deixa todas as
// outras palavras da frase clicáveis.
function highlightVocabWord(sentence, word) {
  const text = String(sentence || "");
  const target = String(word || "").trim();
  if (!text) return "";
  if (!target) return clickableWordsHtml(text);

  const escapedTarget = target.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`(${escapedTarget})`, "gi");
  let result = "";
  let lastIndex = 0;

  for (const match of text.matchAll(pattern)) {
    result += clickableWordsHtml(text.slice(lastIndex, match.index));
    result += `<strong>${escapeHtml(match[0])}</strong>`;
    lastIndex = match.index + match[0].length;
  }

  result += clickableWordsHtml(text.slice(lastIndex));
  return result;
}

// ---- Destaque da tradução da palavra principal na frase traduzida ----------
function stripDiacriticsSameLength(str) {
  return Array.from(str).map(ch => {
    const base = ch.normalize("NFD").replace(/[̀-ͯ]/g, "");
    return base.length === ch.length ? base : ch;
  }).join("");
}

function translationCandidates(translation) {
  const raw = String(translation || "").toLowerCase().replace(/\([^)]*\)/g, " ");
  const out = [];
  // Vários sentidos: "banco, assento" / "banco ou assento" / "manga; luva"
  for (const sense of raw.split(/[,;]| ou /)) {
    const parts = sense.split("/").map(t => t.trim()).filter(Boolean);
    if (!parts.length) continue;
    const base = parts[0];
    out.push(base);
    for (const extra of parts.slice(1)) {
      if (extra.length <= 2) {
        // Flexão de gênero: "bonito/a" -> "bonita"
        if (/o$/.test(base)) out.push(base.slice(0, -1) + extra);
        else out.push(base + extra);
      } else {
        out.push(extra); // sentido alternativo: "cantar/entoar"
      }
    }
  }
  return [...new Set(out)]
    .map(t => t.replace(/^(?:o|a|os|as|um|uma|uns|umas|to)\s+/i, "").trim())
    .filter(t => t.length >= 2);
}

// Devolve o HTML da frase traduzida com a tradução da palavra principal em
// <strong> (vermelho). Se não achar a palavra na frase, só devolve o texto.
function highlightTranslatedSentence(translatedSentence, wordTranslation) {
  const text = String(translatedSentence || "");
  const hay = stripDiacriticsSameLength(text).toLowerCase();
  for (const cand of translationCandidates(wordTranslation)) {
    const needle = stripDiacriticsSameLength(cand).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const attempts = [new RegExp(`(?<![\\p{L}\\p{N}])(${needle})(?![\\p{L}\\p{N}])`, "u")];
    if (!/\s/.test(cand) && cand.length >= 5) {
      const stem = needle.slice(0, cand.length >= 6 ? -2 : -1);
      attempts.push(new RegExp(`(?<![\\p{L}\\p{N}])(${stem}[\\p{L}]*)`, "u"));
    }
    for (const re of attempts) {
      const m = re.exec(hay);
      if (m) {
        const start = m.index, end = m.index + m[0].length;
        return `${escapeHtml(text.slice(0, start))}<strong>${escapeHtml(text.slice(start, end))}</strong>${escapeHtml(text.slice(end))}`;
      }
    }
  }
  return escapeHtml(text);
}

// ---- Balão de tradução ao clicar numa palavra -----------------------------
const vocabWordTranslations = new Map();
let vocabWordTipEl = null;
let vocabWordTipOwner = null;

function closeVocabWordTip() {
  if (vocabWordTipEl) { vocabWordTipEl.remove(); vocabWordTipEl = null; }
  if (vocabWordTipOwner) { vocabWordTipOwner.classList.remove("is-open"); vocabWordTipOwner = null; }
}

function positionVocabWordTip() {
  if (!vocabWordTipEl || !vocabWordTipOwner) return;
  const r = vocabWordTipOwner.getBoundingClientRect();
  const tipW = vocabWordTipEl.offsetWidth;
  let left = r.left + r.width / 2 - tipW / 2;
  left = Math.max(8, Math.min(left, window.innerWidth - tipW - 8));
  vocabWordTipEl.style.left = `${left + window.scrollX}px`;
  vocabWordTipEl.style.top = `${r.top + window.scrollY - vocabWordTipEl.offsetHeight - 10}px`;
  const arrowX = Math.max(12, Math.min(r.left + r.width / 2 - left, tipW - 12));
  vocabWordTipEl.style.setProperty("--tip-arrow-x", `${arrowX}px`);
}

async function openVocabWordTip(wordEl) {
  if (vocabWordTipOwner === wordEl) { closeVocabWordTip(); return; }
  closeVocabWordTip();

  const word = wordEl.dataset.word || "";
  const holder = wordEl.closest(".vocab-sentence-original");
  const sentence = (holder?.textContent || "").trim();
  if (!word) return;

  vocabWordTipOwner = wordEl;
  wordEl.classList.add("is-open");
  const tip = document.createElement("div");
  tip.className = "vocab-word-tip";
  tip.setAttribute("role", "tooltip");
  tip.textContent = "…";
  document.body.appendChild(tip);
  vocabWordTipEl = tip;
  positionVocabWordTip();

  const key = `${word.toLowerCase()}|${sentence}`;
  try {
    let translated = vocabWordTranslations.get(key);
    if (!translated) {
      const result = await apiFetch("/conversation/translate-word", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ word, sentence, source_language: vocabCards[vocabIndex]?.language || "", native_language: "pt" }),
      });
      translated = String(result?.translated || "").trim();
      if (translated) vocabWordTranslations.set(key, translated);
    }
    if (vocabWordTipEl !== tip) return; // fechado/trocado enquanto carregava
    tip.textContent = translated || "Tradução indisponível.";
  } catch (err) {
    if (vocabWordTipEl !== tip) return;
    tip.textContent = "Tradução indisponível.";
  }
  positionVocabWordTip();
}

document.addEventListener("click", event => {
  const wordEl = event.target.closest(".vocab-word");
  if (wordEl) { openVocabWordTip(wordEl); return; }
  if (!event.target.closest(".vocab-word-tip")) closeVocabWordTip();
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape") { closeVocabWordTip(); return; }
  if ((event.key === "Enter" || event.key === " ") && event.target.classList?.contains("vocab-word")) {
    event.preventDefault();
    openVocabWordTip(event.target);
  }
});
window.addEventListener("resize", positionVocabWordTip);

function saveActiveVocabCard(card) {
  if (!card) return;
  try {
    localStorage.setItem(vocabStorageKey, JSON.stringify({
      word_id: card.word_id,
      card,
    }));
  } catch (_) {}
}

function getActiveVocabCard() {
  try {
    const raw = localStorage.getItem(vocabStorageKey);
    if (!raw) return null;
    const saved = JSON.parse(raw);
    return saved?.card || null;
  } catch (_) {
    return null;
  }
}

function clearActiveVocabCard() {
  try { localStorage.removeItem(vocabStorageKey); } catch (_) {}
}

const TRANSLATE_ARROW_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h14"/><path d="m14 4 4 4-4 4"/><path d="M20 16H6"/><path d="m10 12-4 4 4 4"/></svg>`;
const vocabTranslationCache = new Map();

function translateButtonHtml(key) {
  return `<button type="button" class="translate-arrow-btn" data-translate="${key}" aria-pressed="false" aria-label="Traduzir frase" title="Traduzir">${TRANSLATE_ARROW_ICON}</button>`;
}

// Traduz (para o português) a frase original; a dupla caracteres + pinyin
// é traduzida de uma vez porque o texto enviado é só a frase. Usa a tradução
// já salva no card (mandarim) e, quando não há, pede ao servidor.
async function getSentenceTranslation(sentence, stored) {
  if (stored) return stored;
  if (vocabTranslationCache.has(sentence)) return vocabTranslationCache.get(sentence);
  const result = await apiFetch("/conversation/translate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: sentence, native_language: "pt" }),
  });
  const translated = String(result?.translated || "").trim();
  if (!translated) throw new Error("Tradução indisponível.");
  vocabTranslationCache.set(sentence, translated);
  return translated;
}

document.addEventListener("click", async event => {
  const btn = event.target.closest(".translate-arrow-btn[data-translate]");
  if (!btn || btn.disabled) return;
  const card = vocabCards[vocabIndex];
  if (!card) return;
  const key = btn.dataset.translate;
  const holder = btn.closest(".vocab-sentence, .vocab-example-row");
  const outEl = holder?.querySelector(".vocab-sentence-translated");
  const origEl = holder?.querySelector(".vocab-sentence-original");
  if (!outEl || !origEl) return;

  // Segundo clique volta para a frase original.
  if (!outEl.hidden) {
    outEl.hidden = true;
    origEl.hidden = false;
    btn.classList.remove("is-active");
    btn.setAttribute("aria-pressed", "false");
    return;
  }

  let sentence, stored;
  if (key === "main") {
    sentence = currentMainSentence();
  } else {
    sentence = vocabExamples[Number(key)] || "";
  }
  if (!sentence) return;
  const srcIndex = sentenceSourceIndex(card, sentence);
  stored = srcIndex >= 0 ? card.example_translations?.[srcIndex] : "";

  btn.disabled = true;
  btn.classList.add("is-loading");
  try {
    const translatedSentence = await getSentenceTranslation(sentence, stored);
    outEl.innerHTML = await highlightWithSenses(translatedSentence, sentence, card);
    outEl.hidden = false;
    origEl.hidden = true;
    btn.classList.add("is-active");
    btn.setAttribute("aria-pressed", "true");
  } catch (err) {
    showToast(err.message || "Não foi possível traduzir a frase.");
  } finally {
    btn.disabled = false;
    btn.classList.remove("is-loading");
  }
});

// Uma palavra pode ter mais de um sentido. Primeiro tenta todos os sentidos
// conhecidos do card; se nenhum aparece na frase traduzida, pergunta qual o
// sentido da palavra NESTA frase e tenta de novo.
const vocabSenseCache = new Map();
function hasHighlight(html) { return html.includes("<strong>"); }

async function highlightWithSenses(translatedSentence, sentence, card) {
  let html = highlightTranslatedSentence(translatedSentence, card.translation);
  if (hasHighlight(html)) return html;

  const key = `${card.word}|${sentence}`;
  let contextual = vocabSenseCache.get(key);
  if (contextual === undefined) {
    try {
      const result = await apiFetch("/conversation/translate-word", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          word: card.word,
          sentence,
          source_language: card.language || "",
          native_language: "pt",
          contextual: true,
        }),
      });
      contextual = String(result?.translated || "").trim();
    } catch (_) {
      contextual = "";
    }
    vocabSenseCache.set(key, contextual);
  }
  if (contextual) html = highlightTranslatedSentence(translatedSentence, contextual);
  return html;
}

function isMandarinCardData(card) {
  return ["mandarim", "zh", "chinese"].includes(String(card?.language || "").trim().toLowerCase());
}

// Desenha a frase principal e a lista "Mais exemplos" (sem repetir a principal).
function renderSentences(card) {
  const isMandarin = isMandarinCardData(card);
  const pinyinHtml = (sentence) => {
    const idx = sentenceSourceIndex(card, sentence);
    const pinyin = isMandarin && idx >= 0 ? card.example_pinyin_sentences?.[idx] : "";
    return pinyin ? `<small class="vocab-example-pinyin">${escapeHtml(pinyin)}</small>` : "";
  };

  const main = currentMainSentence();
  // Ao clicar na seta, a frase (e o pinyin) é trocada pela tradução no mesmo
  // lugar; o segundo clique volta ao original. O botão "próxima" troca a frase.
  if (vocabExampleEl) {
    vocabExampleEl.innerHTML = main
      ? `<span class="vocab-sentence"><span class="vocab-sentence-spacer"></span><span class="vocab-sentence-text"><span class="vocab-sentence-original">${highlightVocabWord(main, card.word)}${pinyinHtml(main)}</span><span class="vocab-sentence-translated" hidden></span></span>${translateButtonHtml("main")}</span>`
      : "";
  }

  vocabSavedExamples = new Set();
  vocabAudioCache = null; // o áudio da frase muda junto com a frase
  vocabExamples = getDistinctExamples(card, main);
  if (vocabMoreExamplesText) vocabMoreExamplesText.innerHTML = vocabExamples.map((sentence, index) => `
    <div class="vocab-example-row">
      <p><span class="vocab-sentence-original">${highlightVocabWord(sentence, card.word)}${pinyinHtml(sentence)}</span><span class="vocab-sentence-translated" hidden></span></p>
      <div class="vocab-example-actions">
        ${translateButtonHtml(index)}
        <button type="button" class="vocab-example-save" data-index="${index}" aria-label="Salvar frase nos flashcards" title="Salvar nos flashcards">${bookmarkIcon(false)}</button>
      </div>
    </div>`).join("");
  if (vocabMoreExamplesBtn) vocabMoreExamplesBtn.hidden = vocabExamples.length === 0;
  if (!vocabExamples.length && vocabMoreExamplesBox) vocabMoreExamplesBox.hidden = true;
}

const vocabNextBtn = document.getElementById("vocab-next-sentence-btn");
if (vocabNextBtn) vocabNextBtn.querySelector(".vocab-browse-action-icon").innerHTML = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12h15"/><path d="m13 5 7 7-7 7"/></svg>`;

// "Próximo": pula para a próxima palavra sem responder (a palavra pulada
// volta numa fila futura, pois continua sem resposta no servidor).
vocabNextBtn?.addEventListener("click", async () => {
  if (!vocabCards[vocabIndex] || vocabAnswered || vocabNextBtn.disabled) return;
  vocabNextBtn.disabled = true;
  try {
    clearActiveVocabCard();
    await advanceVocabCard();
  } finally {
    vocabNextBtn.disabled = false;
  }
});

function renderVocabCard(card) {
  if (!card) {
    // Aprender é uma fila contínua: quando o lote atual acaba, buscamos
    // automaticamente o próximo lote em vez de mostrar uma tela de fim.
    if (vocabWordEl) vocabWordEl.textContent = "";
    if (vocabTranslationEl) vocabTranslationEl.textContent = "";
    if (vocabPinyinEl) { vocabPinyinEl.textContent = ""; vocabPinyinEl.hidden = true; }
    if (vocabExampleEl) vocabExampleEl.textContent = "";
    if (vocabOptionsEl) vocabOptionsEl.innerHTML = "";
    if (vocabCounterEl) vocabCounterEl.textContent = "";
    return;
  }

  closeVocabWordTip();
  vocabAnswered = false;
  vocabAudioCache = null;
  if (vocabWordEl) vocabWordEl.textContent = card.word;
  const cardLanguage = String(card.language || "").trim().toLowerCase();
  const isMandarinCard = ["mandarim", "zh", "chinese"].includes(cardLanguage);
  const isLatinTargetCard = [
    "ingles", "inglês", "en", "eng",
    "frances", "francês", "fr",
    "italiano", "it"
  ].includes(cardLanguage);
  const vocabCardEl = vocabWordEl?.closest(".vocab-browse-card");
  if (vocabCardEl) {
    vocabCardEl.classList.toggle("mandarin-layout", isMandarinCard);
    vocabCardEl.classList.toggle("latin-layout", isLatinTargetCard && !isMandarinCard);
  }
  if (vocabPinyinEl) { vocabPinyinEl.textContent = isMandarinCard ? (card.pinyin || "") : ""; vocabPinyinEl.hidden = !isMandarinCard || !card.pinyin; }
  if (vocabTranslationEl) {
    const translation = formatPtTranslation(card.translation, card.part_of_speech);
    vocabTranslationEl.textContent = translation ? translation.charAt(0).toLocaleUpperCase("pt-BR") + translation.slice(1) : "";
  }
  // A frase principal é sempre a mesma do card; as outras vão em "Mais exemplos".
  vocabMainSentences = getSentencePool(card).slice(0, 1);
  vocabMainIdx = 0;
  // Não há mais limite visual de 10 palavras por sessão.
  if (vocabCounterEl) vocabCounterEl.textContent = "";
  setVocabFlag(card.language);
  saveActiveVocabCard(card);

  if (vocabMoreExamplesBox) vocabMoreExamplesBox.hidden = true;
  if (vocabMoreExamplesLabel) vocabMoreExamplesLabel.textContent = "Mais exemplos";
  renderSentences(card);
  playVocabWord(card.word);

  if (vocabOptionsEl) vocabOptionsEl.innerHTML = (card.options || []).map(option =>
    `<button type="button" class="vocab-browse-option" data-answer="${escapeHtml(option)}">${escapeHtml(formatPtTranslation(option, card.part_of_speech))}</button>`
  ).join("");
}

async function advanceVocabCard() {
  vocabIndex += 1;
  if (vocabIndex < vocabCards.length) {
    renderVocabCard(vocabCards[vocabIndex]);
    return;
  }

  // Terminou o lote atual. Busca o próximo automaticamente, sem tela
  // "Você terminou!" e sem limite de 10 palavras.
  clearActiveVocabCard();
  await loadVocabLearn();
}

async function submitVocabAnswer(chosen, button) {
  const card = vocabCards[vocabIndex];
  if (!card || vocabAnswered) return;
  vocabAnswered = true;

  const buttons = Array.from(vocabOptionsEl?.querySelectorAll(".vocab-browse-option") || []);
  buttons.forEach(opt => { opt.disabled = true; });

  try {
    const result = await apiFetch(`/vocab-words/learn/${card.word_id}`, {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({selected_option: chosen}),
    });

    const correct = result.correct;
    SFX.play(correct ? "correct" : "wrong");
    button.classList.add(correct ? "is-correct" : "is-wrong");
    if (!correct) {
      const correctOpt = buttons.find(opt => (opt.dataset.answer || opt.textContent).trim().toLowerCase() === String(result.correct_answer).trim().toLowerCase());
      correctOpt?.classList.add("is-correct");
    }

    clearActiveVocabCard();
    setTimeout(advanceVocabCard, correct ? 450 : 1100);
  } catch (err) {
    vocabAnswered = false;
    buttons.forEach(opt => { opt.disabled = false; });
    showToast(err.message || "Não foi possível registrar a resposta.");
  }
}

vocabOptionsEl?.addEventListener("click", event => {
  const chosen = event.target.closest(".vocab-browse-option");
  if (!chosen || chosen.disabled) return;
  submitVocabAnswer(chosen.dataset.answer || chosen.textContent.trim(), chosen);
});

async function playVocabAudio() {
  if (!vocabListenBtn) return;
  // Só a frase original — sem o pinyin nem a tradução que aparecem no card.
  const text = currentMainSentence().trim();
  if (!text) return;
  vocabListenBtn.disabled = true;
  try {
    if (!vocabAudioCache) {
      const blob = await apiFetchBlob(`/tts/speak?text=${encodeURIComponent(text)}`);
      vocabAudioCache = URL.createObjectURL(blob);
    }
    const audio = new Audio(vocabAudioCache);
    audio.addEventListener("ended", () => { vocabListenBtn.disabled = false; });
    audio.addEventListener("error", () => { vocabListenBtn.disabled = false; });
    await audio.play();
  } catch (err) {
    showToast("Não foi possível reproduzir o áudio.");
  } finally {
    vocabListenBtn.disabled = false;
  }
}
vocabListenBtn?.addEventListener("click", playVocabAudio);

vocabMoreExamplesBtn?.addEventListener("click", () => {
  if (!vocabMoreExamplesBox) return;
  const hidden = vocabMoreExamplesBox.hidden;
  vocabMoreExamplesBox.hidden = !hidden;
  if (vocabMoreExamplesLabel) vocabMoreExamplesLabel.textContent = hidden ? "Ocultar exemplos" : "Mais exemplos";
});

vocabMoreExamplesText?.addEventListener("click", async event => {
  const btn = event.target.closest(".vocab-example-save");
  if (!btn || btn.disabled) return;
  const index = Number(btn.dataset.index);
  const sentence = vocabExamples[index];
  if (!sentence || vocabSavedExamples.has(index)) return;

  btn.disabled = true;
  try {
    await apiFetch("/flashcards/self-add", {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({
        front: sentence,
        back: "",
        description: "",
        source_is_target: true,
      }),
    });
    vocabSavedExamples.add(index);
    btn.innerHTML = bookmarkIcon(true);
    btn.classList.add("is-saved");
    btn.title = "Salvo nos flashcards";
    showToast("Flashcard salvo!");
  } catch (err) {
    btn.disabled = false;
    showToast(err.message || "Não foi possível salvar o flashcard.");
  }
});

vocabSaveBtn?.addEventListener("click", async () => {
  const front = currentMainSentence().trim();
  if (!front || vocabSaveBtn.disabled) return;

  vocabSaveBtn.disabled = true;
  if (vocabSaveLabel) vocabSaveLabel.textContent = "Salvando...";

  try {
    await apiFetch("/flashcards/self-add", {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({
        front,
        back: "",
        description: "",
        source_is_target: true,
      }),
    });
    showToast("Flashcard salvo!");
  } catch (err) {
    showToast(err.message || "Não foi possível salvar o flashcard.");
  } finally {
    vocabSaveBtn.disabled = false;
    if (vocabSaveLabel) vocabSaveLabel.textContent = "Salvar";
  }
});

async function loadVocabLearn() {
  try {
    const data = await apiFetch("/vocab-words/learn/next?category=palavras_essenciais");
    vocabCards = data.cards || [];

    const activeCard = getActiveVocabCard();
    if (activeCard?.word_id) {
      const serverIndex = vocabCards.findIndex(card => Number(card.word_id) === Number(activeCard.word_id));
      if (serverIndex >= 0) {
        vocabIndex = serverIndex;
        renderVocabCard(vocabCards[vocabIndex]);
        return;
      }

      // Se o backend já retirou a palavra da fila, ainda mantemos a palavra
      // congelada no navegador até que o aluno a responda.
      vocabCards = [activeCard, ...vocabCards.filter(card => Number(card.word_id) !== Number(activeCard.word_id))];
      vocabIndex = 0;
      renderVocabCard(activeCard);
      return;
    }

    vocabIndex = 0;
    if (!vocabCards.length) {
      // A fila é contínua. O backend tenta repor palavras automaticamente;
      // se não houver nenhuma disponível neste instante, tenta novamente
      // depois de um pequeno intervalo em vez de encerrar a atividade.
      if (vocabWordEl) vocabWordEl.textContent = "Carregando novas palavras...";
      if (vocabTranslationEl) vocabTranslationEl.textContent = "";
      if (vocabExampleEl) vocabExampleEl.textContent = "";
      if (vocabOptionsEl) vocabOptionsEl.innerHTML = "";
      if (vocabCounterEl) vocabCounterEl.textContent = "";
      setTimeout(() => {
        if (vocabPanel && !vocabPanel.hidden) loadVocabLearn();
      }, 1200);
      return;
    }
    renderVocabCard(vocabCards[0]);
  } catch (err) {
    if (vocabWordEl) vocabWordEl.textContent = "Não foi possível carregar";
    if (vocabExampleEl) vocabExampleEl.textContent = err.message || "Tente novamente.";
    if (vocabOptionsEl) vocabOptionsEl.innerHTML = "";
  }
}

setLearnTab("vocab");

let currentUser = null;

// ---------------------------------------------------------------------------
// Criação manual — comportamento original preservado
// ---------------------------------------------------------------------------
form.addEventListener("submit", async (event) => {
  event.preventDefault();
  errorBox.hidden = true;

  const front = frontInput.value.trim();
  const back = backInput.value.trim();
  const description = descriptionInput.value.trim();

  if (!front) {
    errorBox.textContent = "Digite uma palavra, frase ou expressão na frente do flashcard.";
    errorBox.hidden = false;
    frontInput.focus();
    return;
  }

  createBtn.disabled = true;
  createBtn.querySelector("span:last-child").textContent = "Criando...";

  try {
    await apiFetch("/flashcards/self-add", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ front, back, description }),
    });

    form.reset();
    updateCounter(frontInput, frontCounter);
    updateCounter(backInput, backCounter);
    updateCounter(descriptionInput, descriptionCounter, 300);
    showToast("Flashcard criado!");
    frontInput.focus();
  } catch (err) {
    errorBox.textContent = err.message || "Não foi possível criar o flashcard. Tente novamente.";
    errorBox.hidden = false;
  } finally {
    createBtn.disabled = false;
    createBtn.querySelector("span:last-child").textContent = "Criar Flashcard";
  }
});

async function init() {
  if (!Auth.isLoggedIn()) {
    window.location.href = Auth.loginRedirectUrl();
    return;
  }

  try {
    const user = await fetchCurrentUser();
    currentUser = user;
    vocabStorageKey = `lit_vocab_active_card_${user.id || "student"}`;

    studentNameEl.textContent = user.name;
    roleLabelEl.textContent = user.role === "professor" ? "PROFESSOR" : "ALUNO";

    if (user.role !== "aluno") {
      window.location.href = "professor.html";
      return;
    }

    const navExercicios = document.getElementById("nav-exercicios");
    if (navExercicios) {
      navExercicios.style.display = (user.role === "aluno" && user.access_type === "padrao" && user.is_approved === true) ? "" : "none";
    }

    if (!user.is_approved) {
      frontHintEl.textContent = "Sua conta ainda aguarda aprovação.";
      frontInput.disabled = true;
      backInput.disabled = true;
      descriptionInput.disabled = true;
      createBtn.disabled = true;
      return;
    }

    updateFrontHint(user);
    frontInput.focus();
    await loadVocabLearn();
  } catch (err) {
    // Só encerra a sessão quando o servidor confirma que o token é inválido.
    // Falhas de rede/servidor não devem expulsar o aluno da conta.
    if (err?.status === 401 || err?.status === 403) {
      Auth.clear();
      window.location.href = Auth.loginRedirectUrl();
      return;
    }

    console.error("Falha ao inicializar a página Learn:", err);
    if (vocabWordEl) vocabWordEl.textContent = "Não foi possível carregar";
    if (vocabExampleEl) vocabExampleEl.textContent = err?.message || "Verifique sua conexão e tente novamente.";
  }
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

init();
