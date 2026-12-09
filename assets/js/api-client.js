/* ==========================================================================
   CENTRALIZED API CLIENT HELPER (.env SERVER PROXY OR APPS SCRIPT FALLBACK)
   ========================================================================== */

const ApiClient = (() => {
    const DEFAULT_GAS_URL =
        "https://script.google.com/macros/s/AKfycbw0SwQdx2TY-QuOnysTPTTmRMt3KFq5Km7HFVmxCSegbdH3GJ1ghuu6E0iL2SRnt7amkw/exec";

    // When served by server.js (http/https), use /api so .env is active.
    // When opened directly as a local file://, fall back to Google Apps Script URL.
    const IS_SERVER = window.location.protocol === "http:" || window.location.protocol === "https:";
    const GAS_WEB_APP_URL = localStorage.getItem("phms_gas_url") || DEFAULT_GAS_URL;

    async function request(action, { method = "POST", body = null, params = {} } = {}) {
        if (IS_SERVER) {
            if (method === "GET") {
                const qs = new URLSearchParams({ action, ...params }).toString();
                const res = await fetch(`/api?${qs}`);
                const data = await res.json().catch(() => null);
                if (!res.ok || (data && data.ok === false)) {
                    throw new Error((data && data.message) || `Server error (${res.status})`);
                }
                return data;
            }

            const res = await fetch("/api", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action, ...(body || {}) })
            });
            const data = await res.json().catch(() => null);
            if (!res.ok || (data && data.ok === false)) {
                throw new Error((data && data.message) || `Server error (${res.status})`);
            }
            return data;
        }

        if (method === "GET") {
            const qs = new URLSearchParams({ action, ...params }).toString();
            const res = await fetch(`${GAS_WEB_APP_URL}?${qs}`);
            const data = await res.json().catch(() => null);
            if (!res.ok || (data && data.ok === false)) {
                throw new Error((data && data.message) || `Apps Script error (${res.status})`);
            }
            return data;
        }

        const res = await fetch(GAS_WEB_APP_URL, {
            method: "POST",
            headers: { "Content-Type": "text/plain;charset=utf-8" },
            body: JSON.stringify({ action, ...(body || {}) })
        });
        const data = await res.json().catch(() => null);
        if (!res.ok || (data && data.ok === false)) {
            throw new Error((data && data.message) || `Apps Script error (${res.status})`);
        }
        return data;
    }

    return {
        post: (action, body) => request(action, { method: "POST", body }),
        get: (action, params = {}) => request(action, { method: "GET", params }),
        getGasUrl: () => GAS_WEB_APP_URL
    };
})();
