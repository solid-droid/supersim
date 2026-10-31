import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Bird,
  BrickWall,
  Castle,
  Eraser,
  Fence,
  Flag,
  Flower2,
  Footprints,
  Lamp,
  type LucideIcon,
  Minus,
  Mountain,
  Shapes,
  ShieldCheck,
  Sparkles,
  TreeDeciduous,
  TreePine,
  Waves,
} from "lucide-react";

/**
 * Icons brushes may name in brush.jsonc (lucide names). A short list keeps the bundle small; an unknown name gets
 * a generic icon. Add one here to offer it.
 */
const ICONS: Readonly<Record<string, LucideIcon>> = {
  "arrow-down-to-line": ArrowDownToLine,
  "arrow-up-from-line": ArrowUpFromLine,
  bird: Bird,
  "brick-wall": BrickWall,
  castle: Castle,
  eraser: Eraser,
  fence: Fence,
  flag: Flag,
  "flower-2": Flower2,
  footprints: Footprints,
  lamp: Lamp,
  minus: Minus,
  mountain: Mountain,
  "shield-check": ShieldCheck,
  sparkles: Sparkles,
  "tree-deciduous": TreeDeciduous,
  "tree-pine": TreePine,
  waves: Waves,
  "waves-horizontal": Waves,
};

export const iconOf = (name: string | undefined): LucideIcon => (name && ICONS[name]) || Shapes;
export const ICON_NAMES = Object.keys(ICONS);
