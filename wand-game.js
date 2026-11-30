// Bubble wand game: the cursor holds the cap at the bottom of the wand, and the wand swings on
// three spring joints. Moving the cap inflates the soap film in the large ring until it lets go
// of a bubble.
//
// Usage:
//   import { initWandGame } from './wand-game.js';
//   const running = await initWandGame(document.body);
//
// Resolves to false on touch devices, small screens, or when WebGL is unavailable.

const THREE_URL = 'https://cdn.jsdelivr.net/npm/three@0.169.0/build/three.module.js';

const TAU = Math.PI * 2;

export const CONFIG = {
  // Overall size of the wand and the bubbles relative to a real ~11 cm wand.
  wandScale: 0.5,
  bubbleScale: 0.5,

  // How tightly the cap follows the cursor (1/s).
  followRate: 30,

  // Joints from the bottom up: above the cap, the middle of the stem, below the large ring.
  // omega is the natural frequency (rad/s), zeta the damping ratio, gain how strongly the
  // acceleration of the joint's base bends it, limit the maximum bend (rad).
  // With these values a sudden stop rings for five visible half swings, each roughly half the
  // previous one, over about 0.6 s.
  joints: [
    { omega: TAU * 8.0, zeta: 0.5, gain: 0.25, limit: 0.18 },
    { omega: TAU * 4.2, zeta: 0.27, gain: 0.5, limit: 0.45 },
    { omega: TAU * 6.0, zeta: 0.35, gain: 0.4, limit: 0.35 }
  ],

  // The rings are turned this far from facing the viewer (degrees), so bubbles can be seen
  // growing out of the film. The stem still bends in the screen plane.
  headTurn: 60,

  // Ring speed range (cm/s on screen) mapped from slow to fast blowing.
  slowSpeed: 2.5,
  fastSpeed: 70,

  // Distance the ring travels (cm) before the film lets go of a bubble, slow and fast.
  slowRelease: 9,
  fastRelease: 4.5,

  // Bubble radius (cm, before bubbleScale): slow blowing gives large bubbles, fast gives medium.
  slowRadius: [1.8, 2.5],
  fastRadius: [0.9, 1.3],
  rimBeadRadius: [0.25, 0.4],

  maxBubbles: 70
};

// Wand dimensions in cm before wandScale, measured upward from the bottom of the cap.
export const WAND = {
  capHeight: 2.35,
  capRadius: 1.9,
  capWall: 0.16,
  capFloor: 0.18,
  lowerStem: 2.26,
  upperStem: 2.26,
  stemRadiusBottom: 0.13,
  stemRadiusTop: 0.11,
  smallRingR: 0.55,
  smallRingTube: 0.105,
  connector: 0.55,
  ringR: 1.35,
  ringTube: 0.16
};

// Pivot-to-pivot length of each swinging segment. The last one ends at the ring center.
export const SEGMENT_LENGTHS = [
  WAND.lowerStem,
  WAND.upperStem + WAND.smallRingR * 2,
  WAND.connector + WAND.ringR
];

// ---------------------------------------------------------------------------------------------
// Spring chain. Angles are relative to the parent segment, 0 is upright, positive turns
// counterclockwise. Each joint behaves like a rod on a torsion spring: when its base accelerates,
// the rod lags behind, the spring pulls it back, and the damping lets the swing ring out.

export function createChain() {
  return { theta: [0, 0, 0], omega: [0, 0, 0] };
}

// ax, ay: acceleration of the cap in wand units (cm before wandScale) per s^2.
export function stepChain(chain, ax, ay, dt, joints = CONFIG.joints, lengths = SEGMENT_LENGTHS) {
  const steps = Math.max(1, Math.ceil(dt * 480));
  const h = dt / steps;

  for (let s = 0; s < steps; s++) {
    let px = ax;
    let py = ay;
    let parentAngle = 0;
    let parentVel = 0;
    let parentAcc = 0;

    for (let i = 0; i < joints.length; i++) {
      const j = joints[i];
      const absAngle = parentAngle + chain.theta[i];
      const drive = j.gain * (px * Math.cos(absAngle) + py * Math.sin(absAngle));
      const relAcc = drive - parentAcc
        - j.omega * j.omega * chain.theta[i]
        - 2 * j.zeta * j.omega * chain.omega[i];

      chain.omega[i] += relAcc * h;
      chain.theta[i] += chain.omega[i] * h;

      if (Math.abs(chain.theta[i]) > j.limit) {
        chain.theta[i] = Math.sign(chain.theta[i]) * j.limit;
        if (chain.omega[i] * chain.theta[i] > 0) chain.omega[i] = 0;
      }

      const angle = parentAngle + chain.theta[i];
      const vel = parentVel + chain.omega[i];
      const acc = parentAcc + relAcc;

      // Acceleration of the next pivot: tangential plus centripetal terms of this segment.
      const L = lengths[i];
      const ux = -Math.sin(angle);
      const uy = Math.cos(angle);
      px += L * (acc * -Math.cos(angle) - vel * vel * ux);
      py += L * (acc * -Math.sin(angle) - vel * vel * uy);

      parentAngle = angle;
      parentVel = vel;
      parentAcc = acc;
    }
  }
}

// Springs never reach zero on their own; stop the last tiny tremor so the wand comes to rest.
export function settleChain(chain) {
  for (let i = 0; i < chain.theta.length; i++) {
    if (Math.abs(chain.theta[i]) > 0.004 || Math.abs(chain.omega[i]) > 0.04) return false;
  }
  chain.theta.fill(0);
  chain.omega.fill(0);
  return true;
}

// Ring center relative to the cap bottom, in wand units.
export function ringCenter(chain, lengths = SEGMENT_LENGTHS) {
  let x = 0;
  let y = WAND.capHeight;
  let angle = 0;
  for (let i = 0; i < lengths.length; i++) {
    angle += chain.theta[i];
    x += -Math.sin(angle) * lengths[i];
    y += Math.cos(angle) * lengths[i];
  }
  return { x, y, angle };
}

// ---------------------------------------------------------------------------------------------

export function isGameDevice() {
  return window.screen.width >= 1024 && !window.matchMedia('(pointer: coarse)').matches;
}

export async function initWandGame(parent = document.body) {
  if (!isGameDevice()) return false;

  const container = document.createElement('div');
  Object.assign(container.style, { position: 'fixed', inset: '0' });

  try {
    const THREE = await import(THREE_URL);
    parent.appendChild(container);
    const game = startGame(THREE, container);
    window.addEventListener('mousemove', (e) => game.setPointer(e.clientX, e.clientY));
  } catch (err) {
    console.error(err);
    container.remove();
    return false;
  }

  document.documentElement.style.cursor = 'none';
  return true;
}

function startGame(THREE, container) {
  // Physical desktop scale: about 37.8 CSS px per cm.
  const PX_PER_CM = 37.795;

  const scene = new THREE.Scene();

  // A narrow FOV keeps the bubbles round, without wide-lens distortion at the edges.
  const FOV = 34;
  const TAN_HALF_FOV = Math.tan((FOV * Math.PI) / 360);

  const camera = new THREE.PerspectiveCamera(FOV, window.innerWidth / window.innerHeight, 0.5, 200);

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
  window.addEventListener('resize', updateCameraScale);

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

  function disposeBubbleMaterial(mat) {
    mat.iridescenceThicknessMap.dispose();
    mat.dispose();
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

  const wandPlasticMat = new THREE.MeshPhysicalMaterial({
    color: 0x1d687d,
    roughness: 0.3,
    metalness: 0.0,
    clearcoat: 0.55
  });

  const capMat = new THREE.MeshPhysicalMaterial({
    color: 0xf4f5f7,
    roughness: 0.34,
    clearcoat: 0.45,
    side: THREE.DoubleSide
  });

  // ------------------------------------------------------------------------------------------
  // Wand hierarchy: root (cap, held by the cursor) > seg1 > seg2 > seg3, each segment hinged
  // at the top of its parent. Units inside the root are cm before wandScale.

  const root = new THREE.Group();
  root.rotation.order = 'YXZ';
  root.scale.setScalar(CONFIG.wandScale);
  scene.add(root);

  // Cap: open at the top, its bottom edge is the point the cursor holds.
  {
    const { capHeight, capRadius, capWall, capFloor } = WAND;
    const capCenterY = capHeight / 2;

    const outerWall = new THREE.Mesh(new THREE.CylinderGeometry(capRadius, capRadius, capHeight, 40, 1, true), capMat);
    outerWall.position.y = capCenterY;
    root.add(outerWall);

    const innerWall = new THREE.Mesh(
      new THREE.CylinderGeometry(capRadius - capWall, capRadius - capWall, capHeight - capFloor, 40, 1, true),
      capMat
    );
    innerWall.position.y = capCenterY + capFloor / 2;
    root.add(innerWall);

    const topRim = new THREE.Mesh(new THREE.RingGeometry(capRadius - capWall, capRadius, 40), capMat);
    topRim.rotation.x = -Math.PI / 2;
    topRim.position.y = capHeight;
    root.add(topRim);

    const bottomDisc = new THREE.Mesh(new THREE.CircleGeometry(capRadius, 40), capMat);
    bottomDisc.rotation.x = Math.PI / 2;
    root.add(bottomDisc);

    const innerFloor = new THREE.Mesh(new THREE.CircleGeometry(capRadius - capWall, 40), capMat);
    innerFloor.rotation.x = -Math.PI / 2;
    innerFloor.position.y = capFloor;
    root.add(innerFloor);

    const ridgeGeo = new THREE.BoxGeometry(0.1, 2.15, 0.14);
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const ridge = new THREE.Mesh(ridgeGeo, capMat);
      ridge.position.set(Math.cos(a) * (capRadius + 0.01), capCenterY, Math.sin(a) * (capRadius + 0.01));
      ridge.rotation.y = -a;
      root.add(ridge);
    }

    // Post that seats the stem on the cap floor.
    const postLength = capHeight - capFloor;
    const post = new THREE.Mesh(
      new THREE.CylinderGeometry(WAND.stemRadiusBottom, WAND.stemRadiusBottom + 0.03, postLength, 18),
      wandPlasticMat
    );
    post.position.y = capFloor + postLength / 2;
    root.add(post);
  }

  const seg1 = new THREE.Group();
  seg1.position.y = WAND.capHeight;
  root.add(seg1);

  const seg2 = new THREE.Group();
  seg2.position.y = SEGMENT_LENGTHS[0];
  seg1.add(seg2);

  const seg3 = new THREE.Group();
  seg3.position.y = SEGMENT_LENGTHS[1];
  seg2.add(seg3);

  const headTurn = THREE.MathUtils.degToRad(CONFIG.headTurn);

  // Small ring at the top of the middle segment.
  {
    const smallHead = new THREE.Group();
    smallHead.position.y = WAND.upperStem + WAND.smallRingR;
    smallHead.rotation.y = headTurn;
    seg2.add(smallHead);

    const smallRing = new THREE.Mesh(
      new THREE.TorusGeometry(WAND.smallRingR, WAND.smallRingTube, 16, 36),
      wandPlasticMat
    );
    smallRing.scale.z = 1.25;
    smallHead.add(smallRing);

    smallHead.add(new THREE.Mesh(new THREE.CircleGeometry(WAND.smallRingR - 0.08, 32), wandSoapFilmMat));
  }

  // Connector and large ring on the top segment.
  const ringCenterNode = new THREE.Group();
  ringCenterNode.position.y = WAND.connector + WAND.ringR;
  ringCenterNode.rotation.y = headTurn;
  seg3.add(ringCenterNode);

  {
    const connector = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, WAND.connector + 0.1, 16), wandPlasticMat);
    connector.position.y = WAND.connector / 2;
    seg3.add(connector);

    const mainRing = new THREE.Mesh(new THREE.TorusGeometry(WAND.ringR, WAND.ringTube, 20, 56), wandPlasticMat);
    mainRing.scale.z = 1.35;
    ringCenterNode.add(mainRing);

    const grooveGeo = new THREE.BoxGeometry(0.11, 0.28, 0.44);
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const groove = new THREE.Mesh(grooveGeo, wandPlasticMat);
      groove.position.set(Math.cos(a) * WAND.ringR, Math.sin(a) * WAND.ringR, 0);
      groove.rotation.z = a + Math.PI / 2;
      ringCenterNode.add(groove);
    }
  }

  // Large film: a subdivided disc whose inner vertices can be pushed out into a dome.
  const FILM_R = WAND.ringR - 0.08;
  const filmGeo = new THREE.RingGeometry(0, FILM_R, 48, 12);
  const filmRest = Float32Array.from(filmGeo.attributes.position.array);
  const mainFilm = new THREE.Mesh(filmGeo, wandSoapFilmMat);
  mainFilm.frustumCulled = false;
  ringCenterNode.add(mainFilm);

  // Bows the film out of its plane by bz (ring-local units) at the center, as a shallow dome.
  function shapeFilm(bz) {
    const pos = filmGeo.attributes.position.array;
    for (let i = 0; i < pos.length; i += 3) {
      const x = filmRest[i];
      const y = filmRest[i + 1];
      pos[i + 2] = bz * Math.max(0, 1 - (x * x + y * y) / (FILM_R * FILM_R));
    }
    filmGeo.attributes.position.needsUpdate = true;
    filmGeo.computeVertexNormals();
  }

  // Stem: a tube drawn along a smooth curve from the cap through the soft middle joint to the
  // small ring, so the bend reads as one elastic arc instead of two sticks on a hinge.
  const TUBE_SEGMENTS = 28;
  const TUBE_RADIAL = 10;
  const stemGeo = new THREE.BufferGeometry();
  const stemPositions = new Float32Array((TUBE_SEGMENTS + 1) * (TUBE_RADIAL + 1) * 3);
  const stemNormals = new Float32Array(stemPositions.length);
  stemGeo.setAttribute('position', new THREE.BufferAttribute(stemPositions, 3));
  stemGeo.setAttribute('normal', new THREE.BufferAttribute(stemNormals, 3));
  {
    const index = [];
    for (let i = 0; i < TUBE_SEGMENTS; i++) {
      for (let j = 0; j < TUBE_RADIAL; j++) {
        const a = i * (TUBE_RADIAL + 1) + j;
        const b = (i + 1) * (TUBE_RADIAL + 1) + j;
        index.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
    stemGeo.setIndex(index);
  }
  const stem = new THREE.Mesh(stemGeo, wandPlasticMat);
  stem.frustumCulled = false;
  root.add(stem);

  function updateStem(chain) {
    const a1 = chain.theta[0];
    const a2 = a1 + chain.theta[1];
    const u1x = -Math.sin(a1);
    const u1y = Math.cos(a1);
    const u2x = -Math.sin(a2);
    const u2y = Math.cos(a2);

    const p0x = 0;
    const p0y = WAND.capHeight;
    const midX = p0x + u1x * WAND.lowerStem;
    const midY = p0y + u1y * WAND.lowerStem;
    const p3x = midX + u2x * WAND.upperStem;
    const p3y = midY + u2y * WAND.upperStem;

    const d = Math.hypot(p3x - p0x, p3y - p0y) / 3;
    const c1x = p0x + u1x * d;
    const c1y = p0y + u1y * d;
    const c2x = p3x - u2x * d;
    const c2y = p3y - u2y * d;

    let k = 0;
    for (let i = 0; i <= TUBE_SEGMENTS; i++) {
      const t = i / TUBE_SEGMENTS;
      const mt = 1 - t;
      const x = mt * mt * mt * p0x + 3 * mt * mt * t * c1x + 3 * mt * t * t * c2x + t * t * t * p3x;
      const y = mt * mt * mt * p0y + 3 * mt * mt * t * c1y + 3 * mt * t * t * c2y + t * t * t * p3y;
      let tx = 3 * mt * mt * (c1x - p0x) + 6 * mt * t * (c2x - c1x) + 3 * t * t * (p3x - c2x);
      let ty = 3 * mt * mt * (c1y - p0y) + 6 * mt * t * (c2y - c1y) + 3 * t * t * (p3y - c2y);
      const tl = Math.hypot(tx, ty) || 1;
      tx /= tl;
      ty /= tl;
      // In-plane normal (perpendicular to the tangent) and the depth axis span each ring of vertices.
      const nx = -ty;
      const ny = tx;
      const r = WAND.stemRadiusBottom + (WAND.stemRadiusTop - WAND.stemRadiusBottom) * t;
      for (let j = 0; j <= TUBE_RADIAL; j++) {
        const a = (j / TUBE_RADIAL) * Math.PI * 2;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        stemNormals[k] = ca * nx;
        stemNormals[k + 1] = ca * ny;
        stemNormals[k + 2] = sa;
        stemPositions[k] = x + r * ca * nx;
        stemPositions[k + 1] = y + r * ca * ny;
        stemPositions[k + 2] = r * sa;
        k += 3;
      }
    }
    stemGeo.attributes.position.needsUpdate = true;
    stemGeo.attributes.normal.needsUpdate = true;
  }

  // ------------------------------------------------------------------------------------------
  // Bubbles

  const sharedSphereGeo = new THREE.SphereGeometry(1, 44, 44);
  const sharedBeadGeo = new THREE.SphereGeometry(1, 20, 20);
  const sharedDropletGeo = new THREE.SphereGeometry(1, 10, 10);
  const sharedPopRingGeo = new THREE.RingGeometry(0.86, 1.0, 36);

  const bubbles = [];
  const popEffects = [];
  const S = CONFIG.bubbleScale;

  function removeBubble(b) {
    scene.remove(b.mesh);
    disposeBubbleMaterial(b.mat);
  }

  // startSize: fraction of the final radius the bubble already has (a bubble that formed in the
  // ring leaves at the size it reached there). from: an existing mesh to take over.
  function spawnBubble(x, y, radius, driftX, driftY, { z = 0, driftZ = null, startSize = 0.2, from = null } = {}) {
    if (bubbles.length >= CONFIG.maxBubbles) removeBubble(bubbles.shift());

    const mat = from ? from.mat : createBubbleMaterial();
    const mesh = from ? from.mesh : new THREE.Mesh(sharedSphereGeo, mat);
    mesh.rotation.set(0, 0, 0);
    mesh.scale.setScalar(radius * startSize);
    const dir = Math.random() < 0.5 ? 1 : -1;

    const bubble = {
      mesh,
      mat,
      baseX: x,
      baseY: y,
      baseZ: z,
      driftZ: driftZ ?? (Math.random() - 0.5) * 1.2 * S,
      driftX,
      driftY,
      radius,
      size: startSize,
      age: 0,
      riseSpeed: 3.3 + Math.random() * 2.5,
      orbitRadius: (0.9 + Math.random() * 2.3) * S,
      orbitSpeed: (1.7 + Math.random() * 1.8) * dir,
      phase: Math.random() * Math.PI * 2,
      wobbleFreq: 3.5 + Math.random() * 2.8,
      rotSpeedX: (Math.random() - 0.5) * 0.8,
      rotSpeedY: (Math.random() - 0.5) * 0.9
    };

    mesh.position.set(x, y, z);
    if (!from) scene.add(mesh);
    bubbles.push(bubble);
  }

  // The bubble currently forming in the large ring. It grows out of the film while the ring
  // moves and becomes a free bubble when the film lets go.
  function createForming() {
    const mat = createBubbleMaterial();
    const mesh = new THREE.Mesh(sharedSphereGeo, mat);
    mesh.visible = false;
    scene.add(mesh);
    const [sMin, sMax] = CONFIG.slowRadius;
    const [fMin, fMax] = CONFIG.fastRadius;
    return {
      mesh,
      mat,
      slowR: (sMin + Math.random() * (sMax - sMin)) * S,
      fastR: (fMin + Math.random() * (fMax - fMin)) * S
    };
  }
  let forming = createForming();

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
      const speed = (3.5 + Math.random() * 6.0) * S;

      drop.position.set(
        pos.x + Math.cos(angle) * radius * 0.75,
        pos.y + Math.sin(angle) * radius * 0.75,
        pos.z
      );
      drop.scale.setScalar((0.05 + Math.random() * 0.05) * S);
      scene.add(drop);

      droplets.push({
        mesh: drop,
        mat: dropMat,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed * 0.65,
        vz: elev * speed
      });
    }

    popEffects.push({ age: 0, duration: 0.45, ringMesh, ringMat, baseRadius: radius, droplets });
  }

  // Small beads that cling to the film's edge while the ring wobbles, released on the next swing.
  const beads = [];
  const MAX_BEADS = 4;

  function addBead(strength) {
    if (beads.length >= MAX_BEADS) return;
    const [rMin, rMax] = CONFIG.rimBeadRadius;
    const worldR = (rMin + Math.random() * (rMax - rMin)) * S * (0.6 + 0.4 * strength);
    const localR = worldR / CONFIG.wandScale;
    const a = Math.random() * Math.PI * 2;
    const mat = createBubbleMaterial();
    const mesh = new THREE.Mesh(sharedBeadGeo, mat);
    const rimR = FILM_R - localR * 0.6;
    mesh.position.set(Math.cos(a) * rimR, Math.sin(a) * rimR, localR * 0.3);
    mesh.scale.setScalar(0.001);
    ringCenterNode.add(mesh);
    beads.push({ mesh, mat, localR, worldR, age: 0 });
  }

  const tmpVec = new THREE.Vector3();

  function releaseBeads(driftX, driftY) {
    for (let i = beads.length - 1; i >= 0; i--) {
      const b = beads[i];
      if (b.age < 0.12) continue;
      b.mesh.getWorldPosition(tmpVec);
      ringCenterNode.remove(b.mesh);
      disposeBubbleMaterial(b.mat);
      beads.splice(i, 1);
      spawnBubble(tmpVec.x, tmpVec.y, b.worldR, driftX * 0.3, driftY * 0.3, { z: tmpVec.z, startSize: 1 });
    }
  }

  // ------------------------------------------------------------------------------------------
  // Input and state

  function screenToWorldXY(clientX, clientY) {
    const nx = (clientX / window.innerWidth) * 2 - 1;
    const ny = -(clientY / window.innerHeight) * 2 + 1;
    return { x: nx * (viewWidthCm / 2), y: ny * (viewHeightCm / 2) };
  }

  const target = new THREE.Vector2(0, -viewHeightCm / 4);
  const base = target.clone();
  const baseVel = new THREE.Vector2();
  const baseAcc = new THREE.Vector2();
  let hasPointer = false;

  function setPointer(clientX, clientY) {
    const p = screenToWorldXY(clientX, clientY);
    target.set(p.x, p.y);
    if (!hasPointer) {
      base.copy(target);
      hasPointer = true;
    }
  }

  const chain = createChain();
  const ringPos = new THREE.Vector2();
  const prevRingPos = new THREE.Vector2();
  const ringVel = new THREE.Vector2();
  let ringPosReady = false;

  // Film state: charge is the distance blown into the film since the last release.
  let charge = 0;
  let speedMix = 0;
  let fill = 0;
  let fillVel = 0;
  let filmKick = 0;
  let filmKickVel = 0;
  const ringWorld = new THREE.Vector3();
  const ringNormal = new THREE.Vector3();
  const growDir = new THREE.Vector3();
  const X_AXIS = new THREE.Vector3(1, 0, 0);
  let filmSide = -1;
  let sinceRelease = 0;

  // Swing tracking for the rim beads.
  let swingSign = 0;
  let swingPeak = 0;

  const smoothing = (rate, dt) => 1 - Math.exp(-rate * dt);
  const lerp = (a, b, t) => a + (b - a) * t;
  const clock = new THREE.Clock();

  function animate() {
    requestAnimationFrame(animate);
    const dt = Math.min(clock.getDelta(), 0.05);
    if (dt <= 0) return;

    // Cap follows the cursor; its acceleration drives the spring chain.
    const prevX = base.x;
    const prevY = base.y;
    const k = smoothing(CONFIG.followRate, dt);
    base.x += (target.x - base.x) * k;
    base.y += (target.y - base.y) * k;
    const vx = (base.x - prevX) / dt;
    const vy = (base.y - prevY) / dt;
    const ax = (vx - baseVel.x) / dt;
    const ay = (vy - baseVel.y) / dt;
    baseVel.set(vx, vy);
    baseAcc.lerp(new THREE.Vector2(ax, ay), smoothing(40, dt));

    stepChain(chain, baseAcc.x / CONFIG.wandScale, baseAcc.y / CONFIG.wandScale, dt);
    const atRest = baseVel.lengthSq() < 0.01 && settleChain(chain);

    root.position.set(base.x, base.y, 0);
    seg1.rotation.z = chain.theta[0];
    seg2.rotation.z = chain.theta[1];
    seg3.rotation.z = chain.theta[2];

    // Light perspective cue from the screen position, kept subtle so it does not fight the swing.
    const normX = THREE.MathUtils.clamp(base.x / (viewWidthCm / 2 || 1), -1, 1);
    const normY = THREE.MathUtils.clamp(base.y / (viewHeightCm / 2 || 1), -1, 1);
    const pk = smoothing(10, dt);
    root.rotation.y = lerp(root.rotation.y, normX * 0.25, pk);
    root.rotation.x = lerp(root.rotation.x, -normY * 0.18, pk);

    updateStem(chain);

    // Ring motion on screen.
    const rc = ringCenter(chain);
    ringPos.set(base.x + rc.x * CONFIG.wandScale, base.y + rc.y * CONFIG.wandScale);
    if (!ringPosReady) {
      prevRingPos.copy(ringPos);
      ringPosReady = true;
    }
    ringVel.set((ringPos.x - prevRingPos.x) / dt, (ringPos.y - prevRingPos.y) / dt);
    prevRingPos.copy(ringPos);
    const ringSpeed = hasPointer ? ringVel.length() : 0;

    // The turned ring: its center and the direction its film faces, in world space.
    root.updateMatrixWorld(true);
    ringCenterNode.getWorldPosition(ringWorld);
    ringNormal.set(0, 0, 1).transformDirection(ringCenterNode.matrixWorld);

    // Air pushes through the film on the side the ring moves toward, so the bubble grows out
    // of the opposite face. When the motion turns around, the half-grown bubble is pulled back.
    const through = ringVel.x * ringNormal.x + ringVel.y * ringNormal.y;
    if (Math.abs(through) > CONFIG.slowSpeed * 0.5) {
      const side = through > 0 ? -1 : 1;
      if (side !== filmSide) {
        filmSide = side;
        charge *= 0.3;
        fill *= 0.3;
      }
    }

    // Film inflation and bubble release.
    sinceRelease += dt;
    const speedT = THREE.MathUtils.clamp((ringSpeed - CONFIG.slowSpeed) / (CONFIG.fastSpeed - CONFIG.slowSpeed), 0, 1);
    if (ringSpeed > CONFIG.slowSpeed) {
      speedMix = lerp(speedMix, speedT, smoothing(6, dt));
      charge += ringSpeed * dt;
    } else {
      charge = Math.max(0, charge - dt * 6);
    }

    // Fill follows the charge on a soft spring, so the forming bubble swells smoothly.
    const releaseAt = lerp(CONFIG.slowRelease, CONFIG.fastRelease, speedMix);
    const fillTarget = Math.min(1, charge / releaseAt);
    const fw = 14;
    fillVel += (fw * fw * (fillTarget - fill) - 2 * 0.6 * fw * fillVel) * dt;
    fill = THREE.MathUtils.clamp(fill + fillVel * dt, 0, 1.1);

    // Slow blowing grows a large bubble, fast blowing a medium one.
    const formingR = lerp(forming.slowR, forming.fastR, speedMix);
    const fr = formingR * fill;
    const stretch = 1 + 0.3 * fill;
    // The bubble swells out of the film face, stretched along the film's normal.
    growDir.copy(ringNormal).multiplyScalar(filmSide);
    const formingPos = ringWorld.clone().addScaledVector(growDir, fr * 0.8);
    forming.mesh.visible = fr > 0.03;
    forming.mesh.position.copy(formingPos);
    forming.mesh.quaternion.setFromUnitVectors(X_AXIS, growDir);
    forming.mesh.scale.set(fr * stretch, fr, fr);

    if (charge >= releaseAt && sinceRelease > 0.07 && fill > 0.35) {
      const push = ringSpeed * 0.12;
      spawnBubble(formingPos.x, formingPos.y, formingR, growDir.x * push, growDir.y * push, {
        z: formingPos.z,
        driftZ: growDir.z * push,
        startSize: fill,
        from: forming
      });
      forming = createForming();
      charge = 0;
      fill = 0;
      fillVel = 0;
      sinceRelease = 0;
      filmKick -= 1; // the film snaps back and wobbles
    }

    // The film itself bows slightly toward the forming bubble and jiggles after a release.
    filmKickVel += (-22 * 22 * filmKick - 2 * 0.25 * 22 * filmKickVel) * dt;
    filmKick += filmKickVel * dt;
    shapeFilm(filmSide * (fill * 0.45 + filmKick * 0.35) * FILM_R);

    // Rim beads: grow during a swing, let go when the ring swings back.
    const relX = ringVel.x - baseVel.x;
    const sign = Math.abs(relX) > 1.5 ? Math.sign(relX) : 0;
    if (sign !== 0) {
      if (swingSign !== 0 && sign !== swingSign) {
        releaseBeads(ringVel.x, ringVel.y);
        if (swingPeak > 6) {
          const strength = THREE.MathUtils.clamp(swingPeak / 40, 0, 1);
          const n = 1 + Math.floor(Math.random() * (1 + strength * 2));
          for (let i = 0; i < n; i++) addBead(strength);
        }
        swingPeak = 0;
      }
      swingSign = sign;
    }
    swingPeak = Math.max(swingPeak, Math.abs(relX));
    if (atRest) {
      swingSign = 0;
      swingPeak = 0;
    }

    for (const b of beads) {
      b.age += dt;
      const g = Math.min(1, b.age / 0.18);
      b.mesh.scale.setScalar(Math.max(0.001, b.localR * g));
    }

    wandSoapTex.rotation += dt * 0.22;
    iridescenceMap.offset.x = (iridescenceMap.offset.x + dt * 0.04) % 1;
    iridescenceMap.offset.y = (iridescenceMap.offset.y + dt * 0.03) % 1;

    // Bubble flight
    for (let i = bubbles.length - 1; i >= 0; i--) {
      const b = bubbles[i];
      b.age += dt;
      b.baseX += b.driftX * dt;
      b.baseY += (b.riseSpeed + b.driftY) * dt;
      const drag = Math.exp(-2.5 * dt);
      b.driftX *= drag;
      b.driftY *= drag;

      b.baseZ += b.driftZ * dt;
      b.size = Math.min(1, b.size + dt / 0.22);
      const currentR = b.radius * b.size;

      // The orbit fades in from zero so a bubble leaves the ring without jumping.
      const theta = b.phase + b.age * b.orbitSpeed;
      const orbitIn = Math.min(1, b.age * 1.5);
      const currentOrbit = b.orbitRadius * (0.65 + 0.35 * Math.min(1, b.age * 0.6)) * orbitIn;
      const x = b.baseX + (Math.cos(theta) - Math.cos(b.phase)) * currentOrbit;
      const z = b.baseZ + (Math.sin(theta) - Math.sin(b.phase)) * currentOrbit * 0.72;
      const y = b.baseY;
      b.mesh.position.set(x, y, z);

      const wob = Math.sin(b.age * b.wobbleFreq) * 0.045;
      b.mesh.scale.set(currentR * (1 + wob), currentR * (1 - wob * 0.8), currentR * (1 + wob * 0.5));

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
        d.vy -= 9.5 * S * dt;
        d.mesh.position.x += d.vx * dt;
        d.mesh.position.y += d.vy * dt;
        d.mesh.position.z += d.vz * dt;
        d.mat.opacity = Math.max(0, 0.85 * (1 - t));
      }
    }

    renderer.render(scene, camera);
  }

  root.position.set(base.x, base.y, 0);
  updateStem(chain);
  animate();

  return { setPointer };
}
