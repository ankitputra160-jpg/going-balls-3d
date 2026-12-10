// dualLayoutUI.js — Switches Horizontal (16:9) & Vertical (9:16) UI + Camera FOV
export function syncDualLayout(gameWorld) {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const isVertical = h > w;

  document.body.classList.toggle('layout-vertical', isVertical);
  document.body.classList.toggle('layout-horizontal', !isVertical);

  if (gameWorld) {
    const baseFov = isVertical ? 64 : 50;
    gameWorld.setBaseFov(baseFov);
    if (gameWorld.camera) {
      gameWorld.camera.aspect = w / h;
      gameWorld.camera.fov = baseFov;
      gameWorld.camera.updateProjectionMatrix();
    }
    if (gameWorld.renderer) {
      gameWorld.renderer.setSize(w, h);
      gameWorld.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    }
  }
  return isVertical ? 'vertical' : 'horizontal';
}
