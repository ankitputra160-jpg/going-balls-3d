// main.js — Application Entrypoint, Dual-Layout Sync, Input, Audio & State Loop
import './ui/dualLayoutUI.css';
import { GameAudioEngine } from './audio/audioEngine.js';
import { SmartAutoPilot } from './game/autoPilotController.js';
import { GameWorld } from './game/gameWorld.js';
import { syncDualLayout } from './ui/dualLayoutUI.js';
import { InputController } from './ui/joystick.js';
import { BALL_SKINS, loadSaveState, persistSaveState } from './storage/saveState.js';
import { getAllLevelSummaries } from './levels/levelDefinitions.js';

const saveState = loadSaveState();

const audioEngine = new GameAudioEngine('./assets/06_custom_sfx_wav/');
audioEngine.setMuted(saveState.muted);
audioEngine.init();

const autoPilot = new SmartAutoPilot();

// DOM elements
const container = document.getElementById('game-container');
const hudModeLabel = document.getElementById('hud-mode-label');
const hudCoins = document.getElementById('hud-coins');
const hudSpeedDist = document.getElementById('hud-speed-dist');
const autopilotBtn = document.getElementById('autopilot-btn');
const uiToggleBtn = document.getElementById('ui-toggle-btn');
const muteBtn = document.getElementById('mute-btn');
const menuOpenBtn = document.getElementById('menu-open-btn');
const menuCloseBtn = document.getElementById('menu-close-btn');
const menuModal = document.getElementById('menu-modal');
const playLevelsBtn = document.getElementById('play-levels-btn');
const playInfiniteBtn = document.getElementById('play-infinite-btn');
const levelsGrid = document.getElementById('levels-grid');
const skinsGrid = document.getElementById('skins-grid');

const retryModal = document.getElementById('retry-modal');
const retryBtn = document.getElementById('retry-btn');
const retryMenuBtn = document.getElementById('retry-menu-btn');

const winModal = document.getElementById('win-modal');
const winTitle = document.getElementById('win-title');
const winSubtitle = document.getElementById('win-subtitle');
const nextLevelBtn = document.getElementById('next-level-btn');
const replayLevelBtn = document.getElementById('replay-level-btn');

let uiHidden = false;
let autoAdvanceTimer = null;

function updateHudCoins() {
  hudCoins.textContent = String(saveState.totalCoins);
}

function updateMuteUI() {
  muteBtn.textContent = saveState.muted ? '🔇' : '🔊';
}

function updateAutoPilotUI() {
  const on = autoPilot.enabled;
  document.body.classList.toggle('autopilot-active', on);
  autopilotBtn.classList.toggle('active', on);
  autopilotBtn.textContent = on ? '🤖 Auto: ON' : '🤖 Auto: OFF';
}

function hideModals() {
  menuModal.classList.add('hidden');
  retryModal.classList.add('hidden');
  winModal.classList.add('hidden');
}

const gameWorld = new GameWorld({
  container,
  audioEngine,
  autoPilot,
  onStateEvent: (ev) => {
    switch (ev.type) {
      case 'coin':
        saveState.totalCoins += ev.delta;
        persistSaveState(saveState);
        updateHudCoins();
        break;

      case 'distance':
        hudSpeedDist.textContent = `${ev.distance}m · ${ev.speed} km/h`;
        if (gameWorld.mode === 'infinite' && ev.distance > saveState.bestInfiniteDistance) {
          saveState.bestInfiniteDistance = ev.distance;
          persistSaveState(saveState);
        }
        break;

      case 'level_started':
        hudModeLabel.textContent = `LVL ${ev.level} · ${ev.name}`;
        break;

      case 'infinite_started':
        hudModeLabel.textContent = `∞ INFINITE · ${ev.biome.name}`;
        break;

      case 'biome':
        if (gameWorld.mode === 'infinite') {
          hudModeLabel.textContent = `∞ INFINITE · ${ev.biome.name}`;
        }
        break;

      case 'manual_game_over':
        if (!autoPilot.enabled) {
          retryModal.classList.remove('hidden');
        }
        break;

      case 'level_complete': {
        const nextLvl = Math.min(30, ev.level + 1);
        if (nextLvl > saveState.unlockedLevel) {
          saveState.unlockedLevel = nextLvl;
        }
        persistSaveState(saveState);
        renderLevelsGrid();

        if (autoPilot.enabled) {
          // Zero-popup seamless advance during Auto-Pilot
          if (autoAdvanceTimer) clearTimeout(autoAdvanceTimer);
          autoAdvanceTimer = setTimeout(() => {
            autoAdvanceTimer = null;
            const target = ev.level >= 30 ? 1 : ev.level + 1;
            startCampaignLevel(target);
          }, 1100);
        } else {
          winTitle.textContent = ev.level >= 30 ? 'All 30 Levels Cleared!' : `Level ${ev.level} Clear!`;
          winSubtitle.textContent = `+${ev.runCoins} Coins Collected`;
          nextLevelBtn.textContent = ev.level >= 30 ? 'Play Infinite ∞' : `Level ${ev.level + 1} →`;
          winModal.classList.remove('hidden');
        }
        break;
      }
    }
  },
});

gameWorld.setSkin(saveState.selectedSkin);

function startCampaignLevel(levelNum) {
  if (autoAdvanceTimer) {
    clearTimeout(autoAdvanceTimer);
    autoAdvanceTimer = null;
  }
  hideModals();
  saveState.mode = 'levels';
  saveState.currentLevel = levelNum;
  persistSaveState(saveState);
  gameWorld.startLevel(levelNum);
  renderLevelsGrid();
}

function startInfinite() {
  if (autoAdvanceTimer) {
    clearTimeout(autoAdvanceTimer);
    autoAdvanceTimer = null;
  }
  hideModals();
  saveState.mode = 'infinite';
  persistSaveState(saveState);
  gameWorld.startInfiniteMode();
}

function renderLevelsGrid() {
  const summaries = getAllLevelSummaries();
  levelsGrid.innerHTML = '';
  for (const item of summaries) {
    const btn = document.createElement('button');
    const unlocked = item.level <= saveState.unlockedLevel;
    const isActive = saveState.mode === 'levels' && saveState.currentLevel === item.level;
    btn.className = `level-cell${unlocked ? '' : ' locked'}${isActive ? ' active' : ''}`;
    btn.textContent = String(item.level);
    btn.title = `Level ${item.level}: ${item.name} (${item.biome})`;
    if (unlocked) {
      btn.addEventListener('click', () => startCampaignLevel(item.level));
    }
    levelsGrid.appendChild(btn);
  }
}

function renderSkinsGrid() {
  skinsGrid.innerHTML = '';
  for (const skin of BALL_SKINS) {
    const btn = document.createElement('button');
    btn.className = `skin-cell${saveState.selectedSkin === skin.id ? ' active' : ''}`;
    const img = document.createElement('img');
    img.src = skin.path;
    img.alt = skin.name;
    img.className = 'skin-thumb';
    const label = document.createElement('span');
    label.textContent = skin.name;
    btn.appendChild(img);
    btn.appendChild(label);
    btn.addEventListener('click', () => {
      saveState.selectedSkin = skin.id;
      persistSaveState(saveState);
      gameWorld.setSkin(skin.id);
      renderSkinsGrid();
    });
    skinsGrid.appendChild(btn);
  }
}

// Unlock Web Audio on first user interaction anywhere
const unlockAudio = () => {
  audioEngine.unlockAndStartLoops();
};
window.addEventListener('pointerdown', unlockAudio, { passive: true });
window.addEventListener('keydown', unlockAudio, { passive: true });

// Dual-Layout Resize / Orientation sync
const handleResize = () => syncDualLayout(gameWorld);
window.addEventListener('resize', handleResize);
window.addEventListener('orientationchange', handleResize);
handleResize();

// Virtual Joystick + Keyboard
new InputController(
  document.getElementById('joystick-zone'),
  document.getElementById('joystick-knob'),
  (x, y) => gameWorld.setManualInput(x, y)
);

// HUD Buttons
autopilotBtn.addEventListener('click', () => {
  audioEngine.unlockAndStartLoops();
  autoPilot.setEnabled(!autoPilot.enabled);
  updateAutoPilotUI();
  // Ensure retry/win modal doesn't linger if user turns Auto-Pilot on
  if (autoPilot.enabled) {
    retryModal.classList.add('hidden');
    if (gameWorld.isFallen) {
      gameWorld.silentRespawnAtCheckpoint();
    }
  }
});

uiToggleBtn.addEventListener('click', () => {
  uiHidden = !uiHidden;
  document.body.classList.toggle('ui-hidden', uiHidden);
  uiToggleBtn.style.opacity = uiHidden ? '0.35' : '0.72';
});

muteBtn.addEventListener('click', () => {
  audioEngine.unlockAndStartLoops();
  saveState.muted = !saveState.muted;
  audioEngine.setMuted(saveState.muted);
  persistSaveState(saveState);
  updateMuteUI();
});

menuOpenBtn.addEventListener('click', () => {
  renderLevelsGrid();
  renderSkinsGrid();
  gameWorld.setPaused(true);
  menuModal.classList.remove('hidden');
});

menuCloseBtn.addEventListener('click', () => {
  menuModal.classList.add('hidden');
  gameWorld.setPaused(false);
});

playLevelsBtn.addEventListener('click', () => startCampaignLevel(saveState.currentLevel));
playInfiniteBtn.addEventListener('click', () => startInfinite());

retryBtn.addEventListener('click', () => {
  retryModal.classList.add('hidden');
  if (gameWorld.mode === 'infinite') {
    gameWorld.startInfiniteMode();
  } else {
    gameWorld.startLevel(saveState.currentLevel);
  }
});

retryMenuBtn.addEventListener('click', () => {
  retryModal.classList.add('hidden');
  renderLevelsGrid();
  renderSkinsGrid();
  gameWorld.setPaused(true);
  menuModal.classList.remove('hidden');
});

nextLevelBtn.addEventListener('click', () => {
  if (gameWorld.currentLevel >= 30) {
    startInfinite();
  } else {
    startCampaignLevel(gameWorld.currentLevel + 1);
  }
});

replayLevelBtn.addEventListener('click', () => {
  startCampaignLevel(gameWorld.currentLevel);
});

// Initialize UI & Start Game
updateHudCoins();
updateMuteUI();
updateAutoPilotUI();
renderLevelsGrid();
renderSkinsGrid();

if (saveState.mode === 'infinite') {
  gameWorld.startInfiniteMode();
} else {
  gameWorld.startLevel(saveState.currentLevel);
}

// Main 60fps loop
let lastTime = performance.now();
function animate(now) {
  requestAnimationFrame(animate);
  const dt = (now - lastTime) / 1000;
  lastTime = now;
  gameWorld.update(dt);
}
requestAnimationFrame(animate);

// Expose read-only/diagnostic handle for runtime verification
window.__GOING_BALLS_APP__ = {
  gameWorld,
  audioEngine,
  autoPilot,
  saveState,
  syncLayout: () => syncDualLayout(gameWorld),
};
