import { definePlugin } from "@sq/sim-core";
import { Stroke } from "@sq/sim-plugin-build";
import { DETAIL_LAYER, type RenderService } from "@sq/sim-plugin-render";
import { s } from "@sq/sim-schema";
import {
  cameraPosition,
  dot,
  float,
  mix,
  normalize,
  positionWorld,
  reflector,
  sin,
  time,
  uniform,
  uv,
  vec2,
  vec3,
} from "three/tsl";
import * as THREE from "three/webgpu";

const WaterSettings = s.struct({
  /** Mirror the scene in the water (an extra render per pond: high tier only). */
  reflections: s.bool(true, { tiers: { low: false, medium: false } }),
  deep: s.color("#2f5d6a"),
  shallow: s.color("#6f9a94"),
});

/**
 * Most ponds that get a reflection; the rest use the tinted surface. A reflection draws the scene once more (minus
 * the fine detail), so one is the budget.
 */
const MAX_REFLECTIONS = 1;

interface Pond {
  readonly mesh: THREE.Mesh;
  readonly reflection: ReturnType<typeof reflector> | undefined;
  revision: number;
}

export const waterModule = definePlugin({
  settings: WaterSettings,
  setup(ctx) {
    const render = ctx.use<RenderService>("render");
    if (!render) throw new Error('water needs the "render" service');
    const settings = ctx.liveSettings();
    const deep = uniform(new THREE.Color());
    const shallow = uniform(new THREE.Color());
    const strokes = ctx.world.query(Stroke);
    const ponds = new Map<string, Pond>();
    const group = new THREE.Group();
    group.name = "water";
    render.scene.add(group);
    const anchor = { x: render.origin.x, z: render.origin.z };

    /** Looking along the surface shows the sky (or its reflection); looking down shows the water's colour. */
    const fresnel = () => {
      const view = normalize(cameraPosition.sub(positionWorld));
      return float(1)
        .sub(dot(view, vec3(0, 1, 0)).max(0))
        .pow(3);
    };

    const make = (uid: string, eid: number, reflect: boolean): Pond => {
      const { points, params } = ctx.world.get(eid, Stroke);
      const level =
        typeof (params as { level?: unknown }).level === "number" ? (params as { level: number }).level : 0;
      const outline = new THREE.Shape(
        points.map(([x, , z]) => new THREE.Vector2(x - anchor.x, -(z - anchor.z))),
      );
      const geometry = new THREE.ShapeGeometry(outline);
      geometry.rotateX(-Math.PI / 2);
      const material = new THREE.MeshStandardNodeMaterial({
        transparent: true,
        roughness: 0.15,
        metalness: 0,
      });
      const ripple = sin(uv().x.mul(9).add(time.mul(1.3)))
        .mul(sin(uv().y.mul(7).sub(time)))
        .mul(0.01);
      // Updated once per frame (not per render pass), drawn without grass and small details.
      const reflection = reflect ? reflector({ resolutionScale: 0.35, bounces: false }) : undefined;
      reflection?.reflector.getVirtualCamera(render.camera).layers.disable(DETAIL_LAYER);
      const body = mix(shallow, deep, float(0.7));
      if (reflection) {
        reflection.uvNode = reflection.uvNode?.add(vec2(ripple, ripple)) ?? null;
        material.colorNode = mix(body, reflection.rgb, fresnel().mul(0.8).add(0.15));
        reflection.target.rotateX(-Math.PI / 2);
      } else {
        material.colorNode = mix(body, vec3(0.86, 0.9, 0.92), fresnel().mul(0.6));
      }
      material.opacityNode = float(0.88);
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.y = level;
      mesh.renderOrder = 2;
      if (reflection) mesh.add(reflection.target);
      mesh.name = `water ${uid}`;
      group.add(mesh);
      return { mesh, reflection, revision: ctx.world.store(Stroke).revision[eid] ?? 0 };
    };

    const drop = (uid: string) => {
      const pond = ponds.get(uid);
      if (!pond) return;
      group.remove(pond.mesh);
      pond.mesh.geometry.dispose();
      (pond.mesh.material as THREE.Material).dispose();
      pond.reflection?.dispose?.();
      ponds.delete(uid);
    };

    const seen = new Set<string>();
    ctx.addSystem({
      name: "ponds",
      phase: "render",
      order: 110,
      run: () => {
        deep.value.set(settings.deep);
        shallow.value.set(settings.shallow);
        seen.clear();
        const families = ctx.world.store(Stroke).family;
        const revisions = ctx.world.store(Stroke).revision;
        const list = strokes.entities();
        let reflecting = 0;
        for (let i = 0; i < list.length; i++) {
          const eid = list[i] ?? 0;
          if (families[eid] !== "pond") continue;
          const uid = ctx.world.uidOf(eid);
          seen.add(uid);
          const existing = ponds.get(uid);
          const reflect = settings.reflections && reflecting < MAX_REFLECTIONS;
          if (reflect) reflecting++;
          if (existing && existing.revision === revisions[eid] && Boolean(existing.reflection) === reflect)
            continue;
          drop(uid);
          ponds.set(uid, make(uid, eid, reflect));
        }
        for (const uid of ponds.keys()) if (!seen.has(uid)) drop(uid);
      },
    });
    const stopOrigin = render.onOriginMove((dx, dz) => {
      group.position.x -= dx;
      group.position.z -= dz;
    });

    return () => {
      stopOrigin();
      for (const uid of [...ponds.keys()]) drop(uid);
      render.scene.remove(group);
    };
  },
});
