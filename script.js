document.addEventListener('DOMContentLoaded', () => {
    // Elements
    const form = document.getElementById('qrForm');
    const generateBtn = document.getElementById('generateBtn');
    const resetBtn = document.getElementById('resetBtn');
    const qrContainer = document.getElementById('qrCode');
    const qrPlaceholder = document.getElementById('qrCodePlaceholder');
    const spaydOutput = document.getElementById('spaydString');
    const errorBox = document.getElementById('errorBox');
    const resultActions = document.getElementById('resultActions');
    const downloadBtn = document.getElementById('downloadBtn');
    const inputs = form.querySelectorAll('input, select, textarea');

    // IBAN Calculation Logic
    // Czech Republic Country Code: CZ (1235)
    // Formula: https://en.wikipedia.org/wiki/International_Bank_Account_Number

    function calculateCzechIBAN(prefix, number, bankCode) {
        // Sanitize inputs (remove non-digits) to prevent BigInt error
        const p = prefix.replace(/[^\d]/g, '').padStart(6, '0');
        const n = number.replace(/[^\d]/g, '').padStart(10, '0');
        const b = bankCode.replace(/[^\d]/g, '').padStart(4, '0');

        // BBAN = Bank Code (4) + Prefix (6) + Number (10) = 20 digits
        const bban = b + p + n;

        // Country Code CZ = 1235, add '00' => 123500
        const countryNumeric = '123500';

        // Combine for mod calculation: BBAN + CountryNumeric
        const stringToMod = bban + countryNumeric;

        // Calculate Modulo 97 (using BigInt for safety with large numbers)
        const mod = BigInt(stringToMod) % 97n;
        const checkDigitsBigInt = 98n - mod;
        let checkDigits = checkDigitsBigInt.toString();
        if (checkDigits.length === 1) checkDigits = '0' + checkDigits;

        return `CZ${checkDigits}${bban}`;
    }

    // SPAYD Construction
    function generateSPAYD() {
        // 1. Validate
        const accNumber = document.getElementById('accNumber').value.trim();
        const bankCode = document.getElementById('bankCode').value.trim();

        const errors = [];
        if (!accNumber) errors.push("Není vyplněné číslo účtu.");
        if (!bankCode) errors.push("Není vyplněný kód banky.");

        if (errors.length > 0) {
            showError(errors);
            return null;
        }

        hideError();

        // 2. Build IBAN
        const prefix = document.getElementById('accPrefix').value.trim();
        const iban = calculateCzechIBAN(prefix, accNumber, bankCode);

        // 3. Collect other fields
        const amountRaw = document.getElementById('amount').value.trim();
        const amount = amountRaw.replace(',', '.'); // Handle comma input
        const currency = document.getElementById('currency').value;
        const vs = document.getElementById('vs').value.trim();
        const ss = document.getElementById('ss').value.trim();
        const ks = document.getElementById('ks').value.trim();
        const message = document.getElementById('message').value.trim().toUpperCase(); // SPAYD prefers uppercase msg
        const date = document.getElementById('dueDate').value; // YYYY-MM-DD

        // 4. Construct String
        // Header
        let spayd = `SPD*1.0*ACC:${iban}`;

        // Amount
        if (amount) {
            spayd += `*AM:${parseFloat(amount).toFixed(2)}`;
        }

        // Currency
        spayd += `*CC:${currency}`;

        // Symbols
        if (vs) spayd += `*X-VS:${vs}`;
        if (ss) spayd += `*X-SS:${ss}`;
        if (ks) spayd += `*X-KS:${ks}`;

        // Message (Escape special chars if needed, simplified for now)
        // SPAYD spec: remove diacritics is safer, but spec allows UTF-8 if charset is specified or by default in some versions.
        // Standard SPAYD usually expects ASCII-transliterated text, but many banking apps handle UTF8. 
        // We will do a simple transliteration to be safe or just pass it. 
        // Let's replace * with space effectively so it doesn't break format.
        if (message) {
            const safeMsg = message.replace(/\*/g, ' ').substring(0, 140);
            spayd += `*MSG:${safeMsg}`;
        }

        // Date
        if (date) {
            // SPAYD takes YYYYMMDD
            const dObj = new Date(date);
            const y = dObj.getFullYear();
            const m = String(dObj.getMonth() + 1).padStart(2, '0');
            const d = String(dObj.getDate()).padStart(2, '0');
            spayd += `*DT:${y}${m}${d}`;
        }

        return spayd;
    }

    // UI Handling
    function showError(messages) {
        errorBox.innerHTML = messages.map(m => `<p>${m}</p>`).join('');
        errorBox.style.display = 'block';

        qrContainer.style.display = 'none';
        qrPlaceholder.style.display = 'flex';
        resultActions.style.display = 'none';
        spaydOutput.textContent = '';
    }

    function hideError() {
        errorBox.style.display = 'none';
    }

    generateBtn.addEventListener('click', () => {
        const spayd = generateSPAYD();
        if (!spayd) return;

        spaydOutput.textContent = spayd;

        // Get elements
        const qrCodeDiv = document.getElementById('qrCode');
        const copyBtn = document.getElementById('copyQrBtn');

        // Prepare UI
        qrCodeDiv.innerHTML = ''; // Clear previous QR only
        qrCodeDiv.style.display = 'block';
        qrPlaceholder.style.display = 'none';

        // Show container and actions
        qrContainer.style.display = 'flex';
        resultActions.style.display = 'block';

        // Show Copy Button
        if (copyBtn) copyBtn.style.display = 'flex';

        // Generate QR
        try {
            new QRCode(qrCodeDiv, {
                text: spayd,
                width: 200,
                height: 200,
                colorDark: "#000000",
                colorLight: "#ffffff",
                correctLevel: QRCode.CorrectLevel.M
            });
        } catch (e) {
            console.error(e);
            spaydOutput.textContent += " (Chyba při generování QR kódu - zkontrolujte konzoli)";
        }
        updateButtonStates();
    });

    resetBtn.addEventListener('click', () => {
        form.reset();

        const qrCodeDiv = document.getElementById('qrCode');
        const copyBtn = document.getElementById('copyQrBtn');

        qrCodeDiv.innerHTML = '';
        qrCodeDiv.style.display = 'none';
        if (copyBtn) copyBtn.style.display = 'none';

        qrPlaceholder.style.display = 'flex';
        resultActions.style.display = 'none';
        spaydOutput.textContent = '';
        hideError();
        updateButtonStates();
    });


    // Smart Button Logic
    function updateButtonStates() {
        const accNumber = document.getElementById('accNumber').value.trim();
        const bankCode = document.getElementById('bankCode').value.trim();
        const hasRequired = accNumber.length > 0 && bankCode.length > 0;

        generateBtn.disabled = !hasRequired;

        // Reset button enabled if any value exists or QR is shown
        const hasAnyValue = Array.from(inputs).some(input => input.value.trim().length > 0) ||
            document.getElementById('qrCode').style.display !== 'none';
        resetBtn.disabled = !hasAnyValue;
    }

    // Attach listeners for validation
    inputs.forEach(input => {
        input.addEventListener('input', updateButtonStates);
        input.addEventListener('change', updateButtonStates);
    });

    // Enter key to Generate
    ['accPrefix', 'accNumber', 'bankCode', 'amount', 'message'].forEach(id => {
        const el = document.getElementById(id);
        el.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault(); // Prevent form submission if any
                if (!generateBtn.disabled) {
                    generateBtn.click();
                }
            }
        });
    });

    // Clipboard Parsing Logic
    function handlePaste(e) {
        const clipboardData = (e.clipboardData || window.clipboardData).getData('text');
        if (!clipboardData) return;

        // Remove spaces to simplify parsing
        const cleanData = clipboardData.replace(/\s+/g, '');

        let match = false;

        // Check pattern: Prefix-Number/Bank code
        // ^(\d+)-(\d+)\/(\d{4})$
        const prefixMatch = cleanData.match(/^(\d+)-(\d+)\/(\d{4})$/);

        if (prefixMatch) {
            e.preventDefault();
            document.getElementById('accPrefix').value = prefixMatch[1];
            document.getElementById('accNumber').value = prefixMatch[2];
            document.getElementById('bankCode').value = prefixMatch[3];
            match = true;
        } else {
            // Check pattern: Number/Bank code (no prefix)
            // ^(\d+)\/(\d{4})$
            const basicMatch = cleanData.match(/^(\d+)\/(\d{4})$/);
            if (basicMatch) {
                e.preventDefault();
                document.getElementById('accPrefix').value = '';
                document.getElementById('accNumber').value = basicMatch[1];
                document.getElementById('bankCode').value = basicMatch[2];
                match = true;
            }
        }

        if (match) {
            updateButtonStates();
            // Auto-focus amount field
            setTimeout(() => {
                document.getElementById('amount').focus();
                // Highlight content if any (optional, but good UX)
                // document.getElementById('amount').select();
            }, 50);
        }
    }

    // Attach paste listeners to all account fields
    ['accPrefix', 'accNumber', 'bankCode'].forEach(id => {
        const el = document.getElementById(id);
        el.addEventListener('paste', handlePaste);
    });

    // Advanced Settings Toggle
    const advancedToggle = document.getElementById('advancedToggle');
    const advancedSettings = document.getElementById('advancedSettings');

    advancedToggle.addEventListener('click', () => {
        const isHidden = advancedSettings.style.display === 'none';
        advancedSettings.style.display = isHidden ? 'block' : 'none';
        advancedToggle.classList.toggle('active', isHidden);
    });

    // SPAYD Toggle
    const toggleSpaydBtn = document.getElementById('toggleSpaydBtn');
    const spaydContainer = document.getElementById('spaydContainer');

    if (toggleSpaydBtn && spaydContainer) {
        toggleSpaydBtn.addEventListener('click', () => {
            const isHidden = spaydContainer.style.display === 'none';
            spaydContainer.style.display = isHidden ? 'block' : 'none';
            toggleSpaydBtn.textContent = isHidden ? 'skrýt SPAYD' : 'zobrazit SPAYD';
        });
    }

    // Amount Formatting Hint
    const amountInput = document.getElementById('amount');
    const amountHint = document.getElementById('amountHint');

    amountInput.addEventListener('input', () => {
        updateButtonStates(); // Update state on amount change too
        let value = amountInput.value.trim();

        if (!value) {
            amountHint.textContent = '';
            return;
        }

        // Replace comma with dot for parsing, but keep original for logic if needed
        let normalizedValue = value.replace(',', '.');

        // Remove spaces (if user types them)
        normalizedValue = normalizedValue.replace(/\s/g, '');

        if (isNaN(normalizedValue)) {
            amountHint.textContent = '';
            return;
        }

        // Split integer and decimal parts
        const parts = normalizedValue.split('.');
        let integerPart = parts[0];
        let decimalPart = parts.length > 1 ? parts[1] : null;

        // Format integer part with spaces
        integerPart = integerPart.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

        let formatted = integerPart;

        // Handle decimals
        if (decimalPart !== null) {
            // Cut to 2 decimals max if more are typed (optional, or just show as is)
            // But requirement says: 10000,5 -> 10 000,50
            if (decimalPart.length === 1) {
                decimalPart += '0';
            } else if (decimalPart.length > 2) {
                decimalPart = decimalPart.substring(0, 2);
            }
            formatted += ',' + decimalPart;
        } else {
            // If user explicitly typed a dot/comma at the end (e.g. "100."), show it in hint?
            // Requirement: "10000,5 -> 10 000,50". Implies standard currency format. 
            // If user typed just "1000", show "10 000 Kč"? Or "10 000,00 Kč"?
            // Request: "halire ignoruj pokud nejsou zadany" -> if not entered, ignore.
            // So "1000" -> "1 000 Kč"
        }

        amountHint.textContent = `${formatted} Kč`;
    });

    downloadBtn.addEventListener('click', () => {
        const img = qrContainer.querySelector('img');
        if (img && img.src) {
            const link = document.createElement('a');
            link.download = 'qr-platba.png';
            link.href = img.src;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
        } else {
            // Fallback for canvas if img not ready (qrcodejs creates canvas then img)
            const canvas = qrContainer.querySelector('canvas');
            if (canvas) {
                const link = document.createElement('a');
                link.download = 'qr-platba.png';
                link.href = canvas.toDataURL("image/png");
                document.body.appendChild(link);
                link.click();
                document.body.removeChild(link);
            }
        }
    });

    // Copy QR Image to Clipboard
    const copyQrBtn = document.getElementById('copyQrBtn');
    if (copyQrBtn) {
        copyQrBtn.addEventListener('click', async () => {
            const qrImg = document.querySelector('#qrCode img');
            if (qrImg && qrImg.src) {
                try {
                    const response = await fetch(qrImg.src);
                    const blob = await response.blob();
                    await navigator.clipboard.write([
                        new ClipboardItem({ 'image/png': blob })
                    ]);

                    // Feedback animation
                    const originalText = copyQrBtn.innerHTML;
                    copyQrBtn.innerHTML = `
                        <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" class="bi bi-check-lg" viewBox="0 0 16 16">
                            <path d="M12.736 3.97a.733.733 0 0 1 1.047 0c.286.289.29.756.01 1.05L7.88 12.01a.733.733 0 0 1-1.065.02L3.217 8.384a.757.757 0 0 1 0-1.06.733.733 0 0 1 1.047 0l3.052 3.093 5.4-6.425a.247.247 0 0 1 .02-.022Z"/>
                        </svg>
                        Zkopírováno!
                     `;
                    copyQrBtn.style.backgroundColor = 'var(--success-color)';

                    setTimeout(() => {
                        copyQrBtn.innerHTML = originalText;
                        copyQrBtn.style.backgroundColor = 'rgba(33, 37, 41, 0.85)';
                    }, 2000);
                } catch (err) {
                    console.error('Failed to copy: ', err);
                    alert('Nepodařilo se zkopírovat obrázek.');
                }
            }
        });
    }

    // --- AI Magic Wand Logic ---
    const magicBtn = document.getElementById('magicBtn');
    const magicModal = document.getElementById('magicModal');
    const closeBtn = document.querySelector('.close');
    const analyzeBtn = document.getElementById('analyzeBtn');
    const magicPrompt = document.getElementById('magicPrompt');
    const apiKeyInput = document.getElementById('apiKeyInput');
    const apiKeyGroup = document.getElementById('apiKeyGroup');
    const aiError = document.getElementById('aiError');
    const btnText = analyzeBtn.querySelector('.btn-text');
    const loader = analyzeBtn.querySelector('.loader');

    // 1. Modal Management
    if (magicBtn) {
        magicBtn.addEventListener('click', () => {
            magicModal.style.display = 'block';
            const storedKey = localStorage.getItem('gemini_api_key');
            if (storedKey) {
                apiKeyGroup.style.display = 'none';
                apiKeyInput.value = storedKey;
            } else {
                apiKeyGroup.style.display = 'block';
            }
            magicPrompt.focus();
        });
    }

    if (closeBtn) {
        closeBtn.addEventListener('click', () => {
            magicModal.style.display = 'none';
        });
    }

    window.addEventListener('click', (event) => {
        if (event.target == magicModal) {
            magicModal.style.display = 'none';
        }
    });

    // 2. API Call Logic
    if (analyzeBtn) {
        analyzeBtn.addEventListener('click', async () => {
            const text = magicPrompt.value.trim();
            let key = apiKeyInput.value.trim();

            if (!key && localStorage.getItem('gemini_api_key')) {
                key = localStorage.getItem('gemini_api_key');
            }

            if (!text) {
                showAiError('Prosím zadejte text k analýze.');
                return;
            }
            if (!key) {
                showAiError('Prosím zadejte API klíč.');
                return;
            }

            if (key !== localStorage.getItem('gemini_api_key')) {
                localStorage.setItem('gemini_api_key', key);
            }

            setLoading(true);
            hideAiError();

            try {
                const data = await callGeminiApi(text, key);
                fillForm(data);
                magicModal.style.display = 'none';
                magicPrompt.value = '';
            } catch (err) {
                showAiError('Chyba při analýze: ' + err.message);
            } finally {
                setLoading(false);
            }
        });
    }

    function setLoading(isLoading) {
        if (isLoading) {
            btnText.style.display = 'none';
            loader.style.display = 'inline-block';
            analyzeBtn.disabled = true;
        } else {
            btnText.style.display = 'inline';
            loader.style.display = 'none';
            analyzeBtn.disabled = false;
        }
    }

    function showAiError(msg) {
        aiError.textContent = msg;
        aiError.style.display = 'block';
    }

    function hideAiError() {
        aiError.style.display = 'none';
    }

    async function callGeminiApi(text, key) {
        // Use gemini-2.5-flash-lite as requested (valid since July 2025)
        const modelName = 'gemini-2.5-flash-lite';
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${key}`;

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

        try {
            let rawText = data.candidates[0].content.parts[0].text;
            rawText = rawText.replace(/```json/g, '').replace(/```/g, '').trim();
            return JSON.parse(rawText);
        } catch (e) {
            throw new Error('Failed to parse AI response.');
        }
    }

    function fillForm(data) {
        const trigger = (el) => {
            el.dispatchEvent(new Event('input'));
            el.dispatchEvent(new Event('change'));
        };

        if (data.account_number) {
            const parts = data.account_number.split('-');
            if (parts.length === 2) {
                document.getElementById('accPrefix').value = parts[0];
                document.getElementById('accNumber').value = parts[1];
            } else {
                document.getElementById('accNumber').value = data.account_number;
            }
        }

        if (data.bank_code) document.getElementById('bankCode').value = data.bank_code;
        if (data.amount) document.getElementById('amount').value = data.amount;

        // Normalize currency if needed (e.g. Kč -> CZK)
        if (data.currency === 'Kč') data.currency = 'CZK';

        if (data.currency) {
            const currencySelect = document.getElementById('currency');
            if (currencySelect.querySelector(`option[value="${data.currency}"]`)) {
                currencySelect.value = data.currency;
            }
        }

        if (data.vs) document.getElementById('vs').value = data.vs;
        if (data.ss) document.getElementById('ss').value = data.ss;
        if (data.ks) document.getElementById('ks').value = data.ks;
        if (data.message) document.getElementById('message').value = data.message;
        if (data.due_date) document.getElementById('dueDate').value = data.due_date;

        const shouldShowAdvanced =
            (data.currency && data.currency !== 'CZK') ||
            (data.ss && data.ss.length > 0) ||
            (data.ks && data.ks.length > 0) ||
            (data.due_date && data.due_date.length > 0);

        if (shouldShowAdvanced) {
            console.log('Opening Advanced Settings. Reasons:');
            if (data.currency && data.currency !== 'CZK') console.log(`- Currency is ${data.currency} (not CZK)`);
            if (data.ss && data.ss.length > 0) console.log(`- SS is set: ${data.ss}`);
            if (data.ks && data.ks.length > 0) console.log(`- KS is set: ${data.ks}`);
            if (data.due_date && data.due_date.length > 0) console.log(`- Due Date is set: ${data.due_date}`);

            const advancedSettings = document.getElementById('advancedSettings');
            const advancedToggle = document.getElementById('advancedToggle');
            if (advancedSettings.style.display === 'none') {
                advancedSettings.style.display = 'block';
                advancedToggle.classList.add('active');
            }
        }

        ['accNumber', 'amount', 'currency'].forEach(id => trigger(document.getElementById(id)));

        // Manual updates if trigger didn't catch everything (specifically for buttons)
        updateButtonStates();

        // Focus amount field for convenience
        setTimeout(() => {
            document.getElementById('amount').focus();
        }, 100);

        document.getElementById('generateBtn').click();
    }
});
