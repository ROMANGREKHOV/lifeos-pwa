import { getAll, getSetting, putItem, setSetting } from './db.js';
import {
  launchConfetti,
  playAdd,
  playClick,
  playTimerCue,
  setAmbientVolume,
  startAmbientSound,
  stopAmbientSound,
  unlockAudio
} from './fx.js';
import { escapeHtml, toISODate, uid } from './utils.js';

const WORKOUT_PRESETS = {
  gym: {
    label: 'Тренажёрный зал',
    prepSec: 5,
    workSec: 45,
    transitionSec: 20,
    restSec: 60,
    rounds: 6,
    warningSec: 5,
    infiniteMode: false
  },
  circuit: {
    label: 'Круговая',
    prepSec: 5,
    workSec: 40,
    transitionSec: 25,
    restSec: 90,
    rounds: 4,
    warningSec: 5,
    infiniteMode: false
  },
  tabata: {
    label: 'Табата / HIIT',
    prepSec: 5,
    workSec: 20,
    transitionSec: 0,
    restSec: 10,
    rounds: 8,
    warningSec: 3,
    infiniteMode: false
  }
};

const STUDY_PRESETS = {
  sprint: { label: 'Быстрый старт 15/3', focusMin: 15, shortBreakMin: 3, longBreakMin: 10, cyclesBeforeLong: 4 },
  pomodoro: { label: 'Pomodoro 25/5', focusMin: 25, shortBreakMin: 5, longBreakMin: 15, cyclesBeforeLong: 4 },
  deep: { label: 'Deep Work 50/10', focusMin: 50, shortBreakMin: 10, longBreakMin: 20, cyclesBeforeLong: 3 }
};

const DEFAULT_WORKOUT_CONFIG = {
  preset: 'gym',
  prepSec: 5,
  workSec: 45,
  transitionSec: 20,
  restSec: 60,
  rounds: 6,
  warningSec: 5,
  infiniteMode: false,
  exercises: [
    'Жим в тренажёре',
    'Тяга верхнего блока',
    'Разгибания ног',
    'Сгибания рук',
    'Планка'
  ],
  soundVolume: 0.65,
  timerSoundOn: true,
  vibrateOn: true,
  keepScreenAwake: true
};

const DEFAULT_STUDY_CONFIG = {
  preset: 'pomodoro',
  focusMin: 25,
  shortBreakMin: 5,
  longBreakMin: 15,
  cyclesBeforeLong: 4,
  autoContinue: true,
  ambientMode: 'off',
  ambientVolume: 0.35,
  soundVolume: 0.6,
  timerSoundOn: true,
  keepScreenAwake: true,
  focusGoal: '',
  distractions: []
};

const PHASE_META = {
  prep: { label: 'Подготовка', color: '#fbbf24', badgeCls: 'phase-prep' },
  work: { label: 'Упражнение', color: '#f472b6', badgeCls: 'phase-work' },
  transition: { label: 'Переход на тренажёр', color: '#38bdf8', badgeCls: 'phase-transition' },
  rest: { label: 'Отдых', color: '#34d399', badgeCls: 'phase-rest' },
  study_focus: { label: 'Концентрация', color: '#f472b6', badgeCls: 'phase-work' },
  study_short_break: { label: 'Короткий перерыв', color: '#34d399', badgeCls: 'phase-rest' },
  study_long_break: { label: 'Большой перерыв', color: '#38bdf8', badgeCls: 'phase-transition' }
};

const RING_RADIUS = 76;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
const BASE_DOC_TITLE = 'LifeOS — Личный планировщик';

function formatClock(totalSeconds) {
  const safe = Math.max(0, Math.ceil(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function clampInt(val, min, max, fallback) {
  const n = Math.round(Number(val));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function createTimerModule({ showToast }) {
  const state = {
    mode: 'workout', // 'workout' | 'study'
    loaded: false,
    workout: { ...DEFAULT_WORKOUT_CONFIG },
    study: { ...DEFAULT_STUDY_CONFIG },
    studyStats: { date: toISODate(), sessions: 0, focusMinutes: 0 },
    activeTasks: [],
    zenMode: false,

    // Live engine state
    running: false,
    phase: 'work', // current phase key
    round: 1,
    studyCycle: 1,
    totalDurationSec: 45,
    remainingSec: 45,
    phaseEndAt: null,
    elapsedTotalSec: 0,
    lastTickAt: null,
    warnedInPhase: false,
    finished: false
  };

  let containerRef = null;
  let tickInterval = null;
  let wakeLockSentinel = null;

  async function loadPersistedState() {
    if (state.loaded) {
      await refreshTasks();
      return;
    }

    const [savedMode, savedWorkout, savedStudy, savedStats] = await Promise.all([
      getSetting('timerActiveMode', 'workout'),
      getSetting('timerWorkoutConfig', null),
      getSetting('timerStudyConfig', null),
      getSetting('timerStudyStats', null)
    ]);

    state.mode = savedMode === 'study' ? 'study' : 'workout';

    if (savedWorkout && typeof savedWorkout === 'object') {
      state.workout = {
        ...DEFAULT_WORKOUT_CONFIG,
        ...savedWorkout,
        exercises: Array.isArray(savedWorkout.exercises)
          ? savedWorkout.exercises
          : [...DEFAULT_WORKOUT_CONFIG.exercises]
      };
    }

    if (savedStudy && typeof savedStudy === 'object') {
      state.study = {
        ...DEFAULT_STUDY_CONFIG,
        ...savedStudy,
        distractions: Array.isArray(savedStudy.distractions) ? savedStudy.distractions : []
      };
    }

    const today = toISODate();
    if (savedStats && savedStats.date === today) {
      state.studyStats = {
        date: today,
        sessions: Number(savedStats.sessions) || 0,
        focusMinutes: Number(savedStats.focusMinutes) || 0
      };
    } else {
      state.studyStats = { date: today, sessions: 0, focusMinutes: 0 };
    }

    await refreshTasks();
    resetEngineToIdle();
    state.loaded = true;
  }

  async function refreshTasks() {
    const tasks = await getAll('tasks');
    state.activeTasks = tasks.filter((t) => !t.completed);
  }

  function saveWorkoutConfig() {
    return setSetting('timerWorkoutConfig', state.workout);
  }

  function saveStudyConfig() {
    return setSetting('timerStudyConfig', state.study);
  }

  function saveStudyStats() {
    return setSetting('timerStudyStats', state.studyStats);
  }

  function getExerciseName(roundNum) {
    const list = state.workout.exercises;
    if (!list || !list.length) return `Подход ${roundNum}`;
    return list[(roundNum - 1) % list.length];
  }

  function getInitialWorkoutPhase() {
    const w = state.workout;
    if (w.prepSec > 0) return { phase: 'prep', duration: w.prepSec };
    return { phase: 'work', duration: w.workSec };
  }

  function resetEngineToIdle() {
    stopTickLoop();
    stopAmbientSound();
    releaseWakeLock();
    state.running = false;
    state.finished = false;
    state.warnedInPhase = false;
    state.elapsedTotalSec = 0;
    state.phaseEndAt = null;
    state.lastTickAt = null;

    if (state.mode === 'workout') {
      state.round = 1;
      const init = getInitialWorkoutPhase();
      state.phase = init.phase;
      state.totalDurationSec = init.duration;
      state.remainingSec = init.duration;
    } else {
      state.studyCycle = 1;
      state.phase = 'study_focus';
      state.totalDurationSec = state.study.focusMin * 60;
      state.remainingSec = state.totalDurationSec;
    }

    document.title = BASE_DOC_TITLE;
    updateSidebarBadge();
  }

  function getNextPhaseDescriptor() {
    if (state.mode === 'workout') {
      const w = state.workout;
      const hasMoreRounds = w.infiniteMode || state.round < w.rounds;

      if (state.phase === 'prep') {
        return {
          phase: 'work',
          round: state.round,
          duration: w.workSec,
          cue: 'work',
          label: getExerciseName(state.round)
        };
      }

      if (state.phase === 'work') {
        if (!hasMoreRounds) {
          return { phase: 'complete', cue: 'complete', label: 'Тренировка завершена' };
        }
        if (w.transitionSec > 0) {
          return {
            phase: 'transition',
            round: state.round,
            duration: w.transitionSec,
            cue: 'transition',
            label: `Переход → ${getExerciseName(state.round + 1)}`
          };
        }
        if (w.restSec > 0) {
          return {
            phase: 'rest',
            round: state.round,
            duration: w.restSec,
            cue: 'rest',
            label: `Отдых перед: ${getExerciseName(state.round + 1)}`
          };
        }
        return {
          phase: 'work',
          round: state.round + 1,
          duration: w.workSec,
          cue: 'work',
          label: getExerciseName(state.round + 1)
        };
      }

      if (state.phase === 'transition') {
        if (w.restSec > 0) {
          return {
            phase: 'rest',
            round: state.round,
            duration: w.restSec,
            cue: 'rest',
            label: `Отдых перед: ${getExerciseName(state.round + 1)}`
          };
        }
        return {
          phase: 'work',
          round: state.round + 1,
          duration: w.workSec,
          cue: 'work',
          label: getExerciseName(state.round + 1)
        };
      }

      if (state.phase === 'rest') {
        return {
          phase: 'work',
          round: state.round + 1,
          duration: w.workSec,
          cue: 'work',
          label: getExerciseName(state.round + 1)
        };
      }
    } else {
      const s = state.study;
      if (state.phase === 'study_focus') {
        const isLong = state.studyCycle % s.cyclesBeforeLong === 0;
        return {
          phase: isLong ? 'study_long_break' : 'study_short_break',
          cycle: state.studyCycle,
          duration: (isLong ? s.longBreakMin : s.shortBreakMin) * 60,
          cue: 'break',
          label: isLong ? 'Большой перерыв' : 'Короткий перерыв'
        };
      }
      return {
        phase: 'study_focus',
        cycle: state.studyCycle + 1,
        duration: s.focusMin * 60,
        cue: 'work',
        label: `Фокус-блок #${state.studyCycle + 1}`
      };
    }

    return null;
  }

  function triggerVibration(pattern) {
    const enabled = state.mode === 'workout' ? state.workout.vibrateOn : true;
    if (enabled && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  }

  function playModeCue(cue) {
    const cfg = state.mode === 'workout' ? state.workout : state.study;
    if (!cfg.timerSoundOn) return;
    playTimerCue(cue, cfg.soundVolume);
  }

  async function acquireWakeLock() {
    const cfg = state.mode === 'workout' ? state.workout : state.study;
    if (!cfg.keepScreenAwake) return;
    if (!('wakeLock' in navigator)) return;
    try {
      if (!wakeLockSentinel) {
        wakeLockSentinel = await navigator.wakeLock.request('screen');
        wakeLockSentinel.addEventListener('release', () => {
          wakeLockSentinel = null;
        });
      }
    } catch {
      // Silently ignore if browser denies wakeLock
    }
  }

  function releaseWakeLock() {
    if (wakeLockSentinel) {
      wakeLockSentinel.release().catch(() => {});
      wakeLockSentinel = null;
    }
  }

  function startTickLoop() {
    stopTickLoop();
    tickInterval = setInterval(onTick, 200);
  }

  function stopTickLoop() {
    if (tickInterval) {
      clearInterval(tickInterval);
      tickInterval = null;
    }
  }

  function startOrResume() {
    unlockAudio();
    if (state.finished) {
      resetEngineToIdle();
    }
    if (state.running) return;

    const now = Date.now();
    state.running = true;
    state.lastTickAt = now;
    state.phaseEndAt = now + state.remainingSec * 1000;

    if (state.elapsedTotalSec === 0 && (state.phase === 'work' || state.phase === 'study_focus')) {
      playModeCue('work');
    } else {
      playClick();
    }

    if (state.mode === 'study' && state.phase === 'study_focus' && state.study.ambientMode !== 'off') {
      startAmbientSound(state.study.ambientMode, state.study.ambientVolume);
    }

    acquireWakeLock();
    startTickLoop();
    updateLiveDOM();
    updateControlButtons();
    updateSidebarBadge();
  }

  function pauseTimer() {
    if (!state.running) return;
    const now = Date.now();
    if (state.phaseEndAt) {
      state.remainingSec = Math.max(0, (state.phaseEndAt - now) / 1000);
    }
    state.running = false;
    state.phaseEndAt = null;
    state.lastTickAt = null;
    stopTickLoop();
    stopAmbientSound();
    releaseWakeLock();
    document.title = BASE_DOC_TITLE;
    playClick();
    updateLiveDOM();
    updateControlButtons();
    updateSidebarBadge();
  }

  function addExtraTime(seconds = 15) {
    const now = Date.now();
    state.remainingSec = Math.max(1, state.remainingSec + seconds);
    state.totalDurationSec = Math.max(state.totalDurationSec, Math.ceil(state.remainingSec));
    if (state.running) {
      state.phaseEndAt = now + state.remainingSec * 1000;
    }
    const warningThreshold = state.mode === 'workout' ? state.workout.warningSec : 0;
    if (state.remainingSec > warningThreshold) {
      state.warnedInPhase = false;
    }
    playClick();
    updateLiveDOM();
  }

  function advancePhase(manualSkip = false) {
    const wasStudyFocus = state.mode === 'study' && state.phase === 'study_focus';
    const next = getNextPhaseDescriptor();
    if (!next) return;

    if (next.phase === 'complete') {
      state.running = false;
      state.finished = true;
      state.remainingSec = 0;
      state.phaseEndAt = null;
      stopTickLoop();
      stopAmbientSound();
      releaseWakeLock();
      document.title = BASE_DOC_TITLE;
      playModeCue('complete');
      triggerVibration([140, 80, 180]);
      launchConfetti();
      showToast('Тренировка завершена! Отличная работа 💪', 'success');
      updateLiveDOM();
      updateControlButtons();
      updateSidebarBadge();
      return;
    }

    if (wasStudyFocus && !manualSkip) {
      const today = toISODate();
      if (state.studyStats.date !== today) {
        state.studyStats = { date: today, sessions: 0, focusMinutes: 0 };
      }
      state.studyStats.sessions += 1;
      state.studyStats.focusMinutes += state.study.focusMin;
      saveStudyStats();
      showToast(`Фокус-сессия завершена (+${state.study.focusMin} мин)`, 'success');
      updateStudyStatsDOM();
    }

    state.phase = next.phase;
    if (next.round !== undefined) state.round = next.round;
    if (next.cycle !== undefined) state.studyCycle = next.cycle;
    state.totalDurationSec = Math.max(1, next.duration);
    state.remainingSec = state.totalDurationSec;
    state.warnedInPhase = false;

    if (!manualSkip) {
      playModeCue(next.cue);
      triggerVibration(next.phase === 'work' ? [120, 60, 120] : [90]);
    } else {
      playClick();
    }

    // Handle ambient sound across study focus / break
    if (state.mode === 'study') {
      if (state.phase === 'study_focus' && state.running && state.study.ambientMode !== 'off') {
        startAmbientSound(state.study.ambientMode, state.study.ambientVolume);
      } else {
        stopAmbientSound();
      }
    }

    const shouldKeepRunning = state.running && (state.mode === 'workout' || state.study.autoContinue || manualSkip);
    if (shouldKeepRunning) {
      state.phaseEndAt = Date.now() + state.remainingSec * 1000;
    } else {
      state.running = false;
      state.phaseEndAt = null;
      stopTickLoop();
      releaseWakeLock();
      document.title = BASE_DOC_TITLE;
    }

    updateLiveDOM();
    updateControlButtons();
    updateSidebarBadge();
  }

  function onTick() {
    if (!state.running || !state.phaseEndAt) return;
    const now = Date.now();
    if (state.lastTickAt) {
      state.elapsedTotalSec += (now - state.lastTickAt) / 1000;
    }
    state.lastTickAt = now;

    const rem = (state.phaseEndAt - now) / 1000;
    state.remainingSec = Math.max(0, rem);

    // Pre-end soft warning in workout mode so user can wrap up the exercise cleanly
    if (state.mode === 'workout' && !state.warnedInPhase) {
      const warnSec = state.workout.warningSec;
      if (warnSec > 0 && state.totalDurationSec > warnSec + 2 && rem > 0 && rem <= warnSec) {
        state.warnedInPhase = true;
        playModeCue('warning');
        triggerVibration([45]);
      }
    }

    if (rem <= 0) {
      advancePhase(false);
      return;
    }

    updateLiveDOM();
  }

  function getPhaseSubtitle() {
    if (state.finished) return 'Все подходы выполнены';
    if (state.mode === 'workout') {
      if (state.phase === 'prep') return `Приготовься: ${getExerciseName(state.round)}`;
      if (state.phase === 'work') return getExerciseName(state.round);
      if (state.phase === 'transition') {
        return `Переходи на: ${getExerciseName(state.round + 1)}`;
      }
      if (state.phase === 'rest') {
        return `Дыши глубже · Следом: ${getExerciseName(state.round + 1)}`;
      }
    } else {
      if (state.phase === 'study_focus') {
        return state.study.focusGoal.trim()
          ? `Цель: ${state.study.focusGoal.trim()}`
          : 'Глубокая концентрация без отвлечений';
      }
      return 'Отдохни от экрана, попей воды, разомнись';
    }
    return '';
  }

  function updateSidebarBadge() {
    const pill = document.getElementById('sidebar-timer-pill');
    if (!pill) return;
    if (state.running) {
      pill.textContent = formatClock(state.remainingSec);
      pill.hidden = false;
    } else {
      pill.hidden = true;
    }
  }

  function updateLiveDOM() {
    const meta = PHASE_META[state.phase] || PHASE_META.work;
    const clockText = formatClock(state.remainingSec);

    if (state.running) {
      document.title = `${clockText} · ${meta.label} — LifeOS`;
    }
    updateSidebarBadge();

    if (!containerRef) return;

    const clockEl = containerRef.querySelector('#timer-clock');
    if (clockEl) clockEl.textContent = clockText;

    const ringEl = containerRef.querySelector('#timer-ring-progress');
    if (ringEl) {
      const ratio = state.totalDurationSec > 0
        ? Math.max(0, Math.min(1, state.remainingSec / state.totalDurationSec))
        : 0;
      const offset = RING_CIRCUMFERENCE * (1 - ratio);
      ringEl.style.strokeDashoffset = String(offset);
      ringEl.style.stroke = state.finished ? '#34d399' : meta.color;
    }

    const badgeEl = containerRef.querySelector('#timer-phase-badge');
    if (badgeEl) {
      badgeEl.textContent = state.finished ? 'Финиш' : meta.label;
      badgeEl.className = `timer-phase-badge ${state.finished ? 'phase-rest' : meta.badgeCls}`;
    }

    const titleEl = containerRef.querySelector('#timer-phase-title');
    if (titleEl) titleEl.textContent = getPhaseSubtitle();

    const roundEl = containerRef.querySelector('#timer-round-label');
    if (roundEl) {
      if (state.mode === 'workout') {
        const totalLabel = state.workout.infiniteMode ? '∞' : state.workout.rounds;
        roundEl.textContent = `Подход ${state.round} / ${totalLabel}`;
      } else {
        roundEl.textContent = `Цикл ${state.studyCycle} · Длинный перерыв каждые ${state.study.cyclesBeforeLong}`;
      }
    }

    const elapsedEl = containerRef.querySelector('#timer-total-elapsed');
    if (elapsedEl) {
      elapsedEl.textContent = `Прошло: ${formatClock(state.elapsedTotalSec)}`;
    }

    const nextEl = containerRef.querySelector('#timer-next-info');
    if (nextEl) {
      const next = getNextPhaseDescriptor();
      nextEl.textContent = state.finished
        ? 'Нажми «Сброс» или «Старт» для нового круга'
        : next
          ? `Далее: ${next.label}${next.duration ? ` (${formatClock(next.duration)})` : ''}`
          : '';
    }

    // Highlight active workout exercise row if rendered
    const exRows = containerRef.querySelectorAll('[data-ex-index]');
    exRows.forEach((row) => {
      const idx = Number(row.dataset.exIndex);
      const listLen = state.workout.exercises.length || 1;
      const activeIdx = (state.round - 1) % listLen;
      row.classList.toggle('active-ex', state.mode === 'workout' && !state.finished && idx === activeIdx);
    });
  }

  function updateControlButtons() {
    if (!containerRef) return;
    const toggleBtn = containerRef.querySelector('#timer-toggle-btn');
    if (toggleBtn) {
      if (state.running) {
        toggleBtn.textContent = '⏸ Пауза';
        toggleBtn.classList.remove('btn-primary');
        toggleBtn.classList.add('btn-secondary');
      } else {
        toggleBtn.textContent = state.elapsedTotalSec > 0 && !state.finished ? '▶ Продолжить' : '▶ Старт';
        toggleBtn.classList.add('btn-primary');
        toggleBtn.classList.remove('btn-secondary');
      }
    }

    const stageCard = containerRef.querySelector('#timer-stage-card');
    if (stageCard) {
      stageCard.classList.toggle('is-running', state.running);
    }
  }

  function updateStudyStatsDOM() {
    if (!containerRef) return;
    const sessionsEl = containerRef.querySelector('#study-sessions-count');
    const minutesEl = containerRef.querySelector('#study-minutes-count');
    if (sessionsEl) sessionsEl.textContent = String(state.studyStats.sessions);
    if (minutesEl) minutesEl.textContent = `${state.studyStats.focusMinutes} мин`;
  }

  function toggleZenMode(forceVal = null) {
    state.zenMode = forceVal !== null ? Boolean(forceVal) : !state.zenMode;
    document.body.classList.toggle('timer-zen-active', state.zenMode);
    if (containerRef) {
      const zenBtn = containerRef.querySelector('#btn-toggle-zen');
      if (zenBtn) zenBtn.textContent = state.zenMode ? '✕ Выйти из Дзен' : '⛶ Режим фокуса';
    }
  }

  async function render(container) {
    containerRef = container;
    await loadPersistedState();

    const meta = PHASE_META[state.phase] || PHASE_META.work;
    const ratio = state.totalDurationSec > 0
      ? Math.max(0, Math.min(1, state.remainingSec / state.totalDurationSec))
      : 0;
    const initialOffset = RING_CIRCUMFERENCE * (1 - ratio);

    container.innerHTML = `
      <div class="hero-banner hero-banner--timer">
        <img class="hero-banner-img" src="./assets/hero-timer.jpg" alt="" />
        <div class="hero-banner-overlay"></div>
        <div class="hero-banner-content">
          <div>
            <div class="hero-kicker">03 / FOCUS & INTERVALS</div>
            <h1 class="hero-title">Таймер</h1>
            <p class="hero-sub">Непрерывные интервалы для зала и глубокий фокус без сбивания мыслей</p>
          </div>
          <div class="hero-actions">
            <div class="segmented-control" role="tablist" aria-label="Режим таймера">
              <button class="segmented-btn ${state.mode === 'workout' ? 'active' : ''}" data-timer-mode="workout" type="button">🏋️ Тренировка</button>
              <button class="segmented-btn ${state.mode === 'study' ? 'active' : ''}" data-timer-mode="study" type="button">🎓 Учёба</button>
            </div>
            ${state.mode === 'study'
              ? `<button class="btn btn-secondary btn-sm" id="btn-toggle-zen" type="button">${state.zenMode ? '✕ Выйти из Дзен' : '⛶ Режим фокуса'}</button>`
              : ''}
          </div>
        </div>
      </div>

      <div class="timer-workspace">
        <!-- Main Clock Stage -->
        <section class="card timer-stage-card ${state.running ? 'is-running' : ''} reveal-item" id="timer-stage-card">
          <div class="timer-stage-top">
            <span class="timer-phase-badge ${state.finished ? 'phase-rest' : meta.badgeCls}" id="timer-phase-badge">
              ${state.finished ? 'Финиш' : meta.label}
            </span>
            <span class="timer-round-label" id="timer-round-label"></span>
          </div>

          <div class="timer-ring-wrap">
            <svg class="timer-ring-svg" width="176" height="176" viewBox="0 0 180 180" fill="none" aria-hidden="true">
              <circle class="timer-ring-bg" cx="90" cy="90" r="${RING_RADIUS}" fill="none"></circle>
              <circle
                class="timer-ring-progress"
                id="timer-ring-progress"
                cx="90"
                cy="90"
                r="${RING_RADIUS}"
                fill="none"
                stroke="${state.finished ? '#34d399' : meta.color}"
                stroke-dasharray="${RING_CIRCUMFERENCE}"
                stroke-dashoffset="${initialOffset}"
              ></circle>
            </svg>
            <div class="timer-ring-center">
              <div class="timer-clock" id="timer-clock">${formatClock(state.remainingSec)}</div>
              <div class="timer-elapsed" id="timer-total-elapsed">Прошло: ${formatClock(state.elapsedTotalSec)}</div>
            </div>
          </div>

          <div class="timer-phase-title" id="timer-phase-title">${escapeHtml(getPhaseSubtitle())}</div>
          <div class="timer-next-info" id="timer-next-info"></div>

          <div class="timer-controls">
            <button class="btn ${state.running ? 'btn-secondary' : 'btn-primary'}" id="timer-toggle-btn" type="button">
              ${state.running ? '⏸ Пауза' : state.elapsedTotalSec > 0 && !state.finished ? '▶ Продолжить' : '▶ Старт'}
            </button>
            <button class="btn btn-secondary" id="timer-plus15-btn" type="button">+15с</button>
            <button class="btn btn-secondary" id="timer-skip-btn" type="button" title="Следующая фаза">⏭ Далее</button>
            <button class="btn btn-danger btn-sm" id="timer-reset-btn" type="button">↺ Сброс</button>
          </div>

          ${state.mode === 'study' ? renderStudyQuickAnchor() : ''}
        </section>

        <!-- Mode Controls & Queue -->
        <div class="timer-side-panel">
          ${state.mode === 'workout' ? renderWorkoutPanel() : renderStudyPanel()}
        </div>
      </div>
    `;

    bindEvents(container);
    updateLiveDOM();
    updateControlButtons();
  }

  function renderStudyQuickAnchor() {
    return `
      <div class="study-zen-anchor">
        <div class="form-group" style="margin-bottom:10px;">
          <label class="form-label" for="study-goal-input">Якорь внимания (1 задача сейчас)</label>
          <div class="study-goal-row">
            <input
              class="form-control"
              id="study-goal-input"
              type="text"
              placeholder="Например: Прочитать главу 3 и решить 2 задачи"
              value="${escapeHtml(state.study.focusGoal)}"
            />
            ${state.activeTasks.length
              ? `<select class="form-control study-task-picker" id="study-task-picker" aria-label="Выбрать из задач">
                  <option value="">Из задач…</option>
                  ${state.activeTasks.map((t) => `<option value="${escapeHtml(t.title)}">${escapeHtml(t.title)}</option>`).join('')}
                </select>`
              : ''}
          </div>
        </div>
        <form id="distraction-form" class="distraction-form">
          <input
            class="form-control"
            id="distraction-input"
            type="text"
            placeholder="💡 Пришла левая мысль? Припаркуй сюда и не отвлекайся (Enter)"
          />
          <button class="btn btn-secondary btn-sm" type="submit">Припарковать</button>
        </form>
      </div>
    `;
  }

  function renderWorkoutPanel() {
    const w = state.workout;
    return `
      <section class="card reveal-item">
        <div class="timer-panel-head">
          <h3>Режим и интервалы</h3>
          <button class="btn btn-secondary btn-sm" id="btn-test-cue" type="button">🔔 Тест звука</button>
        </div>

        <div class="preset-chips">
          ${Object.entries(WORKOUT_PRESETS).map(([key, p]) => `
            <button class="preset-chip ${w.preset === key ? 'active' : ''}" data-workout-preset="${key}" type="button">
              ${escapeHtml(p.label)}
            </button>
          `).join('')}
        </div>

        <div class="form-row" style="margin-top:14px;">
          <div class="form-group">
            <label class="form-label" for="wk-work">Упражнение (сек)</label>
            <input class="form-control" id="wk-work" type="number" min="5" max="3600" value="${w.workSec}" />
          </div>
          <div class="form-group">
            <label class="form-label" for="wk-transition">Переход на тренажёр (сек)</label>
            <input class="form-control" id="wk-transition" type="number" min="0" max="600" value="${w.transitionSec}" />
          </div>
        </div>

        <div class="form-row-3">
          <div class="form-group">
            <label class="form-label" for="wk-rest">Отдых (сек)</label>
            <input class="form-control" id="wk-rest" type="number" min="0" max="600" value="${w.restSec}" />
          </div>
          <div class="form-group">
            <label class="form-label" for="wk-prep">Старт-пауза (сек)</label>
            <input class="form-control" id="wk-prep" type="number" min="0" max="60" value="${w.prepSec}" />
          </div>
          <div class="form-group">
            <label class="form-label" for="wk-warn">Сигнал за (сек)</label>
            <input class="form-control" id="wk-warn" type="number" min="0" max="30" value="${w.warningSec}" />
          </div>
        </div>

        <div class="form-row" style="align-items:end;">
          <div class="form-group">
            <label class="form-label" for="wk-rounds">Подходов / кругов</label>
            <input class="form-control" id="wk-rounds" type="number" min="1" max="50" value="${w.rounds}" ${w.infiniteMode ? 'disabled' : ''} />
          </div>
          <div class="form-group">
            <label class="timer-switch-row">
              <input type="checkbox" id="wk-infinite" ${w.infiniteMode ? 'checked' : ''} />
              <span>∞ Бесконечный цикл</span>
            </label>
          </div>
        </div>

        <div class="timer-audio-box">
          <div class="timer-slider-row">
            <label class="form-label" for="wk-vol">Громкость сигналов (${Math.round(w.soundVolume * 100)}%)</label>
            <input id="wk-vol" type="range" min="0.1" max="1" step="0.05" value="${w.soundVolume}" />
          </div>
          <div class="timer-toggles-row">
            <label class="timer-switch-row">
              <input type="checkbox" id="wk-sound-on" ${w.timerSoundOn ? 'checked' : ''} />
              <span>Мягкий звук</span>
            </label>
            <label class="timer-switch-row">
              <input type="checkbox" id="wk-vibrate" ${w.vibrateOn ? 'checked' : ''} />
              <span>Вибрация</span>
            </label>
            <label class="timer-switch-row">
              <input type="checkbox" id="wk-wakelock" ${w.keepScreenAwake ? 'checked' : ''} />
              <span>Не гасить экран</span>
            </label>
          </div>
        </div>
      </section>

      <section class="card reveal-item">
        <div class="timer-panel-head">
          <h3>Очередь упражнений</h3>
          <span class="badge" style="background:var(--accent-soft);color:var(--accent);">${w.exercises.length} шт</span>
        </div>
        <p class="settings-desc" style="margin-bottom:12px;">Таймер будет сам переключаться на следующее упражнение после перехода и отдыха.</p>

        <form id="exercise-add-form" class="distraction-form" style="margin-bottom:12px;">
          <input class="form-control" id="exercise-name-input" type="text" placeholder="Добавить упражнение (напр. Жим ногами)" />
          <button class="btn btn-primary btn-sm" type="submit">+ Добавить</button>
        </form>

        <div class="exercise-queue-list">
          ${w.exercises.length
            ? w.exercises.map((name, idx) => `
              <div class="exercise-queue-item" data-ex-index="${idx}">
                <span class="exercise-index">${idx + 1}</span>
                <span class="exercise-name">${escapeHtml(name)}</span>
                <button class="icon-btn" style="width:28px;height:28px;font-size:0.78rem;" data-del-ex="${idx}" type="button" aria-label="Удалить">✕</button>
              </div>
            `).join('')
            : `<p class="settings-desc" style="margin:0;">Список пуст — подходы будут нумероваться автоматически.</p>`
          }
        </div>
      </section>
    `;
  }

  function renderStudyPanel() {
    const s = state.study;
    return `
      <section class="card reveal-item">
        <div class="timer-panel-head">
          <h3>Режим концентрации</h3>
          <div class="study-stats-pills">
            <span class="badge" style="background:var(--accent-soft);color:var(--accent);">Сессий: <strong id="study-sessions-count">${state.studyStats.sessions}</strong></span>
            <span class="badge" style="background:var(--success-soft);color:var(--success);">Сегодня: <strong id="study-minutes-count">${state.studyStats.focusMinutes} мин</strong></span>
          </div>
        </div>

        <div class="preset-chips">
          ${Object.entries(STUDY_PRESETS).map(([key, p]) => `
            <button class="preset-chip ${s.preset === key ? 'active' : ''}" data-study-preset="${key}" type="button">
              ${escapeHtml(p.label)}
            </button>
          `).join('')}
        </div>

        <div class="form-row-3" style="margin-top:14px;">
          <div class="form-group">
            <label class="form-label" for="st-focus">Фокус (мин)</label>
            <input class="form-control" id="st-focus" type="number" min="1" max="120" value="${s.focusMin}" />
          </div>
          <div class="form-group">
            <label class="form-label" for="st-short">Перерыв (мин)</label>
            <input class="form-control" id="st-short" type="number" min="1" max="60" value="${s.shortBreakMin}" />
          </div>
          <div class="form-group">
            <label class="form-label" for="st-long">Длинный (мин)</label>
            <input class="form-control" id="st-long" type="number" min="1" max="60" value="${s.longBreakMin}" />
          </div>
        </div>

        <div class="form-row" style="align-items:center;">
          <div class="form-group">
            <label class="form-label" for="st-cycles">Длинный перерыв каждые</label>
            <input class="form-control" id="st-cycles" type="number" min="2" max="8" value="${s.cyclesBeforeLong}" />
          </div>
          <div class="form-group" style="margin-top:10px;">
            <label class="timer-switch-row">
              <input type="checkbox" id="st-auto" ${s.autoContinue ? 'checked' : ''} />
              <span>Автопереход к перерыву</span>
            </label>
            <label class="timer-switch-row" style="margin-top:8px;">
              <input type="checkbox" id="st-wakelock" ${s.keepScreenAwake ? 'checked' : ''} />
              <span>Не гасить экран</span>
            </label>
          </div>
        </div>

        <div class="timer-audio-box">
          <div class="form-label" style="margin-bottom:8px;">Фоновый звук для фокуса (оффлайн)</div>
          <div class="preset-chips" style="margin-bottom:12px;">
            <button class="preset-chip ${s.ambientMode === 'off' ? 'active' : ''}" data-ambient="off" type="button">🔇 Выкл</button>
            <button class="preset-chip ${s.ambientMode === 'brown' ? 'active' : ''}" data-ambient="brown" type="button">🌊 Коричневый шум</button>
            <button class="preset-chip ${s.ambientMode === 'pink' ? 'active' : ''}" data-ambient="pink" type="button">🌧️ Дождь</button>
            <button class="preset-chip ${s.ambientMode === 'drone' ? 'active' : ''}" data-ambient="drone" type="button">🎧 Фокус-дрон</button>
          </div>
          <div class="timer-slider-row">
            <label class="form-label" for="st-amb-vol">Громкость фона (${Math.round(s.ambientVolume * 100)}%)</label>
            <input id="st-amb-vol" type="range" min="0.05" max="1" step="0.05" value="${s.ambientVolume}" />
          </div>
        </div>
      </section>

      <section class="card reveal-item">
        <div class="timer-panel-head">
          <h3>Парковка мыслей</h3>
          <span class="badge" style="background:var(--warning-soft);color:var(--warning);">${s.distractions.length}</span>
        </div>
        <p class="settings-desc" style="margin-bottom:12px;">Отвлекающие мысли копятся здесь, чтобы ты не уходил из учёбы. После сессии перенеси нужное в задачи.</p>

        <div class="exercise-queue-list">
          ${s.distractions.length
            ? s.distractions.map((item) => `
              <div class="exercise-queue-item">
                <span class="exercise-name">${escapeHtml(item.text)}</span>
                <div class="event-actions">
                  <button class="btn btn-secondary btn-sm" style="padding:5px 10px;font-size:0.74rem;" data-promote-dist="${escapeHtml(item.id)}" type="button">→ В задачи</button>
                  <button class="icon-btn" style="width:28px;height:28px;font-size:0.78rem;" data-del-dist="${escapeHtml(item.id)}" type="button" aria-label="Удалить">✕</button>
                </div>
              </div>
            `).join('')
            : `<p class="settings-desc" style="margin:0;">Пока пусто — фокус чистый.</p>`
          }
        </div>
      </section>
    `;
  }

  function bindEvents(container) {
    // Mode switch
    container.querySelectorAll('[data-timer-mode]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const nextMode = btn.dataset.timerMode;
        if (nextMode === state.mode) return;
        playClick();
        if (state.zenMode) toggleZenMode(false);
        state.mode = nextMode;
        await setSetting('timerActiveMode', nextMode);
        resetEngineToIdle();
        render(container);
      });
    });

    // Zen mode
    container.querySelector('#btn-toggle-zen')?.addEventListener('click', () => {
      playClick();
      toggleZenMode();
    });

    // Main controls
    container.querySelector('#timer-toggle-btn')?.addEventListener('click', () => {
      if (state.running) pauseTimer();
      else startOrResume();
    });

    container.querySelector('#timer-plus15-btn')?.addEventListener('click', () => addExtraTime(15));
    container.querySelector('#timer-skip-btn')?.addEventListener('click', () => advancePhase(true));
    container.querySelector('#timer-reset-btn')?.addEventListener('click', () => {
      playClick();
      resetEngineToIdle();
      updateLiveDOM();
      updateControlButtons();
    });

    if (state.mode === 'workout') {
      bindWorkoutEvents(container);
    } else {
      bindStudyEvents(container);
    }
  }

  function bindWorkoutEvents(container) {
    container.querySelector('#btn-test-cue')?.addEventListener('click', () => {
      unlockAudio();
      playTimerCue('transition', state.workout.soundVolume);
      showToast('Мягкий сигнал перехода', 'info');
    });

    container.querySelectorAll('[data-workout-preset]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const key = btn.dataset.workoutPreset;
        const preset = WORKOUT_PRESETS[key];
        if (!preset) return;
        playClick();
        Object.assign(state.workout, { ...preset, preset: key });
        await saveWorkoutConfig();
        if (!state.running) resetEngineToIdle();
        render(container);
      });
    });

    const syncWorkoutNumeric = async () => {
      state.workout.preset = 'custom';
      state.workout.workSec = clampInt(container.querySelector('#wk-work').value, 5, 3600, 45);
      state.workout.transitionSec = clampInt(container.querySelector('#wk-transition').value, 0, 600, 20);
      state.workout.restSec = clampInt(container.querySelector('#wk-rest').value, 0, 600, 60);
      state.workout.prepSec = clampInt(container.querySelector('#wk-prep').value, 0, 60, 5);
      state.workout.warningSec = clampInt(container.querySelector('#wk-warn').value, 0, 30, 5);
      state.workout.rounds = clampInt(container.querySelector('#wk-rounds').value, 1, 50, 6);
      await saveWorkoutConfig();
      if (!state.running && state.elapsedTotalSec === 0) {
        resetEngineToIdle();
        updateLiveDOM();
      }
      container.querySelectorAll('[data-workout-preset]').forEach((c) => c.classList.remove('active'));
    };

    ['#wk-work', '#wk-transition', '#wk-rest', '#wk-prep', '#wk-warn', '#wk-rounds'].forEach((sel) => {
      container.querySelector(sel)?.addEventListener('change', syncWorkoutNumeric);
    });

    container.querySelector('#wk-infinite')?.addEventListener('change', async (e) => {
      state.workout.infiniteMode = e.target.checked;
      const roundsInput = container.querySelector('#wk-rounds');
      if (roundsInput) roundsInput.disabled = state.workout.infiniteMode;
      await saveWorkoutConfig();
      updateLiveDOM();
    });

    container.querySelector('#wk-vol')?.addEventListener('input', async (e) => {
      state.workout.soundVolume = Number(e.target.value) || 0.65;
      const label = container.querySelector('label[for="wk-vol"]');
      if (label) label.textContent = `Громкость сигналов (${Math.round(state.workout.soundVolume * 100)}%)`;
      await saveWorkoutConfig();
    });

    container.querySelector('#wk-sound-on')?.addEventListener('change', async (e) => {
      state.workout.timerSoundOn = e.target.checked;
      await saveWorkoutConfig();
    });

    container.querySelector('#wk-vibrate')?.addEventListener('change', async (e) => {
      state.workout.vibrateOn = e.target.checked;
      await saveWorkoutConfig();
    });

    container.querySelector('#wk-wakelock')?.addEventListener('change', async (e) => {
      state.workout.keepScreenAwake = e.target.checked;
      if (!e.target.checked) releaseWakeLock();
      else if (state.running) acquireWakeLock();
      await saveWorkoutConfig();
    });

    container.querySelector('#exercise-add-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = container.querySelector('#exercise-name-input');
      const name = input.value.trim();
      if (!name) return;
      state.workout.exercises.push(name);
      await saveWorkoutConfig();
      playAdd();
      render(container);
    });

    container.querySelectorAll('[data-del-ex]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const idx = Number(btn.dataset.delEx);
        state.workout.exercises.splice(idx, 1);
        await saveWorkoutConfig();
        playClick();
        render(container);
      });
    });
  }

  function bindStudyEvents(container) {
    container.querySelectorAll('[data-study-preset]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const key = btn.dataset.studyPreset;
        const preset = STUDY_PRESETS[key];
        if (!preset) return;
        playClick();
        Object.assign(state.study, { ...preset, preset: key });
        await saveStudyConfig();
        if (!state.running) resetEngineToIdle();
        render(container);
      });
    });

    const syncStudyNumeric = async () => {
      state.study.preset = 'custom';
      state.study.focusMin = clampInt(container.querySelector('#st-focus').value, 1, 120, 25);
      state.study.shortBreakMin = clampInt(container.querySelector('#st-short').value, 1, 60, 5);
      state.study.longBreakMin = clampInt(container.querySelector('#st-long').value, 1, 60, 15);
      state.study.cyclesBeforeLong = clampInt(container.querySelector('#st-cycles').value, 2, 8, 4);
      await saveStudyConfig();
      if (!state.running && state.elapsedTotalSec === 0) {
        resetEngineToIdle();
        updateLiveDOM();
      }
      container.querySelectorAll('[data-study-preset]').forEach((c) => c.classList.remove('active'));
    };

    ['#st-focus', '#st-short', '#st-long', '#st-cycles'].forEach((sel) => {
      container.querySelector(sel)?.addEventListener('change', syncStudyNumeric);
    });

    container.querySelector('#st-auto')?.addEventListener('change', async (e) => {
      state.study.autoContinue = e.target.checked;
      await saveStudyConfig();
    });

    container.querySelector('#st-wakelock')?.addEventListener('change', async (e) => {
      state.study.keepScreenAwake = e.target.checked;
      if (!e.target.checked) releaseWakeLock();
      else if (state.running) acquireWakeLock();
      await saveStudyConfig();
    });

    // Ambient soundscape
    container.querySelectorAll('[data-ambient]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const mode = btn.dataset.ambient;
        state.study.ambientMode = mode;
        await saveStudyConfig();
        container.querySelectorAll('[data-ambient]').forEach((b) => {
          b.classList.toggle('active', b.dataset.ambient === mode);
        });
        if (mode === 'off') {
          stopAmbientSound();
        } else {
          unlockAudio();
          startAmbientSound(mode, state.study.ambientVolume);
        }
      });
    });

    container.querySelector('#st-amb-vol')?.addEventListener('input', async (e) => {
      state.study.ambientVolume = Number(e.target.value) || 0.35;
      const label = container.querySelector('label[for="st-amb-vol"]');
      if (label) label.textContent = `Громкость фона (${Math.round(state.study.ambientVolume * 100)}%)`;
      setAmbientVolume(state.study.ambientVolume);
      await saveStudyConfig();
    });

    // Focus goal anchor
    const goalInput = container.querySelector('#study-goal-input');
    goalInput?.addEventListener('input', async () => {
      state.study.focusGoal = goalInput.value;
      updateLiveDOM();
      await saveStudyConfig();
    });

    container.querySelector('#study-task-picker')?.addEventListener('change', async (e) => {
      if (!e.target.value) return;
      state.study.focusGoal = e.target.value;
      if (goalInput) goalInput.value = e.target.value;
      e.target.value = '';
      updateLiveDOM();
      playClick();
      await saveStudyConfig();
    });

    // Distraction parking
    container.querySelector('#distraction-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = container.querySelector('#distraction-input');
      const text = input.value.trim();
      if (!text) return;
      state.study.distractions.unshift({ id: uid(), text, createdAt: new Date().toISOString() });
      await saveStudyConfig();
      playAdd();
      showToast('Мысль припаркована — вернись к задаче', 'info');
      render(container);
    });

    container.querySelectorAll('[data-del-dist]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.delDist;
        state.study.distractions = state.study.distractions.filter((d) => d.id !== id);
        await saveStudyConfig();
        playClick();
        render(container);
      });
    });

    container.querySelectorAll('[data-promote-dist]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.promoteDist;
        const item = state.study.distractions.find((d) => d.id === id);
        if (!item) return;
        await putItem('tasks', {
          id: uid(),
          title: item.text,
          priority: 'medium',
          dueDate: toISODate(),
          completed: false,
          completedAt: null,
          subtasks: []
        });
        state.study.distractions = state.study.distractions.filter((d) => d.id !== id);
        await saveStudyConfig();
        playAdd();
        showToast('Перенесено в «Задачи и цели»', 'success');
        render(container);
      });
    });
  }

  // Re-acquire WakeLock and resync on return from background
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.running) {
      onTick();
      acquireWakeLock();
    }
  });

  // Allow Escape to exit Zen mode
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.zenMode) {
      toggleZenMode(false);
    }
  });

  return { render };
}
