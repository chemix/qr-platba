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

    // IBAN Calculation Logic
    // Czech Republic Country Code: CZ (1235)
    // Formula: https://en.wikipedia.org/wiki/International_Bank_Account_Number

    function calculateCzechIBAN(prefix, number, bankCode) {
        // Pad with zeros
        const p = prefix.padStart(6, '0');
        const n = number.padStart(10, '0');
        const b = bankCode.padStart(4, '0');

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

        // Clear previous QR
        qrContainer.innerHTML = '';
        qrContainer.style.display = 'flex'; // Ensure flex centering
        qrPlaceholder.style.display = 'none';
        resultActions.style.display = 'block';

        // Custom styling for the container to match "placeholder" size if needed
        // but qrcodejs just appends.

        // Generate QR
        // QRCode(element, options) or new QRCode(element, text)
        // Using options for better control
        try {
            new QRCode(qrContainer, {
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
    });

    resetBtn.addEventListener('click', () => {
        form.reset();
        qrContainer.innerHTML = '';
        qrContainer.style.display = 'none';
        qrPlaceholder.style.display = 'flex';
        resultActions.style.display = 'none';
        spaydOutput.textContent = '';
        hideError();
        updateIBANPreview();
    });


    // Clipboard Parsing Logic
    function handlePaste(e) {
        const clipboardData = (e.clipboardData || window.clipboardData).getData('text');
        if (!clipboardData) return;

        // Regex for various formats:
        // 1. Prefix-Number/Bank (e.g. 107-3309200207/0100)
        // 2. Number/Bank (e.g. 3309200207/5500)
        // 3. Just Number/Bank with spaces? (Let's stick to standard separators first)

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
                document.getElementById('accPrefix').value = ''; // Clear prefix if not present? Or keep? Usually clear or leave as is. Let's clear to match exact input.
                document.getElementById('accNumber').value = basicMatch[1];
                document.getElementById('bankCode').value = basicMatch[2];
                match = true;
            }
        }

        if (match) {
            // Optional: visual feedback or focus next field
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

    // Amount Formatting Hint
    const amountInput = document.getElementById('amount');
    const amountHint = document.getElementById('amountHint');

    amountInput.addEventListener('input', () => {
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
});
