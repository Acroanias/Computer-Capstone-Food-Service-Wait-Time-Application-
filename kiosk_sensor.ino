/*
  Kiosk queue sensor: Arduino Uno R4 WiFi

  Reads a PIR sensor and POSTs events to the Java server over WiFi.
  Server route: POST http://<SERVER_IP>:7000/api/event   body: {"type":"enter"}

  Serial Monitor test keys (115200 baud), no sensor needed:
    e = send "enter"    x = send "exit"    s = send "served"
*/

#include <WiFiS3.h>   // built-in WiFi library for the Uno R4 WiFi

// ---------- CHANGE THESE ----------
const char WIFI_SSID[]  = "WIFI NAME";
const char WIFI_PASS[]  = "WIFI PASSWORD";
const char SERVER_IP[]  = "192.xx.xx.x";   // your laptop's local IP
const int  SERVER_PORT  = 7000;             // must match Main.java
// ----------------------------------

// Pins
const int pirPin  = 2;
const int led1Pin = 8;   // motion detected
const int led2Pin = 9;   // idle

// PIR modules hold their output HIGH for a while after motion. We only
// care about the moment it goes LOW -> HIGH, and we ignore new triggers
// for a few seconds afterwards so one person isn't counted twice.
const unsigned long COOLDOWN_MS = 3000;
unsigned long lastTriggerMs = 0;

int previousState = LOW;
WiFiClient client;

// ---------- WiFi ----------

void connectWiFi() {
  // The R4's WiFi chip failed to respond: nothing else will work
  if (WiFi.status() == WL_NO_MODULE) {
    Serial.println("WiFi module not found!");
    while (true) {}
  }

  // Keep trying until connected (note: R4 supports 2.4 GHz networks only)
  while (WiFi.status() != WL_CONNECTED) {
    Serial.print("Connecting to ");
    Serial.println(WIFI_SSID);
    WiFi.begin(WIFI_SSID, WIFI_PASS);
    delay(5000);
  }

  Serial.print("Connected! Arduino IP: ");
  Serial.println(WiFi.localIP());
}

// ---------- Sending events ----------

// Sends {"type":"<type>"} to the server. Returns true if the server said 200 OK.
bool sendEvent(const char* type) {
  // Reconnect if the WiFi dropped since last time
  if (WiFi.status() != WL_CONNECTED) connectWiFi();

  // Open a TCP connection to the Java server
  if (!client.connect(SERVER_IP, SERVER_PORT)) {
    Serial.println("Could not reach server (check IP, port, firewall)");
    return false;
  }

  String body = String("{\"type\":\"") + type + "\"}";

  // A raw HTTP POST request: request line, headers, blank line, body
  client.println("POST /api/event HTTP/1.1");
  client.print("Host: ");
  client.println(SERVER_IP);
  client.println("Content-Type: application/json");
  client.print("Content-Length: ");
  client.println(body.length());
  client.println("Connection: close");
  client.println();            // blank line = end of headers
  client.print(body);

  // Wait up to 2 seconds for the server's reply
  unsigned long start = millis();
  while (!client.available() && millis() - start < 2000) {}

  // First line looks like "HTTP/1.1 200 OK"
  String statusLine = client.readStringUntil('\n');
  client.stop();

  bool ok = statusLine.indexOf("200") > 0;
  Serial.print("Sent '");
  Serial.print(type);
  Serial.println(ok ? "' -> OK" : "' -> FAILED");
  return ok;
}

// ---------- Arduino lifecycle ----------

void setup() {
  pinMode(pirPin, INPUT);
  pinMode(led1Pin, OUTPUT);
  pinMode(led2Pin, OUTPUT);

  Serial.begin(115200);
  delay(1000);

  connectWiFi();
}

void loop() {
  int currentState = digitalRead(pirPin);

  // LED behavior 
  digitalWrite(led1Pin, currentState == HIGH ? HIGH : LOW);
  digitalWrite(led2Pin, currentState == HIGH ? LOW : HIGH);

  // New motion started AND we're outside the cooldown window
  if (currentState == HIGH && previousState == LOW &&
      millis() - lastTriggerMs > COOLDOWN_MS) {

    lastTriggerMs = millis();
    Serial.println("Motion detected");

    // With ONE sensor we can't tell direction, so every trigger is "enter".
    // Once added a second sensor, this becomes enter vs exit.
    sendEvent("enter");
  }
  previousState = currentState;

  // Manual test keys from the Serial Monitor
  if (Serial.available()) {
    char c = Serial.read();
    if (c == 'e') sendEvent("enter");
    if (c == 'x') sendEvent("exit");
    if (c == 's') sendEvent("served");
  }

  // Short poll interval. Old delay(1000) meant a 1 second blind spot
  // where triggers could be missed.
  delay(50);
}
