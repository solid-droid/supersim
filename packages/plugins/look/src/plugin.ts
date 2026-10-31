import { definePlugin } from "@sq/sim-core";
import type { RenderService } from "@sq/sim-plugin-render";
import { s } from "@sq/sim-schema";
import { bloom } from "three/addons/tsl/display/BloomNode.js";
import { fxaa } from "three/addons/tsl/display/FXAANode.js";
import { ao } from "three/addons/tsl/display/GTAONode.js";
import { pixelationPass } from "three/addons/tsl/display/PixelationPassNode.js";
import { sharpen } from "three/addons/tsl/display/SharpenNode.js";
import { smaa } from "three/addons/tsl/display/SMAANode.js";
import { traa } from "three/addons/tsl/display/TRAANode.js";
import {
  dot,
  float,
  length,
  mix,
  mrt,
  normalView,
  output,
  pass,
  renderOutput,
  screenUV,
  smoothstep,
  uniform,
  vec3,
  vec4,
  velocity,
} from "three/tsl";
import * as THREE from "three/webgpu";

/** The Look (plan §3.4): what the post stack does. The defaults are the cozy preset. */
const LookSettings = s.struct({
  /**
   * Smoothing jagged edges. taa: blends slightly shifted frames, smooth and crisp like Tiny Glade (fast-moving
   * animals may smear a touch); smaa: finds edges and smooths only those; fxaa: cheapest, softens everything a
   * little; off.
   */
  antialiasing: s.enumOf(["taa", "smaa", "fxaa", "off"], "taa", { tiers: { low: "fxaa", medium: "smaa" } }),
  /** Brings back fine detail that smoothing softens (contrast-adaptive sharpening, from AMD FSR). 0 is off. */
  sharpen: s.float(0.35, { min: 0, max: 1, step: 0.05 }),
  /** Post-processing at all (off on low: the scene is drawn directly). Applies on change. */
  post: s.bool(true, { tiers: { low: false } }),
  /**
   * The style (plan P6.1 reference looks): cozy (Tiny Glade), pixel (chunky pixels with outlines, t3ssel8r),
   * poster (flat low-poly colour bands) or contrast (punchy, dark edges).
   */
  style: s.enumOf(["cozy", "pixel", "poster", "contrast"], "cozy"),
  /** Pixel style: how big a pixel is on screen. */
  pixelSize: s.int(4, { min: 2, max: 12 }),
  /** Soft contact shadows in corners and under things (GTAO, half resolution). */
  ambientOcclusion: s.bool(true, { tiers: { low: false, medium: false } }),
  aoStrength: s.float(0.85, { min: 0, max: 1.5 }),
  /** Glow around bright things: lit windows at night, the sun on pale stone. */
  bloom: s.bool(true, { tiers: { low: false } }),
  bloomStrength: s.float(0.35, { min: 0, max: 2 }),
  bloomThreshold: s.float(0.82, { min: 0, max: 1.5 }),
  exposure: s.float(1, { min: 0.3, max: 2.5 }),
  contrast: s.float(1.05, { min: 0.6, max: 1.6 }),
  saturation: s.float(1.08, { min: 0, max: 2 }),
  /** Warmer (+) or cooler (−) light overall. */
  warmth: s.float(0.05, { min: -0.4, max: 0.4 }),
  vignette: s.float(0.28, { min: 0, max: 1 }),
});

/** Ambient occlusion is full up to AO_NEAR metres from the camera and gone by AO_FAR. */
const AO_NEAR = 18;
const AO_FAR = 45;

/** How each style leans the grade (multiplies contrast and saturation, adds vignette). */
const STYLE_LEAN = {
  cozy: { contrast: 1, saturation: 1, vignette: 0 },
  pixel: { contrast: 1.08, saturation: 1.15, vignette: -0.1 },
  poster: { contrast: 1.15, saturation: 1.3, vignette: -0.15 },
  contrast: { contrast: 1.35, saturation: 0.95, vignette: 0.15 },
} as const;
const POSTER_BANDS = 6;

export const lookModule = definePlugin({
  settings: LookSettings,
  setup(ctx) {
    const render = ctx.use<RenderService>("render");
    if (!render) throw new Error('the look needs the "render" service');
    const { renderer, scene, camera } = render;

    // Uniforms the grade reads: changing a setting is a uniform write, not a shader rebuild.
    const exposure = uniform(1);
    const contrast = uniform(1);
    const saturation = uniform(1);
    const warmth = uniform(0);
    const vignette = uniform(0);
    const aoStrength = uniform(0.85);
    const pipeline: { current: THREE.RenderPipeline | undefined; bloom?: ReturnType<typeof bloom> } = {
      current: undefined,
    };

    const build = () => {
      const settings = ctx.settings().value;
      pipeline.current?.dispose();
      pipeline.current = undefined;
      if (!settings.post) {
        render.setDraw(undefined);
        return;
      }
      // No multisampling in the scene pass (GTAO and TAA read plain depth); edges are smoothed by the chosen pass.
      const pixel = settings.style === "pixel";
      // Pixel art: the scene drawn at a low resolution with crisp outlines from depth and normal edges.
      const scenePass = pixel
        ? pixelationPass(scene, camera, settings.pixelSize, 0.35, 0.45)
        : pass(scene, camera, { samples: 0 });
      const occlude = settings.ambientOcclusion && !pixel;
      // Pixel art keeps its crisp pixels: no temporal smoothing there.
      const temporal = settings.antialiasing === "taa" && !pixel;
      if (occlude || temporal)
        scenePass.setMRT(
          mrt({ output, ...(occlude ? { normal: normalView } : {}), ...(temporal ? { velocity } : {}) }),
        );
      let image: THREE.Node<"vec4"> = pixel
        ? (scenePass as unknown as THREE.Node<"vec4">)
        : scenePass.getTextureNode("output");
      if (occlude) {
        const occlusion = ao(scenePass.getTextureNode("depth"), scenePass.getTextureNode("normal"), camera);
        occlusion.resolutionScale = 0.5;
        occlusion.radius.value = 0.6;
        occlusion.samples.value = 8;
        // Fade AO out with distance: far away it only adds ring artefacts on the ground, never depth.
        const near = smoothstep(AO_FAR, AO_NEAR, scenePass.getViewZNode().negate());
        image = image.mul(mix(float(1), occlusion.getTextureNode().r, aoStrength.mul(near)));
      }
      if (temporal)
        image = traa(
          image,
          scenePass.getTextureNode("depth"),
          scenePass.getTextureNode("velocity"),
          camera,
        ) as unknown as THREE.Node<"vec4">;
      if (settings.bloom) {
        const glow = bloom(image, settings.bloomStrength, 0.4, settings.bloomThreshold);
        pipeline.bloom = glow;
        image = image.add(glow);
      }
      // Grade: exposure, warmth, saturation around luminance, contrast around mid grey, then a soft vignette.
      const exposed = image.rgb.mul(exposure);
      const warmed = exposed.mul(vec3(warmth.mul(0.5).add(1), 1, warmth.mul(-0.5).add(1)));
      const luminance = dot(warmed, vec3(0.2126, 0.7152, 0.0722));
      const saturated = mix(vec3(luminance), warmed, saturation);
      const contrasted = saturated.sub(0.18).mul(contrast).add(0.18).max(0);
      const edge = length(screenUV.sub(0.5)).mul(1.4);
      const vignetted = contrasted.mul(float(1).sub(edge.mul(edge).mul(vignette)));
      // Poster: colours fall into a few flat bands, like a printed travel poster.
      const graded =
        settings.style === "poster"
          ? vignetted.mul(POSTER_BANDS).add(0.5).floor().div(POSTER_BANDS)
          : vignetted;
      const next = new THREE.RenderPipeline(renderer);
      next.outputColorTransform = false;
      const shown = renderOutput(vec4(graded, 1));
      const smoothed: THREE.Node<"vec4"> =
        pixel || settings.antialiasing === "off" || temporal
          ? (shown as unknown as THREE.Node<"vec4">)
          : ((settings.antialiasing === "smaa" ? smaa(shown) : fxaa(shown)) as unknown as THREE.Node<"vec4">);
      // Sharpness 0 is the strongest in RCAS and 2 nearly none: the slider runs the other way.
      next.outputNode =
        settings.sharpen > 0 ? sharpen(smoothed, float((1 - settings.sharpen) * 2)) : smoothed;
      pipeline.current = next;
      render.setDraw(() => next.render());
    };

    const tune = () => {
      const settings = ctx.settings().value;
      const lean = STYLE_LEAN[settings.style];
      exposure.value = settings.exposure;
      contrast.value = settings.contrast * lean.contrast;
      saturation.value = settings.saturation * lean.saturation;
      warmth.value = settings.warmth;
      vignette.value = settings.vignette + lean.vignette;
      aoStrength.value = settings.aoStrength;
    };
    const shape = {
      post: false,
      ao: false,
      bloom: false,
      strength: 0,
      threshold: 0,
      style: "",
      pixel: 0,
      aa: "",
      sharpen: -1,
    };
    const apply = () => {
      tune();
      const settings = ctx.settings().value;
      const changed =
        shape.post !== settings.post ||
        shape.style !== settings.style ||
        shape.pixel !== settings.pixelSize ||
        shape.ao !== settings.ambientOcclusion ||
        shape.bloom !== settings.bloom ||
        shape.strength !== settings.bloomStrength ||
        shape.threshold !== settings.bloomThreshold ||
        shape.aa !== settings.antialiasing ||
        shape.sharpen !== settings.sharpen;
      if (!changed && pipeline.current) return;
      Object.assign(shape, {
        post: settings.post,
        style: settings.style,
        pixel: settings.pixelSize,
        ao: settings.ambientOcclusion,
        bloom: settings.bloom,
        strength: settings.bloomStrength,
        threshold: settings.bloomThreshold,
        aa: settings.antialiasing,
        sharpen: settings.sharpen,
      });
      build();
    };
    apply();
    ctx.onSettingsChange(apply);

    return () => {
      render.setDraw(undefined);
      pipeline.current?.dispose();
    };
  },
});
