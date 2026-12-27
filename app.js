// --- 1. INDEXEDDB WRAPPER CON SNAPSHOTS ROTATIVOS ---
const DB_NAME = 'StudyRPG_DB';
const STORE_NAME = 'state_store';

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE_NAME);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function dbGet(key) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function dbSet(key, val) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(val, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function readFileAsTextUTF8(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => resolve(String(e.target.result || ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file, 'UTF-8');
  });
}

// --- 2. UTILIDADES DE TEXTO, PARSER DE CÓDICES Y LATEX ---
function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function renderKatexInElement(el) {
  if (!el || typeof renderMathInElement !== 'function') return;
  try {
    renderMathInElement(el, {
      delimiters: [
        { left: '$$', right: '$$', display: true },
        { left: '$', right: '$', display: false },
        { left: '\\[', right: '\\]', display: true },
        { left: '\\(', right: '\\)', display: false }
      ],
      throwOnError: false
    });
  } catch (e) {}
}

function setMathContent(el, rawText) {
  if (!el) return;
  const wrapper = document.createElement('div');
  wrapper.className = 'math-content';
  wrapper.innerHTML = escapeHtml(rawText).replace(/\n/g, '<br>');
  el.innerHTML = '';
  el.appendChild(wrapper);
  renderKatexInElement(wrapper);
}

// Detecta prefijo CapX[PNy] o CapX[RNy] y extrae Códice, Tipo (P/R) y Nivel (1,2,3)
function parseCodexMetadata(rawTitle) {
  const clean = String(rawTitle || '').trim();
  const match = clean.match(/^(Cap\s*\d+)\s*\[\s*([PR])N([123])\s*\]\s*(.*)$/i);
  if (!match) return null;

  const capNum = match[1].replace(/\s+/g, '');
  const kind = match[2].toUpperCase(); // 'P' = Pergamino, 'R' = Runas
  const level = parseInt(match[3], 10);
  const topic = (match[4] || '').trim();
  const codexCode = topic ? `${capNum} - ${topic}` : capNum;

  return { codexCode, capNum, kind, level, topic };
}

function getCodexInfoForItem(item, titleField) {
  if (item.codexCode && Number(item.codexLevel) >= 1) {
    return {
      codexCode: item.codexCode.trim(),
      level: Number(item.codexLevel)
    };
  }
  const parsed = parseCodexMetadata(item[titleField]);
  if (parsed) {
    return { codexCode: parsed.codexCode, level: parsed.level };
  }
  return { codexCode: '', level: 0 };
}

function formatScrollPageHtml(rawBlock) {
  const lines = rawBlock.split(/\r?\n/);
  let html = '';
  let inList = false;

  const formatInline = (txt) => {
    let safe = escapeHtml(txt);
    safe = safe.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    return safe;
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || /^[-*_]{3,}$/.test(trimmed)) {
      if (inList) { html += '</ul>'; inList = false; }
      continue;
    }
    if (trimmed.startsWith('### ')) {
      if (inList) { html += '</ul>'; inList = false; }
      html += `<h5>${formatInline(trimmed.slice(4))}</h5>`;
    } else if (trimmed.startsWith('## ')) {
      if (inList) { html += '</ul>'; inList = false; }
      html += `<h4>${formatInline(trimmed.slice(3))}</h4>`;
    } else if (trimmed.startsWith('# ')) {
      if (inList) { html += '</ul>'; inList = false; }
      html += `<h4>${formatInline(trimmed.slice(2))}</h4>`;
    } else if (/^[-*•]\s+/.test(trimmed)) {
      if (!inList) { html += '<ul>'; inList = true; }
      html += `<li>${formatInline(trimmed.replace(/^[-*•]\s+/, ''))}</li>`;
    } else {
      if (inList) { html += '</ul>'; inList = false; }
      html += `<p style="color:var(--text); margin-bottom:10px;">${formatInline(trimmed)}</p>`;
    }
  }
  if (inList) html += '</ul>';
  return html || '<p style="color:var(--muted);">(Página vacía)</p>';
}

function setRichScrollContent(el, rawBlock) {
  if (!el) return;
  const wrapper = document.createElement('div');
  wrapper.className = 'math-content';
  wrapper.innerHTML = formatScrollPageHtml(rawBlock);
  el.innerHTML = '';
  el.appendChild(wrapper);
  renderKatexInElement(wrapper);
}

function paginateScrollBody(body) {
  const lines = String(body || '').split(/\r?\n/);
  const blocks = [];
  let current = [];
  let inDisplayMath = false;

  for (const line of lines) {
    const t = line.trim();
    if (t.startsWith('# PERGAMINO:')) continue;
    if (/^[-*_]{3,}$/.test(t)) continue;

    const ddMatches = (t.match(/\$\$/g) || []).length;
    if (ddMatches % 2 === 1) inDisplayMath = !inDisplayMath;

    const isMajorHeading = !inDisplayMath && (t.startsWith('## ') || t.startsWith('# '));

    if (!inDisplayMath && t === '' && current.length > 0) {
      blocks.push(current.join('\n'));
      current = [];
    } else if (isMajorHeading && current.length > 0) {
      blocks.push(current.join('\n'));
      current = [line];
    } else {
      current.push(line);
    }
  }
  if (current.length > 0) blocks.push(current.join('\n'));

  const pages = [];
  let pageBuf = [];
  let charCount = 0;
  const TARGET_CHARS = 1000;

  for (const blk of blocks) {
    const tBlk = blk.trim();
    const startsWithMajor = tBlk.startsWith('## ') || tBlk.startsWith('# ');
    if (pageBuf.length > 0 && (charCount + blk.length > TARGET_CHARS || startsWithMajor)) {
      pages.push(pageBuf.join('\n\n'));
      pageBuf = [blk];
      charCount = blk.length;
    } else {
      pageBuf.push(blk);
      charCount += blk.length;
    }
  }
  if (pageBuf.length > 0) pages.push(pageBuf.join('\n\n'));
  return pages.length > 0 ? pages : ['(Este pergamino todavía no tiene contenido.)'];
}

// --- 3. UTILIDADES DE FECHA LOCAL CON CORTE A LAS 03:00 AM ---
function formatLocalYMD(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

const dateKey = (offsetDays = 0) => {
  const d = new Date();
  d.setHours(d.getHours() - 3);
  d.setDate(d.getDate() + offsetDays);
  return formatLocalYMD(d);
};

const getWeekKey = () => {
  const d = new Date();
  d.setHours(d.getHours() - 3);
  const day = d.getDay() || 7;
  d.setDate(d.getDate() - day + 1);
  return formatLocalYMD(d);
};

let state = {
  xp: { total: 0, INT: 0, VIT: 0, DIS: 0, SAB: 0 },
  decks: [],
  scrolls: [],
  events: [],
  history: {},
  customHabits: [],
  streak: { count: 0, lastActiveDate: null, shieldWeek: null, shieldUsed: false },
  debuffs: { badSleepDays: 0, badPhoneDays: 0, noTrainDays: 0, lowStudyDays: 0 },
  stats: { totalMins: 0, totalTrainings: 0, deepStudyStreak: 0, lastDeepStudyDate: null },
  weekly: { weekKey: getWeekKey(), mins: 0, bossDefeated: false, totalBossWins: 0 },
  cosmetics: { avatar: '🧙‍♂️', theme: 'default' },
  daily: {
    date: dateKey(0), mins: 0, cards: 0, cardXp: 0, xpEarned: 0,
    scrollCompleted: false, checkinDone: false, checkinSnapshot: null,
    missions: [], claimedMissions: []
  },
  lastBackup: null,
  snapIndex: 0
};

function generateDailyMissions(today) {
  const pool = [
    { id: 'cards20', label: 'Repasar 20 runas hoy', xp: 40, attr: 'INT' },
    { id: 'focus60', label: 'Estudiar al menos 60 min hoy', xp: 50, attr: 'INT' },
    { id: 'scroll_complete', label: 'Completar la lectura de un pergamino (100%)', xp: 40, attr: 'SAB' },
    { id: 'review_sab', label: 'Completar el Check-in Nocturno', xp: 35, attr: 'SAB' }
  ];
  const seed = today.split('-').reduce((a, b) => a + parseInt(b, 10), 0);
  return [
    { id: 'min_day', label: 'Día mínimo: 20 min estudio + Check-in', xp: 50, attr: 'SAB' },
    pool[seed % pool.length],
    pool[(seed + 1) % pool.length]
  ];
}

function getDailyXpTotal(dKey) {
  if (dKey === state.daily?.date && typeof state.daily.xpEarned === 'number') {
    return state.daily.xpEarned;
  }
  if (state.history?.[dKey] && typeof state.history[dKey].xp === 'number') {
    return state.history[dKey].xp;
  }
  return state.events
    .filter(e => e.date === dKey)
    .reduce((acc, e) => acc + (e.xp || 0), 0);
}

function syncTodayHistory() {
  if (!state.daily || !state.daily.date) return;
  if (typeof state.daily.xpEarned !== 'number') {
    state.daily.xpEarned = state.events
      .filter(e => e.date === state.daily.date)
      .reduce((acc, e) => acc + (e.xp || 0), 0);
  }
  state.history = state.history || {};
  state.history[state.daily.date] = {
    mins: state.daily.mins || 0,
    cards: state.daily.cards || 0,
    xp: state.daily.xpEarned || 0,
    checkin: !!state.daily.checkinDone
  };
  const keys = Object.keys(state.history).sort();
  while (keys.length > 30) {
    delete state.history[keys.shift()];
  }
}

async function initApp() {
  if (navigator.storage && navigator.storage.persist) {
    navigator.storage.persist().catch(() => {});
  }
  const saved = await dbGet('main_state');
  if (saved) {
    state = {
      ...state,
      ...saved,
      scrolls: saved.scrolls || [],
      history: saved.history || {},
      streak: { ...state.streak, ...(saved.streak || {}) },
      debuffs: {
        badSleepDays: 0,
        badPhoneDays: 0,
        noTrainDays: 0,
        lowStudyDays: 0,
        ...(saved.debuffs || {})
      },
      stats: {
        totalMins: saved.stats?.totalMins || (saved.weekly?.mins || 0),
        totalTrainings: saved.stats?.totalTrainings || 0,
        deepStudyStreak: saved.stats?.deepStudyStreak || 0,
        lastDeepStudyDate: saved.stats?.lastDeepStudyDate || null
      },
      weekly: { ...state.weekly, ...(saved.weekly || {}) },
      cosmetics: { ...state.cosmetics, ...(saved.cosmetics || {}) },
      customHabits: saved.customHabits || []
    };
  }

  // Auto-etiquetar pergaminos y mazos existentes que ya tengan prefijo CapX[PNy] / CapX[RNy]
  state.scrolls.forEach(s => {
    if (!s.codexCode) {
      const p = parseCodexMetadata(s.title);
      if (p) { s.codexCode = p.codexCode; s.codexLevel = p.level; }
    }
  });
  state.decks.forEach(d => {
    if (!d.codexCode) {
      const p = parseCodexMetadata(d.name);
      if (p) { d.codexCode = p.codexCode; d.codexLevel = p.level; }
    }
  });

  if (Array.isArray(state.events) && state.events.length > 15) {
    state.events = state.events.slice(0, 15);
  }

  const today = dateKey(0);
  const yesterday = dateKey(-1);
  const wk = getWeekKey();

  if (state.streak.shieldWeek !== wk) {
    state.streak.shieldWeek = wk;
    state.streak.shieldUsed = false;
  }

  if (state.weekly.weekKey !== wk) {
    state.weekly.weekKey = wk;
    state.weekly.mins = 0;
    state.weekly.bossDefeated = false;
  }

  if (state.streak.lastActiveDate && state.streak.lastActiveDate < yesterday && state.streak.count > 0) {
    if (!state.streak.shieldUsed && state.streak.lastActiveDate === dateKey(-2)) {
      state.streak.shieldUsed = true;
      state.streak.lastActiveDate = yesterday;
      showToast('🛡️ ¡Tu Escudo Semanal salvó tu racha de ayer!');
    } else {
      state.streak.count = 0;
    }
  }

  if (!state.daily || state.daily.date !== today) {
    // Evaluar el día anterior antes de abrir el nuevo día
    if (state.daily && state.daily.date) {
      const prevMins = state.daily.mins || 0;
      if (prevMins < 60) {
        state.debuffs.lowStudyDays = (state.debuffs.lowStudyDays || 0) + 1;
      } else {
        state.debuffs.lowStudyDays = 0;
      }

      if (prevMins >= 120) {
        if (state.stats.lastDeepStudyDate === yesterday || state.stats.lastDeepStudyDate === state.daily.date) {
          // Ya contado o consecutivo
        }
      } else if (state.stats.lastDeepStudyDate && state.stats.lastDeepStudyDate < yesterday) {
        state.stats.deepStudyStreak = 0;
      }
    }

    state.daily = {
      date: today, mins: 0, cards: 0, cardXp: 0, xpEarned: 0,
      scrollCompleted: false, checkinDone: false, checkinSnapshot: null,
      missions: generateDailyMissions(today), claimedMissions: []
    };
    syncTodayHistory();
    await saveState();
  } else {
    if (!state.daily.missions || state.daily.missions.length === 0) {
      state.daily.missions = generateDailyMissions(today);
    }
    if ((state.daily.mins || 0) >= 60) {
      state.debuffs.lowStudyDays = 0;
    }
    syncTodayHistory();
  }

  applyTheme(state.cosmetics.theme);
  checkMissions();
  renderAll();
}

async function saveState() {
  syncTodayHistory();
  state.snapIndex = (state.snapIndex + 1) % 3;
  await dbSet('main_state', state);
  await dbSet('snapshot_' + state.snapIndex, state);
}

// --- 4. CURVA DE NIVELES (HASTA 20), BUFFS, DEBUFFS Y CÓDICES ---
const MAX_LEVEL = 20;

// Niveles 1->2 (400), 2->3 (600), 3->4 (700) intactos; salto progresivo desde nivel 4->5 hasta 20
function getLevelRequirement(lvl) {
  if (lvl === 1) return 400;
  if (lvl === 2) return 600;
  if (lvl === 3) return 700;
  return 700 + (lvl - 3) * 350;
}

function calcLevel(totalXp) {
  let lvl = 1;
  let rem = totalXp;
  while (lvl < MAX_LEVEL) {
    const req = getLevelRequirement(lvl);
    if (rem < req) return { lvl, rem, req, isMax: false };
    rem -= req;
    lvl++;
  }
  const maxReq = getLevelRequirement(MAX_LEVEL - 1);
  return { lvl: MAX_LEVEL, rem: maxReq, req: maxReq, isMax: true };
}

function calcAttrProgress(attrXp) {
  let lvl = 1, req = 250, rem = attrXp;
  while (rem >= req && lvl < 20) {
    rem -= req;
    lvl++;
    req += 75;
  }
  return { lvl, rem, req, pct: lvl >= 20 ? 100 : Math.min(100, (rem / req) * 100) };
}

function calcAttrLevel(attrXp) {
  return calcAttrProgress(attrXp).lvl;
}

function getCardXpCap() {
  const intLvl = calcAttrLevel(state.xp.INT || 0);
  return 150 + (intLvl - 1) * 15;
}

function getBossBaseLives() {
  const vitLvl = calcAttrLevel(state.xp.VIT || 0);
  return 3 + (vitLvl >= 3 ? 1 : 0) + (vitLvl >= 6 ? 1 : 0);
}

function getRankTitle(lvl) {
  if (lvl < 3) return 'Mago Aprendiz';
  if (lvl < 6) return 'Erudito del Alba';
  if (lvl < 10) return 'Custodio de Códices';
  if (lvl < 15) return 'Archimago Disciplinado';
  if (lvl < 18) return 'Señor del Conocimiento';
  return 'Fénix Inmortal';
}

function getActiveBuffs() {
  const buffs = [];
  let mult = 1.0;

  if (state.streak.count >= 7) {
    mult += 0.25;
    buffs.push(`🔥 Racha ${state.streak.count}d (+25%)`);
  } else if (state.streak.count >= 3) {
    mult += 0.10;
    buffs.push(`🔥 Racha ${state.streak.count}d (+10%)`);
  }

  if ((state.stats?.deepStudyStreak || 0) >= 3) {
    mult += 0.15;
    buffs.push(`⚡ Enfoque 2h+ x${state.stats.deepStudyStreak}d (+15%)`);
  }

  return { mult, list: buffs };
}

function getActiveDebuffs() {
  const list = [];
  if ((state.debuffs.badSleepDays || 0) >= 2) list.push(`😴 Sueño <6h (${state.debuffs.badSleepDays}d)`);
  if ((state.debuffs.badPhoneDays || 0) >= 2) list.push(`📵 Celular >5h (${state.debuffs.badPhoneDays}d)`);
  if ((state.debuffs.noTrainDays || 0) >= 2) list.push(`🏋️ Sin entrenar (${state.debuffs.noTrainDays}d)`);
  if ((state.debuffs.lowStudyDays || 0) >= 2) list.push(`📚 Estudio <60m (${state.debuffs.lowStudyDays}d)`);

  // -10% por cada debuff activo (tope -30%), reducido por Disciplina (-2% por nivel > 1)
  const disLvl = calcAttrLevel(state.xp.DIS || 0);
  const rawPenalty = Math.min(0.30, list.length * 0.10);
  const penalty = list.length > 0 ? Math.max(0, rawPenalty - (disLvl - 1) * 0.02) : 0;
  return { penalty, list };
}

function awardXP(baseAmount, attr, reason, meta = {}) {
  if (baseAmount <= 0) return 0;
  const { mult } = getActiveBuffs();
  const { penalty } = getActiveDebuffs();
  const netMult = Math.max(0.5, mult - penalty);
  const finalAmount = Math.max(1, Math.round(baseAmount * netMult));

  state.xp.total += finalAmount;
  state.xp[attr] = (state.xp[attr] || 0) + finalAmount;
  state.daily.xpEarned = (state.daily.xpEarned || 0) + finalAmount;

  state.events.unshift({ date: dateKey(0), text: reason, xp: finalAmount, attr, ...meta });
  if (state.events.length > 15) state.events.length = 15;
  showToast(`+${finalAmount} XP (${attr}) · ${reason}`);
  return finalAmount;
}

function registerStudyMinutes(mins) {
  if (mins <= 0) return;
  const prevDailyMins = state.daily.mins || 0;
  state.daily.mins = prevDailyMins + mins;
  state.weekly.mins = (state.weekly.mins || 0) + mins;
  state.stats.totalMins = (state.stats.totalMins || 0) + mins;

  // Si alcanzó los 60 min hoy, limpia el debuff de poco estudio
  if (state.daily.mins >= 60) {
    state.debuffs.lowStudyDays = 0;
  }

  // Si cruzó los 120 min (2 horas) hoy, actualiza racha de estudio profundo (3 días seguidos = buff)
  if (prevDailyMins < 120 && state.daily.mins >= 120) {
    const today = dateKey(0);
    const yesterday = dateKey(-1);
    if (state.stats.lastDeepStudyDate !== today) {
      if (state.stats.lastDeepStudyDate === yesterday) {
        state.stats.deepStudyStreak = (state.stats.deepStudyStreak || 0) + 1;
      } else {
        state.stats.deepStudyStreak = 1;
      }
      state.stats.lastDeepStudyDate = today;

      if (state.stats.deepStudyStreak >= 3) {
        awardXP(80, 'INT', `¡Buff! 2h+ estudio (${state.stats.deepStudyStreak} días seguidos)`);
      } else {
        awardXP(40, 'INT', `Meta diaria +2 hs (${state.stats.deepStudyStreak}/3 días)`);
      }
    }
  }
}

// Agrupa pergaminos y mazos en Códices (N1, N2, N3)
function buildCodexGroups() {
  const map = new Map();
  const unassignedScrolls = [];
  const unassignedDecks = [];

  const ensureCodex = (code) => {
    if (!map.has(code)) {
      map.set(code, {
        code,
        levels: {
          1: { scroll: null, deck: null },
          2: { scroll: null, deck: null },
          3: { scroll: null, deck: null }
        }
      });
    }
    return map.get(code);
  };

  state.scrolls.forEach(s => {
    const info = getCodexInfoForItem(s, 'title');
    if (info.codexCode && [1, 2, 3].includes(info.level)) {
      const grp = ensureCodex(info.codexCode);
      grp.levels[info.level].scroll = s;
    } else {
      unassignedScrolls.push(s);
    }
  });

  state.decks.forEach(d => {
    const info = getCodexInfoForItem(d, 'name');
    if (info.codexCode && [1, 2, 3].includes(info.level)) {
      const grp = ensureCodex(info.codexCode);
      grp.levels[info.level].deck = d;
    } else {
      unassignedDecks.push(d);
    }
  });

  const codices = Array.from(map.values()).sort((a, b) =>
    a.code.localeCompare(b.code, undefined, { numeric: true, sensitivity: 'base' })
  );

  codices.forEach(c => {
    // Medalla Dorada: los 3 pergaminos del Códice leídos con nota 3 o 4
    const s1 = c.levels[1].scroll;
    const s2 = c.levels[2].scroll;
    const s3 = c.levels[3].scroll;
    c.hasGoldMedal = Boolean(
      s1 && (s1.rating || 0) >= 3 &&
      s2 && (s2.rating || 0) >= 3 &&
      s3 && (s3.rating || 0) >= 3
    );
    c.totalCards = [1, 2, 3].reduce((sum, lvl) => sum + (c.levels[lvl].deck?.cards?.length || 0), 0);
  });

  return { codices, unassignedScrolls, unassignedDecks };
}

function getGoldMedalsCount() {
  return buildCodexGroups().codices.filter(c => c.hasGoldMedal).length;
}

async function deleteEvent(idx) {
  const ev = state.events[idx];
  if (!ev) return;
  if (!confirm(`¿Eliminar "${ev.text}" (-${ev.xp} XP de ${ev.attr})?`)) return;

  state.xp.total = Math.max(0, (state.xp.total || 0) - ev.xp);
  state.xp[ev.attr] = Math.max(0, (state.xp[ev.attr] || 0) - ev.xp);

  if (ev.date === dateKey(0)) {
    state.daily.xpEarned = Math.max(0, (state.daily.xpEarned || 0) - ev.xp);
    if (ev.mins) {
      state.daily.mins = Math.max(0, state.daily.mins - ev.mins);
      state.weekly.mins = Math.max(0, (state.weekly.mins || 0) - ev.mins);
      state.stats.totalMins = Math.max(0, (state.stats.totalMins || 0) - ev.mins);
    }
    if (ev.cards) {
      state.daily.cards = Math.max(0, state.daily.cards - ev.cards);
      state.daily.cardXp = Math.max(0, state.daily.cardXp - ev.xp);
    }
  } else if (state.history?.[ev.date]) {
    state.history[ev.date].xp = Math.max(0, (state.history[ev.date].xp || 0) - ev.xp);
  }

  state.events.splice(idx, 1);
  await saveState();
  renderAll();
  showToast('Registro eliminado');
}

async function resetProgress() {
  if (!confirm('¿Reiniciar todo tu avance (XP, nivel, racha, desbloqueables e historial)? Tus códices, pergaminos y mazos se mantendrán intactos.')) return;

  const today = dateKey(0);
  const wk = getWeekKey();

  state.xp = { total: 0, INT: 0, VIT: 0, DIS: 0, SAB: 0 };
  state.events = [];
  state.history = {};
  state.streak = { count: 0, lastActiveDate: null, shieldWeek: wk, shieldUsed: false };
  state.debuffs = { badSleepDays: 0, badPhoneDays: 0, noTrainDays: 0, lowStudyDays: 0 };
  state.stats = { totalMins: 0, totalTrainings: 0, deepStudyStreak: 0, lastDeepStudyDate: null };
  state.weekly = { weekKey: wk, mins: 0, bossDefeated: false, totalBossWins: 0 };
  state.cosmetics = { avatar: '🧙‍♂️', theme: 'default' };
  state.daily = {
    date: today, mins: 0, cards: 0, cardXp: 0, xpEarned: 0,
    scrollCompleted: false, checkinDone: false, checkinSnapshot: null,
    missions: generateDailyMissions(today), claimedMissions: []
  };
  checkinEditing = false;

  state.decks.forEach(d => {
    d.cards.forEach(c => {
      c.nextDue = 0;
      c.interval = 0;
      c.lapses = 0;
    });
  });

  state.scrolls.forEach(s => {
    s.progressPct = 0;
    s.lastPage = 0;
    s.rating = 0;
    s.lastRead = null;
    s.readCount = 0;
  });

  ['chk-sleep6', 'chk-sleep75', 'chk-train', 'chk-phone5', 'chk-phone3'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.checked = false;
  });
  document.getElementById('row-sleep75').style.display = 'none';
  document.getElementById('row-phone3').style.display = 'none';

  applyTheme('default');
  await saveState();
  renderAll();
  showToast('Avance reiniciado. Tu biblioteca sigue intacta.');
}

function evaluateMinimumDay() {
  if (state.daily.mins >= 20 && state.daily.checkinDone) {
    const today = dateKey(0);
    if (state.streak.lastActiveDate !== today) {
      state.streak.count += 1;
      state.streak.lastActiveDate = today;
      showToast(`🔥 ¡Día mínimo cumplido! Racha: ${state.streak.count} días`);
    }
  }
}

function checkMissions() {
  if (!state.daily.missions) return;
  state.daily.missions.forEach(m => {
    if (state.daily.claimedMissions.includes(m.id)) return;
    let completed = false;
    if (m.id === 'min_day') completed = state.daily.mins >= 20 && state.daily.checkinDone;
    if (m.id === 'cards20') completed = state.daily.cards >= 20;
    if (m.id === 'focus60') completed = state.daily.mins >= 60;
    if (m.id === 'scroll_complete') completed = !!state.daily.scrollCompleted;
    if (m.id === 'review_sab') completed = state.daily.checkinDone;

    if (completed) {
      state.daily.claimedMissions.push(m.id);
      awardXP(m.xp, m.attr, `Misión: ${m.label}`);
    }
  });
}

// --- 5. 10 AVATARES Y 9 TEMAS OSCUROS DESBLOQUEABLES (NO LINEALES) ---
function getUnlockContext() {
  const { lvl } = calcLevel(state.xp.total);
  const { codices } = buildCodexGroups();
  const medals = codices.filter(c => c.hasGoldMedal).length;
  return {
    lvl,
    intLvl: calcAttrLevel(state.xp.INT || 0),
    vitLvl: calcAttrLevel(state.xp.VIT || 0),
    disLvl: calcAttrLevel(state.xp.DIS || 0),
    sabLvl: calcAttrLevel(state.xp.SAB || 0),
    streak: state.streak.count || 0,
    bossWins: state.weekly.totalBossWins || 0,
    medals,
    codicesCount: codices.length,
    totalMins: state.stats?.totalMins || 0,
    totalTrainings: state.stats?.totalTrainings || 0
  };
}

const AVATARS = [
  { icon: '🧙‍♂️', name: 'Mago Aprendiz', desc: 'Inicial', check: () => true },
  { icon: '🦉', name: 'Búho Vigilante', desc: 'Nivel 4', check: c => c.lvl >= 4 },
  { icon: '🛡️', name: 'Escudero Estoico', desc: 'DIS 3 + 2 Medallas 🏅', check: c => c.disLvl >= 3 && c.medals >= 2 },
  { icon: '🐺', name: 'Lobo del Alba', desc: 'VIT 3 + 3 entrenos', check: c => c.vitLvl >= 3 && c.totalTrainings >= 3 },
  { icon: '📜', name: 'Escriba Arcano', desc: 'SAB 3 + 3 Medallas 🏅', check: c => c.sabLvl >= 3 && c.medals >= 3 },
  { icon: '⚔️', name: 'Cazador de Olvido', desc: 'Derrotar 2 Jefes', check: c => c.bossWins >= 2 },
  { icon: '🔮', name: 'Oráculo de Runas', desc: 'Nivel 8 + INT 6', check: c => c.lvl >= 8 && c.intLvl >= 6 },
  { icon: '🦁', name: 'Guardián Solar', desc: 'Nivel 12 + 5 Medallas 🏅', check: c => c.lvl >= 12 && c.medals >= 5 },
  { icon: '🐉', name: 'Señor de Códices', desc: 'Atrib. Nvl 5 + 15 Jefes', check: c => c.intLvl >= 5 && c.vitLvl >= 5 && c.disLvl >= 5 && c.sabLvl >= 5 && c.bossWins >= 15 },
  { icon: '🔥', name: 'Fénix Inmortal', desc: 'Nivel 16 + 8 Medallas 🏅', check: c => c.lvl >= 16 && c.medals >= 8 }
];

const THEMES = [
  { id: 'default', name: 'Abismo Cobalto', swatch: '#256396', desc: 'Inicial', check: () => true },
  { id: 'forest', name: 'Verde Bosque', swatch: '#1f7a56', desc: 'VIT 2 + 1 Medalla 🏅', check: c => c.vitLvl >= 2 && c.medals >= 1 },
  { id: 'slate', name: 'Pizarra Nocturna', swatch: '#3f588a', desc: 'DIS 3 + 1 Jefe', check: c => c.disLvl >= 3 && c.bossWins >= 1 },
  { id: 'arcane', name: 'Amatista Velada', swatch: '#6b3fa0', desc: 'Nivel 4', check: c => c.lvl >= 4 },
  { id: 'crimson', name: 'Rubí Sombrío', swatch: '#99334d', desc: 'Derrotar 3 Jefes', check: c => c.bossWins >= 3 },
  { id: 'teal', name: 'Fiordo Profundo', swatch: '#1d7582', desc: 'INT 5 + 3 Medallas 🏅', check: c => c.intLvl >= 5 && c.medals >= 3 },
  { id: 'obsidian', name: 'Obsidiana Terracota', swatch: '#944835', desc: 'Nivel 8 + 4 Jefes', check: c => c.lvl >= 8 && c.bossWins >= 4 },
  { id: 'bronze', name: 'Forja de Bronce', swatch: '#8c5c26', desc: 'Nivel 12 + 6 Jefes', check: c => c.lvl >= 12 && c.bossWins >= 6 },
  { id: 'coppergold', name: 'Cobre y Dorado', swatch: '#e6b450', desc: 'Nivel 16 + 10 Medallas 🏅', check: c => c.lvl >= 16 && c.medals >= 10 }
];

function applyTheme(themeId) {
  document.body.className = themeId && themeId !== 'default' ? `theme-${themeId}` : '';
}

async function selectAvatar(icon) {
  state.cosmetics.avatar = icon;
  await saveState();
  renderAll();
}

async function selectTheme(themeId) {
  state.cosmetics.theme = themeId;
  applyTheme(themeId);
  await saveState();
  renderAll();
}

// --- 6. NAVEGACIÓN, TRACKER INTERACTIVO, MEDIDOR DE ESPACIO Y RENDER ---
let inspectedDayKey = null;

function switchTab(tabName) {
  document.querySelectorAll('.tab-view').forEach(el => el.classList.remove('active'));
  document.querySelectorAll('nav button').forEach(el => el.classList.remove('active'));
  document.getElementById('tab-' + tabName).classList.add('active');
  document.querySelector(`nav button[data-tab="${tabName}"]`).classList.add('active');
  renderAll();
  if (tabName === 'mas') updateStorageMeter();
}

function switchLibrarySubtab(sub) {
  document.getElementById('subtab-btn-codices').classList.toggle('selected', sub === 'codices');
  document.getElementById('subtab-btn-importar').classList.toggle('selected', sub === 'importar');
  document.getElementById('lib-codices').style.display = sub === 'codices' ? 'block' : 'none';
  document.getElementById('lib-importar').style.display = sub === 'importar' ? 'block' : 'none';
  if (sub === 'importar') renderReassignSelectors();
}

function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.style.display = 'block';
  clearTimeout(el._t);
  el._t = setTimeout(() => el.style.display = 'none', 3000);
}

function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
}

async function updateStorageMeter() {
  const sizeEl = document.getElementById('storage-data-size');
  const quotaEl = document.getElementById('storage-device-quota');
  if (!sizeEl || !quotaEl) return;

  try {
    const jsonBytes = new Blob([JSON.stringify(state)]).size;
    sizeEl.textContent = `${formatBytes(jsonBytes)} (≈ ${formatBytes(jsonBytes * 4)} con copias)`;

    if (navigator.storage && navigator.storage.estimate) {
      const est = await navigator.storage.estimate();
      const used = formatBytes(est.usage || 0);
      const quota = est.quota ? formatBytes(est.quota) : 'N/D';
      quotaEl.textContent = `${used} usados de ${quota}`;
    } else {
      quotaEl.textContent = 'No disponible en este navegador';
    }
  } catch (e) {
    sizeEl.textContent = 'Error al calcular';
  }
}

function inspectWeekDay(dKey) {
  inspectedDayKey = inspectedDayKey === dKey ? null : dKey;
  renderWeekTracker();
}

function renderWeekTracker() {
  const dayNames = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
  const fullDayNames = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
  const container = document.getElementById('week-tracker');
  const detailEl = document.getElementById('week-day-detail');
  let html = '';

  for (let offset = -6; offset <= 0; offset++) {
    const dKey = dateKey(offset);
    const dObj = new Date(dKey + 'T12:00:00');
    const dayName = dayNames[dObj.getDay()];
    const dayNum = dObj.getDate();
    const isToday = offset === 0;

    const hist = state.history?.[dKey];
    const hasEvents = state.events.some(e => e.date === dKey);
    const isStreakDay = state.streak.lastActiveDate === dKey;

    const mins = hist ? (hist.mins || 0) : 0;
    const cards = hist ? (hist.cards || 0) : 0;
    const checkin = hist ? !!hist.checkin : false;

    const isComplete = (mins >= 20 && checkin) || isStreakDay;
    const isPartial = !isComplete && (mins > 0 || cards > 0 || checkin || hasEvents);

    let cls = 'day-cell';
    if (isToday) cls += ' today';
    if (inspectedDayKey === dKey) cls += ' inspected';
    if (isComplete) cls += ' complete';
    else if (isPartial) cls += ' partial';

    const icon = isComplete ? '✅' : (isPartial ? '🔥' : '·');
    const subLabel = mins > 0 ? `${mins}m` : `${dayNum}`;

    html += `<div class="${cls}" onclick="inspectWeekDay('${dKey}')">
      <div class="d-name">${dayName}</div>
      <div class="d-icon">${icon}</div>
      <div class="d-mins">${subLabel}</div>
    </div>`;
  }
  container.innerHTML = html;

  if (!inspectedDayKey) {
    detailEl.style.display = 'none';
    return;
  }

  const dObj = new Date(inspectedDayKey + 'T12:00:00');
  const labelFecha = `${fullDayNames[dObj.getDay()]} ${dObj.getDate()}/${dObj.getMonth() + 1}`;
  const hist = state.history?.[inspectedDayKey] || { mins: 0, cards: 0, checkin: false };
  const xpDay = getDailyXpTotal(inspectedDayKey);

  detailEl.style.display = 'block';
  detailEl.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
      <strong style="color:var(--primary);">📅 ${labelFecha}${inspectedDayKey === dateKey(0) ? ' (Hoy)' : ''}</strong>
      <span style="font-size:0.78rem; color:var(--muted);">${hist.checkin ? '✅ Check-in hecho' : '⏳ Sin check-in'}</span>
    </div>
    <div style="display:flex; justify-content:space-between; gap:8px; font-size:0.85rem;">
      <span>⏱️ <strong>${hist.mins || 0} min</strong></span>
      <span>🃏 <strong>${hist.cards || 0} runas</strong></span>
      <span>✨ <strong style="color:var(--success);">+${xpDay} XP</strong></span>
    </div>
  `;
}

function getScrollRatingMeta(rating) {
  if (rating === 1) return { label: '🔴 1·Disperso', cls: 'srs-hard' };
  if (rating === 2) return { label: '🟠 2·Difuso', cls: 'srs-learning' };
  if (rating === 3) return { label: '🟡 3·Claro ✓', cls: 'srs-new' };
  if (rating === 4) return { label: '🟢 4·Dominado ✓', cls: 'srs-mastered' };
  return { label: '⚪ Sin leer', cls: 'srs-new' };
}

function renderAll() {
  const { lvl, rem, req, isMax } = calcLevel(state.xp.total);
  const rank = getRankTitle(lvl);
  const { mult, list: buffList } = getActiveBuffs();
  const { penalty, list: debuffList } = getActiveDebuffs();
  const netMult = Math.max(0.5, mult - penalty).toFixed(2);
  const unlockCtx = getUnlockContext();

  document.getElementById('hdr-avatar').textContent = state.cosmetics.avatar;
  document.getElementById('hdr-title').textContent = rank;
  document.getElementById('hdr-sub').textContent = `Nivel ${lvl}/${MAX_LEVEL}`;
  document.getElementById('hdr-streak').textContent = `🔥 ${state.streak.count}d (x${netMult})`;
  document.getElementById('hdr-xp').textContent = isMax ? 'MAX' : `${rem} / ${req} XP`;

  document.getElementById('hoy-lvl-label').textContent = `Nivel ${lvl} / ${MAX_LEVEL}`;
  document.getElementById('hoy-xp-bar').style.width = `${Math.min(100, (rem / req) * 100)}%`;
  document.getElementById('hoy-xp-text').textContent = isMax ? 'Nivel Máximo Alcanzado' : `${rem} / ${req} XP`;
  document.getElementById('hoy-shield').textContent = state.streak.shieldUsed ? '🛡️ Escudo: Usado' : '🛡️ Escudo: Disponible';
  document.getElementById('hoy-card-cap').textContent = `Runas: ${state.daily.cardXp}/${getCardXpCap()} XP`;

  const hcBadge = document.getElementById('hard-challenge-badge');
  const hcBtn = document.getElementById('btn-hard-challenge');
  if (hcBadge && hcBtn) {
    if (state.daily.hardChallengeDone) {
      hcBadge.textContent = 'Completado ✅';
      hcBadge.style.color = 'var(--success)';
      hcBtn.disabled = true;
      hcBtn.textContent = 'Reto completado por hoy';
    } else {
      hcBadge.textContent = 'Disponible';
      hcBadge.style.color = 'var(--warning)';
      hcBtn.disabled = false;
      hcBtn.textContent = 'Iniciar Reto de 5 Difíciles';
    }
  }
  document.getElementById('hoy-mins').textContent = `${state.daily.mins} min`;
  document.getElementById('hoy-cards').textContent = state.daily.cards;

  renderWeekTracker();

  const buffBox = document.getElementById('buff-box');
  if (buffList.length > 0) {
    buffBox.style.display = 'block';
    buffBox.innerHTML = `<strong>✨ Buffs activos:</strong> ${buffList.join(' · ')}`;
  } else {
    buffBox.style.display = 'none';
  }

  const debuffBox = document.getElementById('debuff-box');
  if (debuffList.length > 0) {
    debuffBox.style.display = 'block';
    debuffBox.innerHTML = `<strong>⚠️ Debuffs activos (-${Math.round(penalty * 100)}% XP):</strong> ${debuffList.join(' · ')}. Cumplí hoy para disiparlos.`;
  } else {
    debuffBox.style.display = 'none';
  }

  document.getElementById('missions-list').innerHTML = (state.daily.missions || []).map(m => {
    const done = state.daily.claimedMissions.includes(m.id);
    return `<div class="mission-item ${done ? 'done' : ''}">
      <span>${done ? '✅' : '⬜'} ${m.label}</span>
      <strong style="color:var(--primary); font-size:0.85rem;">+${m.xp} ${m.attr}</strong>
    </div>`;
  }).join('');

  const bossBadge = document.getElementById('boss-status-badge');
  const bossBtn = document.getElementById('btn-start-boss');
  if (state.weekly.bossDefeated) {
    bossBadge.textContent = 'Derrotado esta semana ✅';
    bossBadge.style.color = 'var(--success)';
    bossBtn.textContent = 'Volver a entrenar contra el Jefe (Práctica)';
  } else {
    bossBadge.textContent = 'Disponible';
    bossBadge.style.color = 'var(--purple)';
    bossBtn.textContent = 'Desafiar al Jefe Semanal';
  }

  // Check-in nocturno
  const chkMin = document.getElementById('checkin-minimized');
  const chkExp = document.getElementById('checkin-expanded');
  const chkBadge = document.getElementById('checkin-badge');
  const btnChk = document.getElementById('btn-save-checkin');
  const btnCancelEdit = document.getElementById('btn-cancel-checkin-edit');

  document.getElementById('custom-habits-checkin').innerHTML = state.customHabits.map(h =>
    `<label class="check-row">
      <span>⭐ ${escapeHtml(h.name)} <small style="color:var(--primary);">(+${h.xp} ${h.attr})</small></span>
      <input type="checkbox" class="custom-hab-chk" data-id="${h.id}" />
    </label>`
  ).join('');

  if (state.daily.checkinDone && !checkinEditing) {
    chkMin.style.display = 'flex';
    chkExp.style.display = 'none';
    const snapXp = state.daily.checkinSnapshot?.totalXp;
    document.getElementById('checkin-min-summary').textContent =
      typeof snapXp === 'number' ? `Completado hoy (+${snapXp} XP)` : 'Completado hoy';
  } else {
    chkMin.style.display = 'none';
    chkExp.style.display = 'block';
    if (checkinEditing) {
      chkBadge.textContent = 'Editando';
      chkBadge.style.color = 'var(--primary)';
      btnChk.disabled = false;
      btnChk.textContent = 'Guardar Cambios';
      btnCancelEdit.style.display = 'inline-flex';
      populateCheckinFromSnapshot();
    } else {
      chkBadge.textContent = 'Pendiente';
      chkBadge.style.color = 'var(--warning)';
      btnChk.disabled = false;
      btnChk.textContent = 'Guardar Cierre del Día';
      btnCancelEdit.style.display = 'none';
    }
  }

  document.getElementById('custom-habits-list').innerHTML = state.customHabits.length === 0
    ? '<p style="font-size:0.85rem;">Todavía no creaste hábitos personalizados.</p>'
    : state.customHabits.map(h =>
      `<div class="stat-box" style="margin-bottom:8px; display:flex; justify-content:space-between; align-items:center;">
        <div><strong>${escapeHtml(h.name)}</strong><div style="font-size:0.8rem; color:var(--muted);">+${h.xp} ${h.attr}</div></div>
        <button class="chip danger" style="flex:0;" onclick="deleteCustomHabit('${h.id}')">Borrar</button>
      </div>`
    ).join('');

  // Pestaña Héroe
  document.getElementById('hero-avatar-big').textContent = state.cosmetics.avatar;
  document.getElementById('hero-rank').textContent = `${rank} (Nvl ${lvl})`;
  document.getElementById('hero-total-xp').textContent = `XP Total acumulada: ${state.xp.total} XP`;

  const roomIcons = ['🕯️', '📖'];
  if (lvl >= 2) roomIcons.push('🪑');
  if (lvl >= 5) roomIcons.push('📚');
  if (lvl >= 8) roomIcons.push('⏳');
  if (unlockCtx.medals >= 1) roomIcons.push('🏅');
  if (unlockCtx.bossWins >= 1) roomIcons.push('🏆');
  if (lvl >= 15) roomIcons.push('🔮');
  if (lvl >= 18) roomIcons.push('🔥');
  document.getElementById('room-items').textContent = roomIcons.join(' ');

  const attrLvls = {};
  const attrHints = {
    INT: (l) => `Tope runas: ${getCardXpCap()} XP · +${(l - 1) * 2}% XP runa`,
    VIT: () => `Vidas vs Jefe: ${getBossBaseLives()} ❤️`,
    DIS: (l) => `Reduce debuffs: -${(l - 1) * 2}%`,
    SAB: () => `Crítico x2 cada 3 aciertos vs Jefe`
  };
  ['INT', 'VIT', 'DIS', 'SAB'].forEach(a => {
    const val = state.xp[a] || 0;
    const p = calcAttrProgress(val);
    attrLvls[a] = p.lvl;
    const key = a.toLowerCase();
    document.getElementById('stat-' + key).textContent = `Nvl ${p.lvl} (${val} XP)`;
    const barEl = document.getElementById('bar-' + key);
    if (barEl) barEl.style.width = `${p.pct}%`;
    const buffEl = document.getElementById('buff-' + key);
    if (buffEl) buffEl.textContent = `${attrHints[a](p.lvl)} · ${p.rem}/${p.req}`;
  });
  renderAttrRadar(attrLvls);

  document.getElementById('wk-mins').textContent = `${state.weekly.mins || 0} min`;
  document.getElementById('hero-medals').textContent = `🏅 ${unlockCtx.medals}`;
  document.getElementById('wk-bosses').textContent = unlockCtx.bossWins;
  document.getElementById('hero-deep-streak').textContent = `${state.stats?.deepStudyStreak || 0} / 3 días`;

  document.getElementById('avatar-selector').innerHTML = AVATARS.map(av => {
    const unlocked = av.check(unlockCtx);
    const sel = state.cosmetics.avatar === av.icon;
    return `<button class="unlock-item ${sel ? 'selected' : ''} ${unlocked ? '' : 'locked'}" ${unlocked ? '' : 'disabled'} onclick="selectAvatar('${av.icon}')">
      <div style="font-size:1.35rem;">${unlocked ? av.icon : '🔒'} <strong style="font-size:0.86rem;">${av.name}</strong></div>
      <div style="font-size:0.72rem; color:${unlocked ? 'var(--primary)' : 'var(--muted)'}; margin-top:4px;">${unlocked ? (sel ? '✅ Equipado' : 'Desbloqueado') : 'Req: ' + av.desc}</div>
    </button>`;
  }).join('');

  document.getElementById('theme-selector').innerHTML = THEMES.map(th => {
    const unlocked = th.check(unlockCtx);
    const sel = state.cosmetics.theme === th.id;
    return `<button class="unlock-item ${sel ? 'selected' : ''} ${unlocked ? '' : 'locked'}" ${unlocked ? '' : 'disabled'} onclick="selectTheme('${th.id}')">
      <div style="font-size:0.86rem; font-weight:700;"><span class="theme-swatch" style="background:${th.swatch};"></span>${unlocked ? th.name : '🔒 ' + th.name}</div>
      <div style="font-size:0.72rem; color:${unlocked ? 'var(--primary)' : 'var(--muted)'}; margin-top:4px;">${unlocked ? (sel ? '✅ Activo' : 'Desbloqueado') : 'Req: ' + th.desc}</div>
    </button>`;
  }).join('');

  const evList = document.getElementById('events-list');
  evList.innerHTML = state.events.length === 0
    ? 'Sin actividad registrada aún.'
    : state.events.slice(0, 15).map((e, idx) =>
      `<div class="event-row">
        <div>
          <strong style="color:var(--primary);">+${e.xp} ${e.attr}</strong> · ${escapeHtml(e.text)}
          <div style="font-size:0.75rem;">${e.date}</div>
        </div>
        <button class="chip danger" style="flex:0; min-height:36px; padding:4px 10px; font-size:0.85rem;" onclick="deleteEvent(${idx})">✕</button>
      </div>`
    ).join('');

  // Render Biblioteca Unificada por Códices + Selectores en cascada de Estudiar
  renderCodexLibrary();
  refreshStudyCascadeSelectors();

  if (editorState.deckId) {
    renderDeckEditorList();
  }

  const bStatus = document.getElementById('backup-status');
  const bAlert = document.getElementById('backup-alert');
  if (!state.lastBackup) {
    bStatus.textContent = 'Último respaldo: Nunca';
    bAlert.style.display = (state.xp.total > 100 || state.decks.length > 0 || state.scrolls.length > 0) ? 'block' : 'none';
  } else {
    const days = Math.floor((Date.now() - state.lastBackup) / 86400000);
    bStatus.textContent = `Último respaldo: hace ${days} día(s)`;
    bAlert.style.display = days >= 7 ? 'block' : 'none';
  }
}

function renderAttrRadar(lvls) {
  const svg = document.getElementById('attr-radar');
  if (!svg) return;
  const cx = 120, cy = 120, maxR = 76;
  const maxVal = Math.max(5, lvls.INT || 1, lvls.VIT || 1, lvls.DIS || 1, lvls.SAB || 1);
  const scale = (v) => (Math.max(1, v) / maxVal) * maxR;

  const pts = [
    [cx, cy - scale(lvls.INT || 1)], // Arriba: INT
    [cx + scale(lvls.DIS || 1), cy], // Derecha: DIS
    [cx, cy + scale(lvls.VIT || 1)], // Abajo: VIT
    [cx - scale(lvls.SAB || 1), cy]  // Izquierda: SAB
  ];
  const poly = pts.map(p => p.map(n => n.toFixed(1)).join(',')).join(' ');
  const ring = (f) => `${cx},${(cy - maxR * f).toFixed(1)} ${(cx + maxR * f).toFixed(1)},${cy} ${cx},${(cy + maxR * f).toFixed(1)} ${(cx - maxR * f).toFixed(1)},${cy}`;

  svg.innerHTML = `
    <polygon points="${ring(1)}" fill="none" stroke="rgba(148,163,184,0.22)" stroke-width="1"/>
    <polygon points="${ring(0.66)}" fill="none" stroke="rgba(148,163,184,0.16)" stroke-width="1"/>
    <polygon points="${ring(0.33)}" fill="none" stroke="rgba(148,163,184,0.16)" stroke-width="1"/>
    <line x1="${cx}" y1="${cy - maxR}" x2="${cx}" y2="${cy + maxR}" stroke="rgba(148,163,184,0.2)" stroke-width="1"/>
    <line x1="${cx - maxR}" y1="${cy}" x2="${cx + maxR}" y2="${cy}" stroke="rgba(148,163,184,0.2)" stroke-width="1"/>
    <polygon points="${poly}" fill="rgba(94,168,230,0.28)" stroke="var(--primary)" stroke-width="2"/>
    <circle cx="${pts[0][0]}" cy="${pts[0][1]}" r="4" fill="#38bdf8"/>
    <circle cx="${pts[1][0]}" cy="${pts[1][1]}" r="4" fill="#f59e0b"/>
    <circle cx="${pts[2][0]}" cy="${pts[2][1]}" r="4" fill="#22c55e"/>
    <circle cx="${pts[3][0]}" cy="${pts[3][1]}" r="4" fill="#c084fc"/>
    <text x="${cx}" y="22" text-anchor="middle" fill="#38bdf8" font-size="11" font-weight="700">INT (${lvls.INT})</text>
    <text x="232" y="${cy + 4}" text-anchor="end" fill="#f59e0b" font-size="11" font-weight="700">DIS (${lvls.DIS})</text>
    <text x="${cx}" y="224" text-anchor="middle" fill="#22c55e" font-size="11" font-weight="700">VIT (${lvls.VIT})</text>
    <text x="8" y="${cy + 4}" text-anchor="start" fill="#c084fc" font-size="11" font-weight="700">SAB (${lvls.SAB})</text>
  `;
}

// --- 7. RENDERIZADO DE CÓDICES UNIFICADOS Y REASIGNACIÓN ---
const openCodices = new Set();

function toggleCodexFolder(code) {
  if (openCodices.has(code)) openCodices.delete(code);
  else openCodices.add(code);
  renderCodexLibrary();
}

function renderCodexLibrary() {
  const container = document.getElementById('codices-container');
  if (!container) return;

  const { codices, unassignedScrolls, unassignedDecks } = buildCodexGroups();
  const levelNames = { 1: 'N1 · Panorama', 2: 'N2 · Técnica', 3: 'N3 · Rigor' };

  if (codices.length === 0 && unassignedScrolls.length === 0 && unassignedDecks.length === 0) {
    container.innerHTML = `<div class="card"><p>Tu biblioteca está vacía. Subí archivos <code>CapX[PNy]</code> y <code>CapX[RNy]</code> desde el botón superior o en la pestaña <strong>📥 Cargar / Asignar</strong>.</p></div>`;
    return;
  }

  let html = '';

  codices.forEach(c => {
    const encodedCode = encodeURIComponent(c.code);
    const isOpen = openCodices.has(c.code);
    const scrollsCount = [1, 2, 3].filter(lvl => !!c.levels[lvl].scroll).length;
    html += `<div class="codex-card ${c.hasGoldMedal ? 'gold-medal' : ''}">
      <div class="codex-header" onclick="toggleCodexFolder(decodeURIComponent('${encodedCode}'))">
        <div>
          <strong style="font-size:1.02rem; color:var(--text);"><span class="codex-chevron">${isOpen ? '▼' : '▶'}</span>📘 ${escapeHtml(c.code)}</strong>
          <div style="font-size:0.78rem; color:var(--muted); margin-top:2px; padding-left:16px;">${scrollsCount}/3 pergaminos · ${c.totalCards} runas</div>
        </div>
        ${c.hasGoldMedal
          ? `<span class="medal-badge">🏅 Dominado</span>`
          : `<span style="font-size:0.74rem; color:var(--muted);">${isOpen ? 'Ocultar' : 'Abrir'}</span>`}
      </div>
      <div class="codex-body" style="display:${isOpen ? 'block' : 'none'};">`;

    [1, 2, 3].forEach(lvl => {
      const slot = c.levels[lvl];
      const scr = slot.scroll;
      const dck = slot.deck;

      html += `<div class="codex-level-row">
        <div class="codex-lvl-badge">
          <span>${levelNames[lvl]}</span>
          ${scr ? `<span class="srs-tag ${getScrollRatingMeta(scr.rating || 0).cls}">${getScrollRatingMeta(scr.rating || 0).label} (${scr.progressPct || 0}%)</span>` : ''}
        </div>`;

      if (scr) {
        html += `<div class="codex-slot">
          <span style="min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">📜 ${escapeHtml(scr.title)}</span>
          <div style="display:flex; gap:4px; flex:0;">
            <button class="chip" style="min-height:32px; padding:2px 9px; background:var(--primary-dark);" onclick="openStandaloneReader('${scr.id}')">Leer</button>
            <button class="chip" style="min-height:32px; padding:2px 8px;" onclick="openScrollEditor('${scr.id}')">✏️</button>
            <button class="chip danger" style="min-height:32px; padding:2px 8px;" onclick="deleteScroll('${scr.id}')">✕</button>
          </div>
        </div>`;
      } else {
        html += `<div class="codex-slot" style="color:var(--muted);">
          <span>📜 Sin pergamino N${lvl}</span>
        </div>`;
      }

      if (dck) {
        const now = Date.now();
        const due = dck.cards.filter(card => (card.nextDue || 0) <= now).length;
        html += `<div class="codex-slot">
          <span style="min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">🃏 ${escapeHtml(dck.name)} <small style="color:var(--muted);">(${dck.cards.length} · ${due} pend.)</small></span>
          <div style="display:flex; gap:4px; flex:0;">
            <button class="chip" style="min-height:32px; padding:2px 9px; background:var(--primary-dark);" onclick="quickStudyDeck('${dck.id}')">Practicar</button>
            <button class="chip" style="min-height:32px; padding:2px 8px;" onclick="openDeckEditor('${dck.id}')">✏️</button>
            <button class="chip danger" style="min-height:32px; padding:2px 8px;" onclick="deleteDeck('${dck.id}')">✕</button>
          </div>
        </div>`;
      } else {
        html += `<div class="codex-slot" style="color:var(--muted);">
          <span>🃏 Sin runas N${lvl}</span>
        </div>`;
      }

      html += `</div>`;
    });

    if (c.totalCards >= 3) {
      html += `<button class="boss-btn" style="min-height:40px; font-size:0.88rem; margin-top:4px;" onclick="startCodexMiniBoss(decodeURIComponent('${encodedCode}'))">⚔️ Mini-Jefe del Códice (${Math.min(12, c.totalCards)} runas)</button>`;
    }

    html += `</div></div>`;
  });

  if (unassignedScrolls.length > 0 || unassignedDecks.length > 0) {
    html += `<div class="card">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
        <h3 style="margin:0; font-size:1rem;">📦 Material sin Códice asignado</h3>
        <button class="chip" style="flex:0;" onclick="switchLibrarySubtab('importar')">Asignar</button>
      </div>`;

    unassignedScrolls.forEach(s => {
      const meta = getScrollRatingMeta(s.rating || 0);
      html += `<div class="codex-slot">
        <span style="min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">📜 ${escapeHtml(s.title)} <span class="srs-tag ${meta.cls}">${s.progressPct || 0}%</span></span>
        <div style="display:flex; gap:4px; flex:0;">
          <button class="chip" style="min-height:32px; padding:2px 9px; background:var(--primary-dark);" onclick="openStandaloneReader('${s.id}')">Leer</button>
          <button class="chip" style="min-height:32px; padding:2px 8px;" onclick="openScrollEditor('${s.id}')">✏️</button>
          <button class="chip danger" style="min-height:32px; padding:2px 8px;" onclick="deleteScroll('${s.id}')">✕</button>
        </div>
      </div>`;
    });

    unassignedDecks.forEach(d => {
      html += `<div class="codex-slot">
        <span style="min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">🃏 ${escapeHtml(d.name)} (${d.cards.length})</span>
        <div style="display:flex; gap:4px; flex:0;">
          <button class="chip" style="min-height:32px; padding:2px 9px; background:var(--primary-dark);" onclick="quickStudyDeck('${d.id}')">Practicar</button>
          <button class="chip" style="min-height:32px; padding:2px 8px;" onclick="openDeckEditor('${d.id}')">✏️</button>
          <button class="chip danger" style="min-height:32px; padding:2px 8px;" onclick="deleteDeck('${d.id}')">✕</button>
        </div>
      </div>`;
    });

    html += `</div>`;
  }

  container.innerHTML = html;
}

function renderReassignSelectors() {
  const itemSel = document.getElementById('reassign-item-select');
  const presetSel = document.getElementById('reassign-codex-preset');
  if (!itemSel || !presetSel) return;

  const opts = [];
  state.scrolls.forEach(s => {
    const info = getCodexInfoForItem(s, 'title');
    const tag = info.codexCode ? `[${info.codexCode} · N${info.level}]` : '[Sin códice]';
    opts.push(`<option value="scroll:${s.id}">📜 ${escapeHtml(s.title)} ${tag}</option>`);
  });
  state.decks.forEach(d => {
    const info = getCodexInfoForItem(d, 'name');
    const tag = info.codexCode ? `[${info.codexCode} · N${info.level}]` : '[Sin códice]';
    opts.push(`<option value="deck:${d.id}">🃏 ${escapeHtml(d.name)} ${tag}</option>`);
  });

  itemSel.innerHTML = opts.length ? opts.join('') : '<option value="">No hay elementos cargados</option>';

  const { codices } = buildCodexGroups();
  presetSel.innerHTML = '<option value="__new__">+ Escribir nuevo nombre de Códice abajo...</option>' +
    codices.map(c => `<option value="${escapeHtml(c.code)}">${escapeHtml(c.code)}</option>`).join('');
}

function onReassignPresetChange() {
  const val = document.getElementById('reassign-codex-preset').value;
  const inp = document.getElementById('reassign-codex-name');
  if (val && val !== '__new__') {
    inp.value = val;
  } else {
    inp.value = '';
  }
}

async function commitReassignToCodex() {
  const itemVal = document.getElementById('reassign-item-select').value;
  if (!itemVal) return;

  const [kind, id] = itemVal.split(':');
  const lvl = parseInt(document.getElementById('reassign-codex-level').value, 10) || 0;
  const code = document.getElementById('reassign-codex-name').value.trim();

  if (lvl > 0 && !code) {
    alert('Ingresá o seleccioná el nombre del Códice destino.');
    return;
  }

  if (kind === 'scroll') {
    const s = state.scrolls.find(x => x.id === id);
    if (s) {
      s.codexCode = lvl > 0 ? code : '';
      s.codexLevel = lvl;
    }
  } else if (kind === 'deck') {
    const d = state.decks.find(x => x.id === id);
    if (d) {
      d.codexCode = lvl > 0 ? code : '';
      d.codexLevel = lvl;
    }
  }

  await saveState();
  renderAll();
  renderReassignSelectors();
  showToast(lvl > 0 ? `Asignado a ${code} (N${lvl})` : 'Quitado del Códice');
}

function quickStudyDeck(deckId) {
  const deck = state.decks.find(d => d.id === deckId);
  if (!deck) return;
  const info = getCodexInfoForItem(deck, 'name');

  switchTab('estudiar');
  document.getElementById('inp-mode').value = 'active';
  onStudyModeChange();

  if (info.codexCode) {
    document.getElementById('inp-codex').value = info.codexCode;
    onStudyCodexChange();
    document.getElementById('inp-codex-level').value = String(info.level);
    onStudyLevelChange();
  } else {
    document.getElementById('inp-codex').value = '__unassigned__';
    onStudyCodexChange();
  }
  document.getElementById('inp-deck').value = deckId;
}

// --- 8. SELECTOR EN CASCADA EN PESTAÑA ESTUDIAR ---
function onStudyModeChange() {
  const mode = document.getElementById('inp-mode').value;
  const wrap = document.getElementById('cascade-select-wrap');
  wrap.style.display = mode === 'external' ? 'none' : 'block';
  document.getElementById('scroll-select-wrap').style.display = mode === 'scroll' ? 'block' : 'none';
  document.getElementById('deck-select-wrap').style.display = mode === 'active' ? 'block' : 'none';
  if (mode !== 'external') refreshStudyCascadeSelectors();
}

function refreshStudyCascadeSelectors() {
  const codexSel = document.getElementById('inp-codex');
  if (!codexSel) return;
  const prevCodex = codexSel.value;

  const { codices, unassignedScrolls, unassignedDecks } = buildCodexGroups();
  let html = '<option value="__all__">Todos los Códices y archivos</option>';
  codices.forEach(c => {
    html += `<option value="${escapeHtml(c.code)}">📘 ${escapeHtml(c.code)}</option>`;
  });
  if (unassignedScrolls.length > 0 || unassignedDecks.length > 0) {
    html += '<option value="__unassigned__">📦 Sin Códice asignado</option>';
  }
  codexSel.innerHTML = html;

  if (prevCodex && Array.from(codexSel.options).some(o => o.value === prevCodex)) {
    codexSel.value = prevCodex;
  }
  onStudyLevelChange();
}

function onStudyCodexChange() {
  onStudyLevelChange();
}

function onStudyLevelChange() {
  const codexFilter = document.getElementById('inp-codex').value;
  const levelFilter = document.getElementById('inp-codex-level').value;

  const matchesFilter = (item, titleKey) => {
    const info = getCodexInfoForItem(item, titleKey);
    if (codexFilter === '__unassigned__') {
      return !info.codexCode || info.level === 0;
    }
    if (codexFilter !== '__all__' && info.codexCode !== codexFilter) {
      return false;
    }
    if (levelFilter !== 'all' && String(info.level) !== levelFilter) {
      return false;
    }
    return true;
  };

  const filteredScrolls = state.scrolls.filter(s => matchesFilter(s, 'title'));
  const filteredDecks = state.decks.filter(d => matchesFilter(d, 'name'));

  const scrollSel = document.getElementById('inp-scroll');
  scrollSel.innerHTML = filteredScrolls.length
    ? filteredScrolls.map(s => `<option value="${s.id}">${escapeHtml(s.title)} (${s.progressPct || 0}%)</option>`).join('')
    : '<option value="">No hay pergaminos en este filtro</option>';

  const deckSel = document.getElementById('inp-deck');
  deckSel.innerHTML = filteredDecks.length
    ? filteredDecks.map(d => `<option value="${d.id}">${escapeHtml(d.name)} (${d.cards.length})</option>`).join('')
    : '<option value="">No hay mazos en este filtro</option>';
}

// --- 9. GESTIÓN, IMPORTACIÓN INTELIGENTE (.TXT) Y LECTURA DE PERGAMINOS ---
let editingScrollId = null;
let standaloneReader = { scrollId: null, pages: [], pageIdx: 0 };
let sessionReader = { scrollId: null, pages: [], pageIdx: 0 };

async function smartImportFiles(event) {
  const files = Array.from(event.target.files || []);
  if (!files.length) return;

  let scrollsAdded = 0, scrollsUpdated = 0, cardsAdded = 0, decksAffected = 0;

  for (const file of files) {
    try {
      const text = await readFileAsTextUTF8(file);
      const rawBody = text.trim();
      if (!rawBody) continue;

      const fallbackName = file.name.replace(/\.(txt|md)$/i, '').trim() || 'Sin título';
      const firstLine = rawBody.split(/\r?\n/)[0] || '';

      const isDeckFile = firstLine.startsWith('# MAZO:') ||
        parseCodexMetadata(fallbackName)?.kind === 'R' ||
        (/^P:\s*/m.test(rawBody) && /^R:\s*/m.test(rawBody) && !firstLine.startsWith('# PERGAMINO:'));

      if (isDeckFile) {
        const { deckName, valid } = parseBlocks(rawBody, fallbackName);
        const finalName = deckName || fallbackName;
        const meta = parseCodexMetadata(finalName) || parseCodexMetadata(fallbackName);

        if (valid.length > 0) {
          let existing = state.decks.find(d => d.name.toLowerCase() === finalName.toLowerCase());
          if (existing) {
            existing.cards.push(...valid);
            if (meta && !existing.codexCode) {
              existing.codexCode = meta.codexCode;
              existing.codexLevel = meta.level;
            }
          } else {
            state.decks.push({
              id: 'd_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
              name: finalName,
              codexCode: meta ? meta.codexCode : '',
              codexLevel: meta ? meta.level : 0,
              cards: valid
            });
          }
          cardsAdded += valid.length;
          decksAffected++;
        }
      } else {
        const title = firstLine.startsWith('# PERGAMINO:')
          ? firstLine.replace('# PERGAMINO:', '').trim()
          : fallbackName;
        const meta = parseCodexMetadata(title) || parseCodexMetadata(fallbackName);

        const existing = state.scrolls.find(s => s.title.toLowerCase() === title.toLowerCase());
        if (existing) {
          existing.body = rawBody;
          if (meta && !existing.codexCode) {
            existing.codexCode = meta.codexCode;
            existing.codexLevel = meta.level;
          }
          const newPages = paginateScrollBody(rawBody);
          if ((existing.lastPage || 0) >= newPages.length) {
            existing.lastPage = Math.max(0, newPages.length - 1);
          }
          scrollsUpdated++;
        } else {
          state.scrolls.push({
            id: 's_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
            title,
            codexCode: meta ? meta.codexCode : '',
            codexLevel: meta ? meta.level : 0,
            body: rawBody,
            linkedDeckId: null,
            progressPct: 0,
            lastPage: 0,
            rating: 0,
            lastRead: null,
            readCount: 0
          });
          scrollsAdded++;
        }
      }
    } catch (e) {}
  }

  event.target.value = '';
  const summary = [];
  if (scrollsAdded) summary.push(`${scrollsAdded} pergamino(s) nuevo(s)`);
  if (scrollsUpdated) summary.push(`${scrollsUpdated} pergamino(s) actualizado(s)`);
  if (cardsAdded) summary.push(`${cardsAdded} runas en ${decksAffected} mazo(s)`);

  const logEl = document.getElementById('smart-import-log');
  if (summary.length > 0) {
    await saveState();
    renderAll();
    renderReassignSelectors();
    const msg = `✅ Cargado: ${summary.join(' · ')}`;
    if (logEl) logEl.innerHTML = `<strong style="color:var(--success);">${msg}</strong>`;
    showToast(msg);
  } else {
    if (logEl) logEl.innerHTML = `<span style="color:var(--warning);">No se detectaron bloques nuevos o válidos.</span>`;
  }
}

async function replaceScrollFromFile(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    const text = await readFileAsTextUTF8(file);
    const rawBody = text.trim();
    if (!rawBody) {
      alert('El archivo seleccionado está vacío.');
      event.target.value = '';
      return;
    }

    document.getElementById('scr-body').value = rawBody;

    const titleInp = document.getElementById('scr-title');
    if (!editingScrollId && !titleInp.value.trim()) {
      const firstLine = rawBody.split(/\r?\n/)[0] || '';
      const fallbackTitle = file.name.replace(/\.(txt|md)$/i, '').trim() || 'Pergamino sin título';
      const title = firstLine.startsWith('# PERGAMINO:')
        ? firstLine.replace('# PERGAMINO:', '').trim()
        : fallbackTitle;
      titleInp.value = title;

      const meta = parseCodexMetadata(title);
      if (meta) {
        document.getElementById('scr-codex-code').value = meta.codexCode;
        document.getElementById('scr-codex-lvl').value = String(meta.level);
      }
    }

    showToast(editingScrollId
      ? 'Nuevo .txt cargado. Tocá "Guardar Pergamino" para reemplazar conservando avance.'
      : 'Archivo .txt cargado en el editor.');
  } catch (e) {
    alert('No se pudo leer el archivo .txt seleccionado.');
  }
  event.target.value = '';
}

function openScrollEditor(scrollId) {
  editingScrollId = scrollId;
  const linkedSel = document.getElementById('scr-linked-deck');
  linkedSel.innerHTML = '<option value="">Automático por nivel del Códice / Ninguno</option>' +
    state.decks.map(d => `<option value="${d.id}">${escapeHtml(d.name)}</option>`).join('');

  const editHint = document.getElementById('scr-edit-hint');

  if (scrollId) {
    const scr = state.scrolls.find(s => s.id === scrollId);
    if (!scr) return;
    const info = getCodexInfoForItem(scr, 'title');
    document.getElementById('scroll-editor-title').textContent = '✏️ Editar Pergamino';
    document.getElementById('scr-title').value = scr.title;
    document.getElementById('scr-codex-code').value = info.codexCode || '';
    document.getElementById('scr-codex-lvl').value = String(info.level || 0);
    document.getElementById('scr-linked-deck').value = scr.linkedDeckId || '';
    document.getElementById('scr-body').value = scr.body;
    editHint.style.display = 'block';
  } else {
    document.getElementById('scroll-editor-title').textContent = '📜 Nuevo Pergamino';
    document.getElementById('scr-title').value = '';
    document.getElementById('scr-codex-code').value = '';
    document.getElementById('scr-codex-lvl').value = '0';
    document.getElementById('scr-linked-deck').value = '';
    document.getElementById('scr-body').value = '';
    editHint.style.display = 'none';
  }

  const card = document.getElementById('scroll-editor-card');
  card.style.display = 'block';
  card.scrollIntoView({ behavior: 'smooth' });
}

function closeScrollEditor() {
  editingScrollId = null;
  document.getElementById('scroll-editor-card').style.display = 'none';
}

async function saveScroll() {
  const rawBody = document.getElementById('scr-body').value.trim();
  let title = document.getElementById('scr-title').value.trim();
  let codexCode = document.getElementById('scr-codex-code').value.trim();
  let codexLevel = parseInt(document.getElementById('scr-codex-lvl').value, 10) || 0;
  const linkedDeckId = document.getElementById('scr-linked-deck').value || null;

  const firstLine = rawBody.split(/\r?\n/)[0] || '';
  if (!title && firstLine.startsWith('# PERGAMINO:')) {
    title = firstLine.replace('# PERGAMINO:', '').trim();
  }
  if (!title) title = 'Pergamino sin título';
  if (!rawBody) { alert('El contenido del pergamino no puede estar vacío.'); return; }

  if (!codexCode) {
    const parsed = parseCodexMetadata(title);
    if (parsed) {
      codexCode = parsed.codexCode;
      codexLevel = parsed.level;
    }
  }

  const wasEditingId = editingScrollId;

  if (wasEditingId) {
    const scr = state.scrolls.find(s => s.id === wasEditingId);
    if (scr) {
      scr.title = title;
      scr.codexCode = codexLevel > 0 ? codexCode : '';
      scr.codexLevel = codexLevel;
      scr.body = rawBody;
      scr.linkedDeckId = linkedDeckId;
      const newPages = paginateScrollBody(rawBody);
      if ((scr.lastPage || 0) >= newPages.length) {
        scr.lastPage = Math.max(0, newPages.length - 1);
      }
      if (standaloneReader.scrollId === scr.id) {
        standaloneReader.pages = newPages;
        standaloneReader.pageIdx = Math.min(standaloneReader.pageIdx, newPages.length - 1);
        document.getElementById('st-reader-title').textContent = scr.title;
        renderStandalonePage();
      }
    }
  } else {
    state.scrolls.push({
      id: 's_' + Date.now(),
      title,
      codexCode: codexLevel > 0 ? codexCode : '',
      codexLevel,
      body: rawBody,
      linkedDeckId,
      progressPct: 0,
      lastPage: 0,
      rating: 0,
      lastRead: null,
      readCount: 0
    });
  }

  closeScrollEditor();
  await saveState();
  renderAll();
  showToast(wasEditingId ? `Pergamino "${title}" actualizado` : `Pergamino "${title}" guardado`);
}

async function deleteScroll(id) {
  if (!confirm('¿Eliminar este pergamino?')) return;
  if (standaloneReader.scrollId === id) closeStandaloneReader();
  state.scrolls = state.scrolls.filter(s => s.id !== id);
  await saveState();
  renderAll();
}

function openStandaloneReader(scrollId) {
  const scr = state.scrolls.find(s => s.id === scrollId);
  if (!scr) return;
  const pages = paginateScrollBody(scr.body);
  let startIdx = scr.lastPage || 0;
  if (startIdx >= pages.length - 1 && (scr.progressPct || 0) >= 100) startIdx = 0;
  if (startIdx >= pages.length) startIdx = pages.length - 1;

  standaloneReader = { scrollId, pages, pageIdx: Math.max(0, startIdx) };
  document.getElementById('st-reader-title').textContent = scr.title;
  const meta = getScrollRatingMeta(scr.rating || 0);
  document.getElementById('st-reader-last-note').textContent = scr.rating ? meta.label : '';

  const card = document.getElementById('standalone-reader-card');
  card.style.display = 'block';
  renderStandalonePage();
  card.scrollIntoView({ behavior: 'smooth' });
}

function closeStandaloneReader() {
  standaloneReader.scrollId = null;
  document.getElementById('standalone-reader-card').style.display = 'none';
}

function renderStandalonePage() {
  const { pages, pageIdx } = standaloneReader;
  const total = pages.length;
  const pct = Math.round(((pageIdx + 1) / total) * 100);

  document.getElementById('st-reader-page-info').textContent = `Pág. ${pageIdx + 1} de ${total} · ${pct}%`;
  document.getElementById('st-reader-progress-bar').style.width = `${pct}%`;
  setRichScrollContent(document.getElementById('st-reader-content'), pages[pageIdx]);

  document.getElementById('st-btn-prev').disabled = pageIdx <= 0;
  document.getElementById('st-btn-next').disabled = pageIdx >= total - 1;
}

function changeStandalonePage(delta) {
  const next = standaloneReader.pageIdx + delta;
  if (next < 0 || next >= standaloneReader.pages.length) return;
  standaloneReader.pageIdx = next;
  renderStandalonePage();
  document.getElementById('standalone-reader-card').scrollIntoView({ behavior: 'smooth' });
}

async function rateStandaloneScroll(rating) {
  const scr = state.scrolls.find(s => s.id === standaloneReader.scrollId);
  if (!scr) return;
  const total = standaloneReader.pages.length;
  const pct = Math.round(((standaloneReader.pageIdx + 1) / total) * 100);

  const prevMedals = getGoldMedalsCount();
  const prevRating = scr.rating || 0;

  scr.lastPage = standaloneReader.pageIdx;
  scr.progressPct = pct;
  scr.rating = rating;
  scr.lastRead = dateKey(0);
  scr.readCount = (scr.readCount || 0) + 1;

  if (rating === 4 && prevRating < 4) {
    awardXP(15, 'SAB', 'Pergamino dominado (4/4)');
  }

  if (pct >= 100) {
    state.daily.scrollCompleted = true;
  }

  const newMedals = getGoldMedalsCount();
  if (newMedals > prevMedals) {
    awardXP(100, 'SAB', '🏅 ¡Medalla Dorada de Códice obtenida!');
  }

  checkMissions();
  closeStandaloneReader();
  await saveState();
  renderAll();
  showToast(`Lectura guardada (${pct}% · Nota ${rating}/4)`);
}

// --- 10. EDITOR DE MAZOS Y TARJETAS ---
let editorState = {
  deckId: null,
  cardId: null,
  filter: 'all'
};

function openDeckEditor(deckId) {
  const deck = state.decks.find(d => d.id === deckId);
  if (!deck) return;
  editorState.deckId = deckId;
  editorState.cardId = null;
  editorState.filter = 'all';

  const info = getCodexInfoForItem(deck, 'name');
  document.getElementById('edit-deck-name').value = deck.name;
  document.getElementById('edit-deck-codex').value = info.codexCode || '';
  document.getElementById('edit-deck-lvl').value = String(info.level || 0);

  document.getElementById('card-edit-form').style.display = 'none';
  document.getElementById('deck-editor-card').style.display = 'block';
  setEditorFilter('all');
  document.getElementById('deck-editor-card').scrollIntoView({ behavior: 'smooth' });
}

function closeDeckEditor() {
  editorState.deckId = null;
  editorState.cardId = null;
  document.getElementById('deck-editor-card').style.display = 'none';
  document.getElementById('card-edit-form').style.display = 'none';
}

async function saveDeckMeta() {
  const deck = state.decks.find(d => d.id === editorState.deckId);
  if (!deck) return;
  const newName = document.getElementById('edit-deck-name').value.trim();
  const codexCode = document.getElementById('edit-deck-codex').value.trim();
  const codexLevel = parseInt(document.getElementById('edit-deck-lvl').value, 10) || 0;
  if (!newName) return;

  deck.name = newName;
  deck.codexCode = codexLevel > 0 ? codexCode : '';
  deck.codexLevel = codexLevel;

  await saveState();
  renderAll();
  showToast('Datos del mazo actualizados');
}

function setEditorFilter(flt) {
  editorState.filter = flt;
  ['all', 'hard', 'new'].forEach(f => {
    document.getElementById('flt-' + f).classList.toggle('selected', f === flt);
  });
  renderDeckEditorList();
}

function getCardSrsStatus(c) {
  if ((c.lapses || 0) > 0 && (c.interval || 0) <= 1) {
    return { key: 'hard', label: `Difícil (${c.lapses} fallo${c.lapses > 1 ? 's' : ''})`, cls: 'srs-hard' };
  }
  if ((c.interval || 0) >= 3) {
    return { key: 'mastered', label: `Dominada (int. ${c.interval}d)`, cls: 'srs-mastered' };
  }
  if ((c.nextDue || 0) > 0) {
    return { key: 'learning', label: 'En aprendizaje', cls: 'srs-learning' };
  }
  return { key: 'new', label: 'Nueva', cls: 'srs-new' };
}

function renderDeckEditorList() {
  const deck = state.decks.find(d => d.id === editorState.deckId);
  const listEl = document.getElementById('edit-cards-list');
  if (!deck || !listEl) return;

  const filtered = deck.cards.filter(c => {
    const st = getCardSrsStatus(c);
    if (editorState.filter === 'hard') return st.key === 'hard';
    if (editorState.filter === 'new') return st.key === 'new';
    return true;
  });

  if (filtered.length === 0) {
    listEl.innerHTML = '<p style="font-size:0.85rem;">No hay runas en esta vista.</p>';
    return;
  }

  listEl.innerHTML = '';
  filtered.forEach(c => {
    const st = getCardSrsStatus(c);
    const item = document.createElement('div');
    item.className = 'edit-card-item';

    const top = document.createElement('div');
    top.style.cssText = 'display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:4px;';

    const badge = document.createElement('span');
    badge.className = `srs-tag ${st.cls}`;
    badge.textContent = `${st.label} · ${c.type === 'mc' ? 'Opción múltiple' : 'Flashcard'}`;

    const btn = document.createElement('button');
    btn.className = 'chip';
    btn.style.cssText = 'flex:0; min-height:34px; padding:2px 10px; font-size:0.82rem;';
    btn.textContent = 'Editar';
    btn.onclick = () => openCardEditForm(c.id);

    top.appendChild(badge);
    top.appendChild(btn);

    const preview = document.createElement('div');
    preview.style.cssText = 'font-size:0.88rem; color:var(--text); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;';
    preview.textContent = c.q;

    item.appendChild(top);
    item.appendChild(preview);
    listEl.appendChild(item);
  });
}

function toggleEditCardType() {
  const type = document.getElementById('edit-card-type').value;
  document.getElementById('edit-fc-fields').style.display = type === 'fc' ? 'block' : 'none';
  document.getElementById('edit-mc-fields').style.display = type === 'mc' ? 'block' : 'none';
}

function openCardEditForm(cardId) {
  const deck = state.decks.find(d => d.id === editorState.deckId);
  if (!deck) return;
  const card = deck.cards.find(c => c.id === cardId);
  if (!card) return;

  editorState.cardId = cardId;
  document.getElementById('card-form-title').textContent = 'Editando Runa';
  document.getElementById('btn-delete-card').style.display = 'inline-block';

  document.getElementById('edit-card-type').value = card.type || 'fc';
  toggleEditCardType();

  document.getElementById('edit-card-q').value = card.q || '';
  if (card.type === 'mc') {
    const getOpt = (ltr) => (card.options || []).find(o => o.letter === ltr)?.text || '';
    document.getElementById('edit-opt-a').value = getOpt('a');
    document.getElementById('edit-opt-b').value = getOpt('b');
    document.getElementById('edit-opt-c').value = getOpt('c');
    document.getElementById('edit-opt-d').value = getOpt('d');
    document.getElementById('edit-card-ans-mc').value = (card.ans || 'a').toLowerCase();
    document.getElementById('edit-card-exp').value = card.exp || '';
  } else {
    document.getElementById('edit-card-ans-fc').value = card.ans || '';
  }

  document.getElementById('edit-card-srs').value = 'keep';
  const form = document.getElementById('card-edit-form');
  form.style.display = 'block';
  form.scrollIntoView({ behavior: 'smooth' });
}

function openNewCardForm() {
  editorState.cardId = null;
  document.getElementById('card-form-title').textContent = 'Nueva Runa';
  document.getElementById('btn-delete-card').style.display = 'none';

  document.getElementById('edit-card-type').value = 'fc';
  toggleEditCardType();

  document.getElementById('edit-card-q').value = '';
  document.getElementById('edit-card-ans-fc').value = '';
  document.getElementById('edit-opt-a').value = '';
  document.getElementById('edit-opt-b').value = '';
  document.getElementById('edit-opt-c').value = '';
  document.getElementById('edit-opt-d').value = '';
  document.getElementById('edit-card-ans-mc').value = 'a';
  document.getElementById('edit-card-exp').value = '';
  document.getElementById('edit-card-srs').value = 'reset';

  const form = document.getElementById('card-edit-form');
  form.style.display = 'block';
  form.scrollIntoView({ behavior: 'smooth' });
}

function cancelCardEdit() {
  editorState.cardId = null;
  document.getElementById('card-edit-form').style.display = 'none';
}

async function saveEditedCard() {
  const deck = state.decks.find(d => d.id === editorState.deckId);
  if (!deck) return;

  const type = document.getElementById('edit-card-type').value;
  const q = document.getElementById('edit-card-q').value.trim();
  if (!q) { alert('La pregunta no puede estar vacía.'); return; }

  let ans = '', exp = '', options = [];
  if (type === 'mc') {
    ['a', 'b', 'c', 'd'].forEach(ltr => {
      const txt = document.getElementById('edit-opt-' + ltr).value.trim();
      if (txt) options.push({ letter: ltr, text: txt });
    });
    if (options.length < 2) { alert('Ingresá al menos 2 opciones (a y b).'); return; }
    ans = document.getElementById('edit-card-ans-mc').value;
    if (!options.some(o => o.letter === ans)) {
      alert(`La opción correcta "${ans}" está vacía.`);
      return;
    }
    exp = document.getElementById('edit-card-exp').value.trim();
  } else {
    ans = document.getElementById('edit-card-ans-fc').value.trim();
    if (!ans) { alert('La respuesta no puede estar vacía.'); return; }
  }

  const srsChoice = document.getElementById('edit-card-srs').value;
  let card = editorState.cardId ? deck.cards.find(c => c.id === editorState.cardId) : null;

  if (!card) {
    card = {
      id: 'c_' + Math.random().toString(36).slice(2, 9),
      type, q, options, ans, exp,
      nextDue: 0, interval: 0, lapses: 0
    };
    deck.cards.push(card);
  } else {
    card.type = type;
    card.q = q;
    card.options = options;
    card.ans = ans;
    card.exp = exp;
  }

  if (srsChoice === 'hard') {
    card.nextDue = 0;
    card.interval = 0;
    card.lapses = Math.max(1, card.lapses || 1);
  } else if (srsChoice === 'reset') {
    card.nextDue = 0;
    card.interval = 0;
    card.lapses = 0;
  } else if (srsChoice === 'mastered') {
    card.interval = Math.max(3, card.interval || 3);
    card.nextDue = Date.now() + card.interval * 86400000;
  }

  cancelCardEdit();
  await saveState();
  renderAll();
  showToast('Runa guardada');
}

async function deleteEditedCard() {
  const deck = state.decks.find(d => d.id === editorState.deckId);
  if (!deck || !editorState.cardId) return;
  if (!confirm('¿Eliminar esta runa del mazo?')) return;

  deck.cards = deck.cards.filter(c => c.id !== editorState.cardId);
  cancelCardEdit();
  await saveState();
  renderAll();
  showToast('Runa eliminada');
}

// --- 11. CHECK-IN NOCTURNO COLAPSABLE, EDITABLE Y HÁBITOS ---
let checkinEditing = false;

function toggleSleepBonus() {
  const checked = document.getElementById('chk-sleep6').checked;
  document.getElementById('row-sleep75').style.display = checked ? 'flex' : 'none';
  if (!checked) document.getElementById('chk-sleep75').checked = false;
}

function togglePhoneBonus() {
  const checked = document.getElementById('chk-phone5').checked;
  document.getElementById('row-phone3').style.display = checked ? 'flex' : 'none';
  if (!checked) document.getElementById('chk-phone3').checked = false;
}

function openCheckinEdit() {
  checkinEditing = true;
  renderAll();
}

function cancelCheckinEdit() {
  checkinEditing = false;
  renderAll();
}

function populateCheckinFromSnapshot() {
  const snap = state.daily.checkinSnapshot;
  if (!snap) return;
  document.getElementById('chk-sleep6').checked = !!snap.sleep6;
  document.getElementById('row-sleep75').style.display = snap.sleep6 ? 'flex' : 'none';
  document.getElementById('chk-sleep75').checked = !!(snap.sleep6 && snap.sleep75);
  document.getElementById('chk-train').checked = !!snap.train;
  document.getElementById('chk-phone5').checked = !!snap.phone5;
  document.getElementById('row-phone3').style.display = snap.phone5 ? 'flex' : 'none';
  document.getElementById('chk-phone3').checked = !!(snap.phone5 && snap.phone3);

  const customSet = new Set(snap.customIds || []);
  document.querySelectorAll('.custom-hab-chk').forEach(el => {
    el.checked = customSet.has(el.dataset.id);
  });
}

function computeCheckinAttrTotals(sel) {
  const totals = { VIT: 0, DIS: 0, INT: 0, SAB: 0 };
  if (sel.sleep6) totals.VIT += 50;
  if (sel.sleep6 && sel.sleep75) totals.VIT += 20;
  if (sel.train) totals.VIT += 60;
  if (sel.phone5) totals.DIS += 80;
  if (sel.phone5 && sel.phone3) totals.DIS += 40;

  (sel.customIds || []).forEach(id => {
    const hab = state.customHabits.find(h => h.id === id);
    if (hab) totals[hab.attr] = (totals[hab.attr] || 0) + hab.xp;
  });
  return totals;
}

async function submitCheckin() {
  const isEdit = state.daily.checkinDone && checkinEditing;
  if (state.daily.checkinDone && !checkinEditing) return;

  const sleep6 = document.getElementById('chk-sleep6').checked;
  const sleep75 = sleep6 && document.getElementById('chk-sleep75').checked;
  const train = document.getElementById('chk-train').checked;
  const phone5 = document.getElementById('chk-phone5').checked;
  const phone3 = phone5 && document.getElementById('chk-phone3').checked;
  const customIds = Array.from(document.querySelectorAll('.custom-hab-chk:checked')).map(el => el.dataset.id);

  const prevSnap = isEdit ? state.daily.checkinSnapshot : null;
  const baseBadSleep = prevSnap ? (prevSnap.prevBadSleepDays ?? 0) : (state.debuffs.badSleepDays || 0);
  const baseBadPhone = prevSnap ? (prevSnap.prevBadPhoneDays ?? 0) : (state.debuffs.badPhoneDays || 0);
  const baseNoTrain = prevSnap ? (prevSnap.prevNoTrainDays ?? 0) : (state.debuffs.noTrainDays || 0);

  state.debuffs.badSleepDays = sleep6 ? 0 : baseBadSleep + 1;
  state.debuffs.badPhoneDays = phone5 ? 0 : baseBadPhone + 1;
  state.debuffs.noTrainDays = train ? 0 : baseNoTrain + 1;

  // Contar entrenamientos totales para avatares
  if (!isEdit && train) {
    state.stats.totalTrainings = (state.stats.totalTrainings || 0) + 1;
  } else if (isEdit && prevSnap) {
    if (!prevSnap.train && train) state.stats.totalTrainings = (state.stats.totalTrainings || 0) + 1;
    if (prevSnap.train && !train) state.stats.totalTrainings = Math.max(0, (state.stats.totalTrainings || 0) - 1);
  }

  const newSel = { sleep6, sleep75, train, phone5, phone3, customIds };
  const newTotals = computeCheckinAttrTotals(newSel);
  const oldTotals = prevSnap
    ? (prevSnap.attrTotals || computeCheckinAttrTotals(prevSnap))
    : { VIT: 0, DIS: 0, INT: 0, SAB: 0 };

  let grantedThisRun = 0;

  if (!isEdit) {
    if (sleep6) grantedThisRun += awardXP(50, 'VIT', 'Dormir +6 horas');
    if (sleep75) grantedThisRun += awardXP(20, 'VIT', 'Bono sueño +7.5 hs');
    if (train) grantedThisRun += awardXP(60, 'VIT', 'Entrenamiento realizado');
    if (phone5) grantedThisRun += awardXP(80, 'DIS', 'Celular principal < 5 hs');
    if (phone3) grantedThisRun += awardXP(40, 'DIS', 'Bono celular < 3 hs');
    customIds.forEach(id => {
      const hab = state.customHabits.find(h => h.id === id);
      if (hab) grantedThisRun += awardXP(hab.xp, hab.attr, `Hábito: ${hab.name}`);
    });
  } else {
    ['VIT', 'DIS', 'INT', 'SAB'].forEach(attr => {
      const diffBase = (newTotals[attr] || 0) - (oldTotals[attr] || 0);
      if (diffBase > 0) {
        grantedThisRun += awardXP(diffBase, attr, 'Ajuste Check-in');
      } else if (diffBase < 0) {
        const { mult } = getActiveBuffs();
        const { penalty } = getActiveDebuffs();
        const netMult = Math.max(0.5, mult - penalty);
        const deduct = Math.max(1, Math.round(Math.abs(diffBase) * netMult));
        state.xp.total = Math.max(0, state.xp.total - deduct);
        state.xp[attr] = Math.max(0, (state.xp[attr] || 0) - deduct);
        state.daily.xpEarned = Math.max(0, (state.daily.xpEarned || 0) - deduct);
        grantedThisRun -= deduct;
      }
    });
    if (grantedThisRun < 0) {
      showToast(`Check-in actualizado (${grantedThisRun} XP ajustados)`);
    } else if (grantedThisRun === 0) {
      showToast('Check-in actualizado');
    }
  }

  const prevTotalXp = prevSnap && typeof prevSnap.totalXp === 'number' ? prevSnap.totalXp : 0;
  state.daily.checkinSnapshot = {
    ...newSel,
    attrTotals: newTotals,
    totalXp: Math.max(0, prevTotalXp + grantedThisRun),
    prevBadSleepDays: baseBadSleep,
    prevBadPhoneDays: baseBadPhone,
    prevNoTrainDays: baseNoTrain
  };

  state.daily.checkinDone = true;
  checkinEditing = false;
  evaluateMinimumDay();
  checkMissions();
  await saveState();
  renderAll();
}

async function addCustomHabit() {
  const name = document.getElementById('hab-name').value.trim();
  const attr = document.getElementById('hab-attr').value;
  const xp = parseInt(document.getElementById('hab-xp').value, 10) || 30;
  if (!name) return;
  state.customHabits.push({ id: 'h_' + Date.now(), name, attr, xp });
  document.getElementById('hab-name').value = '';
  await saveState();
  renderAll();
  showToast('Hábito agregado al check-in');
}

async function deleteCustomHabit(id) {
  state.customHabits = state.customHabits.filter(h => h.id !== id);
  await saveState();
  renderAll();
}

// --- 12. POMODORO (+/- 5 MIN), CRONÓMETRO Y JEFE / MINI-JEFE ---
let timer = {
  type: 'pomodoro',
  running: false,
  paused: false,
  phase: 'focus',
  focusMins: 25,
  breakMins: 5,
  endTime: 0,
  remainingMs: 0,
  elapsedBeforePauseMs: 0,
  segmentStartTime: 0,let timer = {
  type: 'pomodoro',
  running: false,
  paused: false,
  completing: false,
  activeBreakClaimed: false,
  phase: 'focus',
  focusMins: 25,
  breakMins: 5,
  endTime: 0,
  remainingMs: 0,
  elapsedBeforePauseMs: 0,
  segmentStartTime: 0,
  wasPaused: false,
  mode: 'external',
  intervalId: null,
  wakeLock: null
};

let bossFight = { active: false, isMiniBoss: false, isHardChallenge: false, codexCode: '', maxHp: 15, hp: 15, lives: 3, combo: 0 };
  wasPaused: false,
  mode: 'external',
  intervalId: null,
  wakeLock: null
};

let bossFight = { active: false, isMiniBoss: false, codexCode: '', maxHp: 15, hp: 15, lives: 3 };

function setTimerType(type) {
  timer.type = type;
  document.getElementById('type-pomodoro').classList.toggle('selected', type === 'pomodoro');
  document.getElementById('type-stopwatch').classList.toggle('selected', type === 'stopwatch');
  document.getElementById('pomodoro-config').style.display = type === 'pomodoro' ? 'block' : 'none';
  document.getElementById('stopwatch-config').style.display = type === 'stopwatch' ? 'block' : 'none';
}

function adjustFocusMinutes(delta) {
  const inp = document.getElementById('inp-focus');
  const current = parseInt(inp.value, 10) || 25;
  const next = Math.max(5, Math.min(180, current + delta));
  inp.value = next;
  document.querySelectorAll('#pomodoro-config .chip').forEach(c => c.classList.remove('selected'));
}

function setPreset(f, b, btn) {
  document.querySelectorAll('#pomodoro-config .chip').forEach(c => c.classList.remove('selected'));
  btn.classList.add('selected');
  document.getElementById('inp-focus').value = f;
  document.getElementById('inp-break').value = b;
}

async function requestWakeLock() {
  try {
    if ('wakeLock' in navigator) timer.wakeLock = await navigator.wakeLock.request('screen');
  } catch (e) {}
}

function releaseWakeLock() {
  if (timer.wakeLock) { timer.wakeLock.release().catch(() => {}); timer.wakeLock = null; }
}

function formatDuration(totalSec) {
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function startSession() {
  const mode = document.getElementById('inp-mode').value;

  if (mode === 'active') {
    const deckId = document.getElementById('inp-deck').value;
    if (!deckId) { alert('Seleccioná un mazo de runas válido en el selector.'); return; }
    setupCardQueue(deckId);
  } else if (mode === 'scroll') {
    const scrollId = document.getElementById('inp-scroll').value;
    if (!scrollId) { alert('Seleccioná un pergamino válido en el selector.'); return; }
    setupSessionReader(scrollId);
  }

  bossFight.active = false;
  timer.mode = mode;
  timer.phase = 'focus';
  timer.wasPaused = false;
  timer.paused = false;
  timer.completing = false;
  timer.activeBreakClaimed = false;
  timer.running = true;

  const abBtn = document.getElementById('btn-active-break-ext');
  if (abBtn) { abBtn.style.display = 'none'; abBtn.disabled = false; }
  document.getElementById('btn-pause').textContent = 'Pausar';
  document.getElementById('btn-pause-act').textContent = 'Pausar';

  if (timer.type === 'pomodoro') {
    const f = parseInt(document.getElementById('inp-focus').value, 10) || 25;
    const b = parseInt(document.getElementById('inp-break').value, 10) || 0;
    timer.focusMins = f;
    timer.breakMins = b;
    timer.endTime = Date.now() + f * 60 * 1000;

    document.getElementById('ext-phase').textContent = 'ENFOQUE POMODORO';
    document.getElementById('act-phase').textContent = mode === 'scroll' ? 'LECTURA' : 'REPASO';
    document.getElementById('ext-hint').textContent = 'Sin pausar sesiones de 20+ min ganás +20 XP de Disciplina.';
    document.getElementById('btn-end-ext').textContent = 'Terminar';
    document.getElementById('btn-end-act').textContent = 'Salir';
  } else {
    timer.elapsedBeforePauseMs = 0;
    timer.segmentStartTime = Date.now();

    document.getElementById('ext-phase').textContent = 'CRONÓMETRO LIBRE';
    document.getElementById('act-phase').textContent = 'CRONÓMETRO';
    document.getElementById('ext-hint').textContent = 'Pausá libremente cuando necesites y tocá Finalizar al terminar tu unidad.';
    document.getElementById('btn-end-ext').textContent = 'Finalizar';
    document.getElementById('btn-end-act').textContent = 'Finalizar';
  }

  document.getElementById('study-setup').style.display = 'none';
  document.getElementById('study-running').style.display = 'block';
  document.getElementById('view-external').style.display = mode === 'external' ? 'block' : 'none';
  document.getElementById('view-active').style.display = mode !== 'external' ? 'block' : 'none';
  document.getElementById('normal-active-bar').style.display = 'flex';
  document.getElementById('boss-hud').style.display = 'none';

  document.getElementById('scroll-arena').style.display = mode === 'scroll' ? 'block' : 'none';
  document.getElementById('scroll-rating-panel').style.display = 'none';
  document.getElementById('card-arena').style.display = mode === 'active' ? 'block' : 'none';

  requestWakeLock();
  clearInterval(timer.intervalId);
  timer.intervalId = setInterval(tickTimer, 500);
  tickTimer();
}

function setupSessionReader(scrollId) {
  const scr = state.scrolls.find(s => s.id === scrollId);
  const pages = paginateScrollBody(scr.body);
  let startIdx = scr.lastPage || 0;
  if (startIdx >= pages.length - 1 && (scr.progressPct || 0) >= 100) startIdx = 0;
  if (startIdx >= pages.length) startIdx = pages.length - 1;

  sessionReader = { scrollId, pages, pageIdx: Math.max(0, startIdx) };
  document.getElementById('reader-title').textContent = scr.title;
  renderSessionReaderPage();
}

function renderSessionReaderPage() {
  const { pages, pageIdx } = sessionReader;
  const total = pages.length;
  const pct = Math.round(((pageIdx + 1) / total) * 100);

  document.getElementById('reader-page-info').textContent = `Pág. ${pageIdx + 1} de ${total} · ${pct}%`;
  document.getElementById('reader-progress-bar').style.width = `${pct}%`;
  setRichScrollContent(document.getElementById('reader-content'), pages[pageIdx]);

  document.getElementById('btn-prev-page').disabled = pageIdx <= 0;
  document.getElementById('btn-next-page').disabled = pageIdx >= total - 1;
}

function changeReaderPage(delta) {
  const next = sessionReader.pageIdx + delta;
  if (next < 0 || next >= sessionReader.pages.length) return;
  sessionReader.pageIdx = next;
  renderSessionReaderPage();
  document.getElementById('scroll-arena').scrollIntoView({ behavior: 'smooth' });
}

function findMatchingDeckForScroll(scr) {
  if (scr.linkedDeckId) {
    const direct = state.decks.find(d => d.id === scr.linkedDeckId);
    if (direct) return direct;
  }
  const info = getCodexInfoForItem(scr, 'title');
  if (info.codexCode && info.level > 0) {
    return state.decks.find(d => {
      const dInfo = getCodexInfoForItem(d, 'name');
      return dInfo.codexCode === info.codexCode && dInfo.level === info.level;
    }) || null;
  }
  return null;
}

function openScrollRatingPanel() {
  const scr = state.scrolls.find(s => s.id === sessionReader.scrollId);
  if (!scr) return;
  const pct = Math.round(((sessionReader.pageIdx + 1) / sessionReader.pages.length) * 100);
  document.getElementById('rating-progress-summary').textContent =
    `Llegaste hasta la página ${sessionReader.pageIdx + 1} de ${sessionReader.pages.length} (${pct}%).`;

  const linkedBox = document.getElementById('rating-linked-deck-box');
  const linkedDeck = findMatchingDeckForScroll(scr);
  if (linkedDeck) {
    document.getElementById('rating-linked-deck-name').textContent = linkedDeck.name;
    linkedBox.dataset.deckId = linkedDeck.id;
    linkedBox.style.display = 'block';
  } else {
    linkedBox.dataset.deckId = '';
    linkedBox.style.display = 'none';
  }

  document.getElementById('scroll-arena').style.display = 'none';
  document.getElementById('scroll-rating-panel').style.display = 'block';
}

async function submitScrollRating(rating, goToLinkedDeck) {
  const scr = state.scrolls.find(s => s.id === sessionReader.scrollId);
  const prevMedals = getGoldMedalsCount();

  if (scr) {
    const pct = Math.round(((sessionReader.pageIdx + 1) / sessionReader.pages.length) * 100);
    scr.lastPage = sessionReader.pageIdx;
    scr.progressPct = pct;
    scr.rating = rating;
    scr.lastRead = dateKey(0);
    scr.readCount = (scr.readCount || 0) + 1;
    if (pct >= 100) {
      state.daily.scrollCompleted = true;
    }
  }

  if (timer.running && timer.type === 'stopwatch') {
    const totalMs = timer.elapsedBeforePauseMs + (timer.paused ? 0 : (Date.now() - timer.segmentStartTime));
    const mins = Math.floor(totalMs / 60000);
    if (mins >= 1) {
      registerStudyMinutes(mins);
      awardXP(mins * 2, 'INT', `Lectura Pergamino (${mins} min)`, { mins });
    }
  }

  const newMedals = getGoldMedalsCount();
  if (newMedals > prevMedals) {
    awardXP(100, 'SAB', '🏅 ¡Medalla Dorada de Códice obtenida!');
  }

  evaluateMinimumDay();
  checkMissions();
  await saveState();

  const targetDeckId = document.getElementById('rating-linked-deck-box').dataset.deckId;
  finishSession(`Lectura registrada (Nota ${rating}/4)`);

  if (goToLinkedDeck && targetDeckId) {
    quickStudyDeck(targetDeckId);
    startSession();
  }
}

function startBossFight() {
  const allCards = state.decks.flatMap(d => d.cards.map(c => ({ ...c, _deckName: d.name })));
  if (allCards.length < 3) {
    alert('Necesitás al menos 3 runas cargadas en tus mazos para enfrentar al Jefe Semanal.');
    return;
  }

  const sorted = [...allCards].sort((a, b) => (b.lapses || 0) - (a.lapses || 0));
  const selected = sorted.slice(0, Math.min(15, sorted.length));

  const baseLives = getBossBaseLives();
  bossFight = { active: true, isMiniBoss: false, isHardChallenge: false, codexCode: '', maxHp: selected.length, hp: selected.length, lives: baseLives, combo: 0 };
  sessionDeck = { name: 'Jefe Semanal Global' };
  cardQueue = selected;

  document.getElementById('boss-hud-title').textContent = '🐉 Guardián del Olvido';
  document.getElementById('study-setup').style.display = 'none';
  document.getElementById('study-running').style.display = 'block';
  document.getElementById('view-external').style.display = 'none';
  document.getElementById('view-active').style.display = 'block';
  document.getElementById('normal-active-bar').style.display = 'none';
  document.getElementById('scroll-arena').style.display = 'none';
  document.getElementById('scroll-rating-panel').style.display = 'none';
  document.getElementById('card-arena').style.display = 'block';
  document.getElementById('boss-hud').style.display = 'block';

  updateBossHUD();
  nextCard();
}

function startCodexMiniBoss(codexCode) {
  const { codices } = buildCodexGroups();
  const codex = codices.find(c => c.code === codexCode);
  if (!codex) return;

  const pool = [1, 2, 3].flatMap(lvl => {
    const d = codex.levels[lvl].deck;
    return d ? d.cards.map(c => ({ ...c, _deckName: d.name })) : [];
  });

  if (pool.length < 3) {
    alert('Este Códice necesita al menos 3 runas entre sus niveles para invocar al Mini-Jefe.');
    return;
  }

  const sorted = [...pool].sort((a, b) => (b.lapses || 0) - (a.lapses || 0));
  const selected = sorted.slice(0, Math.min(12, sorted.length));

  switchTab('estudiar');
  const baseLives = getBossBaseLives();
  bossFight = { active: true, isMiniBoss: true, isHardChallenge: false, codexCode, maxHp: selected.length, hp: selected.length, lives: baseLives, combo: 0 };
  sessionDeck = { name: `Mini-Jefe: ${codexCode}` };
  cardQueue = selected;

  document.getElementById('boss-hud-title').textContent = `⚔️ Mini-Jefe: ${codexCode}`;
  document.getElementById('study-setup').style.display = 'none';
  document.getElementById('study-running').style.display = 'block';
  document.getElementById('view-external').style.display = 'none';
  document.getElementById('view-active').style.display = 'block';
  document.getElementById('normal-active-bar').style.display = 'none';
  document.getElementById('scroll-arena').style.display = 'none';
  document.getElementById('scroll-rating-panel').style.display = 'none';
  document.getElementById('card-arena').style.display = 'block';
  document.getElementById('boss-hud').style.display = 'block';

  updateBossHUD();
  nextCard();
}

function startHardChallenge() {
  if (state.daily.hardChallengeDone) return;
  const allCards = state.decks.flatMap(d => d.cards.map(c => ({ ...c, _deckName: d.name })));
  if (allCards.length === 0) {
    alert('Necesitás al menos 1 runa cargada para iniciar el Reto Diario.');
    return;
  }

  const selected = [...allCards]
    .sort((a, b) => (b.lapses || 0) - (a.lapses || 0))
    .slice(0, Math.min(5, allCards.length));

  switchTab('estudiar');
  const baseLives = getBossBaseLives();
  bossFight = { active: true, isMiniBoss: false, isHardChallenge: true, codexCode: '', maxHp: selected.length, hp: selected.length, lives: baseLives, combo: 0 };
  sessionDeck = { name: 'Reto Diario: 5 Difíciles' };
  cardQueue = selected;

  document.getElementById('boss-hud-title').textContent = '🎯 Reto Diario: 5 Difíciles';
  document.getElementById('study-setup').style.display = 'none';
  document.getElementById('study-running').style.display = 'block';
  document.getElementById('view-external').style.display = 'none';
  document.getElementById('view-active').style.display = 'block';
  document.getElementById('normal-active-bar').style.display = 'none';
  document.getElementById('scroll-arena').style.display = 'none';
  document.getElementById('scroll-rating-panel').style.display = 'none';
  document.getElementById('card-arena').style.display = 'block';
  document.getElementById('boss-hud').style.display = 'block';

  updateBossHUD();
  nextCard();
}

async function claimActiveBreak() {
  if (timer.activeBreakClaimed) return;
  timer.activeBreakClaimed = true;
  const abBtn = document.getElementById('btn-active-break-ext');
  if (abBtn) { abBtn.disabled = true; abBtn.textContent = '✅ Pausa activa registrada (+20 VIT)'; }
  awardXP(20, 'VIT', 'Pausa activa en descanso');
  await saveState();
  renderAll();
}

function updateBossHUD() {
  document.getElementById('boss-hp-text').textContent = `HP: ${bossFight.hp} / ${bossFight.maxHp}`;
  document.getElementById('boss-hp-bar').style.width = `${(bossFight.hp / bossFight.maxHp) * 100}%`;
  document.getElementById('boss-player-lives').textContent = 'Tus intentos: ' + '❤️'.repeat(Math.max(0, bossFight.lives));
}

function tickTimer() {
  if (!timer.running || timer.paused || timer.completing) return;

  if (timer.type === 'stopwatch') {
    const totalMs = timer.elapsedBeforePauseMs + (Date.now() - timer.segmentStartTime);
    const formatted = formatDuration(Math.floor(totalMs / 1000));
    document.getElementById('ext-clock').textContent = formatted;
    document.getElementById('act-clock').textContent = formatted;
    return;
  }

  const diff = timer.endTime - Date.now();
  if (diff <= 0) {
    document.getElementById('ext-clock').textContent = '00:00';
    document.getElementById('act-clock').textContent = '00:00';
    timer.completing = true;
    handlePhaseComplete();
    return;
  }
  const formatted = formatDuration(Math.ceil(diff / 1000));
  document.getElementById('ext-clock').textContent = formatted;
  document.getElementById('act-clock').textContent = formatted;
}

function togglePause() {
  if (!timer.running) return;
  if (!timer.paused) {
    timer.paused = true;
    timer.wasPaused = true;
    if (timer.type === 'pomodoro') {
      timer.remainingMs = timer.endTime - Date.now();
    } else {
      timer.elapsedBeforePauseMs += (Date.now() - timer.segmentStartTime);
    }
    document.getElementById('btn-pause').textContent = 'Reanudar';
    document.getElementById('btn-pause-act').textContent = 'Reanudar';
  } else {
    timer.paused = false;
    if (timer.type === 'pomodoro') {
      timer.endTime = Date.now() + timer.remainingMs;
    } else {
      timer.segmentStartTime = Date.now();
    }
    document.getElementById('btn-pause').textContent = 'Pausar';
    document.getElementById('btn-pause-act').textContent = 'Pausar';
  }
}

function beepAndVibrate() {
  if (navigator.vibrate) navigator.vibrate([300, 150, 300]);
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    osc.type = 'sine'; osc.frequency.value = 660;
    osc.connect(ctx.destination); osc.start();
    setTimeout(() => osc.stop(), 350);
  } catch (e) {}
}

async function handlePhaseComplete() {
  beepAndVibrate();
  if (timer.phase === 'focus') {
    const mins = timer.focusMins;
    registerStudyMinutes(mins);

    const label = timer.mode === 'scroll' ? `Lectura ${mins} min` : `Pomodoro ${mins} min`;
    awardXP(mins * 2, 'INT', label, { mins });
    if (!timer.wasPaused && mins >= 20) {
      const disBonus = Math.max(20, mins);
      awardXP(disBonus, 'DIS', `Sesión sin pausas (${mins}m)`);
    }

    evaluateMinimumDay();
    checkMissions();
    await saveState();
    renderAll();

    if (timer.breakMins > 0) {
      timer.phase = 'break';
      timer.endTime = Date.now() + timer.breakMins * 60 * 1000;
      timer.completing = false;
      document.getElementById('ext-phase').textContent = 'DESCANSO';
      document.getElementById('act-phase').textContent = 'DESCANSO';
      const abBtn = document.getElementById('btn-active-break-ext');
      if (abBtn) abBtn.style.display = 'inline-flex';
      if (timer.mode === 'scroll') openScrollRatingPanel();
      showToast(`¡Enfoque completado! Descanso de ${timer.breakMins} min.`);
    } else if (timer.mode === 'scroll') {
      timer.running = false;
      timer.completing = false;
      clearInterval(timer.intervalId);
      releaseWakeLock();
      openScrollRatingPanel();
      showToast('¡Tiempo cumplido! Calificá tu lectura.');
    } else {
      finishSession('¡Sesión completada!');
    }
  } else {
    finishSession('¡Ciclo Pomodoro completo!');
  }
}

async function handleEndAction() {
  if (timer.mode === 'scroll') {
    openScrollRatingPanel();
    return;
  }

  if (timer.type === 'stopwatch') {
    const totalMs = timer.elapsedBeforePauseMs + (timer.paused ? 0 : (Date.now() - timer.segmentStartTime));
    const mins = Math.floor(totalMs / 60000);
    if (mins < 1) {
      if (confirm('Pasó menos de 1 minuto (no suma XP). ¿Querés descartar la sesión?')) {
        finishSession('Sesión descartada');
      }
      return;
    }
    if (!confirm(`¿Finalizar unidad y acreditar ${mins} min de estudio?`)) return;

    registerStudyMinutes(mins);
    awardXP(mins * 2, 'INT', `Cronómetro ${mins} min`, { mins });

    evaluateMinimumDay();
    checkMissions();
    await saveState();
    finishSession(`¡Unidad finalizada! +${mins} min`);
  } else {
    abortSession();
  }
}

function abortSession() {
  if (confirm('¿Querés salir de la sesión actual sin guardar el tiempo pendiente?')) {
    finishSession('Sesión finalizada');
  }
}

function finishSession(msg) {
  timer.running = false;
  bossFight.active = false;
  clearInterval(timer.intervalId);
  releaseWakeLock();
  document.getElementById('study-setup').style.display = 'block';
  document.getElementById('study-running').style.display = 'none';
  showToast(msg);
  renderAll();
}

// --- 13. MOTOR DE TARJETAS, SRS Y COMBATE CONTRA JEFE / MINI-JEFE ---
let sessionDeck = null, cardQueue = [], currentCard = null;

function setupCardQueue(deckId) {
  sessionDeck = state.decks.find(d => d.id === deckId);
  const now = Date.now();
  const due = sessionDeck.cards.filter(c => (c.nextDue || 0) <= now);
  cardQueue = due.length > 0 ? [...due] : [...sessionDeck.cards];
  nextCard();
}

async function handleBossStep(isHit) {
  if (isHit) {
    bossFight.combo = (bossFight.combo || 0) + 1;
    const dmg = bossFight.combo >= 3 ? 2 : 1;
    bossFight.hp = Math.max(0, bossFight.hp - dmg);
    if (dmg === 2) showToast('💥 ¡Golpe crítico de Sabiduría (x2)!');
  } else {
    bossFight.combo = 0;
    bossFight.lives -= 1;
  }
  updateBossHUD();

  if (bossFight.hp <= 0) {
    beepAndVibrate();
    if (bossFight.isHardChallenge) {
      state.daily.hardChallengeDone = true;
      awardXP(35, 'SAB', 'Reto Diario: 5 Difíciles');
      awardXP(35, 'DIS', 'Reto Diario: 5 Difíciles');
      await saveState();
      finishSession('🎯 ¡Reto Diario completado!');
    } else if (bossFight.isMiniBoss) {
      awardXP(65, 'SAB', `Mini-Jefe derrotado (${bossFight.codexCode})`);
      await saveState();
      finishSession(`⚔️ ¡Mini-Jefe de ${bossFight.codexCode} derrotado!`);
    } else {
      if (!state.weekly.bossDefeated) {
        state.weekly.bossDefeated = true;
        state.weekly.totalBossWins = (state.weekly.totalBossWins || 0) + 1;
        awardXP(120, 'SAB', '¡Jefe Semanal derrotado!');
      } else {
        awardXP(30, 'SAB', 'Entrenamiento contra Jefe');
      }
      await saveState();
      finishSession('🏆 ¡Victoria contra el Jefe Semanal!');
    }
    return true;
  }

  if (bossFight.lives <= 0) {
    finishSession('💀 El Jefe resistió. Repasá tus fallos e intentá de nuevo.');
    return true;
  }

  if (cardQueue.length === 0) {
    finishSession('Se terminaron las preguntas del desafío.');
    return true;
  }
  return false;
}

function nextCard() {
  if (cardQueue.length === 0) {
    document.getElementById('card-deck-name').textContent = sessionDeck.name;
    document.getElementById('card-queue-count').textContent = 'Restantes: 0';
    setMathContent(document.getElementById('card-question'), '¡Repasaste todo el mazo por ahora!');
    document.getElementById('fc-controls').style.display = 'none';
    document.getElementById('mc-controls').style.display = 'none';
    return;
  }

  currentCard = cardQueue.shift();
  document.getElementById('card-deck-name').textContent = currentCard._deckName || sessionDeck.name;
  document.getElementById('card-queue-count').textContent = `Restantes: ${cardQueue.length}`;
  setMathContent(document.getElementById('card-question'), currentCard.q);

  if (currentCard.type === 'mc') {
    document.getElementById('fc-controls').style.display = 'none';
    document.getElementById('mc-controls').style.display = 'block';
    document.getElementById('mc-explanation').style.display = 'none';
    document.getElementById('btn-mc-next').style.display = 'none';

    const optsDiv = document.getElementById('mc-options');
    optsDiv.innerHTML = '';
    currentCard.options.forEach(opt => {
      const btn = document.createElement('button');
      btn.className = 'mc-option';
      btn.dataset.letter = opt.letter;
      btn.onclick = () => answerMC(opt.letter, btn);
      setMathContent(btn, `${opt.letter}) ${opt.text}`);
      optsDiv.appendChild(btn);
    });
  } else {
    document.getElementById('mc-controls').style.display = 'none';
    document.getElementById('fc-controls').style.display = 'block';
    document.getElementById('btn-show-ans').style.display = 'block';
    document.getElementById('fc-answer-area').style.display = 'none';
    setMathContent(document.getElementById('card-answer'), currentCard.ans);
  }
}

function revealAnswer() {
  document.getElementById('btn-show-ans').style.display = 'none';
  document.getElementById('fc-answer-area').style.display = 'block';
  setMathContent(document.getElementById('card-answer'), currentCard.ans);
}

async function rateCard(quality) {
  const isSuccess = quality >= 2;
  if (bossFight.active) {
    const ended = await handleBossStep(isSuccess);
    if (!ended) nextCard();
    return;
  }

  const dayMs = 86400000;
  if (quality === 1) {
    currentCard.interval = 0; currentCard.nextDue = Date.now();
    currentCard.lapses = (currentCard.lapses || 0) + 1;
    cardQueue.push(currentCard);
  } else if (quality === 2) {
    currentCard.interval = 1; currentCard.nextDue = Date.now() + dayMs;
  } else {
    currentCard.interval = (currentCard.interval || 1) * 3;
    currentCard.nextDue = Date.now() + currentCard.interval * dayMs;
  }
  await registerCardXP(isSuccess);
  nextCard();
}

async function answerMC(letter, btnEl) {
  const buttons = document.querySelectorAll('#mc-options .mc-option');
  buttons.forEach(b => b.disabled = true);
  const isCorrect = letter.toLowerCase() === currentCard.ans.toLowerCase();
  btnEl.classList.add(isCorrect ? 'correct' : 'wrong');

  if (!isCorrect) {
    currentCard.lapses = (currentCard.lapses || 0) + 1;
    buttons.forEach(b => {
      if (b.dataset.letter.toLowerCase() === currentCard.ans.toLowerCase()) b.classList.add('correct');
    });
    if (!bossFight.active) cardQueue.push(currentCard);
  }
  if (currentCard.exp) {
    const expEl = document.getElementById('mc-explanation');
    setMathContent(expEl, currentCard.exp);
    expEl.style.display = 'block';
  }

  if (bossFight.active) {
    setTimeout(async () => {
      const ended = await handleBossStep(isCorrect);
      if (!ended) nextCard();
    }, 1100);
    return;
  }

  document.getElementById('btn-mc-next').style.display = 'block';
  await registerCardXP(isCorrect);
}

async function registerCardXP(isCorrect) {
  state.daily.cards += 1;
  const intLvl = calcAttrLevel(state.xp.INT || 0);
  const rawXp = isCorrect ? Math.round(3 * (1 + (intLvl - 1) * 0.02)) : 1;
  const allowed = Math.max(0, getCardXpCap() - state.daily.cardXp);
  const granted = Math.min(rawXp, allowed);
  if (granted > 0) {
    state.daily.cardXp += granted;
    awardXP(granted, 'INT', isCorrect ? 'Runa acertada' : 'Intento de runa', { cards: 1 });
  }
  checkMissions();
  await saveState();
  renderAll();
}

// --- 14. PARSER MANUAL DE MAZOS ---
let parsedCardsBuffer = [];

function parseBlocks(raw, fallbackDeckName = '') {
  const lines = raw.split(/\r?\n/);
  let deckName = '';
  const blocks = [];
  let temp = [];

  for (const line of lines) {
    if (line.startsWith('# MAZO:')) { deckName = line.replace('# MAZO:', '').trim(); continue; }
    if (line.startsWith('#')) continue;
    if (line.trim() === '') { if (temp.length) { blocks.push(temp); temp = []; } }
    else { temp.push(line.trim()); }
  }
  if (temp.length) blocks.push(temp);

  const inpEl = document.getElementById('imp-deck-name');
  const resolvedName = (deckName || fallbackDeckName || (inpEl ? inpEl.value.trim() : '')).trim();
  const valid = [], errors = [];
  let duplicates = 0;

  const existingDeck = state.decks.find(d => d.name.toLowerCase() === resolvedName.toLowerCase());
  const existingQuestions = new Set(existingDeck ? existingDeck.cards.map(c => c.q.trim().toLowerCase()) : []);

  blocks.forEach((blk, idx) => {
    let q = '', ans = '', exp = '', options = [], field = '';
    for (const l of blk) {
      if (l.startsWith('P:')) { field = 'q'; q = l.slice(2).trim(); }
      else if (l.startsWith('R:')) { field = 'ans'; ans = l.slice(2).trim(); }
      else if (l.startsWith('E:')) { field = 'exp'; exp = l.slice(2).trim(); }
      else if (/^[a-e]\)/i.test(l)) { field = 'opt'; options.push({ letter: l[0].toLowerCase(), text: l.slice(2).trim() }); }
      else {
        if (field === 'q') q += '\n' + l;
        else if (field === 'ans') ans += '\n' + l;
        else if (field === 'exp') exp += '\n' + l;
        else if (field === 'opt' && options.length > 0) {
          options[options.length - 1].text += ' ' + l;
        }
      }
    }
    if (!q || !ans) { errors.push(`Bloque ${idx + 1}: falta P: o R:`); return; }
    const isMC = options.length >= 2;
    if (isMC && !options.some(o => o.letter === ans.toLowerCase())) {
      errors.push(`Bloque ${idx + 1}: R: (${ans}) no coincide con las opciones`);
      return;
    }
    if (existingQuestions.has(q.trim().toLowerCase())) {
      duplicates++;
      return;
    }
    existingQuestions.add(q.trim().toLowerCase());
    valid.push({
      id: 'c_' + Math.random().toString(36).slice(2, 9),
      type: isMC ? 'mc' : 'fc', q, options, ans, exp, nextDue: 0, interval: 0, lapses: 0
    });
  });
  return { deckName: resolvedName, valid, errors, duplicates };
}

function previewImport() {
  const raw = document.getElementById('imp-text').value;
  const { deckName, valid, errors, duplicates } = parseBlocks(raw);
  if (deckName && !document.getElementById('imp-deck-name').value) {
    document.getElementById('imp-deck-name').value = deckName;
  }
  parsedCardsBuffer = valid;
  const prev = document.getElementById('imp-preview');
  prev.innerHTML = `<strong style="color:var(--success);">${valid.length} válidas</strong> · ` +
    `<strong style="color:var(--warning);">${duplicates} duplicadas</strong> · ` +
    `<strong style="color:var(--danger);">${errors.length} errores</strong>` +
    (errors.length ? `<div style="color:var(--danger); margin-top:6px;">${errors.join('<br>')}</div>` : '');
  document.getElementById('btn-do-import').style.display = valid.length > 0 ? 'block' : 'none';
}

async function commitImport() {
  const name = document.getElementById('imp-deck-name').value.trim() || 'Mazo sin título';
  if (parsedCardsBuffer.length === 0) return;

  const meta = parseCodexMetadata(name);
  let existing = state.decks.find(d => d.name.toLowerCase() === name.toLowerCase());
  if (existing) {
    existing.cards.push(...parsedCardsBuffer);
    if (meta && !existing.codexCode) {
      existing.codexCode = meta.codexCode;
      existing.codexLevel = meta.level;
    }
  } else {
    state.decks.push({
      id: 'd_' + Date.now(),
      name,
      codexCode: meta ? meta.codexCode : '',
      codexLevel: meta ? meta.level : 0,
      cards: parsedCardsBuffer
    });
  }

  document.getElementById('imp-text').value = '';
  document.getElementById('imp-preview').innerHTML = '';
  document.getElementById('btn-do-import').style.display = 'none';
  parsedCardsBuffer = [];
  await saveState();
  renderAll();
  showToast(`Mazo "${name}" guardado`);
}

async function deleteDeck(id) {
  if (!confirm('¿Eliminar este mazo de runas?')) return;
  if (editorState.deckId === id) closeDeckEditor();
  state.decks = state.decks.filter(d => d.id !== id);
  await saveState();
  renderAll();
}

// --- 15. BACKUP Y RESTAURACIÓN ---
async function exportBackup() {
  state.lastBackup = Date.now();
  await saveState();
  renderAll();

  const dataStr = JSON.stringify(state, null, 2);
  const blob = new Blob([dataStr], { type: 'application/json' });
  const fileName = `studyrpg_backup_${dateKey(0)}.json`;
  const file = new File([blob], fileName, { type: 'application/json' });

  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'Backup StudyRPG' }); return; } catch (e) {}
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = fileName; a.click();
  URL.revokeObjectURL(url);
}

function importBackup(event) {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async (e) => {
    try {
      const imported = JSON.parse(e.target.result);
      if (!imported.xp || !Array.isArray(imported.decks)) throw new Error();
      imported.scrolls = imported.scrolls || [];
      state = imported;
      await saveState();
      await initApp();
      updateStorageMeter();
      showToast('Progreso restaurado con éxito');
    } catch (err) {
      alert('El archivo de respaldo no es válido.');
    }
  };
  reader.readAsText(file);
}

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

initApp();