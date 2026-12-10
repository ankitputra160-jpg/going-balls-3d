// saveState.js — Persistent localStorage state for levels, coins, and skins
const STORAGE_KEY = 'going_balls_3d_save_v1';

export const BALL_SKINS = [
  { id: 'skin1', name: 'Classic Orbit', path: './assets/01_ball_skins/skin1.jpg' },
  { id: 'skin2', name: 'Emerald Swirl', path: './assets/01_ball_skins/skin2.png' },
  { id: 'skin3', name: 'Neon Core', path: './assets/01_ball_skins/skin3.png' },
  { id: 'skin4', name: 'Magma Striker', path: './assets/01_ball_skins/skin4.jpg' },
  { id: 'skin5', name: 'Royal Marble', path: './assets/01_ball_skins/skin5.jpg' },
  { id: 'skin6', name: 'Cyber Prism', path: './assets/01_ball_skins/skin6.jpg' },
  { id: 'skin7', name: 'Solar Flare', path: './assets/01_ball_skins/skin7.jpg' },
  { id: 'skin8', name: 'Galaxy Drift', path: './assets/01_ball_skins/skin8.jpg' },
];

const DEFAULT_STATE = {
  unlockedLevel: 1,
  currentLevel: 1,
  totalCoins: 0,
  selectedSkin: 'skin1',
  mode: 'levels', // 'levels' | 'infinite'
  bestInfiniteDistance: 0,
  muted: false,
};

export function loadSaveState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_STATE };
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_STATE,
      ...parsed,
      unlockedLevel: Math.max(1, Math.min(30, Number(parsed.unlockedLevel) || 1)),
      currentLevel: Math.max(1, Math.min(30, Number(parsed.currentLevel) || 1)),
      totalCoins: Math.max(0, Number(parsed.totalCoins) || 0),
      bestInfiniteDistance: Math.max(0, Number(parsed.bestInfiniteDistance) || 0),
      selectedSkin: BALL_SKINS.some((s) => s.id === parsed.selectedSkin)
        ? parsed.selectedSkin
        : 'skin1',
      mode: parsed.mode === 'infinite' ? 'infinite' : 'levels',
      muted: Boolean(parsed.muted),
    };
  } catch {
    return { ...DEFAULT_STATE };
  }
}

export function persistSaveState(state) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors in restricted webviews
  }
}
