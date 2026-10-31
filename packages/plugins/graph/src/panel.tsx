import type { PluginContext } from "@sq/sim-core";
import type { BuildService } from "@sq/sim-plugin-build";
import type { UiRegistry } from "@sq/sim-ui";
import { Workflow } from "lucide-react";
import { Behaviours } from "./behaviours.tsx";
import type { GraphService } from "./index.ts";

/** Adds the Behaviours option (where there's a ui and the build tools). Returns how to remove it. */
export function addBehavioursPanel(ctx: PluginContext, graphs: GraphService): (() => void) | undefined {
  const ui = ctx.use<UiRegistry>("ui");
  const build = ctx.use<BuildService>("build");
  if (!ui || !build) return undefined;
  return ui.addOption({
    id: "graph.behaviours",
    workspace: "story",
    label: "Behaviours",
    icon: Workflow,
    order: 22,
    body: () => <Behaviours build={build} types={graphs.types} compile={graphs.compile} />,
  });
}
