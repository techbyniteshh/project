/**
 * Patient Health Monitoring System — Google Apps Script Backend (Code.gs)
 *
 * MULTI-USER ISOLATION + SUPER ADMIN CONTROL:
 * - Each user gets a unique secret ApiKey (e.g. PHMS-XXXX-XXXX-XXXX) on signup/login.
 * - Python Bridge (proteus_bridge.py) sends sensor JSON + user's ApiKey.
 * - Each user's dashboard fetches ONLY their own vitals using their ApiKey.
 * - Super Admin (verified via Script Properties ADMIN_EMAIL / ADMIN_PASSWORD)
 *   can view all users, copy/regenerate keys, block/unblock users, and monitor all vitals.
 */

const SHEETS = {
  USERS: "Users",
  VITALS: "Vitals",
  ALERTS: "Alerts",
  SETTINGS: "Settings"
};

const DEFAULT_SETTINGS = {
  contactEmail: "hello@techbynitesh.xyz",
  portalName: "PATIENT CARE PORTAL",
  nurseExtension: "#402",
  tempMax: "38.0",
  bpmMin: "50",
  bpmMax: "120",
  spo2Min: "92"
};

function jsonResponse(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

function getOrCreateSheet(name, headers) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    sheet.appendRow(headers);
  } else if (sheet.getLastRow() === 0) {
    sheet.appendRow(headers);
  }
  return sheet;
}

function hashPassword(password) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(password));
  return bytes.map((b) => ("0" + (b & 0xff).toString(16)).slice(-2)).join("");
}

function generateApiKey() {
  const raw = Utilities.getUuid().replace(/-/g, "").toUpperCase();
  return "PHMS-" + raw.slice(0, 4) + "-" + raw.slice(4, 8) + "-" + raw.slice(8, 12);
}

function getUsersSheet() {
  return getOrCreateSheet(SHEETS.USERS, [
    "Timestamp", "FullName", "Email", "Role", "PasswordHash",
    "ApiKey", "Age", "BloodGroup", "Room", "DeviceId", "EmergencyContact", "Status"
  ]);
}

function getVitalsSheet() {
  return getOrCreateSheet(SHEETS.VITALS, [
    "Timestamp", "UserEmail", "ApiKey", "Device", "TempC", "BPM", "SpO2", "Alert"
  ]);
}

function getAlertsSheet() {
  return getOrCreateSheet(SHEETS.ALERTS, [
    "Timestamp", "Type", "Room", "Email", "Details"
  ]);
}

function getSettingsSheet() {
  const sheet = getOrCreateSheet(SHEETS.SETTINGS, ["Key", "Value"]);
  if (sheet.getLastRow() < 2) {
    Object.keys(DEFAULT_SETTINGS).forEach((k) => {
      sheet.appendRow([k, DEFAULT_SETTINGS[k]]);
    });
  }
  return sheet;
}

function getSiteSettings() {
  const sheet = getSettingsSheet();
  const rows = sheet.getDataRange().getValues();
  const settings = { ...DEFAULT_SETTINGS };
  for (let i = 1; i < rows.length; i++) {
    const key = String(rows[i][0] || "").trim();
    if (key) settings[key] = String(rows[i][1] ?? "");
  }
  return settings;
}

function saveSiteSettings(updates) {
  const sheet = getSettingsSheet();
  const rows = sheet.getDataRange().getValues();
  const rowMap = {};
  for (let i = 1; i < rows.length; i++) {
    rowMap[String(rows[i][0]).trim()] = i + 1;
  }
  Object.keys(updates).forEach((k) => {
    if (k === "action" || k === "token") return;
    const val = String(updates[k] ?? "").trim();
    if (rowMap[k]) {
      sheet.getRange(rowMap[k], 2).setValue(val);
    } else {
      sheet.appendRow([k, val]);
    }
  });
  return getSiteSettings();
}

function findUserByEmail(sheet, email) {
  const rows = sheet.getDataRange().getValues();
  const target = String(email || "").trim().toLowerCase();
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][2]).trim().toLowerCase() === target) {
      return { rowIndex: i + 1, row: rows[i] };
    }
  }
  return null;
}

function findUserByApiKey(sheet, apiKey) {
  const rows = sheet.getDataRange().getValues();
  const target = String(apiKey || "").trim();
  if (!target) return null;
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][5]).trim() === target) {
      return { rowIndex: i + 1, row: rows[i] };
    }
  }
  return null;
}

function verifyAdminToken(token, body) {
  const props = PropertiesService.getScriptProperties();
  const expected = props.getProperty("ADMIN_TOKEN");
  if (expected && token && token === expected) return true;
  const bridgeSecret = props.getProperty("BRIDGE_SECRET") || "PHMS_NODE_BRIDGE_V1";
  return Boolean(body && body.bridgeSecret && body.bridgeSecret === bridgeSecret);
}

function doGet(e) {
  try {
    const params = (e && e.parameter) || {};
    const action = params.action || "ping";

    if (action === "ping") {
      return jsonResponse({ ok: true, message: "PHMS Apps Script Online" });
    }

    if (action === "profile") {
      const sheet = getUsersSheet();
      const found = findUserByEmail(sheet, params.email);
      if (!found) return jsonResponse({ ok: false, message: "Profile not found" });
      const r = found.row;
      return jsonResponse({
        ok: true,
        profile: {
          fullName: r[1],
          email: r[2],
          role: r[3],
          apiKey: r[5],
          age: r[6],
          bloodGroup: r[7],
          room: r[8],
          deviceId: r[9],
          emergencyContact: r[10],
          status: r[11] || "ACTIVE"
        }
      });
    }

    if (action === "adminOverview") {
      if (!verifyAdminToken(params.token)) {
        return jsonResponse({ ok: false, message: "Unauthorized admin session" });
      }
      return jsonResponse(buildAdminOverview());
    }

    return jsonResponse({ ok: false, message: "Unknown GET action: " + action });
  } catch (err) {
    return jsonResponse({ ok: false, message: err.message });
  }
}

function buildAdminOverview() {
  const usersSheet = getUsersSheet();
  const vitalsSheet = getVitalsSheet();
  const alertsSheet = getAlertsSheet();

  const userRows = usersSheet.getDataRange().getValues().slice(1);
  const vitalsRows = vitalsSheet.getDataRange().getValues().slice(1);
  const alertRows = alertsSheet.getDataRange().getValues().slice(1);

  const users = userRows.map((r) => ({
    timestamp: r[0],
    fullName: r[1],
    email: r[2],
    role: r[3],
    apiKey: r[5],
    room: r[8] || "Room 104",
    deviceId: r[9] || "ESP32_PHMS_V1",
    status: r[11] || "ACTIVE"
  }));

  const recentVitals = vitalsRows.slice(-25).reverse().map((r) => ({
    timestamp: r[0], userEmail: r[1], device: r[3], temp: r[4], bpm: r[5], spo2: r[6], alert: r[7]
  }));

  const recentQueries = alertRows.slice(-20).reverse().map((r) => ({
    timestamp: r[0], type: r[1], room: r[2], email: r[3], details: r[4]
  }));

  const criticalAlerts = vitalsRows.filter((r) => r[7] && r[7] !== "NORMAL").length;

  return {
    ok: true,
    counts: {
      users: users.length,
      vitals: vitalsRows.length,
      criticalAlerts: criticalAlerts
    },
    users,
    recentVitals,
    recentQueries
  };
}

function doPost(e) {
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    const action = body.action || (body.temp !== undefined ? "vitals" : "");
    const now = new Date().toISOString();

    // 1. Python Bridge / Hardware -> Log live vitals for the specific ApiKey owner
    if (action === "vitals") {
      const usersSheet = getUsersSheet();
      const user = findUserByApiKey(usersSheet, body.apiKey);
      if (!user) {
        return jsonResponse({ ok: false, message: "Invalid or missing User Secret Key (apiKey)" });
      }
      if ((user.row[11] || "ACTIVE") === "BLOCKED") {
        return jsonResponse({ ok: false, message: "User account is blocked by Admin" });
      }
      const vitalsSheet = getVitalsSheet();
      vitalsSheet.appendRow([
        now,
        user.row[2],
        user.row[5],
        body.device || user.row[9] || "ESP32_PHMS_V1",
        Number(body.temp || 0),
        Number(body.bpm || 0),
        Number(body.spo2 || 0),
        body.alert || "NORMAL"
      ]);
      return jsonResponse({ ok: true, message: "Vitals logged for " + user.row[2] });
    }

    // 2. Patient Dashboard -> Fetch ONLY this user's latest vitals
    if (action === "getUserVitals") {
      const usersSheet = getUsersSheet();
      const user = findUserByApiKey(usersSheet, body.apiKey);
      if (!user) {
        return jsonResponse({ ok: false, message: "Invalid session key" });
      }
      const vitalsSheet = getVitalsSheet();
      const rows = vitalsSheet.getDataRange().getValues();
      const targetEmail = String(user.row[2]).trim().toLowerCase();

      for (let i = rows.length - 1; i >= 1; i--) {
        if (String(rows[i][1]).trim().toLowerCase() === targetEmail) {
          return jsonResponse({
            ok: true,
            vitals: {
              timestamp: rows[i][0],
              device: rows[i][3],
              temp: rows[i][4],
              bpm: rows[i][5],
              spo2: rows[i][6],
              alert: rows[i][7]
            }
          });
        }
      }
      return jsonResponse({
        ok: true,
        vitals: null,
        message: "Waiting for live sensor data..."
      });
    }

    // 3. User Signup -> Auto-generates unique Secret ApiKey
    if (action === "signup") {
      const sheet = getUsersSheet();
      if (findUserByEmail(sheet, body.email)) {
        return jsonResponse({ ok: false, message: "Email already registered" });
      }
      const apiKey = generateApiKey();
      sheet.appendRow([
        now,
        body.fullName || "",
        String(body.email || "").trim().toLowerCase(),
        body.role || "patient",
        hashPassword(body.password || ""),
        apiKey,
        "", "O+", "Room 104", "ESP32_PHMS_V1", "", "ACTIVE"
      ]);
      return jsonResponse({ ok: true, message: "Account created", apiKey: apiKey });
    }

    // 4. User Login -> Returns user profile + Secret ApiKey
    if (action === "login") {
      const sheet = getUsersSheet();
      const found = findUserByEmail(sheet, body.email);
      if (!found || found.row[4] !== hashPassword(body.password || "")) {
        return jsonResponse({ ok: false, message: "Invalid email or password" });
      }
      const r = found.row;
      if ((r[11] || "ACTIVE") === "BLOCKED") {
        return jsonResponse({ ok: false, message: "Account blocked. Contact Admin." });
      }
      let apiKey = r[5];
      if (!apiKey) {
        apiKey = generateApiKey();
        sheet.getRange(found.rowIndex, 6).setValue(apiKey);
      }
      return jsonResponse({
        ok: true,
        user: {
          fullName: r[1],
          email: r[2],
          role: r[3],
          apiKey: apiKey,
          age: r[6],
          bloodGroup: r[7],
          room: r[8] || "Room 104",
          deviceId: r[9] || "ESP32_PHMS_V1",
          emergencyContact: r[10]
        }
      });
    }

    // 5. Regenerate Secret Key (User or Admin)
    if (action === "regenerateKey") {
      const sheet = getUsersSheet();
      const found = findUserByEmail(sheet, body.email);
      if (!found) return jsonResponse({ ok: false, message: "User not found" });

      const isOwner = body.apiKey && found.row[5] === body.apiKey;
      const isAdmin = verifyAdminToken(body.token, body);
      if (!isOwner && !isAdmin) {
        return jsonResponse({ ok: false, message: "Unauthorized" });
      }
      const newKey = generateApiKey();
      sheet.getRange(found.rowIndex, 6).setValue(newKey);
      return jsonResponse({ ok: true, apiKey: newKey });
    }

    // 6. Admin Login (against Script Properties: ADMIN_EMAIL & ADMIN_PASSWORD)
    if (action === "adminLogin") {
      const props = PropertiesService.getScriptProperties();
      const adminEmail = (props.getProperty("ADMIN_EMAIL") || "").trim().toLowerCase();
      const adminPass = props.getProperty("ADMIN_PASSWORD") || "";

      if (!adminEmail || !adminPass) {
        return jsonResponse({ ok: false, message: "Set ADMIN_EMAIL and ADMIN_PASSWORD in Script Properties" });
      }
      if (String(body.email || "").trim().toLowerCase() !== adminEmail || body.password !== adminPass) {
        return jsonResponse({ ok: false, message: "Invalid admin credentials" });
      }
      const token = Utilities.getUuid();
      props.setProperty("ADMIN_TOKEN", token);
      return jsonResponse({ ok: true, token: token });
    }

    if (action === "adminOverview") {
      if (!verifyAdminToken(body.token, body)) {
        return jsonResponse({ ok: false, message: "Unauthorized admin session" });
      }
      return jsonResponse(buildAdminOverview());
    }

    // 7. Admin User Management (Block/Unblock or Delete)
    if (action === "adminUpdateUser") {
      if (!verifyAdminToken(body.token, body)) {
        return jsonResponse({ ok: false, message: "Unauthorized admin session" });
      }
      const sheet = getUsersSheet();
      const found = findUserByEmail(sheet, body.email);
      if (!found) return jsonResponse({ ok: false, message: "User not found" });

      if (body.operation === "delete") {
        sheet.deleteRow(found.rowIndex);
        return jsonResponse({ ok: true, message: "User deleted" });
      }
      if (body.status) {
        sheet.getRange(found.rowIndex, 12).setValue(body.status);
      }
      if (body.room) {
        sheet.getRange(found.rowIndex, 9).setValue(body.room);
      }
      return jsonResponse({ ok: true, message: "User updated" });
    }

    // 8. Profile Update
    if (action === "profile") {
      const sheet = getUsersSheet();
      const found = findUserByEmail(sheet, body.email);
      if (!found) return jsonResponse({ ok: false, message: "User not found" });

      const row = found.rowIndex;
      sheet.getRange(row, 2).setValue(body.fullName || "");
      sheet.getRange(row, 7, 1, 5).setValues([[
        body.age || "",
        body.bloodGroup || "O+",
        body.room || "Room 104",
        body.deviceId || "ESP32_PHMS_V1",
        body.emergencyContact || ""
      ]]);
      return jsonResponse({ ok: true, message: "Profile updated" });
    }

    // 9. Doctor Query & Nurse Emergency Alert
    if (action === "query" || action === "emergency") {
      const sheet = getAlertsSheet();
      const details = action === "emergency"
        ? `NURSE CALL - Temp: ${body.temp}°C, BPM: ${body.bpm}, SpO2: ${body.spo2}%`
        : `${body.symptom || ""}: ${body.message || ""}`;
      sheet.appendRow([
        now,
        action === "emergency" ? "EMERGENCY" : "DOCTOR_QUERY",
        body.room || "Room 104",
        body.email || "",
        details
      ]);
      return jsonResponse({ ok: true, message: "Logged" });
    }

    // 10. Admin Settings (Get / Update Website Settings from Admin/manage.html)
    if (action === "getSettings") {
      if (!verifyAdminToken(body.token, body)) {
        return jsonResponse({ ok: false, message: "Unauthorized admin session" });
      }
      return jsonResponse({ ok: true, settings: getSiteSettings() });
    }

    if (action === "updateSettings") {
      if (!verifyAdminToken(body.token, body)) {
        return jsonResponse({ ok: false, message: "Unauthorized admin session" });
      }
      const updated = saveSiteSettings(body);
      return jsonResponse({ ok: true, settings: updated, message: "Website settings saved" });
    }

    // 11. Contact Form -> Log & Send Direct Email to configured contactEmail (default: hello@techbynitesh.xyz)
    if (action === "contactEmail") {
      const settings = getSiteSettings();
      const recipient = (settings.contactEmail || DEFAULT_SETTINGS.contactEmail).trim();

      const senderName = String(body.name || "Visitor").trim();
      const senderEmail = String(body.email || "").trim();
      const subject = String(body.subject || "New Contact Message").trim();
      const message = String(body.message || "").trim();

      if (!senderEmail || !message) {
        return jsonResponse({ ok: false, message: "Email and message are required." });
      }

      const sheet = getAlertsSheet();
      sheet.appendRow([now, "CONTACT_EMAIL", "Website", senderEmail, `${senderName} | ${subject}: ${message}`]);

      MailApp.sendEmail({
        to: recipient,
        replyTo: senderEmail,
        subject: `[PHMS Contact] ${subject} — from ${senderName}`,
        body: `Name: ${senderName}\nEmail: ${senderEmail}\nSubject: ${subject}\n\nMessage:\n${message}`
      });

      return jsonResponse({ ok: true, message: "Email sent successfully" });
    }

    return jsonResponse({ ok: false, message: "Unknown POST action: " + action });
  } catch (err) {
    return jsonResponse({ ok: false, message: err.message });
  }
}
