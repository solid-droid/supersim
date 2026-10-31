/**
 * Places (plan §3.9, P10.2): a place is a set of settings on top of the world's (gravity, sky colours, how fast
 * the day goes, the look's style). Travelling there applies them; coming home removes them.
 */
export interface Place {
  readonly id: string;
  readonly label: string;
  /** Settings it changes (plugin.field → value). */
  readonly settings: Readonly<Record<string, unknown>>;
}

export const PLACES: readonly Place[] = [
  { id: "home", label: "Home", settings: {} },
  {
    id: "moon",
    label: "The Moon",
    settings: {
      "player.gravity": 3,
      "sky.skyTop": "#0b1020",
      "sky.skyHorizon": "#4a4f66",
      "world.groundColour": "#9a9a9e",
      "world.skyColour": "#2c3044",
      "ground.showGrass": false,
    },
  },
  {
    id: "ember",
    label: "Ember (a red world)",
    settings: {
      "player.gravity": 9,
      "sky.skyTop": "#7a3a2a",
      "sky.skyHorizon": "#e8a070",
      "world.groundColour": "#b36a45",
      "world.skyColour": "#d89a72",
      "ground.grassBase": "#8a4a30",
      "ground.grassTip": "#d0864a",
      "look.style": "poster",
    },
  },
];

/** The keys a place sets that another place (or home) must clear. */
export const placeKeys = (places: readonly Place[]) => [
  ...new Set(places.flatMap((place) => Object.keys(place.settings))),
];
