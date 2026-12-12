/* ==========================================================================
   StudyRPG v5.0 — Core Logic, IndexedDB, Códices, SRS & Mini-Jefes
   ========================================================================== */

// Curva de niveles hasta 20: niveles 1 a 3 intactos, saltos crecientes desde 4->5
const LEVEL_CURVE = [
  { level: 1, xp: 0, title: 'Iniciado del Conocimiento' },
  { level: 2, xp: 100, title: 'Aprendiz de Runa' },
  { level: 3, xp: 250, title: 'Escriba Aplicado' },
  { level: 4, xp: 450, title: 'Erudito en Ciernes' },
  { level: 5, xp: 750, title: 'Adepto de los Códices' },     // Salto +300
  { level: 6, xp: 1150, title: 'Investigador Arcano' },     // Salto +400
  { level: 7, xp: 1650, title: 'Táctico del Saber' },       // Salto +500
  { level: 8, xp: 2250, title: 'Guardián de Tomos' },       // Salto +600
  { level: 9, xp: 3000, title: 'Maestro de Técnica' },      // Salto +750
  { level: 10, xp: 3900, title: 'Sabio de la Torre' },      // Salto +900
  { level: 11, xp: 5000, title: 'Arconte Académico' },      // Salto +1100
  { level: 12, xp: 6300, title: 'Forjador de Teoremas' },   // Salto +1300
  { level: 13, xp: 7800, title: 'Oráculo del Rigor' },      // Salto +1500
  { level: 14, xp: 9500, title: 'Gran Bibliotecario' },     // Salto +1700
  { level: 15, xp: 11500, title: 'Señor de las Runas' },    // Salto +2000
  { level: 16, xp: 13800, title: 'Archimago Analítico' },   // Salto +2300
  { level: 17, xp: 16400, title: 'Campeón del Intelecto' }, // Salto +2600
  { level: 18, xp: 19400, title: 'Soberano del Códice' },   // Salto +3000
  { level: 19, xp: 22800, title: 'Leyenda Viviente' },      // Salto +3400
  { level: 20, xp: 26700, title: 'Gran Maestro Supremo' }   // Salto +3900
];

// 5 Avatares
const AVATARS = [
  { id: 'mage', emoji: '🧙‍♂️', name: 'Mago', title: 'Mago Arcano' },
  { id: 'paladin', emoji: '⚔️', name: 'Paladín', title: 'Paladín del Saber' },
  { id: 'owl', emoji: '🦉', name: 'Erudito', title: 'Búho Erudito' },
  { id: 'fox', emoji: '🦊', name: 'Astuto', title: 'Explorador Astuto' },
  { id: 'automaton', emoji: '🤖', name: 'Autómata', title: 'Autómata Lógico' }
];

// 5 Temas (Obsidiana + 4 Nuevos)
const THEMES = [
  { id: 'obsidian', name: 'Obsidiana (Clásico)', swatch: '#38bdf8' },
  { id: 'parchment', name: 'Pergamino Antiguo', swatch: '#b45309' },
  { id: 'cybernexus', name: 'Ciber-Nexo', swatch: '#e879f9' },
  { id: 'elfwood', name: 'Bosque Élfico', swatch: '#34d399' },
  { id: 'crimsonforge', name: 'Forja Carmesí', swatch: '#fb7185' }
];

const TIER_LABELS = {
  N1: 'N1 · Panorama',
  N2: 'N2 · Técnica',
  N3: 'N3 · Rigor'
};

// Estado global por defecto
let appState = {
  version: '5.0',
  xp: 0,
  streak: 1,
  lastActiveDate: new Date().toISOString().slice(0, 10),
  avatarId: 'mage',
  themeId: 'obsidian',
  scrolls: [], // { id, capNum, codexName, level: 'N1'|'N2'|'N3', title, pages: [{title, body}], grade: 0..4, lastPage: 0 }
  decks: [],   // { id, capNum, codexName, level: 'N1'|'N2'|'N3', title, cards: [{id, q, options, a, e, reps, interval, ease, due}] }
  defeatedBosses: {} // { [codexKey]: count }
};

// Estado de sesión UI
let readerSession = { scrollId: null, pageIndex: 0 };
let studySession = {
  active: false,
  isBoss: false,
  codexKey: 'ALL',
  queue: [],
  currentIndex: 0,
  bossHp: 100,
  bossMaxHp: 100,
  playerHp: 3,
  answeredCurrent: false
};
let reassignTarget = { type: null, id: null };
let timerState = { totalSeconds: 25 * 60, remaining: 25 * 60, intervalId: null };

/* ==========================================================================
   1. INDEXEDDB ("StudyRPG_DB") + SNAPSHOTS ROTATIVOS + RETROCOMPATIBILIDAD
   ========================================================================== */
const DB_NAME = 'StudyRPG_DB';
const DB_VERSION = 2;

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains('appState')) {
        db.createObjectStore('appState', { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains('snapshots')) {
        db.createObjectStore('snapshots', { keyPath: 'id', autoIncrement: true });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function migrateLegacyState(raw) {
  if (!raw || typeof raw !== 'object') return appState;
  const migrated = {
    ...appState,
    ...raw,
    version: '5.0',
    defeatedBosses: raw.defeatedBosses || {}
  };

  // Migrar pergaminos antiguos sin capNum / level
  migrated.scrolls = (raw.scrolls || []).map((s, idx) => {
    const parsedMeta = parseCodexPrefix(s.title || '');
    return {
      id: s.id || `scroll_leg_${idx}_${Date.now()}`,
      capNum: s.capNum !== undefined ? s.capNum : parsedMeta.capNum,
      codexName: s.codexName || parsedMeta.codexName,
      level: s.level || parsedMeta.level,
      title: s.title || `Pergamino ${idx + 1}`,
      pages: Array.isArray(s.pages) ? s.pages : [{ title: 'Contenido', body: s.content || '' }],
      grade: Number(s.grade || 0),
      lastPage: Number(s.lastPage || 0)
    };
  });

  // Migrar mazos antiguos sin capNum / level
  migrated.decks = (raw.decks || []).map((d, idx) => {
    const parsedMeta = parseCodexPrefix(d.title || d.name || '');
    return {
      id: d.id || `deck_leg_${idx}_${Date.now()}`,
      capNum: d.capNum !== undefined ? d.capNum : parsedMeta.capNum,
      codexName: d.codexName || parsedMeta.codexName,
      level: d.level || parsedMeta.level,
      title: d.title || d.name || `Mazo ${idx + 1}`,
      cards: (d.cards || []).map((c, cIdx) => ({
        id: c.id || `card_${idx}_${cIdx}`,
        q: c.q || c.front || '',
        options: Array.isArray(c.options) ? c.options : [],
        a: c.a || c.back || '',
        e: c.e || c.explanation || '',
        reps: Number(c.reps || 0),
        interval: Number(c.interval || 0),
        ease: Number(c.ease || 2.5),
        due: Number(c.due || 0)
      }))
    };
  });

  return migrated;
}

async function loadStateFromDB() {
  try {
    const db = await openDB();
    const tx = db.transaction('appState', 'readonly');
    const store = tx.objectStore('appState');
    const record = await new Promise((res) => {
      const r = store.get('main');
      r.onsuccess = () => res(r.result);
      r.onerror = () => res(null);
    });
    if (record && record.data) {
      appState = migrateLegacyState(record.data);
    }
  } catch (err) {
    console.warn('Fallback IndexedDB:', err);
  }
  updateDailyStreak();
}

async function saveStateToDB(createSnapshot = false) {
  try {
    const db = await openDB();
    const tx = db.transaction(['appState', 'snapshots'], 'readwrite');
    tx.objectStore('appState').put({ key: 'main', data: appState });

    if (createSnapshot) {
      const snapStore = tx.objectStore('snapshots');
      snapStore.add({
        timestamp: new Date().toISOString(),
        label: `${new Date().toLocaleString()} (Nv.${getLevelInfo(appState.xp).level})`,
        data: JSON.parse(JSON.stringify(appState))
      });

      // Mantener máximo 6 snapshots rotativos
      const allKeysReq = snapStore.getAllKeys();
      allKeysReq.onsuccess = () => {
        const keys = allKeysReq.result;
        if (keys.length > 6) {
          const toDelete = keys.slice(0, keys.length - 6);
          toDelete.forEach((k) => snapStore.delete(k));
        }
      };
    }
    await new Promise((res) => { tx.oncomplete = res; });
    if (createSnapshot) renderSnapshotsList();
  } catch (err) {
    console.error('Error guardando en IndexedDB:', err);
  }
}

async function renderSnapshotsList() {
  const select = document.getElementById('select-snapshot');
  if (!select) return;
  try {
    const db = await openDB();
    const tx = db.transaction('snapshots', 'readonly');
    const all = await new Promise((res) => {
      const r = tx.objectStore('snapshots').getAll();
      r.onsuccess = () => res(r.result || []);
      r.onerror = () => res([]);
    });
    select.innerHTML = all.length
      ? all.reverse().map((s) => `<option value="${s.id}">${escapeHtml(s.label)}</option>`).join('')
      : '<option value="">Sin snapshots aún</option>';
  } catch {
    select.innerHTML = '<option value="">No disponible</option>';
  }
}

/* ==========================================================================
   2. PARSERS DE CÓDICES, PERGAMINOS Y RUNAS
   ========================================================================== */
function parseCodexPrefix(rawHeader) {
  // Detecta CapX[PNy] Nombre o CapX[RNy] Nombre
  const clean = rawHeader.replace(/^#\s*(PERGAMINO|MAZO)\s*:\s*/i, '').trim();
  const match = clean.match(/^Cap(\d+)\s*\[(?:P|R)(N[123])\]\s*(.+)$/i);
  if (match) {
    return {
      capNum: parseInt(match[1], 10),
      level: match[2].toUpperCase(),
      codexName: match[3].trim(),
      cleanTitle: clean
    };
  }
  return {
    capNum: 0,
    level: 'N1',
    codexName: 'General / Sin Asignar',
    cleanTitle: clean || 'Sin Título'
  };
}

function parseTxtContent(text) {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  const lines = normalized.split('\n');
  const firstLine = (lines[0] || '').trim();

  if (/^#\s*PERGAMINO\s*:/i.test(firstLine)) {
    return { type: 'scroll', item: parseScrollTxt(firstLine, lines.slice(1).join('\n')) };
  }
  if (/^#\s*MAZO\s*:/i.test(firstLine)) {
    return { type: 'deck', item: parseDeckTxt(firstLine, lines.slice(1).join('\n')) };
  }
  // Heurística si falta encabezado explícito
  if (/^P\s*:/m.test(normalized)) {
    return { type: 'deck', item: parseDeckTxt('# MAZO: Cap0[RN1] Mazo Importado', normalized) };
  }
  return { type: 'scroll', item: parseScrollTxt('# PERGAMINO: Cap0[PN1] Pergamino Importado', normalized) };
}

function parseScrollTxt(headerLine, bodyText) {
  const meta = parseCodexPrefix(headerLine);
  const rawSections = bodyText.split(/^##\s+/m).map((s) => s.trim()).filter(Boolean);
  const pages = rawSections.map((sec) => {
    const nlIdx = sec.indexOf('\n');
    if (nlIdx === -1) return { title: sec, body: '' };
    return {
      title: sec.slice(0, nlIdx).trim(),
      body: sec.slice(nlIdx + 1).trim()
    };
  });

  return {
    id: `scroll_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    capNum: meta.capNum,
    codexName: meta.codexName,
    level: meta.level,
    title: meta.cleanTitle,
    pages: pages.length ? pages : [{ title: meta.cleanTitle, body: bodyText }],
    grade: 0,
    lastPage: 0
  };
}

function parseDeckTxt(headerLine, bodyText) {
  const meta = parseCodexPrefix(headerLine);
  const blocks = bodyText.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
  const cards = [];

  blocks.forEach((block, idx) => {
    const lines = block.split('\n');
    let q = '';
    let a = '';
    let e = '';
    const options = [];
    let currentField = '';

    lines.forEach((line) => {
      const trimmed = line.trim();
      if (/^P\s*:/i.test(trimmed)) {
        currentField = 'P';
        q = trimmed.replace(/^P\s*:\s*/i, '');
      } else if (/^[a-d]\)\s*/i.test(trimmed)) {
        currentField = 'OPT';
        options.push(trimmed);
      } else if (/^R\s*:/i.test(trimmed)) {
        currentField = 'R';
        a = trimmed.replace(/^R\s*:\s*/i, '');
      } else if (/^E\s*:/i.test(trimmed)) {
        currentField = 'E';
        e = trimmed.replace(/^E\s*:\s*/i, '');
      } else {
        if (currentField === 'P') q += '\n' + line;
        else if (currentField === 'R') a += '\n' + line;
        else if (currentField === 'E') e += '\n' + line;
      }
    });

    if (q && a) {
      cards.push({
        id: `c_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
        q: q.trim(),
        options,
        a: a.trim(),
        e: e.trim(),
        reps: 0,
        interval: 0,
        ease: 2.5,
        due: 0
      });
    }
  });

  return {
    id: `deck_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    capNum: meta.capNum,
    codexName: meta.codexName,
    level: meta.level,
    title: meta.cleanTitle,
    cards
  };
}

/* ==========================================================================
   3. AGRUPACIÓN POR CÓDICES Y MEDALLA DORADA 🏅
   ========================================================================== */
function getUnifiedCodices() {
  const map = new Map();

  const ensureCodex = (capNum, codexName) => {
    const key = capNum > 0 ? `Cap${capNum}` : 'Cap0';
    if (!map.has(key)) {
      map.set(key, {
        key,
        capNum,
        name: capNum > 0 ? codexName : 'Sin Asignar / Legado',
        tiers: {
          N1: { scrolls: [], decks: [] },
          N2: { scrolls: [], decks: [] },
          N3: { scrolls: [], decks: [] }
        }
      });
    } else if (capNum > 0 && codexName && codexName !== 'General / Sin Asignar') {
      // Actualiza nombre descriptivo si estaba genérico
      const entry = map.get(key);
      if (entry.name === 'General / Sin Asignar') entry.name = codexName;
    }
    return map.get(key);
  };

  appState.scrolls.forEach((s) => {
    const c = ensureCodex(s.capNum || 0, s.codexName);
    const lvl = ['N1', 'N2', 'N3'].includes(s.level) ? s.level : 'N1';
    c.tiers[lvl].scrolls.push(s);
  });

  appState.decks.forEach((d) => {
    const c = ensureCodex(d.capNum || 0, d.codexName);
    const lvl = ['N1', 'N2', 'N3'].includes(d.level) ? d.level : 'N1';
    c.tiers[lvl].decks.push(d);
  });

  // Ordenar por CapNum ascendente (Cap0 al final)
  const list = Array.from(map.values()).sort((a, b) => {
    if (a.capNum === 0) return 1;
    if (b.capNum === 0) return -1;
    return a.capNum - b.capNum;
  });

  // Calcular Medalla Dorada 🏅: los 3 pergaminos (N1, N2, N3) leídos con nota 3 o 4
  list.forEach((codex) => {
    const n1Ok = codex.tiers.N1.scrolls.some((s) => s.grade >= 3);
    const n2Ok = codex.tiers.N2.scrolls.some((s) => s.grade >= 3);
    const n3Ok = codex.tiers.N3.scrolls.some((s) => s.grade >= 3);
    codex.hasGoldMedal = codex.capNum > 0 && n1Ok && n2Ok && n3Ok;
    codex.totalCards = ['N1', 'N2', 'N3'].reduce(
      (acc, l) => acc + codex.tiers[l].decks.reduce((sum, d) => sum + d.cards.length, 0),
      0
    );
  });

  return list;
}

/* ==========================================================================
   4. PROGRESIÓN RPG (CURVA NIVEL 1-20, XP, RACHA)
   ========================================================================== */
function getLevelInfo(xp) {
  let current = LEVEL_CURVE[0];
  let next = LEVEL_CURVE[1];
  for (let i = 0; i < LEVEL_CURVE.length; i++) {
    if (xp >= LEVEL_CURVE[i].xp) {
      current = LEVEL_CURVE[i];
      next = LEVEL_CURVE[i + 1] || null;
    } else {
      break;
    }
  }
  const progressPct = next
    ? Math.min(100, Math.round(((xp - current.xp) / (next.xp - current.xp)) * 100))
    : 100;
  return { ...current, nextXp: next ? next.xp : current.xp, progressPct, isMax: !next };
}

function addXP(amount, reason = '') {
  const prevLvl = getLevelInfo(appState.xp).level;
  appState.xp += amount;
  const newInfo = getLevelInfo(appState.xp);

  showToast(`+${amount} XP ${reason ? '· ' + reason : ''}`);
  if (newInfo.level > prevLvl) {
    showToast(`🎉 ¡SUBISTE AL NIVEL ${newInfo.level}: ${newInfo.title}!`);
  }
  renderHeroProfile();
  saveStateToDB(false);
}

function updateDailyStreak() {
  const today = new Date().toISOString().slice(0, 10);
  if (appState.lastActiveDate !== today) {
    const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    appState.streak = appState.lastActiveDate === yesterday ? (appState.streak || 0) + 1 : 1;
    appState.lastActiveDate = today;
    saveStateToDB(false);
  }
}

/* ==========================================================================
   5. RENDERIZADO DE UI (PERFIL, BIBLIOTECA, LECTOR, ESTUDIAR, ENFOQUE)
   ========================================================================== */
function renderAll() {
  applyTheme(appState.themeId);
  renderHeroProfile();
  renderAvatarsAndThemes();
  renderCodicesLibrary();
  populateCodexSelectors();
  renderSnapshotsList();
}

function applyTheme(themeId) {
  const valid = THEMES.some((t) => t.id === themeId) ? themeId : 'obsidian';
  document.documentElement.setAttribute('data-theme', valid);
}

function renderHeroProfile() {
  const info = getLevelInfo(appState.xp);
  const avatar = AVATARS.find((a) => a.id === appState.avatarId) || AVATARS[0];
  const codices = getUnifiedCodices();

  document.getElementById('hero-avatar').textContent = avatar.emoji;
  document.getElementById('hero-name').textContent = avatar.title;
  document.getElementById('hero-level-badge').textContent = `Nivel ${info.level} / 20`;
  document.getElementById('hero-rank').textContent = info.title;
  document.getElementById('xp-current').textContent = `${appState.xp} XP`;
  document.getElementById('xp-next').textContent = info.isMax ? 'Nivel Máximo' : `Sig: ${info.nextXp} XP`;
  document.getElementById('xp-bar-fill').style.width = `${info.progressPct}%`;

  document.getElementById('top-level').textContent = `Nv. ${info.level}`;
  document.getElementById('top-streak').textContent = `🔥 ${appState.streak}d`;

  const goldCount = codices.filter((c) => c.hasGoldMedal).length;
  const readScrolls = appState.scrolls.filter((s) => s.grade >= 3).length;
  const masteredRunes = appState.decks.reduce(
    (sum, d) => sum + d.cards.filter((c) => c.reps >= 2).length,
    0
  );
  const bossesCount = Object.values(appState.defeatedBosses || {}).reduce((a, b) => a + b, 0);

  document.getElementById('stat-codices-gold').textContent = goldCount;
  document.getElementById('stat-scrolls-read').textContent = readScrolls;
  document.getElementById('stat-runes-mastered').textContent = masteredRunes;
  document.getElementById('stat-bosses-defeated').textContent = bossesCount;
}

function renderAvatarsAndThemes() {
  const avGrid = document.getElementById('avatar-selector');
  avGrid.innerHTML = AVATARS.map(
    (av) => `
    <button class="avatar-option ${av.id === appState.avatarId ? 'selected' : ''}" data-avatar="${av.id}">
      <span class="av-emoji">${av.emoji}</span>
      <span class="av-label">${av.name}</span>
    </button>
  `
  ).join('');

  const thGrid = document.getElementById('theme-selector');
  thGrid.innerHTML = THEMES.map(
    (th) => `
    <button class="theme-option ${th.id === appState.themeId ? 'selected' : ''}" data-theme-id="${th.id}">
      <span class="theme-swatch" style="background:${th.swatch}"></span>
      <span>${th.name}</span>
    </button>
  `
  ).join('');
}

function renderCodicesLibrary() {
  const container = document.getElementById('codices-container');
  const codices = getUnifiedCodices();

  if (!codices.length) {
    container.innerHTML = `
      <div class="card empty-state">
        <p>Tu biblioteca está vacía. Carga archivos <code>.txt</code> de Pergaminos o Runas para crear tu primer Códice.</p>
      </div>`;
    return;
  }

  container.innerHTML = codices
    .map((codex) => {
      const bossWins = appState.defeatedBosses[codex.key] || 0;
      const tiersHtml = ['N1', 'N2', 'N3']
        .map((lvl) => {
          const tierData = codex.tiers[lvl];
          const scrollsHtml = tierData.scrolls
            .map((s) => {
              const gradeTag = s.grade > 0 ? `<span class="badge ${s.grade >= 3 ? 'badge-gold' : 'badge-info'}">Nota ${s.grade}/4</span>` : '';
              return `
              <div class="resource-item">
                <div class="resource-meta">
                  <span>📜</span>
                  <span class="resource-title">${escapeHtml(s.title)}</span>
                  ${gradeTag}
                </div>
                <div class="resource-actions">
                  <button class="btn btn-primary btn-sm" data-open-scroll="${s.id}">Leer</button>
                  <button class="btn btn-secondary btn-sm" data-reassign-type="scroll" data-reassign-id="${s.id}" title="Reasignar Códice/Nivel">🧭</button>
                  <button class="btn btn-ghost btn-sm" data-delete-type="scroll" data-delete-id="${s.id}" title="Eliminar">🗑️</button>
                </div>
              </div>`;
            })
            .join('');

          const decksHtml = tierData.decks
            .map((d) => {
              const dueCount = d.cards.filter((c) => c.due <= Date.now()).length;
              return `
              <div class="resource-item">
                <div class="resource-meta">
                  <span>🔮</span>
                  <span class="resource-title">${escapeHtml(d.title)} (${d.cards.length})</span>
                  ${dueCount > 0 ? `<span class="badge badge-info">${dueCount} hoy</span>` : ''}
                </div>
                <div class="resource-actions">
                  <button class="btn btn-outline btn-sm" data-study-codex="${codex.key}" data-study-level="${lvl}">Runas</button>
                  <button class="btn btn-secondary btn-sm" data-reassign-type="deck" data-reassign-id="${d.id}" title="Reasignar Códice/Nivel">🧭</button>
                  <button class="btn btn-ghost btn-sm" data-delete-type="deck" data-delete-id="${d.id}" title="Eliminar">🗑️</button>
                </div>
              </div>`;
            })
            .join('');

          return `
          <div class="tier-row">
            <div class="tier-header">
              <span class="tier-name">${TIER_LABELS[lvl]}</span>
              <span class="muted-text">${tierData.scrolls.length} perg. · ${tierData.decks.length} mazos</span>
            </div>
            ${scrollsHtml || decksHtml ? scrollsHtml + decksHtml : '<p class="muted-text" style="font-size:0.78rem;">Sin material en este nivel.</p>'}
          </div>`;
        })
        .join('');

      return `
      <div class="codex-card ${codex.hasGoldMedal ? 'gold-mastered' : ''}">
        <div class="codex-header">
          <div>
            <span class="badge badge-info">${codex.key}</span>
            <h3 class="codex-title">Códice: ${escapeHtml(codex.name)}</h3>
          </div>
          ${codex.hasGoldMedal ? '<span class="codex-medal" title="¡Códice Dominado! 3 Pergaminos con nota 3 o 4">🏅</span>' : ''}
        </div>
        ${tiersHtml}
        <div class="codex-footer">
          <span class="muted-text">👹 Jefes derrotados: <strong>${bossWins}</strong></span>
          <button class="btn btn-boss btn-sm" data-boss-codex="${codex.key}" ${codex.totalCards === 0 ? 'disabled' : ''}>
            👹 Mini-Jefe (${codex.totalCards} runas)
          </button>
        </div>
      </div>`;
    })
    .join('');
}

function populateCodexSelectors() {
  const codices = getUnifiedCodices();
  const cascadeCodex = document.getElementById('cascade-codex');
  const focusCodex = document.getElementById('focus-codex-select');

  const optionsHtml =
    `<option value="ALL">🌐 Todos los Códices</option>` +
    codices
      .map(
        (c) =>
          `<option value="${c.key}">${c.hasGoldMedal ? '🏅 ' : ''}${c.key} — ${escapeHtml(c.name)} (${c.totalCards} runas)</option>`
      )
      .join('');

  if (cascadeCodex) cascadeCodex.innerHTML = optionsHtml;
  if (focusCodex) focusCodex.innerHTML = optionsHtml;
}

/* ==========================================================================
   6. LECTOR DE PERGAMINOS + RENDERIZADO MARKDOWN/KATEX + MEDALLA 🏅
   ========================================================================== */
function openScrollReader(scrollId) {
  const scroll = appState.scrolls.find((s) => s.id === scrollId);
  if (!scroll) return;

  readerSession = { scrollId, pageIndex: Math.min(scroll.lastPage || 0, scroll.pages.length - 1) };
  switchTab('tab-reader');
  renderReaderPage();
}

function renderReaderPage() {
  const scroll = appState.scrolls.find((s) => s.id === readerSession.scrollId);
  if (!scroll) {
    document.getElementById('reader-empty').classList.remove('hidden');
    document.getElementById('reader-active').classList.add('hidden');
    return;
  }

  document.getElementById('reader-empty').classList.add('hidden');
  document.getElementById('reader-active').classList.remove('hidden');

  const total = scroll.pages.length;
  const idx = readerSession.pageIndex;
  const page = scroll.pages[idx];

  document.getElementById('reader-codex-tag').textContent = `Cap${scroll.capNum} · ${TIER_LABELS[scroll.level] || scroll.level}`;
  document.getElementById('reader-title').textContent = scroll.title;
  document.getElementById('reader-page-indicator').textContent = `Página ${idx + 1} de ${total}`;
  document.getElementById('reader-progress-fill').style.width = `${Math.round(((idx + 1) / total) * 100)}%`;

  document.getElementById('page-section-title').textContent = page.title;
  const bodyEl = document.getElementById('page-section-body');
  bodyEl.innerHTML = formatParchmentHtml(page.body);
  renderMathSafe(bodyEl);

  document.getElementById('btn-prev-page').disabled = idx === 0;
  document.getElementById('btn-next-page').disabled = idx >= total - 1;

  const ratingBox = document.getElementById('reader-rating-box');
  if (idx === total - 1) {
    ratingBox.classList.remove('hidden');
  } else {
    ratingBox.classList.add('hidden');
  }

  scroll.lastPage = idx;
  saveStateToDB(false);
}

function formatParchmentHtml(rawText) {
  // Proteger bloques $$...$$ y $...$ antes de formatear HTML
  const mathTokens = [];
  let text = escapeHtml(rawText).replace(/\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$/g, (match) => {
    const token = `@@MATH_${mathTokens.length}@@`;
    mathTokens.push(match);
    return token;
  });

  // Subtítulos internos ### -> h3 ámbar sin salto de página
  text = text.replace(/^###\s+(.+)$/gm, '<h3 class="parchment-h3">$1</h3>');
  // Negritas **...**
  text = text.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');

  // Listas con "- " y párrafos
  const lines = text.split('\n');
  let html = '';
  let inList = false;

  lines.forEach((line) => {
    const t = line.trim();
    if (t.startsWith('- ')) {
      if (!inList) {
        html += '<ul>';
        inList = true;
      }
      html += `<li>${t.slice(2)}</li>`;
    } else {
      if (inList) {
        html += '</ul>';
        inList = false;
      }
      if (t.startsWith('<h3')) {
        html += t;
      } else if (t.length > 0) {
        html += `<p>${t}</p>`;
      }
    }
  });
  if (inList) html += '</ul>';

  // Restaurar fórmulas matemáticas
  mathTokens.forEach((orig, i) => {
    html = html.replace(`@@MATH_${i}@@`, orig);
  });

  return html;
}

function gradeCurrentScroll(grade) {
  const scroll = appState.scrolls.find((s) => s.id === readerSession.scrollId);
  if (!scroll) return;

  const prevHadMedal = getUnifiedCodices().find((c) => c.capNum === scroll.capNum)?.hasGoldMedal;
  scroll.grade = grade;
  addXP(grade >= 3 ? 35 : 15, `Pergamino (Nota ${grade}/4)`);

  const nowHasMedal = getUnifiedCodices().find((c) => c.capNum === scroll.capNum)?.hasGoldMedal;
  if (!prevHadMedal && nowHasMedal) {
    showToast(`🏅 ¡MEDALLA DORADA DESBLOQUEADA en Cap${scroll.capNum}!`);
    addXP(100, 'Maestría de Códice 🏅');
  }

  renderCodicesLibrary();
  populateCodexSelectors();
  saveStateToDB(true);
  switchTab('tab-library');
}

/* ==========================================================================
   7. ARENA DE ESTUDIO (SELECTOR EN CASCADA, SRS Y MINI-JEFE POR CÓDICE)
   ========================================================================== */
function startStudySession(overrideCodexKey = null, overrideLevel = null, overrideMode = null) {
  const codexKey = overrideCodexKey || document.getElementById('cascade-codex').value;
  const level = overrideLevel || document.getElementById('cascade-level').value;
  const mode = overrideMode || document.getElementById('cascade-mode').value;
  const isBoss = level === 'BOSS';

  // Filtrar mazos según cascada
  let matchingDecks = appState.decks.filter((d) => {
    const dKey = d.capNum > 0 ? `Cap${d.capNum}` : 'Cap0';
    const matchCodex = codexKey === 'ALL' || dKey === codexKey;
    const matchLevel = isBoss || level === 'ALL' || d.level === level;
    return matchCodex && matchLevel;
  });

  let pool = [];
  matchingDecks.forEach((d) => {
    d.cards.forEach((c) => {
      if (isBoss || mode === 'free' || c.due <= Date.now()) {
        pool.push({ card: c, deck: d });
      }
    });
  });

  if (!pool.length) {
    document.getElementById('study-arena').classList.add('hidden');
    document.getElementById('study-empty').classList.remove('hidden');
    document.getElementById('study-empty-msg').textContent =
      mode === 'srs'
        ? '¡Excelente! No tienes runas pendientes para hoy en esta selección. Prueba "Práctica Libre".'
        : 'No hay runas cargadas en este Códice/Nivel.';
    return;
  }

  // Mezclar tarjetas (en modo Mini-Jefe, limitar a máx 8 preguntas clave)
  pool = shuffleArray(pool);
  if (isBoss) pool = pool.slice(0, 8);

  studySession = {
    active: true,
    isBoss,
    codexKey,
    queue: pool,
    currentIndex: 0,
    bossHp: pool.length * 20,
    bossMaxHp: pool.length * 20,
    playerHp: 3,
    answeredCurrent: false
  };

  document.getElementById('study-empty').classList.add('hidden');
  document.getElementById('study-arena').classList.remove('hidden');
  renderCurrentStudyCard();
}

function renderCurrentStudyCard() {
  const { queue, currentIndex, isBoss, bossHp, bossMaxHp, playerHp, codexKey } = studySession;
  if (currentIndex >= queue.length) {
    finishStudySession(true);
    return;
  }

  const { card, deck } = queue[currentIndex];
  studySession.answeredCurrent = false;

  // HUD
  if (isBoss) {
    document.getElementById('boss-hud').classList.remove('hidden');
    document.getElementById('normal-hud').classList.add('hidden');
    document.getElementById('boss-name').textContent = `👹 Mini-Jefe: ${codexKey === 'ALL' ? 'Guardián Supremo' : codexKey}`;
    document.getElementById('boss-hp-text').textContent = `${bossHp} / ${bossMaxHp} HP`;
    document.getElementById('boss-hp-fill').style.width = `${Math.max(0, Math.round((bossHp / bossMaxHp) * 100))}%`;
    document.getElementById('player-hp-text').textContent = `${'❤️'.repeat(playerHp)}${'🖤'.repeat(Math.max(0, 3 - playerHp))}`;
    document.getElementById('study-queue-count').textContent = `Ronda ${currentIndex + 1}/${queue.length}`;
  } else {
    document.getElementById('boss-hud').classList.add('hidden');
    document.getElementById('normal-hud').classList.remove('hidden');
    document.getElementById('study-deck-badge').textContent = `Cap${deck.capNum} · ${TIER_LABELS[deck.level] || deck.level}`;
    document.getElementById('study-counter').textContent = `${currentIndex + 1} / ${queue.length}`;
  }

  // Pregunta
  const qEl = document.getElementById('card-question');
  qEl.innerHTML = formatInlineText(card.q);
  renderMathSafe(qEl);

  // Opciones MCQ vs Clásica
  const optBox = document.getElementById('card-options');
  const showBtn = document.getElementById('btn-show-answer');
  const ansBox = document.getElementById('card-answer-box');
  const srsBox = document.getElementById('srs-controls');

  ansBox.classList.add('hidden');
  srsBox.classList.add('hidden');

  if (card.options && card.options.length > 0) {
    optBox.classList.remove('hidden');
    showBtn.classList.add('hidden');
    optBox.innerHTML = card.options
      .map((opt, idx) => {
        const letter = opt.trim().charAt(0).toLowerCase();
        return `<button class="mcq-btn" data-opt-letter="${letter}" data-opt-idx="${idx}">${formatInlineText(opt)}</button>`;
      })
      .join('');
    renderMathSafe(optBox);
  } else {
    optBox.classList.add('hidden');
    showBtn.classList.remove('hidden');
  }
}

function handleMcqSelection(selectedLetter, btnEl) {
  if (studySession.answeredCurrent) return;
  studySession.answeredCurrent = true;

  const { card } = studySession.queue[studySession.currentIndex];
  const correctLetter = card.a.trim().charAt(0).toLowerCase();
  const isCorrect = selectedLetter === correctLetter;

  document.querySelectorAll('.mcq-btn').forEach((b) => {
    const l = b.getAttribute('data-opt-letter');
    if (l === correctLetter) b.classList.add('correct');
    else if (b === btnEl && !isCorrect) b.classList.add('wrong');
  });

  revealStudyAnswer();

  if (studySession.isBoss) {
    processBossTurn(isCorrect);
  }
}

function revealStudyAnswer() {
  const { card } = studySession.queue[studySession.currentIndex];
  const ansBox = document.getElementById('card-answer-box');
  const ansEl = document.getElementById('card-answer');
  const expEl = document.getElementById('card-explanation');

  document.getElementById('btn-show-answer').classList.add('hidden');
  ansBox.classList.remove('hidden');

  ansEl.innerHTML = formatInlineText(card.a);
  renderMathSafe(ansEl);

  if (card.e) {
    expEl.classList.remove('hidden');
    expEl.innerHTML = `<strong>Explicación:</strong> ${formatInlineText(card.e)}`;
    renderMathSafe(expEl);
  } else {
    expEl.classList.add('hidden');
  }

  if (!studySession.isBoss) {
    document.getElementById('srs-controls').classList.remove('hidden');
  } else if (!card.options || card.options.length === 0) {
    // En Mini-Jefe con tarjeta clásica, botones Acerté / Fallé
    const srsBox = document.getElementById('srs-controls');
    srsBox.classList.remove('hidden');
    srsBox.innerHTML = `
      <p class="rating-prompt">¿Resististe el ataque del Mini-Jefe?</p>
      <div class="btn-row">
        <button class="btn btn-primary" id="btn-boss-hit">⚔️ ¡Acerté! (-20 HP Jefe)</button>
        <button class="btn btn-boss" id="btn-boss-miss">💥 Fallé (-1 ❤️)</button>
      </div>`;
    document.getElementById('btn-boss-hit').onclick = () => processBossTurn(true);
    document.getElementById('btn-boss-miss').onclick = () => processBossTurn(false);
  }
}

function processBossTurn(isCorrect) {
  setTimeout(() => {
    if (isCorrect) {
      studySession.bossHp = Math.max(0, studySession.bossHp - 20);
      showToast('⚔️ ¡Golpe crítico al Mini-Jefe! -20 HP');
    } else {
      studySession.playerHp -= 1;
      showToast('💥 ¡El Mini-Jefe contraataca! -1 ❤️');
    }

    if (studySession.playerHp <= 0) {
      finishStudySession(false);
      return;
    }
    if (studySession.bossHp <= 0) {
      finishStudySession(true);
      return;
    }
    studySession.currentIndex += 1;
    renderCurrentStudyCard();
  }, 1100);
}

function applySrsGrade(grade) {
  const { card } = studySession.queue[studySession.currentIndex];
  // Algoritmo SM-2 simplificado
  if (grade === 1) {
    card.reps = 0;
    card.interval = 0;
    card.due = Date.now() + 60 * 1000; // 1 min
  } else {
    if (card.reps === 0) card.interval = 1;
    else if (card.reps === 1) card.interval = 3;
    else card.interval = Math.round(card.interval * card.ease);

    if (grade === 2) card.interval = Math.max(1, Math.round(card.interval * 0.8));
    if (grade === 4) card.interval = Math.round(card.interval * 1.3);

    card.ease = Math.max(1.3, card.ease + (0.1 - (4 - grade) * 0.08));
    card.reps += 1;
    card.due = Date.now() + card.interval * 86400000;
  }

  addXP(grade >= 3 ? 10 : 5, 'Runa repasada');
  studySession.currentIndex += 1;
  renderCurrentStudyCard();
}

function finishStudySession(victory) {
  const wasBoss = studySession.isBoss;
  const cKey = studySession.codexKey;

  studySession.active = false;
  document.getElementById('study-arena').classList.add('hidden');
  document.getElementById('study-empty').classList.remove('hidden');

  if (wasBoss) {
    if (victory) {
      appState.defeatedBosses[cKey] = (appState.defeatedBosses[cKey] || 0) + 1;
      addXP(120, `¡Mini-Jefe de ${cKey} derrotado!`);
      document.getElementById('study-empty-msg').textContent = `🏆 ¡Victoria! Has vencido al Mini-Jefe de ${cKey} y ganado +120 XP.`;
    } else {
      document.getElementById('study-empty-msg').textContent = '💀 Has caído ante el Mini-Jefe. Repasa los Pergaminos y vuelve a intentarlo.';
    }
  } else {
    document.getElementById('study-empty-msg').textContent = '✨ ¡Sesión de Runas completada!';
  }

  // Restaurar controles SRS estándar
  document.getElementById('srs-controls').innerHTML = `
    <p class="rating-prompt">Evalúa tu recuerdo:</p>
    <div class="rating-grid">
      <button class="btn-rate r1" data-srs-grade="1">1 · Otra vez</button>
      <button class="btn-rate r2" data-srs-grade="2">2 · Difícil</button>
      <button class="btn-rate r3" data-srs-grade="3">3 · Bien</button>
      <button class="btn-rate r4" data-srs-grade="4">4 · Fácil</button>
    </div>`;

  renderCodicesLibrary();
  saveStateToDB(true);
}

/* ==========================================================================
   8. REASIGNACIÓN DE CÓDICES EXISTENTES
   ========================================================================== */
function openReassignModal(type, id) {
  const item =
    type === 'scroll'
      ? appState.scrolls.find((s) => s.id === id)
      : appState.decks.find((d) => d.id === id);
  if (!item) return;

  reassignTarget = { type, id };
  document.getElementById('reassign-item-title').textContent = item.title;
  document.getElementById('reassign-cap-num').value = item.capNum || 1;
  document.getElementById('reassign-codex-name').value =
    item.codexName === 'General / Sin Asignar' ? '' : item.codexName;
  document.getElementById('reassign-level').value = item.level || 'N1';
  document.getElementById('reassign-modal').classList.remove('hidden');
}

function saveReassignment() {
  const { type, id } = reassignTarget;
  const item =
    type === 'scroll'
      ? appState.scrolls.find((s) => s.id === id)
      : appState.decks.find((d) => d.id === id);
  if (!item) return;

  const capNum = Math.max(1, parseInt(document.getElementById('reassign-cap-num').value, 10) || 1);
  const codexName = document.getElementById('reassign-codex-name').value.trim() || `Capítulo ${capNum}`;
  const level = document.getElementById('reassign-level').value;
  const tag = type === 'scroll' ? `P${level}` : `R${level}`;

  item.capNum = capNum;
  item.codexName = codexName;
  item.level = level;
  item.title = `Cap${capNum}[${tag}] ${codexName}`;

  document.getElementById('reassign-modal').classList.add('hidden');
  showToast(`🧭 Reasignado a Cap${capNum} [${level}]`);
  renderAll();
  saveStateToDB(true);
}

/* ==========================================================================
   9. TEMPORIZADOR POMODORO
   ========================================================================== */
function updateTimerDisplay() {
  const mins = String(Math.floor(timerState.remaining / 60)).padStart(2, '0');
  const secs = String(timerState.remaining % 60).padStart(2, '0');
  document.getElementById('timer-display').textContent = `${mins}:${secs}`;
}

function startTimer() {
  if (timerState.intervalId) return;
  timerState.intervalId = setInterval(() => {
    timerState.remaining -= 1;
    updateTimerDisplay();
    if (timerState.remaining <= 0) {
      clearInterval(timerState.intervalId);
      timerState.intervalId = null;
      addXP(50, 'Ciclo de Enfoque completado');
      timerState.remaining = timerState.totalSeconds;
      updateTimerDisplay();
    }
  }, 1000);
}

function pauseTimer() {
  if (timerState.intervalId) {
    clearInterval(timerState.intervalId);
    timerState.intervalId = null;
  }
}

/* ==========================================================================
   10. UTILIDADES Y EVENTOS
   ========================================================================== */
function switchTab(tabId) {
  document.querySelectorAll('.tab-panel').forEach((p) => p.classList.remove('active'));
  document.querySelectorAll('.nav-item').forEach((b) => b.classList.remove('active'));

  const target = document.getElementById(tabId);
  if (target) target.classList.add('active');
  const navBtn = document.querySelector(`.nav-item[data-tab="${tabId}"]`);
  if (navBtn) navBtn.classList.add('active');
}

function renderMathSafe(el) {
  if (window.renderMathInElement) {
    window.renderMathInElement(el, {
      delimiters: [
        { left: '$$', right: '$$', display: true },
        { left: '$', right: '$', display: false }
      ],
      throwOnError: false
    });
  }
}

function formatInlineText(str) {
  return escapeHtml(str)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\n/g, '<br>');
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function shuffleArray(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function showToast(msg) {
  const container = document.getElementById('toast-container');
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  container.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

function importParsedTxt(rawText) {
  const parsed = parseTxtContent(rawText);
  if (parsed.type === 'scroll') {
    appState.scrolls.push(parsed.item);
    showToast(`📜 Pergamino cargado: ${parsed.item.title}`);
  } else {
    appState.decks.push(parsed.item);
    showToast(`🔮 Mazo cargado: ${parsed.item.title} (${parsed.item.cards.length} runas)`);
  }
}

/* ==========================================================================
   INICIALIZACIÓN Y LISTENERS
   ========================================================================== */
document.addEventListener('DOMContentLoaded', async () => {
  await loadStateFromDB();
  renderAll();

  // Navegación inferior y botones data-goto
  document.body.addEventListener('click', (e) => {
    const navBtn = e.target.closest('[data-tab]');
    if (navBtn) switchTab(navBtn.getAttribute('data-tab'));

    const gotoBtn = e.target.closest('[data-goto]');
    if (gotoBtn) switchTab(gotoBtn.getAttribute('data-goto'));

    // Selección de Avatar
    const avBtn = e.target.closest('[data-avatar]');
    if (avBtn) {
      appState.avatarId = avBtn.getAttribute('data-avatar');
      renderHeroProfile();
      renderAvatarsAndThemes();
      saveStateToDB(false);
    }

    // Selección de Tema
    const thBtn = e.target.closest('[data-theme-id]');
    if (thBtn) {
      appState.themeId = thBtn.getAttribute('data-theme-id');
      applyTheme(appState.themeId);
      renderAvatarsAndThemes();
      saveStateToDB(false);
    }

    // Abrir Pergamino
    const openScrollBtn = e.target.closest('[data-open-scroll]');
    if (openScrollBtn) openScrollReader(openScrollBtn.getAttribute('data-open-scroll'));

    // Reasignar Códice/Nivel
    const reassignBtn = e.target.closest('[data-reassign-id]');
    if (reassignBtn) {
      openReassignModal(
        reassignBtn.getAttribute('data-reassign-type'),
        reassignBtn.getAttribute('data-reassign-id')
      );
    }

    // Eliminar item
    const delBtn = e.target.closest('[data-delete-id]');
    if (delBtn) {
      const type = delBtn.getAttribute('data-delete-type');
      const id = delBtn.getAttribute('data-delete-id');
      if (confirm('¿Eliminar este elemento de la biblioteca?')) {
        if (type === 'scroll') appState.scrolls = appState.scrolls.filter((s) => s.id !== id);
        else appState.decks = appState.decks.filter((d) => d.id !== id);
        renderAll();
        saveStateToDB(true);
      }
    }

    // Estudiar Runas desde Códice
    const studyBtn = e.target.closest('[data-study-codex]');
    if (studyBtn) {
      const cKey = studyBtn.getAttribute('data-study-codex');
      const lvl = studyBtn.getAttribute('data-study-level');
      document.getElementById('cascade-codex').value = cKey;
      document.getElementById('cascade-level').value = lvl;
      switchTab('tab-study');
      startStudySession(cKey, lvl, 'free');
    }

    // Mini-Jefe por Códice
    const bossBtn = e.target.closest('[data-boss-codex]');
    if (bossBtn) {
      const cKey = bossBtn.getAttribute('data-boss-codex');
      document.getElementById('cascade-codex').value = cKey;
      document.getElementById('cascade-level').value = 'BOSS';
      switchTab('tab-study');
      startStudySession(cKey, 'BOSS', 'free');
    }

    // Nota de lectura de Pergamino
    const scrollGradeBtn = e.target.closest('[data-scroll-grade]');
    if (scrollGradeBtn) {
      gradeCurrentScroll(parseInt(scrollGradeBtn.getAttribute('data-scroll-grade'), 10));
    }

    // Opción MCQ
    const mcqBtn = e.target.closest('.mcq-btn');
    if (mcqBtn) {
      handleMcqSelection(mcqBtn.getAttribute('data-opt-letter'), mcqBtn);
    }

    // Calificación SRS
    const srsBtn = e.target.closest('[data-srs-grade]');
    if (srsBtn) {
      applySrsGrade(parseInt(srsBtn.getAttribute('data-srs-grade'), 10));
    }
  });

  // Lector navegación
  document.getElementById('btn-prev-page').onclick = () => {
    if (readerSession.pageIndex > 0) {
      readerSession.pageIndex -= 1;
      renderReaderPage();
    }
  };
  document.getElementById('btn-next-page').onclick = () => {
    const scroll = appState.scrolls.find((s) => s.id === readerSession.scrollId);
    if (scroll && readerSession.pageIndex < scroll.pages.length - 1) {
      readerSession.pageIndex += 1;
      renderReaderPage();
    }
  };
  document.getElementById('btn-reader-back').onclick = () => switchTab('tab-library');

  // Importación múltiple de .txt
  document.getElementById('input-import-txt').addEventListener('change', async (e) => {
    const files = Array.from(e.target.files || []);
    for (const file of files) {
      const content = await file.text();
      importParsedTxt(content);
    }
    e.target.value = '';
    renderAll();
    saveStateToDB(true);
  });

  // Panel Pegar texto
  document.getElementById('btn-open-paste').onclick = () =>
    document.getElementById('paste-panel').classList.remove('hidden');
  document.getElementById('btn-close-paste').onclick = () =>
    document.getElementById('paste-panel').classList.add('hidden');
  document.getElementById('btn-process-paste').onclick = () => {
    const raw = document.getElementById('paste-textarea').value.trim();
    if (!raw) return;
    importParsedTxt(raw);
    document.getElementById('paste-textarea').value = '';
    document.getElementById('paste-panel').classList.add('hidden');
    renderAll();
    saveStateToDB(true);
  };

  // Modal Reasignación
  document.getElementById('btn-save-reassign').onclick = saveReassignment;
  document.getElementById('btn-cancel-reassign').onclick = () =>
    document.getElementById('reassign-modal').classList.add('hidden');

  // Arena de estudio
  document.getElementById('btn-start-study').onclick = () => startStudySession();
  document.getElementById('btn-show-answer').onclick = revealStudyAnswer;

  // Exportar / Importar JSON
  document.getElementById('btn-export-json').onclick = () => {
    const blob = new Blob([JSON.stringify(appState, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `StudyRPG_v5_backup_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  document.getElementById('input-import-json').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      appState = migrateLegacyState(parsed);
      renderAll();
      await saveStateToDB(true);
      showToast('✅ Respaldo JSON restaurado correctamente');
    } catch {
      showToast('❌ Archivo JSON inválido');
    }
    e.target.value = '';
  });

  // Restaurar Snapshot IndexedDB
  document.getElementById('btn-restore-snapshot').onclick = async () => {
    const snapId = Number(document.getElementById('select-snapshot').value);
    if (!snapId) return;
    const db = await openDB();
    const tx = db.transaction('snapshots', 'readonly');
    const snap = await new Promise((res) => {
      const r = tx.objectStore('snapshots').get(snapId);
      r.onsuccess = () => res(r.result);
      r.onerror = () => res(null);
    });
    if (snap && snap.data) {
      appState = migrateLegacyState(snap.data);
      renderAll();
      await saveStateToDB(false);
      showToast('🕰️ Snapshot restaurado');
    }
  };

  // Controles Pomodoro
  document.querySelectorAll('.preset-btn').forEach((btn) => {
    btn.onclick = () => {
      pauseTimer();
      document.querySelectorAll('.preset-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      const mins = parseInt(btn.getAttribute('data-mins'), 10);
      timerState.totalSeconds = mins * 60;
      timerState.remaining = mins * 60;
      updateTimerDisplay();
    };
  });
  document.getElementById('btn-timer-start').onclick = startTimer;
  document.getElementById('btn-timer-pause').onclick = pauseTimer;
  document.getElementById('btn-timer-reset').onclick = () => {
    pauseTimer();
    timerState.remaining = timerState.totalSeconds;
    updateTimerDisplay();
  };

  // Registro de Service Worker
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('SW error:', err));
  }
});