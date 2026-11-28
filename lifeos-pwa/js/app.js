import {
  exportAllData,
  getSetting,
  importAllData,
  initDB,
  resetAllData,
  seedInitialDataIfEmpty,
  setSetting
} from './db.js';
import { createNutritionModule } from './nutrition.js';
import { createScheduleModule } from './schedule.js';
import { createTodoModule } from './todo.js';
import { toISODate } from './utils.js';

const TAB_TITLES = {
  schedule: 'Расписание',
  nutrition: 'Питание и БЖУ',
  todo: 'Задачи и цели',
  settings: 'Настройки'
};

let activeTab = 'schedule';
let currentTheme = 'dark';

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

// Theme management
function applyTheme(theme) {
  currentTheme = theme === 'light' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', currentTheme);

  const metaTheme = document.getElementById('meta-theme-color');
  if (metaTheme) {
    metaTheme.setAttribute('content', currentTheme === 'dark' ? '#0b0f19' : '#f3f6fb');
  }

  const icon = currentTheme === 'dark' ? '🌙' : '☀️';
  const label = currentTheme === 'dark' ? 'Тёмная тема' : 'Светлая тема';

  document.querySelectorAll('.theme-icon').forEach((el) => { el.textContent = icon; });
  const textEl = document.querySelector('.theme-text');
  if (textEl) textEl.textContent = label;
}

async function toggleTheme() {
  const next = currentTheme === 'dark' ? 'light' : 'dark';
  applyTheme(next);
  await setSetting('theme', next);
  if (activeTab === 'settings') renderSettings();
}

// Modules
const scheduleModule = createScheduleModule({ openModal, closeModal, showToast });
const nutritionModule = createNutritionModule({ openModal, closeModal, showToast });
const todoModule = createTodoModule({ openModal, closeModal, showToast });

async function renderSettings() {
  const container = document.getElementById('view-settings');
  const [calorieGoal, proteinGoal, fatGoal, carbsGoal] = await Promise.all([
    getSetting('calorieGoal', 2100),
    getSetting('proteinGoal', 130),
    getSetting('fatGoal', 70),
    getSetting('carbsGoal', 230)
  ]);

  container.innerHTML = `
    <div class="page-header">
      <div class="page-title-group">
        <h1>Настройки и резервные копии</h1>
        <p class="page-subtitle">Оформление, дневные нормы БЖУ и перенос данных в JSON</p>
      </div>
    </div>

    <div class="settings-grid">
      <section class="card settings-card">
        <h3>Оформление</h3>
        <p class="settings-desc">Выберите удобную тему для работы днём и ночью.</p>
        <div class="segmented-control">
          <button class="segmented-btn ${currentTheme === 'dark' ? 'active' : ''}" id="set-theme-dark" type="button">🌙 Тёмная</button>
          <button class="segmented-btn ${currentTheme === 'light' ? 'active' : ''}" id="set-theme-light" type="button">☀️ Светлая</button>
        </div>
      </section>

      <section class="card settings-card">
        <h3>Резервное копирование (JSON)</h3>
        <p class="settings-desc">Все данные хранятся локально в IndexedDB. Экспортируйте JSON для переноса между Windows, macOS и iPhone.</p>
        <div class="backup-actions">
          <button class="btn btn-primary" id="btn-export-json" type="button">⬇️ Экспорт в JSON</button>
          <button class="btn btn-secondary" id="btn-import-json" type="button">⬆️ Импорт из JSON</button>
          <input type="file" id="import-file-input" accept=".json,application/json" hidden />
        </div>
      </section>

      <section class="card settings-card">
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

      <section class="card settings-card">
        <h3>Сброс данных</h3>
        <p class="settings-desc">Очистить локальную базу IndexedDB на этом устройстве.</p>
        <button class="btn btn-danger" id="btn-reset-all" type="button">🗑️ Очистить все данные</button>
      </section>
    </div>
  `;

  container.querySelector('#set-theme-dark').addEventListener('click', async () => {
    applyTheme('dark');
    await setSetting('theme', 'dark');
    renderSettings();
  });

  container.querySelector('#set-theme-light').addEventListener('click', async () => {
    applyTheme('light');
    await setSetting('theme', 'light');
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
      const savedTheme = await getSetting('theme', currentTheme);
      applyTheme(savedTheme);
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
    await setSetting('theme', currentTheme);
    showToast('Локальная база очищена');
    renderSettings();
  });
}

async function switchTab(tab) {
  if (!TAB_TITLES[tab]) return;
  activeTab = tab;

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

  const savedTheme = await getSetting('theme', 'dark');
  applyTheme(savedTheme);

  document.querySelectorAll('[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  document.getElementById('sidebar-theme-toggle')?.addEventListener('click', toggleTheme);
  document.getElementById('mobile-theme-toggle')?.addEventListener('click', toggleTheme);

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
