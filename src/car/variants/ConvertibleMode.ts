import * as THREE from 'three';
import { WindParticleSystem } from './convertible/WindParticleSystem';
import type { VehicleType } from '../VehicleManager';
import { CONVERTIBLE_POD } from '../interior/centerStackLayout';
import { shadeFromSky } from '../interior/skyOcclusion';

/**
 * ConvertibleState - Interface for managing convertible vehicle state
 */
export interface ConvertibleState {
  isOpen: boolean;
  windSpeed: number;
  turbulence: number;
  windDeflectorDeployed: boolean;
}

/**
 * ConvertibleInterior - Manages the convertible-specific interior features
 */
export class ConvertibleInterior {
  private interiorGroup: THREE.Group;
  private windDeflectorGroup: THREE.Group;
  private windDeflectorDeployed: boolean = false;

  constructor(interiorGroup: THREE.Group) {
    this.interiorGroup = interiorGroup;
    this.windDeflectorGroup = new THREE.Group();
    this.buildWindDeflector();
  }

  /** Re-parent onto `interiorGroup` after a cabin rebuild clears it. */
  attachToCabin(): void {
    this.interiorGroup.add(this.windDeflectorGroup);
  }

  private buildWindDeflector(): void {
    // Wind deflector frame (behind seats, reduces cabin turbulence)
    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x1a1a1a,
      roughness: 0.6,
      metalness: 0.3,
      transparent: true,
      opacity: 0.9,
    });

    const meshMat = new THREE.MeshStandardMaterial({
      color: 0x333333,
      roughness: 0.4,
      metalness: 0.1,
      transparent: true,
      opacity: 0.3,
      side: THREE.DoubleSide,
    });

    // Deflector frame
    const frameGeo = new THREE.BoxGeometry(1.8, 0.04, 0.04);
    const topFrame = new THREE.Mesh(frameGeo, frameMat);
    topFrame.position.set(0, 1.35, 0.8);
    this.windDeflectorGroup.add(topFrame);

    const sideFrameGeo = new THREE.BoxGeometry(0.04, 0.3, 0.04);
    const leftSide = new THREE.Mesh(sideFrameGeo, frameMat);
    leftSide.position.set(-0.9, 1.2, 0.8);
    this.windDeflectorGroup.add(leftSide);

    const rightSide = new THREE.Mesh(sideFrameGeo, frameMat);
    rightSide.position.set(0.9, 1.2, 0.8);
    this.windDeflectorGroup.add(rightSide);

    // Mesh screen
    const meshGeo = new THREE.PlaneGeometry(1.8, 0.3);
    const mesh = new THREE.Mesh(meshGeo, meshMat);
    mesh.position.set(0, 1.2, 0.8);
    this.windDeflectorGroup.add(mesh);

    // Initially hidden
    this.windDeflectorGroup.visible = false;
    this.interiorGroup.add(this.windDeflectorGroup);
  }

  /**
   * Toggle wind deflector deployment
   */
  toggleWindDeflector(): boolean {
    this.windDeflectorDeployed = !this.windDeflectorDeployed;
    this.windDeflectorGroup.visible = this.windDeflectorDeployed;
    return this.windDeflectorDeployed;
  }

  /**
   * Get current wind deflector state
   */
  isWindDeflectorDeployed(): boolean {
    return this.windDeflectorDeployed;
  }

  /**
   * Show/hide wind deflector
   */
  setWindDeflectorVisible(visible: boolean): void {
    this.windDeflectorGroup.visible = visible && this.windDeflectorDeployed;
  }
}

/**
 * SportDashboard - Sportier dashboard variant for convertible mode
 */
export class SportDashboard {
  private interiorGroup: THREE.Group;
  private sportElements: THREE.Group;

  constructor(interiorGroup: THREE.Group) {
    this.interiorGroup = interiorGroup;
    this.sportElements = new THREE.Group();
    this.buildSportDashboard();
  }

  /** Re-parent onto `interiorGroup` after a cabin rebuild clears it. */
  attachToCabin(): void {
    this.interiorGroup.add(this.sportElements);
  }

  private buildSportDashboard(): void {
    const sportMat = new THREE.MeshStandardMaterial({
      // Oxblood paint. At 0x8b0000 it was a neon line in daylight; the light is `DASH_EDGE`.
      color: 0x4a100a,
      roughness: 0.6,
      metalness: 0.2,
    });

    const carbonMat = new THREE.MeshStandardMaterial({
      color: 0x1a1a1a,
      roughness: 0.4,
      metalness: 0.1,
    });

    // Sport trim on dashboard
    const trimGeo = new THREE.BoxGeometry(1.8, 0.02, 0.3);
    const trim = new THREE.Mesh(trimGeo, sportMat);
    trim.name = 'sportDashTrim';
    // 2 mm proud of the dash face (z -0.75); flush with it, the two z-fought and the line broke up.
    trim.position.set(0, 0.82, -0.898);
    this.sportElements.add(trim);

    // Carbon cap on the centre console (its top is y 0.725, z -0.1…0.7). It was
    // a full-height block that ran forward to z -0.35, 12 cm beside the
    // lap-level dash light: at night its side face burned as a pale wedge.
    // Own copy of the carbon: the cap is down between the seats, the pod is not.
    const capMat = shadeFromSky(carbonMat.clone(), 'console', false);
    const consoleCap = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.02, 0.78), capMat);
    consoleCap.name = 'sportConsoleCap';
    consoleCap.position.set(0, 0.733, 0.3);
    this.sportElements.add(consoleCap);

    // Sport gauge pod (triple gauge setup)
    const podGeo = new THREE.BoxGeometry(CONVERTIBLE_POD.w, CONVERTIBLE_POD.h, 0.15);
    const pod = new THREE.Mesh(podGeo, carbonMat);
    pod.position.set(CONVERTIBLE_POD.x, CONVERTIBLE_POD.y, -0.8);
    pod.rotation.x = -0.1;
    this.sportElements.add(pod);

    // Individual gauges in pod
    const gaugeGeo = new THREE.CircleGeometry(0.04, 16);
    const gaugeMat = new THREE.MeshStandardMaterial({
      // Dark glass: blank faces have nothing to light, and a fixed red glow showed by day too.
      color: 0x08080a,
      roughness: 0.3,
    });

    for (let i = 0; i < 3; i++) {
      const gauge = new THREE.Mesh(gaugeGeo, gaugeMat);
      gauge.position.set(CONVERTIBLE_POD.x + (i - 1) * 0.1, CONVERTIBLE_POD.y, -0.72);
      this.sportElements.add(gauge);
    }

    this.interiorGroup.add(this.sportElements);
  }

  /**
   * Show/hide sport dashboard elements
   */
  setVisible(visible: boolean): void {
    this.sportElements.visible = visible;
  }
}

/**
 * SportSeats - Sport bucket seats for convertible mode
 */
export class SportSeats {
  private seatsGroup: THREE.Group;

  constructor(_interiorGroup: THREE.Group) {
    this.seatsGroup = new THREE.Group();
    this.buildSportSeats();
  }

  private buildSportSeats(): void {
    // Sport seat material - racing style
    const seatMat = new THREE.MeshStandardMaterial({
      color: 0x4a0000, // Deep red racing leather
      roughness: 0.5,
      metalness: 0.1,
    });

    const accentMat = new THREE.MeshStandardMaterial({
      color: 0x1a1a1a,
      roughness: 0.7,
      metalness: 0.0,
    });

    // Driver sport seat - bucket style with high bolsters
    this.buildSportBucket(-0.35, seatMat, accentMat);
    // Passenger sport seat
    this.buildSportBucket(0.45, seatMat, accentMat);
  }

  private buildSportBucket(xPos: number, seatMat: THREE.MeshStandardMaterial, accentMat: THREE.MeshStandardMaterial): void {
    // Seat bottom - contoured bucket
    const bottomGeo = new THREE.BoxGeometry(0.45, 0.12, 0.5);
    const bottom = new THREE.Mesh(bottomGeo, seatMat);
    bottom.position.set(xPos, 0.46, 0.2);
    this.seatsGroup.add(bottom);

    // Side bolsters (bottom)
    const bolsterGeo = new THREE.BoxGeometry(0.08, 0.15, 0.5);
    const leftBolster = new THREE.Mesh(bolsterGeo, accentMat);
    leftBolster.position.set(xPos - 0.2, 0.5, 0.2);
    leftBolster.rotation.z = -0.15;
    this.seatsGroup.add(leftBolster);

    const rightBolster = new THREE.Mesh(bolsterGeo, accentMat);
    rightBolster.position.set(xPos + 0.2, 0.5, 0.2);
    rightBolster.rotation.z = 0.15;
    this.seatsGroup.add(rightBolster);

    // Seat back - high wraparound
    const backGeo = new THREE.BoxGeometry(0.45, 0.75, 0.1);
    const back = new THREE.Mesh(backGeo, seatMat);
    back.position.set(xPos, 0.95, 0.55);
    back.rotation.x = -0.2;
    this.seatsGroup.add(back);

    // Back side bolsters
    const backBolsterGeo = new THREE.BoxGeometry(0.1, 0.6, 0.12);
    const leftBackBolster = new THREE.Mesh(backBolsterGeo, accentMat);
    leftBackBolster.position.set(xPos - 0.2, 1.0, 0.55);
    leftBackBolster.rotation.x = -0.2;
    leftBackBolster.rotation.z = -0.1;
    this.seatsGroup.add(leftBackBolster);

    const rightBackBolster = new THREE.Mesh(backBolsterGeo, accentMat);
    rightBackBolster.position.set(xPos + 0.2, 1.0, 0.55);
    rightBackBolster.rotation.x = -0.2;
    rightBackBolster.rotation.z = 0.1;
    this.seatsGroup.add(rightBackBolster);

    // Headrest - integrated sport style
    const headrestGeo = new THREE.BoxGeometry(0.3, 0.2, 0.1);
    const headrest = new THREE.Mesh(headrestGeo, accentMat);
    headrest.position.set(xPos, 1.45, 0.52);
    headrest.rotation.x = -0.1;
    this.seatsGroup.add(headrest);

    // Racing stripe/detail on seat
    const stripeGeo = new THREE.BoxGeometry(0.08, 0.7, 0.02);
    const stripe = new THREE.Mesh(stripeGeo, accentMat);
    stripe.position.set(xPos, 1.0, 0.61);
    stripe.rotation.x = -0.2;
    this.seatsGroup.add(stripe);
  }

  /**
   * Show/hide sport seats
   */
  setVisible(visible: boolean): void {
    this.seatsGroup.visible = visible;
  }

  /**
   * Get the seats group for adding to scene
   */
  getGroup(): THREE.Group {
    return this.seatsGroup;
  }
}

/**
 * ConvertibleMode - Main class for managing convertible vehicle mode
 *
 * Vehicle types come from `VehicleManager` — this file must never declare its
 * own. It used to carry a private two-value enum (sedan/convertible), which
 * forced every caller through an `as any` cast and meant a new vehicle could
 * be added to `VehicleManager` without this class ever knowing.
 *
 * Only `'convertible'` gets the open-air treatment; every other vehicle type
 * ('sedan', 'science-lab', 'limousine', and anything added later) gets the
 * roofed/no-wind treatment. That is exactly what the casts already produced,
 * since the old enum comparison fell through to the else branch for them.
 */
export class ConvertibleMode {
  private interiorGroup: THREE.Group;
  private roofGroup: THREE.Group;
  private windParticles: WindParticleSystem;
  private convertibleInterior: ConvertibleInterior;
  private sportDashboard: SportDashboard;
  private sportSeats: SportSeats;

  private state: ConvertibleState = {
    isOpen: true,
    windSpeed: 0,
    turbulence: 0.5,
    windDeflectorDeployed: false,
  };

  private vehicleType: VehicleType = 'convertible';

  constructor(
    scene: THREE.Scene,
    interiorGroup: THREE.Group,
    roofGroup: THREE.Group
  ) {
    this.interiorGroup = interiorGroup;
    this.roofGroup = roofGroup;

    // Initialize components
    this.windParticles = new WindParticleSystem(scene);
    this.convertibleInterior = new ConvertibleInterior(interiorGroup);
    this.sportDashboard = new SportDashboard(interiorGroup);
    this.sportSeats = new SportSeats(interiorGroup);

    // Remove roof by default for convertible mode
    this.roofGroup.visible = false;

    // Add sport elements to scene
    this.interiorGroup.add(this.sportSeats.getGroup());

    // Initialize as convertible (no roof, sport features)
    this.applyVehicleType('convertible');
  }

  /**
   * Re-parent this mode's own meshes onto `interiorGroup` after a cabin
   * rebuild (`rebuildCarInteriorForVehicle`) clears it — `clear()` only
   * detaches children, it doesn't dispose them, so the sport dashboard,
   * sport seats and wind deflector survive and just need to be re-added.
   */
  attachToCabin(): void {
    this.convertibleInterior.attachToCabin();
    this.sportDashboard.attachToCabin();
    this.interiorGroup.add(this.sportSeats.getGroup());
  }

  /**
   * Set the vehicle type. Anything other than `'convertible'` is applied as a
   * roofed vehicle — see the class doc comment.
   */
  setVehicleType(type: VehicleType): void {
    if (this.vehicleType === type) return;
    this.vehicleType = type;
    this.applyVehicleType(type);
  }

  /**
   * Toggle between sedan and convertible modes
   */
  toggleVehicleType(): VehicleType {
    // Kept as the original enum comparison read: only 'sedan' toggles *to*
    // convertible; every other type (including the roofed variants) toggles to
    // 'sedan'. Note this is a two-state toggle over a four-value type — prefer
    // `VehicleManager.setVehicle()` / `carModeRuntime.setVehicleType()` for
    // real vehicle switching.
    const newType: VehicleType = this.vehicleType === 'sedan' ? 'convertible' : 'sedan';
    this.setVehicleType(newType);
    return newType;
  }

  /**
   * Get current vehicle type
   */
  getVehicleType(): VehicleType {
    return this.vehicleType;
  }

  /**
   * Apply vehicle type settings
   */
  private applyVehicleType(type: VehicleType): void {
    if (type === 'convertible') {
      // Convertible mode: no roof, sport features, wind effects
      this.roofGroup.visible = false;
      this.state.isOpen = true;
      this.sportDashboard.setVisible(true);
      this.sportSeats.setVisible(true);
      this.windParticles.setActive(true);
      this.convertibleInterior.setWindDeflectorVisible(true);
    } else {
      // Sedan mode: roof on, standard features, no wind
      this.roofGroup.visible = true;
      this.state.isOpen = false;
      this.sportDashboard.setVisible(false);
      this.sportSeats.setVisible(false);
      this.windParticles.setActive(false);
      this.convertibleInterior.setWindDeflectorVisible(false);
    }
  }

  /**
   * Toggle the convertible roof (only relevant in convertible mode)
   */
  toggleRoof(): boolean {
    if (this.vehicleType !== 'convertible') {
      console.warn('Cannot toggle roof in sedan mode');
      return false;
    }
    this.state.isOpen = !this.state.isOpen;
    this.roofGroup.visible = !this.state.isOpen;
    return this.state.isOpen;
  }

  /**
   * Toggle wind deflector
   */
  toggleWindDeflector(): boolean {
    const deployed = this.convertibleInterior.toggleWindDeflector();
    this.state.windDeflectorDeployed = deployed;
    return deployed;
  }

  /**
   * Set wind speed (affects particle intensity)
   */
  setWindSpeed(speed: number): void {
    this.state.windSpeed = Math.max(0, Math.min(100, speed));
    this.windParticles.setTurbulence(this.state.turbulence * (this.state.windSpeed / 50));
  }

  /**
   * Set wind turbulence
   */
  setTurbulence(turbulence: number): void {
    this.state.turbulence = Math.max(0, Math.min(1, turbulence));
    this.windParticles.setTurbulence(this.state.turbulence);
  }

  /**
   * Update convertible mode elements
   * @param deltaTime - Time since last frame
   * @param carSpeed - Current car speed for wind effects
   */
  update(deltaTime: number, carSpeed: number): void {
    if (this.vehicleType === 'convertible' && this.state.isOpen) {
      this.windParticles.update(deltaTime, carSpeed);
    }
  }

  /**
   * Get current convertible state
   */
  getState(): ConvertibleState {
    return { ...this.state };
  }

  /**
   * Check if currently in convertible mode with open roof
   */
  isConvertibleOpen(): boolean {
    return this.vehicleType === 'convertible' && this.state.isOpen;
  }

  /**
   * Clean up all resources
   */
  dispose(): void {
    this.windParticles.dispose();
  }
}

