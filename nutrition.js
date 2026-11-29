import { deleteItem, getAll, getSetting, putItem } from './db.js';
import { addDays, escapeHtml, formatDateRu, toISODate, uid } from './utils.js';

const MEAL_CATEGORIES = [
  { key: 'breakfast', label: 'Завтрак', icon: '☀️' },
  { key: 'lunch', label: 'Обед', icon: '🍽️' },
  { key: 'dinner', label: 'Ужин', icon: '🌙' },
  { key: 'snack', label: 'Перекус', icon: '🍎' }
];

export function createNutritionModule({ openModal, closeModal, showToast }) {
  const state = {
    selectedDate: toISODate(),
    meals: [],
    favorites: [],
    goals: { calories: 2100, protein: 130, fat: 70, carbs: 230 }
  };

  async function render(container) {
    const [allMeals, favorites, calorieGoal, proteinGoal, fatGoal, carbsGoal] = await Promise.all([
      getAll('meals'),
      getAll('favorites'),
      getSetting('calorieGoal', 2100),
      getSetting('proteinGoal', 130),
      getSetting('fatGoal', 70),
      getSetting('carbsGoal', 230)
    ]);

    state.meals = allMeals.filter((m) => m.date === state.selectedDate);
    state.favorites = favorites;
    state.goals = {
      calories: Number(calorieGoal) || 2100,
      protein: Number(proteinGoal) || 130,
      fat: Number(fatGoal) || 70,
      carbs: Number(carbsGoal) || 230
    };

    const totals = state.meals.reduce(
      (acc, m) => ({
        calories: acc.calories + (Number(m.calories) || 0),
        protein: acc.protein + (Number(m.protein) || 0),
        fat: acc.fat + (Number(m.fat) || 0),
        carbs: acc.carbs + (Number(m.carbs) || 0),
        weight: acc.weight + (Number(m.weight) || 0)
      }),
      { calories: 0, protein: 0, fat: 0, carbs: 0, weight: 0 }
    );

    const pct = Math.min(100, Math.round((totals.calories / state.goals.calories) * 100));
    const overLimit = totals.calories > state.goals.calories;
    const diff = Math.abs(state.goals.calories - totals.calories);

    container.innerHTML = `
      <div class="hero-banner">
        <img class="hero-banner-img" src="./assets/hero-nutrition.jpg" alt="" />
        <div class="hero-banner-overlay"></div>
        <div class="hero-banner-content">
          <div>
            <div class="hero-kicker">02 / NUTRITION</div>
            <h1 class="hero-title">Рацион и калории</h1>
            <p class="hero-sub">Контроль БЖУ, веса порций и любимых продуктов</p>
          </div>
          <div class="hero-actions">
            <button class="btn btn-primary" id="btn-add-meal" type="button">+ Приём пищи</button>
          </div>
        </div>
      </div>

      <div class="date-nav-bar">
        <div class="date-nav-controls">
          <button class="icon-btn" id="nutr-prev" type="button" aria-label="Предыдущий день">◀</button>
          <span class="current-date-label">${escapeHtml(formatDateRu(state.selectedDate))}</span>
          <button class="icon-btn" id="nutr-next" type="button" aria-label="Следующий день">▶</button>
        </div>
        <button class="btn btn-secondary btn-sm" id="nutr-today" type="button">Сегодня</button>
      </div>

      <div class="nutrition-summary-grid">
        <div class="card reveal-item">
          <div class="calorie-hero-top">
            <div>
              <div class="calorie-big">${Math.round(totals.calories)} <span style="font-size:1rem;font-weight:600;color:var(--text-secondary)">ккал</span></div>
              <div class="calorie-goal">Цель: ${state.goals.calories} ккал (${overLimit ? `превышение на ${Math.round(diff)}` : `осталось ${Math.round(diff)}`})</div>
            </div>
            <span class="badge" style="background:var(--accent-soft);color:var(--accent)">${pct}%</span>
          </div>
          <div class="progress-track">
            <div class="progress-fill ${overLimit ? 'over-limit' : ''}" style="width: ${pct}%"></div>
          </div>
          <div class="macros-row">
            <div class="macro-pill">
              <div class="macro-val">${Math.round(totals.protein)} / ${state.goals.protein} г</div>
              <div class="macro-lbl">Белки</div>
            </div>
            <div class="macro-pill">
              <div class="macro-val">${Math.round(totals.fat)} / ${state.goals.fat} г</div>
              <div class="macro-lbl">Жиры</div>
            </div>
            <div class="macro-pill">
              <div class="macro-val">${Math.round(totals.carbs)} / ${state.goals.carbs} г</div>
              <div class="macro-lbl">Углеводы</div>
            </div>
          </div>
        </div>

        <div class="card reveal-item">
          <div class="meal-cat-header">
            <span class="meal-cat-title">⭐ Любимые продукты</span>
            <button class="btn btn-secondary btn-sm" id="btn-add-fav" type="button">+ В список</button>
          </div>
          ${state.favorites.length
            ? `<div class="favorites-list">
                ${state.favorites.map((fav) => `
                  <div class="fav-chip">
                    <button type="button" data-quick-fav="${escapeHtml(fav.id)}" title="Быстро добавить в рацион">
                      + ${escapeHtml(fav.name)} (${Math.round(fav.calories)} ккал)
                    </button>
                    <button type="button" data-del-fav="${escapeHtml(fav.id)}" aria-label="Удалить из любимых" style="color:var(--text-muted);font-size:0.75rem;">✕</button>
                  </div>
                `).join('')}
              </div>`
            : `<p style="font-size:0.86rem;color:var(--text-secondary);margin:8px 0 0;">Добавьте частые блюда для быстрого логирования в один клик.</p>`
          }
        </div>
      </div>

      <div class="meal-categories-grid">
        ${MEAL_CATEGORIES.map((cat) => {
          const items = state.meals.filter((m) => m.category === cat.key);
          const catKcal = items.reduce((s, m) => s + (Number(m.calories) || 0), 0);
          return `
            <section class="card reveal-item">
              <div class="meal-cat-header">
                <span class="meal-cat-title">${cat.icon} ${escapeHtml(cat.label)}</span>
                <div style="display:flex;align-items:center;gap:8px;">
                  <span class="meal-cat-kcal">${Math.round(catKcal)} ккал</span>
                  <button class="icon-btn" data-add-cat="${cat.key}" type="button" aria-label="Добавить в ${escapeHtml(cat.label)}">+</button>
                </div>
              </div>
              ${items.length
                ? items.map((m) => `
                    <div class="meal-item">
                      <div>
                        <div class="meal-item-name">${escapeHtml(m.name)}</div>
                        <div class="meal-item-meta">${Math.round(m.weight)} г · ${Math.round(m.calories)} ккал · Б ${Math.round(m.protein)} / Ж ${Math.round(m.fat)} / У ${Math.round(m.carbs)}</div>
                      </div>
                      <button class="icon-btn" data-del-meal="${escapeHtml(m.id)}" type="button" aria-label="Удалить">🗑️</button>
                    </div>
                  `).join('')
                : `<p style="font-size:0.84rem;color:var(--text-muted);margin:6px 0 0;">Пока пусто</p>`
              }
            </section>
          `;
        }).join('')}
      </div>
    `;

    bindEvents(container);
  }

  function openMealModal(preset = {}, favOnly = false) {
    const formHtml = `
      <form id="meal-form">
        ${!favOnly ? `
          <div class="form-group">
            <label class="form-label" for="meal-cat">Приём пищи</label>
            <select class="form-control" id="meal-cat">
              ${MEAL_CATEGORIES.map((c) => `
                <option value="${c.key}" ${preset.category === c.key ? 'selected' : ''}>${c.icon} ${escapeHtml(c.label)}</option>
              `).join('')}
            </select>
          </div>
        ` : ''}
        <div class="form-group">
          <label class="form-label" for="meal-name">Название блюда / продукта</label>
          <input class="form-control" id="meal-name" type="text" required placeholder="Например: Творог 5% с бананом" value="${escapeHtml(preset.name || '')}" />
        </div>
        <div class="form-row">
          <div class="form-group">
            <label class="form-label" for="meal-weight">Вес (г)</label>
            <input class="form-control" id="meal-weight" type="number" min="1" step="1" required value="${preset.weight ?? 200}" />
          </div>
          <div class="form-group">
            <label class="form-label" for="meal-cal">Калории (ккал)</label>
            <input class="form-control" id="meal-cal" type="number" min="0" step="1" required value="${preset.calories ?? 250}" />
          </div>
        </div>
        <div class="form-row-3">
          <div class="form-group">
            <label class="form-label" for="meal-p">Белки (г)</label>
            <input class="form-control" id="meal-p" type="number" min="0" step="0.1" required value="${preset.protein ?? 15}" />
          </div>
          <div class="form-group">
            <label class="form-label" for="meal-f">Жиры (г)</label>
            <input class="form-control" id="meal-f" type="number" min="0" step="0.1" required value="${preset.fat ?? 8}" />
          </div>
          <div class="form-group">
            <label class="form-label" for="meal-c">Углеводы (г)</label>
            <input class="form-control" id="meal-c" type="number" min="0" step="0.1" required value="${preset.carbs ?? 28}" />
          </div>
        </div>
        ${!favOnly ? `
          <label style="display:flex;align-items:center;gap:8px;font-size:0.86rem;color:var(--text-secondary);cursor:pointer;">
            <input type="checkbox" id="meal-save-fav" />
            Сохранить в список любимых продуктов
          </label>
        ` : ''}
        <div class="modal-actions">
          <button class="btn btn-secondary" type="button" id="meal-cancel">Отмена</button>
          <button class="btn btn-primary" type="submit">${favOnly ? 'Сохранить в любимые' : 'Добавить'}</button>
        </div>
      </form>
    `;

    openModal(favOnly ? 'Новый любимый продукт' : 'Добавить приём пищи', formHtml);

    document.getElementById('meal-cancel').addEventListener('click', closeModal);
    document.getElementById('meal-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const base = {
        name: document.getElementById('meal-name').value.trim(),
        weight: Number(document.getElementById('meal-weight').value) || 0,
        calories: Number(document.getElementById('meal-cal').value) || 0,
        protein: Number(document.getElementById('meal-p').value) || 0,
        fat: Number(document.getElementById('meal-f').value) || 0,
        carbs: Number(document.getElementById('meal-c').value) || 0
      };
      if (!base.name) return;

      if (favOnly) {
        await putItem('favorites', { id: uid(), ...base });
        showToast('Добавлено в любимые продукты', 'success');
      } else {
        const category = document.getElementById('meal-cat').value;
        await putItem('meals', {
          id: uid(),
          date: state.selectedDate,
          category,
          ...base
        });
        if (document.getElementById('meal-save-fav')?.checked) {
          await putItem('favorites', { id: uid(), ...base });
        }
        showToast('Приём пищи записан', 'success');
      }

      closeModal();
      render(document.getElementById('view-nutrition'));
    });
  }

  function bindEvents(container) {
    container.querySelector('#nutr-prev')?.addEventListener('click', () => {
      state.selectedDate = addDays(state.selectedDate, -1);
      render(container);
    });

    container.querySelector('#nutr-next')?.addEventListener('click', () => {
      state.selectedDate = addDays(state.selectedDate, 1);
      render(container);
    });

    container.querySelector('#nutr-today')?.addEventListener('click', () => {
      state.selectedDate = toISODate();
      render(container);
    });

    container.querySelector('#btn-add-meal')?.addEventListener('click', () => openMealModal());
    container.querySelector('#btn-add-fav')?.addEventListener('click', () => openMealModal({}, true));

    container.querySelectorAll('[data-add-cat]').forEach((btn) => {
      btn.addEventListener('click', () => openMealModal({ category: btn.dataset.addCat }));
    });

    container.querySelectorAll('[data-quick-fav]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const fav = state.favorites.find((f) => f.id === btn.dataset.quickFav);
        if (fav) openMealModal(fav, false);
      });
    });

    container.querySelectorAll('[data-del-fav]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await deleteItem('favorites', btn.dataset.delFav);
        showToast('Удалено из любимых');
        render(container);
      });
    });

    container.querySelectorAll('[data-del-meal]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await deleteItem('meals', btn.dataset.delMeal);
        showToast('Запись удалена');
        render(container);
      });
    });
  }

  return { render };
}
