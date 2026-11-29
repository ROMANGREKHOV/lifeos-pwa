import {
  exportAllData,
  getSetting,
  importAllData,
  initDB,
  resetAllData,
  seedInitialDataIfEmpty,
  setSetting
} from './db.js';
import { isSoundEnabled, playClick, setSoundEnabled } from './fx.js';
import { createNutritionModule } from './nutrition.js';
import { initQuickBar } from './quickbar.js';
import { createScheduleModule } from './schedule.js';
import { createTimerModule } from './timer.js';
import { createTodoModule } from './todo.js';
import { toISODate } from './utils.js';

const TAB_TITLES = {
  schedule: 'Расписание',
  nutrition: 'Питание и БЖУ',
  todo: 'Задачи и цели',
  timer: 'Таймер',
  settings: 'Настройки'
};

let activeTab = 'schedule';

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

// Dark-only navy studio theme
function enforceDarkTheme() {
  document.documentElement.setAttribute('data-theme', 'dark');
  const metaTheme = document.getElementById('meta-theme-color');
  if (metaTheme) metaTheme.setAttribute('content', '#060407');
}

// Modules
const scheduleModule = createScheduleModule({ openModal, closeModal, showToast });
const nutritionModule = createNutritionModule({ openModal, closeModal, showToast });
const todoModule = createTodoModule({ openModal, closeModal, showToast });
const timerModule = createTimerModule({ showToast });

async function renderSettings() {
  const container = document.getElementById('view-settings');
  const [calorieGoal, proteinGoal, fatGoal, carbsGoal] = await Promise.all([
    getSetting('calorieGoal', 2100),
    getSetting('proteinGoal', 130),
    getSetting('fatGoal', 70),
    getSetting('carbsGoal', 230)
  ]);

  const soundOn = isSoundEnabled();

  container.innerHTML = `
    <div class="page-header">
      <div class="page-title-group">
        <h1>Настройки и резервные копии</h1>
        <p class="page-subtitle">Звуковые эффекты, дневные нормы БЖУ и перенос данных в JSON</p>
      </div>
    </div>

    <div class="settings-grid">
      <section class="card settings-card reveal-item">
        <h3>Резервное копирование (JSON)</h3>
        <p class="settings-desc">Все данные хранятся локально в IndexedDB. Экспортируйте JSON для переноса между Windows, macOS и iPhone.</p>
        <div class="backup-actions">
          <button class="btn btn-primary" id="btn-export-json" type="button">⬇️ Экспорт в JSON</button>
          <button class="btn btn-secondary" id="btn-import-json" type="button">⬆️ Импорт из JSON</button>
          <input type="file" id="import-file-input" accept=".json,application/json" hidden />
        </div>
      </section>

      <section class="card settings-card reveal-item">
        <h3>Звук и микро-эффекты</h3>
        <p class="settings-desc">Мягкие синтезированные звуки клика и выполнения задач (Web Audio API).</p>
        <div class="segmented-control">
          <button class="segmented-btn ${soundOn ? 'active' : ''}" id="set-sound-on" type="button">🔊 Включены</button>
          <button class="segmented-btn ${!soundOn ? 'active' : ''}" id="set-sound-off" type="button">🔇 Без звука</button>
        </div>
      </section>

      <section class="card settings-card reveal-item">
        <h3>Дневные цели питания</h3>
        <p class="settings-desc">Используются для шкалы прогресса в трекере рациона.</p>
        <form id="goals-form">
          <div class="form-row">
            <div class="form-group">
              <label class="form-label" for="goal-cal">Калории (ккал)</label>
              <input class="form-control" id="goal-cal" type="number" min="800" required value="${calorieGoal}" />
            </div>
            <div class="form-group">
              <label class="form-label" for="goal-p">Белки (г)</label>
              <input class="form-control" id="goal-p" type="number" min="10" required value="${proteinGoal}" />
            </div>
          </div>
          <div class="form-row">
            <div class="form-group">
              <label class="form-label" for="goal-f">Жиры (г)</label>
              <input class="form-control" id="goal-f" type="number" min="10" required value="${fatGoal}" />
            </div>
            <div class="form-group">
              <label class="form-label" for="goal-c">Углеводы (г)</label>
              <input class="form-control" id="goal-c" type="number" min="10" required value="${carbsGoal}" />
            </div>
          </div>
          <button class="btn btn-primary btn-sm" type="submit">Сохранить цели</button>
        </form>
      </section>

      <section class="card settings-card reveal-item">
        <h3>Сброс данных</h3>
        <p class="settings-desc">Очистить локальную базу IndexedDB на этом устройстве.</p>
        <button class="btn btn-danger" id="btn-reset-all" type="button">🗑️ Очистить все данные</button>
      </section>
    </div>
  `;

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

  container.querySelector('#goals-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    await Promise.all([
      setSetting('calorieGoal', Number(document.getElementById('goal-cal').value) || 2100),
      setSetting('proteinGoal', Number(document.getElementById('goal-p').value) || 130),
      setSetting('fatGoal', Number(document.getElementById('goal-f').value) || 70),
      setSetting('carbsGoal', Number(document.getElementById('goal-c').value) || 230)
    ]);
    showToast('Цели питания сохранены', 'success');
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
      enforceDarkTheme();
      const soundPref = await getSetting('soundEnabled', true);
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
    if (!confirm('Удалить все события, записи питания и задачи? Это действие нельзя отменить.')) return;
    await resetAllData();
    await setSetting('seeded', true);
    await setSetting('theme', 'dark');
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
  else if (tab === 'nutrition') await nutritionModule.render(targetView);
  else if (tab === 'todo') await todoModule.render(targetView);
  else if (tab === 'timer') await timerModule.render(targetView);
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

  enforceDarkTheme();
  const soundPref = await getSetting('soundEnabled', true);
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
