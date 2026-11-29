import { deleteItem, getAll, putItem } from './db.js';
import { CORE_EN_RU, detectDirection, lookupCoreDictionary } from './dictionary-core.js';
import { launchConfetti, playAdd, playClick, playSuccess } from './fx.js';
import { escapeHtml, uid } from './utils.js';

const CATEGORIES = {
  general: { label: 'Общее', color: '#f472b6' },
  study: { label: 'Учёба', color: '#fbbf24' },
  it: { label: 'IT / Код', color: '#38bdf8' },
  workout: { label: 'Тренировки', color: '#34d399' },
  daily: { label: 'Разговорное', color: '#c084fc' }
};

const STARTER_WORDS = [
  { en: 'focus', ru: 'фокус, концентрация', category: 'study', note: 'stay focused on the task' },
  { en: 'progress', ru: 'прогресс', category: 'general', note: 'daily progress' },
  { en: 'consistency', ru: 'постоянство, регулярность', category: 'study', note: 'key to results' },
  { en: 'workout', ru: 'тренировка', category: 'workout', note: 'strength workout' },
  { en: 'recovery', ru: 'восстановление', category: 'workout', note: 'rest and recovery' },
  { en: 'deadline', ru: 'крайний срок', category: 'study', note: 'meet the deadline' },
  { en: 'approach', ru: 'подход', category: 'general', note: 'systematic approach' },
  { en: 'improve', ru: 'улучшать', category: 'general', note: 'improve every day' },
  { en: 'feature', ru: 'функция, особенность', category: 'it', note: 'new app feature' },
  { en: 'reliable', ru: 'надёжный', category: 'it', note: 'reliable solution' }
];

const onlineTranslationCache = new Map();

function cleanTranslationCandidate(text) {
  return String(text || '')
    .replace(/\s+/g, ' ')
    .replace(/\s+([.,!?;:])/g, '$1')
    .trim();
}

function scoreMatch(match, sourceLower) {
  const tr = cleanTranslationCandidate(match.translation);
  if (!tr || tr.toLowerCase() === sourceLower) return -1;
  const usage = Number(match['usage-count']) || 0;
  const quality = Number(match.quality) || 0;
  const matchRate = Number(match.match) || 0;
  const hasAbbrevDot = /\.$/.test(tr) && tr.length < 14 ? -15 : 0;
  const tooLongPenalty = tr.split(' ').length > 5 ? -10 : 0;
  return usage * 8 + quality * 0.4 + matchRate * 25 + hasAbbrevDot + tooLongPenalty;
}

async function fetchOnlineMostFrequent(text, direction, signal) {
  const clean = text.trim();
  if (!clean) return null;
  const cacheKey = `${direction}:${clean.toLowerCase()}`;
  if (onlineTranslationCache.has(cacheKey)) {
    return onlineTranslationCache.get(cacheKey);
  }

  const pair = direction === 'ru-en' ? 'ru|en' : 'en|ru';
  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(clean)}&langpair=${encodeURIComponent(pair)}`;

  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error('Translate request failed');
  const data = await res.json();

  const sourceLower = clean.toLowerCase();
  const rawMain = cleanTranslationCandidate(data?.responseData?.translatedText);
  const candidates = [];

  if (Array.isArray(data?.matches)) {
    const ranked = data.matches
      .map((m) => ({ text: cleanTranslationCandidate(m.translation), score: scoreMatch(m, sourceLower) }))
      .filter((m) => m.score >= 0 && m.text)
      .sort((a, b) => b.score - a.score);

    for (const item of ranked) {
      if (!candidates.some((c) => c.toLowerCase() === item.text.toLowerCase())) {
        candidates.push(item.text);
      }
    }
  }

  if (rawMain && rawMain.toLowerCase() !== sourceLower && !candidates.some((c) => c.toLowerCase() === rawMain.toLowerCase())) {
    candidates.unshift(rawMain);
  }

  if (!candidates.length) return null;

  const result = {
    direction,
    sourceText: clean,
    primary: candidates[0].replace(/\.$/, ''),
    alternatives: candidates.slice(1, 5).map((s) => s.replace(/\.$/, '')),
    source: 'online'
  };

  onlineTranslationCache.set(cacheKey, result);
  return result;
}

function speakEnglish(word) {
  const text = String(word || '').trim();
  if (!text || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'en-US';
    utter.rate = 0.95;
    window.speechSynthesis.speak(utter);
  } catch {
    // Ignore speech synthesis errors on unsupported environments
  }
}

function normalizeAnswer(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[.,!?;:"'()]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function isAnswerMatch(userInput, expectedRaw) {
  const guess = normalizeAnswer(userInput);
  if (!guess) return false;
  const variants = String(expectedRaw || '')
    .split(/[,;/]+/)
    .map((s) => normalizeAnswer(s))
    .filter(Boolean);
  return variants.includes(guess) || normalizeAnswer(expectedRaw) === guess;
}

function shuffleArray(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function createDictionaryModule({ showToast }) {
  const state = {
    words: [],
    search: '',
    filterStatus: 'all', // 'all' | 'learning' | 'learned'
    filterCategory: 'all',
    selectedCategory: 'general',
    draftSource: '',
    draftTarget: '',
    draftNote: '',
    draftDirection: 'en-ru',
    alternatives: [],
    lookupSource: '',
    lookupPending: false,

    // Word Trainer state
    trainerOpen: false,
    trainerMode: 'choice', // 'choice' | 'type'
    trainerDir: 'mixed',   // 'mixed' | 'ru-en' | 'en-ru'
    trainerCardDir: 'ru-en', // actual direction of active card
    trainerWordId: null,
    trainerChoices: [],
    trainerSelectedChoice: null,
    trainerTypedAnswer: '',
    trainerResult: null, // null | 'correct' | 'wrong'
    trainerCorrectCount: 0,
    trainerTotalCount: 0,
    trainerStreak: 0
  };

  let debounceTimer = null;
  let activeAbort = null;
  let containerRef = null;

  function findLocalSavedMatch(query, dir) {
    const q = query.trim().toLowerCase();
    if (!q) return null;
    const hit = state.words.find((w) => (dir === 'en-ru' ? w.en.toLowerCase() === q : w.ru.toLowerCase() === q));
    if (!hit) return null;
    return {
      direction: dir,
      sourceText: query,
      primary: dir === 'en-ru' ? hit.ru : hit.en,
      alternatives: [],
      source: 'saved'
    };
  }

  function applyTranslationResult(res, updateInput = true) {
    if (!res) return;
    state.draftTarget = res.primary;
    state.alternatives = res.alternatives || [];
    state.lookupSource = res.source;

    if (!containerRef) return;
    const targetInput = containerRef.querySelector('#dict-target-input');
    if (updateInput && targetInput && document.activeElement !== targetInput) {
      targetInput.value = res.primary;
    }
    updateTranslationHintsDOM();
  }

  function updateTranslationHintsDOM() {
    if (!containerRef) return;
    const dirBadge = containerRef.querySelector('#dict-dir-badge');
    if (dirBadge) {
      dirBadge.textContent = state.draftDirection === 'ru-en' ? 'RU → EN' : 'EN → RU';
    }

    const statusEl = containerRef.querySelector('#dict-lookup-status');
    if (statusEl) {
      if (state.lookupPending) {
        statusEl.textContent = 'Подбор самого частого перевода…';
      } else if (state.lookupSource === 'saved') {
        statusEl.textContent = 'Уже есть в вашем словаре';
      } else if (state.lookupSource === 'core') {
        statusEl.textContent = 'Частый словарь (оффлайн)';
      } else if (state.lookupSource === 'online') {
        statusEl.textContent = 'Автоперевод (наиболее частый вариант)';
      } else if (state.draftSource.trim() && !navigator.onLine) {
        statusEl.textContent = 'Оффлайн: введите перевод вручную';
      } else {
        statusEl.textContent = 'Введите слово на английском или русском';
      }
    }

    const altBox = containerRef.querySelector('#dict-alt-chips');
    if (altBox) {
      if (state.alternatives.length) {
        altBox.innerHTML = state.alternatives.map((alt) => `
          <button class="preset-chip dict-alt-chip" data-alt-pick="${escapeHtml(alt)}" type="button">${escapeHtml(alt)}</button>
        `).join('');
        altBox.querySelectorAll('[data-alt-pick]').forEach((btn) => {
          btn.addEventListener('click', () => {
            playClick();
            state.draftTarget = btn.dataset.altPick;
            const targetInput = containerRef.querySelector('#dict-target-input');
            if (targetInput) targetInput.value = state.draftTarget;
          });
        });
      } else {
        altBox.innerHTML = '';
      }
    }

    const speakBtn = containerRef.querySelector('#dict-draft-speak');
    if (speakBtn) {
      const enCandidate = state.draftDirection === 'en-ru' ? state.draftSource.trim() : state.draftTarget.trim();
      speakBtn.disabled = !enCandidate;
    }
  }

  function triggerAutoTranslate(rawText) {
    const clean = rawText.trim();
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    if (activeAbort) {
      activeAbort.abort();
      activeAbort = null;
    }

    if (!clean) {
      state.draftTarget = '';
      state.alternatives = [];
      state.lookupSource = '';
      state.lookupPending = false;
      const targetInput = containerRef?.querySelector('#dict-target-input');
      if (targetInput) targetInput.value = '';
      updateTranslationHintsDOM();
      return;
    }

    state.draftDirection = detectDirection(clean);

    const savedHit = findLocalSavedMatch(clean, state.draftDirection);
    if (savedHit) {
      state.lookupPending = false;
      applyTranslationResult(savedHit, true);
      return;
    }

    const coreHit = lookupCoreDictionary(clean);
    if (coreHit) {
      state.lookupPending = false;
      applyTranslationResult(coreHit, true);
      return;
    }

    if (!navigator.onLine) {
      state.lookupPending = false;
      state.lookupSource = '';
      state.alternatives = [];
      updateTranslationHintsDOM();
      return;
    }

    state.lookupPending = true;
    state.lookupSource = '';
    updateTranslationHintsDOM();

    debounceTimer = setTimeout(async () => {
      activeAbort = new AbortController();
      const querySnapshot = clean;
      const dirSnapshot = state.draftDirection;
      try {
        const onlineHit = await fetchOnlineMostFrequent(querySnapshot, dirSnapshot, activeAbort.signal);
        if (state.draftSource.trim() !== querySnapshot) return;
        state.lookupPending = false;
        if (onlineHit) {
          applyTranslationResult(onlineHit, true);
        } else {
          updateTranslationHintsDOM();
        }
      } catch (err) {
        if (err?.name === 'AbortError') return;
        state.lookupPending = false;
        updateTranslationHintsDOM();
      }
    }, 320);
  }

  function buildChoicesForWord(word, cardDir) {
    const correctAnswer = cardDir === 'ru-en' ? word.en : word.ru;
    const correctNorm = normalizeAnswer(correctAnswer);
    const distractors = [];

    const savedPool = shuffleArray(state.words.filter((w) => w.id !== word.id));
    for (const item of savedPool) {
      const val = cardDir === 'ru-en' ? item.en : item.ru;
      if (normalizeAnswer(val) !== correctNorm && !distractors.some((d) => normalizeAnswer(d) === normalizeAnswer(val))) {
        distractors.push(val);
      }
      if (distractors.length >= 3) break;
    }

    if (distractors.length < 3) {
      const corePool = shuffleArray(CORE_EN_RU);
      for (const [en, ru] of corePool) {
        const val = cardDir === 'ru-en' ? en : ru.split(',')[0].trim();
        if (normalizeAnswer(val) !== correctNorm && !distractors.some((d) => normalizeAnswer(d) === normalizeAnswer(val))) {
          distractors.push(val);
        }
        if (distractors.length >= 3) break;
      }
    }

    return shuffleArray([correctAnswer, ...distractors.slice(0, 3)]);
  }

  function pickNextTrainerWord() {
    const pool = state.words.filter((w) => !w.learned);
    const activePool = pool.length ? pool : state.words;
    if (!activePool.length) {
      state.trainerWordId = null;
      state.trainerChoices = [];
      state.trainerSelectedChoice = null;
      state.trainerTypedAnswer = '';
      state.trainerResult = null;
      return null;
    }

    const candidates = activePool.length > 1
      ? activePool.filter((w) => w.id !== state.trainerWordId)
      : activePool;
    const chosen = candidates[Math.floor(Math.random() * candidates.length)];

    const cardDir = state.trainerDir === 'mixed'
      ? (Math.random() < 0.5 ? 'ru-en' : 'en-ru')
      : state.trainerDir;

    state.trainerWordId = chosen.id;
    state.trainerCardDir = cardDir;
    state.trainerChoices = buildChoicesForWord(chosen, cardDir);
    state.trainerSelectedChoice = null;
    state.trainerTypedAnswer = '';
    state.trainerResult = null;
    return chosen;
  }

  function getFilteredWords() {
    const q = state.search.trim().toLowerCase();
    return state.words
      .filter((w) => {
        if (state.filterStatus === 'learning' && w.learned) return false;
        if (state.filterStatus === 'learned' && !w.learned) return false;
        if (state.filterCategory !== 'all' && w.category !== state.filterCategory) return false;
        if (q) {
          const hay = `${w.en} ${w.ru} ${w.note || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (Boolean(a.learned) !== Boolean(b.learned)) return a.learned ? 1 : -1;
        return (b.createdAt || '').localeCompare(a.createdAt || '');
      });
  }

  function renderTrainerCard() {
    if (!state.trainerOpen) return '';
    let word = state.words.find((w) => w.id === state.trainerWordId);
    if (!word) word = pickNextTrainerWord();

    if (!word) {
      return `
        <section class="card dict-trainer-card reveal-item">
          <div class="timer-panel-head">
            <h3>🧠 Тренировка слов</h3>
            <button class="btn btn-secondary btn-sm" id="btn-close-trainer" type="button">Закрыть</button>
          </div>
          <p class="settings-desc" style="margin:0;">Сначала добавь хотя бы 1 слово в словарь (или нажми «+ Добавить 10 частых слов» ниже).</p>
        </section>
      `;
    }

    const isRuToEn = state.trainerCardDir === 'ru-en';
    const promptWord = isRuToEn ? word.ru : word.en;
    const expectedAnswer = isRuToEn ? word.en : word.ru;
    const answered = state.trainerResult !== null;

    return `
      <section class="card dict-trainer-card reveal-item">
        <div class="timer-panel-head">
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
            <h3>🧠 Тренировка слов</h3>
            <span class="badge" style="background:var(--accent-soft);color:var(--accent);">
              Верно: ${state.trainerCorrectCount} / ${state.trainerTotalCount}${state.trainerStreak >= 2 ? ` · 🔥 ${state.trainerStreak}` : ''}
            </span>
          </div>
          <div class="event-actions">
            ${!isRuToEn
              ? `<button class="icon-btn" style="width:32px;height:32px;font-size:0.85rem;" data-speak-word="${escapeHtml(word.en)}" type="button" title="Озвучить">🔊</button>`
              : ''}
            <button class="btn btn-secondary btn-sm" id="btn-close-trainer" type="button">Закрыть</button>
          </div>
        </div>

        <div class="dict-trainer-controls">
          <div class="segmented-control" role="tablist" aria-label="Формат проверки">
            <button class="segmented-btn ${state.trainerMode === 'choice' ? 'active' : ''}" data-tr-mode="choice" type="button">🎯 Выбор</button>
            <button class="segmented-btn ${state.trainerMode === 'type' ? 'active' : ''}" data-tr-mode="type" type="button">⌨️ Вписать</button>
          </div>

          <div class="segmented-control" role="tablist" aria-label="Направление">
            <button class="segmented-btn ${state.trainerDir === 'mixed' ? 'active' : ''}" data-tr-dir="mixed" type="button">🔀 Микс</button>
            <button class="segmented-btn ${state.trainerDir === 'ru-en' ? 'active' : ''}" data-tr-dir="ru-en" type="button">RU → EN</button>
            <button class="segmented-btn ${state.trainerDir === 'en-ru' ? 'active' : ''}" data-tr-dir="en-ru" type="button">EN → RU</button>
          </div>
        </div>

        <div class="dict-flashcard">
          <span class="badge" style="background:rgba(255,255,255,0.06);color:var(--text-secondary);">
            ${isRuToEn ? 'Переведи на английский' : 'Переведи на русский'}
          </span>
          <div class="dict-flash-word">${escapeHtml(promptWord)}</div>
          ${word.note ? `<div class="dict-flash-note">${escapeHtml(word.note)}</div>` : ''}

          ${state.trainerMode === 'choice'
            ? `
              <div class="dict-flash-choices">
                ${state.trainerChoices.map((opt) => {
                  let cls = 'dict-choice-btn';
                  if (answered) {
                    if (normalizeAnswer(opt) === normalizeAnswer(expectedAnswer)) cls += ' is-correct';
                    else if (opt === state.trainerSelectedChoice) cls += ' is-wrong';
                  }
                  return `
                    <button
                      class="${cls}"
                      data-tr-choice="${escapeHtml(opt)}"
                      type="button"
                      ${answered ? 'disabled' : ''}
                    >${escapeHtml(opt)}</button>
                  `;
                }).join('')}
              </div>
            `
            : `
              <form id="dict-type-form" class="dict-type-form">
                <input
                  class="form-control"
                  id="dict-type-input"
                  type="text"
                  autocomplete="off"
                  placeholder="${isRuToEn ? 'Впиши слово на английском…' : 'Впиши перевод на русском…'}"
                  value="${escapeHtml(state.trainerTypedAnswer)}"
                  ${answered ? 'disabled' : ''}
                />
                ${!answered ? `<button class="btn btn-primary btn-sm" type="submit">Проверить</button>` : ''}
              </form>
            `
          }

          ${answered
            ? `
              <div class="dict-flash-feedback ${state.trainerResult === 'correct' ? 'is-correct' : 'is-wrong'}">
                ${state.trainerResult === 'correct'
                  ? `✅ Верно! <strong>${escapeHtml(word.en)}</strong> — ${escapeHtml(word.ru)}`
                  : `❌ Правильный ответ: <strong>${escapeHtml(expectedAnswer)}</strong>`}
                <button class="icon-btn" style="width:28px;height:28px;font-size:0.78rem;" data-speak-word="${escapeHtml(word.en)}" type="button" title="Озвучить">🔊</button>
              </div>
            `
            : ''}
        </div>

        <div class="dict-flash-actions">
          <button class="btn btn-secondary btn-sm" id="btn-trainer-next" type="button">${answered ? 'Следующее слово →' : '↻ Пропустить'}</button>
          ${!word.learned
            ? `<button class="btn btn-primary btn-sm" id="btn-trainer-learned" type="button">✓ Отметить выученным</button>`
            : ''}
        </div>
      </section>
    `;
  }

  async function render(container) {
    containerRef = container;
    state.words = await getAll('vocab');

    const totalCount = state.words.length;
    const learnedCount = state.words.filter((w) => w.learned).length;
    const learningCount = totalCount - learnedCount;
    const filtered = getFilteredWords();

    container.innerHTML = `
      <div class="hero-banner hero-banner--dict">
        <img class="hero-banner-img" src="./assets/hero-dictionary.jpg" alt="" />
        <div class="hero-banner-overlay"></div>
        <div class="hero-banner-content">
          <div>
            <div class="hero-kicker">04 / VOCABULARY</div>
            <h1 class="hero-title">Словарь</h1>
            <p class="hero-sub">Двусторонний автоперевод EN ↔ RU и карточки для тренировки слов</p>
          </div>
          <div class="hero-actions">
            <button class="btn ${state.trainerOpen ? 'btn-primary' : 'btn-secondary'} btn-sm" id="btn-toggle-trainer" type="button">
              ${state.trainerOpen ? '✕ Закрыть тренировку' : '🧠 Тренировать слова'}
            </button>
          </div>
        </div>
      </div>

      <div class="dict-stats-row">
        <div class="stat-card reveal-item">
          <div class="stat-label">Всего слов</div>
          <div class="stat-value">${totalCount}</div>
        </div>
        <div class="stat-card reveal-item">
          <div class="stat-label">Изучаю сейчас</div>
          <div class="stat-value" style="color:var(--accent);">${learningCount}</div>
        </div>
        <div class="stat-card reveal-item">
          <div class="stat-label">Выучено</div>
          <div class="stat-value" style="color:var(--success);">${learnedCount}</div>
        </div>
      </div>

      ${renderTrainerCard()}

      <section class="card dict-translator-card reveal-item">
        <div class="timer-panel-head">
          <h3>⚡ Автопереводчик и добавление слова</h3>
          <span class="badge" id="dict-dir-badge" style="background:var(--accent-soft);color:var(--accent);">
            ${state.draftDirection === 'ru-en' ? 'RU → EN' : 'EN → RU'}
          </span>
        </div>

        <form id="dict-add-form">
          <div class="form-row">
            <div class="form-group">
              <label class="form-label" for="dict-source-input">Слово (EN или RU)</label>
              <input
                class="form-control"
                id="dict-source-input"
                type="text"
                autocomplete="off"
                placeholder="Например: focus или внимание"
                value="${escapeHtml(state.draftSource)}"
              />
            </div>
            <div class="form-group">
              <label class="form-label" for="dict-target-input">Самый частый перевод</label>
              <div class="dict-target-wrap">
                <input
                  class="form-control"
                  id="dict-target-input"
                  type="text"
                  autocomplete="off"
                  placeholder="Автоматически появится здесь"
                  value="${escapeHtml(state.draftTarget)}"
                />
                <button class="icon-btn" id="dict-draft-speak" type="button" title="Озвучить английское слово" aria-label="Озвучить">🔊</button>
              </div>
            </div>
          </div>

          <div class="dict-hints-row">
            <span class="dict-lookup-status" id="dict-lookup-status">Введите слово на английском или русском</span>
            <div class="preset-chips" id="dict-alt-chips"></div>
          </div>

          <div class="form-row" style="align-items:end;margin-top:12px;">
            <div class="form-group" style="margin-bottom:0;">
              <label class="form-label" for="dict-note-input">Пример / ассоциация (необязательно)</label>
              <input
                class="form-control"
                id="dict-note-input"
                type="text"
                placeholder="Например: stay focused on goals"
                value="${escapeHtml(state.draftNote)}"
              />
            </div>
            <div class="dict-save-row">
              <select class="form-control" id="dict-cat-select" aria-label="Тема">
                ${Object.entries(CATEGORIES).map(([k, v]) => `
                  <option value="${k}" ${state.selectedCategory === k ? 'selected' : ''}>${escapeHtml(v.label)}</option>
                `).join('')}
              </select>
              <button class="btn btn-primary" type="submit">+ В словарь</button>
            </div>
          </div>
        </form>
      </section>

      <div class="task-filters" style="margin-top:18px;">
        <div class="segmented-control" role="tablist" aria-label="Статус слов">
          <button class="segmented-btn ${state.filterStatus === 'all' ? 'active' : ''}" data-dict-status="all" type="button">Все</button>
          <button class="segmented-btn ${state.filterStatus === 'learning' ? 'active' : ''}" data-dict-status="learning" type="button">Учу</button>
          <button class="segmented-btn ${state.filterStatus === 'learned' ? 'active' : ''}" data-dict-status="learned" type="button">Выучено</button>
        </div>

        <input
          class="form-control dict-search-input"
          id="dict-search"
          type="search"
          placeholder="🔍 Поиск по слову или переводу..."
          value="${escapeHtml(state.search)}"
        />
      </div>

      <div class="preset-chips" style="margin-bottom:14px;">
        <button class="preset-chip ${state.filterCategory === 'all' ? 'active' : ''}" data-dict-cat="all" type="button">Все темы</button>
        ${Object.entries(CATEGORIES).map(([k, v]) => `
          <button class="preset-chip ${state.filterCategory === k ? 'active' : ''}" data-dict-cat="${k}" type="button">
            ${escapeHtml(v.label)}
          </button>
        `).join('')}
      </div>

      <div class="dict-word-list">
        ${filtered.length
          ? filtered.map((w) => {
            const cat = CATEGORIES[w.category] || CATEGORIES.general;
            return `
              <article class="card dict-word-card ${w.learned ? 'learned' : ''} reveal-item">
                <div class="dict-word-main">
                  <button
                    class="custom-checkbox ${w.learned ? 'checked' : ''}"
                    data-toggle-word="${escapeHtml(w.id)}"
                    type="button"
                    aria-label="Отметить выученным"
                  >${w.learned ? '✓' : ''}</button>

                  <div class="dict-word-texts">
                    <div class="dict-word-line">
                      <span class="dict-en">${escapeHtml(w.en)}</span>
                      <span class="dict-arrow">→</span>
                      <span class="dict-ru">${escapeHtml(w.ru)}</span>
                      <span class="badge" style="background:rgba(255,255,255,0.06);color:${cat.color};">${escapeHtml(cat.label)}</span>
                    </div>
                    ${w.note ? `<div class="dict-word-note">${escapeHtml(w.note)}</div>` : ''}
                  </div>
                </div>

                <div class="event-actions">
                  <button class="icon-btn" style="width:32px;height:32px;font-size:0.84rem;" data-speak-word="${escapeHtml(w.en)}" type="button" title="Озвучить">🔊</button>
                  <button class="icon-btn" style="width:32px;height:32px;font-size:0.84rem;" data-del-word="${escapeHtml(w.id)}" type="button" title="Удалить" aria-label="Удалить">🗑️</button>
                </div>
              </article>
            `;
          }).join('')
          : `
            <div class="empty-state">
              <span class="empty-state-icon">📖</span>
              <p style="margin:0 0 12px;">
                ${totalCount === 0
                  ? 'Словарь пока пуст — введи слово выше или добавь стартовый набор.'
                  : 'По этому фильтру слова не найдены.'}
              </p>
              ${totalCount === 0
                ? `<button class="btn btn-secondary btn-sm" id="btn-seed-vocab" type="button">+ Добавить 10 частых слов</button>`
                : ''}
            </div>
          `
        }
      </div>
    `;

    bindEvents(container);
    updateTranslationHintsDOM();

    if (state.trainerOpen && state.trainerMode === 'type' && state.trainerResult === null) {
      container.querySelector('#dict-type-input')?.focus();
    }
  }

  function bindEvents(container) {
    const sourceInput = container.querySelector('#dict-source-input');
    const targetInput = container.querySelector('#dict-target-input');
    const noteInput = container.querySelector('#dict-note-input');
    const catSelect = container.querySelector('#dict-cat-select');

    sourceInput?.addEventListener('input', () => {
      state.draftSource = sourceInput.value;
      triggerAutoTranslate(state.draftSource);
    });

    targetInput?.addEventListener('input', () => {
      state.draftTarget = targetInput.value;
    });

    noteInput?.addEventListener('input', () => {
      state.draftNote = noteInput.value;
    });

    catSelect?.addEventListener('change', () => {
      state.selectedCategory = catSelect.value;
    });

    container.querySelector('#dict-draft-speak')?.addEventListener('click', () => {
      const enText = state.draftDirection === 'en-ru'
        ? (sourceInput?.value || '').trim()
        : (targetInput?.value || '').trim();
      if (enText) speakEnglish(enText);
    });

    container.querySelector('#dict-add-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const src = (sourceInput?.value || '').trim();
      const tgt = (targetInput?.value || '').trim();
      if (!src || !tgt) {
        showToast('Заполни слово и перевод', 'error');
        return;
      }

      const dir = detectDirection(src);
      const en = dir === 'en-ru' ? src : tgt;
      const ru = dir === 'en-ru' ? tgt : src;

      const existing = state.words.find((w) => w.en.toLowerCase() === en.toLowerCase());
      const item = {
        id: existing ? existing.id : uid(),
        en,
        ru,
        category: state.selectedCategory || 'general',
        note: (noteInput?.value || '').trim(),
        learned: existing ? existing.learned : false,
        createdAt: existing ? existing.createdAt : new Date().toISOString()
      };

      await putItem('vocab', item);
      playAdd();
      showToast(existing ? `Слово «${en}» обновлено` : `Добавлено: ${en} — ${ru}`, 'success');

      state.draftSource = '';
      state.draftTarget = '';
      state.draftNote = '';
      state.alternatives = [];
      state.lookupSource = '';
      state.lookupPending = false;
      await render(container);
      container.querySelector('#dict-source-input')?.focus();
    });

    // Trainer controls
    container.querySelector('#btn-toggle-trainer')?.addEventListener('click', () => {
      playClick();
      state.trainerOpen = !state.trainerOpen;
      if (state.trainerOpen) pickNextTrainerWord();
      render(container);
    });

    container.querySelector('#btn-close-trainer')?.addEventListener('click', () => {
      playClick();
      state.trainerOpen = false;
      render(container);
    });

    container.querySelectorAll('[data-tr-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        playClick();
        state.trainerMode = btn.dataset.trMode;
        state.trainerResult = null;
        state.trainerSelectedChoice = null;
        state.trainerTypedAnswer = '';
        render(container);
      });
    });

    container.querySelectorAll('[data-tr-dir]').forEach((btn) => {
      btn.addEventListener('click', () => {
        playClick();
        state.trainerDir = btn.dataset.trDir;
        pickNextTrainerWord();
        render(container);
      });
    });

    container.querySelectorAll('[data-tr-choice]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (state.trainerResult !== null) return;
        const word = state.words.find((w) => w.id === state.trainerWordId);
        if (!word) return;
        const picked = btn.dataset.trChoice;
        const expected = state.trainerCardDir === 'ru-en' ? word.en : word.ru;
        const isCorrect = normalizeAnswer(picked) === normalizeAnswer(expected);

        state.trainerSelectedChoice = picked;
        state.trainerResult = isCorrect ? 'correct' : 'wrong';
        state.trainerTotalCount += 1;
        if (isCorrect) {
          state.trainerCorrectCount += 1;
          state.trainerStreak += 1;
          playSuccess();
        } else {
          state.trainerStreak = 0;
          playClick();
        }
        render(container);
      });
    });

    container.querySelector('#dict-type-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      if (state.trainerResult !== null) return;
      const word = state.words.find((w) => w.id === state.trainerWordId);
      if (!word) return;
      const inputVal = container.querySelector('#dict-type-input')?.value || '';
      if (!inputVal.trim()) return;

      const expected = state.trainerCardDir === 'ru-en' ? word.en : word.ru;
      const isCorrect = isAnswerMatch(inputVal, expected);

      state.trainerTypedAnswer = inputVal;
      state.trainerResult = isCorrect ? 'correct' : 'wrong';
      state.trainerTotalCount += 1;
      if (isCorrect) {
        state.trainerCorrectCount += 1;
        state.trainerStreak += 1;
        playSuccess();
      } else {
        state.trainerStreak = 0;
        playClick();
      }
      render(container);
    });

    container.querySelector('#btn-trainer-next')?.addEventListener('click', () => {
      playClick();
      pickNextTrainerWord();
      render(container);
    });

    container.querySelector('#btn-trainer-learned')?.addEventListener('click', async () => {
      const word = state.words.find((w) => w.id === state.trainerWordId);
      if (word) {
        word.learned = true;
        await putItem('vocab', word);
        playSuccess();
        showToast(`«${word.en}» отмечено выученным`, 'success');
      }
      pickNextTrainerWord();
      render(container);
    });

    container.querySelectorAll('[data-dict-status]').forEach((btn) => {
      btn.addEventListener('click', () => {
        playClick();
        state.filterStatus = btn.dataset.dictStatus;
        render(container);
      });
    });

    container.querySelectorAll('[data-dict-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        playClick();
        state.filterCategory = btn.dataset.dictCat;
        render(container);
      });
    });

    container.querySelector('#dict-search')?.addEventListener('input', (e) => {
      state.search = e.target.value;
      const cursor = e.target.selectionStart;
      render(container).then(() => {
        const nextSearch = container.querySelector('#dict-search');
        if (nextSearch) {
          nextSearch.focus();
          if (cursor !== null) nextSearch.setSelectionRange(cursor, cursor);
        }
      });
    });

    container.querySelectorAll('[data-speak-word]').forEach((btn) => {
      btn.addEventListener('click', () => {
        speakEnglish(btn.dataset.speakWord);
      });
    });

    container.querySelectorAll('[data-toggle-word]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const word = state.words.find((w) => w.id === btn.dataset.toggleWord);
        if (!word) return;
        word.learned = !word.learned;
        await putItem('vocab', word);
        if (word.learned) {
          playSuccess();
          if (state.words.filter((w) => w.learned).length % 5 === 0) launchConfetti();
        } else {
          playClick();
        }
        render(container);
      });
    });

    container.querySelectorAll('[data-del-word]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        playClick();
        await deleteItem('vocab', btn.dataset.delWord);
        showToast('Слово удалено');
        render(container);
      });
    });

    container.querySelector('#btn-seed-vocab')?.addEventListener('click', async () => {
      const now = Date.now();
      for (let i = 0; i < STARTER_WORDS.length; i += 1) {
        const w = STARTER_WORDS[i];
        await putItem('vocab', {
          id: uid(),
          en: w.en,
          ru: w.ru,
          category: w.category,
          note: w.note,
          learned: false,
          createdAt: new Date(now - i * 1000).toISOString()
        });
      }
      playAdd();
      showToast('Добавлено 10 стартовых слов', 'success');
      render(container);
    });
  }

  return { render };
}
