// Version (package.json) and build number (the CI run; 0 on the developer's machine), put in by vite.config.ts.
declare const __APP_VERSION__: string;
declare const __APP_BUILD__: number;

export const APP_VERSION: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.0.0';
export const APP_BUILD: number = typeof __APP_BUILD__ === 'number' ? __APP_BUILD__ : 0;

/** 5 taps on the version line open the debug menu: the dev server and test builds only (VITE_DEBUG_MENU=1). */
export const DEBUG_MENU: boolean = import.meta.env.DEV || import.meta.env.VITE_DEBUG_MENU === '1';
