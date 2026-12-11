/*
 * AquaLoop AI - Reference ESP32 Telemetry Sketch (Mode B)
 *
 * SAFETY WARNINGS — VERIFY AGAINST YOUR EXACT MODULE DATASHEETS BEFORE WIRING:
 * 1. ESP32 GPIO pins are 3.3 V logic and are NOT 5 V tolerant.
 * 2. Use ADC1 pins (e.g. GPIO34) for TDS analog input when Wi-Fi is active (ADC2 conflicts with Wi-Fi).
 *    Confirm your TDS Meter V1.0 analog output voltage stays within the ESP32 ADC range (0–3.3 V).
 * 3. Waterproof temperature probe (likely DS18B20): verify exact wire colours/pinout and 4.7 kOhm pull-up resistor.
 * 4. DHT11 module: verify whether your breakout already includes a pull-up resistor.
 * 5. Physical relays are DISABLED by default (#define ENABLE_PHYSICAL_RELAYS false).
 *    NEVER drive pumps, motors, or solenoid valves directly from ESP32 GPIO pins.
 *    Always use isolated relay modules, dedicated load power supplies, and flyback protection.
 */

#include <WiFi.h>
#include <HTTPClient.h>
#include <OneWire.h>
#include <DallasTemperature.h>
#include <DHT.h>

// --- User Wi-Fi & Backend Configuration ---
const char* WIFI_SSID = "YOUR_WIFI_SSID";
const char* WIFI_PASS = "YOUR_WIFI_PASSWORD";
const char* INGEST_URL = "http://192.168.1.100:8000/api/ingest"; // Replace with your PC's local IP
const char* DEVICE_ID  = "esp32-aqualoop-01";
const char* API_TOKEN  = ""; // Optional X-API-Token if configured in config/system.yaml

// --- Safety Flags: Physical Relays, Proposed pH Sensor & MQTT DISABLED by Default ---
#define ENABLE_PHYSICAL_RELAYS false
#define ENABLE_PH_SENSOR       false  // Set true ONLY after acquiring analog pH module and verifying output <= 3.3V
#define ENABLE_MQTT            false  // Remains off until local broker & credentials are configured

// --- Example Pin Mapping (VERIFY AGAINST YOUR EXACT BOARD & MODULES) ---
#define TDS_ADC1_PIN    34  // ADC1_CH6 (input-only, safe with Wi-Fi)
#define PH_ADC1_PIN     35  // ADC1_CH7 (proposed analog pH module; VERIFY <= 3.3V!)
#define DS18B20_PIN     4   // Requires 4.7k pull-up to 3.3V (verify probe pinout!)
#define DHT_PIN         15
#define DHT_TYPE        DHT11

// 3-Point pH Calibration Constants (update after calibrating with pH 4.01 / 7.00 / 10.01 buffers)
const float PH_NEUTRAL_VOLTAGE = 1.65f; // Conditioned voltage at pH 7.00 (3.3V scale)
const float PH_SLOPE_V_PER_PH  = 0.177f;

OneWire oneWire(DS18B20_PIN);
DallasTemperature waterTempSensor(&oneWire);
DHT dht(DHT_PIN, DHT_TYPE);

const float VREF = 3.3f;
const float ADC_MAX = 4095.0f;

// Multi-sample trimmed mean filter (15 samples -> drop 3 lowest & 3 highest) to reduce ESP32 ADC jitter
float readFilteredVoltage(int adcPin) {
  const int N = 15;
  int buf[N];
  for (int i = 0; i < N; i++) {
    buf[i] = analogRead(adcPin);
    delay(8);
  }
  for (int i = 0; i < N - 1; i++) {
    for (int j = i + 1; j < N; j++) {
      if (buf[j] < buf[i]) {
        int tmp = buf[i]; buf[i] = buf[j]; buf[j] = tmp;
      }
    }
  }
  long sum = 0;
  for (int i = 3; i < N - 3; i++) sum += buf[i];
  float avgRaw = sum / (float)(N - 6);
  return (avgRaw / ADC_MAX) * VREF;
}

float readTdsPpm(float waterTempC) {
  float voltage = readFilteredVoltage(TDS_ADC1_PIN);
  // Standard temperature compensation formula referenced to 25 C
  float compCoeff = 1.0f + 0.02f * (waterTempC - 25.0f);
  float compVoltage = voltage / compCoeff;
  float tds = (133.42f * compVoltage * compVoltage * compVoltage
               - 255.86f * compVoltage * compVoltage
               + 857.39f * compVoltage) * 0.5f;
  return tds < 0.0f ? 0.0f : tds;
}

float voltageToPh(float voltage, float waterTempC) {
  // Nernst temperature compensation factor relative to 25 C (298.15 K)
  float tempFactor = (waterTempC + 273.15f) / 298.15f;
  float ph = 7.0f + (PH_NEUTRAL_VOLTAGE - voltage) / (PH_SLOPE_V_PER_PH * tempFactor);
  return ph;
}

void setup() {
  Serial.begin(115200);
  analogReadResolution(12);
  waterTempSensor.begin();
  dht.begin();

  WiFi.begin(WIFI_SSID, WIFI_PASS);
  Serial.print("Connecting to Wi-Fi");
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");
  }
  Serial.println("\nWi-Fi connected. Relays are DISABLED by default.");
}

void loop() {
  waterTempSensor.requestTemperatures();
  float waterTemp = waterTempSensor.getTempCByIndex(0);
  bool waterTempValid = (waterTemp > -50.0f && waterTemp < 100.0f);

  float tdsPpm = readTdsPpm(waterTempValid ? waterTemp : 25.0f);
  float ambientTemp = dht.readTemperature();
  float humidity = dht.readHumidity();

  // Build JSON payload (un-owned sensors pH/turbidity/flow are omitted -> "Not available" in UI)
  String payload = "{";
  payload += "\"device_id\":\"" + String(DEVICE_ID) + "\",";
  payload += "\"tds_ppm\":" + String(tdsPpm, 1) + ",";
  if (waterTempValid) {
    payload += "\"water_temp_c\":" + String(waterTemp, 2) + ",";
  } else {
    payload += "\"water_temp_c\":null,";
  }
  if (!isnan(ambientTemp)) {
    payload += "\"ambient_temp_c\":" + String(ambientTemp, 2) + ",";
  } else {
    payload += "\"ambient_temp_c\":null,";
  }
  if (!isnan(humidity)) {
    payload += "\"relative_humidity_pct\":" + String(humidity, 1);
  } else {
    payload += "\"relative_humidity_pct\":null";
  }
  payload += "}";

  if (WiFi.status() == WL_CONNECTED) {
    HTTPClient http;
    http.begin(INGEST_URL);
    http.addHeader("Content-Type", "application/json");
    if (strlen(API_TOKEN) > 0) {
      http.addHeader("X-API-Token", API_TOKEN);
    }
    int code = http.POST(payload);
    Serial.printf("POST %s -> HTTP %d | %s\n", INGEST_URL, code, payload.c_str());
    http.end();
  }

  delay(5000);
}
