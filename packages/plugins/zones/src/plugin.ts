import { definePlugin } from "@sq/sim-core";
import { type BuildService, Stroke } from "@sq/sim-plugin-build";
import type { ZonesService } from "./index.ts";
import { denial, inside, type Visitor, type ZoneRules } from "./zones.ts";

export const zonesModule = definePlugin({
  setup(ctx) {
    const build = ctx.use<BuildService>("build");
    if (!build) throw new Error('zones needs the "build" service');
    const { world } = ctx;
    const strokes = world.query(Stroke);
    const visitor: { -readonly [K in keyof Visitor]: Visitor[K] } = {
      role: "player",
      level: 0,
      party: "",
      latency: 0,
      region: "",
    };

    // Zones, re-read once per frame (players ask several times a frame; zones rarely change).
    type Zone = { uid: string; type: string; points: readonly ArrayLike<number>[]; params: object };
    const cache: { frame: number; zones: Zone[] } = { frame: -1, zones: [] };
    const clock = { frame: 0 };
    ctx.addSystem({
      name: "clock",
      phase: "input",
      run: () => {
        clock.frame++;
      },
    });
    const zones = () => {
      if (cache.frame === clock.frame) return cache.zones;
      cache.frame = clock.frame;
      cache.zones = [];
      for (const eid of Array.from(strokes.entities())) {
        const stroke = world.get(eid, Stroke);
        if (stroke.family === "zone")
          cache.zones.push({
            uid: world.uidOf(eid),
            type: stroke.variant,
            points: stroke.points,
            params: stroke.params as object,
          });
      }
      return cache.zones;
    };
    const zoneAt = (x: number, z: number) => zones().find((zone) => inside(zone.points, x, z));

    // The gentle message: a line at the bottom of the screen that fades (client builds only).
    const notice =
      typeof document !== "undefined" && ctx.build !== "server" ? document.createElement("div") : undefined;
    if (notice) {
      notice.className = "zones__notice";
      Object.assign(notice.style, {
        position: "fixed",
        left: "50%",
        bottom: "12%",
        transform: "translateX(-50%)",
        padding: "8px 16px",
        borderRadius: "12px",
        background: "rgba(20, 24, 30, 0.72)",
        color: "#f4efe6",
        font: "14px system-ui, sans-serif",
        pointerEvents: "none",
        opacity: "0",
        transition: "opacity 0.4s",
        zIndex: "20",
      });
      document.body.append(notice);
    }
    const shown = { text: "", until: 0 };
    const say = (text: string) => {
      if (!notice) return;
      notice.textContent = text;
      notice.style.opacity = "1";
      shown.text = text;
      shown.until = performance.now() + 2500;
    };
    ctx.addSystem({
      name: "notice",
      phase: "render",
      run: () => {
        if (notice && shown.until && performance.now() > shown.until) {
          notice.style.opacity = "0";
          shown.until = 0;
        }
      },
    });

    const service: ZonesService = {
      enter(fromX, fromZ, toX, toZ) {
        const target = zoneAt(toX, toZ);
        if (!target || target.uid === zoneAt(fromX, fromZ)?.uid) return undefined; // not entering a new zone
        const rules = {
          ...build.presetValues("zone", target.type),
          ...target.params,
        } as unknown as ZoneRules;
        const label =
          build
            .presets("zone")
            .find((p) => p.id === target.type)
            ?.label.toLowerCase() ?? "this zone";
        const reason = denial(rules, visitor, `the ${label}`);
        if (reason) say(reason);
        return reason;
      },
      zoneAt(x, z) {
        const found = zoneAt(x, z);
        return found && { uid: found.uid, type: found.type };
      },
      setVisitor(next) {
        Object.assign(visitor, next);
      },
    };
    ctx.provide("zones", service);
    return () => {
      notice?.remove();
    };
  },
});
