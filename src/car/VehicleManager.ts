/**
 * VehicleManager.ts - Vehicle configuration system for car mode
 * Defines vehicle types, their configurations, and manages vehicle switching
 */

import type { CameraFovConfig, GaugeLayoutOverrides, SteeringWheelOverrides } from './vehicleLayout';

/**
 * Vehicle type definitions
 * Future additions: 'streetcar' | 'trolley' - for urban transit-style interiors
 * with exterior viewport (vs. enclosed car models)
 */
export type VehicleType = 'sedan' | 'convertible' | 'science-lab' | 'limousine' | 'cortianics';

export interface VehicleConfig {
    type: VehicleType;
    name: string;
    description: string;
    features: string[];
    interiorModel: string;
    hasRoof: boolean;
    seatCount: number;
    hasRearviewMirror: boolean;
    hasSteeringWheel: boolean;
    hasSideMirrors: boolean;
    hasWipers: boolean;
    hasDashboard: boolean;
    hasGauges: boolean;
    /** Driver eye anchor in cabin local space (metres). */
    cameraPosition: { x: number; y: number; z: number };
    /** Recommended seat-slider default (metres back from cameraPosition.z). */
    defaultSeatOffset: number;
    /** Vertical FOV endpoints for zoom sync with Street View. */
    cameraFov: CameraFovConfig;
    /** Partial overrides for instrument-cluster placement (see vehicleLayout.ts). */
    gaugeLayout?: GaugeLayoutOverrides;
    /** Partial overrides for steering wheel mesh placement. */
    steeringWheel?: SteeringWheelOverrides;
    dashboardLayout: 'standard' | 'minimal' | 'lab' | 'luxury';
    accentColor: string;
    /**
     * Colour of the cabin's light *sources*: the cluster halo, ambient strip
     * and the HUD's `--ambient-glow`. Omitted = `accentColor`. Set it only
     * where the night light differs from the trim accent (Cortianics: gold
     * stitching, red cluster). Read it through `vehicleGlowColor`.
     */
    glowColor?: string;
    theme: 'dark' | 'light' | 'neon' | 'clinical';
}

/** The one colour a vehicle's cabin glow (3D halos and DOM HUD) is drawn in. */
export function vehicleGlowColor(config: Pick<VehicleConfig, 'accentColor' | 'glowColor'>): string {
    return config.glowColor ?? config.accentColor;
}

export const VEHICLES: Record<VehicleType, VehicleConfig> = {
    sedan: {
        type: 'sedan',
        name: 'Executive Sedan',
        description: 'Classic 4-door sedan with full interior, dashboard, and luxury appointments.',
        features: ['Full dashboard', 'Rearview mirror', 'Side mirrors', 'Windshield wipers', 'Climate control', 'Leather seats'],
        interiorModel: 'sedan_interior',
        hasRoof: true,
        seatCount: 5,
        hasRearviewMirror: true,
        hasSteeringWheel: true,
        hasSideMirrors: true,
        hasWipers: true,
        hasDashboard: true,
        hasGauges: true,
        cameraPosition: { x: -0.3, y: 1.24, z: 0.08 },
        defaultSeatOffset: 0.28,
        cameraFov: { base: 58, min: 30, max: 88 },
        dashboardLayout: 'standard',
        accentColor: '#4CAF50',
        theme: 'dark',
    },
    convertible: {
        type: 'convertible',
        name: 'Sport Convertible',
        description: 'Open-top sports car for sunny drives. Toggle roof open/closed.',
        features: ['Retractable roof', 'Sport seats', 'Minimalist dash', 'Wind deflector', 'Sport steering wheel'],
        interiorModel: 'convertible_interior',
        hasRoof: false,
        seatCount: 2,
        hasRearviewMirror: true,
        hasSteeringWheel: true,
        hasSideMirrors: true,
        hasWipers: true,
        hasDashboard: true,
        hasGauges: true,
        cameraPosition: { x: -0.35, y: 1.18, z: 0.06 },
        defaultSeatOffset: 0.22,
        cameraFov: { base: 60, min: 32, max: 90 },
        gaugeLayout: {
            speed: { y: 0.68, z: -0.82 },
            tacho: { y: 0.68, z: -0.82 },
            fuel: { y: 0.56, z: -0.82 },
            temp: { y: 0.56, z: -0.82 },
            dialRadius: 0.08,
            needleLength: 0.062,
            coverRadius: 0.085,
        },
        steeringWheel: {
            position: { y: 0.84, z: -0.48 },
            rimRadius: 0.14,
        },
        dashboardLayout: 'minimal',
        accentColor: '#FF5722',
        theme: 'dark',
    },
    'science-lab': {
        type: 'science-lab',
        name: 'Mobile Science Lab',
        description: 'Research vehicle with monitoring equipment and data displays.',
        features: ['Sensor arrays', 'Data monitors', 'Sample storage', 'Analysis equipment', 'Recording systems'],
        interiorModel: 'lab_interior',
        hasRoof: true,
        seatCount: 3,
        hasRearviewMirror: false,
        hasSteeringWheel: true,
        hasSideMirrors: true,
        hasWipers: true,
        hasDashboard: true,
        hasGauges: false,
        cameraPosition: { x: -0.3, y: 1.28, z: -0.05 },
        defaultSeatOffset: 0.24,
        cameraFov: { base: 62, min: 34, max: 92 },
        steeringWheel: {
            position: { y: 0.88, z: -0.50 },
            rimRadius: 0.14,
        },
        dashboardLayout: 'lab',
        accentColor: '#00BCD4',
        theme: 'clinical',
    },
    limousine: {
        type: 'limousine',
        name: 'Luxury Limousine',
        description: 'Ultra-luxury extended vehicle with rear-facing seats and mini-bar.',
        features: ['Extended cabin', 'Mini bar', 'Privacy partition', 'Mood lighting', 'Entertainment system', 'Champagne holders'],
        interiorModel: 'limo_interior',
        hasRoof: true,
        seatCount: 8,
        hasRearviewMirror: false,
        hasSteeringWheel: true,
        hasSideMirrors: true,
        hasWipers: true,
        hasDashboard: true,
        hasGauges: true,
        cameraPosition: { x: -0.38, y: 1.32, z: 0.18 },
        defaultSeatOffset: 0.32,
        cameraFov: { base: 56, min: 28, max: 86 },
        gaugeLayout: {
            speed: { x: -0.50, y: 0.72, z: -0.80 },
            tacho: { x: -0.16, y: 0.72, z: -0.80 },
            fuel: { y: 0.60, z: -0.80 },
            temp: { y: 0.60, z: -0.80 },
            dialRadius: 0.09,
        },
        steeringWheel: {
            position: { x: -0.38, y: 0.90, z: -0.48 },
            columnPosition: { x: -0.38, y: 0.74, z: -0.58 },
            rimRadius: 0.16,
        },
        dashboardLayout: 'luxury',
        accentColor: '#FFD700',
        theme: 'light',
    },
    cortianics: {
        type: 'cortianics',
        name: 'Cortianics GT',
        description: 'Charcoal sport cabin with gold crest stitching, panoramic roof, and a night-red cluster.',
        features: [
            'Panoramic glass roof',
            'Gold crest headrests',
            'Carbon-fiber pillars',
            'Floating center HUD',
            'Red night ambient strip',
            'Y-spoke sport wheel',
            'Perforated leather',
        ],
        interiorModel: 'cortianics_interior',
        hasRoof: true,
        seatCount: 4,
        hasRearviewMirror: true,
        hasSteeringWheel: true,
        hasSideMirrors: true,
        hasWipers: true,
        hasDashboard: true,
        hasGauges: true,
        cameraPosition: { x: -0.34, y: 1.22, z: 0.04 },
        defaultSeatOffset: 0.26,
        cameraFov: { base: 56, min: 28, max: 86 },
        gaugeLayout: {
            speed: { x: -0.50, y: 0.72, z: -0.82 },
            tacho: { x: -0.16, y: 0.72, z: -0.82 },
            fuel: { y: 0.60, z: -0.82 },
            temp: { y: 0.60, z: -0.82 },
            dialRadius: 0.082,
        },
        steeringWheel: {
            position: { x: -0.34, y: 0.86, z: -0.50 },
            columnPosition: { x: -0.34, y: 0.70, z: -0.60 },
            rimRadius: 0.155,
        },
        dashboardLayout: 'luxury',
        accentColor: '#C9A227',
        glowColor: '#DC201C',
        theme: 'dark',
    },
};

export const DEFAULT_VEHICLE: VehicleType = 'sedan';

export const VEHICLE_LIST = Object.values(VEHICLES);

/**
 * Get vehicle configuration by type
 */
export function getVehicleConfig(type: VehicleType): VehicleConfig {
    return VEHICLES[type] ?? VEHICLES[DEFAULT_VEHICLE];
}

/**
 * Check if a vehicle type is valid
 */
export function isValidVehicleType(type: string): type is VehicleType {
    return type in VEHICLES;
}

/**
 * Get next vehicle in rotation
 */
function getNextVehicle(current: VehicleType): VehicleType {
    const types = Object.keys(VEHICLES) as VehicleType[];
    const currentIndex = types.indexOf(current);
    const nextIndex = (currentIndex + 1) % types.length;
    return types[nextIndex]!;
}

/**
 * Get previous vehicle in rotation
 */
function getPreviousVehicle(current: VehicleType): VehicleType {
    const types = Object.keys(VEHICLES) as VehicleType[];
    const currentIndex = types.indexOf(current);
    const prevIndex = (currentIndex - 1 + types.length) % types.length;
    return types[prevIndex]!;
}

/**
 * Vehicle manager class to handle vehicle state and transitions
 */
class VehicleManager {
    private currentVehicle: VehicleType = DEFAULT_VEHICLE;
    private listeners: Set<(vehicle: VehicleType) => void> = new Set();
    private transitionCallbacks: Set<(from: VehicleType, to: VehicleType) => void> = new Set();

    /**
     * Get current vehicle type
     */
    getCurrentVehicle(): VehicleType {
        return this.currentVehicle;
    }

    /**
     * Get current vehicle configuration
     */
    getCurrentConfig(): VehicleConfig {
        return getVehicleConfig(this.currentVehicle);
    }

    /**
     * Set vehicle type with transition
     */
    setVehicle(type: VehicleType): void {
        if (type === this.currentVehicle) return;
        
        const previousVehicle = this.currentVehicle;
        this.currentVehicle = type;
        
        // Notify transition callbacks
        this.transitionCallbacks.forEach(cb => cb(previousVehicle, type));
        
        // Notify change listeners
        this.listeners.forEach(cb => cb(type));
    }

    /**
     * Cycle to next vehicle
     */
    nextVehicle(): void {
        this.setVehicle(getNextVehicle(this.currentVehicle));
    }

    /**
     * Cycle to previous vehicle
     */
    previousVehicle(): void {
        this.setVehicle(getPreviousVehicle(this.currentVehicle));
    }

    /**
     * Subscribe to vehicle changes
     */
    onChange(callback: (vehicle: VehicleType) => void): () => void {
        this.listeners.add(callback);
        return () => this.listeners.delete(callback);
    }

    /**
     * Subscribe to vehicle transitions
     */
    onTransition(callback: (from: VehicleType, to: VehicleType) => void): () => void {
        this.transitionCallbacks.add(callback);
        return () => this.transitionCallbacks.delete(callback);
    }

    /**
     * Check if current vehicle has a specific feature
     */
    hasFeature(feature: keyof VehicleConfig): boolean {
        const config = this.getCurrentConfig();
        return Boolean(config[feature]);
    }

    /**
     * Get accent color for UI theming
     */
    getAccentColor(): string {
        return this.getCurrentConfig().accentColor;
    }

    /**
     * Reset to default vehicle
     */
    reset(): void {
        this.setVehicle(DEFAULT_VEHICLE);
    }
}

// Singleton instance for global vehicle management
export const vehicleManager = new VehicleManager();
