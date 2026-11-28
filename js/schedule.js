import { deleteItem, getAll, putItem } from './db.js';
import {
  addDays,
  escapeHtml,
  formatDateRu,
  formatShortDayRu,
  formatWeekRangeRu,
  getWeekStart,
  occursOnDate,
  toISODate,
  uid
} from './utils.js';

const CATEGORIES = {
  work: { label: 'Работа', color: '#6366f1' },
  personal: { label: 'Личное', color: '#10b981' },
  health: { label: 'Здоровье', color: '#0ea5e9' },
  study: { label: 'Учёба', color: '#f59e0b' }
};

const REPEATS = {
  none: 'Без повтора',
  daily: 'Ежедневно',
  weekly: 'Еженедельно',
  monthly: 'Ежемесячно'
};

export function createScheduleModule({ openModal, closeModal, showToast }) {
  const state = {
    viewMode: 'day', // 'day' | 'week'
    selectedDate: toISODate(),
    events: []
  };

  async function render(container) {
    state.events = await getAll('events');
    const today = toISODate();
    const weekStart = getWeekStart(state.selectedDate);

    const dateLabel = state.viewMode === 'day'
      ? formatDateRu(state.selectedDate)
      : formatWeekRangeRu(weekStart);

    container.innerHTML = `
      <div class="hero-banner">
        <img class="hero-banner-img" src="./assets/hero-schedule.jpg" alt="" />
        <div class="hero-banner-overlay"></div>
        <div class="hero-banner-content">
          <div>
            <div class="hero-kicker">01 / TIMELINE</div>
            <h1 class="hero-title">Расписание</h1>
            <p class="hero-sub">События, категории и повторяющиеся планы</p>
          </div>
          <div class="hero-actions">
            <div class="segmented-control" role="tablist" aria-label="Режим просмотра">
              <button class="segmented-btn ${state.viewMode === 'day' ? 'active' : ''}" data-mode="day" type="button">День</button>
              <button class="segmented-btn ${state.viewMode === 'week' ? 'active' : ''}" data-mode="week" type="button">Неделя</button>
            </div>
            <button class="btn btn-primary" id="btn-add-event" type="button">+ Событие</button>
          </div>
        </div>
      </div>

      <div class="date-nav-bar">
        <div class="date-nav-controls">
          <button class="icon-btn" id="sched-prev" type="button" aria-label="Назад">◀</button>
          <span class="current-date-label">${escapeHtml(dateLabel)}</span>
          <button class="icon-btn" id="sched-next" type="button" aria-label="Вперёд">▶</button>
        </div>
        <button class="btn btn-secondary btn-sm" id="sched-today" type="button">Сегодня</button>
      </div>

      <div id="schedule-content">
        ${state.viewMode === 'day' ? renderDayView(state.selectedDate) : renderWeekView(weekStart, today)}
      </div>
    `;

    bindEvents(container);
  }

  function getEventsForDate(dateStr) {
    return state.events
      .filter((ev) => occursOnDate(ev, dateStr))
      .sort((a, b) => (a.time || '').localeCompare(b.time || ''));
  }

  function renderDayView(dateStr) {
    const list = getEventsForDate(dateStr);
    if (!list.length) {
      return `
        <div class="empty-state">
          <span class="empty-state-icon">📅</span>
          <p>На этот день событий пока нет.</p>
          <button class="btn btn-secondary btn-sm" id="btn-empty-add-event" type="button">Добавить первое событие</button>
        </div>
      `;
    }

    return `
      <div class="schedule-list">
        ${list.map((ev) => {
          const cat = CATEGORIES[ev.category] || CATEGORIES.work;
          const repeatText = ev.repeat && ev.repeat !== 'none' ? `🔁 ${REPEATS[ev.repeat]}` : '';
          return `
            <article class="event-card reveal-item" data-cat="${escapeHtml(ev.category || 'work')}">
              <div class="event-main">
                <div class="event-time-box">${escapeHtml(ev.time || 'Весь день')}</div>
                <div class="event-info">
                  <div class="event-title">${escapeHtml(ev.title)}</div>
                  <div class="event-meta">
                    <span class="badge" style="background:${cat.color}22;color:${cat.color}">${escapeHtml(cat.label)}</span>
                    ${repeatText ? `<span>${escapeHtml(repeatText)}</span>` : ''}
                  </div>
                </div>
              </div>
              <div class="event-actions">
                <button class="icon-btn" data-edit-event="${escapeHtml(ev.id)}" type="button" aria-label="Редактировать">✏️</button>
                <button class="icon-btn" data-del-event="${escapeHtml(ev.id)}" type="button" aria-label="Удалить">🗑️</button>
              </div>
            </article>
          `;
        }).join('')}
      </div>
    `;
  }

  function renderWeekView(weekStart, today) {
    const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
    return `
      <div class="week-grid">
        ${days.map((dateStr) => {
          const dayEvents = getEventsForDate(dateStr);
          const dayNum = Number(dateStr.split('-')[2]);
          const isToday = dateStr === today;
          return `
            <div class="week-day-col reveal-item ${isToday ? 'is-today' : ''}">
              <div class="week-day-header">
                <span>${escapeHtml(formatShortDayRu(dateStr))}</span>
                <span class="week-day-num">${dayNum}</span>
              </div>
              ${dayEvents.length
                ? dayEvents.map((ev) => `
                    <div class="week-mini-event" data-cat="${escapeHtml(ev.category || 'work')}" data-edit-event="${escapeHtml(ev.id)}">
                      <div class="week-mini-time">${escapeHtml(ev.time || '—')}</div>
                      <div class="week-mini-title">${escapeHtml(ev.title)}</div>
                    </div>
                  `).join('')
                : '<span style="font-size:0.78rem;color:var(--text-muted);margin-top:4px;">Свободно</span>'
              }
            </div>
          `;
        }).join('')}
      </div>
    `;
  }

  function openEventModal(existing = null) {
    const isEdit = Boolean(existing);
    const ev = existing || {
      id: uid(),
      title: '',
      date: state.selectedDate,
      time: '09:00',
      category: 'work',
      repeat: 'none'
    };

    const formHtml = `
      <form id="event-form">
        <div class="form-group">
          <label class="form-label" for="ev-title">Название события</label>
          <input class="form-control" id="ev-title" type="text" required placeholder="Например: Встреча или тренировка" value="${escapeHtml(ev.title)}" />
        </div>
        <div class="form-row">
          <div class="form-group">
            <label class="form-label" for="ev-date">Дата</label>
            <input class="form-control" id="ev-date" type="date" required value="${escapeHtml(ev.date)}" />
          </div>
          <div class="form-group">
            <label class="form-label" for="ev-time">Время</label>
            <input class="form-control" id="ev-time" type="time" value="${escapeHtml(ev.time || '')}" />
          </div>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label class="form-label" for="ev-cat">Категория</label>
            <select class="form-control" id="ev-cat">
              ${Object.entries(CATEGORIES).map(([k, v]) => `
                <option value="${k}" ${ev.category === k ? 'selected' : ''}>${escapeHtml(v.label)}</option>
              `).join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label" for="ev-repeat">Повтор</label>
            <select class="form-control" id="ev-repeat">
              ${Object.entries(REPEATS).map(([k, v]) => `
                <option value="${k}" ${ev.repeat === k ? 'selected' : ''}>${escapeHtml(v)}</option>
              `).join('')}
            </select>
          </div>
        </div>
        <div class="modal-actions">
          <button class="btn btn-secondary" type="button" id="ev-cancel">Отмена</button>
          <button class="btn btn-primary" type="submit">${isEdit ? 'Сохранить' : 'Добавить'}</button>
        </div>
      </form>
    `;

    openModal(isEdit ? 'Редактировать событие' : 'Новое событие', formHtml);

    document.getElementById('ev-cancel').addEventListener('click', closeModal);
    document.getElementById('event-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const updated = {
        id: ev.id,
        title: document.getElementById('ev-title').value.trim(),
        date: document.getElementById('ev-date').value,
        time: document.getElementById('ev-time').value,
        category: document.getElementById('ev-cat').value,
        repeat: document.getElementById('ev-repeat').value
      };
      if (!updated.title) return;
      await putItem('events', updated);
      closeModal();
      showToast(isEdit ? 'Событие обновлено' : 'Событие добавлено', 'success');
      const container = document.getElementById('view-schedule');
      await render(container);
    });
  }

  function bindEvents(container) {
    container.querySelectorAll('[data-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.viewMode = btn.dataset.mode;
        render(container);
      });
    });

    container.querySelector('#sched-prev')?.addEventListener('click', () => {
      state.selectedDate = addDays(state.selectedDate, state.viewMode === 'day' ? -1 : -7);
      render(container);
    });

    container.querySelector('#sched-next')?.addEventListener('click', () => {
      state.selectedDate = addDays(state.selectedDate, state.viewMode === 'day' ? 1 : 7);
      render(container);
    });

    container.querySelector('#sched-today')?.addEventListener('click', () => {
      state.selectedDate = toISODate();
      render(container);
    });

    container.querySelector('#btn-add-event')?.addEventListener('click', () => openEventModal());
    container.querySelector('#btn-empty-add-event')?.addEventListener('click', () => openEventModal());

    container.querySelectorAll('[data-edit-event]').forEach((el) => {
      el.addEventListener('click', () => {
        const found = state.events.find((x) => x.id === el.dataset.editEvent);
        if (found) openEventModal(found);
      });
    });

    container.querySelectorAll('[data-del-event]').forEach((el) => {
      el.addEventListener('click', async () => {
        await deleteItem('events', el.dataset.delEvent);
        showToast('Событие удалено');
        render(container);
      });
    });
  }

  return { render };
}
