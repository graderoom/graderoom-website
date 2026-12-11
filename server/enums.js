module.exports.SyncStatus = {
    COMPLETE: "complete",
    ALREADY_DONE: "already done",
    NO_DATA: "no data",
    LOGIN_FAILED: "login failed",
    FAILED: "failed",
    UPDATING: "updating",
    HISTORY: "history",
    ACCOUNT_INACTIVE: "account-inactive",
    LIMIT: "limit",
    NOT_SYNCING: "",
}

module.exports.Schools = {
    BELL: "bellarmine",
    BISV: "basis",
    NDSJ: "ndsj",
}

module.exports.PrettySchools = {
    bellarmine: "Bellarmine College Preparatory",
    BELL: "Bellarmine College Preparatory",
    BCP: "Bellarmine College Preparatory",
    basis: "BASIS Independent Silicon Valley",
    BISV: "BASIS Independent Silicon Valley",
    ndsj: "Notre Dame High School",
    NDSJ: "Notre Dame High School",
}

module.exports.SchoolAbbr = {
    bellarmine: "BCP",
    BELL: "BCP",
    BCP: "BCP",
    "Bellarmine College Preparatory": "BCP",
    basis: "BISV",
    BISV: "BISV",
    "BASIS Independent Silicon Valley": "BISV",
    ndsj: "NDSJ",
    NDSJ: "NDSJ",
    "Notre Dame High School": "NDSJ",
}

const _noGpaLetters = ["NC", "CR", "P", "W", false];
const _noGpaLetterStrings = _noGpaLetters.filter(l => typeof l === "string");
const _themeNames = {
    dark: ["dark", "oled-dark", "tokyo-night", "midnight-blue", "forest", "terminal", "nord", "dracula", "monokai", "gruvbox", "cyberpunk", "evergreen"],
    light: ["light", "rose", "solarized-light", "catppuccin-latte", "sunset", "one-light", "github-light", "ayu-light", "candy-cane"],
    plus: ["midnight-blue", "forest", "rose", "solarized-light", "terminal"],
    premium: ["nord", "dracula", "monokai", "gruvbox", "cyberpunk", "catppuccin-latte", "sunset", "one-light", "github-light", "ayu-light", "evergreen", "candy-cane"]
};
// Free for everyone until promoUntil, Premium after. premium and paid are getters so every check follows the date
const _promoThemes = ["evergreen", "candy-cane"];
const _promoBackgrounds = ["christmas", "winter"];
// Marked "(new)" in the pickers while the promo runs
const _newThemes = ["tokyo-night", "evergreen", "candy-cane"];
const _promoUntil = new Date(2027, 0, 9).getTime();
const _promoOn = () => Date.now() < _promoUntil;
// The desktop picker draws each theme from its own file, so the tiles always match the real colors
const _themeSwatches = Object.fromEntries([..._themeNames.dark, ..._themeNames.light].map(theme => {
    const css = require("fs").readFileSync(require("path").join(__dirname, "../public/css/themes", theme, "index.css"), "utf8");
    const color = name => css.match(new RegExp(`--clr-${name}:\\s*([^;]+);`))?.[1].trim();
    return [theme, {bg: color("bg"), surface: color("surface"), accent: color("btn")}];
}));
const _themeCss = Object.fromEntries([..._themeNames.dark, ..._themeNames.light].map(theme => [theme, `/public/css/themes/${theme}/index.css`]));
const _themeLabels = {
    "light": "Graderoom Light",
    "dark": "Graderoom Dark",
    "oled-dark": "OLED Dark",
    "midnight-blue": "Midnight Blue",
    "forest": "Forest",
    "rose": "Rose",
    "solarized-light": "Solarized Light",
    "terminal": "Terminal",
    "nord": "Nord",
    "dracula": "Dracula",
    "monokai": "Monokai",
    "gruvbox": "Gruvbox",
    "cyberpunk": "Cyberpunk",
    "catppuccin-latte": "Catppuccin Latte",
    "sunset": "Sunset",
    "one-light": "One Light",
    "github-light": "GitHub Light",
    "ayu-light": "Ayu Light",
    "tokyo-night": "Tokyo Night",
    "evergreen": "Evergreen",
    "candy-cane": "Candy Cane"
};
const _backgroundNames = {
    free: ["default", "winter-logo"],
    plus: ["aurora", "blueprint"],
    premium: ["nebula", "hologlass", "christmas", "winter"]
};
const _backgroundLabels = {
    "default": "Default Background",
    "winter-logo": "Logo Gradient",
    "aurora": "Aurora",
    "blueprint": "Blueprint",
    "nebula": "Nebula",
    "hologlass": "Hologlass",
    "christmas": "Christmas",
    "winter": "Winter"
};

module.exports.Constants = {
    classTypes: ["non-academic", "none", "ap", "honors"],
    uc_csuClassTypes: ["not_uc", "uc", "uc_ap", "uc_hon"],
    donoPlatforms: ["paypal", "venmo", "zelle", "cash", "gift"],
    noGpaLetters: _noGpaLetters,
    themes: {
        names: {
            dark: _themeNames.dark,
            light: _themeNames.light,
            plus: _themeNames.plus,
            get premium() {
                return _promoOn() ? _themeNames.premium.filter(t => !_promoThemes.includes(t)) : _themeNames.premium;
            },
            get paid() {
                return [..._themeNames.plus, ...this.premium];
            },
            get promo() {
                return _promoOn() ? _promoThemes : [];
            },
            get fresh() {
                return _promoOn() ? _newThemes : [];
            },
            promoUntil: _promoUntil,
            fixed: [..._themeNames.dark, ..._themeNames.light],
            modes: ["light", "dark", "auto", "system"],
            all: ["auto", "system", ..._themeNames.dark, ..._themeNames.light]
        },
        css: _themeCss,
        swatches: _themeSwatches,
        labels: _themeLabels,
        backgrounds: {
            names: {
                free: _backgroundNames.free,
                plus: _backgroundNames.plus,
                get premium() {
                    return _promoOn() ? _backgroundNames.premium.filter(b => !_promoBackgrounds.includes(b)) : _backgroundNames.premium;
                },
                get paid() {
                    return [..._backgroundNames.plus, ...this.premium];
                },
                get promo() {
                    return _promoOn() ? _promoBackgrounds : [];
                },
                get fresh() {
                    return _promoOn() ? _promoBackgrounds : [];
                },
                seasonal: _promoBackgrounds,
                all: [..._backgroundNames.free, ..._backgroundNames.plus, ..._backgroundNames.premium]
            },
            labels: _backgroundLabels
        }
    },
    validLetterGradeRegex: new RegExp(`^(?:${_noGpaLetterStrings.join("|")}|F|[A-D][+\-]?)$`)
}

module.exports.ColorPresets = {
    pale: "pale",
    pastel: "pastel",
    clear: "clear",
    bright: "bright",
    dull: "dull",
    custom: "custom"
}

Object.freeze(module.exports.SyncStatus);
Object.freeze(module.exports.Schools);
Object.freeze(module.exports.SchoolAbbr);
Object.freeze(module.exports.PrettySchools);
Object.freeze(module.exports.Constants);
Object.freeze(module.exports.ColorPresets);
