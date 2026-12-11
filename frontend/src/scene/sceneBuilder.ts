/**
 * Procedural 3D Digital Twin for AquaLoop AI (Three.js + OrbitControls + CSS2DRenderer + Raycaster).
 *
 * Pure renderer of backend SimulationState — contains ZERO decision logic.
 * Distinguishes:
 *   - PHYSICAL HARDWARE (OWNED): green outline/tag (ESP32, TDS probe, Water Temp probe, DHT11, 2-ch & 1-ch Relays)
 *   - VIRTUAL / PROPOSED: blue dashed outline/tag (Data centre, cooling tower, tanks, pumps, valves, filtration, RO, retest, virtual sensors)
 */

import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { CSS2DRenderer, CSS2DObject } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import type { SimulationState } from "../store/types";

export interface PickedComponentInfo {
  id: string;
  name: string;
  category: "PHYSICAL HARDWARE (OWNED)" | "VIRTUAL / PROPOSED";
  description: string;
  stateKey?: string;
}

interface TankVisual {
  waterMesh: THREE.Mesh;
  maxWaterHeight: number;
  baseY: number;
  labelEl: HTMLElement;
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
  baseColor: number;
}

export class AquaLoopScene {
  private container: HTMLElement;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private renderer: THREE.WebGLRenderer;
  private labelRenderer: CSS2DRenderer;
  private controls: OrbitControls;
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private pickables: THREE.Object3D[] = [];
  private animFrame = 0;
  private clock = new THREE.Clock();
  private disposed = false;

  private labelsVisible = true;
  private sensorOverlayVisible = true;
  private lowGraphics = false;

  // Dynamic animated references
  private serverLeds: THREE.MeshStandardMaterial[] = [];
  private coolingFan!: THREE.Group;
  private evapParticles!: THREE.Points;
  private evapPositions!: Float32Array;
  private dataPackets: Array<{ mesh: THREE.Mesh; t: number }> = [];
  private dataLinkCurve!: THREE.CatmullRomCurve3;
  private pumps: Record<string, { rotor: THREE.Object3D; running: boolean; mat: THREE.MeshStandardMaterial }> = {};
  private tanks: Record<string, TankVisual> = {};
  private valves: Record<string, ValveVisual> = {};
  private pipes: Record<string, PipeFlowVisual> = {};
  private sensorBeacons: Record<string, THREE.MeshStandardMaterial> = {};
  private retestBeaconMat!: THREE.MeshStandardMaterial;
  private decisionHaloMat!: THREE.MeshStandardMaterial;
  private labelObjects: CSS2DObject[] = [];
  private sensorLabels: CSS2DObject[] = [];

  private onPick: (info: PickedComponentInfo | null) => void;
  private dummy = new THREE.Object3D();

  constructor(container: HTMLElement, onPick: (info: PickedComponentInfo | null) => void) {
    this.container = container;
    this.onPick = onPick;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x09111f);
    this.scene.fog = new THREE.FogExp2(0x09111f, 0.012);

    const w = Math.max(container.clientWidth, 320);
    const h = Math.max(container.clientHeight, 240);

    this.camera = new THREE.PerspectiveCamera(45, w / h, 0.1, 200);
    this.camera.position.set(16, 13, 21);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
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
    this.controls.dampingFactor = 0.07;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.04;
    this.controls.minDistance = 6;
    this.controls.maxDistance = 55;
    this.controls.target.set(0, 1.5, 0);

    this.buildLightsAndGround();
    this.buildDataCentre();
    this.buildCoolingTowerAndBasin();
    this.buildCollectionAndSensorStation();
    this.buildEsp32AndRelays();
    this.buildTreatmentAndRetestArea();
    this.buildStorageTanks();
    this.buildPipeNetworkAndValves();
    this.buildPumps();

    this.renderer.domElement.addEventListener("pointerdown", this.handlePointerDown);
    window.addEventListener("resize", this.handleResize);

    this.animate();
  }

  private addLabel(parent: THREE.Object3D, text: string, yOffset: number, isPhysical: boolean, isSensor = false): HTMLElement {
    const div = document.createElement("div");
    div.className = `label-3d ${isPhysical ? "phys" : "virt"}`;
    div.textContent = text;
    const obj = new CSS2DObject(div);
    obj.position.set(0, yOffset, 0);
    parent.add(obj);
    this.labelObjects.push(obj);
    if (isSensor) this.sensorLabels.push(obj);
    return div;
  }

  private registerPickable(obj: THREE.Object3D, info: PickedComponentInfo): void {
    obj.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        child.userData.pickInfo = info;
        this.pickables.push(child);
      }
    });
  }

  private buildLightsAndGround(): void {
    const hemi = new THREE.HemisphereLight(0xbcd7ff, 0x1e293b, 0.9);
    this.scene.add(hemi);

    const dir = new THREE.DirectionalLight(0xffffff, 1.25);
    dir.position.set(16, 24, 14);
    dir.castShadow = true;
    dir.shadow.mapSize.set(1024, 1024);
    dir.shadow.camera.left = -22;
    dir.shadow.camera.right = 22;
    dir.shadow.camera.top = 18;
    dir.shadow.camera.bottom = -18;
    this.scene.add(dir);

    const fill = new THREE.PointLight(0x38bdf8, 0.7, 30);
    fill.position.set(-10, 6, 8);
    this.scene.add(fill);

    const floorGeo = new THREE.PlaneGeometry(56, 36);
    const floorMat = new THREE.MeshStandardMaterial({ color: 0x0f1a2e, roughness: 0.88, metalness: 0.15 });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);

    const grid = new THREE.GridHelper(52, 52, 0x1e3a5f, 0x16243d);
    grid.position.y = 0.01;
    this.scene.add(grid);
  }

  private buildDataCentre(): void {
    const group = new THREE.Group();
    group.position.set(-13, 0, -4);

    // Concrete pad
    const pad = new THREE.Mesh(
      new THREE.BoxGeometry(7.2, 0.25, 6.4),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.8 })
    );
    pad.position.y = 0.125;
    pad.receiveShadow = true;
    group.add(pad);

    // Cutaway transparent glass walls
    const wallMat = new THREE.MeshPhysicalMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.14,
      roughness: 0.2,
      metalness: 0.1,
    });
    const shell = new THREE.Mesh(new THREE.BoxGeometry(6.8, 3.8, 6.0), wallMat);
    shell.position.y = 2.05;
    group.add(shell);

    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(6.8, 3.8, 6.0)),
      new THREE.LineBasicMaterial({ color: 0x38bdf8 })
    );
    edges.position.y = 2.05;
    group.add(edges);

    // 6 Server Racks with blinking LEDs
    const rackMat = new THREE.MeshStandardMaterial({ color: 0x111827, metalness: 0.65, roughness: 0.35 });
    for (let r = 0; r < 6; r++) {
      const col = r % 3;
      const row = Math.floor(r / 3);
      const rack = new THREE.Mesh(new THREE.BoxGeometry(1.2, 2.7, 1.3), rackMat);
      rack.position.set(-2.0 + col * 2.0, 1.6, -1.4 + row * 2.8);
      rack.castShadow = true;
      group.add(rack);

      for (let l = 0; l < 3; l++) {
        const ledMat = new THREE.MeshStandardMaterial({
          color: l === 0 ? 0x22c55e : 0x38bdf8,
          emissive: l === 0 ? 0x22c55e : 0x38bdf8,
          emissiveIntensity: 0.9,
        });
        this.serverLeds.push(ledMat);
        const led = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.08, 0.05), ledMat);
        led.position.set(rack.position.x - 0.3 + l * 0.3, 2.3 - l * 0.5, rack.position.z + 0.66);
        group.add(led);
      }
    }

    // Heat load glow strip
    const heatStrip = new THREE.Mesh(
      new THREE.BoxGeometry(6.2, 0.15, 0.2),
      new THREE.MeshStandardMaterial({ color: 0xf97316, emissive: 0xf97316, emissiveIntensity: 0.7 })
    );
    heatStrip.position.set(0, 3.8, 3.0);
    group.add(heatStrip);

    this.addLabel(group, "Data Centre Hall (450 kW Heat Load)", 4.4, false);
    this.registerPickable(group, {
      id: "datacentre",
      name: "Data Centre Server Hall",
      category: "VIRTUAL / PROPOSED",
      description: "Server racks generating thermal heat load rejected into the circulating cooling-water loop.",
      stateKey: "streams",
    });
    this.scene.add(group);
  }

  private buildCoolingTowerAndBasin(): void {
    const group = new THREE.Group();
    group.position.set(-5.5, 0, -4);

    // Cooling water basin (transparent with water level)
    const basinTank = this.createTransparentTank(
      "cooling_basin",
      2.1,
      1.6,
      0x38bdf8,
      "Cooling Basin",
      new THREE.Vector3(0, 0, 0)
    );
    group.add(basinTank);

    // Tower housing above basin
    const towerBody = new THREE.Mesh(
      new THREE.CylinderGeometry(1.7, 2.0, 2.8, 16),
      new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.45, roughness: 0.5 })
    );
    towerBody.position.y = 3.0;
    towerBody.castShadow = true;
    group.add(towerBody);

    // Fan shroud + rotating fan blades
    this.coolingFan = new THREE.Group();
    this.coolingFan.position.set(0, 4.45, 0);
    const bladeMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.7, roughness: 0.3 });
    for (let i = 0; i < 4; i++) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.08, 0.35), bladeMat);
      blade.rotation.y = (i * Math.PI) / 4;
      this.coolingFan.add(blade);
    }
    group.add(this.coolingFan);

    // Evaporation plume particles (representing unrecoverable evaporative loss)
    const count = 48;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 1.8;
      positions[i * 3 + 1] = 4.6 + Math.random() * 2.8;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 1.8;
    }
    this.evapPositions = positions;
    const evapGeo = new THREE.BufferGeometry();
    evapGeo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const evapMat = new THREE.PointsMaterial({ color: 0xe0f2fe, size: 0.28, transparent: true, opacity: 0.5 });
    this.evapParticles = new THREE.Points(evapGeo, evapMat);
    group.add(this.evapParticles);

    this.addLabel(group, "Cooling Tower + Evaporation Plume", 5.2, false);
    this.registerPickable(group, {
      id: "cooling_tower",
      name: "Cooling Tower & Basin",
      category: "VIRTUAL / PROPOSED",
      description: "Rejects heat via evaporation (unrecoverable loss) and produces blowdown water eligible for recovery.",
      stateKey: "tank:cooling_basin",
    });
    this.scene.add(group);
  }

  private createTransparentTank(
    id: string,
    radius: number,
    height: number,
    waterColor: number,
    label: string,
    pos: THREE.Vector3
  ): THREE.Group {
    const g = new THREE.Group();
    g.position.copy(pos);

    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(radius + 0.12, radius + 0.18, 0.25, 24),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.6, roughness: 0.4 })
    );
    base.position.y = 0.125;
    g.add(base);

    const glass = new THREE.Mesh(
      new THREE.CylinderGeometry(radius, radius, height, 24, 1, true),
      new THREE.MeshPhysicalMaterial({
        color: 0x93c5fd,
        transparent: true,
        opacity: 0.22,
        roughness: 0.1,
        side: THREE.DoubleSide,
      })
    );
    glass.position.y = 0.25 + height / 2;
    g.add(glass);

    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(radius, 0.05, 8, 28),
      new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.7, roughness: 0.3 })
    );
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.25 + height;
    g.add(rim);

    const maxWaterH = height - 0.15;
    const waterMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(radius - 0.08, radius - 0.08, 1, 24),
      new THREE.MeshStandardMaterial({
        color: waterColor,
        transparent: true,
        opacity: 0.72,
        roughness: 0.2,
        metalness: 0.1,
      })
    );
    waterMesh.scale.y = maxWaterH * 0.4;
    waterMesh.position.y = 0.28 + (maxWaterH * 0.4) / 2;
    g.add(waterMesh);

    const labelEl = this.addLabel(g, `${label} (--%)`, height + 0.65, false);
    this.tanks[id] = { waterMesh, maxWaterHeight: maxWaterH, baseY: 0.28, labelEl };
    return g;
  }

  private buildCollectionAndSensorStation(): void {
    // Blowdown Collection Tank
    const collGroup = this.createTransparentTank(
      "collection_tank",
      1.35,
      2.6,
      0x0ea5e9,
      "Collection Tank",
      new THREE.Vector3(-1.0, 0, 2.5)
    );
    this.registerPickable(collGroup, {
      id: "collection_tank",
      name: "Blowdown Collection Tank & Sensor Station",
      category: "VIRTUAL / PROPOSED",
      description: "Collects eligible cooling-tower blowdown where physical TDS and water-temp probes measure water quality.",
      stateKey: "tank:collection_tank",
    });

    // PHYSICAL OWNED PROBES inside/near collection tank (green outline)
    const addProbe = (key: string, label: string, x: number, y: number, z: number, isPhysical: boolean, desc: string) => {
      const pGroup = new THREE.Group();
      pGroup.position.set(x, y, z);

      const mat = new THREE.MeshStandardMaterial({
        color: isPhysical ? 0x22c55e : 0x38bdf8,
        emissive: isPhysical ? 0x16a34a : 0x0284c7,
        emissiveIntensity: isPhysical ? 0.55 : 0.25,
      });
      this.sensorBeacons[key] = mat;

      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 1.1, 12), mat);
      pGroup.add(body);

      const cap = new THREE.Mesh(
        new THREE.SphereGeometry(0.17, 12, 12),
        mat
      );
      cap.position.y = 0.62;
      pGroup.add(cap);

      this.addLabel(pGroup, label, 0.95, isPhysical, true);
      this.registerPickable(pGroup, {
        id: `sensor_${key}`,
        name: label,
        category: isPhysical ? "PHYSICAL HARDWARE (OWNED)" : "VIRTUAL / PROPOSED",
        description: desc,
        stateKey: `sensor:${key}`,
      });
      collGroup.add(pGroup);
    };

    addProbe("tds_ppm", "TDS Probe (OWNED)", -0.45, 2.2, 0.2, true, "Owned TDS Meter V1.0 probe measuring dissolved solids in collection tank.");
    addProbe("water_temp_c", "Water Temp Probe (OWNED)", 0.45, 2.2, 0.2, true, "Owned waterproof temperature probe (likely DS18B20; verify pinout).");
    addProbe("ambient_temp_c", "DHT11 Air Sensor (OWNED)", 0.0, 3.0, -1.35, true, "Owned DHT11 module measuring ambient temperature & relative humidity.");
    addProbe("ph", "pH Sensor (VIRTUAL)", -0.6, 2.1, -0.55, false, "Virtual/proposed pH sensor — NOT physically owned. Shows 'Not available' if absent.");
    addProbe("turbidity_ntu", "Turbidity (VIRTUAL)", 0.6, 2.1, -0.55, false, "Virtual/proposed turbidity sensor — NOT physically owned.");

    // Decision halo ring around monitoring manifold
    this.decisionHaloMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.8,
    });
    const halo = new THREE.Mesh(new THREE.TorusGeometry(1.55, 0.08, 12, 32), this.decisionHaloMat);
    halo.rotation.x = Math.PI / 2;
    halo.position.y = 0.35;
    collGroup.add(halo);

    this.scene.add(collGroup);
  }

  private buildEsp32AndRelays(): void {
    const ctrlGroup = new THREE.Group();
    ctrlGroup.position.set(-1.0, 0, 6.2);

    // Control pedestal
    const stand = new THREE.Mesh(
      new THREE.BoxGeometry(3.2, 1.3, 1.6),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.7 })
    );
    stand.position.y = 0.65;
    ctrlGroup.add(stand);

    // ESP32 Board (PHYSICAL OWNED - green outline)
    const esp = new THREE.Mesh(
      new THREE.BoxGeometry(1.1, 0.18, 0.65),
      new THREE.MeshStandardMaterial({ color: 0x064e3b, emissive: 0x10b981, emissiveIntensity: 0.35 })
    );
    esp.position.set(-0.8, 1.4, 0);
    ctrlGroup.add(esp);
    const espEdges = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(1.14, 0.22, 0.69)),
      new THREE.LineBasicMaterial({ color: 0x22c55e })
    );
    espEdges.position.copy(esp.position);
    ctrlGroup.add(espEdges);
    this.addLabel(esp, "ESP32 Board (OWNED)", 0.55, true);

    // 2-Channel Relay Module (OWNED)
    const r2 = new THREE.Mesh(
      new THREE.BoxGeometry(0.8, 0.28, 0.6),
      new THREE.MeshStandardMaterial({ color: 0x1d4ed8, emissive: 0x22c55e, emissiveIntensity: 0.2 })
    );
    r2.position.set(0.35, 1.44, 0);
    ctrlGroup.add(r2);
    this.addLabel(r2, "2-Ch Relay (OWNED · DISABLED)", 0.55, true);

    // 1-Channel Relay Module (OWNED)
    const r1 = new THREE.Mesh(
      new THREE.BoxGeometry(0.55, 0.28, 0.55),
      new THREE.MeshStandardMaterial({ color: 0x1d4ed8, emissive: 0x22c55e, emissiveIntensity: 0.2 })
    );
    r1.position.set(1.15, 1.44, 0);
    ctrlGroup.add(r1);

    this.registerPickable(ctrlGroup, {
      id: "esp32_controller",
      name: "ESP32 + 2-Ch & 1-Ch Relay Modules",
      category: "PHYSICAL HARDWARE (OWNED)",
      description: "Owned ESP32 acquires TDS, Water Temp, and DHT11 readings. Physical relay actuation is DISABLED by default for safety.",
      stateKey: "hardware",
    });
    this.scene.add(ctrlGroup);

    // Floating Software / AI Decision Engine Node
    const cloudNode = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.75, 1),
      new THREE.MeshStandardMaterial({ color: 0x0284c7, emissive: 0x38bdf8, emissiveIntensity: 0.6, wireframe: true })
    );
    cloudNode.position.set(-1.0, 5.2, 6.2);
    this.addLabel(cloudNode, "AquaLoop AI Engine (Rules + ML)", 1.05, false);
    this.registerPickable(cloudNode, {
      id: "ai_engine_node",
      name: "AquaLoop AI & Hard Safety Rules Engine",
      category: "VIRTUAL / PROPOSED",
      description: "Receives telemetry from ESP32 / Dataset, runs sensor validation, Ridge trend forecast, anomaly detection, and hard safety rules.",
      stateKey: "decision",
    });
    this.scene.add(cloudNode);

    // Animated Data Link from ESP32 to AI Node
    this.dataLinkCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-1.8, 1.55, 6.2),
      new THREE.Vector3(-1.4, 3.3, 6.2),
      new THREE.Vector3(-1.0, 4.6, 6.2),
    ]);
    const linkLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(this.dataLinkCurve.getPoints(20)),
      new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.55 })
    );
    this.scene.add(linkLine);

    const pktGeo = new THREE.SphereGeometry(0.11, 8, 8);
    const pktMat = new THREE.MeshStandardMaterial({ color: 0x4ade80, emissive: 0x4ade80, emissiveIntensity: 1.0 });
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(pktGeo, pktMat);
      this.scene.add(m);
      this.dataPackets.push({ mesh: m, t: i * 0.25 });
    }
  }

  private buildTreatmentAndRetestArea(): void {
    // Filtration Unit (Particulates only — 0% TDS removal)
    const filtGroup = new THREE.Group();
    filtGroup.position.set(4.5, 0, 1.0);
    const filtVessel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.65, 0.65, 2.2, 16),
      new THREE.MeshStandardMaterial({ color: 0xf59e0b, metalness: 0.5, roughness: 0.35 })
    );
    filtVessel.position.y = 1.2;
    filtVessel.castShadow = true;
    filtGroup.add(filtVessel);
    this.addLabel(filtGroup, "Particle Filtration (Turbidity Only)", 2.7, false);
    this.registerPickable(filtGroup, {
      id: "filtration_unit",
      name: "Particle Filtration Unit",
      category: "VIRTUAL / PROPOSED",
      description: "Removes suspended particulates/turbidity. Scientific rule: ordinary particle filtration does NOT remove dissolved salts (TDS).",
      stateKey: "treatment",
    });
    this.scene.add(filtGroup);

    // RO Desalination Unit (Horizontal pressure vessels)
    const roGroup = new THREE.Group();
    roGroup.position.set(7.4, 0, 1.0);
    const roMat = new THREE.MeshStandardMaterial({ color: 0x0ea5e9, metalness: 0.55, roughness: 0.3 });
    for (let i = 0; i < 2; i++) {
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 2.1, 16), roMat);
      tube.rotation.z = Math.PI / 2;
      tube.position.set(0, 0.9 + i * 0.8, 0);
      tube.castShadow = true;
      roGroup.add(tube);
    }
    this.addLabel(roGroup, "RO Desalination Unit (TDS Reduction)", 2.3, false);
    this.registerPickable(roGroup, {
      id: "ro_unit",
      name: "Reverse Osmosis (RO) Unit",
      category: "VIRTUAL / PROPOSED",
      description: "Reduces dissolved solids (TDS) and splits flow into treated permeate + concentrate reject stream.",
      stateKey: "treatment",
    });
    this.scene.add(roGroup);

    // Treatment Holding Tank
    const treatTank = this.createTransparentTank(
      "treatment_tank",
      1.15,
      2.3,
      0xf59e0b,
      "Treatment Holding",
      new THREE.Vector3(10.2, 0, 1.0)
    );
    this.registerPickable(treatTank, {
      id: "treatment_tank",
      name: "Treated-Water Holding Tank",
      category: "VIRTUAL / PROPOSED",
      description: "Holds post-filtration/RO water pending mandatory retest before any reuse approval.",
      stateKey: "tank:treatment_tank",
    });
    this.scene.add(treatTank);

    // Mandatory Retest Station
    const retestGroup = new THREE.Group();
    retestGroup.position.set(12.6, 0, 1.0);
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(1.3, 1.6, 1.3),
      new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.5, roughness: 0.4 })
    );
    box.position.y = 0.8;
    retestGroup.add(box);
    this.retestBeaconMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      emissive: 0x64748b,
      emissiveIntensity: 0.8,
    });
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.32, 16, 16), this.retestBeaconMat);
    beacon.position.y = 1.9;
    retestGroup.add(beacon);
    this.addLabel(retestGroup, "Mandatory Retest Station", 2.55, false);
    this.registerPickable(retestGroup, {
      id: "retest_station",
      name: "Mandatory Post-Treatment Retest Station",
      category: "VIRTUAL / PROPOSED",
      description: "Evaluates the same hard safety rules on treated water. PASS → Approved Reuse; FAIL → Reject/Isolate.",
      stateKey: "treatment",
    });
    this.scene.add(retestGroup);
  }

  private buildStorageTanks(): void {
    // Path A: Approved Reuse Storage Tank
    const reuseTank = this.createTransparentTank(
      "reuse_tank",
      1.45,
      2.8,
      0x22c55e,
      "Reuse Storage",
      new THREE.Vector3(11.5, 0, -4.8)
    );
    this.registerPickable(reuseTank, {
      id: "reuse_tank",
      name: "Approved Reuse Storage Tank (Path A)",
      category: "VIRTUAL / PROPOSED",
      description: "Stores approved water (direct GREEN reuse or post-treatment RETEST PASS) for cooling make-up.",
      stateKey: "tank:reuse_tank",
    });
    this.scene.add(reuseTank);

    // Path C: Reject / Isolation Tank
    const rejectTank = this.createTransparentTank(
      "reject_tank",
      1.35,
      2.6,
      0xef4444,
      "Reject / Isolate",
      new THREE.Vector3(11.5, 0, 6.2)
    );
    this.registerPickable(rejectTank, {
      id: "reject_tank",
      name: "Reject / Isolation Tank (Path C)",
      category: "VIRTUAL / PROPOSED",
      description: "Isolates rejected blowdown, failed-retest water, and RO concentrate away from the reuse loop.",
      stateKey: "tank:reject_tank",
    });
    this.scene.add(rejectTank);
  }

  private createPipeWithFlow(
    id: string,
    points: THREE.Vector3[],
    baseColor: number,
    particleCount = 16
  ): void {
    const curve = new THREE.CatmullRomCurve3(points);
    const tubeGeo = new THREE.TubeGeometry(curve, 36, 0.14, 10, false);
    const tubeMat = new THREE.MeshStandardMaterial({
      color: baseColor,
      transparent: true,
      opacity: 0.42,
      roughness: 0.35,
      metalness: 0.4,
    });
    const tube = new THREE.Mesh(tubeGeo, tubeMat);
    this.scene.add(tube);

    const pGeo = new THREE.SphereGeometry(0.11, 8, 8);
    const pMat = new THREE.MeshStandardMaterial({
      color: baseColor,
      emissive: baseColor,
      emissiveIntensity: 0.9,
    });
    const inst = new THREE.InstancedMesh(pGeo, pMat, particleCount);
    inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.scene.add(inst);

    const offsets = Array.from({ length: particleCount }, (_, i) => i / particleCount);
    this.pipes[id] = {
      id,
      curve,
      tubeMat,
      particles: inst,
      offsets,
      active: false,
      speed: 0.25,
      baseColor,
    };
  }

  private createValve(id: string, label: string, pos: THREE.Vector3): void {
    const g = new THREE.Group();
    g.position.copy(pos);

    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.28, 0.42, 12),
      new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.7, roughness: 0.3 })
    );
    g.add(body);

    const handleGroup = new THREE.Group();
    handleGroup.position.y = 0.28;
    const indMat = new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xef4444, emissiveIntensity: 0.6 });
    const lever = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.1, 0.12), indMat);
    handleGroup.add(lever);
    g.add(handleGroup);

    this.addLabel(g, label, 0.65, false);
    this.registerPickable(g, {
      id: `valve_${id}`,
      name: label,
      category: "VIRTUAL / PROPOSED",
      description: "Interlocked automated valve derived strictly from backend decision + safety interlocks.",
      stateKey: `valve:${id}`,
    });
    this.scene.add(g);
    this.valves[id] = { handleGroup, indicatorMat: indMat, targetAngle: Math.PI / 2 };
  }

  private buildPipeNetworkAndValves(): void {
    // 1. Data centre <-> Cooling tower circulating loop
    this.createPipeWithFlow("cooling_hot", [
      new THREE.Vector3(-9.6, 1.5, -4.6),
      new THREE.Vector3(-7.4, 1.5, -4.6),
    ], 0xf97316, 10);
    this.createPipeWithFlow("cooling_cold", [
      new THREE.Vector3(-7.4, 0.8, -3.4),
      new THREE.Vector3(-9.6, 0.8, -3.4),
    ], 0x38bdf8, 10);

    // 2. Freshwater Makeup Inlet -> Cooling Basin
    this.createPipeWithFlow("makeup", [
      new THREE.Vector3(-5.5, 0.9, -9.2),
      new THREE.Vector3(-5.5, 0.9, -6.1),
    ], 0x06b6d4, 10);
    this.createValve("makeup_valve", "Makeup Valve", new THREE.Vector3(-5.5, 0.9, -7.8));

    // 3. Cooling Basin Blowdown -> Collection Tank
    this.createPipeWithFlow("blowdown", [
      new THREE.Vector3(-4.2, 0.7, -2.4),
      new THREE.Vector3(-2.6, 0.7, 0.2),
      new THREE.Vector3(-1.8, 0.7, 1.8),
    ], 0x0ea5e9, 14);

    // 4. Path A (GREEN): Collection -> Reuse Storage -> Cooling Basin Return
    this.createPipeWithFlow("path_reuse", [
      new THREE.Vector3(0.4, 0.9, 2.2),
      new THREE.Vector3(2.5, 0.9, -3.6),
      new THREE.Vector3(6.8, 0.9, -4.8),
      new THREE.Vector3(10.0, 0.9, -4.8),
    ], 0x22c55e, 22);
    this.createValve("reuse_valve", "Path A: Reuse Valve", new THREE.Vector3(2.5, 0.9, -3.2));

    this.createPipeWithFlow("reuse_return", [
      new THREE.Vector3(11.5, 0.6, -6.3),
      new THREE.Vector3(3.0, 0.6, -7.2),
      new THREE.Vector3(-4.0, 0.6, -5.5),
    ], 0x4ade80, 18);

    // 5. Path B (AMBER): Collection -> Filtration -> RO -> Treatment Tank -> Retest
    this.createPipeWithFlow("path_treat", [
      new THREE.Vector3(0.4, 0.9, 2.5),
      new THREE.Vector3(2.5, 0.9, 1.0),
      new THREE.Vector3(4.5, 0.9, 1.0),
      new THREE.Vector3(7.4, 0.9, 1.0),
      new THREE.Vector3(10.2, 0.9, 1.0),
      new THREE.Vector3(12.2, 0.9, 1.0),
    ], 0xf59e0b, 26);
    this.createValve("treat_valve", "Path B: Treat Valve", new THREE.Vector3(2.4, 0.9, 1.0));

    // Retest PASS -> Reuse Storage
    this.createPipeWithFlow("retest_pass", [
      new THREE.Vector3(12.6, 1.0, 0.3),
      new THREE.Vector3(12.6, 1.0, -2.5),
      new THREE.Vector3(12.2, 1.0, -3.5),
    ], 0x22c55e, 14);
    this.createValve("retest_pass_valve", "Retest PASS Valve", new THREE.Vector3(12.6, 1.0, -1.6));

    // Retest FAIL -> Reject Tank
    this.createPipeWithFlow("retest_fail", [
      new THREE.Vector3(12.6, 1.0, 1.7),
      new THREE.Vector3(12.6, 1.0, 4.2),
      new THREE.Vector3(12.2, 1.0, 5.1),
    ], 0xef4444, 14);
    this.createValve("retest_reject_valve", "Retest FAIL Valve", new THREE.Vector3(12.6, 1.0, 3.4));

    // 6. Path C (RED): Collection -> Reject / Isolate Tank
    this.createPipeWithFlow("path_reject", [
      new THREE.Vector3(0.4, 0.7, 3.2),
      new THREE.Vector3(3.2, 0.7, 5.8),
      new THREE.Vector3(7.5, 0.7, 6.2),
      new THREE.Vector3(10.1, 0.7, 6.2),
    ], 0xef4444, 22);
    this.createValve("reject_valve", "Path C: Reject Valve", new THREE.Vector3(3.2, 0.7, 5.8));
  }

  private buildPumps(): void {
    const specs: Array<[string, string, THREE.Vector3]> = [
      ["circulating_pump", "Circ. Pump", new THREE.Vector3(-8.5, 0.45, -3.4)],
      ["collection_pump", "Collection Pump", new THREE.Vector3(-2.8, 0.45, 0.3)],
      ["treatment_pump", "RO Feed Pump", new THREE.Vector3(5.9, 0.45, 1.0)],
      ["reuse_pump", "Reuse Pump", new THREE.Vector3(8.0, 0.45, -4.8)],
      ["reject_pump", "Reject Pump", new THREE.Vector3(7.5, 0.45, 6.2)],
    ];

    for (const [id, label, pos] of specs) {
      const g = new THREE.Group();
      g.position.copy(pos);
      const mat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, metalness: 0.6, roughness: 0.35 });
      const housing = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.45, 14), mat);
      g.add(housing);
      const rotor = new THREE.Mesh(
        new THREE.BoxGeometry(0.55, 0.08, 0.14),
        new THREE.MeshStandardMaterial({ color: 0xf8fafc })
      );
      rotor.position.y = 0.27;
      g.add(rotor);
      this.registerPickable(g, {
        id: `pump_${id}`,
        name: label,
        category: "VIRTUAL / PROPOSED",
        description: "Simulated transfer pump driven by backend stream flows.",
        stateKey: `pump:${id}`,
      });
      this.scene.add(g);
      this.pumps[id] = { rotor, running: false, mat };
    }
  }

  /** Apply authoritative backend SimulationState to every 3D object. */
  public applyState(state: SimulationState): void {
    // 1. Tanks (animated levels from mass balance)
    for (const [tid, tState] of Object.entries(state.tanks)) {
      const vis = this.tanks[tid];
      if (!vis) continue;
      const frac = Math.max(0.04, Math.min(1, tState.level_pct / 100));
      const h = vis.maxWaterHeight * frac;
      vis.waterMesh.scale.y = h;
      vis.waterMesh.position.y = vis.baseY + h / 2;
      vis.labelEl.textContent = `${tState.label.replace(" Tank", "")} (${tState.level_pct.toFixed(0)}%)`;
    }

    // 2. Valves (derived strictly from backend valve states)
    for (const [vid, vState] of Object.entries(state.valves)) {
      const vis = this.valves[vid];
      if (!vis) continue;
      const isOpen = vState.state === "OPEN";
      vis.targetAngle = isOpen ? 0 : Math.PI / 2;
      const col = isOpen ? 0x22c55e : 0xef4444;
      vis.indicatorMat.color.setHex(col);
      vis.indicatorMat.emissive.setHex(col);
    }

    // 3. Decision halo colour
    const decColor =
      state.decision.outcome === "GREEN"
        ? 0x22c55e
        : state.decision.outcome === "AMBER"
        ? 0xf59e0b
        : 0xef4444;
    this.decisionHaloMat.color.setHex(decColor);
    this.decisionHaloMat.emissive.setHex(decColor);

    // 4. Sensor health beacons
    for (const [sKey, sState] of Object.entries(state.sensors)) {
      const mat = this.sensorBeacons[sKey];
      if (!mat) continue;
      if (sState.health === "OK") {
        mat.color.setHex(sState.hardware_type === "PHYSICAL" ? 0x22c55e : 0x38bdf8);
        mat.emissive.setHex(sState.hardware_type === "PHYSICAL" ? 0x16a34a : 0x0284c7);
      } else if (sState.health === "SUSPECT") {
        mat.color.setHex(0xf59e0b);
        mat.emissive.setHex(0xd97706);
      } else if (sState.health === "FAILED") {
        mat.color.setHex(0xef4444);
        mat.emissive.setHex(0xdc2626);
      } else {
        mat.color.setHex(0x475569);
        mat.emissive.setHex(0x1e293b);
      }
    }

    // 5. Retest station beacon
    const rt = state.treatment.retest_result;
    const rtCol = rt === "PASS" ? 0x22c55e : rt === "FAIL" ? 0xef4444 : 0x64748b;
    this.retestBeaconMat.color.setHex(rtCol);
    this.retestBeaconMat.emissive.setHex(rtCol);

    // 6. Pipe flow activation (ONLY on OPEN routes!)
    const flowScale = Math.max(0.12, Math.min(0.8, (state.streams.blowdown_lpm || 10) / 30));
    this.setPipeFlow("cooling_hot", true, 0.35);
    this.setPipeFlow("cooling_cold", true, 0.35);
    this.setPipeFlow("makeup", state.valves.makeup_valve?.state === "OPEN", 0.3);
    this.setPipeFlow("blowdown", state.streams.blowdown_lpm > 0, flowScale);
    this.setPipeFlow("path_reuse", state.valves.reuse_valve?.state === "OPEN", flowScale);
    this.setPipeFlow("reuse_return", state.streams.reuse_return_lpm > 0.05, flowScale);
    this.setPipeFlow("path_treat", state.valves.treat_valve?.state === "OPEN", flowScale);
    this.setPipeFlow("retest_pass", state.valves.retest_pass_valve?.state === "OPEN", flowScale);
    this.setPipeFlow("retest_fail", state.valves.retest_reject_valve?.state === "OPEN", flowScale);
    this.setPipeFlow("path_reject", state.valves.reject_valve?.state === "OPEN", flowScale);

    // 7. Pumps
    for (const [pid, pState] of Object.entries(state.pumps)) {
      const vis = this.pumps[pid];
      if (!vis) continue;
      vis.running = pState.running;
      vis.mat.emissive.setHex(pState.running ? 0x0ea5e9 : 0x000000);
      vis.mat.emissiveIntensity = pState.running ? 0.45 : 0.0;
    }
  }

  private setPipeFlow(id: string, active: boolean, speed: number): void {
    const p = this.pipes[id];
    if (!p) return;
    p.active = active;
    p.speed = speed;
    p.tubeMat.opacity = active ? 0.72 : 0.16;
    p.particles.visible = active;
  }

  public setCameraPreset(preset: "overview" | "sensor_station" | "treatment_area" | "tanks" | "reset"): void {
    const presets: Record<string, [THREE.Vector3, THREE.Vector3]> = {
      overview: [new THREE.Vector3(16, 13, 21), new THREE.Vector3(0, 1.5, 0)],
      reset: [new THREE.Vector3(16, 13, 21), new THREE.Vector3(0, 1.5, 0)],
      sensor_station: [new THREE.Vector3(-4.5, 5.2, 11.5), new THREE.Vector3(-1.0, 2.0, 3.5)],
      treatment_area: [new THREE.Vector3(8.5, 6.0, 9.5), new THREE.Vector3(8.5, 1.4, 1.0)],
      tanks: [new THREE.Vector3(18.5, 8.0, 1.0), new THREE.Vector3(11.0, 1.5, 0.8)],
    };
    const [pos, target] = presets[preset] || presets.overview;
    this.camera.position.copy(pos);
    this.controls.target.copy(target);
    this.controls.update();
  }

  public setLabelsVisible(visible: boolean): void {
    this.labelsVisible = visible;
    for (const obj of this.labelObjects) {
      obj.visible = visible && (this.sensorOverlayVisible || !this.sensorLabels.includes(obj));
    }
  }

  public setSensorOverlayVisible(visible: boolean): void {
    this.sensorOverlayVisible = visible;
    for (const obj of this.sensorLabels) {
      obj.visible = visible && this.labelsVisible;
    }
  }

  public setLowGraphics(low: boolean): void {
    this.lowGraphics = low;
    this.renderer.shadowMap.enabled = !low;
    this.renderer.setPixelRatio(low ? 1 : Math.min(window.devicePixelRatio, 2));
  }

  private handlePointerDown = (ev: PointerEvent): void => {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(this.pickables, false);
    if (hits.length > 0) {
      const info = hits[0].object.userData.pickInfo as PickedComponentInfo | undefined;
      this.onPick(info ?? null);
    } else {
      this.onPick(null);
    }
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

    // Cooling fan rotation
    this.coolingFan.rotation.y += dt * 3.8;

    // Evaporation plume rise
    for (let i = 0; i < this.evapPositions.length / 3; i++) {
      this.evapPositions[i * 3 + 1] += dt * 0.9;
      if (this.evapPositions[i * 3 + 1] > 7.6) {
        this.evapPositions[i * 3 + 1] = 4.6;
      }
    }
    this.evapParticles.geometry.attributes.position.needsUpdate = true;

    // Blinking server LEDs
    for (let i = 0; i < this.serverLeds.length; i++) {
      this.serverLeds[i].emissiveIntensity = 0.4 + 0.6 * Math.abs(Math.sin(elapsed * 2.5 + i * 1.1));
    }

    // ESP32 -> AI Engine signal packets
    for (const pkt of this.dataPackets) {
      pkt.t = (pkt.t + dt * 0.45) % 1;
      pkt.mesh.position.copy(this.dataLinkCurve.getPointAt(pkt.t));
    }

    // Valve handle smooth rotation
    for (const v of Object.values(this.valves)) {
      v.handleGroup.rotation.y += (v.targetAngle - v.handleGroup.rotation.y) * Math.min(1, dt * 8);
    }

    // Pump rotors
    for (const p of Object.values(this.pumps)) {
      if (p.running) p.rotor.rotation.y += dt * 7.5;
    }

    // Instanced flow particles along OPEN pipes only
    for (const pipe of Object.values(this.pipes)) {
      if (!pipe.active) continue;
      for (let i = 0; i < pipe.offsets.length; i++) {
        pipe.offsets[i] = (pipe.offsets[i] + dt * pipe.speed) % 1;
        const pt = pipe.curve.getPointAt(pipe.offsets[i]);
        this.dummy.position.copy(pt);
        this.dummy.scale.setScalar(this.lowGraphics ? 0.8 : 1.0);
        this.dummy.updateMatrix();
        pipe.particles.setMatrixAt(i, this.dummy.matrix);
      }
      pipe.particles.instanceMatrix.needsUpdate = true;
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    this.labelRenderer.render(this.scene, this.camera);
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.animFrame);
    this.renderer.domElement.removeEventListener("pointerdown", this.handlePointerDown);
    window.removeEventListener("resize", this.handleResize);
    this.controls.dispose();
    this.renderer.dispose();
    this.container.innerHTML = "";
  }
}
