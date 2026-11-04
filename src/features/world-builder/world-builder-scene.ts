import {
  Color,
  DirectionalLight,
  Fog,
  GridHelper,
  Group,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
} from "three";
import { createDefaultCameraPose, createWorldBuilderPalette } from "./world-builder-config";

export interface WorldBuilderScene {
  resize(): void;
  render(elapsedSeconds: number): void;
  dispose(): void;
}

interface CanvasSize {
  width: number;
  height: number;
}

function readCanvasSize(canvas: HTMLCanvasElement): CanvasSize {
  return {
    width: Math.max(1, Math.floor(canvas.clientWidth)),
    height: Math.max(1, Math.floor(canvas.clientHeight)),
  };
}

export function createWorldBuilderScene(canvas: HTMLCanvasElement): WorldBuilderScene {
  const palette = createWorldBuilderPalette();
  const pose = createDefaultCameraPose();

  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = SRGBColorSpace;

  const scene = new Scene();
  scene.background = new Color(palette.background);
  scene.fog = new Fog(palette.fog, 45, 220);

  const camera = new PerspectiveCamera(pose.fov, 1, pose.near, pose.far);
  camera.position.set(...pose.position);
  camera.lookAt(new Vector3(...pose.lookAt));

  const root = new Group();
  scene.add(root);

  const ground = new Mesh(
    new PlaneGeometry(240, 240, 1, 1),
    new MeshStandardMaterial({ color: palette.ground, metalness: 0.05, roughness: 0.9 }),
  );
  ground.rotation.x = -Math.PI / 2;
  root.add(ground);

  const grid = new GridHelper(240, 48, 0x64748b, 0x475569);
  grid.position.y = 0.01;
  root.add(grid);

  const hemi = new HemisphereLight(palette.hemiSky, palette.hemiGround, 0.55);
  scene.add(hemi);

  const key = new DirectionalLight(palette.keyLight, 1.0);
  key.position.set(32, 48, 20);
  scene.add(key);

  const fill = new DirectionalLight(palette.fillLight, 0.45);
  fill.position.set(-24, 20, -28);
  scene.add(fill);

  const resize = () => {
    const { width, height } = readCanvasSize(canvas);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
  };

  resize();

  return {
    resize,
    render(elapsedSeconds) {
      const angle = elapsedSeconds * 0.12;
      key.position.x = Math.cos(angle) * 32;
      key.position.z = Math.sin(angle) * 20;
      renderer.render(scene, camera);
    },
    dispose() {
      renderer.dispose();
      ground.geometry.dispose();
      ground.material.dispose();
      scene.clear();
    },
  };
}
