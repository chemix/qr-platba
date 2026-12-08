/**
 * QR Payment Generator - Refactored
 */

document.addEventListener('DOMContentLoaded', () => {
    window.app = new QrGeneratorApp();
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
     * Debounce helper to limit function calls
     */
    static debounce(func, wait) {
        let timeout;
        return function (...args) {
            const context = this;
            clearTimeout(timeout);
            timeout = setTimeout(() => func.apply(context, args), wait);
        };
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

    /**
     * Sanitizes text for SPAYD (uppercase, no diacritics, allowed chars only)
     */
    static sanitizeForSpayd(text) {
        if (!text) return '';

        // 1. Remove diacritics
        let normalized = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "");

        // 2. To Uppercase
        normalized = normalized.toUpperCase();

        // 3. Keep only allowed characters: 0-9 A-Z space / : ? ( ) . , ' + -
        // Everything else is removed (or could be replaced by space, but removing is safer for strict charset)
        // Spec allows: 0..9 A..Z space / : ? ( ) . , ' + -
        normalized = normalized.replace(/[^0-9A-Z \/:?().,'+-]/g, '');

        return normalized;
    }
}

class AiAssistant {
    constructor(apiKey, onLoading, onError, onSuccess) {
        this.apiKey = apiKey;
        this.onLoading = onLoading;
        this.onError = onError;
        this.onSuccess = onSuccess;
        this.modelName = 'gemini-3.5-flash-lite';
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
            
            Instructions:
            - If the text contains multiple amounts (e.g. "price 875 CZK + shipping 89 CZK"), SUM them to get the total amount.
            - If the text implies a calculation (e.g. "2 items for 100 CZK"), calculate the total.
            
            Example:
            Input: "Dobrý den, moc děkuju za zájem, číslo účtu je 1234567890/1234 celková částka 875kč + zásilkovna 89kč jakmile dojdou peníze, obratem pošlu balíček"
            Output: { "account_number": "1234567890", "bank_code": "1234", "amount": "964", "currency": "CZK", "message": "Platba za zbozi + zasilkovna" }
            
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

            this.onSuccess(result, text);

        } catch (err) {
            this.onError('Chyba při analýze: ' + err.message);
        } finally {
            this.onLoading(false);
        }
    }
}

class HistoryManager {
    constructor() {
        this.storageKey = 'qr_platba_history';
        this.history = this.load();
    }

    load() {
        try {
            const data = localStorage.getItem(this.storageKey);
            return data ? JSON.parse(data) : [];
        } catch (e) {
            console.error('Failed to load history', e);
            return [];
        }
    }

    save() {
        try {
            localStorage.setItem(this.storageKey, JSON.stringify(this.history));
        } catch (e) {
            console.error('Failed to save history', e);
        }
    }

    add(data) {
        // Check for duplicates (same prefix + number + bank) based on account identifier
        const existingIndex = this.history.findIndex(item =>
            item.number === data.number &&
            item.bankCode === data.bankCode &&
            item.prefix === data.prefix
        );

        if (existingIndex !== -1) {
            // Move to top
            const existing = this.history[existingIndex];
            this.history.splice(existingIndex, 1);
            this.history.unshift(existing);
        } else {
            // Add new
            this.history.unshift({
                prefix: data.prefix,
                number: data.number,
                bankCode: data.bankCode,
                name: data.name || '',
                timestamp: Date.now()
            });
        }

        // Limit history size
        if (this.history.length > 50) this.history.pop();
        this.save();
    }

    remove(index) {
        if (index >= 0 && index < this.history.length) {
            this.history.splice(index, 1);
            this.save();
        }
    }

    updateName(index, name) {
        if (index >= 0 && index < this.history.length) {
            this.history[index].name = name;
            this.save();
        }
    }

    getFiltered(query) {
        if (!query) return this.history.map((item, index) => ({ item, index }));

        const q = query.toLowerCase();
        // Return items along with their original index to allow updates/deletion
        return this.history
            .map((item, index) => ({ item, index }))
            .filter(({ item }) => {
                const acc = `${item.prefix ? item.prefix + '-' : ''}${item.number}/${item.bankCode}`;
                return acc.includes(q) || (item.name && item.name.toLowerCase().includes(q));
            });
    }
}

class QrGeneratorApp {
    constructor() {
        this.initElements();
        this.initEventListeners();
        this.initPlugins();

        // Throttled generation
        this.debouncedGenerate = BankingTools.debounce(() => this.generate(true), 500);

        this.currentData = null;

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

        this.aiOrigContainer = document.getElementById('aiOrigContainer');
        this.aiOrigText = document.getElementById('aiOrigText');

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

        this.aiSettingsBtn = document.getElementById('aiSettingsBtn');
        this.toggleKeyVisBtn = document.getElementById('toggleKeyVisBtn');

        if (this.analyzeBtn) {
            this.loader = this.analyzeBtn.querySelector('.loader');
            this.btnText = this.analyzeBtn.querySelector('.btn-text');
        }

        // History Elements
        this.historyBtn = document.getElementById('historyBtn');
        this.historyDropdown = document.getElementById('historyDropdown');
        this.historyList = document.getElementById('historyList');
        this.historyFilterWrapper = document.querySelector('.history-filter-wrapper');
        this.historyFilter = document.getElementById('historyFilter');
        this.clearFilterBtn = document.getElementById('clearFilterBtn');

        this.historySelectedIndex = -1;
        this.scanAnimTimeout = null;
    }

    initEventListeners() {
        // Form Inputs Validation
        const allInputs = this.form.querySelectorAll('input, select, textarea');
        allInputs.forEach(input => {
            input.addEventListener('input', () => {
                this.updateButtonStates();
                this.debouncedGenerate();
            });
            input.addEventListener('change', () => {
                this.updateButtonStates();
                this.debouncedGenerate();
            });
        });

        // Generate Buttons
        this.generateBtn.addEventListener('click', () => this.generate(false));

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

        // Message Sanitization
        this.inputs.message.addEventListener('input', (e) => {
            const input = e.target;
            const start = input.selectionStart;
            const end = input.selectionEnd;
            const previousValue = input.value;

            const sanitized = BankingTools.sanitizeForSpayd(previousValue);

            if (previousValue !== sanitized) {
                input.value = sanitized;

                // Restore cursor position
                // If length changed (chars removed), we might need to adjust, but usually keeping 'start' is fine
                // unless we removed the char *before* the cursor.
                // Simple approach: keep cursor position, clamping to new length.
                const newPos = Math.min(start, sanitized.length);
                input.setSelectionRange(newPos, newPos);
            }
        });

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

        // Close Modal on Esc
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && this.magicModal.style.display === 'block') {
                this.closeAiModal();
            }

            // Toggle Modal on Cmd+K / Ctrl+K
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
                e.preventDefault();
                if (this.magicModal.style.display === 'block') {
                    this.closeAiModal();
                } else {
                    this.openAiModal();
                }
            }
        });

        // Smart Submit for AI Modal
        this.magicPrompt.addEventListener('keydown', (e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                e.preventDefault();
                this.analyzeAi();
            }
        });

        if (this.analyzeBtn) {
            this.analyzeBtn.addEventListener('click', () => this.analyzeAi());
        }

        // AI Settings
        if (this.aiSettingsBtn) {
            this.aiSettingsBtn.addEventListener('click', () => {
                const isHidden = this.apiKeyGroup.style.display === 'none';
                if (isHidden) {
                    this.apiKeyGroup.style.display = 'block';
                    this.apiKeyInput.focus();
                } else {
                    this.apiKeyGroup.style.display = 'none';
                }
            });
        }

        if (this.toggleKeyVisBtn) {
            this.toggleKeyVisBtn.addEventListener('click', () => {
                const type = this.apiKeyInput.getAttribute('type') === 'password' ? 'text' : 'password';
                this.apiKeyInput.setAttribute('type', type);

                // Update icon
                this.toggleKeyVisBtn.innerHTML = type === 'text' ?
                    `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" class="bi bi-eye-fill" viewBox="0 0 16 16">
                        <path d="M10.5 8a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z"/>
                        <path d="M0 8s3-5.5 8-5.5S16 8 16 8s-3 5.5-8 5.5S0 8 0 8zm8 3.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z"/>
                    </svg>` :
                    `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" class="bi bi-eye-slash-fill" viewBox="0 0 16 16">
                        <path d="m10.79 12.912-1.614-1.615a3.5 3.5 0 0 1-4.474-4.474l-2.06-2.06C.938 6.278 0 8 0 8s3 5.5 8 5.5a7.029 7.029 0 0 0 2.79-.588zM5.21 3.088A7.028 7.028 0 0 1 8 2.5c5 0 8 5.5 8 5.5s-.939 1.721-2.641 3.238l-2.062-2.062a3.5 3.5 0 0 0-4.474-4.474L5.21 3.089z"/>
                        <path d="M5.525 7.646a2.5 2.5 0 0 0 2.829 2.829l-2.83-2.829zm4.95.708-2.829-2.83a2.5 2.5 0 0 1 2.829 2.829zm3.171 6-12-12 .708-.708 12 12-.708.708z"/>
                    </svg>`;
            });
        }

        // History Events
        if (this.historyBtn) {
            this.historyBtn.addEventListener('click', (e) => {
                e.preventDefault();
                this.toggleHistory();
            });

            // Close history when clicking outside
            document.addEventListener('click', (e) => {
                if (!this.historyDropdown.contains(e.target) &&
                    !this.historyBtn.contains(e.target)) {
                    this.closeHistory();
                }
            });
        }

        if (this.historyFilter) {
            this.historyFilter.addEventListener('input', () => this.renderHistoryList());
            this.historyFilter.addEventListener('keydown', (e) => this.handleHistoryKeydown(e));
        }

        if (this.clearFilterBtn) {
            this.clearFilterBtn.addEventListener('click', () => {
                this.historyFilter.value = '';
                this.renderHistoryList();
                this.historyFilter.focus();
            });
        }
    }

    initPlugins() {
        this.historyManager = new HistoryManager(); // Init History

        this.aiAssistant = new AiAssistant(
            localStorage.getItem('gemini_api_key'),
            (loading) => this.setAiLoading(loading),
            (error) => this.showAiError(error),
            (data, text) => this.fillForm(data, text)
        );
    }

    // --- Core Actions ---

    generate(isAuto = false) {
        const accNumber = this.inputs.number.value.trim();
        const bankCode = this.inputs.bank.value.trim();

        const errors = [];
        if (!accNumber) errors.push("Není vyplněné číslo účtu.");
        if (!bankCode) errors.push("Není vyplněný kód banky.");

        if (errors.length > 0) {
            if (!isAuto) {
                this.showError(errors);
            }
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

        this.currentData = data;

        // Save to history only on manual generate
        if (!isAuto) {
            this.historyManager.add(data);
        }

        const spayd = BankingTools.generateSpaydString(data);
        this.spaydOutput.textContent = spayd;

        // Check if there was an already rendered QR image to animate over
        const prevImg = this.qrContainer.querySelector('.qr-layer-current img, img');
        const prevCanvas = this.qrContainer.querySelector('.qr-layer-current canvas, canvas');
        let prevSrc = null;
        if (prevImg && prevImg.src && prevImg.src.startsWith('data:') && prevImg.style.display !== 'none') {
            prevSrc = prevImg.src;
        } else if (prevCanvas) {
            try {
                prevSrc = prevCanvas.toDataURL('image/png');
            } catch (_) {}
        }

        if (this.scanAnimTimeout) {
            clearTimeout(this.scanAnimTimeout);
            this.scanAnimTimeout = null;
        }

        // Render QR
        this.qrContainer.innerHTML = '';
        this.qrContainer.style.display = 'block';
        this.qrPlaceholder.style.display = 'none'; // text "zde se zobrazi..." in container

        // Show wrappers
        this.qrWrapper.style.display = 'flex'; // The parent .qr-container
        this.resultActions.style.display = 'block'; // Download button container (flex aligned right)
        if (this.copyQrBtn) this.copyQrBtn.style.display = 'flex';

        // 1. Previous image underlay (for smooth scan transition over the old QR)
        let underlay = null;
        if (prevSrc) {
            underlay = document.createElement('div');
            underlay.className = 'qr-layer-underlay';
            const underlayImg = document.createElement('img');
            underlayImg.src = prevSrc;
            underlayImg.alt = '';
            underlay.appendChild(underlayImg);
            this.qrContainer.appendChild(underlay);
        }

        // 2. Current Layer for new QR
        const currentLayer = document.createElement('div');
        currentLayer.className = 'qr-layer-current is-scanning';
        this.qrContainer.appendChild(currentLayer);

        try {
            new QRCode(currentLayer, {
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

        // 3. Fancy Laser Scanner Line
        const scanLine = document.createElement('div');
        scanLine.className = 'qr-scanner-line';
        this.qrContainer.appendChild(scanLine);

        this.qrContainer.classList.add('is-scanning');

        this.scanAnimTimeout = setTimeout(() => {
            if (underlay && underlay.parentNode) {
                underlay.parentNode.removeChild(underlay);
            }
            if (scanLine && scanLine.parentNode) {
                scanLine.parentNode.removeChild(scanLine);
            }
            currentLayer.classList.remove('is-scanning');
            this.qrContainer.classList.remove('is-scanning');
            this.scanAnimTimeout = null;
        }, 700);

        this.updateButtonStates();
    }

    reset() {
        this.form.reset();

        if (this.scanAnimTimeout) {
            clearTimeout(this.scanAnimTimeout);
            this.scanAnimTimeout = null;
        }

        this.qrContainer.classList.remove('is-scanning');
        this.qrContainer.innerHTML = '';
        this.qrContainer.style.display = 'none';

        if (this.copyQrBtn) this.copyQrBtn.style.display = 'none';

        this.qrPlaceholder.style.display = 'flex';
        this.resultActions.style.display = 'none'; // Hide download btn
        this.spaydOutput.textContent = '';
        this.inputs.amountHint.textContent = '';

        if (this.aiOrigContainer) {
            this.aiOrigContainer.style.display = 'none';
            this.aiOrigText.textContent = '';
        }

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
        if (this.currentData) {
            this.historyManager.add(this.currentData);
        }

        const img = this.qrContainer.querySelector('.qr-layer-current img') || this.qrContainer.querySelector('img');
        const canvas = this.qrContainer.querySelector('.qr-layer-current canvas') || this.qrContainer.querySelector('canvas');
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
        if (this.currentData) {
            this.historyManager.add(this.currentData);
        }

        const qrImg = this.qrContainer.querySelector('.qr-layer-current img') || this.qrContainer.querySelector('img');
        const qrCanvas = this.qrContainer.querySelector('.qr-layer-current canvas') || this.qrContainer.querySelector('canvas');
        const src = qrImg && qrImg.src ? qrImg.src : (qrCanvas ? qrCanvas.toDataURL('image/png') : null);
        if (src) {
            try {
                const response = await fetch(src);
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

    fillForm(data, originalText) {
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
        if (data.message) {
            this.inputs.message.value = BankingTools.sanitizeForSpayd(data.message);
        }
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

        if (originalText && this.aiOrigContainer && this.aiOrigText) {
            // Escape HTML to prevent XSS and messing up structure
            let safeText = originalText
                .replace(/&/g, "&amp;")
                .replace(/</g, "&lt;")
                .replace(/>/g, "&gt;")
                .replace(/"/g, "&quot;")
                .replace(/'/g, "&#039;");

            // Collect values to highlight
            const valuesToHighlight = [
                data.account_number,
                // Handle split account number in text if needed, but here we just take what we have
                data.prefix,
                data.bank_code,
                data.amount ? String(data.amount) : null,
                data.vs,
                data.ss,
                data.ks,
                data.message,
                data.currency
            ].filter(v => v !== null && v !== undefined && String(v).trim().length > 0);

            // Handle special case for formatted amount (simplistic approach: try to find number with spaces)
            if (data.amount) {
                const amtStr = String(data.amount);
                // If amount is 1200, also look for "1 200" or "1.200"
                if (amtStr.length > 3) {
                    // logic could be added here, but let's stick to exact matches first 
                    // or maybe add a "formatted" version to the list if we can guess it
                }
            }

            if (valuesToHighlight.length > 0) {
                // Sort by length desc to match longest first (e.g. 123456 before 123)
                const uniqueValues = [...new Set(valuesToHighlight)].sort((a, b) => String(b).length - String(a).length);

                // Escape for Regex
                const escapeRegExp = (string) => string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

                // create regex pattern
                const pattern = new RegExp(`(${uniqueValues.map(v => escapeRegExp(String(v))).join('|')})`, 'gi');

                safeText = safeText.replace(pattern, '<span class="ai-highlight">$1</span>');
            }

            this.aiOrigText.innerHTML = safeText;
            this.aiOrigContainer.style.display = 'block';
        }
    }

    // --- History Methods ---

    toggleHistory() {
        const isHidden = this.historyDropdown.style.display === 'none';
        if (isHidden) {
            this.historyDropdown.style.display = 'block';
            this.renderHistoryList();
            // Focus filter if visible, otherwise focus first item (handled by render?)
            if (this.historyManager.history.length > 5) {
                setTimeout(() => this.historyFilter.focus(), 50);
            }
        } else {
            this.closeHistory();
        }
    }

    closeHistory() {
        this.historyDropdown.style.display = 'none';
        this.historySelectedIndex = -1;
    }

    renderHistoryList() {
        const query = this.historyFilter ? this.historyFilter.value.trim() : '';
        const itemsWithIndex = this.historyManager.getFiltered(query);

        // Show/Hide filter based on total items (not filtered count)
        const totalItems = this.historyManager.history.length;
        if (totalItems > 5) {
            this.historyFilterWrapper.style.display = 'flex';
        } else {
            this.historyFilterWrapper.style.display = 'none';
        }

        this.historyList.innerHTML = '';

        if (itemsWithIndex.length === 0) {
            this.historyList.innerHTML = '<li style="padding:0.5rem; color:#999; text-align:center;">Žádné položky</li>';
            return;
        }

        itemsWithIndex.forEach((entry, viewIndex) => {
            const { item, index: realIndex } = entry;
            const li = document.createElement('li');
            li.className = 'history-item';
            if (viewIndex === this.historySelectedIndex) li.classList.add('selected');

            // Format account string
            const accStr = `${item.prefix ? item.prefix + '-' : ''}${item.number}/${item.bankCode}`;

            li.innerHTML = `
                <div class="history-content-wrapper">
                    <span class="history-account-number">${accStr}</span>
                    <input type="text" class="history-name-input" placeholder="Pojmenovat..." value="${item.name || ''}">
                </div>
                <button type="button" class="btn-delete" title="Smazat">
                    <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 18 18"><title>trash</title><g fill="#212121"><line x1="2.75" y1="4.25" x2="15.25" y2="4.25" fill="none" stroke="#212121" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"></line><path d="M6.75,4.25v-1.5c0-.552,.448-1,1-1h2.5c.552,0,1,.448,1,1v1.5" fill="none" stroke="#212121" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"></path><path d="M13.5,6.75l-.4,7.605c-.056,1.062-.934,1.895-1.997,1.895H6.898c-1.064,0-1.941-.833-1.997-1.895l-.4-7.605" fill="none" stroke="#212121" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"></path></g></svg>
                </button>
            `;

            // Select Item (Fill Form) - Click on the item itself (excluding inputs/buttons)
            li.addEventListener('click', (e) => {
                if (e.target.tagName === 'INPUT' || e.target.closest('.btn-delete')) return;
                this.fillFromHistory(item);
            });

            // Name Input Logic
            const nameInput = li.querySelector('.history-name-input');
            nameInput.addEventListener('change', (e) => {
                this.historyManager.updateName(realIndex, e.target.value.trim());
            });
            nameInput.addEventListener('click', (e) => e.stopPropagation()); // Prevent filling form when clicking input

            // Delete Button
            const deleteBtn = li.querySelector('.btn-delete');
            deleteBtn.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();

                // Store item for undo
                const deletedItem = item;
                const deletedIndex = realIndex;

                this.historyManager.remove(realIndex);
                this.renderHistoryList();

                // Show Undo Toast
                this.showUndoToast(deletedItem);
            });

            this.historyList.appendChild(li);
        });
    }

    showUndoToast(item) {
        // Remove existing toast if any
        const existingToast = document.getElementById('historyUndoToast');
        if (existingToast) existingToast.remove();

        const toast = document.createElement('div');
        toast.id = 'historyUndoToast';
        toast.className = 'undo-toast';
        toast.innerHTML = `
            <span>Položka smazána.</span>
            <button id="undoDeleteBtn" class="btn-link-undo">Obnovit</button>
            <button id="closeToastBtn" class="btn-close-toast">&times;</button>
        `;

        document.body.appendChild(toast);

        // Add to history again logic
        const undoBtn = toast.querySelector('#undoDeleteBtn');
        undoBtn.addEventListener('click', () => {
            this.historyManager.add(item); // Add back to top (simplest forgiving behavior)
            this.renderHistoryList();
            toast.remove();
        });

        const closeBtn = toast.querySelector('#closeToastBtn');
        closeBtn.addEventListener('click', () => toast.remove());

        // Auto hide after 5 seconds
        setTimeout(() => {
            if (document.body.contains(toast)) {
                toast.classList.add('fade-out');
                setTimeout(() => {
                    if (document.body.contains(toast)) toast.remove();
                }, 300);
            }
        }, 5000);
    }

    fillFromHistory(item) {
        this.inputs.prefix.value = item.prefix;
        this.inputs.number.value = item.number;
        this.inputs.bank.value = item.bankCode;

        // Trigger updates
        this.inputs.prefix.dispatchEvent(new Event('input'));
        this.inputs.number.dispatchEvent(new Event('input'));
        this.inputs.bank.dispatchEvent(new Event('input'));

        this.closeHistory();
        this.updateButtonStates();
    }

    handleHistoryKeydown(e) {
        const items = this.historyList.querySelectorAll('.history-item');
        if (items.length === 0) return;

        if (e.key === 'ArrowDown') {
            e.preventDefault();
            this.historySelectedIndex++;
            if (this.historySelectedIndex >= items.length) this.historySelectedIndex = 0;
            this.updateSelection(items);
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            this.historySelectedIndex--;
            if (this.historySelectedIndex < 0) this.historySelectedIndex = items.length - 1;
            this.updateSelection(items);
        } else if (e.key === 'Enter') {
            e.preventDefault();
            if (this.historySelectedIndex >= 0 && this.historySelectedIndex < items.length) {
                items[this.historySelectedIndex].click();
            }
        } else if (e.key === 'Escape') {
            this.closeHistory();
        }
    }

    updateSelection(items) {
        items.forEach((item, idx) => {
            if (idx === this.historySelectedIndex) {
                item.classList.add('selected');
                item.scrollIntoView({ block: 'nearest' });
            } else {
                item.classList.remove('selected');
            }
        });
    }
}
