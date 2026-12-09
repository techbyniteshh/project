/* ==========================================================================
   CUSTOM INSPECTION NOTICE GUARD (DETERRENT ONLY — NOT TRUE SECURITY)
   ========================================================================== */

document.addEventListener("DOMContentLoaded", () => {
    const BRAND_NAME = "Patient Health Monitoring System";
    const NOTICE_MESSAGE =
        "Developer inspection shortcuts and context menus are monitored on this page to protect interface and session integrity.";

    // Build custom Neo-Brutalist modal overlay
    const overlay = document.createElement("div");
    overlay.id = "customInspectNotice";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-labelledby", "inspectNoticeTitle");

    Object.assign(overlay.style, {
        position: "fixed",
        inset: "0",
        zIndex: "99999",
        display: "none",
        alignItems: "center",
        justifyContent: "center",
        padding: "1.25rem",
        backgroundColor: "rgba(10, 10, 10, 0.72)"
    });

    const card = document.createElement("div");
    Object.assign(card.style, {
        maxWidth: "460px",
        width: "100%",
        backgroundColor: "#ffd60a",
        color: "#0a0a0a",
        border: "4px solid #0a0a0a",
        boxShadow: "8px 8px 0px #0a0a0a",
        padding: "1.5rem",
        fontFamily: '"Space Grotesk", "Arial Black", ui-sans-serif, system-ui, sans-serif'
    });

    const badge = document.createElement("div");
    badge.textContent = `SECURITY NOTICE • ${BRAND_NAME}`;
    Object.assign(badge.style, {
        display: "inline-block",
        backgroundColor: "#0a0a0a",
        color: "#ffffff",
        fontSize: "0.75rem",
        fontWeight: "800",
        letterSpacing: "0.06em",
        padding: "0.25rem 0.6rem",
        marginBottom: "0.75rem"
    });

    const title = document.createElement("h2");
    title.id = "inspectNoticeTitle";
    title.textContent = "Inspection Activity Detected";
    Object.assign(title.style, {
        fontSize: "1.35rem",
        fontWeight: "900",
        textTransform: "uppercase",
        marginBottom: "0.5rem"
    });

    const bodyText = document.createElement("p");
    bodyText.textContent = NOTICE_MESSAGE;
    Object.assign(bodyText.style, {
        backgroundColor: "#ffffff",
        border: "3px solid #0a0a0a",
        padding: "0.85rem",
        fontSize: "0.95rem",
        fontWeight: "600",
        lineHeight: "1.45",
        marginBottom: "1rem"
    });

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.textContent = "DISMISS";
    Object.assign(closeBtn.style, {
        backgroundColor: "#6ef3a5",
        color: "#0a0a0a",
        border: "3px solid #0a0a0a",
        boxShadow: "4px 4px 0px #0a0a0a",
        padding: "0.55rem 1.1rem",
        fontFamily: "inherit",
        fontSize: "0.9rem",
        fontWeight: "900",
        cursor: "pointer"
    });

    function showNotice() {
        overlay.style.display = "flex";
        closeBtn.focus();
    }

    function hideNotice() {
        overlay.style.display = "none";
    }

    closeBtn.addEventListener("click", hideNotice);
    overlay.addEventListener("click", (event) => {
        if (event.target === overlay) hideNotice();
    });

    // Block right-click context menu and show custom notice
    document.addEventListener("contextmenu", (event) => {
        event.preventDefault();
        showNotice();
    });

    // Block common DevTools & View-Source shortcuts
    document.addEventListener("keydown", (event) => {
        const key = event.key.toUpperCase();
        const isMac = navigator.platform.toUpperCase().includes("MAC");
        const ctrlOrCmd = isMac ? event.metaKey : event.ctrlKey;
        const shift = event.shiftKey;

        const isDevToolsShortcut =
            key === "F12" ||
            (ctrlOrCmd && shift && ["I", "J", "C"].includes(key)) ||
            (isMac && event.altKey && ["I", "J", "C"].includes(key)) ||
            (ctrlOrCmd && key === "U");

        if (isDevToolsShortcut) {
            event.preventDefault();
            showNotice();
        }
    });

    card.append(badge, title, bodyText, closeBtn);
    overlay.appendChild(card);
    document.body.appendChild(overlay);
});