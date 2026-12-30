/**
 * Where everything on the dash's centre stack sits, in car-body metres.
 *
 * One table because the parts are built in five places (dashboard builder,
 * infotainment screen, location panel, clock, vehicle variants) and used to
 * carry their own coordinates: the location panel floated in front of the
 * infotainment screen and the button bank, a vent covered the clock's seconds
 * and the dash roll cut the screen's header off. `centerStackLayout.test.ts`
 * fails on any overlap.
 *
 *      dash roll lip (y 1.0)
 *   ┌───────────┐ ┌───────┐ ┌────┬────┐
 *   │  display  │ │ clock │ │vent│vent│
 *   │           │ └───────┘ └────┴────┘
 *   ├───────────┤ ( ) o o o
 *   │ location  │ ( ) ▪▪▪▪
 *   └───────────┘     ▪▪▪▪
 */

/** Axis-aligned footprint on the dash face: centre + full size. */
export interface DashRect {
    x: number;
    y: number;
    w: number;
    h: number;
}

/**
 * Infotainment housing. Its centre is as high as the roll allows: the roll
 * overhangs the dash face by 5 cm, so from the driver's eye everything above
 * y ≈ 0.99 at this depth is hidden behind it.
 */
export const CENTER_DISPLAY: DashRect = { x: 0.15, y: 0.89, w: 0.3, h: 0.19 };
/** Trim border drawn outside `CENTER_DISPLAY`. */
export const CENTER_DISPLAY_BORDER = 0.015;

/** VFD location readout, in the space under the infotainment screen. */
export const LOCATION_PANEL: DashRect = { x: 0.15, y: 0.6895, w: 0.29, h: 0.145 };
export const LOCATION_PANEL_BORDER = 0.01;

export const DASH_CLOCK: DashRect = { x: 0.435, y: 0.92, w: 0.22, h: 0.072 };

/** Air vents, housing size. The surround adds `VENT_BORDER` per side. */
export const DASH_VENTS: readonly DashRect[] = [
    { x: -0.7, y: 0.95, w: 0.12, h: 0.08 },
    { x: 0.8, y: 0.95, w: 0.12, h: 0.08 },
    { x: 0.64, y: 0.95, w: 0.15, h: 0.06 },
];
export const VENT_BORDER = 0.01;

/** Hazard switch over the start button, then climate knobs over the button bank. */
export const HAZARD_BUTTON = { x: 0.355, y: 0.85, r: 0.02 } as const;
export const START_BUTTON = { x: 0.355, y: 0.785, r: 0.023 } as const;
export const CLIMATE_KNOBS = { x0: 0.45, pitch: 0.06, count: 3, y: 0.85, r: 0.029 } as const;
export const BUTTON_BANK = {
    x0: 0.45,
    pitchX: 0.04,
    cols: 4,
    y0: 0.795,
    pitchY: 0.024,
    rows: 2,
    w: 0.03,
    h: 0.015,
} as const;

/**
 * Lowest point of anything mounted on the face of the dash roll (z ≈ −0.7),
 * above the screens: the science-lab monitors, the Cortianics HUD. Any lower
 * and it hides the top of the infotainment screen from the driver.
 */
export const ROLL_MOUNT_BOTTOM = 1.005;

/**
 * Light line on the lip of the dash roll (radius 0.15 about y 1.0, z -0.85), its
 * foremost edge: clear of everything on the face below and under `ROLL_MOUNT_BOTTOM`.
 */
export const DASH_EDGE = { y: 0.999, z: -0.7, w: 1.88, h: 0.004, d: 0.006 } as const;

/** Convertible's triple gauge pod: takes the place of the passenger vents. */
export const CONVERTIBLE_POD: DashRect = { x: 0.75, y: 0.98, w: 0.4, h: 0.15 };

/** Cortianics ambient strip: a line above the cluster, from the driver's vent to the screens. */
export const CORTIANICS_STRIP: DashRect = { x: -0.32, y: 0.93, w: 0.58, h: 0.01 };
