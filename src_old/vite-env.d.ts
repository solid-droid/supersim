/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Which client build this bundle is: "gm" (default) or "player". */
  readonly VITE_SIM_BUILD?: "gm" | "player";
}
