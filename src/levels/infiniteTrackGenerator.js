// infiniteTrackGenerator.js — Endless Procedural Track Chunk Manager (No Fixed Track)
import { BIOMES } from '../game/biomes.js';

export const CHUNK_TYPES = [
  'straight_coins',
  'narrow_striped_bridge',
  'purple_box_wall',
  'ramp_gap_jump',
  's_curve_rails',
  'spiral_drop_tube',
  'moving_pendulum_bridge',
  'speed_boost_runway',
  'rival_balls_lane',
];

export class InfiniteTrackManager {
  constructor(spawnChunkFn, disposeChunkFn) {
    this.spawnChunkFn = spawnChunkFn;
    this.disposeChunkFn = disposeChunkFn;
    this.activeChunks = [];
    this.cursorZ = 0;
    this.cursorY = 0;
    this.cursorX = 0;
    this.chunkIndex = 0;
    this.biomeIndex = 0;
    this.nextPortalChunk = 4;
    this.lastType = 'straight_coins';
  }

  reset() {
    this.activeChunks.forEach((c) => this.disposeChunkFn(c));
    this.activeChunks = [];
    this.cursorZ = 0;
    this.cursorY = 0;
    this.cursorX = 0;
    this.chunkIndex = 0;
    this.biomeIndex = 0;
    this.nextPortalChunk = 4;
    this.lastType = 'straight_coins';
    // Pre-spawn 6 chunks ahead
    for (let i = 0; i < 6; i++) this.spawnNext();
  }

  update(ballZ) {
    // Keep track continuously spawned 190m ahead of the ball
    while (this.cursorZ < ballZ + 190) {
      this.spawnNext();
    }
    // Dispose chunks far behind the ball so FPS & memory stay flat forever
    while (this.activeChunks.length > 0 && this.activeChunks[0].endZ < ballZ - 45) {
      const old = this.activeChunks.shift();
      this.disposeChunkFn(old);
    }
  }

  spawnNext() {
    // Trigger biome portal every 4–5 chunks
    const isPortalChunk = this.chunkIndex > 0 && this.chunkIndex === this.nextPortalChunk;
    if (isPortalChunk) {
      this.biomeIndex = (this.biomeIndex + 1) % BIOMES.length;
      this.nextPortalChunk = this.chunkIndex + (Math.random() < 0.5 ? 4 : 5);
    }

    const difficulty = Math.min(1.0, this.chunkIndex / 40);
    let type = 'straight_coins';
    if (this.chunkIndex > 0) {
      const candidates = CHUNK_TYPES.filter((t) => t !== this.lastType);
      type = candidates[Math.floor(Math.random() * candidates.length)];
    }
    this.lastType = type;

    const chunk = this.spawnChunkFn({
      index: this.chunkIndex,
      type,
      biome: BIOMES[this.biomeIndex],
      hasPortal: isPortalChunk,
      hasCheckpoint: this.chunkIndex > 0 && this.chunkIndex % 2 === 0,
      difficulty,
      startX: this.cursorX,
      startY: this.cursorY,
      startZ: this.cursorZ,
      variantSeed: this.chunkIndex,
    });

    this.cursorX = chunk.endX;
    this.cursorY = chunk.endY;
    this.cursorZ = chunk.endZ;
    this.activeChunks.push(chunk);
    this.chunkIndex++;
  }
}
