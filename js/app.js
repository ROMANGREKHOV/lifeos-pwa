import {
  exportAllData,
  getSetting,
  importAllData,
  initDB,
  resetAllData,
  seedInitialDataIfEmpty,
  setSetting
} from './db.js';
import { createDictionaryModule } from './dictionary.js';
import { isSoundEnabled, playClick, setSoundEnabled } from './fx.js';
import { initQuickBar } from './quickbar.js';
import { createScheduleModule } from './schedule.js';
import { createTimerModule } from './timer.js';
import { createTodoModule } from './todo.js';
import { toISODate } from './utils.js';

const TAB_TITLES = {
  schedule: 'Расписание',
  todo: 'Задачи и цели',
  timer: 'Таймер',
  dictionary: 'Словарь',
  settings: 'Настройки'
};

const ACCENT_THEMES = {
  pink: { label: 'Розовая', subtitle: 'SAKURA NOIR', dot: '#f472b6', bg: '#060407' },
  blue: { label: 'Синяя', subtitle: 'MIDNIGHT COBALT', dot: '#60a5fa', bg: '#04060c' },
  green: { label: 'Зелёная', subtitle: 'EMERALD NOIR', dot: '#34d399', bg: '#040907' },
  red: { label: 'Красная', subtitle: 'CRIMSON NOIR', dot: '#f87171', bg: '#090405' }
};

let activeTab = 'schedule';
let currentAccentTheme = 'pink';

// Modal helpers
const modalBackdrop = document.getElementById('modal-backdrop');
const modalTitle = document.getElementById('modal-title');
const modalBody = document.getElementById('modal-body');

function openModal(title, html) {
  modalTitle.textContent = title;
  modalBody.innerHTML = html;
  modalBackdrop.classList.add('open');
  modalBackdrop.setAttribute('aria-hidden', 'false');
}

function closeModal() {
  modalBackdrop.classList.remove('open');
  modalBackdrop.setAttribute('aria-hidden', 'true');
  modalBody.innerHTML = '';
}

document.getElementById('modal-close-btn').addEventListener('click', closeModal);
modalBackdrop.addEventListener('click', (e) => {
  if (e.target === modalBackdrop) closeModal();
});

// Toast notifications
function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(8px)';
    setTimeout(() => toast.remove(), 220);
  }, 2600);
}

// Dark-only theme with selectable accent color
function applyDarkAccentTheme(accentKey = 'pink') {
  const safeKey = ACCENT_THEMES[accentKey] ? accentKey : 'pink';
  const cfg = ACCENT_THEMES[safeKey];
  currentAccentTheme = safeKey;

  document.documentElement.setAttribute('data-theme', 'dark');
  document.documentElement.setAttribute('data-accent', safeKey);
  try {
    localStorage.setItem('lifeos-accent-theme', safeKey);
  } catch {}

  const metaTheme = document.getElementById('meta-theme-color');
  if (metaTheme) metaTheme.setAttribute('content', cfg.bg);

  const brandSub = document.querySelector('.brand-sub');
  if (brandSub) brandSub.textContent = cfg.subtitle;
}

// Modules
const scheduleModule = createScheduleModule({ openModal, closeModal, showToast });
const todoModule = createTodoModule({ openModal, closeModal, showToast });
const timerModule = createTimerModule({ showToast });
const dictionaryModule = createDictionaryModule({ showToast });

async function renderSettings() {
  const container = document.getElementById('view-settings');
  const savedAccent = await getSetting('accentTheme', currentAccentTheme);
  applyDarkAccentTheme(savedAccent);

  const soundOn = isSoundEnabled();

  container.innerHTML = `
    <div class="hero-banner">
      <img class="hero-banner-img" src="./assets/hero-settings.jpg" alt="" />
      <div class="hero-banner-overlay"></div>
      <div class="hero-banner-content">
        <div>
          <div class="hero-kicker">05 / SYSTEM</div>
          <h1 class="hero-title">Настройки</h1>
          <p class="hero-sub">Тёмные цветовые темы, звуковые эффекты и перенос данных в JSON</p>
        </div>
      </div>
    </div>

    <div class="settings-grid">
      <section class="card settings-card reveal-item">
        <h3>Цветовая тема (тёмная)</h3>
        <p class="settings-desc">Выбери акцентный цвет интерфейса — фон всегда остаётся глубоким тёмным.</p>
        <div class="theme-palette-grid">
          ${Object.entries(ACCENT_THEMES).map(([key, item]) => `
            <button
              class="theme-swatch-btn ${currentAccentTheme === key ? 'active' : ''}"
              data-accent-choice="${key}"
              type="button"
            >
              <span class="theme-swatch-dot" style="background:${item.dot};box-shadow:0 0 12px ${item.dot};"></span>
              <span class="theme-swatch-label">${item.label}</span>
            </button>
          `).join('')}
        </div>
      </section>

      <section class="card settings-card reveal-item">
        <h3>Звук и микро-эффекты</h3>
        <p class="settings-desc">Мягкие синтезированные звуки клика, таймера и выполнения задач (Web Audio API).</p>
        <div class="segmented-control">
          <button class="segmented-btn ${soundOn ? 'active' : ''}" id="set-sound-on" type="button">🔊 Включены</button>
          <button class="segmented-btn ${!soundOn ? 'active' : ''}" id="set-sound-off" type="button">🔇 Без звука</button>
        </div>
      </section>

      <section class="card settings-card reveal-item">
        <h3>Резервное копирование (JSON)</h3>
        <p class="settings-desc">Все данные (расписание, задачи, таймер и словарь) хранятся локально в IndexedDB. Экспортируйте JSON для переноса между устройствами.</p>
        <div class="backup-actions">
          <button class="btn btn-primary" id="btn-export-json" type="button">⬇️ Экспорт в JSON</button>
          <button class="btn btn-secondary" id="btn-import-json" type="button">⬆️ Импорт из JSON</button>
          <input type="file" id="import-file-input" accept=".json,application/json" hidden />
        </div>
      </section>

      <section class="card settings-card reveal-item">
        <h3>Сброс данных</h3>
        <p class="settings-desc">Очистить локальную базу IndexedDB на этом устройстве.</p>
        <button class="btn btn-danger" id="btn-reset-all" type="button">🗑️ Очистить все данные</button>
      </section>
    </div>
  `;

  container.querySelectorAll('[data-accent-choice]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const nextAccent = btn.dataset.accentChoice;
      applyDarkAccentTheme(nextAccent);
      playClick();
      await setSetting('accentTheme', nextAccent);
      showToast(`Тема «${ACCENT_THEMES[nextAccent]?.label || nextAccent}» включена`, 'success');
      renderSettings();
    });
  });

  container.querySelector('#set-sound-on').addEventListener('click', async () => {
    setSoundEnabled(true);
    playClick();
    await setSetting('soundEnabled', true);
    renderSettings();
  });

  container.querySelector('#set-sound-off').addEventListener('click', async () => {
    setSoundEnabled(false);
    await setSetting('soundEnabled', false);
    renderSettings();
  });

  container.querySelector('#btn-export-json').addEventListener('click', async () => {
    const payload = await exportAllData();
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lifeos-backup-${toISODate()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('Резервная копия экспортирована', 'success');
  });

  const fileInput = container.querySelector('#import-file-input');
  container.querySelector('#btn-import-json').addEventListener('click', () => fileInput.click());

  fileInput.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      await importAllData(parsed);
      const [accentPref, soundPref] = await Promise.all([
        getSetting('accentTheme', 'pink'),
        getSetting('soundEnabled', true)
      ]);
      applyDarkAccentTheme(accentPref);
      setSoundEnabled(soundPref);
      showToast('Данные успешно импортированы!', 'success');
      renderSettings();
    } catch (err) {
      showToast(err.message || 'Ошибка чтения JSON', 'error');
    } finally {
      fileInput.value = '';
    }
  });

  container.querySelector('#btn-reset-all').addEventListener('click', async () => {
    if (!confirm('Удалить все события, задачи и словарь? Это действие нельзя отменить.')) return;
    await resetAllData();
    await setSetting('seeded', true);
    await setSetting('theme', 'dark');
    await setSetting('accentTheme', currentAccentTheme);
    showToast('Локальная база очищена');
    renderSettings();
  });
}

async function switchTab(tab) {
  if (!TAB_TITLES[tab]) return;
  activeTab = tab;
  if (tab !== 'timer') {
    document.body.classList.remove('timer-zen-active');
  }

  document.querySelectorAll('[data-tab]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tab);
  });

  document.querySelectorAll('.view').forEach((view) => {
    view.classList.toggle('active', view.id === `view-${tab}`);
  });

  const mobileTitle = document.getElementById('mobile-page-title');
  if (mobileTitle) mobileTitle.textContent = TAB_TITLES[tab];

  const targetView = document.getElementById(`view-${tab}`);
  if (tab === 'schedule') await scheduleModule.render(targetView);
  else if (tab === 'todo') await todoModule.render(targetView);
  else if (tab === 'timer') await timerModule.render(targetView);
  else if (tab === 'dictionary') await dictionaryModule.render(targetView);
  else if (tab === 'settings') await renderSettings();
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./service-worker.js').catch((err) => {
      console.warn('Service Worker registration failed:', err);
    });
  });
}

function updateOnlineBadge() {
  const badge = document.getElementById('offline-status');
  if (!badge) return;
  const label = badge.querySelector('.status-label');
  if (label) {
    label.textContent = navigator.onLine ? 'Локально · Оффлайн готов' : 'Оффлайн-режим';
  }
}

async function bootstrap() {
  await initDB();
  await seedInitialDataIfEmpty();

  const [accentPref, soundPref] = await Promise.all([
    getSetting('accentTheme', 'pink'),
    getSetting('soundEnabled', true)
  ]);
  applyDarkAccentTheme(accentPref);
  setSoundEnabled(soundPref);

  const quickBar = initQuickBar({
    showToast,
    onCreated: async (kind) => {
      if (kind === 'event') await switchTab('schedule');
      else if (kind === 'task') await switchTab('todo');
    }
  });

  document.getElementById('sidebar-quick-btn')?.addEventListener('click', () => quickBar?.open());
  document.getElementById('mobile-quick-btn')?.addEventListener('click', () => quickBar?.open());

  document.querySelectorAll('[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      playClick();
      switchTab(btn.dataset.tab);
    });
  });

  window.addEventListener('online', updateOnlineBadge);
  window.addEventListener('offline', updateOnlineBadge);
  updateOnlineBadge();

  registerServiceWorker();
  await switchTab('schedule');
}

bootstrap().catch((err) => {
  console.error(err);
  showToast('Ошибка инициализации базы данных', 'error');
});
