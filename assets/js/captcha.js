document.addEventListener("DOMContentLoaded", () => {
    const form = document.querySelector(".signup-form form");
    if (!form) return;

    const submitBtn = form.querySelector('input[type="submit"], button[type="submit"]');

    // Create CAPTCHA container
    const box = document.createElement("div");
    box.className = "captcha-box";
    box.style.display = "none";
    box.style.margin = "12px 0";
    box.style.padding = "12px";
    box.style.border = "3px solid #0a0a0a";
    box.style.backgroundColor = "#ffd60a";
    box.style.boxShadow = "4px 4px 0px #0a0a0a";

    const label = document.createElement("label");
    label.htmlFor = "captchaInput";
    label.textContent = "Solve CAPTCHA to continue : ";
    label.style.display = "block";
    label.style.fontWeight = "700";
    label.style.marginBottom = "6px";

    const row = document.createElement("div");
    row.style.display = "flex";
    row.style.alignItems = "center";
    row.style.gap = "8px";
    row.style.marginBottom = "8px";

    const questionEl = document.createElement("span");
    questionEl.id = "captchaQuestion";
    questionEl.style.padding = "4px 10px";
    questionEl.style.background = "#ffffff";
    questionEl.style.border = "2px solid #0a0a0a";
    questionEl.style.fontWeight = "800";

    const refreshBtn = document.createElement("button");
    refreshBtn.type = "button";
    refreshBtn.textContent = "↻";
    refreshBtn.title = "New CAPTCHA";
    refreshBtn.style.padding = "4px 8px";
    refreshBtn.style.border = "2px solid #0a0a0a";
    refreshBtn.style.background = "#7cc6fe";
    refreshBtn.style.fontWeight = "800";
    refreshBtn.style.cursor = "pointer";

    const inputEl = document.createElement("input");
    inputEl.type = "number";
    inputEl.id = "captchaInput";
    inputEl.placeholder = "Enter answer";
    inputEl.style.display = "block";
    inputEl.style.padding = "6px 8px";
    inputEl.style.border = "2px solid #0a0a0a";

    const errorEl = document.createElement("p");
    errorEl.style.marginTop = "6px";
    errorEl.style.fontWeight = "700";
    errorEl.style.color = "#9b1c1c";

    row.append(questionEl, refreshBtn);
    box.append(label, row, inputEl, errorEl);

    if (submitBtn) {
        form.insertBefore(box, submitBtn);
    } else {
        form.appendChild(box);
    }

    let expectedAnswer = null;
    let isRevealed = false;

    function newChallenge() {
        const a = Math.floor(Math.random() * 9) + 1;
        const b = Math.floor(Math.random() * 9) + 1;
        expectedAnswer = a + b;
        questionEl.textContent = `${a} + ${b} = ?`;
        inputEl.value = "";
        errorEl.textContent = "";
    }

    refreshBtn.addEventListener("click", () => {
        newChallenge();
        inputEl.focus();
    });

    form.addEventListener("submit", (event) => {
        if (!isRevealed) {
            event.preventDefault();
            newChallenge();
            box.style.display = "block";
            isRevealed = true;
            inputEl.focus();
            return;
        }

        if (inputEl.value.trim() === "" || Number(inputEl.value) !== expectedAnswer) {
            event.preventDefault();
            errorEl.textContent = "Wrong answer. Try a new CAPTCHA.";
            newChallenge();
            inputEl.focus();
        } else {
            errorEl.textContent = "";
        }
    });
});