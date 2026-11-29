/**
 * Micro-FX: Synthesized Web Audio UI sounds + lightweight canvas confetti.
 */

let audioCtx = null;
let soundEnabled = true;

export function setSoundEnabled(enabled) {
  soundEnabled = Boolean(enabled);
}

export function isSoundEnabled() {
  return soundEnabled;
}

function getAudioContext(force = false) {
  if (!soundEnabled && !force) return null;
  if (!audioCtx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (Ctx) audioCtx = new Ctx();
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function unlockAudio() {
  getAudioContext(true);
}

function playSoftNote(ctx, freq, startOffset, duration, peakGain, type = 'sine', slideToFreq = null) {
  const start = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  if (slideToFreq) {
    osc.frequency.exponentialRampToValueAtTime(slideToFreq, start + duration);
  }

  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.linearRampToValueAtTime(peakGain, start + 0.018);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(start);
  osc.stop(start + duration + 0.02);
}

/**
 * Gentle, non-annoying acoustic cues for workout & study timer phases.
 */
export function playTimerCue(kind, volume = 0.6) {
  const ctx = getAudioContext();
  if (!ctx) return;

  const vol = Math.max(0.05, Math.min(1, Number(volume) || 0.6));

  if (kind === 'warning') {
    playSoftNote(ctx, 528, 0, 0.13, 0.09 * vol, 'sine', 420);
    return;
  }

  if (kind === 'transition') {
    playSoftNote(ctx, 587.33, 0, 0.28, 0.14 * vol, 'sine');
    playSoftNote(ctx, 440, 0.15, 0.36, 0.13 * vol, 'sine');
    return;
  }

  if (kind === 'rest') {
    playSoftNote(ctx, 392, 0, 0.26, 0.12 * vol, 'sine');
    playSoftNote(ctx, 493.88, 0.14, 0.34, 0.12 * vol, 'sine');
    return;
  }

  if (kind === 'work') {
    playSoftNote(ctx, 440, 0, 0.22, 0.12 * vol, 'sine');
    playSoftNote(ctx, 554.37, 0.11, 0.24, 0.12 * vol, 'sine');
    playSoftNote(ctx, 659.25, 0.22, 0.38, 0.14 * vol, 'sine');
    return;
  }

  if (kind === 'break') {
    playSoftNote(ctx, 523.25, 0, 0.26, 0.12 * vol, 'sine');
    playSoftNote(ctx, 659.25, 0.13, 0.28, 0.11 * vol, 'sine');
    playSoftNote(ctx, 493.88, 0.26, 0.42, 0.12 * vol, 'sine');
    return;
  }

  if (kind === 'complete') {
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
      playSoftNote(ctx, freq, i * 0.09, 0.48, 0.13 * vol, 'sine');
    });
  }
}

let ambientState = null;

export function stopAmbientSound() {
  if (!ambientState) return;
  const { ctx, gain, nodes } = ambientState;
  try {
    const now = ctx.currentTime;
    gain.gain.setTargetAtTime(0.0001, now, 0.08);
    setTimeout(() => {
      nodes.forEach((n) => {
        try { n.stop?.(); } catch {}
        try { n.disconnect?.(); } catch {}
      });
    }, 260);
  } catch {
    // Ignore cleanup errors
  }
  ambientState = null;
}

export function setAmbientVolume(volume = 0.35) {
  if (!ambientState) return;
  const { ctx, gain, baseGain } = ambientState;
  const vol = Math.max(0, Math.min(1, Number(volume) || 0));
  gain.gain.setTargetAtTime(baseGain * vol, ctx.currentTime, 0.08);
}

export function startAmbientSound(mode, volume = 0.35) {
  stopAmbientSound();
  if (!mode || mode === 'off') return;

  const ctx = getAudioContext(true);
  if (!ctx) return;

  const vol = Math.max(0, Math.min(1, Number(volume) || 0.35));
  const masterGain = ctx.createGain();
  masterGain.gain.setValueAtTime(0.0001, ctx.currentTime);
  masterGain.connect(ctx.destination);

  const nodes = [masterGain];
  let baseGain = 0.14;

  if (mode === 'brown' || mode === 'pink') {
    const bufferSize = ctx.sampleRate * 4;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);

    if (mode === 'brown') {
      let lastOut = 0;
      for (let i = 0; i < bufferSize; i += 1) {
        const white = Math.random() * 2 - 1;
        lastOut = (lastOut + 0.02 * white) / 1.02;
        data[i] = lastOut * 3.2;
      }
      baseGain = 0.22;
    } else {
      let b0 = 0; let b1 = 0; let b2 = 0; let b3 = 0; let b4 = 0; let b5 = 0; let b6 = 0;
      for (let i = 0; i < bufferSize; i += 1) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.06;
        b6 = white * 0.115926;
      }
      baseGain = 0.16;
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(mode === 'brown' ? 420 : 1200, ctx.currentTime);

    src.connect(filter);
    filter.connect(masterGain);
    src.start();
    nodes.push(src, filter);
  } else if (mode === 'drone') {
    baseGain = 0.08;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(360, ctx.currentTime);
    filter.connect(masterGain);
    nodes.push(filter);

    [110, 164.81, 220].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const oscGain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, ctx.currentTime);
      oscGain.gain.setValueAtTime(idx === 0 ? 0.5 : 0.25, ctx.currentTime);
      osc.connect(oscGain);
      oscGain.connect(filter);
      osc.start();
      nodes.push(osc, oscGain);
    });
  }

  masterGain.gain.setTargetAtTime(baseGain * vol, ctx.currentTime, 0.25);
  ambientState = { ctx, gain: masterGain, baseGain, nodes };
}

export function playClick() {
  const ctx = getAudioContext();
  if (!ctx) return;

  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(520, ctx.currentTime);
  osc.frequency.exponentialRampToValueAtTime(240, ctx.currentTime + 0.04);

  gain.gain.setValueAtTime(0.035, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.045);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start();
  osc.stop(ctx.currentTime + 0.05);
}

export function playAdd() {
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(440, now);
  osc.frequency.exponentialRampToValueAtTime(660, now + 0.09);

  gain.gain.setValueAtTime(0.05, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + 0.13);
}

export function playSuccess() {
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const notes = [523.25, 659.25, 783.99];
  notes.forEach((freq, i) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now + i * 0.055);
    gain.gain.setValueAtTime(0.05, now + i * 0.055);
    gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.055 + 0.18);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + i * 0.055);
    osc.stop(now + i * 0.055 + 0.2);
  });
}

export function launchConfetti() {
  const canvas = document.getElementById('confetti-canvas');
  if (!canvas) return;

  const ctx = canvas.getContext('2d');
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;

  const colors = ['#f472b6', '#ec4899', '#be185d', '#fbbf24', '#fdf2f8'];
  const particles = Array.from({ length: 56 }, () => ({
    x: canvas.width * (0.35 + Math.random() * 0.3),
    y: canvas.height * 0.55,
    vx: (Math.random() - 0.5) * 14,
    vy: -Math.random() * 13 - 4,
    size: 4 + Math.random() * 5,
    color: colors[Math.floor(Math.random() * colors.length)],
    alpha: 1,
    rot: Math.random() * Math.PI * 2,
    vRot: (Math.random() - 0.5) * 0.25
  }));

  let frame = 0;
  function tick() {
    frame += 1;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    let alive = false;
    for (const p of particles) {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.42;
      p.vx *= 0.99;
      p.rot += p.vRot;
      p.alpha -= 0.015;

      if (p.alpha > 0) {
        alive = true;
        ctx.save();
        ctx.globalAlpha = Math.max(0, p.alpha);
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.65);
        ctx.restore();
      }
    }

    if (alive && frame < 110) {
      requestAnimationFrame(tick);
    } else {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  }

  requestAnimationFrame(tick);
}
