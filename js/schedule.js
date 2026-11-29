import { deleteItem, getAll, putItem } from './db.js';
import { playAdd, playClick } from './fx.js';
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
  work: { label: 'Работа', color: '#ec4899' },
  personal: { label: 'Личное', color: '#34d399' },
  health: { label: 'Здоровье', color: '#f472b6' },
  study: { label: 'Учёба', color: '#fbbf24' }
};

const REPEATS = {
  none: 'Без повтора',
  daily: 'Ежедневно',
  weekly: 'Еженедельно',
  monthly: 'Каждый месяц'
};

const TIMELINE_START_HOUR = 6;
const TIMELINE_END_HOUR = 24;

export function createScheduleModule({ openModal, closeModal, showToast }) {
  const state = {
    viewMode: 'day', // 'day' | 'week'
    selectedDate: toISODate(),
    events: []
  };

  let nowTimer = null;
  let lastSlideDir = null; // 'next' | 'prev' | null

  async function render(container) {
    state.events = await getAll('events');
    const today = toISODate();
    const weekStart = getWeekStart(state.selectedDate);

    const dateLabel = state.viewMode === 'day'
      ? formatDateRu(state.selectedDate)
      : formatWeekRangeRu(weekStart);

    const animClass = lastSlideDir === 'next'
      ? 'sched-slide-next'
      : lastSlideDir === 'prev'
        ? 'sched-slide-prev'
        : '';
    lastSlideDir = null;

    container.innerHTML = `
      <div class="hero-banner">
        <img class="hero-banner-img" src="./assets/hero-schedule.jpg" alt="" />
        <div class="hero-banner-overlay"></div>
        <div class="hero-banner-content">
          <div>
            <div class="hero-kicker">01 / TIMELINE</div>
            <h1 class="hero-title">Расписание</h1>
            <p class="hero-sub">Часовая шкала, живая линия времени и свайпы по дням и неделям</p>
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
        <div class="sched-nav-right">
          <span class="sched-swipe-hint">← свайп →</span>
          <button class="btn btn-secondary btn-sm" id="sched-today" type="button">Сегодня</button>
        </div>
      </div>

      <div id="schedule-content" class="sched-swipe-area ${animClass}">
        ${state.viewMode === 'day' ? renderDayTimeline(state.selectedDate, today) : renderWeekView(weekStart, today)}
      </div>
    `;

    bindEvents(container);
    setupLiveNowLine(container, today);
  }

  function getEventsForDate(dateStr) {
    return state.events
      .filter((ev) => occursOnDate(ev, dateStr))
      .sort((a, b) => (a.time || '').localeCompare(b.time || ''));
  }

  function renderDayTimeline(dateStr, today) {
    const list = getEventsForDate(dateStr);
    const hours = Array.from(
      { length: TIMELINE_END_HOUR - TIMELINE_START_HOUR },
      (_, i) => TIMELINE_START_HOUR + i
    );

    const blocksHtml = list.map((ev) => {
      const cat = CATEGORIES[ev.category] || CATEGORIES.work;
      const [hh, mm] = (ev.time || '09:00').split(':').map(Number);
      const startMinutes = (Number.isFinite(hh) ? hh : 9) * 60 + (Number.isFinite(mm) ? mm : 0);
      const clampedStart = Math.max(TIMELINE_START_HOUR * 60, Math.min((TIMELINE_END_HOUR - 1) * 60, startMinutes));
      const topPx = clampedStart - TIMELINE_START_HOUR * 60;
      const duration = Math.max(38, Number(ev.duration) || 60);
      const repeatText = ev.repeat && ev.repeat !== 'none' ? `🔁 ${REPEATS[ev.repeat]}` : '';

      return `
        <article class="timeline-event-block" data-cat="${escapeHtml(ev.category || 'work')}" style="top:${topPx}px;height:${duration}px;">
          <div class="timeline-event-main">
            <span class="timeline-event-time">${escapeHtml(ev.time || '09:00')}</span>
            <span class="timeline-event-title">${escapeHtml(ev.title)}</span>
            ${repeatText ? `<span style="font-size:0.72rem;color:var(--text-secondary);flex-shrink:0;">${escapeHtml(repeatText)}</span>` : ''}
          </div>
          <div class="event-actions">
            <button class="icon-btn" style="width:28px;height:28px;font-size:0.76rem;" data-edit-event="${escapeHtml(ev.id)}" type="button" aria-label="Редактировать">✏️</button>
            <button class="icon-btn" style="width:28px;height:28px;font-size:0.76rem;" data-del-event="${escapeHtml(ev.id)}" type="button" aria-label="Удалить">🗑️</button>
          </div>
        </article>
      `;
    }).join('');

    const nowLineHtml = dateStr === today
      ? `<div class="timeline-now-line" id="timeline-now-line">
           <span class="timeline-now-dot"></span>
           <span class="timeline-now-tag" id="timeline-now-tag">СЕЙЧАС</span>
         </div>`
      : '';

    return `
      <div class="timeline-wrapper reveal-item">
        <div class="timeline-hours">
          ${hours.map((h) => `
            <div class="timeline-hour-row">
              <span class="timeline-hour-label">${String(h).padStart(2, '0')}:00</span>
            </div>
          `).join('')}
          ${nowLineHtml}
          ${blocksHtml}
        </div>
      </div>
    `;
  }

  function setupLiveNowLine(container, today) {
    if (nowTimer) {
      clearInterval(nowTimer);
      nowTimer = null;
    }
    if (state.viewMode !== 'day' || state.selectedDate !== today) return;

    const updatePosition = () => {
      const line = container.querySelector('#timeline-now-line');
      const tag = container.querySelector('#timeline-now-tag');
      if (!line) return;

      const now = new Date();
      const mins = now.getHours() * 60 + now.getMinutes();
      const offset = mins - TIMELINE_START_HOUR * 60;
      if (offset < 0 || offset > (TIMELINE_END_HOUR - TIMELINE_START_HOUR) * 60) {
        line.style.display = 'none';
        return;
      }
      line.style.display = 'block';
      line.style.top = `${offset}px`;
      if (tag) {
        tag.textContent = `СЕЙЧАС · ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      }
    };

    updatePosition();
    nowTimer = setInterval(updatePosition, 30000);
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
      duration: 60,
      category: 'work',
      repeat: 'none'
    };

    const formHtml = `
      <form id="event-form">
        <div class="form-group">
          <label class="form-label" for="ev-title">Название события</label>
          <input class="form-control" id="ev-title" type="text" required placeholder="Например: Встреча или тренировка" value="${escapeHtml(ev.title)}" />
        </div>
        <div class="form-row-3">
          <div class="form-group">
            <label class="form-label" for="ev-date">Дата</label>
            <input class="form-control" id="ev-date" type="date" required value="${escapeHtml(ev.date)}" />
          </div>
          <div class="form-group">
            <label class="form-label" for="ev-time">Время</label>
            <input class="form-control" id="ev-time" type="time" value="${escapeHtml(ev.time || '09:00')}" />
          </div>
          <div class="form-group">
            <label class="form-label" for="ev-dur">Длит. (мин)</label>
            <input class="form-control" id="ev-dur" type="number" min="30" max="480" step="15" value="${Number(ev.duration) || 60}" />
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
        duration: Number(document.getElementById('ev-dur').value) || 60,
        category: document.getElementById('ev-cat').value,
        repeat: document.getElementById('ev-repeat').value
      };
      if (!updated.title) return;
      await putItem('events', updated);
      playAdd();
      closeModal();
      showToast(isEdit ? 'Событие обновлено' : 'Событие добавлено', 'success');
      await render(document.getElementById('view-schedule'));
    });
  }

  function shiftSchedule(container, stepDirection) {
    const delta = (state.viewMode === 'day' ? 1 : 7) * stepDirection;
    lastSlideDir = stepDirection > 0 ? 'next' : 'prev';
    state.selectedDate = addDays(state.selectedDate, delta);
    playClick();
    render(container);
  }

  function bindSwipeNavigation(container) {
    const swipeArea = container.querySelector('#schedule-content');
    if (!swipeArea) return;

    // 1. Mobile & touchscreen finger swipe
    let touchStartX = 0;
    let touchStartY = 0;
    let touchDx = 0;
    let touchDy = 0;
    let touchActive = false;

    swipeArea.addEventListener('touchstart', (e) => {
      if (e.touches.length !== 1) return;
      const t = e.touches[0];
      touchStartX = t.clientX;
      touchStartY = t.clientY;
      touchDx = 0;
      touchDy = 0;
      touchActive = true;
      swipeArea.style.transition = 'none';
    }, { passive: true });

    swipeArea.addEventListener('touchmove', (e) => {
      if (!touchActive || e.touches.length !== 1) return;
      const t = e.touches[0];
      touchDx = t.clientX - touchStartX;
      touchDy = t.clientY - touchStartY;

      if (Math.abs(touchDx) > Math.abs(touchDy) * 1.25 && Math.abs(touchDx) > 12) {
        const clamped = Math.max(-90, Math.min(90, touchDx));
        swipeArea.style.transform = `translateX(${clamped * 0.28}px)`;
      }
    }, { passive: true });

    const finishTouch = () => {
      if (!touchActive) return;
      touchActive = false;
      swipeArea.style.transition = 'transform 0.2s var(--ease-expo)';
      swipeArea.style.transform = '';

      if (Math.abs(touchDx) >= 48 && Math.abs(touchDx) > Math.abs(touchDy) * 1.2) {
        shiftSchedule(container, touchDx < 0 ? 1 : -1);
      }
    };

    swipeArea.addEventListener('touchend', finishTouch, { passive: true });
    swipeArea.addEventListener('touchcancel', finishTouch, { passive: true });

    // 2. Mac trackpad two-finger horizontal swipe
    let wheelAccumX = 0;
    let lastWheelAt = 0;
    let wheelLockUntil = 0;

    swipeArea.addEventListener('wheel', (e) => {
      const absX = Math.abs(e.deltaX);
      const absY = Math.abs(e.deltaY);
      if (absX <= absY * 1.3 || absX < 3) return;

      e.preventDefault();
      const now = Date.now();
      if (now < wheelLockUntil) return;

      if (now - lastWheelAt > 180) {
        wheelAccumX = 0;
      }
      lastWheelAt = now;
      wheelAccumX += e.deltaX;

      if (Math.abs(wheelAccumX) >= 44) {
        const dir = wheelAccumX > 0 ? 1 : -1;
        wheelAccumX = 0;
        wheelLockUntil = now + 480;
        shiftSchedule(container, dir);
      }
    }, { passive: false });
  }

  function bindEvents(container) {
    container.querySelectorAll('[data-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        playClick();
        state.viewMode = btn.dataset.mode;
        render(container);
      });
    });

    container.querySelector('#sched-prev')?.addEventListener('click', () => {
      shiftSchedule(container, -1);
    });

    container.querySelector('#sched-next')?.addEventListener('click', () => {
      shiftSchedule(container, 1);
    });

    container.querySelector('#sched-today')?.addEventListener('click', () => {
      playClick();
      state.selectedDate = toISODate();
      render(container);
    });

    bindSwipeNavigation(container);

    container.querySelector('#btn-add-event')?.addEventListener('click', () => {
      playClick();
      openEventModal();
    });

    container.querySelectorAll('[data-edit-event]').forEach((el) => {
      el.addEventListener('click', () => {
        const found = state.events.find((x) => x.id === el.dataset.editEvent);
        if (found) openEventModal(found);
      });
    });

    container.querySelectorAll('[data-del-event]').forEach((el) => {
      el.addEventListener('click', async () => {
        playClick();
        await deleteItem('events', el.dataset.delEvent);
        showToast('Событие удалено');
        render(container);
      });
    });
  }

  return { render };
}
