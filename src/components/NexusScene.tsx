import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { ChevronDown, ChevronUp, Maximize2, Minimize2, RotateCcw } from 'lucide-react';

type LightingPreset = 'studio' | 'navy' | 'dusk';
type CameraPreset = 'hero' | 'top' | 'detail' | 'orbit';
type FinishPreset = 'blue' | 'gold' | 'emerald';

const FINISH_COLORS: Record<
  FinishPreset,
  { core: number; emissive: number; ring: number; metal: number; label: string; swatch: string }
> = {
  blue: {
    core: 0x1769e8,
    emissive: 0x48c6ef,
    ring: 0xd9e6f6,
    metal: 0x1f3654,
    label: 'BHARVIX Blue',
    swatch: '#1769e8',
  },
  gold: {
    core: 0xd4a843,
    emissive: 0xf4c96b,
    ring: 0xf5e5be,
    metal: 0x202836,
    label: 'Brushed Gold',
    swatch: '#d4a843',
  },
  emerald: {
    core: 0x0f9f78,
    emissive: 0x45e3b8,
    ring: 0xcff5ea,
    metal: 0x132b2d,
    label: 'Emerald Alloy',
    swatch: '#0f9f78',
  },
};

const LIGHTING_PRESETS: Record<
  LightingPreset,
  {
    bg: number;
    fogDensity: number;
    keyColor: number;
    keyIntensity: number;
    hemiSky: number;
    hemiGround: number;
    hemiIntensity: number;
    rimColor: number;
    rimIntensity: number;
    exposure: number;
    floorColor: number;
    label: string;
  }
> = {
  studio: {
    bg: 0xeaf2fb,
    fogDensity: 0.032,
    keyColor: 0xfff5e4,
    keyIntensity: 2.6,
    hemiSky: 0xd4e8ff,
    hemiGround: 0x62738a,
    hemiIntensity: 1.05,
    rimColor: 0x48c6ef,
    rimIntensity: 1.3,
    exposure: 1.08,
    floorColor: 0xdfe9f5,
    label: 'Studio Day',
  },
  navy: {
    bg: 0x08172d,
    fogDensity: 0.036,
    keyColor: 0xdceeff,
    keyIntensity: 2.2,
    hemiSky: 0x2e64b0,
    hemiGround: 0x081426,
    hemiIntensity: 0.9,
    rimColor: 0x48c6ef,
    rimIntensity: 2.0,
    exposure: 1.15,
    floorColor: 0x0c213e,
    label: 'Navy Core',
  },
  dusk: {
    bg: 0x1b1f2e,
    fogDensity: 0.034,
    keyColor: 0xffd7a8,
    keyIntensity: 2.5,
    hemiSky: 0x8ea9d9,
    hemiGround: 0x2a2433,
    hemiIntensity: 0.95,
    rimColor: 0xf7a25c,
    rimIntensity: 1.6,
    exposure: 1.1,
    floorColor: 0x222738,
    label: 'Warm Dusk',
  },
};

const CAMERA_PRESETS: Record<CameraPreset, { pos: [number, number, number]; target: [number, number, number] }> = {
  hero: { pos: [5.4, 3.6, 6.2], target: [0, 1.85, 0] },
  top: { pos: [0.1, 8.8, 3.2], target: [0, 1.5, 0] },
  detail: { pos: [2.6, 2.35, 3.0], target: [0, 2.1, 0] },
  orbit: { pos: [-5.8, 3.2, 5.2], target: [0, 1.85, 0] },
};

// Reusable scratch objects outside animation loop (zero per-frame GC)
const _vec3 = new THREE.Vector3();
const _targetPos = new THREE.Vector3();
const _targetLook = new THREE.Vector3();
const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

function createBrushedMetalTexture(baseHex: string, streakAlpha: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 650; i++) {
    const y = (i * 19) % 256;
    const len = 35 + ((i * 73) % 180);
    const x = (i * 41) % 256;
    const light = i % 2 === 0;
    ctx.strokeStyle = light
      ? `rgba(255,255,255,${streakAlpha})`
      : `rgba(0,0,0,${streakAlpha * 1.15})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + len, y);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 124);
  grad.addColorStop(0, 'rgba(7, 26, 53, 0.52)');
  grad.addColorStop(0.45, 'rgba(7, 26, 53, 0.22)');
  grad.addColorStop(1, 'rgba(7, 26, 53, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(canvas);
  return tex;
}

function createCircuitFloorTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#dde7f2';
  ctx.fillRect(0, 0, 512, 512);

  ctx.strokeStyle = 'rgba(23, 105, 232, 0.12)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 512; i += 32) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 512);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(512, i);
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(23, 105, 232, 0.24)';
  ctx.lineWidth = 2;
  ctx.strokeRect(64, 64, 384, 384);
  ctx.beginPath();
  ctx.arc(256, 256, 120, 0, Math.PI * 2);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 8);
  return tex;
}

function createBMonolithGeometry(): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.46, -0.62);
  shape.lineTo(0.14, -0.62);
  shape.bezierCurveTo(0.56, -0.62, 0.62, -0.08, 0.25, 0.02);
  shape.bezierCurveTo(0.54, 0.14, 0.5, 0.62, 0.08, 0.62);
  shape.lineTo(-0.46, 0.62);
  shape.closePath();

  const upperHole = new THREE.Path();
  upperHole.moveTo(-0.14, 0.15);
  upperHole.lineTo(0.06, 0.15);
  upperHole.bezierCurveTo(0.24, 0.15, 0.24, 0.39, 0.06, 0.39);
  upperHole.lineTo(-0.14, 0.39);
  upperHole.closePath();
  shape.holes.push(upperHole);

  const lowerHole = new THREE.Path();
  lowerHole.moveTo(-0.14, -0.39);
  lowerHole.lineTo(0.12, -0.39);
  lowerHole.bezierCurveTo(0.32, -0.39, 0.32, -0.1, 0.12, -0.1);
  lowerHole.lineTo(-0.14, -0.1);
  lowerHole.closePath();
  shape.holes.push(lowerHole);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.28,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.04,
    bevelSegments: 4,
    curveSegments: 24,
  });
  geo.center();
  return geo;
}

export function NexusScene() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [lighting, setLighting] = useState<LightingPreset>('navy');
  const [finish, setFinish] = useState<FinishPreset>('blue');
  const [exploded, setExploded] = useState(0);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('hero');
  const [dockOpen, setDockOpen] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);

  const stateRef = useRef({
    lighting: 'navy' as LightingPreset,
    finish: 'blue' as FinishPreset,
    exploded: 0,
    cameraPreset: 'hero' as CameraPreset,
    transitionActive: false,
    autoOrbit: true,
  });

  useEffect(() => {
    stateRef.current.lighting = lighting;
  }, [lighting]);

  useEffect(() => {
    stateRef.current.finish = finish;
  }, [finish]);

  useEffect(() => {
    stateRef.current.exploded = exploded;
  }, [exploded]);

  const applyCameraPreset = (preset: CameraPreset) => {
    setCameraPreset(preset);
    stateRef.current.cameraPreset = preset;
    stateRef.current.transitionActive = true;
    stateRef.current.autoOrbit = preset === 'orbit';
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 'h' && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) {
        setDockOpen((prev) => !prev);
      }
      if (e.key === 'Escape' && fullscreen) {
        setFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [fullscreen]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    // Detect software WebGL strictly for rendering cost
    const isSoftwareGl = (() => {
      const probe = document.createElement('canvas').getContext('webgl2');
      if (!probe) return true;
      const ext = probe.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
      const gpu = String(probe.getParameter(param));
      probe.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = LIGHTING_PRESETS.navy.exposure;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(container.clientWidth, container.clientHeight);
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(LIGHTING_PRESETS.navy.bg);
    const fog = new THREE.FogExp2(LIGHTING_PRESETS.navy.bg, LIGHTING_PRESETS.navy.fogDensity);
    scene.fog = fog;

    const camera = new THREE.PerspectiveCamera(
      42,
      Math.max(container.clientWidth, 1) / Math.max(container.clientHeight, 1),
      0.1,
      80,
    );
    camera.position.set(...CAMERA_PRESETS.hero.pos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...CAMERA_PRESETS.hero.target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.minDistance = 2.6;
    controls.maxDistance = 14;
    controls.maxPolarAngle = Math.PI * 0.485;
    controls.update();

    controls.addEventListener('start', () => {
      stateRef.current.transitionActive = false;
      stateRef.current.autoOrbit = false;
    });

    // Studio RoomEnvironment reflection map on every device
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmremGenerator.dispose();

    // Lighting rig: warm directional key + cool hemisphere fill + rim + softboxes
    const keyLight = new THREE.DirectionalLight(
      LIGHTING_PRESETS.navy.keyColor,
      LIGHTING_PRESETS.navy.keyIntensity,
    );
    keyLight.position.set(6, 9, 5);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.left = -7;
    keyLight.shadow.camera.right = 7;
    keyLight.shadow.camera.top = 7;
    keyLight.shadow.camera.bottom = -7;
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 26;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const hemiLight = new THREE.HemisphereLight(
      LIGHTING_PRESETS.navy.hemiSky,
      LIGHTING_PRESETS.navy.hemiGround,
      LIGHTING_PRESETS.navy.hemiIntensity,
    );
    scene.add(hemiLight);

    const rimLight = new THREE.DirectionalLight(
      LIGHTING_PRESETS.navy.rimColor,
      LIGHTING_PRESETS.navy.rimIntensity,
    );
    rimLight.position.set(-6, 5, -5);
    scene.add(rimLight);

    const rectLights: THREE.RectAreaLight[] = [];
    if (!isSoftwareGl) {
      RectAreaLightUniformsLib.init();
      const softbox = new THREE.RectAreaLight(0xffffff, 2.2, 5, 2.5);
      softbox.position.set(4.5, 4.2, -3.5);
      softbox.lookAt(0, 1.8, 0);
      scene.add(softbox);
      rectLights.push(softbox);
    }

    // Procedural Textures
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const metalBump = createBrushedMetalTexture('#808080', 0.14);
    metalBump.anisotropy = maxAniso;
    const metalRough = createBrushedMetalTexture('#555555', 0.16);
    metalRough.anisotropy = maxAniso;
    const floorTex = createCircuitFloorTexture();
    floorTex.anisotropy = maxAniso;
    const contactTex = createContactShadowTexture();

    // Extended Ground Floor + Contact Shadow
    const floorGeo = new THREE.CircleGeometry(45, 64);
    const floorMat = new THREE.MeshStandardMaterial({
      color: LIGHTING_PRESETS.navy.floorColor,
      map: floorTex,
      roughness: 0.72,
      metalness: 0.12,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const shadowPlaneGeo = new THREE.PlaneGeometry(5.8, 5.8);
    const shadowPlaneMat = new THREE.MeshBasicMaterial({
      map: contactTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.65,
    });
    const shadowPlane = new THREE.Mesh(shadowPlaneGeo, shadowPlaneMat);
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = 0.015;
    scene.add(shadowPlane);

    // =====================================
    // COMPOSITE 11-PART PROCEDURAL SCULPTURE
    // Pivot sits flush at bottom-center (Y = 0)
    // =====================================
    const monument = new THREE.Group();
    scene.add(monument);

    const baseStoneMat = new THREE.MeshStandardMaterial({
      color: 0x16263d,
      roughness: 0.82,
      metalness: 0.1,
    });
    const darkAlloyMat = new THREE.MeshStandardMaterial({
      color: FINISH_COLORS.blue.metal,
      roughness: 0.34,
      metalness: 0.88,
      bumpMap: metalBump,
      bumpScale: 0.015,
    });
    const ringMetalMat = new THREE.MeshPhysicalMaterial({
      color: FINISH_COLORS.blue.ring,
      roughness: 0.2,
      metalness: 0.94,
      anisotropy: 0.75,
      roughnessMap: metalRough,
    });
    const coreMat = new THREE.MeshPhysicalMaterial({
      color: FINISH_COLORS.blue.core,
      roughness: 0.16,
      metalness: 0.84,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
      bumpMap: metalBump,
      bumpScale: 0.01,
    });
    const emissiveMat = new THREE.MeshStandardMaterial({
      color: FINISH_COLORS.blue.emissive,
      emissive: FINISH_COLORS.blue.emissive,
      emissiveIntensity: 1.75,
      roughness: 0.2,
      metalness: 0.15,
    });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0xcbe8ff,
      roughness: 0.08,
      metalness: 0.0,
      transmission: isSoftwareGl ? 0 : 0.82,
      transparent: true,
      opacity: isSoftwareGl ? 0.2 : 0.92,
      ior: 1.52,
      thickness: 0.6,
      clearcoat: 1.0,
      depthWrite: false,
    });

    // Part 1: Octagonal beveled base plinth
    const octShape = new THREE.Shape();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const r = 1.9;
      if (i === 0) octShape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else octShape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    octShape.closePath();
    const baseGeo = new THREE.ExtrudeGeometry(octShape, {
      depth: 0.22,
      bevelEnabled: true,
      bevelThickness: 0.05,
      bevelSize: 0.06,
      bevelSegments: 2,
    });
    baseGeo.rotateX(-Math.PI / 2);
    const baseMesh = new THREE.Mesh(baseGeo, baseStoneMat);
    baseMesh.position.y = 0.05;
    baseMesh.castShadow = true;
    baseMesh.receiveShadow = true;
    monument.add(baseMesh);

    // Part 2: Turned collar tier (LatheGeometry)
    const lathePts = [
      new THREE.Vector2(1.42, 0.0),
      new THREE.Vector2(1.38, 0.12),
      new THREE.Vector2(1.18, 0.22),
      new THREE.Vector2(1.06, 0.34),
      new THREE.Vector2(0.0, 0.34),
    ];
    const collarGeo = new THREE.LatheGeometry(lathePts, 48);
    const collarMesh = new THREE.Mesh(collarGeo, darkAlloyMat);
    collarMesh.position.y = 0.32;
    collarMesh.castShadow = true;
    collarMesh.receiveShadow = true;
    monument.add(collarMesh);

    // Part 3: Recessed glowing energy ring
    const energyRingGeo = new THREE.TorusGeometry(1.16, 0.032, 16, 64);
    const energyRing = new THREE.Mesh(energyRingGeo, emissiveMat);
    energyRing.rotation.x = Math.PI / 2;
    energyRing.position.y = 0.56;
    monument.add(energyRing);

    // Part 4: Three beveled architectural pylons
    const pylonShape = new THREE.Shape();
    pylonShape.moveTo(-0.18, 0);
    pylonShape.lineTo(0.18, 0);
    pylonShape.lineTo(0.11, 1.35);
    pylonShape.lineTo(-0.08, 1.55);
    pylonShape.closePath();
    const pylonGeo = new THREE.ExtrudeGeometry(pylonShape, {
      depth: 0.08,
      bevelEnabled: true,
      bevelThickness: 0.015,
      bevelSize: 0.015,
      bevelSegments: 2,
    });
    pylonGeo.center();
    const pylonGroup = new THREE.Group();
    pylonGroup.position.y = 1.2;
    const pylonMeshes: THREE.Mesh[] = [];
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(pylonGeo, darkAlloyMat);
      const angle = (i / 3) * Math.PI * 2;
      m.position.set(Math.cos(angle) * 1.12, 0, Math.sin(angle) * 1.12);
      m.rotation.y = -angle + Math.PI / 2;
      m.castShadow = true;
      m.receiveShadow = true;
      pylonGroup.add(m);
      pylonMeshes.push(m);
    }
    monument.add(pylonGroup);

    // Part 5: Extruded "B" Emblem Monolith Core
    const coreGroup = new THREE.Group();
    coreGroup.position.y = 2.02;
    const bGeo = createBMonolithGeometry();
    const bMesh = new THREE.Mesh(bGeo, coreMat);
    bMesh.castShadow = true;
    coreGroup.add(bMesh);
    monument.add(coreGroup);

    // Part 6: Outer gyroscopic meridian ring
    const outerRingGroup = new THREE.Group();
    outerRingGroup.position.y = 2.02;
    const outerRingGeo = new THREE.TorusGeometry(1.42, 0.055, 20, 72);
    const outerRingMesh = new THREE.Mesh(outerRingGeo, ringMetalMat);
    outerRingMesh.castShadow = true;
    outerRingGroup.add(outerRingMesh);

    // Part 7: Six machined sensor pods around outer ring
    const podPts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.09, 0.02),
      new THREE.Vector2(0.08, 0.1),
      new THREE.Vector2(0.04, 0.14),
      new THREE.Vector2(0.0, 0.14),
    ];
    const podGeo = new THREE.LatheGeometry(podPts, 18);
    const lensGeo = new THREE.SphereGeometry(0.042, 12, 12);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const pod = new THREE.Mesh(podGeo, darkAlloyMat);
      pod.position.set(Math.cos(a) * 1.42, Math.sin(a) * 1.42, 0);
      pod.rotation.z = a - Math.PI / 2;
      outerRingGroup.add(pod);

      const lens = new THREE.Mesh(lensGeo, emissiveMat);
      lens.position.set(Math.cos(a) * 1.54, Math.sin(a) * 1.54, 0);
      outerRingGroup.add(lens);
    }
    monument.add(outerRingGroup);

    // Part 8: Inner counter-rotating orbital ring
    const innerRingGroup = new THREE.Group();
    innerRingGroup.position.y = 2.02;
    const innerRingGeo = new THREE.TorusGeometry(1.06, 0.032, 16, 64);
    const innerRingMesh = new THREE.Mesh(innerRingGeo, emissiveMat);
    innerRingGroup.add(innerRingMesh);
    monument.add(innerRingGroup);

    // Part 9: Overhead harmonic crown wave ring (TubeGeometry)
    const crownPts: THREE.Vector3[] = [];
    for (let i = 0; i <= 64; i++) {
      const t = (i / 64) * Math.PI * 2;
      crownPts.push(new THREE.Vector3(Math.cos(t) * 0.92, Math.sin(t * 4) * 0.09, Math.sin(t) * 0.92));
    }
    const crownCurve = new THREE.CatmullRomCurve3(crownPts, true);
    const crownGeo = new THREE.TubeGeometry(crownCurve, 96, 0.028, 12, true);
    const crownMesh = new THREE.Mesh(crownGeo, ringMetalMat);
    crownMesh.position.y = 3.45;
    crownMesh.castShadow = true;
    monument.add(crownMesh);

    // Part 10: Translucent sapphire protective dome shell
    const domeGeo = new THREE.SphereGeometry(1.22, 36, 28);
    const domeMesh = new THREE.Mesh(domeGeo, glassMat);
    domeMesh.position.y = 2.02;
    domeMesh.renderOrder = 5;
    monument.add(domeMesh);

    // Instanced orbiting data nodes (64 items > 20 threshold)
    const nodeCount = 64;
    const nodeGeo = new THREE.OctahedronGeometry(0.055, 0);
    const nodeMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.25,
      metalness: 0.72,
      emissive: 0x48c6ef,
      emissiveIntensity: 0.35,
    });
    const nodeMesh = new THREE.InstancedMesh(nodeGeo, nodeMat, nodeCount);
    const nodeParams = Array.from({ length: nodeCount }, (_, i) => {
      const angle = (i / nodeCount) * Math.PI * 2;
      const radius = 2.4 + (i % 5) * 0.42;
      const height = 0.75 + ((i * 37) % 100) / 30;
      const scale = 0.85 + ((i * 17) % 30) / 100; // ±15%
      const speed = (i % 2 === 0 ? 1 : -1) * (0.14 + (i % 4) * 0.04);
      _color.setHSL(0.55 + (i % 6) * 0.015, 0.82, 0.62);
      nodeMesh.setColorAt(i, _color);
      return { angle, radius, height, scale, speed };
    });
    if (nodeMesh.instanceColor) nodeMesh.instanceColor.needsUpdate = true;
    nodeMesh.frustumCulled = false;
    scene.add(nodeMesh);

    let currentExplode = 0;
    let lastTime = performance.now();
    let elapsed = 0;
    let frameId = 0;
    let disposed = false;

    const handleResize = () => {
      if (!container || disposed) return;
      const w = Math.max(container.clientWidth, 1);
      const h = Math.max(container.clientHeight, 1);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', handleResize);
    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function applyStateTargets(dt: number) {
      const s = stateRef.current;
      const lp = LIGHTING_PRESETS[s.lighting];
      const fp = FINISH_COLORS[s.finish];

      const damp = 1 - Math.exp(-5.5 * dt);
      fog.color.lerp(_color.setHex(lp.bg), damp);
      (scene.background as THREE.Color).copy(fog.color);
      fog.density = THREE.MathUtils.lerp(fog.density, lp.fogDensity, damp);
      keyLight.color.lerp(_color.setHex(lp.keyColor), damp);
      keyLight.intensity = THREE.MathUtils.lerp(keyLight.intensity, lp.keyIntensity, damp);
      hemiLight.color.lerp(_color.setHex(lp.hemiSky), damp);
      hemiLight.groundColor.lerp(_color.setHex(lp.hemiGround), damp);
      hemiLight.intensity = THREE.MathUtils.lerp(hemiLight.intensity, lp.hemiIntensity, damp);
      rimLight.color.lerp(_color.setHex(lp.rimColor), damp);
      rimLight.intensity = THREE.MathUtils.lerp(rimLight.intensity, lp.rimIntensity, damp);
      renderer.toneMappingExposure = THREE.MathUtils.lerp(renderer.toneMappingExposure, lp.exposure, damp);
      floorMat.color.lerp(_color.setHex(lp.floorColor), damp);

      coreMat.color.lerp(_color.setHex(fp.core), damp);
      darkAlloyMat.color.lerp(_color.setHex(fp.metal), damp);
      ringMetalMat.color.lerp(_color.setHex(fp.ring), damp);
      emissiveMat.color.lerp(_color.setHex(fp.emissive), damp);
      emissiveMat.emissive.lerp(_color.setHex(fp.emissive), damp);
      nodeMat.emissive.lerp(_color.setHex(fp.emissive), damp);

      currentExplode = THREE.MathUtils.lerp(currentExplode, s.exploded, 1 - Math.exp(-6.5 * dt));

      // Smooth exploded-view separation
      coreGroup.position.y = 2.02 + currentExplode * 0.52;
      outerRingGroup.scale.setScalar(1 + currentExplode * 0.34);
      innerRingGroup.scale.setScalar(1 + currentExplode * 0.2);
      crownMesh.position.y = 3.45 + currentExplode * 0.9;
      domeMesh.position.y = 2.02 + currentExplode * 0.78;
      domeMesh.scale.setScalar(1 + currentExplode * 0.25);
      energyRing.position.y = 0.56 + currentExplode * 0.16;
      collarMesh.position.y = 0.32 + currentExplode * 0.08;
      pylonMeshes.forEach((m, i) => {
        const a = (i / 3) * Math.PI * 2;
        const r = 1.12 + currentExplode * 0.58;
        m.position.set(Math.cos(a) * r, currentExplode * 0.18, Math.sin(a) * r);
      });

      // Smooth scripted camera transitions
      if (s.transitionActive) {
        const cp = CAMERA_PRESETS[s.cameraPreset];
        _targetPos.set(cp.pos[0], cp.pos[1], cp.pos[2]);
        _targetLook.set(cp.target[0], cp.target[1], cp.target[2]);
        camera.position.lerp(_targetPos, 1 - Math.exp(-4.5 * dt));
        controls.target.lerp(_targetLook, 1 - Math.exp(-4.5 * dt));
        if (camera.position.distanceTo(_targetPos) < 0.04) {
          s.transitionActive = false;
        }
      } else if (s.autoOrbit) {
        const offset = _vec3.copy(camera.position).sub(controls.target);
        const angle = dt * 0.18;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        const nx = offset.x * cos - offset.z * sin;
        const nz = offset.x * sin + offset.z * cos;
        offset.x = nx;
        offset.z = nz;
        camera.position.copy(controls.target).add(offset);
      }
    }

    function tick() {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;
      elapsed += dt;

      applyStateTargets(dt);

      // Gentle mechanical kinematics
      coreGroup.rotation.y = Math.sin(elapsed * 0.45) * 0.35 + elapsed * 0.32;
      outerRingGroup.rotation.x = Math.PI * 0.18 + Math.sin(elapsed * 0.38) * 0.18;
      outerRingGroup.rotation.y = elapsed * 0.25;
      innerRingGroup.rotation.x = Math.PI * 0.42;
      innerRingGroup.rotation.z = -elapsed * 0.48;
      crownMesh.rotation.y = -elapsed * 0.22;

      for (let i = 0; i < nodeCount; i++) {
        const p = nodeParams[i];
        const a = p.angle + elapsed * p.speed;
        _dummy.position.set(
          Math.cos(a) * p.radius,
          p.height + Math.sin(elapsed * 0.9 + i) * 0.18,
          Math.sin(a) * p.radius,
        );
        _dummy.rotation.set(elapsed * 0.5 + i, elapsed * 0.7, 0);
        _dummy.scale.setScalar(p.scale);
        _dummy.updateMatrix();
        nodeMesh.setMatrixAt(i, _dummy.matrix);
      }
      nodeMesh.instanceMatrix.needsUpdate = true;

      controls.update();
      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', handleResize);
      resizeObserver.disconnect();
      controls.dispose();
      floorGeo.dispose();
      floorMat.dispose();
      shadowPlaneGeo.dispose();
      shadowPlaneMat.dispose();
      baseGeo.dispose();
      baseStoneMat.dispose();
      collarGeo.dispose();
      darkAlloyMat.dispose();
      energyRingGeo.dispose();
      pylonGeo.dispose();
      bGeo.dispose();
      coreMat.dispose();
      outerRingGeo.dispose();
      ringMetalMat.dispose();
      podGeo.dispose();
      lensGeo.dispose();
      innerRingGeo.dispose();
      emissiveMat.dispose();
      crownGeo.dispose();
      domeGeo.dispose();
      glassMat.dispose();
      nodeGeo.dispose();
      nodeMat.dispose();
      metalBump.dispose();
      metalRough.dispose();
      floorTex.dispose();
      contactTex.dispose();
      envTex.dispose();
      rectLights.forEach((r) => scene.remove(r));
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div
      className={
        fullscreen
          ? 'fixed inset-0 z-50 w-screen h-screen bg-[#08172d]'
          : 'relative w-full h-[78vh] min-h-[520px] max-h-[820px] bg-[#08172d] overflow-hidden'
      }
    >
      {/* Stable WebGL Mount Container */}
      <div ref={mountRef} className="w-full h-full" />

      {/* Minimal Top-Left Badge (no backdrop-filter over WebGL) */}
      <div
        className="absolute top-4 left-4 z-10 rounded-xl px-4 py-2.5 border border-white/15 pointer-events-auto"
        style={{ backgroundColor: 'rgba(7, 26, 53, 0.88)' }}
      >
        <p className="text-[10px] font-extrabold tracking-[0.18em] text-[#48c6ef] uppercase">
          Interactive 3D Core
        </p>
        <h3 className="text-sm font-black text-white leading-tight mt-0.5">
          BHARVIX Digital Nexus
        </h3>
      </div>

      {/* Top-Right Fullscreen Toggle */}
      <button
        type="button"
        onClick={() => setFullscreen((f) => !f)}
        aria-label={fullscreen ? 'Exit full viewport' : 'Expand full viewport'}
        className="absolute top-4 right-4 z-10 inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold text-white border border-white/15 hover:bg-[#1769e8] transition"
        style={{ backgroundColor: 'rgba(7, 26, 53, 0.88)' }}
      >
        {fullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
        {fullscreen ? 'Exit Zen' : 'Full Viewport'}
      </button>

      {/* Collapsible Bottom-Center Control Dock (solid rgba, zero backdrop-filter) */}
      <div className="absolute bottom-5 left-1/2 -translate-x-1/2 z-10 w-[min(900px,94vw)] flex flex-col items-center">
        <button
          type="button"
          onClick={() => setDockOpen((open) => !open)}
          className="mb-1.5 inline-flex items-center gap-1.5 rounded-full px-3.5 py-1 text-[11px] font-bold text-white border border-white/15 hover:bg-[#1769e8] transition"
          style={{ backgroundColor: 'rgba(7, 26, 53, 0.92)' }}
        >
          {dockOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
          {dockOpen ? 'Hide Controls (H)' : 'Show Controls (H)'}
        </button>

        {dockOpen && (
          <div
            className="w-full rounded-2xl border border-white/15 px-4 py-3 text-white shadow-2xl flex flex-wrap items-center justify-between gap-3"
            style={{ backgroundColor: 'rgba(7, 26, 53, 0.92)' }}
          >
            {/* Exploded View Slider */}
            <label className="flex items-center gap-2.5 text-[11px] font-bold text-slate-200 min-w-[170px]">
              <span className="uppercase tracking-wider text-[#48c6ef]">Explode</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={exploded}
                onChange={(e) => setExploded(Number(e.target.value))}
                className="w-24 accent-[#48c6ef] cursor-pointer"
              />
            </label>

            {/* Camera Views */}
            <div className="flex items-center gap-1">
              {(['hero', 'detail', 'top', 'orbit'] as CameraPreset[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => applyCameraPreset(p)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-bold capitalize transition ${
                    cameraPreset === p
                      ? 'bg-[#1769e8] text-white'
                      : 'bg-white/10 text-slate-200 hover:bg-white/20'
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>

            {/* Lighting Presets */}
            <div className="flex items-center gap-1">
              {(['navy', 'studio', 'dusk'] as LightingPreset[]).map((lp) => (
                <button
                  key={lp}
                  type="button"
                  onClick={() => setLighting(lp)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition ${
                    lighting === lp
                      ? 'bg-[#48c6ef] text-[#071a35]'
                      : 'bg-white/10 text-slate-200 hover:bg-white/20'
                  }`}
                >
                  {LIGHTING_PRESETS[lp].label}
                </button>
              ))}
            </div>

            {/* Finish Swatches */}
            <div className="flex items-center gap-1.5">
              {(['blue', 'gold', 'emerald'] as FinishPreset[]).map((f) => (
                <button
                  key={f}
                  type="button"
                  title={FINISH_COLORS[f].label}
                  onClick={() => setFinish(f)}
                  className={`w-6 h-6 rounded-full border-2 transition ${
                    finish === f ? 'border-white scale-110' : 'border-white/30'
                  }`}
                  style={{ backgroundColor: FINISH_COLORS[f].swatch }}
                />
              ))}
              <button
                type="button"
                title="Reset view"
                onClick={() => {
                  setExploded(0);
                  applyCameraPreset('hero');
                }}
                className="ml-1 p-1.5 rounded-md bg-white/10 text-slate-200 hover:bg-white/20 transition"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
