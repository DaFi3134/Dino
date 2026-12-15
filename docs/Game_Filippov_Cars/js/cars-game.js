(function () {
  'use strict';

  const Store = window.CarsAppStorage;
  const users = Store.getUsers();
  if (!users || !users.p1) {
    window.location.replace('../index.html');
    return;
  }

  const canvas = document.getElementById('gameCanvas');
  const ctx = canvas.getContext('2d');

  function makePattern(base, d1, d2) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    g.fillStyle = base;
    g.fillRect(0, 0, 64, 64);
    for (let i = 0; i < 240; i++) {
      g.fillStyle = i % 2 === 0 ? d1 : d2;
      g.fillRect(Math.random() * 64, Math.random() * 64, 2, 2);
    }
    return ctx.createPattern(c, 'repeat');
  }

  const TEXTURES = {
    grass: makePattern('#355e2b', '#284a20', '#447338'),
    sand: makePattern('#c9a66b', '#b38f54', '#d9b982'),
    asphalt: makePattern('#2f353d', '#1f242a', '#434b56'),
    f1Asphalt: makePattern('#26292e', '#181a1d', '#383d45')
  };

  function measurePath(pts, closed) {
    const cum = [0];
    let total = 0;
    const count = closed ? pts.length : pts.length - 1;
    for (let i = 0; i < count; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      total += Math.hypot(b.x - a.x, b.y - a.y);
      cum.push(total);
    }
    return { cum, total, closed };
  }

  function pointAt(pts, meas, progress) {
    const p = meas.closed ? ((progress % 1) + 1) % 1 : Math.max(0, Math.min(1, progress));
    const target = p * meas.total;
    let seg = 0;
    for (let i = 0; i < meas.cum.length - 1; i++) {
      if (target <= meas.cum[i + 1]) { seg = i; break; }
    }
    const segLen = (meas.cum[seg + 1] - meas.cum[seg]) || 1;
    const t = Math.max(0, Math.min(1, (target - meas.cum[seg]) / segLen));
    const a = pts[seg], b = pts[(seg + 1) % pts.length];

    const positionAtDistance = distance => {
      let d = meas.closed
        ? ((distance % meas.total) + meas.total) % meas.total
        : Math.max(0, Math.min(meas.total, distance));
      if (!meas.closed && d >= meas.total) return pts[pts.length - 1];

      let low = 0;
      let high = meas.cum.length - 1;
      while (low + 1 < high) {
        const middle = (low + high) >> 1;
        if (meas.cum[middle] <= d) low = middle;
        else high = middle;
      }
      const segmentLength = (meas.cum[low + 1] - meas.cum[low]) || 1;
      const localT = (d - meas.cum[low]) / segmentLength;
      const from = pts[low];
      const to = pts[(low + 1) % pts.length];
      return {
        x: from.x + (to.x - from.x) * localT,
        y: from.y + (to.y - from.y) * localT
      };
    };
    const tangentWindow = Math.max(8, Math.min(18, meas.total * 0.007));
    const before = positionAtDistance(target - tangentWindow);
    const after = positionAtDistance(target + tangentWindow);
    const tangentX = after.x - before.x;
    const tangentY = after.y - before.y;
    const angle = Math.hypot(tangentX, tangentY) > 0.001
      ? Math.atan2(tangentY, tangentX)
      : Math.atan2(b.y - a.y, b.x - a.x);

    return {
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      angle
    };
  }

  function projectToTrack(pts, closed, x, y) {
    const meas = measurePath(pts, closed);
    const count = closed ? pts.length : pts.length - 1;
    let best = { dist: Infinity, progress: 0 };
    for (let i = 0; i < count; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      const dx = b.x - a.x, dy = b.y - a.y;
      const l2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / l2));
      const d = Math.hypot(x - (a.x + dx * t), y - (a.y + dy * t));
      if (d < best.dist) {
        best = { dist: d, progress: meas.total ? (meas.cum[i] + (meas.cum[i + 1] - meas.cum[i]) * t) / meas.total : 0 };
      }
    }
    return best;
  }


  const state = {
    level: 1,
    unlocked: 1,
    completed: { 1: false, 2: false, 3: false },
    levelScores: { 1: 0, 2: 0, 3: 0 },
    totalPenalties: 0,
    speed: 160,
    l2Mode: users.twoPlayers ? 'friend' : 'bot',
    active: false,
    finished: false,
    startTime: 0,
    elapsed: 0,
    keys: {},
    dragging: false,
    track: null,
    l1: { progress: 0, checkpoints: [0.25, 0.55, 0.82], passed: new Set(), score: 0, penalties: 0, offroadTicks: 0 },
    l2: { cars: [], botProgress: 0, botTraveled: 0, startLineProgress: 0, startOffset: 0, lapsToWin: 2, meas: null },
    l3: { cars: [], traffic: [], bonuses: [], scroll: 0, nitroTimer: 0, duration: 25 }
  };

  const els = Object.fromEntries([
    'activePlayersLabel', 'levelTabs', 'speedLabel', 'speedSlider', 'speedValue',
    'calcTimeBox', 'trackTag', 'offroadAlert', 'missionTitle', 'missionText',
    'l2ModeBox', 'statTime', 'statGoal', 'statScore', 'statPenalty', 'gameMessage',
    'startBtn', 'resetBtn', 'finishLevelBtn', 'randomTrackBtn', 'finishAllBtn', 'mobilePad', 'soundToggle', 'fireworksLayer',
    'levelModal', 'modalTitle', 'modalDesc', 'modalNextBtn', 'modalRetryBtn'
  ].map(id => [id, document.getElementById(id)]));

  let soundEnabled = true;
  let audioContext = null;

  function playSound(type) {
    if (!soundEnabled) return;
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;

    try {
      audioContext = audioContext || new AudioContextClass();
      if (audioContext.state === 'suspended') audioContext.resume().catch(() => {});

      const patterns = {
        start: [440, 660],
        checkpoint: [660, 880],
        lap: [520, 720],
        bonus: [880, 1175],
        crash: [180, 110],
        nitro: [330, 520, 880],
        win: [523, 659, 784, 1047]
      };
      const notes = patterns[type] || [440];
      const now = audioContext.currentTime;

      notes.forEach((frequency, index) => {
        const oscillator = audioContext.createOscillator();
        const gain = audioContext.createGain();
        const startAt = now + index * 0.095;
        const duration = type === 'win' ? 0.22 : 0.13;

        oscillator.type = type === 'crash' ? 'triangle' : 'sine';
        oscillator.frequency.setValueAtTime(frequency, startAt);
        if (type === 'nitro') {
          oscillator.frequency.exponentialRampToValueAtTime(frequency * 1.45, startAt + 0.18);
        }
        gain.gain.setValueAtTime(0.0001, startAt);
        gain.gain.exponentialRampToValueAtTime(type === 'win' ? 0.12 : 0.075, startAt + 0.018);
        gain.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);
        oscillator.connect(gain);
        gain.connect(audioContext.destination);
        oscillator.start(startAt);
        oscillator.stop(startAt + duration + 0.02);
      });
    } catch (error) {
    }
  }

  function showFireworks() {
    const layer = els.fireworksLayer;
    if (!layer || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const colors = ['#facc15', '#22c55e', '#3b82f6', '#f97316', '#ec4899', '#ffffff'];
    const centers = [
      { x: 22 + Math.random() * 15, y: 28 + Math.random() * 20 },
      { x: 58 + Math.random() * 15, y: 18 + Math.random() * 20 },
      { x: 38 + Math.random() * 25, y: 55 + Math.random() * 12 }
    ];

    centers.forEach((center, burstIndex) => {
      for (let i = 0; i < 24; i++) {
        const particle = document.createElement('span');
        const angle = (Math.PI * 2 * i) / 24;
        const distance = 35 + Math.random() * 55;
        particle.className = 'firework-particle';
        particle.style.left = `${center.x}%`;
        particle.style.top = `${center.y}%`;
        particle.style.background = colors[(i + burstIndex) % colors.length];
        particle.style.setProperty('--dx', `${Math.cos(angle) * distance}px`);
        particle.style.setProperty('--dy', `${Math.sin(angle) * distance}px`);
        particle.style.animationDelay = `${burstIndex * 0.16}s`;
        layer.appendChild(particle);
        particle.addEventListener('animationend', () => particle.remove(), { once: true });
      }
    });
  }

  if (els.soundToggle) {
    els.soundToggle.addEventListener('click', () => {
      soundEnabled = !soundEnabled;
      els.soundToggle.textContent = soundEnabled ? 'Звук: включён' : 'Звук: выключен';
      els.soundToggle.setAttribute('aria-pressed', String(soundEnabled));
      if (soundEnabled) playSound('bonus');
    });
  }

  els.activePlayersLabel.textContent = users.twoPlayers
    ? `Пилоты: ${users.p1} (WASD) и ${users.p2} (Стрелки)`
    : `Пилот: ${users.p1}`;

  document.querySelectorAll('input[name="l2Opponent"]').forEach(radio => {
    radio.checked = radio.value === state.l2Mode;
    radio.addEventListener('change', () => {
      state.l2Mode = radio.value;
      setupLevel(state.level, false);
    });
  });

  const fmtTime = sec => {
    const s = Math.max(0, sec);
    const m = String(Math.floor(s / 60)).padStart(2, '0');
    return `${m}:${(s % 60).toFixed(1).padStart(4, '0')}`;
  };

  const l1TargetSec = () => (((state.track && state.track.distanceKm) || 0.5) / state.speed) * 3600;

  function updateSpeedDisplay() {
    els.speedValue.textContent = `${state.speed} км/ч`;
    if (state.level === 1) {
      els.speedLabel.textContent = 'Скорость синей машины:';
      els.calcTimeBox.textContent = `Время: ${fmtTime(l1TargetSec())}`;
    } else if (state.level === 2) {
      els.speedLabel.textContent = state.l2Mode === 'bot' ? 'Скорость болида-бота:' : 'Макс. скорость F1:';
      els.calcTimeBox.textContent = 'Режим F1';
    } else {
      els.speedLabel.textContent = 'Скорость потока:';
      els.calcTimeBox.textContent = `Поток: ${Math.round(state.speed * 1.1)} км/ч`;
    }
  }

  function randomBetween(min, max) {
    return min + Math.random() * (max - min);
  }

  function randomInt(min, max) {
    return min + Math.floor(Math.random() * (max - min + 1));
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function bezierPoint(p0, p1, p2, p3, t) {
    const u = 1 - t;
    const uu = u * u;
    const tt = t * t;
    return {
      x: uu * u * p0.x + 3 * uu * t * p1.x + 3 * u * tt * p2.x + tt * t * p3.x,
      y: uu * u * p0.y + 3 * uu * t * p1.y + 3 * u * tt * p2.y + tt * t * p3.y
    };
  }

  function sampleBezierPath(anchors, closed, stepsPerSegment = 64, monotonicX = false) {
    const result = [];
    const n = anchors.length;
    const segmentCount = closed ? n : n - 1;
    const centripetalStep = (a, b) => Math.sqrt(Math.hypot(b.x - a.x, b.y - a.y));

    for (let i = 0; i < segmentCount; i++) {
      const p0 = closed ? anchors[(i - 1 + n) % n] : anchors[Math.max(0, i - 1)];
      const p1 = anchors[i];
      const p2 = anchors[(i + 1) % n];
      const p3 = closed ? anchors[(i + 2) % n] : anchors[Math.min(n - 1, i + 2)];

      const t0 = 0;
      const t1 = t0 + centripetalStep(p0, p1);
      const t2 = t1 + centripetalStep(p1, p2);
      const t3 = t2 + centripetalStep(p2, p3);
      const span = Math.max(1e-6, t2 - t1);
      const k1 = span / (3 * Math.max(1e-6, t2 - t0));
      const k2 = span / (3 * Math.max(1e-6, t3 - t1));

      const cp1 = {
        x: p1.x + (p2.x - p0.x) * k1,
        y: p1.y + (p2.y - p0.y) * k1
      };
      const cp2 = {
        x: p2.x - (p3.x - p1.x) * k2,
        y: p2.y - (p3.y - p1.y) * k2
      };

      if (monotonicX) {
        const dx = p2.x - p1.x;
        const prevDx = i === 0 ? dx : p1.x - p0.x;
        const nextDx = i === segmentCount - 1 ? dx : p3.x - p2.x;
        cp1.x = p1.x + Math.min(prevDx, dx) / 3;
        cp2.x = p2.x - Math.min(dx, nextDx) / 3;
      }

      const lastStep = closed ? stepsPerSegment - 1 : stepsPerSegment;
      for (let step = 0; step <= lastStep; step++) {
        if (!closed && i > 0 && step === 0) continue;
        result.push(bezierPoint(p1, cp1, cp2, p2, step / stepsPerSegment));
      }
    }
    return result;
  }

  function hasAbruptTurn(points, closed, maxAngle = 0.30) {
    const count = closed ? points.length : points.length - 1;
    let previousAngle = null;
    for (let i = 0; i < count; i++) {
      const a = points[i];
      const b = points[(i + 1) % points.length];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      if (Math.hypot(dx, dy) < 1e-5) return true;
      const angle = Math.atan2(dy, dx);
      if (previousAngle !== null) {
        const delta = Math.atan2(Math.sin(angle - previousAngle), Math.cos(angle - previousAngle));
        if (Math.abs(delta) > maxAngle) return true;
      }
      previousAngle = angle;
    }
    if (closed && count > 1) {
      const a = points[count - 1], b = points[0];
      const lastAngle = Math.atan2(b.y - a.y, b.x - a.x);
      const firstAngle = Math.atan2(points[1].y - points[0].y, points[1].x - points[0].x);
      const delta = Math.atan2(Math.sin(firstAngle - lastAngle), Math.cos(firstAngle - lastAngle));
      if (Math.abs(delta) > maxAngle) return true;
    }
    return false;
  }

  function makeOpenAnchors() {
    const count = randomInt(7, 12);
    const left = 72;
    const right = canvas.width - 72;
    const minY = 86;
    const maxY = canvas.height - 86;
    const height = maxY - minY;

    const gaps = Array.from({ length: count - 1 }, () => randomBetween(0.62, 1.48));
    const gapSum = gaps.reduce((sum, value) => sum + value, 0);
    const anchors = [];
    let x = left;

    const baseY = randomBetween(minY + height * 0.30, maxY - height * 0.30);
    const frequency1 = randomBetween(0.75, 2.75);
    const frequency2 = randomBetween(2.0, 4.8);
    const amplitude1 = randomBetween(height * 0.19, height * 0.43);
    const amplitude2 = randomBetween(height * 0.035, height * 0.20);
    const phase1 = randomBetween(0, Math.PI * 2);
    const phase2 = randomBetween(0, Math.PI * 2);
    const trend = randomBetween(-height * 0.24, height * 0.24);
    const bumpCenter = randomBetween(0.15, 0.85);
    const bumpWidth = randomBetween(0.09, 0.24);
    const bumpHeight = randomBetween(-height * 0.24, height * 0.24);
    const noiseStrength = randomBetween(height * 0.025, height * 0.10);
    let smoothNoise = randomBetween(-noiseStrength, noiseStrength);

    for (let i = 0; i < count; i++) {
      const t = i / (count - 1);
      if (i > 0) x += (right - left) * gaps[i - 1] / gapSum;
      if (i === count - 1) x = right;

      smoothNoise = smoothNoise * randomBetween(0.22, 0.56) + randomBetween(-noiseStrength, noiseStrength) * 0.72;
      const wave1 = amplitude1 * Math.sin(Math.PI * 2 * frequency1 * t + phase1);
      const wave2 = amplitude2 * Math.sin(Math.PI * 2 * frequency2 * t + phase2);
      const bump = bumpHeight * Math.exp(-Math.pow((t - bumpCenter) / bumpWidth, 2));
      const y = clamp(baseY + wave1 + wave2 + trend * (t - 0.5) + bump + smoothNoise, minY, maxY);
      anchors.push({ x, y });
    }

    return anchors;
  }

  function generateOpenBezierTrack() {
    for (let attempt = 0; attempt < 40; attempt++) {
      const points = sampleBezierPath(makeOpenAnchors(), false, 64, true);
      let minY = Infinity, maxY = -Infinity;
      for (const point of points) {
        minY = Math.min(minY, point.y);
        maxY = Math.max(maxY, point.y);
      }
      if (minY >= 58 && maxY <= canvas.height - 58 && maxY - minY >= 112 && !hasAbruptTurn(points, false, 0.30)) {
        return points;
      }
    }

    const anchors = makeOpenAnchors();
    const center = canvas.height / 2;
    anchors.forEach((point, index) => {
      if (index > 0 && index < anchors.length - 1) {
        point.y = clamp(center + (point.y - center) * 1.22, 76, canvas.height - 76);
      }
    });
    return sampleBezierPath(anchors, false, 64, true);
  }

  function orientation(a, b, c) {
    return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  }

  function segmentsIntersect(a, b, c, d) {
    const eps = 1e-7;
    const o1 = orientation(a, b, c);
    const o2 = orientation(a, b, d);
    const o3 = orientation(c, d, a);
    const o4 = orientation(c, d, b);
    return ((o1 > eps && o2 < -eps) || (o1 < -eps && o2 > eps)) &&
           ((o3 > eps && o4 < -eps) || (o3 < -eps && o4 > eps));
  }

  function hasClosedSelfIntersection(points) {
    const sampled = [];
    const stride = 4;
    for (let i = 0; i < points.length; i += stride) sampled.push(points[i]);
    const n = sampled.length;

    for (let i = 0; i < n; i++) {
      const a = sampled[i];
      const b = sampled[(i + 1) % n];
      for (let j = i + 2; j < n; j++) {
        if (i === 0 && j === n - 1) continue;
        const c = sampled[j];
        const d = sampled[(j + 1) % n];
        if (segmentsIntersect(a, b, c, d)) return true;
      }
    }
    return false;
  }

  function makeClosedAnchors() {
    const count = randomInt(9, 16);
    const cx = canvas.width / 2 + randomBetween(-22, 22);
    const cy = canvas.height / 2 + randomBetween(-10, 10);
    let rx = randomBetween(210, 305);
    let ry = randomBetween(96, 158);
    const rotation = randomBetween(-0.16, 0.16);
    const maxScale = 1.31;

    const cosR = Math.cos(rotation), sinR = Math.sin(rotation);
    const extentX = Math.sqrt((rx * cosR) ** 2 + (ry * sinR) ** 2);
    const extentY = Math.sqrt((rx * sinR) ** 2 + (ry * cosR) ** 2);
    const fitX = (canvas.width / 2 - 58) / (extentX * maxScale);
    const fitY = (canvas.height / 2 - 58) / (extentY * maxScale);
    const fit = Math.min(1, fitX, fitY);
    rx *= fit;
    ry *= fit;

    const weights = Array.from({ length: count }, () => randomBetween(0.42, 1.92));
    const weightSum = weights.reduce((sum, value) => sum + value, 0);

    const lobes1 = randomInt(2, Math.min(6, Math.floor(count / 2)));
    let lobes2 = randomInt(3, Math.min(8, count - 1));
    if (lobes2 === lobes1) lobes2 = lobes2 === 8 ? 3 : lobes2 + 1;

    const amplitude1 = randomBetween(0.14, 0.33);
    const amplitude2 = randomBetween(0.055, 0.19);
    const phase1 = randomBetween(0, Math.PI * 2);
    const phase2 = randomBetween(0, Math.PI * 2);
    const noiseStrength = randomBetween(0.035, 0.095);

    const bump1Angle = randomBetween(0, Math.PI * 2);
    const bump1Width = randomBetween(0.22, 0.62);
    const bump1Height = randomBetween(-0.22, 0.25);
    const bump2Angle = randomBetween(0, Math.PI * 2);
    const bump2Width = randomBetween(0.18, 0.48);
    const bump2Height = randomBetween(-0.16, 0.20);

    const anchors = [];
    let angle = rotation + randomBetween(0, Math.PI * 2);
    let radialNoise = randomBetween(-noiseStrength, noiseStrength);

    const angularDifference = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

    for (let i = 0; i < count; i++) {
      if (i > 0) angle += Math.PI * 2 * weights[i - 1] / weightSum;

      const wave1 = amplitude1 * Math.sin(lobes1 * angle + phase1);
      const wave2 = amplitude2 * Math.cos(lobes2 * angle + phase2);
      radialNoise = radialNoise * randomBetween(0.24, 0.58) + randomBetween(-noiseStrength, noiseStrength) * 0.72;

      const d1 = angularDifference(angle, bump1Angle);
      const d2 = angularDifference(angle, bump2Angle);
      const bump1 = bump1Height * Math.exp(-0.5 * (d1 / bump1Width) ** 2);
      const bump2 = bump2Height * Math.exp(-0.5 * (d2 / bump2Width) ** 2);
      const scale = clamp(1 + wave1 + wave2 + bump1 + bump2 + radialNoise, 0.70, 1.31);

      const localX = Math.cos(angle) * rx * scale;
      const localY = Math.sin(angle) * ry * scale;
      anchors.push({
        x: cx + localX * cosR - localY * sinR,
        y: cy + localX * sinR + localY * cosR
      });
    }

    return anchors;
  }

  function generateClosedBezierTrack() {
    for (let attempt = 0; attempt < 80; attempt++) {
      const anchors = makeClosedAnchors();
      const points = sampleBezierPath(anchors, true, 64);
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (const point of points) {
        minX = Math.min(minX, point.x);
        maxX = Math.max(maxX, point.x);
        minY = Math.min(minY, point.y);
        maxY = Math.max(maxY, point.y);
      }
      const insideRoadMargin = minX >= 58 && maxX <= canvas.width - 58 &&
        minY >= 58 && maxY <= canvas.height - 58;
      if (insideRoadMargin && !hasClosedSelfIntersection(points) && !hasAbruptTurn(points, true, 0.30)) return points;
    }

    const count = 12;
    const cx = canvas.width / 2;
    const cy = canvas.height / 2;
    const rx = randomBetween(245, 270);
    const ry = randomBetween(120, 135);
    const phase = randomBetween(0, Math.PI * 2);
    const anchors = Array.from({ length: count }, (_, i) => {
      const angle = phase + i / count * Math.PI * 2;
      const scale = 1 + randomBetween(-0.10, 0.10) + 0.08 * Math.sin(3 * angle + phase);
      return { x: cx + Math.cos(angle) * rx * scale, y: cy + Math.sin(angle) * ry * scale };
    });
    return sampleBezierPath(anchors, true, 64);
  }

  function pickRandomTrack(lvl) {
    if (lvl === 1) {
      const pts = generateOpenBezierTrack();
      const meas = measurePath(pts, false);
      return {
        type: 'l1',
        name: 'Случайный маршрут',
        distanceKm: Number(Math.max(0.35, meas.total / 2600).toFixed(2)),
        points: pts
      };
    }
    if (lvl === 2) {
      return {
        type: 'f1',
        name: 'Автодром F1',
        bg: Math.random() < 0.5 ? 'grass' : 'sand',
        halfWidth: 44,
        startProgress: 0,
        points: generateClosedBezierTrack()
      };
    }
    return { type: 'highway', name: 'Скоростной автобан (Ур. 3)', centerY: 250, halfWidth: 125 };
  }

  function makeCar(name, color, accent, x, y, angle) {
    return { name, color, accent, x, y, angle, speed: 0, laps: 0, half: false, score: 0, penalties: 0, offroad: false };
  }

  function setupLevel(lvl, newRandomTrack) {
    state.level = lvl;
    state.active = false;
    state.finished = false;
    state.elapsed = 0;
    els.offroadAlert.hidden = true;
    els.startBtn.disabled = false;
    els.startBtn.textContent = 'Старт';
    els.finishLevelBtn.disabled = true;
    els.speedSlider.disabled = false;

    els.levelTabs.querySelectorAll('[data-level]').forEach(btn => {
      const id = Number(btn.dataset.level);
      btn.classList.toggle('active', id === lvl);
      btn.classList.toggle('completed', Boolean(state.completed[id]));
      btn.disabled = id > state.unlocked && !state.completed[id];
    });

    const expectedType = lvl === 1 ? 'l1' : (lvl === 2 ? 'f1' : 'highway');
    if (newRandomTrack || !state.track || state.track.type !== expectedType) {
      state.track = pickRandomTrack(lvl);
    }
    els.trackTag.textContent = `Трасса: ${state.track.name}`;
    els.randomTrackBtn.hidden = lvl === 3;

    if (lvl === 1) {
      els.missionTitle.textContent = 'Уровень 1: Точный маршрут';
      els.missionText.textContent = 'ЦЕЛЬ: пройти 3 контрольные точки и финишировать примерно одновременно с синей машиной. УПРАВЛЕНИЕ: зажми левую кнопку мыши на оранжевой машине и веди её по дороге; на сенсорном экране — коснись машины и перетаскивай пальцем. Клавиши WASD и стрелки не используются. За выезд с дороги начисляется штраф.';
      els.mobilePad.hidden = true;
      els.l2ModeBox.hidden = true;
      state.l1 = { progress: 0, checkpoints: [0.25, 0.55, 0.82], passed: new Set(), score: 0, penalties: 0, offroadTicks: 0 };
      els.statGoal.textContent = '0 / 3 точек';
    } else if (lvl === 2) {
      els.missionTitle.textContent = 'Уровень 2: Гран-при Формулы-1';
      els.missionText.textContent = 'ЦЕЛЬ: пройти 2 круга. УПРАВЛЕНИЕ: W / ↑ — газ, S / ↓ — тормоз, A / ← — поворот влево, D / → — поворот вправо. Против бота можно использовать WASD или стрелки. В режиме «Против друга»: игрок 1 — WASD, игрок 2 — стрелки. Выезд на траву или гравий замедляет болид и снимает баллы.';
      els.mobilePad.hidden = false;
      els.l2ModeBox.hidden = false;

      const pts = state.track.points;
      state.l2.meas = measurePath(pts, true);
      const totalLen = state.l2.meas.total || 1;
      state.l2.startLineProgress = Number.isFinite(state.track.startProgress) ? state.track.startProgress : 0;
      state.l2.botTraveled = 0;

      const lineAlong = state.l2.startLineProgress * totalLen;
      const backDist = 42;
      state.l2.startOffset = backDist / totalLen;
      const startProgress = ((lineAlong - backDist) / totalLen + 1) % 1;
      const sp = pointAt(pts, state.l2.meas, startProgress);
      state.l2.botProgress = startProgress;

      const nx = -Math.sin(sp.angle) * 14, ny = Math.cos(sp.angle) * 14;
      state.l2.cars = [makeCar(users.p1, '#ea580c', '#ffffff', sp.x - nx, sp.y - ny, sp.angle)];
      if (state.l2Mode === 'friend') {
        state.l2.cars.push(makeCar(users.p2 || 'Игрок 2', '#2563eb', '#fde047', sp.x + nx, sp.y + ny, sp.angle));
      }
      els.statGoal.textContent = '0 / 2 круга';
    } else {
      els.missionTitle.textContent = 'Уровень 3: Скоростной автобан';
      els.missionText.textContent = 'ЦЕЛЬ: продержаться 25 секунд, избегать столкновений и собирать монеты (+25 баллов). УПРАВЛЕНИЕ: W / ↑ — вверх, S / ↓ — вниз, A / ← — влево, D / → — вправо. В режиме «Против друга»: игрок 1 — WASD, игрок 2 — стрелки. НИТРО: двойной щелчок мышью по игровому полю или двойное касание экрана; действует 2,5 секунды.';
      els.mobilePad.hidden = false;
      els.l2ModeBox.hidden = false;
      const cy = state.track.centerY;
      state.l3.cars = [makeCar(users.p1, '#ea580c', '#ffffff', 140, cy - 35, 0)];
      if (state.l2Mode === 'friend') {
        state.l3.cars.push(makeCar(users.p2 || 'Игрок 2', '#2563eb', '#fde047', 140, cy + 35, 0));
      }
      state.l3.traffic = [];
      state.l3.bonuses = [];
      state.l3.scroll = 0;
      state.l3.nitroTimer = 0;
      els.statGoal.textContent = '25.0 с';
    }

    els.statScore.textContent = '0';
    els.statPenalty.textContent = '0';
    els.statTime.textContent = '00:00.0';
    updateSpeedDisplay();
    els.gameMessage.textContent = 'Настройте скорость ползунком (до 300 км/ч) и нажмите «Старт».';
    draw();
  }

  function drawBolide(x, y, angle, mainColor, trimColor, offroad, label, isF1) {
    ctx.save();
    ctx.translate(x, y);
    if (offroad) {
      ctx.fillStyle = 'rgba(217, 119, 6, 0.42)';
      ctx.beginPath();
      ctx.arc(-15, 0, 15 + Math.random() * 6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.rotate(angle);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(-18, -10, 38, 22);
    ctx.fillStyle = '#111827';
    [[-15, -13, 9], [8, -13, 8], [-15, 8, 9], [8, 8, 8]].forEach(([wx, wy, ww]) => ctx.fillRect(wx, wy, ww, 5));

    if (isF1) {
      ctx.fillStyle = trimColor;
      ctx.fillRect(-20, -11, 4, 22);
      ctx.fillRect(17, -10, 4, 20);
      ctx.fillStyle = mainColor;
      ctx.beginPath();
      ctx.moveTo(-17, -8); ctx.lineTo(18, -4); ctx.lineTo(18, 4); ctx.lineTo(-17, 8);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#111827';
      ctx.beginPath(); ctx.arc(-2, 0, 4, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.fillStyle = mainColor;
      ctx.beginPath(); ctx.roundRect(-18, -10, 36, 20, 5); ctx.fill();
      ctx.strokeStyle = '#111827'; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.fillStyle = trimColor;
      ctx.fillRect(2, -7, 8, 14); ctx.fillRect(-10, -7, 8, 14);
    }
    ctx.restore();

    if (label) {
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 12px Arial';
      ctx.textAlign = 'center';
      ctx.fillText(label, x, y - 17);
    }
  }

  function draw() {
    const tr = state.track;
    if (!tr) return;

    if (tr.type === 'l1') {
      ctx.fillStyle = TEXTURES.grass;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      const pts = tr.points, meas = measurePath(pts, false);

      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath();
      pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.lineWidth = 88; ctx.strokeStyle = '#f8fafc'; ctx.stroke();
      ctx.lineWidth = 78; ctx.strokeStyle = TEXTURES.asphalt; ctx.stroke();

      ctx.save();
      ctx.setLineDash([14, 14]); ctx.lineWidth = 2.5; ctx.strokeStyle = '#fde047'; ctx.stroke();
      ctx.restore();

      ctx.fillStyle = '#16a34a';
      ctx.beginPath(); ctx.arc(pts[0].x, pts[0].y, 12, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#dc2626';
      ctx.beginPath(); ctx.arc(pts[pts.length - 1].x, pts[pts.length - 1].y, 12, 0, Math.PI * 2); ctx.fill();

      state.l1.checkpoints.forEach((cp, idx) => {
        const pt = pointAt(pts, meas, cp);
        ctx.fillStyle = state.l1.passed.has(idx) ? '#22c55e' : '#ffffff';
        ctx.beginPath(); ctx.arc(pt.x, pt.y, 12, 0, Math.PI * 2); ctx.fill();
        ctx.lineWidth = 2; ctx.strokeStyle = '#111827'; ctx.stroke();
        ctx.fillStyle = '#111827'; ctx.font = 'bold 12px Arial'; ctx.textAlign = 'center';
        ctx.fillText(String(idx + 1), pt.x, pt.y + 4);
      });

      const pAuto = pointAt(pts, meas, Math.min(1, state.elapsed / l1TargetSec()));
      const pMan = pointAt(pts, meas, state.l1.progress);
      drawBolide(pAuto.x - Math.sin(pAuto.angle) * 17, pAuto.y + Math.cos(pAuto.angle) * 17, pAuto.angle, '#2563eb', '#dbeafe', false, 'Бот', false);
      drawBolide(pMan.x + Math.sin(pMan.angle) * 17, pMan.y - Math.cos(pMan.angle) * 17, pMan.angle, '#ea580c', '#ffedd5', false, users.p1, false);
    }

    if (tr.type === 'f1') {
      ctx.fillStyle = tr.bg === 'sand' ? TEXTURES.sand : TEXTURES.grass;
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      const pts = tr.points;
      ctx.save();
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath();
      pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.closePath();
      ctx.lineWidth = tr.halfWidth * 2 + 8; ctx.strokeStyle = '#dc2626'; ctx.stroke();
      ctx.lineWidth = tr.halfWidth * 2; ctx.strokeStyle = TEXTURES.f1Asphalt; ctx.stroke();
      ctx.restore();

      const startLine = pointAt(pts, state.l2.meas || measurePath(pts, true), state.l2.startLineProgress || 0);
      const redHalfW = tr.halfWidth + 4;
      const spanY = redHalfW * 2;
      const stripThick = 10, cols = 2;
      const rows = Math.max(6, Math.round(spanY / 5));
      const cellW = stripThick / cols, cellH = spanY / rows;

      ctx.save();
      ctx.translate(startLine.x, startLine.y);
      ctx.rotate(startLine.angle);
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          ctx.fillStyle = (r + c) % 2 === 0 ? '#f8fafc' : '#111827';
          ctx.fillRect(-stripThick / 2 + c * cellW, -redHalfW + r * cellH, cellW + 0.4, cellH + 0.4);
        }
      }
      ctx.restore();

      if (state.l2Mode === 'bot' && state.l2.meas) {
        const bp = pointAt(pts, state.l2.meas, state.l2.botProgress);
        drawBolide(bp.x - Math.sin(bp.angle) * 14, bp.y + Math.cos(bp.angle) * 14, bp.angle, '#2563eb', '#ffffff', false, 'Бот F1', true);
      }
      state.l2.cars.forEach(c => drawBolide(c.x, c.y, c.angle, c.color, c.accent, c.offroad, c.name, true));
    }

    if (tr.type === 'highway') {
      ctx.fillStyle = TEXTURES.grass;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      const cy = tr.centerY, hw = tr.halfWidth;
      ctx.fillStyle = '#dc2626'; ctx.fillRect(0, cy - hw - 8, canvas.width, (hw + 8) * 2);
      ctx.fillStyle = TEXTURES.asphalt; ctx.fillRect(0, cy - hw, canvas.width, hw * 2);

      ctx.strokeStyle = '#fde047'; ctx.lineWidth = 3;
      ctx.setLineDash([30, 30]); ctx.lineDashOffset = -state.l3.scroll;
      [-hw * 0.45, 0, hw * 0.45].forEach(off => {
        ctx.beginPath(); ctx.moveTo(0, cy + off); ctx.lineTo(canvas.width, cy + off); ctx.stroke();
      });
      ctx.setLineDash([]);

      if (state.l3.nitroTimer > 0) {
        const pulse = 0.45 + (Math.sin(state.elapsed * 22) + 1) * 0.18;
        ctx.save();
        ctx.lineCap = 'round';
        for (let i = 0; i < 26; i++) {
          const x = ((i * 97 - state.l3.scroll * 2.8) % (canvas.width + 80) + canvas.width + 80) % (canvas.width + 80) - 40;
          const y = cy - hw + 12 + ((i * 43) % (hw * 2 - 24));
          const len = 18 + (i % 5) * 9;
          ctx.strokeStyle = i % 3 === 0
            ? `rgba(255,255,255,${pulse})`
            : `rgba(125,211,252,${pulse * 0.72})`;
          ctx.lineWidth = i % 4 === 0 ? 3 : 1.5;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x - len, y + (i % 2 ? 3 : -3));
          ctx.stroke();
        }
        ctx.restore();

        state.l3.cars.forEach(car => {
          ctx.save();
          ctx.shadowColor = '#38bdf8';
          ctx.shadowBlur = 22;
          ctx.fillStyle = 'rgba(56,189,248,0.22)';
          ctx.beginPath();
          ctx.ellipse(car.x - 18, car.y, 27, 13, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        });
      }

      state.l3.bonuses.forEach(b => {
        ctx.fillStyle = '#facc15';
        ctx.beginPath(); ctx.arc(b.x, b.y, 12, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#713f12'; ctx.font = 'bold 11px Arial'; ctx.textAlign = 'center';
        ctx.fillText('+25', b.x, b.y + 4);
      });
      state.l3.traffic.forEach(t => drawBolide(t.x, t.y, Math.PI, '#64748b', '#cbd5e1', false, '', false));
      state.l3.cars.forEach(c => drawBolide(c.x, c.y, 0, c.color, c.accent, c.offroad, c.name, false));
    }
  }

  function readControls(car, idx) {
    const p2 = state.l2Mode === 'friend' && idx === 1;
    const pick = (k2, k1, kSolo) => p2 ? state.keys[k2] : (state.l2Mode === 'friend' ? state.keys[k1] : (state.keys[k1] || state.keys[kSolo]));
    return {
      up: pick('ArrowUp', 'KeyW', 'ArrowUp'),
      down: pick('ArrowDown', 'KeyS', 'ArrowDown'),
      left: pick('ArrowLeft', 'KeyA', 'ArrowLeft'),
      right: pick('ArrowRight', 'KeyD', 'ArrowRight')
    };
  }

  let lastTs = 0;
  function loop(now) {
    if (!state.active) return;
    const dt = Math.min(0.05, (now - lastTs) / 1000);
    lastTs = now;
    state.elapsed = (now - state.startTime) / 1000;

    if (state.level === 1) stepLevel1(dt);
    else if (state.level === 2) stepLevel2(dt);
    else stepLevel3(dt);

    draw();
    if (state.active) requestAnimationFrame(loop);
  }

  function stepLevel1(dt) {
    els.statTime.textContent = fmtTime(state.elapsed);
    if (state.elapsed >= l1TargetSec() + 8) {
      finishCurrentLevel(false, 'Время вышло! Старайтесь двигаться в темпе синей машины.');
    }
  }

  function advanceL1(nextP) {
    if (!state.active || state.level !== 1) return;
    const prev = state.l1.progress;
    const p = Math.max(prev, Math.min(1, nextP));
    state.l1.progress = p;
    const dur = l1TargetSec();

    state.l1.checkpoints.forEach((cp, idx) => {
      if (prev < cp && p >= cp && !state.l1.passed.has(idx)) {
        state.l1.passed.add(idx);
        const diff = Math.abs(state.elapsed - cp * dur);
        if (diff <= 3.5) {
          state.l1.score += 35;
          playSound('checkpoint');
          els.gameMessage.textContent = `Контрольная точка ${idx + 1} пройдена точно (+35)!`;
        } else {
          state.l1.penalties += 10;
          state.totalPenalties += 10;
          state.l1.score = Math.max(0, state.l1.score - 10);
          els.gameMessage.textContent = 'Отклонение от расчётного времени (-10 баллов).';
        }
      }
    });

    els.statGoal.textContent = `${state.l1.passed.size} / 3 точек`;
    els.statScore.textContent = String(state.l1.score);
    els.statPenalty.textContent = String(state.l1.penalties);

    if (p >= 0.995) {
      const fDiff = Math.abs(state.elapsed - dur);
      if (fDiff <= 4.0) state.l1.score += 50;
      const ok = state.l1.score >= 80;
      finishCurrentLevel(ok, ok
        ? `Отличный темп! Набрано ${state.l1.score} баллов (отклонение ${fDiff.toFixed(1)} с).`
        : `Финиш достигнут, но набрано ${state.l1.score} из 80 баллов. Попробуйте точнее!`);
    }
  }

  function stepLevel2(dt) {
    els.statTime.textContent = fmtTime(state.elapsed);
    if (state.l2Mode === 'bot' && state.l2.meas) {
      const travelledDistance = state.speed * 1.15 * dt;
      const step = travelledDistance / state.l2.meas.total;
      state.l2.botProgress = state.l2.startLineProgress - state.l2.startOffset + state.l2.botTraveled + step;
      state.l2.botTraveled += step;
      if (state.l2.botTraveled >= state.l2.lapsToWin + state.l2.startOffset) {
        finishCurrentLevel(false, 'Бот Формулы-1 финишировал первым! Попробуйте снизить его скорость ползунком или ехать чище.');
        return;
      }
    }

    const maxCarSpeed = Math.max(230, state.speed * 1.35);
    let anyOff = false;

    state.l2.cars.forEach((car, idx) => {
      const ctl = readControls(car, idx);
      if (ctl.up) car.speed += 250 * dt;
      else if (ctl.down) car.speed -= 290 * dt;
      else car.speed *= Math.pow(0.32, dt);

      const limitSpd = car.offroad ? maxCarSpeed * 0.42 : maxCarSpeed;
      car.speed = Math.max(-90, Math.min(limitSpd, car.speed));

      if (Math.abs(car.speed) > 10) {
        const dir = car.speed >= 0 ? 1 : -1;
        if (ctl.left) car.angle -= 3.2 * dt * dir;
        if (ctl.right) car.angle += 3.2 * dt * dir;
      }

      car.x = Math.max(22, Math.min(canvas.width - 22, car.x + Math.cos(car.angle) * car.speed * dt));
      car.y = Math.max(22, Math.min(canvas.height - 22, car.y + Math.sin(car.angle) * car.speed * dt));

      const proj = projectToTrack(state.track.points, true, car.x, car.y);
      const wasOff = car.offroad;
      car.offroad = proj.dist > state.track.halfWidth;
      if (car.offroad) {
        anyOff = true;
        if (!wasOff) { car.penalties += 1; state.totalPenalties += 1; car.score = Math.max(0, car.score - 15); }
      }

      const relProg = ((proj.progress - (state.l2.startLineProgress || 0)) % 1 + 1) % 1;
      if (relProg > 0.42 && relProg < 0.62) car.half = true;
      if (car.half && relProg < 0.12) {
        car.half = false;
        car.laps += 1;
        car.score += 120;
        playSound('lap');
        els.gameMessage.textContent = `${car.name} прошёл круг ${car.laps} из ${state.l2.lapsToWin}!`;
        if (car.laps >= state.l2.lapsToWin) {
          finishCurrentLevel(true, `Победа! ${car.name} первым завершил Гран-при F1. Очки: ${car.score}, вылетов с трассы: ${car.penalties}.`);
        }
      }
    });

    els.offroadAlert.hidden = !anyOff;
    const [c1, c2] = state.l2.cars;
    els.statGoal.textContent = c2 ? `И1: ${c1.laps} | И2: ${c2.laps} / 2` : `${c1.laps} / 2 круга`;
    els.statScore.textContent = c2 ? `${c1.score} / ${c2.score}` : String(c1.score);
    els.statPenalty.textContent = c2 ? `${c1.penalties} / ${c2.penalties}` : String(c1.penalties);
  }

  function stepLevel3(dt) {
    const rem = Math.max(0, state.l3.duration - state.elapsed);
    els.statTime.textContent = fmtTime(state.elapsed);
    els.statGoal.textContent = `${rem.toFixed(1)} с`;

    if (state.l3.nitroTimer > 0) state.l3.nitroTimer -= dt;
    const mult = state.l3.nitroTimer > 0 ? 1.45 : 1.0;
    const flowSpd = state.speed * 1.9 * mult;
    state.l3.scroll = (state.l3.scroll + flowSpd * dt) % 60;

    if (Math.random() < dt * 2.2) {
      state.l3.traffic.push({ x: canvas.width + 30, y: state.track.centerY + (Math.random() - 0.5) * state.track.halfWidth * 1.65, spd: flowSpd * (0.55 + Math.random() * 0.35) });
    }
    if (Math.random() < dt * 0.95) {
      state.l3.bonuses.push({ x: canvas.width + 20, y: state.track.centerY + (Math.random() - 0.5) * state.track.halfWidth * 1.5 });
    }

    state.l3.traffic.forEach(t => { t.x -= t.spd * dt; });
    state.l3.traffic = state.l3.traffic.filter(t => t.x > -40);
    state.l3.bonuses.forEach(b => { b.x -= flowSpd * 0.85 * dt; });
    state.l3.bonuses = state.l3.bonuses.filter(b => b.x > -30);

    let anyOff = false;
    state.l3.cars.forEach((car, idx) => {
      const ctl = readControls(car, idx);
      const mSpd = 250 * mult;
      if (ctl.right) car.x += mSpd * dt;
      if (ctl.left) car.x -= mSpd * dt;
      if (ctl.up) car.y -= mSpd * dt;
      if (ctl.down) car.y += mSpd * dt;

      car.x = Math.max(30, Math.min(canvas.width - 30, car.x));
      car.y = Math.max(25, Math.min(canvas.height - 25, car.y));
      car.score += dt * 12 * mult;

      const wasOff = car.offroad;
      car.offroad = Math.abs(car.y - state.track.centerY) > state.track.halfWidth;
      if (car.offroad) {
        anyOff = true;
        car.score = Math.max(0, car.score - 25 * dt);
        if (!wasOff) { car.penalties += 1; state.totalPenalties += 1; }
      }

      state.l3.bonuses = state.l3.bonuses.filter(b => {
        if (Math.hypot(car.x - b.x, car.y - b.y) < 25) {
          car.score += 25;
          playSound('bonus');
          return false;
        }
        return true;
      });
      state.l3.traffic = state.l3.traffic.filter(t => {
        if (Math.abs(car.x - t.x) < 30 && Math.abs(car.y - t.y) < 18) {
          car.penalties += 1; state.totalPenalties += 1; car.score = Math.max(0, car.score - 35);
          playSound('crash');
          els.gameMessage.textContent = `${car.name} столкнулся с машиной (-35)!`;
          return false;
        }
        return true;
      });
    });

    els.offroadAlert.hidden = !anyOff;
    const [c1, c2] = state.l3.cars;
    const s1 = Math.round(c1.score), s2 = c2 ? Math.round(c2.score) : 0;
    els.statScore.textContent = c2 ? `${s1} / ${s2}` : String(s1);
    els.statPenalty.textContent = c2 ? `${c1.penalties} / ${c2.penalties}` : String(c1.penalties);

    if (rem <= 0) {
      finishCurrentLevel(true, c2
        ? `Финиш! ${c1.name}: ${s1} очков, ${c2.name}: ${s2} очков.`
        : `Уровень пройден! Набрано ${s1} очков на скорости ${state.speed} км/ч.`);
    }
  }

  function finishCurrentLevel(passed, msg) {
    state.active = false;
    state.finished = true;
    els.offroadAlert.hidden = true;
    els.startBtn.disabled = true;
    els.finishLevelBtn.disabled = true;
    els.speedSlider.disabled = false;

    const lvlScore = state.level === 1 ? state.l1.score : (state.level === 2 ? state.l2.cars[0].score : Math.round(state.l3.cars[0].score));
    if (passed) {
      playSound('win');
      showFireworks();
      state.completed[state.level] = true;
      state.levelScores[state.level] = Math.max(state.levelScores[state.level], lvlScore);
      state.unlocked = Math.max(state.unlocked, Math.min(3, state.level + 1));
    }

    els.levelTabs.querySelectorAll('[data-level]').forEach(btn => {
      const id = Number(btn.dataset.level);
      btn.classList.toggle('completed', Boolean(state.completed[id]));
      btn.disabled = id > state.unlocked && !state.completed[id];
    });

    els.modalTitle.textContent = passed ? `Уровень ${state.level} пройден!` : 'Уровень не пройден';
    els.modalDesc.textContent = msg;
    els.modalNextBtn.hidden = !passed;
    els.modalNextBtn.textContent = state.level < 3 ? 'Следующий уровень' : 'В таблицу рейтинга';
    els.levelModal.hidden = false;
  }

  function saveAllAndGoRating() {
    Store.saveGameResult({
      playerName: users.twoPlayers ? `${users.p1} & ${users.p2}` : users.p1,
      mode: users.twoPlayers ? '2 игрока' : '1 игрок',
      levelsPassed: Object.values(state.completed).filter(Boolean).length,
      totalScore: state.levelScores[1] + state.levelScores[2] + state.levelScores[3],
      penalties: state.totalPenalties
    });
    window.location.href = 'cars-rating.html';
  }

  function canvasPoint(e) {
    const r = canvas.getBoundingClientRect();
    const cx = e.touches ? e.touches[0].clientX : e.clientX;
    const cy = e.touches ? e.touches[0].clientY : e.clientY;
    return { x: (cx - r.left) * (canvas.width / r.width), y: (cy - r.top) * (canvas.height / r.height) };
  }

  canvas.addEventListener('pointerdown', e => {
    if (!state.active || state.level !== 1) return;
    state.dragging = true;
    canvas.setPointerCapture(e.pointerId);
  });

  canvas.addEventListener('pointermove', e => {
    if (!state.active || state.level !== 1 || !state.dragging) return;
    const pt = canvasPoint(e);
    const proj = projectToTrack(state.track.points, false, pt.x, pt.y);
    if (proj.dist > 45) {
      els.offroadAlert.hidden = false;
      state.l1.offroadTicks += 1;
      if (state.l1.offroadTicks % 22 === 1) {
        state.l1.penalties += 5; state.totalPenalties += 5; state.l1.score = Math.max(0, state.l1.score - 5);
        els.statPenalty.textContent = String(state.l1.penalties);
        els.statScore.textContent = String(state.l1.score);
      }
      return;
    }
    els.offroadAlert.hidden = true;
    advanceL1(Math.min(proj.progress, state.l1.progress + 0.12));
    draw();
  });

  canvas.addEventListener('pointerup', () => { state.dragging = false; });
  canvas.addEventListener('pointercancel', () => { state.dragging = false; });

  function activateNitro() {
    if (state.active && state.level === 3) {
      state.l3.nitroTimer = 2.5;
      playSound('nitro');
      els.gameMessage.textContent = 'НИТРО АКТИВИРОВАНО на 2.5 сек (ускорение и бонус к очкам)!';
    }
  }

  canvas.addEventListener('dblclick', activateNitro);
  let lastTap = 0;
  let lastTapPoint = null;
  canvas.addEventListener('pointerdown', e => {
    if (!state.active || state.level !== 3) return;
    const now = performance.now();
    const pt = canvasPoint(e);
    if (now - lastTap < 380 && lastTapPoint && Math.hypot(pt.x - lastTapPoint.x, pt.y - lastTapPoint.y) < 45) {
      activateNitro();
      lastTap = 0;
      lastTapPoint = null;
    } else {
      lastTap = now;
      lastTapPoint = pt;
    }
  });

  window.addEventListener('keydown', e => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code) && state.active) e.preventDefault();
    state.keys[e.code] = true;
  });
  window.addEventListener('keyup', e => { state.keys[e.code] = false; });

  document.querySelectorAll('.m-key').forEach(btn => {
    const getKey = () => {
      if (state.level !== 3) return btn.dataset.key;

      const mapping = {
        forward: 'KeyW',
        backward: 'KeyS',
        left: 'KeyA',
        right: 'KeyD'
      };
      return mapping[btn.dataset.role] || btn.dataset.key;
    };

    let activeKey = null;
    const release = () => {
      if (activeKey) state.keys[activeKey] = false;
      activeKey = null;
    };

    btn.addEventListener('pointerdown', e => {
      e.preventDefault();
      if (state.level === 1) return;
      activeKey = getKey();
      state.keys[activeKey] = true;
    });
    btn.addEventListener('pointerup', e => {
      e.preventDefault();
      release();
    });
    btn.addEventListener('pointercancel', release);
    btn.addEventListener('pointerleave', release);
  });

  els.speedSlider.addEventListener('input', () => {
    if (state.active) return;
    state.speed = Number(els.speedSlider.value);
    updateSpeedDisplay();
  });

  els.levelTabs.querySelectorAll('[data-level]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = Number(btn.dataset.level);
      if (id <= state.unlocked || state.completed[id]) setupLevel(id, true);
    });
  });

  document.querySelectorAll('[data-dev-level]').forEach(btn => {
    btn.addEventListener('click', () => {
      const targetLevel = Number(btn.dataset.devLevel);
      if (targetLevel >= 1 && targetLevel <= 3) setupLevel(targetLevel, true);
    });
  });

  els.startBtn.addEventListener('click', () => {
    if (state.active) return;
    if (state.finished) setupLevel(state.level, false);
    state.active = true;
    playSound('start');
    state.startTime = performance.now();
    lastTs = state.startTime;
    els.startBtn.disabled = true;
    els.startBtn.textContent = 'Идёт заезд...';
    els.finishLevelBtn.disabled = false;
    els.speedSlider.disabled = true;
    canvas.focus();
    requestAnimationFrame(loop);
    if (window.innerWidth <= 900 && canvas) canvas.scrollIntoView({ behavior: 'smooth', block: 'center' });
  });

  els.resetBtn.addEventListener('click', () => setupLevel(state.level, false));
  els.randomTrackBtn.addEventListener('click', () => {
    if (state.level < 3) setupLevel(state.level, true);
  });
  els.finishLevelBtn.addEventListener('click', () => {
    if (state.active) finishCurrentLevel(false, 'Уровень завершён досрочно.');
  });
  els.finishAllBtn.addEventListener('click', saveAllAndGoRating);

  els.modalNextBtn.addEventListener('click', () => {
    els.levelModal.hidden = true;
    if (state.level < 3) setupLevel(state.level + 1, true);
    else saveAllAndGoRating();
  });

  els.modalRetryBtn.addEventListener('click', () => {
    els.levelModal.hidden = true;
    setupLevel(state.level, true);
  });

  setupLevel(1, true);
})();

