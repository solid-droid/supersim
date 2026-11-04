import {
  Boxes,
  Brush,
  Circle,
  Ellipsis,
  FolderOpen,
  Globe2,
  Hammer,
  History,
  Import,
  Mountain,
  MousePointerClick,
  Paintbrush,
  Settings2,
  Shapes,
  SlidersHorizontal,
  Wrench,
  type LucideIcon,
} from "lucide-react";

const ICONS: Readonly<Record<string, LucideIcon>> = {
  boxes: Boxes,
  brush: Brush,
  ellipsis: Ellipsis,
  folderOpen: FolderOpen,
  globe2: Globe2,
  hammer: Hammer,
  history: History,
  import: Import,
  mountain: Mountain,
  mousePointerClick: MousePointerClick,
  paintbrush: Paintbrush,
  settings2: Settings2,
  shapes: Shapes,
  slidersHorizontal: SlidersHorizontal,
  wrench: Wrench,
};

export function resolveIcon(name: string | undefined): LucideIcon {
  if (!name) return Circle;
  return ICONS[name] ?? Circle;
}
