export interface ThemeVars {
    primary: string;
    secondary: string;
    background: string;
    surface: string;
    box: string;
    playbackBackground: string;
    sliderTrack: string;
    text: string;
    font: string;
    navText: string;
}

const brand = {
    primary: '#6799fa',
    secondary: 'rgb(28, 36, 74)',
    navText: '#c6cbdc',
};

const glassBlur = 'blur(36px)';
const glassCoverage = '94%';

export const uiTokens = {
    fontSize: { compact: 12, mobile: 14, body: 15, control: 16, heading: 20 },
    space: { xxs: 2, xs: 4, sm: 8, md: 10, lg: 16, xl: 20 },
    radius: { sm: 5, md: 10 },
    button: {
        text: '#fff',
        hover: '#5a8be0',
        shadow: '0 4px 6px rgb(103 153 250 / 30%)',
        hoverShadow: '0 6px 10px rgb(103 153 250 / 60%)',
        hoverTransform: 'translateY(-3px)',
        transition: 'background-color 0.3s ease, box-shadow 0.3s ease, transform 0.3s ease',
        navTransition: 'color 0.2s linear',
        disabledOpacity: 0.45,
        focus: '2px solid currentColor',
    },
    update: { background: '#e74c3c', text: '#111827' },
    glass: {
        background: 'var(--cv-glass-panel, var(--cv-surface))',
        boxShadow: '0 4px 30px rgb(0 0 0 / 10%)',
        backdropFilter: glassBlur,
        WebkitBackdropFilter: glassBlur,
    },
    checkbox: {
        width: 32,
        height: 18,
        thumb: 14,
        thumbColor: '#fff',
        thumbShadow: '0 1px 3px rgb(0 0 0 / 20%)',
        animation: '0.2s ease-in-out',
    },
};

export const lightTheme: ThemeVars = {
    ...brand,
    background: '#e9edf5',
    surface: '#f3f6fc',
    box: '#fff',
    playbackBackground: '#dae4f5',
    sliderTrack: '#70829f',
    text: '#1c244a',
    font: "'Default', Arial, sans-serif",
};

export const darkTheme: ThemeVars = {
    ...brand,
    background: '#0c0f17',
    surface: '#242b39',
    box: '#151923',
    playbackBackground: '#26334c',
    sliderTrack: '#7185a6',
    text: '#ddd',
    font: "'Default', Arial, sans-serif",
};

const FONT_STORAGE_KEY = 'cvval_font_preference';
const THEME_STORAGE_KEY = 'cvval_theme_preference';

/**
 * 저장된 설정 또는 시스템 설정에 따른 테마 모드를 반환합니다.
 */
export const getSystemTheme = (): 'light' | 'dark' => {
    if (typeof window !== 'undefined') {
        const savedTheme = localStorage.getItem(THEME_STORAGE_KEY);
        if (savedTheme === 'light' || savedTheme === 'dark') return savedTheme;
    }
    if (typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
        return 'dark';
    }
    return 'light';
};

/**
 * 애플리케이션 전역에서 참조할 가변 변수 객체입니다.
 * Object.assign을 통해 참조 주소를 유지하며 값을 변경합니다.
 */
const initialMode = getSystemTheme();
export const vars: ThemeVars = { ...(initialMode === 'dark' ? darkTheme : lightTheme) };

// 초기화 시 로컬 스토리지에서 저장된 글꼴 로드
if (typeof window !== 'undefined') {
    const savedFont = localStorage.getItem(FONT_STORAGE_KEY);
    if (savedFont) vars.font = savedFont;
}

/**
 * 테마 모드를 변경하는 함수입니다.
 */
export const setThemeMode = (mode: 'light' | 'dark') => {
    const target = mode === 'light' ? lightTheme : darkTheme;
    Object.assign(vars, target);

    if (typeof window !== 'undefined') {
        const savedFont = localStorage.getItem(FONT_STORAGE_KEY);
        if (savedFont) vars.font = savedFont;
        localStorage.setItem(THEME_STORAGE_KEY, mode);
        applyDocumentTheme();
    }
};

export const setGlobalFont = (font: string) => {
    vars.font = font;
    localStorage.setItem(FONT_STORAGE_KEY, font);
    applyDocumentTheme();
};

function applyDocumentTheme() {
    const root = document.documentElement.style;
    root.setProperty('--cv-primary', vars.primary);
    root.setProperty('--cv-secondary', vars.secondary);
    root.setProperty('--cv-background', vars.background);
    root.setProperty('--cv-text', vars.text);
    root.setProperty('--cv-surface', vars.surface);
    root.setProperty('--cv-button-surface', vars.playbackBackground);
    root.setProperty('--cv-font', vars.font);
}

export function installDocumentStyles() {
    applyDocumentTheme();
    const style = document.createElement('style');
    style.textContent = documentStyles;
    document.head.append(style);
}

export default vars;

const { checkbox } = uiTokens;

const videoSettingsToggle = '.video-module-settings .ui-brick-toggle-trigger';
const appButton = `button:not(:where(.panel-layout-icon-button, ${videoSettingsToggle}))`;

const documentStyles = `
@font-face {
  font-family: "Giants";
  src: url("https://fastly.jsdelivr.net/gh/projectnoonnu/noonfonts_2307-1@1.1/Giants-Regular.woff2")
    format("woff2");
  font-weight: 500;
  font-style: normal;
}

@font-face {
  font-family: "Giants_Bold";
  src: url("https://fastly.jsdelivr.net/gh/projectnoonnu/noonfonts_2307-1@1.1/Giants-Bold.woff2")
    format("woff2");
  font-weight: 500;
  font-style: normal;
}

input[type="color"] {
  width: 25px;
}

body {
  width: 100%;
  height: 100%;
  background-color: var(--cv-background);
  color: var(--cv-text);
  justify-content: center;
  align-items: center;
  margin: 0;
  text-align: center;
  line-height: 180%;
  display: flex;
  flex-direction: column;
  min-height: 100vh;
  word-break: keep-all;
}

:root {
  color: var(--cv-text);
  background-color: var(--cv-background);
  font-family: var(--cv-font);
}

ul {
  list-style-type: circle;
  list-style-position: inside;
  margin: 0;
  padding: 0;
}

ol {
  list-style-position: inside;
  padding-inline-start: 0px;
}

hr {
  width: 100%;
  border-top: 1px dashed #ccc;
  margin: 5px 0;
}

ol li,
ul li {
  margin: 20px auto;
}

a,
a:visited {
  text-decoration: none;
  color: inherit;
}

h1 {
  font-size: ${uiTokens.fontSize.heading}px;
}

${appButton},
#download-link {
  --cv-button-radius: 999px;
  --cv-button-tone: var(--cv-button-surface);
  --cv-button-fill: var(--cv-button-tone);
  display: inline-block;
  font: inherit;
  font-size: ${uiTokens.fontSize.body}px;
  background: var(--cv-button-fill);
  color: var(--cv-text);
  border: 0;
  border-radius: var(--cv-button-radius);
  padding: 5px 10px;
  margin: 0;
  line-height: normal;
  user-select: none;
  cursor: pointer;
}

${appButton}:not(:disabled):not([data-no-hover]):hover,
#download-link:hover {
  --cv-button-tone: var(--cv-surface);
}

${appButton}:is([aria-pressed="true"], [aria-selected="true"], [aria-expanded="true"]) {
  --cv-button-tone: var(--cv-surface);
  box-shadow: inset 0 -2px color-mix(in srgb, currentColor 35%, transparent);
}

@supports ((backdrop-filter: ${glassBlur}) or (-webkit-backdrop-filter: ${glassBlur})) and (background: color-mix(in srgb, white, transparent)) {
  :root {
    --cv-glass-panel: color-mix(in srgb, var(--cv-surface) ${glassCoverage}, transparent);
  }
  ${appButton},
  #download-link {
    --cv-button-fill: color-mix(in srgb, var(--cv-button-tone) ${glassCoverage}, transparent);
    -webkit-backdrop-filter: ${glassBlur};
    backdrop-filter: ${glassBlur};
  }
}

${appButton}:disabled {
  opacity: ${uiTokens.button.disabledOpacity};
  cursor: not-allowed;
}

${videoSettingsToggle} {
  appearance: none;
  background: transparent;
  border: 0;
}

${appButton}:focus-visible,
${videoSettingsToggle}:focus-visible,
#download-link:focus-visible {
  outline: ${uiTokens.button.focus};
  outline-offset: -${uiTokens.space.xxs}px;
}

select {
  padding: 6px 12px;
}

details > div {
  padding-bottom: 10px;
}

summary h1 {
  display: inline-block;
  font-size: ${uiTokens.fontSize.heading}px;
}

table {
  width: 100%;
  margin: 0;
  table-layout: fixed;
  border-collapse: collapse;
}

th,
td {
  border: 1px solid var(--cv-surface);
  padding: ${uiTokens.space.sm}px;
  overflow-x: auto;
}

#boxes > .container {
  padding: 0;
}

.container {
  width: calc(100% - 60px);
  text-align: center;
  position: relative;
  padding: 10px 15px;
  margin: 0 auto;
  overflow: hidden;
}

.slider > .container {
  padding: 10px 15px;
}

canvas {
  display: block;
}

#wrapper {
  width: 100%;
  height: 100%;
  background-color: var(--cv-background);
  color: var(--cv-text);
  align-items: center;
  margin: 0;
  text-align: center;
  line-height: 180%;
  display: flex;
  flex-direction: column;
  min-height: 100vh;
  word-break: keep-all;
}

#boxes {
  display: flex;
  gap: ${uiTokens.space.xl}px;
  flex-direction: column;
  flex: 1;
  width: 100%;
  padding: 20px 0;
}

#status-section {
  margin-top: ${uiTokens.space.xl}px;
}

#progress-bar-container {
  background-color: var(--cv-secondary);
  border-radius: ${uiTokens.radius.sm}px;
  height: 10px;
  margin: ${uiTokens.space.md}px;
}

#progress-bar {
  background-color: var(--cv-primary);
  height: 100%;
  width: 0;
  border-radius: ${uiTokens.radius.sm}px;
  transition: width 0.3s ease;
}

#download-section {
  margin-top: ${uiTokens.space.xl}px;
}

#download-link {
  padding: 10px 20px;
}

.viewer-container {
  display: flex;
  flex-direction: column;
  align-items: center;
  margin-top: ${uiTokens.space.xl}px;
}

#frameInfo {
  margin-top: ${uiTokens.space.md}px;
  font-size: 1.2em;
}

.divide {
  display: flex;
  flex-wrap: nowrap;
  gap: ${uiTokens.space.md}px;
  overflow-x: auto;
  align-items: center;
  justify-content: space-between;
}

.flex-view {
  display: flex;
  flex-direction: column;
  gap: ${uiTokens.space.md}px;
}

nav h1, .nav h1 { font-weight: normal; font-size: ${uiTokens.fontSize.body}px; margin: 0; }
nav a, .nav a { transition: ${uiTokens.button.navTransition}; }
nav a:hover, .nav a:hover { color: var(--cv-primary); }
.hide-scrollbar::-webkit-scrollbar { display: none; }
#root { height: 100%; width: 100%; background: var(--cv-background); }

.ui-brick-toggle-checkbox {
  appearance: none;
  -webkit-appearance: none;
  cursor: pointer;
  width: ${checkbox.width}px;
  height: ${checkbox.height}px;
  background-color: var(--cv-background);
  border-radius: ${checkbox.height / 2}px;
  position: relative;
  transition: background-color ${checkbox.animation};
  margin: 0;
  border: 1px solid var(--cv-surface);
  box-sizing: border-box;
  flex-shrink: 0;
}
.ui-brick-toggle-checkbox::after {
  content: '';
  position: absolute;
  top: 1px;
  left: 1px;
  width: ${checkbox.thumb}px;
  height: ${checkbox.thumb}px;
  background-color: ${checkbox.thumbColor};
  border-radius: 50%;
  transition: transform ${checkbox.animation};
  box-shadow: ${checkbox.thumbShadow};
}
.ui-brick-toggle-checkbox:checked {
  background-color: var(--cv-primary);
  border-color: var(--cv-primary);
}
.ui-brick-toggle-checkbox:checked::after { transform: translateX(${checkbox.thumb}px); }
.ui-brick-toggle-checkbox:focus-visible {
  outline: ${uiTokens.button.focus};
  outline-offset: ${uiTokens.space.xxs}px;
}
`;
