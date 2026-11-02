import { describe, expect, it } from "vitest";
import { builtinThemes, cssVarName, flatten, resolveExtends, themeForMode, themeMode, toCss } from "./index";

describe("tokens", () => {
  it("resolves aliases", () => {
    const flat = flatten(builtinThemes.neon);
    expect(flat["color.focus"]).toBe(flat["color.accent"]);
    expect(flat["effect.gradient"]).toContain(flat["color.accent-2"]);
  });

  it("extends a parent theme", () => {
    const paper = flatten(resolveExtends(builtinThemes.paper));
    expect(paper["color.bg"]).toBe("#f6f5f1");
    expect(paper["font.mono"]).toBe(flatten(builtinThemes.neon)["font.mono"]);
  });

  it("emits css variables", () => {
    expect(cssVarName("color.bg-elev")).toBe("--sim-color-bg-elev");
    expect(toCss(builtinThemes.neon)).toMatch(/^:root\{--sim-color-bg:#07090d;/);
  });

  it("pairs light and dark themes", () => {
    expect(themeMode("neon")).toBe("dark");
    expect(themeMode("paper")).toBe("light");
    expect(themeForMode("neon", "light")).toBe("paper");
    expect(themeForMode("synth", "light")).toBe("dawn");
    expect(themeForMode("dawn", "dark")).toBe("synth");
    expect(themeForMode("paper", "light")).toBe("paper");
  });
});
