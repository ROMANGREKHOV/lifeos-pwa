import { putItem } from './db.js';
import { playAdd, playClick } from './fx.js';
import { escapeHtml, toISODate, uid } from './utils.js';

/**
 * Parses a quick command phrase into either a Schedule event or a ToDo task.
 * Examples:
 *  - "18:30 Тренировка" -> event at 18:30
 *  - "14:00-15:30 Созвон" -> event 14:00 (90 min)
 *  - "Купить протеин !срочно" -> high-priority task
 */
export function parseQuickCommand(rawText) {
  const text = rawText.trim();
  if (!text) return null;

  const timeRangeMatch = text.match(/^(\d{1,2}:\d{2})(?:\s*[-–]\s*(\d{1,2}:\d{2}))?\s+(.+)$/);
  if (timeRangeMatch) {
    const startRaw = timeRangeMatch[1];
    const endRaw = timeRangeMatch[2];
    const title = timeRangeMatch[3].trim();

    const [sh, sm] = startRaw.split(':').map(Number);
    const startTime = `${String(Math.min(23, sh)).padStart(2, '0')}:${String(Math.min(59, sm)).padStart(2, '0')}`;
    let duration = 60;

    if (endRaw) {
      const [eh, em] = endRaw.split(':').map(Number);
      const diff = (eh * 60 + em) - (sh * 60 + sm);
      if (diff >= 15 && diff <= 720) duration = diff;
    }

    return {
      kind: 'event',
      data: {
        id: uid(),
        title,
        date: toISODate(),
        time: startTime,
        duration,
        category: 'work',
        repeat: 'none'
      }
    };
  }

  let priority = 'medium';
  let cleanTitle = text;
  if (/!(срочно|высокий|high)/i.test(cleanTitle)) {
    priority = 'high';
    cleanTitle = cleanTitle.replace(/!(срочно|высокий|high)/gi, '').trim();
  } else if (/!(низкий|low)/i.test(cleanTitle)) {
    priority = 'low';
    cleanTitle = cleanTitle.replace(/!(низкий|low)/gi, '').trim();
  } else if (/!(средний|medium)/i.test(cleanTitle)) {
    priority = 'medium';
    cleanTitle = cleanTitle.replace(/!(средний|medium)/gi, '').trim();
  }

  return {
    kind: 'task',
    data: {
      id: uid(),
      title: cleanTitle || text,
      priority,
      dueDate: toISODate(),
      completed: false,
      completedAt: null,
      subtasks: []
    }
  };
}

export function initQuickBar({ onCreated, showToast }) {
  const backdrop = document.getElementById('quickbar-backdrop');
  const input = document.getElementById('quickbar-input');
  const preview = document.getElementById('quickbar-preview');
  const form = document.getElementById('quickbar-form');

  if (!backdrop || !input || !preview || !form) return;

  function updatePreview() {
    const parsed = parseQuickCommand(input.value);
    if (!parsed) {
      preview.innerHTML = `<span class="qb-hint">Примеры: <code>18:30 Зал</code> · <code>14:00-15:30 Созвон</code> · <code>Купить кофе !срочно</code></span>`;
      return;
    }

    if (parsed.kind === 'event') {
      preview.innerHTML = `<span class="badge" style="background:rgba(244,114,182,0.18);color:#f472b6">📅 Событие сегодня в ${escapeHtml(parsed.data.time)} (${parsed.data.duration} мин): <strong>${escapeHtml(parsed.data.title)}</strong></span>`;
    } else {
      const prioLabel = parsed.data.priority === 'high' ? 'Высокий' : parsed.data.priority === 'low' ? 'Низкий' : 'Средний';
      preview.innerHTML = `<span class="badge" style="background:rgba(219,39,119,0.2);color:#f9a8d4">✅ Задача (${prioLabel}): <strong>${escapeHtml(parsed.data.title)}</strong></span>`;
    }
  }

  function open() {
    playClick();
    backdrop.classList.add('open');
    backdrop.setAttribute('aria-hidden', 'false');
    input.value = '';
    updatePreview();
    setTimeout(() => input.focus(), 40);
  }

  function close() {
    backdrop.classList.remove('open');
    backdrop.setAttribute('aria-hidden', 'true');
  }

  input.addEventListener('input', updatePreview);
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });

  document.getElementById('quickbar-close')?.addEventListener('click', close);

  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (backdrop.classList.contains('open')) close();
      else open();
    } else if (e.key === 'Escape' && backdrop.classList.contains('open')) {
      close();
    }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const parsed = parseQuickCommand(input.value);
    if (!parsed) return;

    if (parsed.kind === 'event') {
      await putItem('events', parsed.data);
      showToast(`Событие в ${parsed.data.time} добавлено`, 'success');
    } else {
      await putItem('tasks', parsed.data);
      showToast('Задача добавлена', 'success');
    }

    playAdd();
    close();
    if (onCreated) await onCreated(parsed.kind);
  });

  return { open, close };
}
