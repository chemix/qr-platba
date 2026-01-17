# Generátor QR Platby (SPAYD)

webová aplikace pro generování českých QR plateb (formát SPAYD). Aplikace běží kompletně v prohlížeči (client-side) a nabízí i pokročilé AI funkce pro automatické vyplňování údajů.

## 🚀 Funkce

*   **Generování QR kódu**: Okamžitý náhled QR kódu pro bankovní aplikace.
*   **Validace a Formátování**:
    *   Automatický výpočet IBAN z čísla účtu.
    *   Formátování částky s nápovědou (např. `10 000 Kč`).
    *   Validace povinných polí.
*   **Chytré Vkládání (Clipboard)**:
    *   Podpora vložení čísla účtu v různých formátech (např. `123456-0001234567/0100`).
    *   Automatické rozdělení na předčíslí, číslo účtu a kód banky.
*   **AI Asistent (Kouzelná Hůlka)**:
    *   Možnost vložit nestrukturovaný text (faktura, e-mail, zpráva).
    *   Využití **Google Gemini API** pro extrakci platebních údajů.
    *   Automatické vyplnění formuláře nalezenými daty.
*   **Uživatelské Rozhraní**:
    *   Čistý a responsivní design.
    *   "Pokročilá nastavení" pro méně časté položky (Měna, KS, SS, Datum splatnosti).
    *   Možnost stažení QR kódu jako obrázku.

## 🛠 Použité Technologie

*   **HTML5 / CSS3 / Vanilla JavaScript**: Žádné build tools, čistý kód.
*   **[davidshimjs/qrcodejs](https://github.com/davidshimjs/qrcodejs)**: Knihovna pro generování QR kódů přímo v prohlížeči (`qrcode.min.js`).

## 🤖 AI Integrace (Gemini API)

Aplikace používá model **Google Gemini 2.5 Flash-Lite** pro zpracování přirozeného jazyka.

### Jak to funguje:
1.  Uživatel klikne na ikonu "Kouzelné hůlky".
2.  Vloží text (např. "Zaplať 500 Kč na účet 123/0100 za oběd").
3.  Uživatel zadá svůj **API Klíč** (ukládá se pouze lokálně do `localStorage` prohlížeče).
4.  Aplikace odešle prompt na endpoint:
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent`
5.  Odpověď (JSON) je zpracována a formulář se automaticky vyplní.

## 📦 Instalace a Spuštění

Jelikož jde o statickou webovou stránku, není potřeba žádný server.

1.  Stáhněte si zdrojové kódy.
2.  Otevřete soubor `index.html` v libovolném moderním webovém prohlížeči.
3.  Hotovo!

## 📄 Struktura Projektu

*   `index.html`: Hlavní struktura stránky a formuláře.
*   `style.css`: Styly pro layout, modální okna a animace.
*   `script.js`: Aplikační logika (IBAN, SPAYD, AI volání, UI interakce).
*   `qrcode.min.js`: Externí závislost pro renderování QR kódu.
