import type { GlassTile } from "@sq/sim-ui";
import {
  AudioWaveform,
  Folders,
  Globe,
  Orbit,
  Route,
  Settings,
  Smile,
  Sparkles,
  Users,
  Wrench,
} from "lucide-react";

/**
 * A workspace tile. Its canvas is a plugin's own (the Work Bench stage), or else its `main` option drawn large on a
 * plain page; the right column holds the workspace's other options. The tile is faint until either is installed.
 */
export interface Workspace extends GlassTile {
  readonly main?: string;
}

/** The workspaces from plan §3.5, as data. The World Builder draws the world; Settings is glass over it. */
export const WORKSPACES: readonly Workspace[] = [
  { id: "library", icon: Folders, name: "Library", note: "every component", main: "brushes.files" },
  { id: "world", icon: Globe, name: "World Builder", note: "build the world" },
  { id: "bench", icon: Wrench, name: "Work Bench", note: "make components" },
  { id: "minds", icon: Smile, name: "Personality Studio", note: "create minds", main: "mind.studio" },
  { id: "players", icon: Users, name: "Players", note: "who's online", main: "players.view" },
  {
    id: "story",
    icon: Route,
    name: "Story Board",
    note: "missions · flows · automations",
    main: "graph.behaviours",
  },
  { id: "sound", icon: AudioWaveform, name: "Sound Studio", note: "sounds and music", main: "audio.studio" },
  { id: "multiverse", icon: Orbit, name: "Multiverse", note: "places and realities", main: "fields.places" },
  {
    id: "assistant",
    icon: Sparkles,
    name: "Assistant",
    note: "models · agents · look",
    main: "assistant.chat",
  },
  { id: "settings", icon: Settings, name: "Settings", note: "every plugin's settings" },
];
