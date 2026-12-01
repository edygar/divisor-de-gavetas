import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { STLLoader } from "three/addons/loaders/STLLoader.js";
import type { Analysis, Connector } from "./geometry.ts";
import { connectorRotation, profiles, type ViewMode } from "./scad.ts";
import { wallMode } from "./model.ts";
import { WALL, wallBounds, wallInset } from "./wall.ts";

type SceneRequest = { analysis: Analysis; mode: ViewMode };

// The scene follows the interface theme (light or dark) through the CSS tokens.
function palette() {
  const styles = getComputedStyle(document.documentElement);
  const dark = styles.colorScheme.includes("dark");
  const token = (name: string, fallback: string) => styles.getPropertyValue(name).trim() || fallback;
  return {
    background: token("--canvas", "#f1f2f4"),
    wall: dark ? "#b9c0c8" : "#d8dce1",
    fitting: dark ? "#7f97b8" : "#5a7396",
    print: dark ? "#aeb6bf" : "#c9ced5",
    label: "#2a3038",
    gridMajor: token("--border-strong", "#b6bcc4"),
    gridMinor: token("--grid-major", "#d5d9de"),
    ground: dark ? "#3a4048" : "#8a929c",
  };
}

function extrude(points: number[][], scale: number, height: number, material: THREE.Material) {
  const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x * scale, y * scale)));
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false });
  return new THREE.Mesh(geometry, material);
}

function quickModel({ analysis, mode }: SceneRequest) {
  const { panels, standaloneConnectors, offsets, wallConnectors, document } = analysis;
  const height = document.settings.height, thickness = document.manufacturing.panelThickness;
  const scale = thickness / profiles.basePanelThickness;
  const root = new THREE.Group();
  const colors = palette();
  const wallMaterial = new THREE.MeshStandardMaterial({ color: colors.wall, roughness: 0.8 });
  const fittingMaterial = new THREE.MeshStandardMaterial({ color: colors.fitting, roughness: 0.7 });
  const lift = (index: number, connector = false) => mode === "assembly" ? 0 : (index % 3 + Number(connector)) * 22;
  function box(length: number, material: THREE.Material) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(length, thickness, height), material);
    mesh.position.set(length / 2, 0, height / 2);
    return mesh;
  }
  function fitting(node: Connector, heightOffset: number) {
    const mesh = extrude(profiles[node.kind], scale, height, fittingMaterial);
    mesh.rotation.z = THREE.MathUtils.degToRad(connectorRotation(node.mask));
    mesh.position.set(node.x, node.y, heightOffset);
    root.add(mesh);
  }
  panels.forEach((panel, index) => {
    const group = new THREE.Group();
    group.position.set(panel.x1, panel.y1, lift(index));
    group.rotation.z = Math.atan2(panel.y2 - panel.y1, panel.x2 - panel.x1);
    const inset = (connected: boolean, wall: boolean) => wall ? wallInset(document.manufacturing) : connected ? profiles.socketAxisInset * scale : 0;
    const start = inset(panel.startConnected, panel.startWall);
    const end = panel.length - inset(panel.endConnected, panel.endWall);
    const tip = extrude(profiles.plateEnd, scale, height, wallMaterial);
    tip.position.x = start;
    const reverse = extrude(profiles.plateEnd, scale, height, wallMaterial);
    reverse.position.x = end;
    reverse.rotation.z = Math.PI;
    group.add(tip, reverse);
    if (end > start) {
      const body = box(end - start, wallMaterial);
      body.position.x += start;
      group.add(body);
    }
    if (panel.length > 10) {
      const canvas = window.document.createElement("canvas");
      canvas.width = 128;
      canvas.height = 64;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.font = "bold 38px sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = colors.label;
        ctx.fillText(panel.id, 64, 32);
        const texture = new THREE.CanvasTexture(canvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        const label = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(16, panel.length * 0.7), Math.min(8, height)),
          new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false }));
        label.rotation.x = Math.PI / 2;
        label.position.set(panel.length / 2, -thickness / 2 - 0.02, Math.min(height / 2, 7));
        group.add(label);
      }
    }
    root.add(group);
  });
  standaloneConnectors.forEach((node, index) => fitting(node, lift(index, true)));
  wallConnectors.forEach((wall, index) => {
    const m = document.manufacturing;
    const { maxX } = wallBounds(m, wall.half);
    const back = wallInset(m) - WALL.plate, bossHalf = 3.1 * scale + WALL.bossWall;
    const shape = new THREE.Shape()
      .moveTo(back, -wall.half).lineTo(back + WALL.plate, -wall.half).lineTo(back + WALL.plate, -bossHalf)
      .lineTo(maxX, -bossHalf).lineTo(maxX, bossHalf).lineTo(back + WALL.plate, bossHalf)
      .lineTo(back + WALL.plate, wall.half).lineTo(back, wall.half).closePath();
    const shapes = [shape];
    if (wallMode(m) === "spring") {
      // Lâmina: arco das pontas da base até ao ápice, que ultrapassa a parede em `preload`.
      const sag = back + WALL.preload, radius = (wall.half ** 2 + sag ** 2) / (2 * sag), cx = radius - WALL.preload;
      const sweep = Math.asin(Math.min(1, wall.half / radius));
      shapes.push(new THREE.Shape()
        .absarc(cx, 0, radius, Math.PI - sweep, Math.PI + sweep, false)
        .absarc(cx, 0, radius - WALL.leaf, Math.PI + sweep, Math.PI - sweep, true));
    }
    const mesh = new THREE.Mesh(new THREE.ExtrudeGeometry(shapes, { depth: height, bevelEnabled: false }), fittingMaterial);
    mesh.rotation.z = THREE.MathUtils.degToRad(wall.rotation);
    mesh.position.set(wall.x, wall.y, lift(index, true));
    root.add(mesh);
  });
  offsets.forEach(({ a, b, length }, index) => {
    const z = lift(index, true);
    fitting(a, z);
    fitting(b, z);
    const bridge = new THREE.Group();
    bridge.position.set(a.x, a.y, z);
    bridge.rotation.z = Math.atan2(b.y - a.y, b.x - a.x);
    bridge.add(box(length, fittingMaterial));
    root.add(bridge);
  });
  return root;
}

function release(root: THREE.Object3D) {
  const materials = new Set<THREE.Material>();
  const geometries = new Set<THREE.BufferGeometry>();
  root.traverse(object => {
    if (object instanceof THREE.Mesh || object instanceof THREE.LineSegments) {
      geometries.add(object.geometry);
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) materials.add(material);
    }
  });
  geometries.forEach(geometry => geometry.dispose());
  materials.forEach(material => {
    if (material instanceof THREE.MeshBasicMaterial) material.map?.dispose();
    material.dispose();
  });
}

export function mountViewer(element: HTMLDivElement, request: SceneRequest, cached?: ArrayBuffer) {
  const { width, depth, height } = request.analysis.document.settings;
  const dimension = Math.max(width, depth, height, 50);
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  const colors = palette();
  renderer.setClearColor(colors.background);
  renderer.domElement.setAttribute("aria-label", "Modelo 3D interativo");
  element.append(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 1, Math.max(0.1, dimension / 1000), dimension * 20);
  camera.up.set(0, 0, 1);
  camera.position.set(dimension * 0.95, -dimension * 1.06, dimension * 0.93);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.maxDistance = dimension * 6;
  controls.target.set(0, 0, Math.min(height / 2, dimension * 0.25));
  controls.update();

  scene.add(new THREE.HemisphereLight("#ffffff", colors.ground, 2.2));
  const light = new THREE.DirectionalLight("#ffffff", 2.3);
  light.position.set(dimension / 2, -dimension, dimension * 2);
  scene.add(light);
  const grid = new THREE.GridHelper(dimension * 1.65, 24, colors.gridMajor, colors.gridMinor);
  grid.rotation.x = Math.PI / 2;
  grid.position.z = -0.5;
  scene.add(grid);

  function center(model: THREE.Object3D) {
    const bounds = new THREE.Box3().setFromObject(model);
    if (bounds.isEmpty()) return;
    const mid = bounds.getCenter(new THREE.Vector3());
    model.position.set(-mid.x, -mid.y, -bounds.min.z);
  }

  let model: THREE.Object3D | undefined;
  function replace(next: THREE.Object3D) {
    if (model) {
      scene.remove(model);
      release(model);
    }
    model = next;
    center(next);
    scene.add(next);
  }
  function refine(stl: ArrayBuffer) {
    const geometry = new STLLoader().parse(stl);
    geometry.computeVertexNormals();
    replace(new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: colors.print, roughness: 0.78 })));
  }
  try {
    if (cached) refine(cached);
    else replace(quickModel(request));
  } catch (error) {
    controls.dispose();
    release(scene);
    renderer.dispose();
    renderer.domElement.remove();
    throw error;
  }

  const resize = () => {
    const w = Math.max(1, element.clientWidth), h = Math.max(1, element.clientHeight);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(element);
  resize();
  renderer.setAnimationLoop(() => {
    controls.update();
    renderer.render(scene, camera);
  });

  return {
    refine,
    dispose() {
      observer.disconnect();
      renderer.setAnimationLoop(null);
      controls.dispose();
      release(scene);
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    },
  };
}
