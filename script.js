/**
 * QR Payment Generator - Refactored
 */

document.addEventListener('DOMContentLoaded', () => {
    new QrGeneratorApp();
});

class BankingTools {
    /**
     * Calculates Czech IBAN from Prefix, Account Number and Bank Code
     */
    static calculateCzechIBAN(prefix, number, bankCode) {
        // Sanitize inputs (remove non-digits)
        const p = prefix.replace(/[^\d]/g, '').padStart(6, '0');
        const n = number.replace(/[^\d]/g, '').padStart(10, '0');
        const b = bankCode.replace(/[^\d]/g, '').padStart(4, '0');

        // BBAN = Bank Code (4) + Prefix (6) + Number (10) = 20 digits
        const bban = b + p + n;

        // Country Code CZ = 1235, add '00' => 123500
        const countryNumeric = '123500';

        // Calculate Modulo 97 using BigInt
        const stringToMod = bban + countryNumeric;
        const mod = BigInt(stringToMod) % 97n;
        const checkDigitsBigInt = 98n - mod;
        let checkDigits = checkDigitsBigInt.toString();
        if (checkDigits.length === 1) checkDigits = '0' + checkDigits;

        return `CZ${checkDigits}${bban}`;
    }

    /**
     * Formats amount string to "10 000,00" format
     */
    static formatAmount(value) {
        if (!value) return '';

        // Normalize: replace comma with dot, remove spaces
        let normalized = value.replace(',', '.').replace(/\s/g, '');
        if (isNaN(normalized)) return '';

        const parts = normalized.split('.');
        let integerPart = parts[0];
        let decimalPart = parts.length > 1 ? parts[1] : null;

        // Add spaces to integer part
        integerPart = integerPart.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

        let formatted = integerPart;
        if (decimalPart !== null) {
            if (decimalPart.length === 1) decimalPart += '0';
            else if (decimalPart.length > 2) decimalPart = decimalPart.substring(0, 2);
            formatted += ',' + decimalPart;
        }

        return formatted;
    }

    /**
     * Generates the SPAYD string from form data
     */
    static generateSpaydString(data) {
        const { prefix, number, bankCode, amount, currency, vs, ss, ks, message, date } = data;

        // Calculate IBAN
        const iban = this.calculateCzechIBAN(prefix || '', number, bankCode);

        // Header
        let spayd = `SPD*1.0*ACC:${iban}`;

        // Amount
        if (amount) {
            const amountNum = parseFloat(amount.replace(',', '.').replace(/\s/g, ''));
            if (!isNaN(amountNum)) {
                spayd += `*AM:${amountNum.toFixed(2)}`;
            }
        }

        // Currency
        spayd += `*CC:${currency}`;

        // Symbols
        if (vs) spayd += `*X-VS:${vs}`;
        if (ss) spayd += `*X-SS:${ss}`;
        if (ks) spayd += `*X-KS:${ks}`;

        // Message
        if (message) {
            const safeMsg = message.toUpperCase().replace(/\*/g, ' ').substring(0, 140);
            spayd += `*MSG:${safeMsg}`;
        }

        // Date (YYYY-MM-DD -> YYYYMMDD)
        if (date) {
            const dObj = new Date(date);
            const y = dObj.getFullYear();
            const m = String(dObj.getMonth() + 1).padStart(2, '0');
            const d = String(dObj.getDate()).padStart(2, '0');
            spayd += `*DT:${y}${m}${d}`;
        }

        return spayd;
    }
}

class AiAssistant {
    constructor(apiKey, onLoading, onError, onSuccess) {
        this.apiKey = apiKey;
        this.onLoading = onLoading;
        this.onError = onError;
        this.onSuccess = onSuccess;
        this.modelName = 'gemini-2.5-flash-lite';
    }

    setApiKey(key) {
        this.apiKey = key;
        localStorage.setItem('gemini_api_key', key);
    }

    async analyze(text) {
        if (!text) {
            this.onError('Prosím zadejte text k analýze.');
            return;
        }
        if (!this.apiKey) {
            this.onError('Prosím zadejte API klíč.');
            return;
        }

        this.onLoading(true);

        try {
            const url = `https://generativelanguage.googleapis.com/v1beta/models/${this.modelName}:generateContent?key=${this.apiKey}`;
            const prompt = `
            Extract payment information from the following text and return ONLY a raw JSON object (no markdown formatting).
            Keys:
            - account_number (string, mandatory)
            - bank_code (string, mandatory)
            - amount (string or number)
            - currency (string, e.g. CZK, EUR)
            - vs (string, variable symbol)
            - ss (string, specific symbol)
            - ks (string, constant symbol)
            - message (string)
            - due_date (string, YYYY-MM-DD)

            Text to analyze:
            "${text}"
            `;

            const response = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] })
            });

            if (!response.ok) {
                const errData = await response.json();
                throw new Error(errData.error?.message || 'API request failed');
            }

            const data = await response.json();
            let rawText = data.candidates[0].content.parts[0].text;
            rawText = rawText.replace(/```json/g, '').replace(/```/g, '').trim();
            const result = JSON.parse(rawText);

            this.onSuccess(result);

        } catch (err) {
            this.onError('Chyba při analýze: ' + err.message);
        } finally {
            this.onLoading(false);
        }
    }
}

class QrGeneratorApp {
    constructor() {
        this.initElements();
        this.initEventListeners();
        this.initPlugins();

        // Initial state
        this.updateButtonStates();
    }

    initElements() {
        this.form = document.getElementById('qrForm');
        this.generateBtn = document.getElementById('generateBtn');
        this.resetBtn = document.getElementById('resetBtn');
        this.qrContainer = document.getElementById('qrCode');
        this.qrWrapper = document.getElementById('qrContainer'); // The parent wrapper
        this.qrPlaceholder = document.getElementById('qrCodePlaceholder');
        this.spaydOutput = document.getElementById('spaydString');
        this.errorBox = document.getElementById('errorBox');
        this.resultActions = document.getElementById('resultActions');
        this.downloadBtn = document.getElementById('downloadBtn');
        this.copyQrBtn = document.getElementById('copyQrBtn');

        this.inputs = {
            prefix: document.getElementById('accPrefix'),
            number: document.getElementById('accNumber'),
            bank: document.getElementById('bankCode'),
            amount: document.getElementById('amount'),
            currency: document.getElementById('currency'),
            vs: document.getElementById('vs'),
            ss: document.getElementById('ss'),
            ks: document.getElementById('ks'),
            message: document.getElementById('message'),
            date: document.getElementById('dueDate'),
            amountHint: document.getElementById('amountHint')
        };

        this.advancedToggle = document.getElementById('advancedToggle');
        this.advancedSettings = document.getElementById('advancedSettings');

        this.spaydToggleBtn = document.getElementById('toggleSpaydBtn');
        this.spaydContainer = document.getElementById('spaydContainer');

        // AI Elements
        this.magicBtn = document.getElementById('magicBtn');
        this.magicModal = document.getElementById('magicModal');
        this.closeModalBtn = document.querySelector('.close');
        this.analyzeBtn = document.getElementById('analyzeBtn');
        this.magicPrompt = document.getElementById('magicPrompt');
        this.apiKeyInput = document.getElementById('apiKeyInput');
        this.apiKeyGroup = document.getElementById('apiKeyGroup');
        this.aiError = document.getElementById('aiError');

        if (this.analyzeBtn) {
            this.loader = this.analyzeBtn.querySelector('.loader');
            this.btnText = this.analyzeBtn.querySelector('.btn-text');
        }
    }

    initEventListeners() {
        // Form Inputs Validation
        const allInputs = this.form.querySelectorAll('input, select, textarea');
        allInputs.forEach(input => {
            input.addEventListener('input', () => this.updateButtonStates());
            input.addEventListener('change', () => this.updateButtonStates());
        });

        // Generate Buttons
        this.generateBtn.addEventListener('click', () => this.generate());

        // Enter key to Generate
        ['accPrefix', 'accNumber', 'bankCode', 'amount', 'message'].forEach(id => {
            const el = document.getElementById(id);
            if (el) {
                el.addEventListener('keydown', (e) => {
                    if (e.key === 'Enter') {
                        e.preventDefault();
                        if (!this.generateBtn.disabled) this.generateBtn.click();
                    }
                });
            }
        });

        // Reset
        this.resetBtn.addEventListener('click', () => this.reset());

        // Amount Hint
        this.inputs.amount.addEventListener('input', () => this.updateAmountHint());

        // Advanced Settings Toggle
        this.advancedToggle.addEventListener('click', () => {
            const isHidden = this.advancedSettings.style.display === 'none';
            this.advancedSettings.style.display = isHidden ? 'block' : 'none';
            this.advancedToggle.classList.toggle('active', isHidden);
        });

        // SPAYD Toggle
        if (this.spaydToggleBtn) {
            this.spaydToggleBtn.addEventListener('click', () => {
                const isHidden = this.spaydContainer.style.display === 'none';
                this.spaydContainer.style.display = isHidden ? 'block' : 'none';
                this.spaydToggleBtn.textContent = isHidden ? 'skrýt SPAYD' : 'zobrazit SPAYD';
            });
        }

        // Paste Handling
        ['accPrefix', 'accNumber', 'bankCode'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.addEventListener('paste', (e) => this.handlePaste(e));
        });

        // Download
        this.downloadBtn.addEventListener('click', () => this.downloadQr());

        // Copy QR
        if (this.copyQrBtn) {
            this.copyQrBtn.addEventListener('click', () => this.copyQr());
        }

        // AI Magic Wand
        if (this.magicBtn) {
            this.magicBtn.addEventListener('click', () => this.openAiModal());
        }
        if (this.closeModalBtn) {
            this.closeModalBtn.addEventListener('click', () => this.closeAiModal());
        }
        window.addEventListener('click', (e) => {
            if (e.target === this.magicModal) this.closeAiModal();
        });

        if (this.analyzeBtn) {
            this.analyzeBtn.addEventListener('click', () => this.analyzeAi());
        }
    }

    initPlugins() {
        this.aiAssistant = new AiAssistant(
            localStorage.getItem('gemini_api_key'),
            (loading) => this.setAiLoading(loading),
            (error) => this.showAiError(error),
            (data) => this.fillForm(data)
        );
    }

    // --- Core Actions ---

    generate() {
        const accNumber = this.inputs.number.value.trim();
        const bankCode = this.inputs.bank.value.trim();

        const errors = [];
        if (!accNumber) errors.push("Není vyplněné číslo účtu.");
        if (!bankCode) errors.push("Není vyplněný kód banky.");

        if (errors.length > 0) {
            this.showError(errors);
            return;
        }

        this.hideError();

        // Collect Data
        const data = {
            prefix: this.inputs.prefix.value.trim(),
            number: accNumber,
            bankCode: bankCode,
            amount: this.inputs.amount.value.trim(),
            currency: this.inputs.currency.value,
            vs: this.inputs.vs.value.trim(),
            ss: this.inputs.ss.value.trim(),
            ks: this.inputs.ks.value.trim(),
            message: this.inputs.message.value.trim(),
            date: this.inputs.date.value
        };

        const spayd = BankingTools.generateSpaydString(data);
        this.spaydOutput.textContent = spayd;

        // Render QR
        this.qrContainer.innerHTML = '';
        this.qrContainer.style.display = 'block';
        this.qrPlaceholder.style.display = 'none'; // text "zde se zobrazi..." in container

        // Show wrappers
        this.qrWrapper.style.display = 'flex'; // The parent .qr-container
        this.resultActions.style.display = 'block'; // Download button container (flex aligned right)
        if (this.copyQrBtn) this.copyQrBtn.style.display = 'flex';

        try {
            new QRCode(this.qrContainer, {
                text: spayd,
                width: 200,
                height: 200,
                colorDark: "#000000",
                colorLight: "#ffffff",
                correctLevel: QRCode.CorrectLevel.M
            });
        } catch (e) {
            console.error(e);
            this.spaydOutput.textContent += " (Chyba při generování QR kódu - zkontrolujte konzoli)";
        }

        this.updateButtonStates();
    }

    reset() {
        this.form.reset();

        this.qrContainer.innerHTML = '';
        this.qrContainer.style.display = 'none';

        if (this.copyQrBtn) this.copyQrBtn.style.display = 'none';

        this.qrPlaceholder.style.display = 'flex';
        this.resultActions.style.display = 'none'; // Hide download btn
        this.spaydOutput.textContent = '';
        this.inputs.amountHint.textContent = '';

        this.hideError();
        this.updateButtonStates();
    }

    updateButtonStates() {
        const accNumber = this.inputs.number.value.trim();
        const bankCode = this.inputs.bank.value.trim();
        const hasRequired = accNumber.length > 0 && bankCode.length > 0;

        this.generateBtn.disabled = !hasRequired;

        // Reset enabled if any input has value or QR is shown
        const hasAnyValue = Array.from(this.form.querySelectorAll('input, select, textarea'))
            .some(input => input.value.trim().length > 0) ||
            this.qrContainer.style.display !== 'none';

        this.resetBtn.disabled = !hasAnyValue;
    }

    updateAmountHint() {
        const formatted = BankingTools.formatAmount(this.inputs.amount.value.trim());
        this.inputs.amountHint.textContent = formatted ? `${formatted} Kč` : '';
    }

    // --- Helpers ---

    showError(messages) {
        this.errorBox.innerHTML = messages.map(m => `<p>${m}</p>`).join('');
        this.errorBox.style.display = 'block';
        this.qrWrapper.style.display = 'none'; // Hide main QR container
    }

    hideError() {
        this.errorBox.style.display = 'none';
        this.qrWrapper.style.display = 'flex'; // Show main QR container (even if empty)
    }

    handlePaste(e) {
        const clipboardData = (e.clipboardData || window.clipboardData).getData('text');
        if (!clipboardData) return;

        const cleanData = clipboardData.replace(/\s+/g, '');
        let match = false;

        // Prefix-Number/Bank
        const prefixMatch = cleanData.match(/^(\d+)-(\d+)\/(\d{4})$/);

        // Number/Bank
        const basicMatch = cleanData.match(/^(\d+)\/(\d{4})$/);

        if (prefixMatch) {
            e.preventDefault();
            this.inputs.prefix.value = prefixMatch[1];
            this.inputs.number.value = prefixMatch[2];
            this.inputs.bank.value = prefixMatch[3];
            match = true;
        } else if (basicMatch) {
            e.preventDefault();
            this.inputs.prefix.value = '';
            this.inputs.number.value = basicMatch[1];
            this.inputs.bank.value = basicMatch[2];
            match = true;
        }

        if (match) {
            this.updateButtonStates();
            setTimeout(() => this.inputs.amount.focus(), 50);
        }
    }

    downloadQr() {
        const img = this.qrContainer.querySelector('img');
        const canvas = this.qrContainer.querySelector('canvas');
        const src = img && img.src ? img.src : (canvas ? canvas.toDataURL("image/png") : null);

        if (src) {
            const link = document.createElement('a');
            link.download = 'qr-platba.png';
            link.href = src;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
        }
    }

    async copyQr() {
        const qrImg = this.qrContainer.querySelector('img');
        if (qrImg && qrImg.src) {
            try {
                const response = await fetch(qrImg.src);
                const blob = await response.blob();
                await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);

                // Feedback
                const originalText = this.copyQrBtn.innerHTML;
                this.copyQrBtn.innerHTML = `
                    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" class="bi bi-check-lg" viewBox="0 0 16 16">
                        <path d="M12.736 3.97a.733.733 0 0 1 1.047 0c.286.289.29.756.01 1.05L7.88 12.01a.733.733 0 0 1-1.065.02L3.217 8.384a.757.757 0 0 1 0-1.06.733.733 0 0 1 1.047 0l3.052 3.093 5.4-6.425a.247.247 0 0 1 .02-.022Z"/>
                    </svg>
                    Zkopírováno!`;
                this.copyQrBtn.style.backgroundColor = 'var(--success-color)';

                setTimeout(() => {
                    this.copyQrBtn.innerHTML = originalText;
                    this.copyQrBtn.style.backgroundColor = ''; // Revert to stylesheet default (rgba)
                }, 2000);
            } catch (err) {
                console.error('Failed to copy: ', err);
                alert('Nepodařilo se zkopírovat obrázek.');
            }
        }
    }

    // --- AI Modal Helpers ---

    openAiModal() {
        this.magicModal.style.display = 'block';
        const storedKey = localStorage.getItem('gemini_api_key');
        if (storedKey) {
            this.apiKeyGroup.style.display = 'none';
            this.apiKeyInput.value = storedKey;
        } else {
            this.apiKeyGroup.style.display = 'block';
        }
        this.magicPrompt.focus();
    }

    closeAiModal() {
        this.magicModal.style.display = 'none';
    }

    analyzeAi() {
        const text = this.magicPrompt.value.trim();
        let key = this.apiKeyInput.value.trim();

        const stored = localStorage.getItem('gemini_api_key');
        if (!key && stored) key = stored;

        if (key && key !== stored) this.aiAssistant.setApiKey(key);
        else if (!key && !stored) {
            this.showAiError('Prosím zadejte API klíč.');
            return;
        }

        // Create temp assistant if key provided just now, or use existing
        if (key) this.aiAssistant.apiKey = key;

        this.aiAssistant.analyze(text);
    }

    setAiLoading(isLoading) {
        if (isLoading) {
            this.btnText.style.display = 'none';
            this.loader.style.display = 'inline-block';
            this.analyzeBtn.disabled = true;
            this.aiError.style.display = 'none';
        } else {
            this.btnText.style.display = 'inline';
            this.loader.style.display = 'none';
            this.analyzeBtn.disabled = false;
        }
    }

    showAiError(msg) {
        this.aiError.textContent = msg;
        this.aiError.style.display = 'block';
    }

    fillForm(data) {
        const trigger = (el) => {
            el.dispatchEvent(new Event('input'));
            el.dispatchEvent(new Event('change'));
        };

        // Account
        if (data.account_number) {
            const parts = data.account_number.split('-');
            if (parts.length === 2) {
                this.inputs.prefix.value = parts[0];
                this.inputs.number.value = parts[1];
            } else {
                this.inputs.number.value = data.account_number;
            }
        }

        if (data.bank_code) this.inputs.bank.value = data.bank_code;
        if (data.amount) this.inputs.amount.value = data.amount;

        // Currency
        if (data.currency === 'Kč') data.currency = 'CZK';
        if (data.currency) {
            if (this.inputs.currency.querySelector(`option[value="${data.currency}"]`)) {
                this.inputs.currency.value = data.currency;
            }
        }

        if (data.vs) this.inputs.vs.value = data.vs;
        if (data.ss) this.inputs.ss.value = data.ss;
        if (data.ks) this.inputs.ks.value = data.ks;
        if (data.message) this.inputs.message.value = data.message;
        if (data.due_date) this.inputs.date.value = data.due_date;

        // Auto-show advanced
        const shouldShowAdvanced =
            (data.currency && data.currency !== 'CZK') ||
            (data.ss && data.ss.length > 0) ||
            (data.ks && data.ks.length > 0) ||
            (data.due_date && data.due_date.length > 0);

        if (shouldShowAdvanced && this.advancedSettings.style.display === 'none') {
            this.advancedSettings.style.display = 'block';
            this.advancedToggle.classList.add('active');
        }

        this.closeAiModal();
        this.magicPrompt.value = '';

        // Trigger updates
        [this.inputs.number, this.inputs.amount, this.inputs.currency].forEach(el => trigger(el));
        this.updateButtonStates();

        setTimeout(() => this.inputs.amount.focus(), 100);
        this.generateBtn.click();
    }
}
