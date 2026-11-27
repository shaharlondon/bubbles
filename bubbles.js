// Soap bubble wand that follows the mouse and blows bubbles.
//
// Usage:
//   import { initBubbles } from './bubbles.js';
//   const running = await initBubbles();
//
// The canvas is a fixed, transparent overlay with pointer-events: none, so it can sit on top of
// any page and links underneath stay clickable. While it runs, the system cursor is hidden and the
// wand acts as the cursor; the click point is the center of the large ring.
// Resolves to false on touch devices, small screens, or when WebGL is unavailable.

const THREE_URL = 'https://cdn.jsdelivr.net/npm/three@0.169.0/build/three.module.js';

export function isBubbleDevice() {
  return window.screen.width >= 1024 && !window.matchMedia('(pointer: coarse)').matches;
}

export async function initBubbles({ zIndex = 1000 } = {}) {
  if (!isBubbleDevice()) return false;

  const container = document.createElement('div');
  container.setAttribute('aria-hidden', 'true');
  Object.assign(container.style, {
    position: 'fixed',
    inset: '0',
    pointerEvents: 'none',
    zIndex: String(zIndex)
  });

  const cursorStyle = document.createElement('style');
  cursorStyle.textContent = 'html, html * { cursor: none !important; }';

  try {
    const THREE = await import(THREE_URL);
    document.body.appendChild(container);
    startScene(THREE, container);
  } catch (err) {
    console.error(err);
    container.remove();
    return false;
  }

  document.head.appendChild(cursorStyle);
  return true;
}

function startScene(THREE, container) {
  // Physical desktop scale: about 37.8 CSS px per cm.
  const PX_PER_CM = 37.795;

  const scene = new THREE.Scene();

  // A narrow FOV keeps the bubbles round, without wide-lens distortion at the edges.
  const FOV = 34;
  const FOV_RAD = (FOV * Math.PI) / 180;
  const TAN_HALF_FOV = Math.tan(FOV_RAD / 2);

  const camera = new THREE.PerspectiveCamera(FOV, window.innerWidth / window.innerHeight, 0.5, 200);

  // Throws when WebGL is unavailable; the caller falls back to the plain page.
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  container.appendChild(renderer.domElement);

  let viewWidthCm = 0;
  let viewHeightCm = 0;

  // Places the camera so that the z = 0 plane maps 1 cm to PX_PER_CM pixels.
  function updateCameraScale() {
    viewHeightCm = window.innerHeight / PX_PER_CM;
    viewWidthCm = window.innerWidth / PX_PER_CM;
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.position.z = (viewHeightCm / 2) / TAN_HALF_FOV;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  }
  updateCameraScale();

  // Sky and clouds environment, used only for reflections on the bubbles and the wand.
  function createSkyEnvironmentTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 2048;
    canvas.height = 1024;
    const ctx = canvas.getContext('2d');

    const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
    grad.addColorStop(0.0, '#1264c7');
    grad.addColorStop(0.35, '#3498eb');
    grad.addColorStop(0.65, '#78c4fa');
    grad.addColorStop(1.0, '#bfe6ff');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const sunGrad = ctx.createRadialGradient(1350, 240, 10, 1350, 240, 320);
    sunGrad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
    sunGrad.addColorStop(0.25, 'rgba(255, 252, 232, 0.85)');
    sunGrad.addColorStop(1.0, 'rgba(255, 245, 210, 0.0)');
    ctx.fillStyle = sunGrad;
    ctx.beginPath();
    ctx.arc(1350, 240, 320, 0, Math.PI * 2);
    ctx.fill();

    function drawCloud(cx, cy, w, h, alpha) {
      for (let i = 0; i < 9; i++) {
        const rx = cx + (Math.sin(i * 1.9) * 0.45) * w;
        const ry = cy + (Math.cos(i * 2.3) * 0.35) * h;
        const rad = h * (0.45 + 0.3 * Math.abs(Math.sin(i * 3.1)));
        const g = ctx.createRadialGradient(rx, ry, rad * 0.1, rx, ry, rad);
        g.addColorStop(0, `rgba(255, 255, 255, ${alpha})`);
        g.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(rx, ry, rad, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    drawCloud(320, 260, 360, 125, 0.8);
    drawCloud(780, 210, 440, 145, 0.75);
    drawCloud(1120, 350, 390, 115, 0.82);
    drawCloud(1690, 280, 450, 150, 0.76);
    drawCloud(480, 640, 420, 130, 0.65);
    drawCloud(1320, 720, 460, 140, 0.65);
    drawCloud(1820, 620, 360, 120, 0.6);

    const tex = new THREE.CanvasTexture(canvas);
    tex.mapping = THREE.EquirectangularReflectionMapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  const envTexture = createSkyEnvironmentTexture();
  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  pmremGenerator.compileEquirectangularShader();
  scene.environment = pmremGenerator.fromEquirectangular(envTexture).texture;
  envTexture.dispose();
  pmremGenerator.dispose();

  // Lighting
  scene.add(new THREE.HemisphereLight(0xffffff, 0xd8ecff, 1.45));

  const sunLight = new THREE.DirectionalLight(0xfffcf2, 2.4);
  sunLight.position.set(12, 18, 16);
  scene.add(sunLight);

  const fillLight = new THREE.DirectionalLight(0xbbe0ff, 1.15);
  fillLight.position.set(-14, 6, 10);
  scene.add(fillLight);

  const rimLight = new THREE.PointLight(0xffffff, 45, 50);
  rimLight.position.set(4, 8, 12);
  scene.add(rimLight);

  // Soap film thickness map, drives the swirling iridescent colors.
  function createIridescenceThicknessMap() {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const img = ctx.createImageData(size, size);

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const u = (x / size) * Math.PI * 2;
        const v = (y / size) * Math.PI * 2;
        const swirl =
          Math.sin(u * 2 + Math.cos(v * 2) * 1.4) * 0.4 +
          Math.cos(v * 3 - Math.sin(u * 2) * 1.2) * 0.35 +
          Math.sin((u + v) * 4) * 0.25;
        const val = Math.floor(Math.max(0, Math.min(255, (swirl * 0.5 + 0.5) * 255)));
        const idx = (y * size + x) * 4;
        img.data[idx] = val;
        img.data[idx + 1] = val;
        img.data[idx + 2] = val;
        img.data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    return tex;
  }

  const iridescenceMap = createIridescenceThicknessMap();

  // Each bubble gets its own texture clone so its colors can drift independently.
  function createBubbleMaterial() {
    const tex = iridescenceMap.clone();
    tex.needsUpdate = true;
    tex.offset.set(Math.random(), Math.random());

    const mat = new THREE.MeshPhysicalMaterial({
      color: 0xdff5ff,
      metalness: 0.92,
      roughness: 0.03,
      iridescence: 1.0,
      iridescenceIOR: 1.32,
      iridescenceThicknessRange: [180, 740],
      iridescenceThicknessMap: tex,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      envMapIntensity: 1.75,
      transparent: true,
      depthWrite: false,
      side: THREE.FrontSide
    });

    // Fresnel alpha: thin and clear at the center, more opaque toward the rim.
    mat.customProgramCacheKey = () => 'soap-film-front';
    mat.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
        float bubbleFresnel = pow(1.0 - clamp(abs(dot(normalize(normal), normalize(vViewPosition))), 0.0, 1.0), 1.5);
        diffuseColor.a = clamp(0.14 + bubbleFresnel * 0.78, 0.0, 0.92);
        #include <opaque_fragment>
        `
      );
    };

    return mat;
  }

  // Soap film stretched across the large and small wand rings.
  function createWandSoapFilmTexture() {
    const size = 512;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const cx = size / 2;
    const cy = size / 2;

    const rainbow = ctx.createLinearGradient(40, 40, size - 40, size - 40);
    rainbow.addColorStop(0.0, 'rgba(95, 215, 255, 0.58)');
    rainbow.addColorStop(0.25, 'rgba(245, 130, 225, 0.45)');
    rainbow.addColorStop(0.5, 'rgba(130, 235, 255, 0.35)');
    rainbow.addColorStop(0.75, 'rgba(255, 215, 120, 0.48)');
    rainbow.addColorStop(1.0, 'rgba(140, 185, 255, 0.62)');

    ctx.fillStyle = rainbow;
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.49, 0, Math.PI * 2);
    ctx.fill();

    const swirl1 = ctx.createRadialGradient(cx - 55, cy - 45, 10, cx - 35, cy - 25, 175);
    swirl1.addColorStop(0.0, 'rgba(255, 150, 235, 0.45)');
    swirl1.addColorStop(0.5, 'rgba(90, 225, 255, 0.28)');
    swirl1.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
    ctx.fillStyle = swirl1;
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.48, 0, Math.PI * 2);
    ctx.fill();

    const rim = ctx.createRadialGradient(cx, cy, size * 0.25, cx, cy, size * 0.495);
    rim.addColorStop(0.0, 'rgba(255, 255, 255, 0.0)');
    rim.addColorStop(0.72, 'rgba(125, 210, 255, 0.16)');
    rim.addColorStop(0.92, 'rgba(170, 230, 255, 0.55)');
    rim.addColorStop(1.0, 'rgba(255, 255, 255, 0.72)');
    ctx.fillStyle = rim;
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.495, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
    ctx.lineWidth = 14;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.36, -Math.PI * 0.82, -Math.PI * 0.32);
    ctx.stroke();

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.center.set(0.5, 0.5);
    return tex;
  }

  const wandSoapTex = createWandSoapFilmTexture();
  const wandSoapFilmMat = new THREE.MeshPhysicalMaterial({
    map: wandSoapTex,
    color: 0xffffff,
    metalness: 0.15,
    roughness: 0.03,
    iridescence: 1.0,
    iridescenceIOR: 1.33,
    iridescenceThicknessRange: [160, 820],
    iridescenceThicknessMap: iridescenceMap,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    envMapIntensity: 1.9,
    transparent: true,
    opacity: 0.82,
    depthWrite: false,
    side: THREE.DoubleSide
  });

  // Bubble wand at real-world scale (about 11 cm tall).
  const wandPlasticMat = new THREE.MeshPhysicalMaterial({
    color: 0x1d687d,
    roughness: 0.3,
    metalness: 0.0,
    clearcoat: 0.55
  });

  const wandGroup = new THREE.Group();
  wandGroup.rotation.order = 'YXZ';
  scene.add(wandGroup);

  const RING_OUTER_R = 1.35;
  const RING_TUBE_R = 0.16;

  const mainRing = new THREE.Mesh(
    new THREE.TorusGeometry(RING_OUTER_R, RING_TUBE_R, 20, 56),
    wandPlasticMat
  );
  mainRing.scale.z = 1.35;
  wandGroup.add(mainRing);

  const grooveGeo = new THREE.BoxGeometry(0.11, 0.28, 0.44);
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const groove = new THREE.Mesh(grooveGeo, wandPlasticMat);
    groove.position.set(Math.cos(a) * RING_OUTER_R, Math.sin(a) * RING_OUTER_R, 0);
    groove.rotation.z = a + Math.PI / 2;
    wandGroup.add(groove);
  }

  // Flat film inside the large ring; it foreshortens together with the ring in perspective.
  const mainFilm = new THREE.Mesh(
    new THREE.CircleGeometry(RING_OUTER_R - 0.08, 48),
    wandSoapFilmMat
  );
  wandGroup.add(mainFilm);

  const topConnector = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.55, 16), wandPlasticMat);
  topConnector.position.y = -RING_OUTER_R - 0.22;
  wandGroup.add(topConnector);

  const smallRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.55, 0.105, 16, 36),
    wandPlasticMat
  );
  smallRing.scale.z = 1.25;
  smallRing.position.y = -RING_OUTER_R - 1.05;
  wandGroup.add(smallRing);

  const smallFilm = new THREE.Mesh(new THREE.CircleGeometry(0.47, 32), wandSoapFilmMat);
  smallFilm.position.y = smallRing.position.y;
  wandGroup.add(smallFilm);

  const stemLength = 4.6;
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, stemLength, 18), wandPlasticMat);
  stem.position.y = smallRing.position.y - 0.55 - stemLength / 2;
  wandGroup.add(stem);
  const stemBottomY = stem.position.y - stemLength / 2;

  // Open white cap below the wand.
  const capMat = new THREE.MeshPhysicalMaterial({
    color: 0xf4f5f7,
    roughness: 0.34,
    clearcoat: 0.45,
    side: THREE.DoubleSide
  });
  const capHeight = 2.35;
  const capRadius = 1.9;
  const capWall = 0.16;
  const capFloorThickness = 0.18;
  const capCenterY = stemBottomY - 1.1;
  const capTopY = capCenterY + capHeight / 2;
  const capBottomY = capCenterY - capHeight / 2;
  const capInnerFloorY = capBottomY + capFloorThickness;

  const capOuterWall = new THREE.Mesh(
    new THREE.CylinderGeometry(capRadius, capRadius, capHeight, 40, 1, true),
    capMat
  );
  capOuterWall.position.y = capCenterY;
  wandGroup.add(capOuterWall);

  const capInnerWall = new THREE.Mesh(
    new THREE.CylinderGeometry(capRadius - capWall, capRadius - capWall, capHeight - capFloorThickness, 40, 1, true),
    capMat
  );
  capInnerWall.position.y = capCenterY + capFloorThickness / 2;
  wandGroup.add(capInnerWall);

  const capTopRim = new THREE.Mesh(
    new THREE.RingGeometry(capRadius - capWall, capRadius, 40),
    capMat
  );
  capTopRim.rotation.x = -Math.PI / 2;
  capTopRim.position.y = capTopY;
  wandGroup.add(capTopRim);

  const capBottomDisc = new THREE.Mesh(new THREE.CircleGeometry(capRadius, 40), capMat);
  capBottomDisc.rotation.x = Math.PI / 2;
  capBottomDisc.position.y = capBottomY;
  wandGroup.add(capBottomDisc);

  const capInnerFloor = new THREE.Mesh(new THREE.CircleGeometry(capRadius - capWall, 40), capMat);
  capInnerFloor.rotation.x = -Math.PI / 2;
  capInnerFloor.position.y = capInnerFloorY;
  wandGroup.add(capInnerFloor);

  // Post that seats the stem on the cap floor, so the wand stands in the cap instead of floating.
  const postLength = stemBottomY - capInnerFloorY;
  const stemPost = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.16, postLength, 18), wandPlasticMat);
  stemPost.position.y = capInnerFloorY + postLength / 2;
  wandGroup.add(stemPost);

  const ridgeGeo = new THREE.BoxGeometry(0.1, 2.15, 0.14);
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const ridge = new THREE.Mesh(ridgeGeo, capMat);
    ridge.position.set(Math.cos(a) * (capRadius + 0.01), capCenterY, Math.sin(a) * (capRadius + 0.01));
    ridge.rotation.y = -a;
    wandGroup.add(ridge);
  }

  const targetWandPos = new THREE.Vector3(0, 0, 0);
  const wandPos = targetWandPos.clone();
  const prevWandPos = wandPos.clone();

  // Soap bubbles
  const sharedSphereGeo = new THREE.SphereGeometry(1, 44, 44);
  const sharedDropletGeo = new THREE.SphereGeometry(1, 10, 10);
  const sharedPopRingGeo = new THREE.RingGeometry(0.86, 1.0, 36);

  const bubbles = [];
  const popEffects = [];
  const MAX_BUBBLES = 40;

  function removeBubble(b) {
    scene.remove(b.mesh);
    b.mat.iridescenceThicknessMap.dispose();
    b.mat.dispose();
  }

  function spawnBubble(origin, speedCmPerSec) {
    if (bubbles.length >= MAX_BUBBLES) {
      removeBubble(bubbles.shift());
    }

    const speedFactor = Math.min(1, speedCmPerSec / 45);
    const radius = 0.8 + Math.random() * (0.9 + speedFactor * 0.8);

    const mat = createBubbleMaterial();
    const mesh = new THREE.Mesh(sharedSphereGeo, mat);
    mesh.scale.setScalar(0.15);

    const dir = Math.random() < 0.5 ? 1 : -1;

    const bubble = {
      mesh,
      mat,
      baseX: origin.x + (Math.random() - 0.5) * 0.6,
      baseY: origin.y + (Math.random() - 0.5) * 0.4,
      baseZ: (Math.random() - 0.5) * 2.4,
      radius,
      age: 0,
      riseSpeed: 3.3 + Math.random() * 2.5,
      orbitRadius: 0.9 + Math.random() * 2.3,
      orbitSpeed: (1.7 + Math.random() * 1.8) * dir,
      phase: Math.random() * Math.PI * 2,
      wobbleFreq: 3.5 + Math.random() * 2.8,
      rotSpeedX: (Math.random() - 0.5) * 0.8,
      rotSpeedY: (Math.random() - 0.5) * 0.9
    };

    mesh.position.set(bubble.baseX, bubble.baseY, bubble.baseZ);
    scene.add(mesh);
    bubbles.push(bubble);
  }

  function createPopEffect(pos, radius) {
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x7fd8ff,
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const ringMesh = new THREE.Mesh(sharedPopRingGeo, ringMat);
    ringMesh.position.copy(pos);
    ringMesh.scale.setScalar(radius * 0.92);
    scene.add(ringMesh);

    const droplets = [];
    const count = 14;
    for (let i = 0; i < count; i++) {
      const dropMat = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? 0x6fd0ff : 0xf08cd6,
        transparent: true,
        opacity: 0.85,
        depthWrite: false
      });
      const drop = new THREE.Mesh(sharedDropletGeo, dropMat);
      const angle = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
      const elev = (Math.random() - 0.5) * 0.9;
      const speed = 3.5 + Math.random() * 6.0;

      drop.position.set(
        pos.x + Math.cos(angle) * radius * 0.75,
        pos.y + Math.sin(angle) * radius * 0.75,
        pos.z
      );
      drop.scale.setScalar(0.05 + Math.random() * 0.05);
      scene.add(drop);

      droplets.push({
        mesh: drop,
        mat: dropMat,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed * 0.65,
        vz: elev * speed
      });
    }

    popEffects.push({
      age: 0,
      duration: 0.45,
      ringMesh,
      ringMat,
      baseRadius: radius,
      droplets
    });
  }

  let mouseMovedOnce = false;

  function screenToWorldXY(clientX, clientY) {
    const nx = (clientX / window.innerWidth) * 2 - 1;
    const ny = -(clientY / window.innerHeight) * 2 + 1;
    return {
      x: nx * (viewWidthCm / 2),
      y: ny * (viewHeightCm / 2)
    };
  }

  window.addEventListener('mousemove', (e) => {
    mouseMovedOnce = true;
    const pt = screenToWorldXY(e.clientX, e.clientY);
    targetWandPos.set(pt.x, pt.y, 0);
  });

  window.addEventListener('resize', updateCameraScale);

  // Frame-rate independent smoothing: same feel at 60 Hz and 120 Hz.
  const smoothing = (rate, dt) => 1 - Math.exp(-rate * dt);

  const clock = new THREE.Clock();
  let emitDistanceAccum = 0;
  let timeSinceLastBubble = 0;

  function animate() {
    requestAnimationFrame(animate);

    const dt = Math.min(clock.getDelta(), 0.05);
    timeSinceLastBubble += dt;

    prevWandPos.copy(wandPos);
    wandPos.lerp(targetWandPos, smoothing(16, dt));
    wandGroup.position.copy(wandPos);

    const safeDt = Math.max(dt, 0.001);
    const vx = (wandPos.x - prevWandPos.x) / safeDt;
    const vy = (wandPos.y - prevWandPos.y) / safeDt;
    const speed = Math.hypot(vx, vy);

    // Exaggerated perspective, as seen from the screen center:
    // on the right the wand turns to show its left side, near the top it shows its underside.
    const normX = THREE.MathUtils.clamp(wandPos.x / (viewWidthCm / 2 || 1), -1, 1);
    const normY = THREE.MathUtils.clamp(wandPos.y / (viewHeightCm / 2 || 1), -1, 1);

    const targetYaw = normX * 0.55;
    const targetPitch = -normY * 0.42;
    const targetTiltZ = THREE.MathUtils.clamp(-vx * 0.006, -0.18, 0.18);

    const rotK = smoothing(10.5, dt);
    wandGroup.rotation.y = THREE.MathUtils.lerp(wandGroup.rotation.y, targetYaw, rotK);
    wandGroup.rotation.x = THREE.MathUtils.lerp(wandGroup.rotation.x, targetPitch, rotK);
    wandGroup.rotation.z = THREE.MathUtils.lerp(wandGroup.rotation.z, targetTiltZ, smoothing(9.75, dt));

    wandSoapTex.rotation += dt * 0.22;
    iridescenceMap.offset.x = (iridescenceMap.offset.x + dt * 0.04) % 1;
    iridescenceMap.offset.y = (iridescenceMap.offset.y + dt * 0.03) % 1;

    if (mouseMovedOnce && speed > 3.5) {
      emitDistanceAccum += wandPos.distanceTo(prevWandPos);
      const distanceThreshold = 6.2;
      const minCooldown = 0.22;
      if (emitDistanceAccum >= distanceThreshold && timeSinceLastBubble >= minCooldown) {
        emitDistanceAccum = 0;
        timeSinceLastBubble = 0;
        spawnBubble(wandPos, speed);
      }
    }

    for (let i = bubbles.length - 1; i >= 0; i--) {
      const b = bubbles[i];
      b.age += dt;
      b.baseY += b.riseSpeed * dt;

      const grow = Math.min(1, b.age / 0.22);
      const currentR = b.radius * grow;

      const theta = b.phase + b.age * b.orbitSpeed;
      const currentOrbit = b.orbitRadius * (0.65 + 0.35 * Math.min(1, b.age * 0.6));
      const x = b.baseX + Math.cos(theta) * currentOrbit;
      const z = b.baseZ + Math.sin(theta) * currentOrbit * 0.72;
      const y = b.baseY;

      b.mesh.position.set(x, y, z);

      const wob = Math.sin(b.age * b.wobbleFreq) * 0.045;
      b.mesh.scale.set(
        currentR * (1 + wob),
        currentR * (1 - wob * 0.8),
        currentR * (1 + wob * 0.5)
      );

      b.mesh.rotation.x += b.rotSpeedX * dt;
      b.mesh.rotation.y += b.rotSpeedY * dt;
      const bubbleTex = b.mat.iridescenceThicknessMap;
      bubbleTex.offset.x = (bubbleTex.offset.x + dt * 0.06) % 1;
      bubbleTex.offset.y = (bubbleTex.offset.y + dt * 0.04) % 1;

      // Pop when the bubble touches the top of the visible frustum at its own depth.
      const topEdgeAtZ = (camera.position.z - z) * TAN_HALF_FOV;
      if (y + currentR >= topEdgeAtZ - 0.05) {
        createPopEffect(b.mesh.position.clone(), currentR);
        removeBubble(b);
        bubbles.splice(i, 1);
      }
    }

    for (let i = popEffects.length - 1; i >= 0; i--) {
      const fx = popEffects[i];
      fx.age += dt;
      const t = fx.age / fx.duration;

      if (t >= 1) {
        scene.remove(fx.ringMesh);
        fx.ringMat.dispose();
        for (const d of fx.droplets) {
          scene.remove(d.mesh);
          d.mat.dispose();
        }
        popEffects.splice(i, 1);
        continue;
      }

      const ringT = Math.min(1, t * 2.4);
      fx.ringMesh.scale.setScalar(fx.baseRadius * (0.95 + ringT * 0.7));
      fx.ringMat.opacity = Math.max(0, 0.65 * (1 - ringT));

      for (const d of fx.droplets) {
        d.vy -= 9.5 * dt;
        d.mesh.position.x += d.vx * dt;
        d.mesh.position.y += d.vy * dt;
        d.mesh.position.z += d.vz * dt;
        d.mat.opacity = Math.max(0, 0.85 * (1 - t));
      }
    }

    renderer.render(scene, camera);
  }

  animate();
}
