import { toISODate, uid } from './utils.js';

const DB_NAME = 'lifeos-pwa-db';
const DB_VERSION = 1;
const STORES = ['events', 'meals', 'favorites', 'tasks', 'settings'];

let dbInstance = null;

export function initDB() {
  if (dbInstance) return Promise.resolve(dbInstance);

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains('events')) {
        db.createObjectStore('events', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('meals')) {
        const mealStore = db.createObjectStore('meals', { keyPath: 'id' });
        mealStore.createIndex('date', 'date', { unique: false });
      }
      if (!db.objectStoreNames.contains('favorites')) {
        db.createObjectStore('favorites', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('tasks')) {
        db.createObjectStore('tasks', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('settings')) {
        db.createObjectStore('settings', { keyPath: 'key' });
      }
    };

    request.onsuccess = () => {
      dbInstance = request.result;
      resolve(dbInstance);
    };

    request.onerror = () => {
      reject(request.error || new Error('Ошибка открытия IndexedDB'));
    };
  });
}

function runTx(storeName, mode, executor) {
  return initDB().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    const req = executor(store);

    tx.oncomplete = () => resolve(req ? req.result : undefined);
    tx.onerror = () => reject(tx.error || new Error(`Ошибка транзакции ${storeName}`));
  }));
}

export function getAll(storeName) {
  return runTx(storeName, 'readonly', (store) => store.getAll()).then((res) => res || []);
}

export function putItem(storeName, item) {
  return runTx(storeName, 'readwrite', (store) => store.put(item));
}

export function deleteItem(storeName, id) {
  return runTx(storeName, 'readwrite', (store) => store.delete(id));
}

export function clearStore(storeName) {
  return runTx(storeName, 'readwrite', (store) => store.clear());
}

export async function getSetting(key, fallback = null) {
  const row = await runTx('settings', 'readonly', (store) => store.get(key));
  return row ? row.value : fallback;
}

export function setSetting(key, value) {
  return putItem('settings', { key, value });
}

export async function exportAllData() {
  const data = {};
  for (const store of STORES) {
    data[store] = await getAll(store);
  }
  return {
    app: 'LifeOS-PWA',
    version: DB_VERSION,
    exportedAt: new Date().toISOString(),
    data
  };
}

export async function importAllData(payload) {
  if (!payload || typeof payload !== 'object' || !payload.data) {
    throw new Error('Неверный формат файла резервной копии.');
  }

  for (const store of STORES) {
    const items = payload.data[store];
    if (items !== undefined && !Array.isArray(items)) {
      throw new Error(`Повреждённый раздел "${store}" в файле.`);
    }
  }

  for (const store of STORES) {
    await clearStore(store);
    const items = payload.data[store] || [];
    for (const item of items) {
      await putItem(store, item);
    }
  }
}

export async function resetAllData() {
  for (const store of STORES) {
    await clearStore(store);
  }
}

export async function seedInitialDataIfEmpty() {
  const alreadySeeded = await getSetting('seeded', false);
  if (alreadySeeded) return;

  const today = toISODate();

  await putItem('settings', { key: 'theme', value: 'dark' });
  await putItem('settings', { key: 'calorieGoal', value: 2100 });
  await putItem('settings', { key: 'proteinGoal', value: 130 });
  await putItem('settings', { key: 'fatGoal', value: 70 });
  await putItem('settings', { key: 'carbsGoal', value: 230 });
  await putItem('settings', { key: 'seeded', value: true });

  await putItem('events', {
    id: uid(),
    title: 'Утренняя зарядка и планирование',
    date: today,
    time: '08:30',
    category: 'health',
    repeat: 'daily'
  });

  await putItem('events', {
    id: uid(),
    title: 'Фокус-сессия: ключевые задачи',
    date: today,
    time: '10:00',
    category: 'work',
    repeat: 'none'
  });

  await putItem('favorites', {
    id: uid(),
    name: 'Овсянка с ягодами',
    weight: 250,
    calories: 320,
    protein: 11,
    fat: 7,
    carbs: 54
  });

  await putItem('favorites', {
    id: uid(),
    name: 'Куриная грудка с рисом',
    weight: 300,
    calories: 440,
    protein: 42,
    fat: 8,
    carbs: 48
  });

  await putItem('meals', {
    id: uid(),
    date: today,
    category: 'breakfast',
    name: 'Овсянка с ягодами',
    weight: 250,
    calories: 320,
    protein: 11,
    fat: 7,
    carbs: 54
  });

  await putItem('tasks', {
    id: uid(),
    title: 'Настроить LifeOS на iPhone через Safari',
    priority: 'high',
    dueDate: today,
    completed: false,
    completedAt: null,
    subtasks: [
      { id: uid(), title: 'Открыть приложение в Safari', done: true },
      { id: uid(), title: 'Нажать «Поделиться» → «На экран Домой»', done: false }
    ]
  });
}
