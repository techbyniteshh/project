const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const ROOT_DIR = __dirname;

function loadEnv() {
  const envPath = path.join(ROOT_DIR, ".env");
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const idx = line.indexOf("=");
    const key = line.slice(0, idx).trim();
    const val = line.slice(idx + 1).trim().replace(/^["']|["']$/g, "");
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

loadEnv();

const PORT = Number(process.env.PORT || 3000);
const GAS_URL =
  process.env.GAS_WEB_APP_URL ||
  "https://script.google.com/macros/s/AKfycbw0SwQdx2TY-QuOnysTPTTmRMt3KFq5Km7HFVmxCSegbdH3GJ1ghuu6E0iL2SRnt7amkw/exec";

const rateBuckets = new Map();

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon"
};

const BLOCKED_FILES = new Set([".env", ".env.example", ".gitignore", "server.js", "package.json", "vercel.json", "Code.gs"]);

function setSecurityHeaders(res) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; img-src 'self' https://tiimg.tistatic.com data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self' https://script.google.com https://script.googleusercontent.com;"
  );
}

function isRateLimited(ip, limit = 20, windowMs = 60000) {
  const now = Date.now();
  const entry = rateBuckets.get(ip) || { count: 0, resetAt: now + windowMs };
  if (now > entry.resetAt) {
    entry.count = 0;
    entry.resetAt = now + windowMs;
  }
  entry.count += 1;
  rateBuckets.set(ip, entry);
  return entry.count > limit;
}

function safeCompare(a, b) {
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function getSigningSecret() {
  return process.env.ADMIN_SECRET || `${process.env.ADMIN_EMAIL || ""}:${process.env.ADMIN_PASSWORD || ""}`;
}

function createAdminToken(email) {
  const exp = Date.now() + 12 * 60 * 60 * 1000;
  const payload = Buffer.from(JSON.stringify({ email, exp })).toString("base64url");
  const sig = crypto.createHmac("sha256", getSigningSecret()).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

function verifyAdminSession(token) {
  if (!token || typeof token !== "string" || !token.includes(".")) return false;
  const [payload, sig] = token.split(".", 2);
  const expectedSig = crypto.createHmac("sha256", getSigningSecret()).update(payload).digest("base64url");
  if (!safeCompare(sig, expectedSig)) return false;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return Boolean(data.exp && Date.now() < data.exp);
  } catch {
    return false;
  }
}

function sendJson(res, status, data) {
  setSecurityHeaders(res);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(data));
}

function readBody(req) {
  if (req.body && typeof req.body === "object") {
    return Promise.resolve(req.body);
  }
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (chunk) => {
      data += chunk;
      if (data.length > 1e6) reject(new Error("Payload too large"));
    });
    req.on("end", () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch {
        reject(new Error("Invalid JSON"));
      }
    });
    req.on("error", reject);
  });
}

async function forwardToGas(method, payload, queryParams) {
  if (method === "GET") {
    const url = `${GAS_URL}?${queryParams.toString()}`;
    const resp = await fetch(url);
    return resp.json();
  }
  const resp = await fetch(GAS_URL, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify(payload)
  });
  return resp.json();
}

async function handleApi(req, res) {
  setSecurityHeaders(res);
  const reqUrl = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  const clientIp = (req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "unknown").split(",")[0].trim();

  if (req.method === "GET") {
    const data = await forwardToGas("GET", null, reqUrl.searchParams);
    return sendJson(res, 200, data);
  }

  if (req.method === "POST") {
    const body = await readBody(req);
    const action = body.action;

    const sensitiveActions = new Set(["adminLogin", "login", "signup", "contactEmail", "regenerateKey"]);
    if (sensitiveActions.has(action) && isRateLimited(clientIp, 20, 60000)) {
      return sendJson(res, 429, { ok: false, message: "Too many requests. Please wait a minute." });
    }

    if (action === "adminLogin") {
      const envEmail = (process.env.ADMIN_EMAIL || "").trim().toLowerCase();
      const envPass = process.env.ADMIN_PASSWORD || "";

      if (!envEmail || !envPass) {
        return sendJson(res, 500, {
          ok: false,
          message: "ADMIN_EMAIL and ADMIN_PASSWORD are missing in environment variables"
        });
      }

      const inputEmail = String(body.email || "").trim().toLowerCase();
      if (!safeCompare(inputEmail, envEmail) || !safeCompare(body.password || "", envPass)) {
        return sendJson(res, 401, { ok: false, message: "Invalid admin credentials" });
      }

      const token = createAdminToken(envEmail);
      return sendJson(res, 200, { ok: true, token });
    }

    const adminActions = new Set(["adminOverview", "adminUpdateUser", "getSettings", "updateSettings"]);
    if (adminActions.has(action)) {
      if (!verifyAdminSession(body.token)) {
        return sendJson(res, 401, { ok: false, message: "Unauthorized admin session" });
      }
      body.bridgeSecret = process.env.BRIDGE_SECRET || "PHMS_NODE_BRIDGE_V1";
    }
    if (action === "regenerateKey" && body.token && verifyAdminSession(body.token)) {
      body.bridgeSecret = process.env.BRIDGE_SECRET || "PHMS_NODE_BRIDGE_V1";
    }

    const data = await forwardToGas("POST", body);
    return sendJson(res, 200, data);
  }

  return sendJson(res, 405, { ok: false, message: "Method not allowed" });
}

async function handleRequest(req, res) {
  try {
    setSecurityHeaders(res);
    const reqUrl = new URL(req.url, `http://${req.headers.host || "localhost"}`);

    if (reqUrl.pathname === "/api" || reqUrl.pathname === "/api/index") {
      return await handleApi(req, res);
    }

    let relPath = decodeURIComponent(reqUrl.pathname);
    if (relPath === "/") relPath = "/index.html";

    const safePath = path.normalize(relPath).replace(/^(\.\.[/\\])+/, "");
    const segments = safePath.split(/[/\\]/).filter(Boolean);
    const baseName = path.basename(safePath);

    if (BLOCKED_FILES.has(baseName) || segments.some((s) => s.startsWith("."))) {
      res.writeHead(403);
      return res.end("Forbidden");
    }

    const candidates = [path.join(ROOT_DIR, safePath), path.join(process.cwd(), safePath)];
    const fullPath = candidates.find((p) => {
      const base = p.startsWith(ROOT_DIR) ? ROOT_DIR : process.cwd();
      return p.startsWith(base) && fs.existsSync(p) && !fs.statSync(p).isDirectory();
    });
    if (!fullPath) {
      res.writeHead(404);
      return res.end("Not Found");
    }

    const ext = path.extname(fullPath).toLowerCase();
    res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
    fs.createReadStream(fullPath).pipe(res);
  } catch (err) {
    sendJson(res, 500, { ok: false, message: err.message });
  }
}

const server = http.createServer(handleRequest);

if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`PHMS Server running at http://localhost:${PORT}`);
    console.log(`Admin .env configured: ${Boolean(process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD)}`);
  });
}

handleRequest.handleApi = handleApi;
module.exports = handleRequest;
