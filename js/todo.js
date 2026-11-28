import { deleteItem, getAll, putItem } from './db.js';
import { launchConfetti, playAdd, playClick, playSuccess } from './fx.js';
import { addDays, escapeHtml, isTimestampInLastDays, toISODate, uid } from './utils.js';

const PRIORITIES = {
  high: { label: 'Высокий', cls: 'prio-high' },
  medium: { label: 'Средний', cls: 'prio-medium' },
  low: { label: 'Низкий', cls: 'prio-low' }
};

export function createTodoModule({ openModal, closeModal, showToast }) {
  const state = {
    filter: 'all', // 'all' | 'active' | 'completed'
    tasks: []
  };

  async function render(container) {
    state.tasks = await getAll('tasks');
    const today = toISODate();

    const completedToday = state.tasks.filter((t) => t.completed && isTimestampInLastDays(t.completedAt, 1)).length;
    const completedWeek = state.tasks.filter((t) => t.completed && isTimestampInLastDays(t.completedAt, 7)).length;
    const completedMonth = state.tasks.filter((t) => t.completed && isTimestampInLastDays(t.completedAt, 30)).length;

    const totalTodayScope = state.tasks.filter((t) => t.dueDate === today || (t.completed && isTimestampInLastDays(t.completedAt, 1))).length;
    const todayPct = totalTodayScope > 0 ? Math.min(100, Math.round((completedToday / totalTodayScope) * 100)) : 0;

    const filtered = state.tasks
      .filter((t) => {
        if (state.filter === 'active') return !t.completed;
        if (state.filter === 'completed') return t.completed;
        return true;
      })
      .sort((a, b) => {
        if (a.completed !== b.completed) return a.completed ? 1 : -1;
        const prioOrder = { high: 0, medium: 1, low: 2 };
        return (prioOrder[a.priority] ?? 1) - (prioOrder[b.priority] ?? 1);
      });

    container.innerHTML = `
      <div class="hero-banner">
        <img class="hero-banner-img" src="./assets/hero-todo.jpg" alt="" />
        <div class="hero-banner-overlay"></div>
        <div class="hero-banner-content">
          <div>
            <div class="hero-kicker">03 / ACHIEVEMENTS</div>
            <h1 class="hero-title">Задачи и достижения</h1>
            <p class="hero-sub">Приоритеты, подзадачи и 90-дневная карта продуктивности</p>
          </div>
          <div class="hero-actions">
            <button class="btn btn-primary" id="btn-add-task" type="button">+ Задача</button>
          </div>
        </div>
      </div>

      <div class="stats-grid">
        <div class="stat-card reveal-item">
          <div class="stat-label">Сегодня</div>
          <div class="stat-value">${completedToday} <span style="font-size:0.9rem;font-weight:500;color:var(--text-secondary)">выполнено</span></div>
          <div class="progress-track" style="height:8px;">
            <div class="progress-fill" style="width:${todayPct}%"></div>
          </div>
        </div>
        <div class="stat-card reveal-item">
          <div class="stat-label">За неделю (7 дней)</div>
          <div class="stat-value">${completedWeek} <span style="font-size:0.9rem;font-weight:500;color:var(--text-secondary)">задач</span></div>
          <span class="badge" style="background:var(--success-soft);color:var(--success)">🏆 Продуктивность</span>
        </div>
        <div class="stat-card reveal-item">
          <div class="stat-label">За месяц (30 дней)</div>
          <div class="stat-value">${completedMonth} <span style="font-size:0.9rem;font-weight:500;color:var(--text-secondary)">задач</span></div>
          <span class="badge" style="background:var(--accent-soft);color:var(--accent)">✨ Всего: ${state.tasks.filter((t) => t.completed).length}</span>
        </div>
      </div>

      ${renderHeatmap(today)}

      <div class="task-filters">
        <div class="segmented-control">
          <button class="segmented-btn ${state.filter === 'all' ? 'active' : ''}" data-filter="all" type="button">Все (${state.tasks.length})</button>
          <button class="segmented-btn ${state.filter === 'active' ? 'active' : ''}" data-filter="active" type="button">Активные</button>
          <button class="segmented-btn ${state.filter === 'completed' ? 'active' : ''}" data-filter="completed" type="button">Готово</button>
        </div>
      </div>

      ${filtered.length
        ? `<div class="task-list">
            ${filtered.map((task) => renderTaskCard(task, today)).join('')}
          </div>`
        : `<div class="empty-state">
            <span class="empty-state-icon">✅</span>
            <p>В этом списке пока нет задач.</p>
          </div>`
      }
    `;

    bindEvents(container);
  }

  function renderHeatmap(today) {
    const countsByDay = {};
    for (const t of state.tasks) {
      if (!t.completed || !t.completedAt) continue;
      const d = new Date(t.completedAt);
      if (Number.isNaN(d.getTime())) continue;
      const key = toISODate(d);
      countsByDay[key] = (countsByDay[key] || 0) + 1;
    }

    const days = Array.from({ length: 90 }, (_, i) => addDays(today, -(89 - i)));
    const cellsHtml = days.map((dateStr) => {
      const count = countsByDay[dateStr] || 0;
      const level = count === 0 ? '' : count === 1 ? 'lvl-1' : count === 2 ? 'lvl-2' : count <= 4 ? 'lvl-3' : 'lvl-4';
      return `<div class="heat-cell ${level}" title="${escapeHtml(dateStr)}: ${count} выполнено"></div>`;
    }).join('');

    return `
      <section class="card heatmap-card reveal-item">
        <div class="heatmap-header">
          <span style="font-weight:750;font-size:0.95rem;">🔥 Активность за 90 дней</span>
          <div class="heatmap-legend">
            <span>Меньше</span>
            <span class="heat-cell"></span>
            <span class="heat-cell lvl-1"></span>
            <span class="heat-cell lvl-2"></span>
            <span class="heat-cell lvl-3"></span>
            <span class="heat-cell lvl-4"></span>
            <span>Больше</span>
          </div>
        </div>
        <div class="heatmap-grid">${cellsHtml}</div>
      </section>
    `;
  }

  function renderTaskCard(task, today) {
    const prio = PRIORITIES[task.priority] || PRIORITIES.medium;
    const subtasks = Array.isArray(task.subtasks) ? task.subtasks : [];
    const doneSub = subtasks.filter((s) => s.done).length;
    const isOverdue = !task.completed && task.dueDate && task.dueDate < today;

    return `
      <article class="task-card reveal-item ${task.completed ? 'completed' : ''}">
        <div class="task-top">
          <div class="task-check-wrap">
            <button class="custom-checkbox ${task.completed ? 'checked' : ''}" data-toggle-task="${escapeHtml(task.id)}" type="button" aria-label="Отметить задачу">
              ${task.completed ? '✓' : ''}
            </button>
            <div>
              <div class="task-title">${escapeHtml(task.title)}</div>
              <div class="task-badges">
                <span class="badge ${prio.cls}">${escapeHtml(prio.label)}</span>
                ${task.dueDate ? `<span class="badge" style="background:${isOverdue ? 'var(--danger-soft)' : 'rgba(56,189,248,0.08)'};color:${isOverdue ? 'var(--danger)' : 'var(--text-secondary)'}">📅 ${escapeHtml(task.dueDate)}</span>` : ''}
                ${subtasks.length ? `<span class="badge" style="background:rgba(56,189,248,0.08);color:var(--text-secondary)">Подзадачи: ${doneSub}/${subtasks.length}</span>` : ''}
              </div>
            </div>
          </div>
          <div class="event-actions">
            <button class="icon-btn" data-edit-task="${escapeHtml(task.id)}" type="button" aria-label="Редактировать">✏️</button>
            <button class="icon-btn" data-del-task="${escapeHtml(task.id)}" type="button" aria-label="Удалить">🗑️</button>
          </div>
        </div>

        ${subtasks.length
          ? `<div class="subtasks-box">
              ${subtasks.map((sub) => `
                <div class="subtask-row ${sub.done ? 'done' : ''}" data-toggle-sub="${escapeHtml(task.id)}::${escapeHtml(sub.id)}">
                  <span class="subtask-dot">${sub.done ? '✓' : ''}</span>
                  <span>${escapeHtml(sub.title)}</span>
                </div>
              `).join('')}
            </div>`
          : ''
        }
      </article>
    `;
  }

  function openTaskModal(existing = null) {
    const isEdit = Boolean(existing);
    const task = existing || {
      id: uid(),
      title: '',
      priority: 'medium',
      dueDate: toISODate(),
      completed: false,
      completedAt: null,
      subtasks: []
    };

    let draftSubtasks = (task.subtasks || []).map((s) => ({ ...s }));

    const formHtml = `
      <form id="task-form">
        <div class="form-group">
          <label class="form-label" for="task-title">Название задачи</label>
          <input class="form-control" id="task-title" type="text" required placeholder="Например: Подготовить отчёт" value="${escapeHtml(task.title)}" />
        </div>
        <div class="form-row">
          <div class="form-group">
            <label class="form-label" for="task-prio">Приоритет</label>
            <select class="form-control" id="task-prio">
              <option value="high" ${task.priority === 'high' ? 'selected' : ''}>Высокий</option>
              <option value="medium" ${task.priority === 'medium' ? 'selected' : ''}>Средний</option>
              <option value="low" ${task.priority === 'low' ? 'selected' : ''}>Низкий</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label" for="task-due">Срок выполнения</label>
            <input class="form-control" id="task-due" type="date" value="${escapeHtml(task.dueDate || '')}" />
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">Подзадачи</label>
          <div id="subtasks-editor" style="display:flex;flex-direction:column;gap:8px;margin-bottom:8px;"></div>
          <button class="btn btn-secondary btn-sm" id="btn-add-subtask" type="button">+ Добавить подзадачу</button>
        </div>

        <div class="modal-actions">
          <button class="btn btn-secondary" type="button" id="task-cancel">Отмена</button>
          <button class="btn btn-primary" type="submit">${isEdit ? 'Сохранить' : 'Создать'}</button>
        </div>
      </form>
    `;

    openModal(isEdit ? 'Редактировать задачу' : 'Новая задача', formHtml);

    const editor = document.getElementById('subtasks-editor');
    function renderSubtasksEditor() {
      editor.innerHTML = draftSubtasks.map((sub, idx) => `
        <div style="display:flex;gap:8px;align-items:center;">
          <input class="form-control" type="text" data-sub-idx="${idx}" placeholder="Шаг ${idx + 1}" value="${escapeHtml(sub.title)}" />
          <button class="icon-btn" type="button" data-remove-sub="${idx}" aria-label="Удалить шаг">✕</button>
        </div>
      `).join('');

      editor.querySelectorAll('[data-sub-idx]').forEach((input) => {
        input.addEventListener('input', () => {
          draftSubtasks[Number(input.dataset.subIdx)].title = input.value;
        });
      });

      editor.querySelectorAll('[data-remove-sub]').forEach((btn) => {
        btn.addEventListener('click', () => {
          draftSubtasks.splice(Number(btn.dataset.removeSub), 1);
          renderSubtasksEditor();
        });
      });
    }

    renderSubtasksEditor();

    document.getElementById('btn-add-subtask').addEventListener('click', () => {
      draftSubtasks.push({ id: uid(), title: '', done: false });
      renderSubtasksEditor();
    });

    document.getElementById('task-cancel').addEventListener('click', closeModal);
    document.getElementById('task-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const title = document.getElementById('task-title').value.trim();
      if (!title) return;

      const cleanedSubs = draftSubtasks
        .map((s) => ({ ...s, title: s.title.trim() }))
        .filter((s) => s.title.length > 0);

      await putItem('tasks', {
        ...task,
        title,
        priority: document.getElementById('task-prio').value,
        dueDate: document.getElementById('task-due').value,
        subtasks: cleanedSubs
      });

      playAdd();
      closeModal();
      showToast(isEdit ? 'Задача обновлена' : 'Задача добавлена', 'success');
      render(document.getElementById('view-todo'));
    });
  }

  function bindEvents(container) {
    container.querySelectorAll('[data-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        playClick();
        state.filter = btn.dataset.filter;
        render(container);
      });
    });

    container.querySelector('#btn-add-task')?.addEventListener('click', () => {
      playClick();
      openTaskModal();
    });

    container.querySelectorAll('[data-toggle-task]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const task = state.tasks.find((t) => t.id === btn.dataset.toggleTask);
        if (!task) return;
        const completed = !task.completed;
        await putItem('tasks', {
          ...task,
          completed,
          completedAt: completed ? new Date().toISOString() : null
        });
        if (completed) {
          playSuccess();
          launchConfetti();
          showToast('Отлично! Задача выполнена 🎉', 'success');
        } else {
          playClick();
        }
        render(container);
      });
    });

    container.querySelectorAll('[data-toggle-sub]').forEach((row) => {
      row.addEventListener('click', async () => {
        playClick();
        const [taskId, subId] = row.dataset.toggleSub.split('::');
        const task = state.tasks.find((t) => t.id === taskId);
        if (!task) return;
        const updatedSubs = (task.subtasks || []).map((s) => (
          s.id === subId ? { ...s, done: !s.done } : s
        ));
        await putItem('tasks', { ...task, subtasks: updatedSubs });
        render(container);
      });
    });

    container.querySelectorAll('[data-edit-task]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const task = state.tasks.find((t) => t.id === btn.dataset.editTask);
        if (task) openTaskModal(task);
      });
    });

    container.querySelectorAll('[data-del-task]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        playClick();
        await deleteItem('tasks', btn.dataset.delTask);
        showToast('Задача удалена');
        render(container);
      });
    });
  }

  return { render };
}
