// levelDefinitions.js — 30 Handcrafted Progressive Levels (Levels 1 to 30)
import { getBiomeById } from '../game/biomes.js';

const LEVEL_CATALOG = [
  { name: 'Skyboard Warmup', biome: 'sky_city', difficulty: 0.08, segments: ['straight_coins', 'straight_coins', 'purple_box_wall', 'straight_coins'] },
  { name: 'Yellow Stripe Crossing', biome: 'sky_city', difficulty: 0.12, segments: ['straight_coins', 'narrow_striped_bridge', 'purple_box_wall', 'straight_coins'] },
  { name: 'Cloud Jumpers', biome: 'sky_city', difficulty: 0.16, segments: ['straight_coins', 'ramp_gap_jump', 'straight_coins', 'purple_box_wall'] },
  { name: 'Valley Gateway', biome: 'sky_city', portalTo: 'green_valley', difficulty: 0.2, segments: ['straight_coins', 's_curve_rails', 'narrow_striped_bridge', 'speed_boost_runway'] },
  { name: 'Emerald Canyon', biome: 'green_valley', difficulty: 0.24, segments: ['straight_coins', 'speed_boost_runway', 'ramp_gap_jump', 'purple_box_wall'] },
  { name: 'Hammer Mill', biome: 'green_valley', difficulty: 0.28, segments: ['straight_coins', 'moving_pendulum_bridge', 'narrow_striped_bridge', 'straight_coins'] },
  { name: 'Spiral Timber', biome: 'green_valley', difficulty: 0.32, segments: ['straight_coins', 'spiral_drop_tube', 'purple_box_wall', 'ramp_gap_jump'] },
  { name: 'Rival Rollers', biome: 'green_valley', difficulty: 0.36, segments: ['straight_coins', 'rival_balls_lane', 's_curve_rails', 'speed_boost_runway'] },
  { name: 'Neon Portal Run', biome: 'green_valley', portalTo: 'purple_neon', difficulty: 0.4, segments: ['straight_coins', 'narrow_striped_bridge', 'moving_pendulum_bridge', 'ramp_gap_jump', 'purple_box_wall'] },
  { name: 'Synthwave Chute', biome: 'purple_neon', difficulty: 0.44, segments: ['straight_coins', 'speed_boost_runway', 'spiral_drop_tube', 'rival_balls_lane', 'narrow_striped_bridge'] },

  { name: 'Laser Planks', biome: 'purple_neon', difficulty: 0.48, segments: ['straight_coins', 'narrow_striped_bridge', 'purple_box_wall', 'moving_pendulum_bridge', 'ramp_gap_jump'] },
  { name: 'Star Smash Blitz', biome: 'purple_neon', difficulty: 0.52, segments: ['straight_coins', 'purple_box_wall', 'speed_boost_runway', 'purple_box_wall', 's_curve_rails'] },
  { name: 'Cyber Pendulums', biome: 'purple_neon', difficulty: 0.55, segments: ['straight_coins', 'moving_pendulum_bridge', 'ramp_gap_jump', 'rival_balls_lane', 'narrow_striped_bridge'] },
  { name: 'Voxel Horizon', biome: 'purple_neon', portalTo: 'voxel_hills', difficulty: 0.58, segments: ['straight_coins', 's_curve_rails', 'spiral_drop_tube', 'speed_boost_runway', 'purple_box_wall'] },
  { name: 'Blocky Cliffs', biome: 'voxel_hills', difficulty: 0.62, segments: ['straight_coins', 'narrow_striped_bridge', 'ramp_gap_jump', 'moving_pendulum_bridge', 'rival_balls_lane'] },
  { name: 'Turbo Sawmills', biome: 'voxel_hills', difficulty: 0.65, segments: ['straight_coins', 'speed_boost_runway', 'moving_pendulum_bridge', 'narrow_striped_bridge', 'spiral_drop_tube'] },
  { name: 'Dual Gap Leap', biome: 'voxel_hills', difficulty: 0.68, segments: ['straight_coins', 'ramp_gap_jump', 'purple_box_wall', 'ramp_gap_jump', 's_curve_rails'] },
  { name: 'Rolling Stampede', biome: 'voxel_hills', difficulty: 0.72, segments: ['straight_coins', 'rival_balls_lane', 'narrow_striped_bridge', 'rival_balls_lane', 'speed_boost_runway'] },
  { name: 'Lunar Ascent', biome: 'voxel_hills', portalTo: 'lunar_crater', difficulty: 0.75, segments: ['straight_coins', 'spiral_drop_tube', 'moving_pendulum_bridge', 'ramp_gap_jump', 'narrow_striped_bridge'] },
  { name: 'Crater Drift', biome: 'lunar_crater', difficulty: 0.78, segments: ['straight_coins', 's_curve_rails', 'purple_box_wall', 'moving_pendulum_bridge', 'speed_boost_runway', 'ramp_gap_jump'] },

  { name: 'Zero-G Bridges', biome: 'lunar_crater', difficulty: 0.81, segments: ['straight_coins', 'narrow_striped_bridge', 'rival_balls_lane', 'narrow_striped_bridge', 'spiral_drop_tube'] },
  { name: 'Meteor Gauntlet', biome: 'lunar_crater', difficulty: 0.84, segments: ['straight_coins', 'moving_pendulum_bridge', 'purple_box_wall', 'rival_balls_lane', 'ramp_gap_jump'] },
  { name: 'Orbital Chute', biome: 'lunar_crater', portalTo: 'sky_city', difficulty: 0.86, segments: ['straight_coins', 'spiral_drop_tube', 'speed_boost_runway', 's_curve_rails', 'moving_pendulum_bridge'] },
  { name: 'Cloudtop Sprint', biome: 'sky_city', difficulty: 0.88, segments: ['straight_coins', 'ramp_gap_jump', 'narrow_striped_bridge', 'purple_box_wall', 'rival_balls_lane', 'speed_boost_runway'] },
  { name: 'Emerald Tempest', biome: 'green_valley', portalTo: 'purple_neon', difficulty: 0.9, segments: ['straight_coins', 's_curve_rails', 'moving_pendulum_bridge', 'narrow_striped_bridge', 'ramp_gap_jump', 'spiral_drop_tube'] },
  { name: 'Neon Rush Hour', biome: 'purple_neon', difficulty: 0.92, segments: ['straight_coins', 'speed_boost_runway', 'rival_balls_lane', 'purple_box_wall', 'moving_pendulum_bridge', 'narrow_striped_bridge'] },
  { name: 'Voxel Colossus', biome: 'voxel_hills', portalTo: 'lunar_crater', difficulty: 0.94, segments: ['straight_coins', 'spiral_drop_tube', 'narrow_striped_bridge', 'ramp_gap_jump', 'moving_pendulum_bridge', 'rival_balls_lane'] },
  { name: 'Lunar Labyrinth', biome: 'lunar_crater', difficulty: 0.96, segments: ['straight_coins', 's_curve_rails', 'narrow_striped_bridge', 'moving_pendulum_bridge', 'purple_box_wall', 'ramp_gap_jump'] },
  { name: 'Starlight Overdrive', biome: 'purple_neon', portalTo: 'lunar_crater', difficulty: 0.98, segments: ['straight_coins', 'speed_boost_runway', 'spiral_drop_tube', 'rival_balls_lane', 'moving_pendulum_bridge', 'narrow_striped_bridge'] },
  { name: 'Grand Sky Finale', biome: 'sky_city', portalTo: 'purple_neon', difficulty: 1.0, segments: ['straight_coins', 'narrow_striped_bridge', 'purple_box_wall', 'ramp_gap_jump', 'moving_pendulum_bridge', 'spiral_drop_tube', 'rival_balls_lane', 'speed_boost_runway'] },
];

export function getLevelDefinition(levelNumber) {
  const idx = Math.max(0, Math.min(29, (Number(levelNumber) || 1) - 1));
  const def = LEVEL_CATALOG[idx];
  const baseBiome = getBiomeById(def.biome);
  const portalBiome = def.portalTo ? getBiomeById(def.portalTo) : null;

  return {
    level: idx + 1,
    name: def.name,
    difficulty: def.difficulty,
    startBiome: baseBiome,
    portalBiome,
    segments: def.segments,
  };
}

export function getAllLevelSummaries() {
  return LEVEL_CATALOG.map((d, i) => ({
    level: i + 1,
    name: d.name,
    biome: getBiomeById(d.biome).name,
  }));
}
