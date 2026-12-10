// assets.js — Shared texture, procedural decal, and material cache
import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { BALL_SKINS } from '../storage/saveState.js';

export class AssetLibrary {
  constructor() {
    this.loader = new THREE.TextureLoader();
    this.textures = new Map();
    this.materials = new Map();
    this.propTemplates = new Map();
    this.maxAnisotropy = 8;
    this.preloadProps();
  }

  setMaxAnisotropy(aniso) {
    this.maxAnisotropy = Math.max(4, Number(aniso) || 8);
    for (const tex of this.textures.values()) {
      tex.anisotropy = this.maxAnisotropy;
      tex.needsUpdate = true;
    }
  }

  loadTexture(path, { repeatX = 1, repeatY = 1, srgb = true } = {}) {
    const key = `${path}|${repeatX}|${repeatY}|${srgb}`;
    if (this.textures.has(key)) return this.textures.get(key);

    const tex = this.loader.load(encodeURI(path));
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = this.maxAnisotropy;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = true;
    if (srgb) {
      tex.colorSpace = THREE.SRGBColorSpace;
    }
    this.textures.set(key, tex);
    return tex;
  }

  getSkinTexture(skinId) {
    const entry = BALL_SKINS.find((s) => s.id === skinId) || BALL_SKINS[0];
    return this.loadTexture(entry.path, { repeatX: 1, repeatY: 1, srgb: true });
  }

  getPurpleStarBoxTexture() {
    const key = '__purple_star_box__';
    if (this.textures.has(key)) return this.textures.get(key);

    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');

    const grad = ctx.createLinearGradient(0, 0, 256, 256);
    grad.addColorStop(0, '#9333ea');
    grad.addColorStop(1, '#581c87');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);

    ctx.strokeStyle = '#e9d5ff';
    ctx.lineWidth = 14;
    ctx.strokeRect(10, 10, 236, 236);

    // Draw 5-point star in center
    ctx.save();
    ctx.translate(128, 128);
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? 64 : 28;
      const a = (i * Math.PI) / 5 - Math.PI / 2;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = '#fde047';
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.restore();

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.maxAnisotropy;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    this.textures.set(key, tex);
    return tex;
  }

  getSpeedPadTexture() {
    const key = '__speed_pad__';
    if (this.textures.has(key)) return this.textures.get(key);

    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, 256, 256);

    // Neon chevrons pointing forward (+Z in local UV orientation)
    for (let y = 24; y < 256; y += 64) {
      ctx.beginPath();
      ctx.moveTo(32, y + 38);
      ctx.lineTo(128, y);
      ctx.lineTo(224, y + 38);
      ctx.lineTo(200, y + 54);
      ctx.lineTo(128, y + 24);
      ctx.lineTo(56, y + 54);
      ctx.closePath();
      ctx.fillStyle = y % 128 === 24 ? '#22d3ee' : '#38bdf8';
      ctx.fill();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(1, 2);
    tex.anisotropy = this.maxAnisotropy;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    this.textures.set(key, tex);
    return tex;
  }

  getCheckerFinishTexture() {
    const key = '__finish_checker__';
    if (this.textures.has(key)) return this.textures.get(key);

    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    const size = 32;
    for (let y = 0; y < 256; y += size) {
      for (let x = 0; x < 256; x += size) {
        const dark = ((x + y) / size) % 2 === 0;
        ctx.fillStyle = dark ? '#111827' : '#f8fafc';
        ctx.fillRect(x, y, size, size);
      }
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(2, 2);
    tex.anisotropy = this.maxAnisotropy;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    this.textures.set(key, tex);
    return tex;
  }

  getWoodMaterial(length = 12, variant = 'walnut') {
    const texPath =
      variant === 'plywood'
        ? './assets/03_pbr_textures_png/Wood/Plywood_Albedo.png'
        : variant === 'plank'
          ? './assets/02_track_and_sky_textures/wood.png'
          : './assets/02_track_and_sky_textures/walnut-wood-texture-2.jpg';
    const repY = 1;
    const key = `wood|${variant}|unit`;
    if (this.materials.has(key)) return this.materials.get(key);

    const map = this.loadTexture(texPath, { repeatX: 1, repeatY: repY, srgb: true });
    const normalMap = this.loadTexture('./assets/03_pbr_textures_png/Wood/Plywood_Normal.png', {
      repeatX: 1,
      repeatY: repY,
      srgb: false,
    });
    const mat = new THREE.MeshStandardMaterial({
      map,
      normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.62,
      metalness: 0.08,
    });
    this.materials.set(key, mat);
    return mat;
  }

  getStripeBridgeMaterial(length = 12) {
    const repY = 1;
    const key = 'stripe|unit';
    if (this.materials.has(key)) return this.materials.get(key);

    const map = this.loadTexture('./assets/02_track_and_sky_textures/1 inch yellow black stripes.jpg', {
      repeatX: 1,
      repeatY: repY,
      srgb: true,
    });
    const mat = new THREE.MeshStandardMaterial({
      map,
      roughness: 0.48,
      metalness: 0.16,
    });
    this.materials.set(key, mat);
    return mat;
  }


  preloadProps() {
    if (typeof window === 'undefined') return;
    const fbxLoader = new FBXLoader();
    const lightAlbedo = this.loadTexture(
      './assets/03_pbr_textures_png/Props/Construction_Light/ConstructionLight_Albedo.png',
      { srgb: true }
    );
    const propMat = new THREE.MeshStandardMaterial({
      map: lightAlbedo,
      roughness: 0.45,
      metalness: 0.35,
    });
    fbxLoader.load(
      './assets/04_3d_models_fbx/ConstructionLight_Low.fbx',
      (obj) => {
        obj.traverse((child) => {
          if (child.isMesh) {
            child.material = propMat;
            child.castShadow = false;
            child.receiveShadow = false;
          }
        });
        obj.scale.setScalar(0.014);
        this.propTemplates.set('construction_light', obj);
      },
      undefined,
      () => {
        // Non-fatal if prop fails to load
      }
    );
  }

  cloneProp(name) {
    const tpl = this.propTemplates.get(name);
    return tpl ? tpl.clone() : null;
  }

  getStripeRailMaterial(length = 12) {
    const repY = 1;
    const key = 'stripe_rail|unit';
    if (this.materials.has(key)) return this.materials.get(key);

    const map = this.loadTexture('./assets/02_track_and_sky_textures/1 inch yellow black stripes.jpg', {
      repeatX: 1,
      repeatY: repY,
      srgb: true,
    });
    const mat = new THREE.MeshStandardMaterial({
      map,
      roughness: 0.42,
      metalness: 0.18,
    });
    this.materials.set(key, mat);
    return mat;
  }

  getRailMaterial(length = 10) {
    const repY = 1;
    const key = 'rail|unit';
    if (this.materials.has(key)) return this.materials.get(key);

    const map = this.loadTexture('./assets/03_pbr_textures_png/Metal/Metal_Albedo.png', {
      repeatX: 1,
      repeatY: repY,
      srgb: true,
    });
    const normalMap = this.loadTexture('./assets/03_pbr_textures_png/Metal/Metal_Normal.png', {
      repeatX: 1,
      repeatY: repY,
      srgb: false,
    });
    const mat = new THREE.MeshStandardMaterial({
      map,
      normalMap,
      color: '#cbd5e1',
      roughness: 0.35,
      metalness: 0.72,
    });
    this.materials.set(key, mat);
    return mat;
  }

  getRoadMaterial(length = 12) {
    const repY = 1;
    const key = 'road|unit';
    if (this.materials.has(key)) return this.materials.get(key);

    const map = this.loadTexture('./assets/02_track_and_sky_textures/road.jpg', {
      repeatX: 1,
      repeatY: repY,
      srgb: true,
    });
    const mat = new THREE.MeshStandardMaterial({
      map,
      roughness: 0.78,
      metalness: 0.05,
    });
    this.materials.set(key, mat);
    return mat;
  }

  getCoinMaterial() {
    const key = '__coin_mat__';
    if (this.materials.has(key)) return this.materials.get(key);
    const map = this.loadTexture('./assets/02_track_and_sky_textures/coin.jpg', { srgb: true });
    const mat = new THREE.MeshStandardMaterial({
      map,
      color: '#ffd700',
      emissive: '#b45309',
      emissiveIntensity: 0.35,
      roughness: 0.24,
      metalness: 0.85,
    });
    this.materials.set(key, mat);
    return mat;
  }

  getPurpleBoxMaterial() {
    const key = '__purple_box_mat__';
    if (this.materials.has(key)) return this.materials.get(key);
    const mat = new THREE.MeshStandardMaterial({
      map: this.getPurpleStarBoxTexture(),
      roughness: 0.36,
      metalness: 0.12,
      emissive: '#4c1d95',
      emissiveIntensity: 0.18,
    });
    this.materials.set(key, mat);
    return mat;
  }

  getSpeedPadMaterial() {
    const key = '__speed_pad_mat__';
    if (this.materials.has(key)) return this.materials.get(key);
    const mat = new THREE.MeshStandardMaterial({
      map: this.getSpeedPadTexture(),
      emissive: '#06b6d4',
      emissiveIntensity: 0.55,
      roughness: 0.25,
      metalness: 0.3,
    });
    this.materials.set(key, mat);
    return mat;
  }

  getCheckerFinishMaterial() {
    const key = '__finish_mat__';
    if (this.materials.has(key)) return this.materials.get(key);
    const mat = new THREE.MeshStandardMaterial({
      map: this.getCheckerFinishTexture(),
      roughness: 0.4,
      metalness: 0.15,
    });
    this.materials.set(key, mat);
    return mat;
  }


  getCyanTrimMaterial() {
    const key = '__cyan_trim_mat__';
    if (this.materials.has(key)) return this.materials.get(key);
    const mat = new THREE.MeshStandardMaterial({
      color: '#18b8f0',
      emissive: '#0284c7',
      emissiveIntensity: 0.14,
      roughness: 0.34,
      metalness: 0.18,
    });
    this.materials.set(key, mat);
    return mat;
  }

  getWoodTrimMaterial() {
    const key = '__wood_trim_mat__';
    if (this.materials.has(key)) return this.materials.get(key);
    const map = this.loadTexture('./assets/02_track_and_sky_textures/wood.png', {
      repeatX: 1,
      repeatY: 1,
      srgb: true,
    });
    const mat = new THREE.MeshStandardMaterial({
      map,
      color: '#f3c898',
      roughness: 0.52,
      metalness: 0.06,
    });
    this.materials.set(key, mat);
    return mat;
  }

  getBallShadowTexture() {
    const key = '__ball_drop_shadow__';
    if (this.textures.has(key)) return this.textures.get(key);

    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
    grad.addColorStop(0, 'rgba(12, 18, 32, 0.72)');
    grad.addColorStop(0.5, 'rgba(12, 18, 32, 0.36)');
    grad.addColorStop(1, 'rgba(12, 18, 32, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.maxAnisotropy;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    this.textures.set(key, tex);
    return tex;
  }

  getWallMaterial(index = 1) {
    const clamped = ((index - 1) % 8) + 1;
    const key = `wall|${clamped}`;
    if (this.materials.has(key)) return this.materials.get(key);
    const map = this.loadTexture(`./assets/02_track_and_sky_textures/wall${clamped}.jpg`, {
      repeatX: 2,
      repeatY: 1,
      srgb: true,
    });
    const mat = new THREE.MeshStandardMaterial({
      map,
      roughness: 0.65,
      metalness: 0.1,
    });
    this.materials.set(key, mat);
    return mat;
  }
}
