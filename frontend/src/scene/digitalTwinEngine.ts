/**
 * AquaLoop AI — Redesigned 3-View Industrial Digital Twin Engine (Three.js)
 *
 * Three distinct views:
 *   1. VIEW 1 ("core" — DEFAULT): Large, detailed foreground AquaLoop AI Core
 *      (Collection Tank + Submerged TDS & Water Temp Probes + External DHT11 +
 *       TDS Module + Prominent ESP32 + 2-Ch & 1-Ch Relays + AquaLoop AI Console).
 *   2. VIEW 2 ("system"): Spacious complete data-centre cooling-water infrastructure.
 *   3. VIEW 3 ("lab"): Dedicated Hardware Inspection Lab displaying all 9 owned
 *      physical hardware components on clean studio pedestals.
 *
 * Pure renderer of backend SimulationState (zero decision logic in frontend).
 */

import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { CSS2DRenderer, CSS2DObject } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import type { SimulationState } from "../store/types";
import {
  OWNED_HARDWARE_SPECS,
  buildAiEngineConsole,
  buildBreadboardModel,
  buildDht11Model,
  buildEsp32Model,
  buildJumperKitModel,
  buildPhModuleModel,
  buildPhProbeModel,
  buildRelayModuleModel,
  buildTdsModuleModel,
  buildTdsProbeModel,
  buildTempProbeModel,
  type HardwareSpec,
} from "./hardwareModels";

export type ViewMode = "core" | "system" | "lab";
export type CameraFocusId =
  | "core"
  | "system"
  | "lab"
  | "esp32"
  | "gateway"
  | "sensor_station"
  | "collection_tank"
  | "treatment_station"
  | "reuse_storage"
  | "reset";

interface TankVisual {
  waterMesh: THREE.Mesh;
  maxWaterHeight: number;
  baseY: number;
  labelEl?: HTMLElement;
}

interface ValveVisual {
  handleGroup: THREE.Group;
  indicatorMat: THREE.MeshStandardMaterial;
  targetAngle: number;
}

interface PipeFlowVisual {
  id: string;
  curve: THREE.CatmullRomCurve3;
  tubeMat: THREE.MeshStandardMaterial;
  particles: THREE.InstancedMesh;
  offsets: number[];
  active: boolean;
  speed: number;
}

interface ManagedLabel {
  obj: CSS2DObject;
  line: THREE.Line;
  viewTag: ViewMode;
  isSensor: boolean;
}

export class AquaLoopDigitalTwin {
  private container: HTMLElement;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private renderer: THREE.WebGLRenderer;
  private labelRenderer: CSS2DRenderer;
  private controls: OrbitControls;
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private pickablesPlant: THREE.Object3D[] = [];
  private pickablesLab: THREE.Object3D[] = [];
  private labPedestalPositions: Record<string, THREE.Vector3> = {};

  private plantGroup = new THREE.Group();
  private labGroup = new THREE.Group();

  private viewMode: ViewMode = "core";
  private labelsVisible = true;
  private sensorOverlayVisible = true;
  private lowGraphics = false;
  private disposed = false;
  private animFrame = 0;
  private clock = new THREE.Clock();
  private dummy = new THREE.Object3D();

  // Smooth camera transition targets
  private camGoalPos = new THREE.Vector3(1.5, 6.4, 13.8);
  private camGoalTarget = new THREE.Vector3(1.6, 2.0, 2.0);
  private camTransitioning = false;

  // Dynamic visuals
  private managedLabels: ManagedLabel[] = [];
  private serverLeds: THREE.MeshStandardMaterial[] = [];
  private coolingFan!: THREE.Group;
  private evapParticles!: THREE.Points;
  private evapPositions!: Float32Array;
  private tanks: Record<string, TankVisual> = {};
  private valves: Record<string, ValveVisual> = {};
  private pipes: Record<string, PipeFlowVisual> = {};
  private pumps: Record<string, { rotor: THREE.Object3D; running: boolean; mat: THREE.MeshStandardMaterial }> = {};
  private dataPackets: Array<{ curve: THREE.CatmullRomCurve3; mesh: THREE.Mesh; t: number; speed: number }> = [];
  private commandLinks: Record<
    "REUSE" | "TREAT" | "REJECT",
    {
      wireMat: THREE.MeshStandardMaterial;
      packets: Array<{ curve: THREE.CatmullRomCurve3; mesh: THREE.Mesh; t: number }>;
      active: boolean;
    }
  > = {} as any;
  private sensorMats: Record<string, THREE.MeshStandardMaterial[]> = {
    tds_ppm: [],
    water_temp_c: [],
    ambient_temp_c: [],
    ph: [],
  };
  private aiCoreGlowMat!: THREE.MeshStandardMaterial;
  private aiCoreRing!: THREE.Mesh;
  private retestBeaconMat!: THREE.MeshStandardMaterial;
  private collectionAlarmRingMat!: THREE.MeshStandardMaterial;
  private hasActiveAlarm = false;
  private alarmSeverity: "NONE" | "WARN" | "CRITICAL" = "NONE";
  private upAxis = new THREE.Vector3(0, 1, 0);
  private relay2Leds: THREE.MeshStandardMaterial[] = [];
  private relay1Leds: THREE.MeshStandardMaterial[] = [];
  private tdsLabelEl!: HTMLElement;
  private tempLabelEl!: HTMLElement;
  private phLabelEl!: HTMLElement;
  private dhtLabelEl!: HTMLElement;
  private aiLabelEl!: HTMLElement;
  private collectionLabelEl!: HTMLElement;

  private onPick: (spec: HardwareSpec | null) => void;
  private resizeObserver: ResizeObserver | null = null;

  constructor(container: HTMLElement, onPick: (spec: HardwareSpec | null) => void) {
    this.container = container;
    this.onPick = onPick;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xfce7ef);
    this.scene.fog = new THREE.FogExp2(0xfce7ef, 0.0055);

    const w = Math.max(container.clientWidth, 320);
    const h = Math.max(container.clientHeight, 240);

    this.camera = new THREE.PerspectiveCamera(42, w / h, 0.1, 240);
    this.camera.position.copy(this.camGoalPos);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    container.appendChild(this.renderer.domElement);

    this.labelRenderer = new CSS2DRenderer();
    this.labelRenderer.setSize(w, h);
    this.labelRenderer.domElement.style.position = "absolute";
    this.labelRenderer.domElement.style.top = "0";
    this.labelRenderer.domElement.style.left = "0";
    this.labelRenderer.domElement.style.pointerEvents = "none";
    container.appendChild(this.labelRenderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.03;
    this.controls.minDistance = 3.5;
    this.controls.maxDistance = 75;
    this.controls.target.copy(this.camGoalTarget);
    this.controls.addEventListener("start", () => {
      this.camTransitioning = false;
    });

    this.scene.add(this.plantGroup);
    this.scene.add(this.labGroup);
    this.labGroup.visible = false;

    this.buildLighting();
    this.buildPlantGround();
    this.buildHeroCoreStation();
    this.buildDataCentreAndCooling();
    this.buildTreatmentAndStorageZones();
    this.buildPipeNetworkValvesAndPumps();
    this.buildHardwareInspectionLab();

    this.updateLabelVisibility();

    this.renderer.domElement.addEventListener("pointerdown", this.handlePointerDown);
    window.addEventListener("resize", this.handleResize);
    if (typeof ResizeObserver !== "undefined") {
      this.resizeObserver = new ResizeObserver(() => this.handleResize());
      this.resizeObserver.observe(this.container);
    }
    requestAnimationFrame(() => this.handleResize());
    this.animate();
  }

  private buildLighting(): void {
    // Warm editorial studio daylight casting crisp soft shadows onto the cream/beige plant slab
    this.scene.add(new THREE.HemisphereLight(0xfffaf0, 0x263e2d, 0.95));

    const key = new THREE.DirectionalLight(0xfff8ea, 1.55);
    key.position.set(22, 34, 18);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.bias = -0.0005;
    key.shadow.camera.left = -36;
    key.shadow.camera.right = 36;
    key.shadow.camera.top = 28;
    key.shadow.camera.bottom = -28;
    this.scene.add(key);

    const fill = new THREE.DirectionalLight(0xf1e6cc, 0.55);
    fill.position.set(-20, 14, -14);
    this.scene.add(fill);
  }

  private buildPlantGround(): void {
    // Soft light-pink surrounding plane
    const outer = new THREE.Mesh(
      new THREE.PlaneGeometry(180, 140),
      new THREE.MeshStandardMaterial({ color: 0xfce7ef, roughness: 0.95 })
    );
    outer.rotation.x = -Math.PI / 2;
    outer.position.y = -0.35;
    this.plantGroup.add(outer);

    // Elevated blush-rose plant slab (x: -25..28, z: -17..11)
    const deckW = 54;
    const deckD = 29;
    const deckCx = 2.0;
    const deckCz = -3.0;
    const deck = new THREE.Mesh(
      new THREE.BoxGeometry(deckW, 0.4, deckD),
      new THREE.MeshStandardMaterial({ color: 0xf4cfe0, roughness: 0.88, metalness: 0.04 })
    );
    deck.position.set(deckCx, -0.2, deckCz);
    deck.receiveShadow = true;
    this.plantGroup.add(deck);

    // Deep moss-green curb edge
    const curb = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(deckW + 0.04, 0.42, deckD + 0.04)),
      new THREE.LineBasicMaterial({ color: 0x263e2d })
    );
    curb.position.copy(deck.position);
    this.plantGroup.add(curb);

    // Moss-green perimeter safety railings & posts (brand-consistent)
    const railMat = new THREE.MeshStandardMaterial({ color: 0x263e2d, roughness: 0.5, metalness: 0.25 });
    const postMat = new THREE.MeshStandardMaterial({ color: 0x30372d, roughness: 0.6, metalness: 0.3 });
    const xMin = deckCx - deckW / 2 + 0.35;
    const xMax = deckCx + deckW / 2 - 0.35;
    const zMin = deckCz - deckD / 2 + 0.35;
    const zMax = deckCz + deckD / 2 - 0.35;

    // Horizontal yellow safety rails along all 4 sides
    for (const y of [0.35, 0.72]) {
      const north = new THREE.Mesh(new THREE.BoxGeometry(deckW - 0.7, 0.045, 0.045), railMat);
      north.position.set(deckCx, y, zMin);
      this.plantGroup.add(north);
      const south = north.clone();
      south.position.z = zMax;
      this.plantGroup.add(south);

      const west = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.045, deckD - 0.7), railMat);
      west.position.set(xMin, y, deckCz);
      this.plantGroup.add(west);
      const east = west.clone();
      east.position.x = xMax;
      this.plantGroup.add(east);
    }

    // Perimeter railing posts
    const postGeo = new THREE.BoxGeometry(0.07, 0.8, 0.07);
    for (let x = xMin; x <= xMax + 0.01; x += 4.2) {
      for (const z of [zMin, zMax]) {
        const p = new THREE.Mesh(postGeo, postMat);
        p.position.set(x, 0.4, z);
        p.castShadow = true;
        this.plantGroup.add(p);
      }
    }
    for (let z = zMin + 4.0; z < zMax - 1.0; z += 4.2) {
      for (const x of [xMin, xMax]) {
        const p = new THREE.Mesh(postGeo, postMat);
        p.position.set(x, 0.4, z);
        p.castShadow = true;
        this.plantGroup.add(p);
      }
    }
  }

  private registerPickable(obj: THREE.Object3D, spec: HardwareSpec, isLab = false): void {
    const targetList = isLab ? this.pickablesLab : this.pickablesPlant;
    obj.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        child.userData.pickSpec = spec;
        targetList.push(child);
      }
    });
  }

  private addLeaderLabel(
    parent: THREE.Object3D,
    anchor: THREE.Vector3,
    labelPos: THREE.Vector3,
    text: string,
    isPhysical: boolean,
    viewTag: ViewMode,
    isSensor = false
  ): HTMLElement {
    const lineGeo = new THREE.BufferGeometry().setFromPoints([anchor, labelPos]);
    const lineMat = new THREE.LineBasicMaterial({
      color: isPhysical ? 0x22c55e : 0x38bdf8,
      transparent: true,
      opacity: 0.65,
    });
    const line = new THREE.Line(lineGeo, lineMat);
    parent.add(line);

    const div = document.createElement("div");
    div.className = `label-3d ${isPhysical ? "phys" : "virt"}`;
    div.textContent = text;
    const obj = new CSS2DObject(div);
    obj.position.copy(labelPos);
    parent.add(obj);

    this.managedLabels.push({ obj, line, viewTag, isSensor });
    return div;
  }

  private addSignalWire(points: THREE.Vector3[], color = 0x06b6d4, withPacket = true): void {
    const curve = new THREE.CatmullRomCurve3(points);
    const wire = new THREE.Mesh(
      new THREE.TubeGeometry(curve, 24, 0.045, 8, false),
      new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.35, roughness: 0.35 })
    );
    this.plantGroup.add(wire);

    if (withPacket) {
      const pkt = new THREE.Mesh(
        new THREE.SphereGeometry(0.095, 10, 10),
        new THREE.MeshStandardMaterial({ color: 0x22d3ee, emissive: 0x22d3ee, emissiveIntensity: 1.0 })
      );
      this.plantGroup.add(pkt);
      this.dataPackets.push({ curve, mesh: pkt, t: Math.random(), speed: 0.38 });
    }
  }

  /** Outbound AI Decision Gateway -> Valve Control Command Conduit with animated packets. */
  private addCommandLink(route: "REUSE" | "TREAT" | "REJECT", points: THREE.Vector3[], color: number): void {
    const curve = new THREE.CatmullRomCurve3(points);
    const wireMat = new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 0.12,
      transparent: true,
      opacity: 0.22,
      roughness: 0.35,
    });
    const wire = new THREE.Mesh(new THREE.TubeGeometry(curve, 28, 0.055, 8, false), wireMat);
    this.plantGroup.add(wire);

    const packets: Array<{ curve: THREE.CatmullRomCurve3; mesh: THREE.Mesh; t: number }> = [];
    const pktGeo = new THREE.OctahedronGeometry(0.16, 0);
    const pktMat = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.2 });
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(pktGeo, pktMat);
      m.visible = false;
      this.plantGroup.add(m);
      packets.push({ curve, mesh: m, t: i / 3 });
    }

    this.commandLinks[route] = { wireMat, packets, active: false };
  }

  private createTransparentTank(
    id: string,
    radius: number,
    height: number,
    waterColor: number,
    pos: THREE.Vector3,
    spec: HardwareSpec
  ): THREE.Group {
    const g = new THREE.Group();
    g.position.copy(pos);

    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(radius + 0.16, radius + 0.24, 0.32, 28),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.7, roughness: 0.35 })
    );
    base.position.y = 0.16;
    base.castShadow = true;
    base.receiveShadow = true;
    g.add(base);

    const glass = new THREE.Mesh(
      new THREE.CylinderGeometry(radius, radius, height, 28, 1, true),
      new THREE.MeshPhysicalMaterial({
        color: 0xbae6fd,
        transparent: true,
        opacity: 0.24,
        roughness: 0.1,
        metalness: 0.05,
        side: THREE.DoubleSide,
      })
    );
    glass.position.y = 0.32 + height / 2;
    g.add(glass);

    // Steel top & bottom flanges
    const flangeMat = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.8, roughness: 0.25 });
    for (const y of [0.34, 0.32 + height]) {
      const rim = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.065, 10, 32), flangeMat);
      rim.rotation.x = Math.PI / 2;
      rim.position.y = y;
      g.add(rim);
    }

    // Industrial dark-charcoal domed roof cap (matches ISA-101 silo aesthetic) except on open-top collection tank
    if (id !== "collection_tank" && id !== "cooling_basin") {
      const dome = new THREE.Mesh(
        new THREE.SphereGeometry(radius * 1.02, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.42),
        new THREE.MeshStandardMaterial({ color: 0x151921, roughness: 0.5, metalness: 0.35 })
      );
      dome.position.y = 0.32 + height - 0.12;
      dome.castShadow = true;
      g.add(dome);
    }

    const maxWaterH = height - 0.2;
    const waterMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(radius - 0.1, radius - 0.1, 1, 28),
      new THREE.MeshStandardMaterial({
        color: waterColor,
        transparent: true,
        opacity: 0.78,
        roughness: 0.25,
        metalness: 0.1,
      })
    );
    waterMesh.castShadow = true;
    waterMesh.scale.y = maxWaterH * 0.45;
    waterMesh.position.y = 0.36 + (maxWaterH * 0.45) / 2;
    g.add(waterMesh);

    this.tanks[id] = { waterMesh, maxWaterHeight: maxWaterH, baseY: 0.36 };
    this.registerPickable(g, spec, false);
    this.plantGroup.add(g);
    return g;
  }

  /** VIEW 1 HERO CENTREPIECE: Large Collection Tank + Owned Hardware Bench + AquaLoop AI Console */
  private buildHeroCoreStation(): void {
    // 1. Large Prominent Collection Tank (x = -2.8, z = 1.6)
    const collSpec: HardwareSpec = {
      id: "collection_tank",
      name: "Blowdown Collection Tank",
      ownership: "VIRTUAL / PROPOSED",
      functionDesc: "Collects eligible cooling-tower blowdown water for real-time quality monitoring.",
      roleInAquaLoop: "Entry basin where the owned TDS probe and waterproof temperature probe are submerged.",
      esp32Connection: "Houses TDS Probe & DS18B20 Probe connected to the ESP32 monitoring bench.",
      inputsOutputs: "Inlet: Cooling-tower blowdown | Outlet: Manifold to Reuse / Treatment / Reject valves.",
      location: "AquaLoop AI Core Foreground",
      stateKey: "tank:collection_tank",
    };
    this.createTransparentTank("collection_tank", 1.85, 3.6, 0x0ea5e9, new THREE.Vector3(-2.8, 0, 1.6), collSpec);
    // ISA-101 status collar around Collection Tank (subtle during normal op; pulses on HOLD/alarm)
    this.collectionAlarmRingMat = new THREE.MeshStandardMaterial({
      color: 0x0ea5e9,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.25,
    });
    const alarmCollar = new THREE.Mesh(new THREE.TorusGeometry(1.96, 0.06, 10, 32), this.collectionAlarmRingMat);
    alarmCollar.rotation.x = Math.PI / 2;
    alarmCollar.position.set(-2.8, 0.42, 1.6);
    this.plantGroup.add(alarmCollar);

    this.collectionLabelEl = this.addLeaderLabel(
      this.plantGroup,
      new THREE.Vector3(-2.8, 3.9, 1.6),
      new THREE.Vector3(-4.2, 5.2, 1.6),
      "Collection Tank (--%)",
      false,
      "core"
    );

    // 2. Submerged TDS Probe inside Collection Tank
    const tdsProbe = buildTdsProbeModel(1.15);
    tdsProbe.group.position.set(-2.15, 2.35, 1.9);
    this.plantGroup.add(tdsProbe.group);
    this.sensorMats.tds_ppm.push(tdsProbe.statusMat);
    this.registerPickable(tdsProbe.group, OWNED_HARDWARE_SPECS.tds_probe);
    this.tdsLabelEl = this.addLeaderLabel(
      this.plantGroup,
      new THREE.Vector3(-2.15, 3.4, 1.9),
      new THREE.Vector3(-1.8, 4.9, 2.6),
      "TDS Probe (OWNED · -- ppm)",
      true,
      "core",
      true
    );

    // 3. Submerged Waterproof Temperature Probe (DS18B20) inside Collection Tank
    const tempProbe = buildTempProbeModel(1.15);
    tempProbe.group.position.set(-3.35, 2.35, 1.25);
    this.plantGroup.add(tempProbe.group);
    this.sensorMats.water_temp_c.push(tempProbe.statusMat);
    this.registerPickable(tempProbe.group, OWNED_HARDWARE_SPECS.ds18b20_probe);
    this.tempLabelEl = this.addLeaderLabel(
      this.plantGroup,
      new THREE.Vector3(-3.35, 3.1, 1.25),
      new THREE.Vector3(-4.5, 4.3, 0.2),
      "Water Temp Probe (OWNED · -- °C)",
      true,
      "core",
      true
    );

    // 3b. Submerged Analog pH Electrode Probe inside Collection Tank (PROPOSED PHYSICAL)
    const phProbe = buildPhProbeModel(1.12);
    phProbe.group.position.set(-2.75, 2.35, 2.55);
    this.plantGroup.add(phProbe.group);
    this.sensorMats.ph.push(phProbe.statusMat);
    this.registerPickable(phProbe.group, OWNED_HARDWARE_SPECS.ph_probe);
    this.phLabelEl = this.addLeaderLabel(
      this.plantGroup,
      new THREE.Vector3(-2.75, 3.3, 2.55),
      new THREE.Vector3(-3.0, 4.65, 3.8),
      "Analog pH Probe (PROPOSED · -- pH)",
      false,
      "core",
      true
    );

    // 4. Industrial Hardware Monitoring Bench immediately beside Collection Tank (Moss Green base + Warm Cream top)
    const bench = new THREE.Mesh(
      new THREE.BoxGeometry(6.8, 1.4, 3.8),
      new THREE.MeshStandardMaterial({ color: 0x263e2d, metalness: 0.25, roughness: 0.55 })
    );
    bench.position.set(2.5, 0.7, 2.2);
    bench.castShadow = true;
    bench.receiveShadow = true;
    this.plantGroup.add(bench);

    const benchTop = new THREE.Mesh(
      new THREE.BoxGeometry(6.95, 0.1, 3.95),
      new THREE.MeshStandardMaterial({ color: 0xfff2f7, metalness: 0.1, roughness: 0.45 })
    );
    benchTop.position.set(2.5, 1.43, 2.2);
    this.plantGroup.add(benchTop);

    // 5. DHT11 Ambient Sensor mounted OUTSIDE the tank on an upright bracket
    const dhtPost = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.06, 1.5, 10),
      new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.7 })
    );
    dhtPost.position.set(-0.2, 2.15, 3.2);
    this.plantGroup.add(dhtPost);

    const dht = buildDht11Model(0.95);
    dht.group.position.set(-0.2, 2.95, 3.2);
    this.plantGroup.add(dht.group);
    this.sensorMats.ambient_temp_c.push(dht.statusMat);
    this.registerPickable(dht.group, OWNED_HARDWARE_SPECS.dht11);
    this.dhtLabelEl = this.addLeaderLabel(
      this.plantGroup,
      new THREE.Vector3(-0.2, 3.45, 3.2),
      new THREE.Vector3(-0.3, 4.45, 4.1),
      "DHT11 Ambient (OWNED · -- °C / --%)",
      true,
      "core",
      true
    );

    // 6. TDS Meter V1.0 Signal Module (separate PCB on bench)
    const tdsMod = buildTdsModuleModel(0.95);
    tdsMod.group.position.set(0.35, 1.56, 1.45);
    this.plantGroup.add(tdsMod.group);
    this.sensorMats.tds_ppm.push(tdsMod.ledMat);
    this.registerPickable(tdsMod.group, OWNED_HARDWARE_SPECS.tds_module);
    this.addLeaderLabel(
      this.plantGroup,
      new THREE.Vector3(0.35, 1.85, 1.45),
      new THREE.Vector3(0.2, 3.5, 0.3),
      "TDS Module V1.0 (OWNED)",
      true,
      "core",
      true
    );

    // 6b. pH Signal-Conditioning Module (BNC) outside tank on bench (PROPOSED PHYSICAL)
    const phMod = buildPhModuleModel(0.92);
    phMod.group.position.set(0.35, 1.56, 3.05);
    this.plantGroup.add(phMod.group);
    this.sensorMats.ph.push(phMod.ledMat);
    this.registerPickable(phMod.group, OWNED_HARDWARE_SPECS.ph_module);
    this.addLeaderLabel(
      this.plantGroup,
      new THREE.Vector3(0.35, 1.85, 3.05),
      new THREE.Vector3(0.7, 2.85, 4.45),
      "pH BNC Module (PROPOSED)",
      false,
      "core",
      true
    );

    // BNC Coaxial Cable from submerged pH Probe -> pH Signal-Conditioning Module BNC jack
    this.addSignalWire([
      new THREE.Vector3(-2.75, 3.35, 2.55),
      new THREE.Vector3(-1.45, 3.65, 2.85),
      new THREE.Vector3(-0.55, 1.85, 3.05),
    ], 0x38bdf8, true);

    // Analog output cable from pH Module -> ESP32 ADC1 (GPIO35)
    this.addSignalWire([
      new THREE.Vector3(1.12, 1.62, 3.05),
      new THREE.Vector3(1.75, 1.75, 2.75),
      new THREE.Vector3(2.15, 1.62, 2.65),
    ], 0x22d3ee, true);

    // 7. Prominent ESP32 Development Board (centre of bench)
    const esp = buildEsp32Model(1.0);
    esp.group.position.set(2.55, 1.56, 2.2);
    this.plantGroup.add(esp.group);
    this.registerPickable(esp.group, OWNED_HARDWARE_SPECS.esp32);
    this.addLeaderLabel(
      this.plantGroup,
      new THREE.Vector3(2.55, 1.85, 2.2),
      new THREE.Vector3(2.55, 3.65, 2.2),
      "ESP32 Controller (OWNED)",
      true,
      "core"
    );

    // 8. Two-Channel Relay Module (back-right of bench)
    const r2 = buildRelayModuleModel(2, 0.82);
    r2.group.position.set(4.85, 1.56, 1.25);
    this.plantGroup.add(r2.group);
    this.relay2Leds = r2.ledMats;
    this.registerPickable(r2.group, OWNED_HARDWARE_SPECS.relay_2ch);
    this.addLeaderLabel(
      this.plantGroup,
      new THREE.Vector3(4.85, 2.0, 1.25),
      new THREE.Vector3(4.9, 3.3, 0.2),
      "2-Ch Relay (OWNED · DISABLED)",
      true,
      "core"
    );

    // 9. Single-Channel Relay Module (front-right of bench — clearly separate)
    const r1 = buildRelayModuleModel(1, 0.85);
    r1.group.position.set(4.85, 1.56, 3.25);
    this.plantGroup.add(r1.group);
    this.relay1Leds = r1.ledMats;
    this.registerPickable(r1.group, OWNED_HARDWARE_SPECS.relay_1ch);
    this.addLeaderLabel(
      this.plantGroup,
      new THREE.Vector3(4.85, 2.0, 3.25),
      new THREE.Vector3(5.0, 3.05, 4.35),
      "1-Ch Relay (OWNED · DISABLED)",
      true,
      "core"
    );

    // 10. AQUALOOP AI DECISION GATEWAY Control Station (between Collection/Bench and Routing Manifold)
    const aiUnit = buildAiEngineConsole();
    aiUnit.group.position.set(8.4, 0, 2.0);
    this.plantGroup.add(aiUnit.group);
    this.aiCoreGlowMat = aiUnit.coreGlowMat;
    this.aiCoreRing = aiUnit.ring;
    const aiSpec: HardwareSpec = {
      id: "ai_engine",
      name: "AQUALOOP AI DECISION GATEWAY",
      ownership: "VIRTUAL / PROPOSED",
      functionDesc: "5-Stage Industrial Decision Gateway: Acquisition → Validation → AI Analysis → Hard Safety Evaluation → Control Authorisation.",
      roleInAquaLoop: "Central decision & authorisation authority. Water waits in the Collection Tank until this gateway authorises ROUTE_A_REUSE, ROUTE_B_TREAT, or ROUTE_C_REJECT (or enforces HOLD_FOR_VALIDATION).",
      esp32Connection: "Receives ESP32 live telemetry or Historical Dataset stream; sends interlocked valve commands to routing manifold.",
      inputsOutputs: "Outputs: ROUTE_A_REUSE | ROUTE_B_TREAT | ROUTE_C_REJECT | HOLD_FOR_VALIDATION + auditable SQLite log.",
      location: "Core Gateway Control Station (between Collection Tank & Routing Pipes)",
      stateKey: "decision",
    };
    this.registerPickable(aiUnit.group, aiSpec);
    this.aiLabelEl = this.addLeaderLabel(
      this.plantGroup,
      new THREE.Vector3(8.4, 4.4, 2.0),
      new THREE.Vector3(8.4, 5.7, 2.0),
      "AQUALOOP AI DECISION GATEWAY",
      false,
      "core"
    );

    // 11. Clean Sensor & Controller Cables + Animated Cyan Data Signals
    // TDS Probe -> TDS Module
    this.addSignalWire([
      new THREE.Vector3(-2.15, 3.45, 1.9),
      new THREE.Vector3(-1.1, 3.9, 1.7),
      new THREE.Vector3(0.75, 1.8, 1.45),
    ], 0x06b6d4, true);
    // TDS Module -> ESP32
    this.addSignalWire([
      new THREE.Vector3(0.35, 1.62, 1.85),
      new THREE.Vector3(1.3, 1.75, 2.1),
      new THREE.Vector3(1.5, 1.62, 2.2),
    ], 0x06b6d4, true);
    // DS18B20 Probe -> ESP32
    this.addSignalWire([
      new THREE.Vector3(-3.35, 3.05, 1.25),
      new THREE.Vector3(-1.4, 4.1, 0.7),
      new THREE.Vector3(1.5, 1.95, 1.6),
      new THREE.Vector3(2.2, 1.65, 1.7),
    ], 0x38bdf8, true);
    // DHT11 -> ESP32
    this.addSignalWire([
      new THREE.Vector3(-0.2, 2.9, 3.2),
      new THREE.Vector3(0.8, 2.2, 2.9),
      new THREE.Vector3(1.9, 1.65, 2.65),
    ], 0x38bdf8, true);
    // ESP32 -> 2-Ch Relay & 1-Ch Relay
    this.addSignalWire([
      new THREE.Vector3(3.6, 1.62, 1.9),
      new THREE.Vector3(4.2, 1.72, 1.4),
    ], 0x22c55e, false);
    this.addSignalWire([
      new THREE.Vector3(3.6, 1.62, 2.5),
      new THREE.Vector3(4.2, 1.72, 3.1),
    ], 0x22c55e, false);
    // ESP32 -> AquaLoop AI Engine Console (main animated telemetry link)
    this.addSignalWire([
      new THREE.Vector3(3.75, 1.68, 2.2),
      new THREE.Vector3(5.6, 2.5, 2.1),
      new THREE.Vector3(6.95, 1.7, 2.0),
    ], 0x22d3ee, true);

    // Outbound AI Decision Gateway -> Valve Command Conduits (shows which pipe AI commands to open!)
    this.addCommandLink(
      "REUSE",
      [
        new THREE.Vector3(8.4, 1.8, 1.1),
        new THREE.Vector3(6.0, 2.8, -4.5),
        new THREE.Vector3(0.8, 1.35, -8.3),
      ],
      0x22c55e
    );
    this.addCommandLink(
      "TREAT",
      [
        new THREE.Vector3(8.4, 1.8, 1.1),
        new THREE.Vector3(7.9, 2.5, -0.9),
        new THREE.Vector3(7.0, 1.35, -3.0),
      ],
      0xf59e0b
    );
    this.addCommandLink(
      "REJECT",
      [
        new THREE.Vector3(8.4, 1.8, 2.9),
        new THREE.Vector3(7.2, 2.4, 4.8),
        new THREE.Vector3(5.5, 1.15, 6.5),
      ],
      0xef4444
    );

    // System-level summary label for View 2 only
    this.addLeaderLabel(
      this.plantGroup,
      new THREE.Vector3(2.0, 4.0, 2.0),
      new THREE.Vector3(2.0, 7.2, 2.0),
      "AquaLoop AI Core (Collection + ESP32 + AI)",
      true,
      "system"
    );
  }

  /** VIEW 2 BACKGROUND LEFT: Data Centre Hall + Cooling Tower + Basin */
  private buildDataCentreAndCooling(): void {
    // Data Centre Building (x = -19, z = -7)
    const dc = new THREE.Group();
    dc.position.set(-19, 0, -7);

    const pad = new THREE.Mesh(
      new THREE.BoxGeometry(8.2, 0.3, 7.2),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.8 })
    );
    pad.position.y = 0.15;
    dc.add(pad);

    const glass = new THREE.Mesh(
      new THREE.BoxGeometry(7.8, 4.4, 6.8),
      new THREE.MeshPhysicalMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.13, roughness: 0.2 })
    );
    glass.position.y = 2.35;
    dc.add(glass);

    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(7.8, 4.4, 6.8)),
      new THREE.LineBasicMaterial({ color: 0x38bdf8 })
    );
    edges.position.y = 2.35;
    dc.add(edges);

    const rackMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.65, roughness: 0.35 });
    for (let i = 0; i < 6; i++) {
      const col = i % 3;
      const row = Math.floor(i / 3);
      const rack = new THREE.Mesh(new THREE.BoxGeometry(1.4, 3.1, 1.4), rackMat);
      rack.position.set(-2.3 + col * 2.3, 1.85, -1.6 + row * 3.2);
      rack.castShadow = true;
      dc.add(rack);

      const ledMat = new THREE.MeshStandardMaterial({ color: 0x22c55e, emissive: 0x22c55e, emissiveIntensity: 0.9 });
      this.serverLeds.push(ledMat);
      const led = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.1, 0.06), ledMat);
      led.position.set(rack.position.x, 2.7, rack.position.z + 0.72);
      dc.add(led);
    }

    const dcSpec: HardwareSpec = {
      id: "datacentre",
      name: "Data Centre Server Hall",
      ownership: "VIRTUAL / PROPOSED",
      functionDesc: "Server racks generating thermal heat load (450 kW simulated baseline) rejected to the cooling loop.",
      roleInAquaLoop: "Thermal source driving cooling-water circulation and evaporative cooling.",
      esp32Connection: "Not directly wired; simulated thermal load context.",
      inputsOutputs: "Heat load → circulating cooling loop.",
      location: "Facility West Wing",
      stateKey: "streams",
    };
    this.registerPickable(dc, dcSpec);
    this.plantGroup.add(dc);
    this.addLeaderLabel(this.plantGroup, new THREE.Vector3(-19, 4.6, -7), new THREE.Vector3(-19, 7.2, -7), "Data Centre Hall (Server Racks)", false, "system");

    // Cooling Tower & Basin (x = -10.5, z = -7)
    const basinSpec: HardwareSpec = {
      id: "cooling_basin",
      name: "Cooling Tower & Basin",
      ownership: "VIRTUAL / PROPOSED",
      functionDesc: "Rejects server heat via evaporation (unrecoverable loss) and discharges concentrated blowdown.",
      roleInAquaLoop: "Produces the eligible blowdown water stream evaluated by AquaLoop AI.",
      esp32Connection: "Blowdown piped to Collection Tank where physical probes sit.",
      inputsOutputs: "In: Freshwater Makeup + Approved Reuse | Out: Evaporation/Drift + Eligible Blowdown.",
      location: "Facility Cooling Yard",
      stateKey: "tank:cooling_basin",
    };
    this.createTransparentTank("cooling_basin", 2.3, 1.7, 0x38bdf8, new THREE.Vector3(-10.5, 0, -7), basinSpec);

    const ctGroup = new THREE.Group();
    ctGroup.position.set(-10.5, 0, -7);
    const housing = new THREE.Mesh(
      new THREE.CylinderGeometry(1.9, 2.25, 3.1, 18),
      new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.45, roughness: 0.45 })
    );
    housing.position.y = 3.45;
    housing.castShadow = true;
    ctGroup.add(housing);

    this.coolingFan = new THREE.Group();
    this.coolingFan.position.set(0, 5.05, 0);
    const bladeMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.75, roughness: 0.25 });
    for (let i = 0; i < 4; i++) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.1, 0.4), bladeMat);
      b.rotation.y = (i * Math.PI) / 4;
      this.coolingFan.add(b);
    }
    ctGroup.add(this.coolingFan);

    // Evaporation plume
    const cnt = 50;
    const pos = new Float32Array(cnt * 3);
    for (let i = 0; i < cnt; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 2.0;
      pos[i * 3 + 1] = 5.3 + Math.random() * 3.0;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 2.0;
    }
    this.evapPositions = pos;
    const evapGeo = new THREE.BufferGeometry();
    evapGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    this.evapParticles = new THREE.Points(
      evapGeo,
      new THREE.PointsMaterial({ color: 0xe0f2fe, size: 0.3, transparent: true, opacity: 0.5 })
    );
    ctGroup.add(this.evapParticles);

    this.registerPickable(ctGroup, basinSpec);
    this.plantGroup.add(ctGroup);
    this.addLeaderLabel(this.plantGroup, new THREE.Vector3(-10.5, 5.2, -7), new THREE.Vector3(-10.5, 8.6, -7), "Cooling Tower & Basin", false, "system");
  }

  /** VIEW 2 BACKGROUND RIGHT: Filtration, RO, Treatment Tank, Retesting Tank, Reuse & Reject Tanks */
  private buildTreatmentAndStorageZones(): void {
    // Particle Filtration Vessel (x = 12.8, z = -3)
    const filtGroup = new THREE.Group();
    filtGroup.position.set(12.8, 0, -3);
    const filtMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.85, 0.85, 2.7, 18),
      new THREE.MeshStandardMaterial({ color: 0xf59e0b, metalness: 0.5, roughness: 0.35 })
    );
    filtMesh.position.y = 1.45;
    filtMesh.castShadow = true;
    filtGroup.add(filtMesh);
    this.registerPickable(filtGroup, {
      id: "filtration",
      name: "Particle Filtration Unit",
      ownership: "VIRTUAL / PROPOSED",
      functionDesc: "Removes suspended solids / turbidity ONLY. Does NOT remove dissolved salts (0% TDS reduction).",
      roleInAquaLoop: "Pre-treatment stage ahead of Reverse Osmosis on Path B (AMBER).",
      esp32Connection: "Virtual simulated unit.",
      inputsOutputs: "Reduces turbidity; passes dissolved solids unchanged to RO.",
      location: "Treatment Zone (Path B)",
      stateKey: "treatment",
    });
    this.plantGroup.add(filtGroup);

    // RO Desalination Pressure Vessels (x = 16.0, z = -3)
    const roGroup = new THREE.Group();
    roGroup.position.set(16.0, 0, -3);
    const roMat = new THREE.MeshStandardMaterial({ color: 0x0ea5e9, metalness: 0.55, roughness: 0.28 });
    for (let i = 0; i < 2; i++) {
      const v = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 2.6, 18), roMat);
      v.rotation.z = Math.PI / 2;
      v.position.set(0, 1.0 + i * 0.95, 0);
      v.castShadow = true;
      roGroup.add(v);
    }
    this.registerPickable(roGroup, {
      id: "ro_unit",
      name: "Reverse Osmosis (RO) Desalination Unit",
      ownership: "VIRTUAL / PROPOSED",
      functionDesc: "Reduces dissolved solids (TDS) and splits inflow into permeate + concentrate reject stream.",
      roleInAquaLoop: "Required whenever dissolved-solids reduction is needed before retesting.",
      esp32Connection: "Virtual simulated unit.",
      inputsOutputs: "75% permeate → Treatment Holding Tank | 25% concentrate → Reject Tank.",
      location: "Treatment Zone (Path B)",
      stateKey: "treatment",
    });
    this.plantGroup.add(roGroup);
    this.addLeaderLabel(this.plantGroup, new THREE.Vector3(14.5, 2.6, -3), new THREE.Vector3(14.5, 5.4, -3), "Filtration + RO Treatment", false, "system");

    // Treatment Holding Tank (x = 19.4, z = -3)
    this.createTransparentTank("treatment_tank", 1.25, 2.6, 0xf59e0b, new THREE.Vector3(19.4, 0, -3), {
      id: "treatment_tank",
      name: "Treatment Holding Tank",
      ownership: "VIRTUAL / PROPOSED",
      functionDesc: "Holds treated permeate pending mandatory post-treatment quality verification.",
      roleInAquaLoop: "Buffer tank before the Retest Station.",
      esp32Connection: "Virtual simulated tank.",
      inputsOutputs: "In: RO Permeate | Out: Mandatory Retest Station.",
      location: "Treatment Zone (Path B)",
      stateKey: "tank:treatment_tank",
    });

    // Mandatory Retest Tank / Station (x = 22.8, z = -3)
    const retestG = new THREE.Group();
    retestG.position.set(22.8, 0, -3);
    const rtTank = new THREE.Mesh(
      new THREE.CylinderGeometry(0.95, 0.95, 2.0, 18),
      new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.55, roughness: 0.35 })
    );
    rtTank.position.y = 1.0;
    retestG.add(rtTank);
    this.retestBeaconMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, emissive: 0x64748b, emissiveIntensity: 0.85 });
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.36, 16, 16), this.retestBeaconMat);
    beacon.position.y = 2.35;
    retestG.add(beacon);
    this.registerPickable(retestG, {
      id: "retest_station",
      name: "Mandatory Retesting Tank & Station",
      ownership: "VIRTUAL / PROPOSED",
      functionDesc: "Re-evaluates post-treatment water against the exact same hard safety rules.",
      roleInAquaLoop: "Approves reuse ONLY if all configured requirements pass; otherwise isolates to Reject Tank.",
      esp32Connection: "Virtual simulated verification station.",
      inputsOutputs: "PASS → Approved Reuse Tank | FAIL → Reject / Isolation Tank.",
      location: "Treatment Outlet",
      stateKey: "treatment",
    });
    this.plantGroup.add(retestG);
    this.addLeaderLabel(this.plantGroup, new THREE.Vector3(22.8, 2.7, -3), new THREE.Vector3(22.8, 5.2, -3), "Mandatory Retest Station", false, "system");

    // Approved Reuse Storage Tank (Path A, GREEN — x = 21.5, z = -11.5)
    this.createTransparentTank("reuse_tank", 1.75, 3.2, 0x22c55e, new THREE.Vector3(21.5, 0, -11.5), {
      id: "reuse_tank",
      name: "Approved Reuse Storage Tank (Path A)",
      ownership: "VIRTUAL / PROPOSED",
      functionDesc: "Stores approved recovered water for return as cooling-tower make-up.",
      roleInAquaLoop: "Receives direct GREEN reuse and post-treatment RETEST PASS water.",
      esp32Connection: "Virtual tank; level driven by backend mass balance.",
      inputsOutputs: "In: Path A Reuse + Retest PASS | Out: Cooling Basin Make-up Return.",
      location: "Reuse Storage Yard (North-East)",
      stateKey: "tank:reuse_tank",
    });
    this.addLeaderLabel(this.plantGroup, new THREE.Vector3(21.5, 3.6, -11.5), new THREE.Vector3(21.5, 6.2, -11.5), "Approved Reuse Tank (Path A)", false, "system");

    // Reject / Isolation Tank (Path C, RED — x = 21.5, z = 6.5)
    this.createTransparentTank("reject_tank", 1.65, 3.0, 0xef4444, new THREE.Vector3(21.5, 0, 6.5), {
      id: "reject_tank",
      name: "Reject / Isolation Tank (Path C)",
      ownership: "VIRTUAL / PROPOSED",
      functionDesc: "Segregates rejected blowdown, failed-retest water, and RO concentrate.",
      roleInAquaLoop: "Fail-safe isolation destination preventing non-compliant water from entering reuse.",
      esp32Connection: "Virtual tank; level driven by backend mass balance.",
      inputsOutputs: "In: Path C Reject + Retest FAIL + RO Concentrate.",
      location: "Isolation Yard (South-East)",
      stateKey: "tank:reject_tank",
    });
    this.addLeaderLabel(this.plantGroup, new THREE.Vector3(21.5, 3.4, 6.5), new THREE.Vector3(21.5, 6.0, 6.5), "Reject / Isolation Tank (Path C)", false, "system");
  }

  private createPipeWithFlow(id: string, points: THREE.Vector3[], color: number, count = 18): void {
    const curve = new THREE.CatmullRomCurve3(points);
    const tubeMat = new THREE.MeshStandardMaterial({
      color,
      transparent: true,
      opacity: 0.45,
      roughness: 0.3,
      metalness: 0.45,
    });
    this.plantGroup.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 44, 0.16, 10, false), tubeMat));

    // Directional flow cones oriented tangent to the pipe curve for unmistakable flow direction
    const inst = new THREE.InstancedMesh(
      new THREE.ConeGeometry(0.14, 0.34, 8),
      new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.95 }),
      count
    );
    inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.plantGroup.add(inst);

    this.pipes[id] = {
      id,
      curve,
      tubeMat,
      particles: inst,
      offsets: Array.from({ length: count }, (_, i) => i / count),
      active: false,
      speed: 0.25,
    };
  }

  private createValve(id: string, label: string, pos: THREE.Vector3): void {
    const g = new THREE.Group();
    g.position.copy(pos);

    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.32, 0.48, 14),
      new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.75, roughness: 0.28 })
    );
    g.add(body);

    const handleGroup = new THREE.Group();
    handleGroup.position.y = 0.32;
    const indMat = new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xef4444, emissiveIntensity: 0.65 });
    handleGroup.add(new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.12, 0.14), indMat));
    g.add(handleGroup);

    this.registerPickable(g, {
      id: `valve_${id}`,
      name: label,
      ownership: "VIRTUAL / PROPOSED",
      functionDesc: "Software-interlocked routing valve (mutually exclusive routes).",
      roleInAquaLoop: "Opens/closes strictly according to backend Decision Engine + Interlock Engine.",
      esp32Connection: "Mapped logically to relay channels (physical actuation DISABLED by default).",
      inputsOutputs: "Binary OPEN / CLOSED state with safe close-before-open transition.",
      location: "Pipe Routing Manifold",
      stateKey: `valve:${id}`,
    });
    this.plantGroup.add(g);
    this.valves[id] = { handleGroup, indicatorMat: indMat, targetAngle: Math.PI / 2 };
  }

  private buildPipeNetworkValvesAndPumps(): void {
    // Circulating loop (BLUE)
    this.createPipeWithFlow("cooling_hot", [new THREE.Vector3(-15.0, 1.8, -7.8), new THREE.Vector3(-12.7, 1.8, -7.8)], 0x3b82f6, 10);
    this.createPipeWithFlow("cooling_cold", [new THREE.Vector3(-12.7, 0.9, -6.2), new THREE.Vector3(-15.0, 0.9, -6.2)], 0x38bdf8, 10);

    // Makeup Inlet (BLUE)
    this.createPipeWithFlow("makeup", [new THREE.Vector3(-10.5, 0.9, -14.2), new THREE.Vector3(-10.5, 0.9, -9.3)], 0x38bdf8, 12);
    this.createValve("makeup_valve", "Freshwater Makeup Valve", new THREE.Vector3(-10.5, 0.9, -12.0));

    // Blowdown -> Collection Tank (BLUE)
    this.createPipeWithFlow("blowdown", [
      new THREE.Vector3(-8.8, 0.8, -5.2),
      new THREE.Vector3(-6.4, 0.8, -1.6),
      new THREE.Vector3(-4.6, 0.8, 1.4),
    ], 0x38bdf8, 16);

    // Path A: Direct Reuse (GREEN)
    this.createPipeWithFlow("path_reuse", [
      new THREE.Vector3(-2.8, 0.9, -0.3),
      new THREE.Vector3(-0.5, 0.9, -7.5),
      new THREE.Vector3(9.0, 0.9, -11.5),
      new THREE.Vector3(19.6, 0.9, -11.5),
    ], 0x22c55e, 26);
    this.createValve("reuse_valve", "Path A: Direct Reuse Valve", new THREE.Vector3(0.8, 0.9, -8.3));

    // Reuse Return -> Cooling Basin (GREEN)
    this.createPipeWithFlow("reuse_return", [
      new THREE.Vector3(21.5, 0.65, -13.4),
      new THREE.Vector3(6.0, 0.65, -15.0),
      new THREE.Vector3(-8.5, 0.65, -9.0),
    ], 0x4ade80, 22);

    // Path B: Treatment Train (AMBER)
    this.createPipeWithFlow("path_treat", [
      new THREE.Vector3(-1.1, 0.9, 0.7),
      new THREE.Vector3(5.5, 0.9, -3.0),
      new THREE.Vector3(12.8, 0.9, -3.0),
      new THREE.Vector3(16.0, 0.9, -3.0),
      new THREE.Vector3(19.4, 0.9, -3.0),
      new THREE.Vector3(22.0, 0.9, -3.0),
    ], 0xf59e0b, 30);
    this.createValve("treat_valve", "Path B: Treatment Feed Valve", new THREE.Vector3(7.0, 0.9, -3.0));

    // Retest PASS -> Reuse Tank (GREEN)
    this.createPipeWithFlow("retest_pass", [
      new THREE.Vector3(22.8, 1.0, -4.0),
      new THREE.Vector3(22.8, 1.0, -8.0),
      new THREE.Vector3(22.2, 1.0, -9.7),
    ], 0x22c55e, 14);
    this.createValve("retest_pass_valve", "Retest PASS → Reuse Valve", new THREE.Vector3(22.8, 1.0, -6.5));

    // Retest FAIL -> Reject Tank (RED)
    this.createPipeWithFlow("retest_fail", [
      new THREE.Vector3(22.8, 1.0, -2.0),
      new THREE.Vector3(22.8, 1.0, 2.5),
      new THREE.Vector3(22.2, 1.0, 4.8),
    ], 0xef4444, 14);
    this.createValve("retest_reject_valve", "Retest FAIL → Reject Valve", new THREE.Vector3(22.8, 1.0, 1.2));

    // Path C: Direct Reject / Isolate (RED)
    this.createPipeWithFlow("path_reject", [
      new THREE.Vector3(-2.8, 0.7, 3.5),
      new THREE.Vector3(1.5, 0.7, 6.5),
      new THREE.Vector3(12.0, 0.7, 6.5),
      new THREE.Vector3(19.8, 0.7, 6.5),
    ], 0xef4444, 26);
    this.createValve("reject_valve", "Path C: Reject / Isolate Valve", new THREE.Vector3(5.5, 0.7, 6.5));

    // Pumps
    const pumpSpecs: Array<[string, string, THREE.Vector3]> = [
      ["circulating_pump", "Circulating Pump", new THREE.Vector3(-13.8, 0.45, -6.2)],
      ["collection_pump", "Collection Pump", new THREE.Vector3(-6.4, 0.45, -1.6)],
      ["treatment_pump", "RO Feed Pump", new THREE.Vector3(14.4, 0.45, -3.0)],
      ["reuse_pump", "Reuse Transfer Pump", new THREE.Vector3(15.5, 0.45, -11.5)],
      ["reject_pump", "Reject Transfer Pump", new THREE.Vector3(15.5, 0.45, 6.5)],
    ];
    for (const [id, name, pos] of pumpSpecs) {
      const g = new THREE.Group();
      g.position.copy(pos);
      const mat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, metalness: 0.65, roughness: 0.3 });
      g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.5, 14), mat));
      const rotor = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.08, 0.16), new THREE.MeshStandardMaterial({ color: 0xf8fafc }));
      rotor.position.y = 0.3;
      g.add(rotor);
      this.registerPickable(g, {
        id: `pump_${id}`,
        name,
        ownership: "VIRTUAL / PROPOSED",
        functionDesc: "Simulated industrial transfer pump.",
        roleInAquaLoop: "Runs only when its associated route valve is OPEN.",
        esp32Connection: "Virtual simulated equipment.",
        inputsOutputs: "Drives simulated flow rate.",
        location: "Pipe Network",
        stateKey: `pump:${id}`,
      });
      this.plantGroup.add(g);
      this.pumps[id] = { rotor, running: false, mat };
    }
  }

  /** VIEW 3: Dedicated Hardware Inspection Lab (9 owned components on clean studio pedestals) */
  private buildHardwareInspectionLab(): void {
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(42, 34),
      new THREE.MeshStandardMaterial({ color: 0xf4cfe0, roughness: 0.85, metalness: 0.05 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.labGroup.add(floor);

    const grid = new THREE.GridHelper(36, 24, 0x263e2d, 0xe6b5c9);
    grid.position.y = 0.01;
    this.labGroup.add(grid);

    const items: Array<{ key: keyof typeof OWNED_HARDWARE_SPECS; build: () => THREE.Object3D; yOffset: number; proposed?: boolean }> = [
      { key: "esp32", build: () => buildEsp32Model(1.25).group, yOffset: 1.5 },
      { key: "tds_module", build: () => buildTdsModuleModel(1.5).group, yOffset: 1.5 },
      { key: "tds_probe", build: () => buildTdsProbeModel(1.4).group, yOffset: 2.4 },
      { key: "ds18b20_probe", build: () => buildTempProbeModel(1.45).group, yOffset: 2.4 },
      { key: "dht11", build: () => buildDht11Model(1.6).group, yOffset: 1.55 },
      { key: "ph_probe", build: () => buildPhProbeModel(1.4).group, yOffset: 2.4, proposed: true },
      { key: "ph_module", build: () => buildPhModuleModel(1.45).group, yOffset: 1.5, proposed: true },
      { key: "relay_2ch", build: () => buildRelayModuleModel(2, 1.25).group, yOffset: 1.5 },
      { key: "relay_1ch", build: () => buildRelayModuleModel(1, 1.45).group, yOffset: 1.5 },
      { key: "breadboard", build: () => buildBreadboardModel(1.05), yOffset: 1.5 },
      { key: "jumper_kit", build: () => buildJumperKitModel(1.45), yOffset: 1.45 },
    ];

    const pedMat = new THREE.MeshStandardMaterial({ color: 0x162238, metalness: 0.55, roughness: 0.35 });
    const ownedRingMat = new THREE.MeshStandardMaterial({ color: 0x22c55e, emissive: 0x22c55e, emissiveIntensity: 0.45 });
    const proposedRingMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x38bdf8, emissiveIntensity: 0.5 });

    items.forEach((item, idx) => {
      const col = idx % 4;
      const row = Math.floor(idx / 4);
      const x = (col - 1.5) * 6.0;
      const z = (row - 1) * 5.8;

      const ped = new THREE.Group();
      ped.position.set(x, 0, z);

      const base = new THREE.Mesh(new THREE.CylinderGeometry(2.05, 2.25, 1.3, 28), pedMat);
      base.position.y = 0.65;
      base.castShadow = true;
      base.receiveShadow = true;
      ped.add(base);

      const rim = new THREE.Mesh(new THREE.TorusGeometry(2.06, 0.05, 10, 32), item.proposed ? proposedRingMat : ownedRingMat);
      rim.rotation.x = Math.PI / 2;
      rim.position.y = 1.3;
      ped.add(rim);

      const model = item.build();
      model.position.y = item.yOffset;
      ped.add(model);

      const spec = OWNED_HARDWARE_SPECS[item.key];
      this.registerPickable(ped, spec, true);
      this.labPedestalPositions[spec.id] = new THREE.Vector3(x, 1.6, z);
      this.labGroup.add(ped);

      this.addLeaderLabel(
        this.labGroup,
        new THREE.Vector3(x, 2.3, z),
        new THREE.Vector3(x, 3.65, z),
        `${idx + 1}. ${spec.name}${item.proposed ? " [PROPOSED]" : ""}`,
        !item.proposed,
        "lab"
      );
    });
  }

  public setViewMode(mode: ViewMode): void {
    this.viewMode = mode;
    this.plantGroup.visible = mode !== "lab";
    this.labGroup.visible = mode === "lab";
    this.updateLabelVisibility();
    this.focusCamera(mode);
  }

  public getViewMode(): ViewMode {
    return this.viewMode;
  }

  public focusCamera(target: CameraFocusId): void {
    if (target === "lab" && this.viewMode !== "lab") {
      this.setViewMode("lab");
      return;
    }
    if (target !== "lab" && target !== "reset" && this.viewMode === "lab") {
      this.viewMode = target === "system" ? "system" : "core";
      this.plantGroup.visible = true;
      this.labGroup.visible = false;
      this.updateLabelVisibility();
    }

    const presets: Record<CameraFocusId, [THREE.Vector3, THREE.Vector3]> = {
      core: [new THREE.Vector3(1.5, 6.4, 13.8), new THREE.Vector3(1.6, 2.0, 2.0)],
      reset:
        this.viewMode === "lab"
          ? [new THREE.Vector3(0, 14.5, 19.5), new THREE.Vector3(0, 1.2, 0.5)]
          : this.viewMode === "system"
          ? [new THREE.Vector3(4, 21, 33), new THREE.Vector3(3, 1.5, -2.5)]
          : [new THREE.Vector3(1.5, 6.4, 13.8), new THREE.Vector3(1.6, 2.0, 2.0)],
      system: [new THREE.Vector3(4, 21, 33), new THREE.Vector3(3, 1.5, -2.5)],
      lab: [new THREE.Vector3(0, 15.5, 22.0), new THREE.Vector3(0, 1.2, 0.5)],
      esp32: [new THREE.Vector3(2.6, 4.1, 6.4), new THREE.Vector3(2.55, 1.6, 2.2)],
      gateway: [new THREE.Vector3(8.4, 5.2, 9.2), new THREE.Vector3(8.4, 2.1, 2.0)],
      sensor_station: [new THREE.Vector3(-0.4, 5.1, 9.6), new THREE.Vector3(-0.8, 2.2, 1.9)],
      collection_tank: [new THREE.Vector3(-5.8, 5.2, 7.6), new THREE.Vector3(-2.8, 2.1, 1.6)],
      treatment_station: [new THREE.Vector3(17.5, 7.8, 8.8), new THREE.Vector3(17.2, 1.6, -3.0)],
      reuse_storage: [new THREE.Vector3(28.5, 7.5, -4.5), new THREE.Vector3(21.5, 1.8, -11.5)],
    };

    const [p, t] = presets[target] || presets.core;
    this.camGoalPos.copy(p);
    this.camGoalTarget.copy(t);
    this.camTransitioning = true;
  }

  public focusLabComponent(id: string): void {
    const pos = this.labPedestalPositions[id];
    if (!pos) return;
    if (this.viewMode !== "lab") this.setViewMode("lab");
    this.camGoalTarget.copy(pos);
    this.camGoalPos.set(pos.x, pos.y + 2.9, pos.z + 5.2);
    this.camTransitioning = true;
    const spec = OWNED_HARDWARE_SPECS[id];
    if (spec) this.onPick(spec);
  }

  public setLabelsVisible(v: boolean): void {
    this.labelsVisible = v;
    this.updateLabelVisibility();
  }

  public setSensorOverlayVisible(v: boolean): void {
    this.sensorOverlayVisible = v;
    this.updateLabelVisibility();
  }

  public setLowGraphics(low: boolean): void {
    this.lowGraphics = low;
    this.renderer.shadowMap.enabled = !low;
    this.renderer.setPixelRatio(low ? 1 : Math.min(window.devicePixelRatio, 2));
  }

  private updateLabelVisibility(): void {
    for (const m of this.managedLabels) {
      const show = this.labelsVisible && m.viewTag === this.viewMode && (this.sensorOverlayVisible || !m.isSensor);
      m.obj.visible = show;
      m.line.visible = show;
    }
  }

  /** Apply authoritative backend SimulationState to every 3D element. */
  public applyState(state: SimulationState): void {
    // 1. Tanks
    for (const [tid, tState] of Object.entries(state.tanks)) {
      const vis = this.tanks[tid];
      if (!vis) continue;
      const frac = Math.max(0.05, Math.min(1, tState.level_pct / 100));
      const h = vis.maxWaterHeight * frac;
      vis.waterMesh.scale.y = h;
      vis.waterMesh.position.y = vis.baseY + h / 2;
    }
    if (this.collectionLabelEl && state.tanks.collection_tank) {
      const ct = state.tanks.collection_tank;
      this.collectionLabelEl.textContent = `Collection Tank (${ct.level_pct.toFixed(0)}% · ${ct.volume_l.toFixed(0)} L)`;
    }

    // 2. Live sensor labels & health LEDs
    const tds = state.sensors.tds_ppm;
    const wt = state.sensors.water_temp_c;
    const ph = state.sensors.ph;
    const amb = state.sensors.ambient_temp_c;
    const rh = state.sensors.relative_humidity_pct;
    if (this.tdsLabelEl) {
      this.tdsLabelEl.textContent = `TDS Probe (OWNED · ${tds?.value !== null && tds?.value !== undefined ? tds.value + " ppm" : "Not available"})`;
    }
    if (this.tempLabelEl) {
      this.tempLabelEl.textContent = `Water Temp Probe (OWNED · ${wt?.value !== null && wt?.value !== undefined ? wt.value + " °C" : "Not available"})`;
    }
    if (this.phLabelEl) {
      const phStr = ph?.value !== null && ph?.value !== undefined ? `${ph.value} pH` : "DISCONNECTED";
      const vStr = state.ph_sensor?.analog_voltage_v !== null && state.ph_sensor?.analog_voltage_v !== undefined ? ` · ${state.ph_sensor.analog_voltage_v}V` : "";
      this.phLabelEl.textContent = `Analog pH Probe (PROPOSED · ${phStr}${vStr})`;
    }
    if (this.dhtLabelEl) {
      const aStr = amb?.value !== null && amb?.value !== undefined ? `${amb.value}°C` : "N/A";
      const hStr = rh?.value !== null && rh?.value !== undefined ? `${rh.value}%` : "N/A";
      this.dhtLabelEl.textContent = `DHT11 Ambient (OWNED · ${aStr} / ${hStr})`;
    }

    for (const [key, mats] of Object.entries(this.sensorMats)) {
      const s = state.sensors[key];
      const col = !s || s.health === "FAILED" ? 0xef4444 : s.health === "SUSPECT" ? 0xf59e0b : (key === "ph" ? 0x38bdf8 : 0x22c55e);
      for (const m of mats) {
        m.color.setHex(col);
        m.emissive.setHex(col);
      }
    }

    // 3. AI Decision Gateway Console & Decision colour (Moss Green, Tomato Orange, Warm Muted Hold)
    const decCol =
      state.decision.outcome === "GREEN"
        ? 0x263e2d
        : state.decision.outcome === "AMBER"
        ? 0xf4512b
        : state.decision.outcome === "HOLD"
        ? 0x77715f
        : 0xf4512b;
    this.aiCoreGlowMat.color.setHex(decCol);
    this.aiCoreGlowMat.emissive.setHex(decCol);
    if (this.aiLabelEl) {
      this.aiLabelEl.textContent = `AI DECISION GATEWAY → ${state.decision.decision_code}`;
    }

    // 3b. ISA-101 Process Alarm State (drives subtle pulsing on affected 3D equipment)
    const held = state.decision.outcome === "HOLD";
    const red = state.decision.outcome === "RED";
    const amber = state.decision.outcome === "AMBER";
    this.hasActiveAlarm = held || red || state.ai.is_anomaly || state.treatment.retest_result === "FAIL";
    this.alarmSeverity = held || red ? "CRITICAL" : amber || state.ai.is_anomaly ? "WARN" : "NONE";
    const collarCol = held ? 0x77715f : red || amber ? 0xf4512b : 0x263e2d;
    this.collectionAlarmRingMat.color.setHex(collarCol);
    this.collectionAlarmRingMat.emissive.setHex(collarCol);

    // 4. Relay board indicator LEDs (reflect route logic while physical actuation stays disabled)
    if (this.relay2Leds.length >= 2) {
      const rOn = state.valves.reuse_valve?.state === "OPEN";
      const tOn = state.valves.treat_valve?.state === "OPEN";
      this.relay2Leds[0].color.setHex(rOn ? 0x22c55e : 0x475569);
      this.relay2Leds[0].emissive.setHex(rOn ? 0x22c55e : 0x1e293b);
      this.relay2Leds[1].color.setHex(tOn ? 0xf59e0b : 0x475569);
      this.relay2Leds[1].emissive.setHex(tOn ? 0xf59e0b : 0x1e293b);
    }
    if (this.relay1Leds.length >= 1) {
      const jOn = state.valves.reject_valve?.state === "OPEN";
      this.relay1Leds[0].color.setHex(jOn ? 0xef4444 : 0x475569);
      this.relay1Leds[0].emissive.setHex(jOn ? 0xef4444 : 0x1e293b);
    }

    // 5. Valves & Retest Beacon
    for (const [vid, vState] of Object.entries(state.valves)) {
      const vis = this.valves[vid];
      if (!vis) continue;
      const open = vState.state === "OPEN";
      vis.targetAngle = open ? 0 : Math.PI / 2;
      const col = open ? 0x22c55e : 0xef4444;
      vis.indicatorMat.color.setHex(col);
      vis.indicatorMat.emissive.setHex(col);
    }
    const rt = state.treatment.retest_result;
    const rtCol = rt === "PASS" ? 0x22c55e : rt === "FAIL" ? 0xef4444 : 0x64748b;
    this.retestBeaconMat.color.setHex(rtCol);
    this.retestBeaconMat.emissive.setHex(rtCol);

    // 6. Pipes (active ONLY on OPEN routes!) + Outbound AI Command Links (only active on authorised route!)
    const activeRoute = state.decision.route;
    for (const rKey of ["REUSE", "TREAT", "REJECT"] as const) {
      const link = this.commandLinks[rKey];
      if (!link) continue;
      const isCmdActive = activeRoute === rKey && state.gateway.authorisation_status === "AUTHORISED";
      link.active = isCmdActive;
      link.wireMat.opacity = isCmdActive ? 0.88 : 0.15;
      link.wireMat.emissiveIntensity = isCmdActive ? 0.85 : 0.08;
      for (const p of link.packets) {
        p.mesh.visible = isCmdActive;
      }
    }

    const fSpeed = Math.max(0.14, Math.min(0.8, (state.streams.blowdown_lpm || 10) / 28));
    this.setPipeFlow("cooling_hot", true, 0.34);
    this.setPipeFlow("cooling_cold", true, 0.34);
    this.setPipeFlow("makeup", state.valves.makeup_valve?.state === "OPEN", 0.28);
    this.setPipeFlow("blowdown", state.streams.blowdown_lpm > 0, fSpeed);
    this.setPipeFlow("path_reuse", state.valves.reuse_valve?.state === "OPEN", fSpeed);
    this.setPipeFlow("reuse_return", state.streams.reuse_return_lpm > 0.05, fSpeed);
    this.setPipeFlow("path_treat", state.valves.treat_valve?.state === "OPEN", fSpeed);
    this.setPipeFlow("retest_pass", state.valves.retest_pass_valve?.state === "OPEN", fSpeed);
    this.setPipeFlow("retest_fail", state.valves.retest_reject_valve?.state === "OPEN", fSpeed);
    this.setPipeFlow("path_reject", state.valves.reject_valve?.state === "OPEN", fSpeed);

    // 7. Pumps
    for (const [pid, pState] of Object.entries(state.pumps)) {
      const vis = this.pumps[pid];
      if (!vis) continue;
      vis.running = pState.running;
      vis.mat.emissive.setHex(pState.running ? 0x0ea5e9 : 0x000000);
      vis.mat.emissiveIntensity = pState.running ? 0.5 : 0;
    }
  }

  private setPipeFlow(id: string, active: boolean, speed: number): void {
    const p = this.pipes[id];
    if (!p) return;
    p.active = active;
    p.speed = speed;
    p.tubeMat.opacity = active ? 0.8 : 0.14;
    p.particles.visible = active;
  }

  private handlePointerDown = (ev: PointerEvent): void => {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const list = this.viewMode === "lab" ? this.pickablesLab : this.pickablesPlant;
    const hits = this.raycaster.intersectObjects(list, false);
    if (hits.length > 0) {
      const spec = hits[0].object.userData.pickSpec as HardwareSpec | undefined;
      if (spec) {
        this.onPick(spec);
        if (this.viewMode === "lab" && this.labPedestalPositions[spec.id]) {
          const pos = this.labPedestalPositions[spec.id];
          this.camGoalTarget.copy(pos);
          this.camGoalPos.set(pos.x, pos.y + 2.9, pos.z + 5.2);
          this.camTransitioning = true;
        }
        return;
      }
    }
    this.onPick(null);
  };

  private handleResize = (): void => {
    if (this.disposed) return;
    const w = Math.max(this.container.clientWidth, 320);
    const h = Math.max(this.container.clientHeight, 240);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.labelRenderer.setSize(w, h);
  };

  private animate = (): void => {
    if (this.disposed) return;
    this.animFrame = requestAnimationFrame(this.animate);
    const dt = Math.min(this.clock.getDelta(), 0.05);
    const elapsed = this.clock.elapsedTime;

    // Smooth camera interpolation
    if (this.camTransitioning) {
      const alpha = Math.min(1, dt * 4.5);
      this.camera.position.lerp(this.camGoalPos, alpha);
      this.controls.target.lerp(this.camGoalTarget, alpha);
      if (this.camera.position.distanceTo(this.camGoalPos) < 0.06 && this.controls.target.distanceTo(this.camGoalTarget) < 0.06) {
        this.camTransitioning = false;
      }
    }

    if (this.plantGroup.visible) {
      this.coolingFan.rotation.y += dt * 3.8;
      this.aiCoreRing.rotation.y += dt * 1.4;
      this.aiCoreRing.rotation.x = Math.sin(elapsed * 0.9) * 0.35;

      for (let i = 0; i < this.evapPositions.length / 3; i++) {
        this.evapPositions[i * 3 + 1] += dt * 0.95;
        if (this.evapPositions[i * 3 + 1] > 8.4) this.evapPositions[i * 3 + 1] = 5.3;
      }
      this.evapParticles.geometry.attributes.position.needsUpdate = true;

      for (let i = 0; i < this.serverLeds.length; i++) {
        this.serverLeds[i].emissiveIntensity = 0.4 + 0.6 * Math.abs(Math.sin(elapsed * 2.5 + i));
      }

      for (const pkt of this.dataPackets) {
        pkt.t = (pkt.t + dt * pkt.speed) % 1;
        pkt.mesh.position.copy(pkt.curve.getPointAt(pkt.t));
      }

      // Animate outbound AI Gateway -> Valve command packets along the authorised conduit
      for (const link of Object.values(this.commandLinks)) {
        if (!link.active) continue;
        for (const p of link.packets) {
          p.t = (p.t + dt * 0.55) % 1;
          p.mesh.position.copy(p.curve.getPointAt(p.t));
          p.mesh.rotation.y += dt * 4.0;
        }
      }

      for (const v of Object.values(this.valves)) {
        v.handleGroup.rotation.y += (v.targetAngle - v.handleGroup.rotation.y) * Math.min(1, dt * 8);
      }

      for (const p of Object.values(this.pumps)) {
        if (p.running) p.rotor.rotation.y += dt * 7.5;
      }

      // ISA-101 process-alarm glow on Gateway & Collection collar when abnormal state active
      if (this.hasActiveAlarm) {
        const pulse = 0.45 + 0.55 * Math.abs(Math.sin(elapsed * (this.alarmSeverity === "CRITICAL" ? 4.2 : 2.2)));
        this.aiCoreGlowMat.emissiveIntensity = pulse;
        this.collectionAlarmRingMat.emissiveIntensity = pulse;
      } else {
        this.aiCoreGlowMat.emissiveIntensity = 0.65;
        this.collectionAlarmRingMat.emissiveIntensity = 0.25;
      }

      for (const pipe of Object.values(this.pipes)) {
        if (!pipe.active) continue;
        for (let i = 0; i < pipe.offsets.length; i++) {
          pipe.offsets[i] = (pipe.offsets[i] + dt * pipe.speed) % 1;
          const pt = pipe.curve.getPointAt(pipe.offsets[i]);
          const tan = pipe.curve.getTangentAt(pipe.offsets[i]).normalize();
          this.dummy.position.copy(pt);
          this.dummy.quaternion.setFromUnitVectors(this.upAxis, tan);
          this.dummy.scale.setScalar(this.lowGraphics ? 0.8 : 1.0);
          this.dummy.updateMatrix();
          pipe.particles.setMatrixAt(i, this.dummy.matrix);
        }
        pipe.particles.instanceMatrix.needsUpdate = true;
      }
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    this.labelRenderer.render(this.scene, this.camera);
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.animFrame);
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.renderer.domElement.removeEventListener("pointerdown", this.handlePointerDown);
    window.removeEventListener("resize", this.handleResize);
    this.controls.dispose();
    this.renderer.dispose();
    this.container.innerHTML = "";
  }
}
