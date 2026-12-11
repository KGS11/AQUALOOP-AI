# AquaLoop AI — Hardware Inventory & Wiring Safety Notes

## Owned Physical Hardware (Shown with GREEN badge/outline)
1. **ESP32 Development Board** — central controller & Wi-Fi telemetry publisher
2. **TDS Meter V1.0 Module + Probe** — dissolved solids sensing in collection/monitoring tank
3. **Waterproof Temperature Probe** (likely DS18B20; exact model and pinout UNCONFIRMED)
4. **DHT11 Temperature/Humidity Module** — ambient air temperature & relative humidity
5. **Two-Channel Relay Module** — control interface (actuation DISABLED by default)
6. **Single-Channel Relay Module** — control interface (actuation DISABLED by default)
7. **Breadboard, Jumper Wires, Resistors, USB Cable**

## Virtual / Proposed Equipment (NOT Owned — Shown with BLUE dashed badge/outline)
- pH sensor, Turbidity sensor, Flow meter (display as **"Not available"** when absent from dataset/telemetry; never shown as connected physical devices)
- Cooling tower, pumps, automated valves, particle filtration unit, RO desalination unit, storage tanks, retest station

## Mandatory Safety Cautions (Verify Against Your Exact Module Datasheets)
- **3.3 V Logic Only**: ESP32 GPIO pins are 3.3 V logic and are **NOT 5 V tolerant**.
- **ADC1 with Wi-Fi**: Connect analog sensors (such as TDS Meter V1.0) to **ADC1** pins (GPIO32–39) when Wi-Fi is active, and confirm the analog output never exceeds 3.3 V.
- **DS18B20 Probe**: Verify exact wire colours/pinout and include the required 4.7 kΩ pull-up resistor between DATA and 3.3 V.
- **DHT11 Module**: Verify whether your breakout board already includes a pull-up resistor.
- **Relays & Loads**: **NEVER** drive pumps, motors, or solenoid valves directly from ESP32 GPIO pins. Verify whether your relay modules are active-low or active-high, use isolated power supplies and flyback diodes for inductive loads, and keep `physical_relay_control_enabled: false` until bench-tested.
