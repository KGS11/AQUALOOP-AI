/**
 * Realistic, component-level procedural 3D hardware models for AquaLoop AI.
 *
 * All 9 owned physical hardware items are built with recognizable geometry,
 * PCB details, connectors, pin headers, and PBR materials so they work 100% offline.
 */

import * as THREE from "three";

export interface HardwareSpec {
  id: string;
  name: string;
  ownership: "OWNED (PHYSICAL)" | "PROPOSED PHYSICAL (NOT YET ACQUIRED)" | "VIRTUAL / PROPOSED";
  functionDesc: string;
  roleInAquaLoop: string;
  esp32Connection: string;
  inputsOutputs: string;
  location: string;
  stateKey?: string;
}

export const OWNED_HARDWARE_SPECS: Record<string, HardwareSpec> = {
  esp32: {
    id: "esp32",
    name: "ESP32 Development Board",
    ownership: "OWNED (PHYSICAL)",
    functionDesc: "Central 32-bit Wi-Fi/BLE microcontroller and sensor acquisition hub.",
    roleInAquaLoop: "Samples TDS, waterproof temperature, and DHT11 readings and streams telemetry to the AquaLoop AI backend.",
    esp32Connection: "Central controller (USB 5V power / 3.3V regulated GPIO logic; NOT 5V tolerant).",
    inputsOutputs: "Inputs: TDS analog (ADC1), DS18B20 1-Wire, DHT11 digital | Outputs: HTTP/MQTT JSON telemetry & safety-interlocked relay signals (disabled by default).",
    location: "Sensor Monitoring Bench (Core Station)",
    stateKey: "hardware:esp32",
  },
  tds_module: {
    id: "tds_module",
    name: "TDS Meter V1.0 Signal Module",
    ownership: "OWNED (PHYSICAL)",
    functionDesc: "Analog signal-conditioning breakout board converting probe conductivity into 0–2.3V analog voltage.",
    roleInAquaLoop: "Interfaces the submerged TDS probe with the ESP32 ADC1 input for dissolved-solids estimation.",
    esp32Connection: "VCC → 3.3V, GND → GND, AOUT → ESP32 ADC1 pin (e.g., GPIO34; verify voltage ≤ 3.3V).",
    inputsOutputs: "Input: 2-pin JST-XH probe cable | Output: Analog voltage proportional to conductivity.",
    location: "Sensor Monitoring Bench (beside Collection Tank)",
    stateKey: "sensor:tds_ppm",
  },
  tds_probe: {
    id: "tds_probe",
    name: "TDS Sensor Probe (Waterproof)",
    ownership: "OWNED (PHYSICAL)",
    functionDesc: "Two-prong waterproof conductivity probe estimating Total Dissolved Solids (ppm).",
    roleInAquaLoop: "Immersed inside the Blowdown Collection Tank to monitor dissolved-salt buildup before reuse/treatment routing.",
    esp32Connection: "Connects via shielded waterproof cable to TDS Meter V1.0 JST-XH socket.",
    inputsOutputs: "Measurement: Total Dissolved Solids (ppm, temperature-compensated with water temp probe).",
    location: "Submerged inside Blowdown Collection Tank",
    stateKey: "sensor:tds_ppm",
  },
  ds18b20_probe: {
    id: "ds18b20_probe",
    name: "Waterproof Temperature Probe (likely DS18B20)",
    ownership: "OWNED (PHYSICAL)",
    functionDesc: "Stainless-steel encapsulated digital temperature probe (exact model & pinout unconfirmed — verify datasheet).",
    roleInAquaLoop: "Measures cooling blowdown water temperature (°C) for safety rules and TDS temperature compensation.",
    esp32Connection: "VCC → 3.3V, GND → GND, DATA → ESP32 GPIO (with 4.7 kΩ pull-up resistor to 3.3V; verify wire colours).",
    inputsOutputs: "Measurement: Water Temperature (°C).",
    location: "Submerged inside Blowdown Collection Tank",
    stateKey: "sensor:water_temp_c",
  },
  dht11: {
    id: "dht11",
    name: "DHT11 Ambient Temp & Humidity Module",
    ownership: "OWNED (PHYSICAL)",
    functionDesc: "Digital ambient air temperature (°C) and relative humidity (%) sensor in blue vented housing.",
    roleInAquaLoop: "Mounted OUTSIDE the tank to monitor ambient air conditions affecting cooling-tower evaporation.",
    esp32Connection: "VCC → 3.3V, GND → GND, DATA → ESP32 GPIO (verify onboard pull-up resistor).",
    inputsOutputs: "Measurements: Ambient Temperature (°C) & Relative Humidity (%).",
    location: "Ambient Air Mount (outside Collection Tank)",
    stateKey: "sensor:ambient_temp_c",
  },
  relay_2ch: {
    id: "relay_2ch",
    name: "Two-Channel Relay Module",
    ownership: "OWNED (PHYSICAL)",
    functionDesc: "Opto-isolated dual electromechanical relay board for switching external actuator circuits.",
    roleInAquaLoop: "Proposed control interface for Path A (Reuse) and Path B (Treatment) solenoid valves. Physical actuation DISABLED by default.",
    esp32Connection: "IN1/IN2 → ESP32 GPIO via isolation; separate relay coil power supply; verify active-low/high trigger.",
    inputsOutputs: "2 × SPDT screw terminals (NO / COM / NC). Never drive pumps/valves directly from GPIO.",
    location: "Control Bench (beside ESP32)",
    stateKey: "valve:reuse_valve",
  },
  relay_1ch: {
    id: "relay_1ch",
    name: "Single-Channel Relay Module",
    ownership: "OWNED (PHYSICAL)",
    functionDesc: "Single electromechanical relay breakout board with status LED and screw terminals.",
    roleInAquaLoop: "Proposed control interface for Path C (Reject / Isolate) fail-safe valve. Physical actuation DISABLED by default.",
    esp32Connection: "IN → ESP32 GPIO; verify trigger logic level and flyback protection before wiring.",
    inputsOutputs: "1 × SPDT screw terminal (NO / COM / NC).",
    location: "Control Bench (beside 2-Channel Relay)",
    stateKey: "valve:reject_valve",
  },
  breadboard: {
    id: "breadboard",
    name: "830-Point Solderless Breadboard",
    ownership: "OWNED (PHYSICAL)",
    functionDesc: "Prototyping power-rail and signal-distribution board for low-voltage 3.3V sensor wiring.",
    roleInAquaLoop: "Hosts ESP32 headers, shared 3.3V/GND rails, and the 4.7 kΩ pull-up resistor network during hackathon prototyping.",
    esp32Connection: "Direct pin-header bus distribution for 3.3V, GND, and sensor signal lines.",
    inputsOutputs: "Red (+3.3V) & Blue (GND) power rails + 63 terminal strips.",
    location: "Hardware Prototyping Bench",
    stateKey: "hardware:esp32",
  },
  jumper_kit: {
    id: "jumper_kit",
    name: "Jumper Wires & Resistors Kit",
    ownership: "OWNED (PHYSICAL)",
    functionDesc: "Dupont M-M / M-F / F-F jumper leads and axial resistors (including 4.7 kΩ 1-Wire pull-up).",
    roleInAquaLoop: "Interconnects ESP32, TDS module, DS18B20 pull-up, DHT11, and relay control inputs on the breadboard.",
    esp32Connection: "Color-coded low-voltage signal & 3.3V/GND jumpers (never carry mains/high-current pump loads).",
    inputsOutputs: "Signal interconnects + pull-up/current-limiting resistors.",
    location: "Hardware Prototyping Bench",
    stateKey: "hardware:esp32",
  },
  ph_probe: {
    id: "ph_probe",
    name: "Analog pH Electrode Probe (BNC)",
    ownership: "PROPOSED PHYSICAL (NOT YET ACQUIRED)",
    functionDesc: "Glass-bulb electrochemical pH electrode with protective guard and coaxial BNC cable.",
    roleInAquaLoop: "Submerged inside the Collection Tank alongside TDS & Water Temp probes to detect acidic/alkaline scaling or corrosion risk.",
    esp32Connection: "BNC coaxial cable → pH Signal-Conditioning Module → ESP32 ADC1 (GPIO35). Requires 3-point buffer calibration (pH 4 / 7 / 10).",
    inputsOutputs: "Measurement: pH (0–14) + temperature compensation via water temp probe.",
    location: "Submerged inside Blowdown Collection Tank",
    stateKey: "sensor:ph",
  },
  ph_module: {
    id: "ph_module",
    name: "pH Signal-Conditioning Module (BNC)",
    ownership: "PROPOSED PHYSICAL (NOT YET ACQUIRED)",
    functionDesc: "High-impedance op-amp BNC interface board with offset/gain calibration potentiometers.",
    roleInAquaLoop: "Converts millivolt pH electrode potential into an ESP32-safe analog voltage (must verify output ≤ 3.3V!).",
    esp32Connection: "PO (Analog Out) → ESP32 ADC1 pin (GPIO35). SAFETY: Never assume a 5V pH board output is safe for 3.3V ESP32 GPIO.",
    inputsOutputs: "Input: BNC Electrode | Output: Conditioned analog voltage (V) to ESP32 ADC.",
    location: "Sensor Monitoring Bench (outside Collection Tank)",
    stateKey: "sensor:ph",
  },
};

/** 1. Realistic ESP32 DevKit Board */
export function buildEsp32Model(scale = 1): { group: THREE.Group; statusLedMat: THREE.MeshStandardMaterial } {
  const g = new THREE.Group();

  // Matte black/dark-slate PCB
  const pcb = new THREE.Mesh(
    new THREE.BoxGeometry(2.6, 0.14, 1.35),
    new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.45, metalness: 0.25 })
  );
  pcb.castShadow = true;
  pcb.receiveShadow = true;
  g.add(pcb);

  // Subtle green owned-hardware rim highlight
  const outline = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(2.64, 0.16, 1.39)),
    new THREE.LineBasicMaterial({ color: 0x22c55e })
  );
  g.add(outline);

  // Metallic ESP-WROOM-32 RF Shield
  const shield = new THREE.Mesh(
    new THREE.BoxGeometry(0.95, 0.18, 0.85),
    new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.85, roughness: 0.22 })
  );
  shield.position.set(0.45, 0.16, 0);
  shield.castShadow = true;
  g.add(shield);

  // PCB Antenna meander area
  const ant = new THREE.Mesh(
    new THREE.BoxGeometry(0.32, 0.02, 0.78),
    new THREE.MeshStandardMaterial({ color: 0xd97706, metalness: 0.8, roughness: 0.3 })
  );
  ant.position.set(1.08, 0.08, 0);
  g.add(ant);

  // Micro-USB Port (silver housing)
  const usb = new THREE.Mesh(
    new THREE.BoxGeometry(0.34, 0.18, 0.42),
    new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.9, roughness: 0.2 })
  );
  usb.position.set(-1.18, 0.15, 0);
  g.add(usb);

  // CP2102 USB-UART IC chip
  const ic = new THREE.Mesh(
    new THREE.BoxGeometry(0.28, 0.08, 0.28),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.35 })
  );
  ic.position.set(-0.62, 0.11, 0);
  g.add(ic);

  // EN & BOOT Tactile Buttons
  const btnMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.6, roughness: 0.3 });
  for (const z of [-0.36, 0.36]) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.1, 0.16), btnMat);
    b.position.set(-0.92, 0.12, z);
    g.add(b);
  }

  // Dual 15-pin Gold Header Rows
  const pinMat = new THREE.MeshStandardMaterial({ color: 0xfbbf24, metalness: 0.9, roughness: 0.2 });
  const headerMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.6 });
  for (const z of [-0.56, 0.56]) {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.1, 0.12), headerMat);
    strip.position.set(0.05, 0.12, z);
    g.add(strip);
    for (let i = 0; i < 15; i++) {
      const pin = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.22, 0.04), pinMat);
      pin.position.set(-0.92 + i * 0.14, 0.16, z);
      g.add(pin);
    }
  }

  // Power LED (red) + Active TX LED (blue/cyan)
  const pwrLed = new THREE.Mesh(
    new THREE.BoxGeometry(0.09, 0.06, 0.09),
    new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xef4444, emissiveIntensity: 0.9 })
  );
  pwrLed.position.set(-0.75, 0.1, -0.22);
  g.add(pwrLed);

  const statusLedMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x38bdf8,
    emissiveIntensity: 1.0,
  });
  const txLed = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.06, 0.09), statusLedMat);
  txLed.position.set(-0.75, 0.1, 0.22);
  g.add(txLed);

  g.scale.setScalar(scale);
  return { group: g, statusLedMat };
}

/** 2. TDS Meter V1.0 Signal Conditioning Module */
export function buildTdsModuleModel(scale = 1): { group: THREE.Group; ledMat: THREE.MeshStandardMaterial } {
  const g = new THREE.Group();

  const pcb = new THREE.Mesh(
    new THREE.BoxGeometry(1.5, 0.12, 1.15),
    new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.45, metalness: 0.2 })
  );
  pcb.castShadow = true;
  g.add(pcb);

  g.add(new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(1.54, 0.14, 1.19)),
    new THREE.LineBasicMaterial({ color: 0x22c55e })
  ));

  // White 2-pin JST-XH Probe Connector
  const jst = new THREE.Mesh(
    new THREE.BoxGeometry(0.32, 0.24, 0.36),
    new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 })
  );
  jst.position.set(0.52, 0.18, 0);
  g.add(jst);

  // Op-amp IC
  const opamp = new THREE.Mesh(
    new THREE.BoxGeometry(0.32, 0.09, 0.26),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.35 })
  );
  opamp.position.set(-0.05, 0.1, 0.1);
  g.add(opamp);

  // Blue Trim Potentiometer
  const pot = new THREE.Mesh(
    new THREE.CylinderGeometry(0.14, 0.14, 0.16, 12),
    new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.4 })
  );
  pot.position.set(-0.05, 0.14, -0.32);
  g.add(pot);

  // 3-pin Output Header (VCC / GND / AOUT)
  const pinMat = new THREE.MeshStandardMaterial({ color: 0xfbbf24, metalness: 0.9, roughness: 0.2 });
  for (let i = 0; i < 3; i++) {
    const pin = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.04, 0.04), pinMat);
    pin.position.set(-0.82, 0.08, -0.18 + i * 0.18);
    g.add(pin);
  }

  const ledMat = new THREE.MeshStandardMaterial({ color: 0x22c55e, emissive: 0x22c55e, emissiveIntensity: 0.95 });
  const led = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 10), ledMat);
  led.position.set(-0.48, 0.12, 0.32);
  g.add(led);

  g.scale.setScalar(scale);
  return { group: g, ledMat };
}

/** 3. Waterproof TDS Probe (Black body + 2 stainless-steel prongs) */
export function buildTdsProbeModel(scale = 1): { group: THREE.Group; statusMat: THREE.MeshStandardMaterial } {
  const g = new THREE.Group();

  const handle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.18, 1.1, 16),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45, metalness: 0.2 })
  );
  handle.position.y = 0.25;
  handle.castShadow = true;
  g.add(handle);

  // Green owned collar ring
  const statusMat = new THREE.MeshStandardMaterial({ color: 0x22c55e, emissive: 0x22c55e, emissiveIntensity: 0.7 });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.035, 8, 20), statusMat);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.72;
  g.add(ring);

  // Strain-relief boot at top
  const boot = new THREE.Mesh(
    new THREE.CylinderGeometry(0.08, 0.14, 0.35, 12),
    new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.6 })
  );
  boot.position.y = 0.95;
  g.add(boot);

  // Two stainless-steel conductivity prongs
  const prongMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.92, roughness: 0.15 });
  for (const x of [-0.07, 0.07]) {
    const prong = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.03, 0.68, 10), prongMat);
    prong.position.set(x, -0.62, 0);
    g.add(prong);
  }

  g.scale.setScalar(scale);
  return { group: g, statusMat };
}

/** 4. Waterproof Temperature Probe (DS18B20 stainless-steel tip + black heat-shrink) */
export function buildTempProbeModel(scale = 1): { group: THREE.Group; statusMat: THREE.MeshStandardMaterial } {
  const g = new THREE.Group();

  // Stainless steel cylindrical tip
  const steelTip = new THREE.Mesh(
    new THREE.CylinderGeometry(0.12, 0.12, 0.95, 16),
    new THREE.MeshStandardMaterial({ color: 0xdbeafe, metalness: 0.92, roughness: 0.14 })
  );
  steelTip.position.y = -0.35;
  steelTip.castShadow = true;
  g.add(steelTip);

  // Rounded steel endcap
  const cap = new THREE.Mesh(
    new THREE.SphereGeometry(0.12, 14, 10),
    new THREE.MeshStandardMaterial({ color: 0xdbeafe, metalness: 0.92, roughness: 0.14 })
  );
  cap.position.y = -0.82;
  g.add(cap);

  // Black waterproof heat-shrink strain relief
  const shrink = new THREE.Mesh(
    new THREE.CylinderGeometry(0.09, 0.13, 0.55, 14),
    new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.55 })
  );
  shrink.position.y = 0.35;
  g.add(shrink);

  const statusMat = new THREE.MeshStandardMaterial({ color: 0x22c55e, emissive: 0x22c55e, emissiveIntensity: 0.7 });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.03, 8, 18), statusMat);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.58;
  g.add(ring);

  g.scale.setScalar(scale);
  return { group: g, statusMat };
}

/** 5. Recognizable Blue DHT11 Ambient Temp & Humidity Module */
export function buildDht11Model(scale = 1): { group: THREE.Group; statusMat: THREE.MeshStandardMaterial } {
  const g = new THREE.Group();

  // Small dark breakout PCB
  const pcb = new THREE.Mesh(
    new THREE.BoxGeometry(1.15, 0.12, 0.85),
    new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.45 })
  );
  pcb.castShadow = true;
  g.add(pcb);

  g.add(new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(1.19, 0.14, 0.89)),
    new THREE.LineBasicMaterial({ color: 0x22c55e })
  ));

  // Iconic sky-blue DHT11 sensor cage
  const housing = new THREE.Mesh(
    new THREE.BoxGeometry(0.72, 0.52, 0.62),
    new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.35, metalness: 0.1 })
  );
  housing.position.set(0.12, 0.32, 0);
  housing.castShadow = true;
  g.add(housing);

  // Vented lattice slots on front/top of DHT11
  const ventMat = new THREE.MeshStandardMaterial({ color: 0x082f49, roughness: 0.8 });
  for (let i = -2; i <= 2; i++) {
    const slot = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.36, 0.64), ventMat);
    slot.position.set(0.12 + i * 0.12, 0.34, 0);
    g.add(slot);
  }

  // 3-pin breakout header
  const pinMat = new THREE.MeshStandardMaterial({ color: 0xfbbf24, metalness: 0.9, roughness: 0.2 });
  for (let i = 0; i < 3; i++) {
    const pin = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.04, 0.04), pinMat);
    pin.position.set(-0.66, 0.08, -0.18 + i * 0.18);
    g.add(pin);
  }

  const statusMat = new THREE.MeshStandardMaterial({ color: 0x22c55e, emissive: 0x22c55e, emissiveIntensity: 0.9 });
  const led = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 10), statusMat);
  led.position.set(-0.38, 0.11, 0.24);
  g.add(led);

  g.scale.setScalar(scale);
  return { group: g, statusMat };
}

/** 6 & 7. Relay Module Builder (1-channel or 2-channel Songle relay cubes + green terminals) */
export function buildRelayModuleModel(channels: 1 | 2, scale = 1): { group: THREE.Group; ledMats: THREE.MeshStandardMaterial[] } {
  const g = new THREE.Group();
  const width = channels === 2 ? 1.95 : 1.2;
  const depth = 1.45;

  // Blue relay PCB
  const pcb = new THREE.Mesh(
    new THREE.BoxGeometry(width, 0.12, depth),
    new THREE.MeshStandardMaterial({ color: 0x1e3a8a, roughness: 0.4, metalness: 0.2 })
  );
  pcb.castShadow = true;
  g.add(pcb);

  g.add(new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(width + 0.04, 0.14, depth + 0.04)),
    new THREE.LineBasicMaterial({ color: 0x22c55e })
  ));

  const cubeMat = new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.3, metalness: 0.15 });
  const termMat = new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.45 });
  const screwMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.9, roughness: 0.2 });
  const ledMats: THREE.MeshStandardMaterial[] = [];

  const xPositions = channels === 2 ? [-0.45, 0.45] : [0];
  for (const x of xPositions) {
    // Blue Songle relay cube
    const cube = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.56, 0.55), cubeMat);
    cube.position.set(x, 0.34, -0.08);
    cube.castShadow = true;
    g.add(cube);

    // Green 3-pin screw terminal block (NO / COM / NC)
    const term = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.34, 0.34), termMat);
    term.position.set(x, 0.23, -0.52);
    g.add(term);

    for (let s = -1; s <= 1; s++) {
      const screw = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.06, 10), screwMat);
      screw.position.set(x + s * 0.2, 0.42, -0.52);
      g.add(screw);
    }

    // Optocoupler + channel status LED
    const opto = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, 0.09, 0.18),
      new THREE.MeshStandardMaterial({ color: 0x0f172a })
    );
    opto.position.set(x, 0.11, 0.36);
    g.add(opto);

    const ledMat = new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xef4444, emissiveIntensity: 0.5 });
    ledMats.push(ledMat);
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 10), ledMat);
    led.position.set(x, 0.12, 0.55);
    g.add(led);
  }

  g.scale.setScalar(scale);
  return { group: g, ledMats };
}

/** 8. 830-Point Solderless Breadboard */
export function buildBreadboardModel(scale = 1): THREE.Group {
  const g = new THREE.Group();
  const base = new THREE.Mesh(
    new THREE.BoxGeometry(3.2, 0.22, 1.35),
    new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.5 })
  );
  base.castShadow = true;
  g.add(base);

  // Center DIP channel
  const channel = new THREE.Mesh(
    new THREE.BoxGeometry(3.05, 0.04, 0.14),
    new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.7 })
  );
  channel.position.y = 0.11;
  g.add(channel);

  // Red (+) & Blue (-) power rail stripes
  const redMat = new THREE.MeshStandardMaterial({ color: 0xef4444 });
  const blueMat = new THREE.MeshStandardMaterial({ color: 0x2563eb });
  for (const [z, m] of [[-0.58, redMat], [-0.48, blueMat], [0.48, redMat], [0.58, blueMat]] as Array<[number, THREE.Material]>) {
    const line = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.02, 0.03), m);
    line.position.set(0, 0.115, z);
    g.add(line);
  }

  g.add(new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(3.24, 0.24, 1.39)),
    new THREE.LineBasicMaterial({ color: 0x22c55e })
  ));

  g.scale.setScalar(scale);
  return g;
}

/** 9. Jumper Wires & 4.7 kOhm Resistors Kit */
export function buildJumperKitModel(scale = 1): THREE.Group {
  const g = new THREE.Group();
  const colors = [0xef4444, 0x22c55e, 0x3b82f6, 0xf59e0b, 0xa855f7];

  for (let i = 0; i < colors.length; i++) {
    const z = -0.4 + i * 0.2;
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.9, 0.08, z),
      new THREE.Vector3(-0.3, 0.45 + (i % 2) * 0.15, z),
      new THREE.Vector3(0.4, 0.42, z),
      new THREE.Vector3(0.9, 0.08, z),
    ]);
    const wire = new THREE.Mesh(
      new THREE.TubeGeometry(curve, 18, 0.035, 8, false),
      new THREE.MeshStandardMaterial({ color: colors[i], roughness: 0.4 })
    );
    g.add(wire);

    // Dupont black housings on both ends
    const dupMat = new THREE.MeshStandardMaterial({ color: 0x0f172a });
    for (const x of [-0.9, 0.9]) {
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.09, 0.09), dupMat);
      cap.position.set(x, 0.08, z);
      g.add(cap);
    }
  }

  // Two axial resistors (4.7 kOhm pull-up style)
  for (let r = 0; r < 2; r++) {
    const res = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.06, 0.38, 12),
      new THREE.MeshStandardMaterial({ color: 0xd6b48a, roughness: 0.5 })
    );
    res.rotation.z = Math.PI / 2;
    res.position.set(-0.3 + r * 0.65, 0.12, 0.65);
    g.add(res);
  }

  g.scale.setScalar(scale);
  return g;
}

/** 10. Analog pH Electrode Probe (Glass bulb + protective guard + BNC top boot) */
export function buildPhProbeModel(scale = 1): { group: THREE.Group; statusMat: THREE.MeshStandardMaterial } {
  const g = new THREE.Group();

  // Blue/slate electrode body
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(0.14, 0.14, 1.35, 16),
    new THREE.MeshStandardMaterial({ color: 0x1e40af, roughness: 0.35, metalness: 0.2 })
  );
  body.position.y = 0.05;
  body.castShadow = true;
  g.add(body);

  // Protective bottom guard & translucent glass sensing bulb
  const guard = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.15, 0.38, 16, 1, true),
    new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.5, side: THREE.DoubleSide })
  );
  guard.position.y = -0.78;
  g.add(guard);

  const bulb = new THREE.Mesh(
    new THREE.SphereGeometry(0.1, 14, 12),
    new THREE.MeshPhysicalMaterial({ color: 0x93c5fd, transparent: true, opacity: 0.75, roughness: 0.08 })
  );
  bulb.position.y = -0.82;
  g.add(bulb);

  // Coaxial strain-relief cap + status LED collar
  const cap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.08, 0.14, 0.34, 12),
    new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.5 })
  );
  cap.position.y = 0.88;
  g.add(cap);

  const statusMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x38bdf8, emissiveIntensity: 0.8 });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.035, 8, 20), statusMat);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.65;
  g.add(ring);

  g.scale.setScalar(scale);
  return { group: g, statusMat };
}

/** 11. pH Signal-Conditioning Module (PCB + Metallic BNC Jack + Offset/Gain Pots) */
export function buildPhModuleModel(scale = 1): { group: THREE.Group; ledMat: THREE.MeshStandardMaterial } {
  const g = new THREE.Group();

  const pcb = new THREE.Mesh(
    new THREE.BoxGeometry(1.55, 0.12, 1.15),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.42, metalness: 0.25 })
  );
  pcb.castShadow = true;
  g.add(pcb);

  // Cyan/amber outline indicating PROPOSED PHYSICAL component
  g.add(new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(1.59, 0.14, 1.19)),
    new THREE.LineBasicMaterial({ color: 0x38bdf8 })
  ));

  // Prominent Metallic BNC Barrel Connector on left edge
  const bncMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.92, roughness: 0.18 });
  const bncBase = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.34, 0.38), bncMat);
  bncBase.position.set(-0.56, 0.23, 0);
  g.add(bncBase);
  const bncBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.48, 16), bncMat);
  bncBarrel.rotation.z = Math.PI / 2;
  bncBarrel.position.set(-0.92, 0.23, 0);
  g.add(bncBarrel);

  // Two blue calibration potentiometers (Offset & Gain)
  const potMat = new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.4 });
  for (const z of [-0.26, 0.26]) {
    const pot = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.24, 0.24), potMat);
    pot.position.set(0.15, 0.18, z);
    g.add(pot);
  }

  // 3-pin Analog Out Header (VCC / GND / PO -> ESP32 ADC1)
  const pinMat = new THREE.MeshStandardMaterial({ color: 0xfbbf24, metalness: 0.9, roughness: 0.2 });
  for (let i = 0; i < 3; i++) {
    const pin = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.04, 0.04), pinMat);
    pin.position.set(0.84, 0.08, -0.18 + i * 0.18);
    g.add(pin);
  }

  const ledMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x38bdf8, emissiveIntensity: 0.95 });
  const led = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 10), ledMat);
  led.position.set(0.54, 0.12, 0.35);
  g.add(led);

  g.scale.setScalar(scale);
  return { group: g, ledMat };
}

/** AquaLoop AI Decision Gateway Industrial Control Cabinet (Main Intelligence Highlight) */
export function buildAiEngineConsole(): { group: THREE.Group; coreGlowMat: THREE.MeshStandardMaterial; ring: THREE.Mesh } {
  const g = new THREE.Group();

  // Heavy industrial steel control cabinet pedestal
  const base = new THREE.Mesh(
    new THREE.BoxGeometry(3.2, 0.35, 2.0),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.7, roughness: 0.35 })
  );
  base.position.y = 0.175;
  g.add(base);

  const chassis = new THREE.Mesh(
    new THREE.BoxGeometry(2.9, 2.8, 1.65),
    new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.65, roughness: 0.28 })
  );
  chassis.position.y = 1.75;
  chassis.castShadow = true;
  chassis.receiveShadow = true;
  g.add(chassis);

  // Cyan intelligence frame edges
  const edges = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(2.96, 2.86, 1.71)),
    new THREE.LineBasicMaterial({ color: 0x06b6d4 })
  );
  edges.position.y = 1.75;
  g.add(edges);

  // Illuminated Decision Gateway front HMI display screen
  const coreGlowMat = new THREE.MeshStandardMaterial({
    color: 0x06b6d4,
    emissive: 0x06b6d4,
    emissiveIntensity: 0.85,
    roughness: 0.15,
    metalness: 0.3,
  });
  const screen = new THREE.Mesh(new THREE.BoxGeometry(2.45, 1.45, 0.08), coreGlowMat);
  screen.position.set(0, 2.0, 0.85);
  g.add(screen);

  // Lower valve-interlock bus indicator bar
  const busBar = new THREE.Mesh(
    new THREE.BoxGeometry(2.4, 0.28, 0.1),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.7 })
  );
  busBar.position.set(0, 0.9, 0.84);
  g.add(busBar);

  // Industrial status beacon tower on top
  const mast = new THREE.Mesh(
    new THREE.CylinderGeometry(0.1, 0.14, 0.55, 12),
    new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.8 })
  );
  mast.position.set(0, 3.4, 0);
  g.add(mast);

  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.07, 12, 32), coreGlowMat);
  ring.position.set(0, 3.9, 0);
  g.add(ring);

  const core = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.42, 1),
    new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0284c7, emissiveIntensity: 0.95, wireframe: true })
  );
  core.position.set(0, 3.9, 0);
  g.add(core);

  return { group: g, coreGlowMat, ring };
}
