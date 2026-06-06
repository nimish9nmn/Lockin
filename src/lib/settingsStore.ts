import { writable } from 'svelte/store';

export type ThemePreset = 'default' | 'single' | 'custom' | 'white';
export type ThemeColor = 'blue' | 'red' | 'green' | 'yellow' | 'purple' | 'orange' | 'cyan' | 'pink' | 'white';

export interface ThemeConfig {
    preset: ThemePreset;
    singleColor: ThemeColor;
    lockinModeColor: ThemeColor;
    customMapping: {
        primaryUI: ThemeColor;
        rangeTotal: ThemeColor;
        appsUsed: ThemeColor;
        tasksLeft: ThemeColor;
        productive: ThemeColor;
    };
}

export interface Settings {
    interval: number;
    lockinMessage: string;
    lockinAudio: string;
    backupLocation: string;
    /** Whether the user has lock-in mode toggled on. Persisted so it
     *  survives a webview destroy/recreate (close-to-tray). */
    lockinMode: boolean;
    theme: ThemeConfig;
    cpuUsage: 'default' | 'medium' | 'low';
    clockFormat: '12h' | '24h';
    startWithOS: boolean;
    startMinimized: boolean;
}

const defaultSettings: Settings = {
    interval: 20,
    lockinMessage: 'LOCK IN.',
    lockinAudio: '',
    backupLocation: '',
    lockinMode: false,
    theme: {
        preset: 'default',
        singleColor: 'blue',
        lockinModeColor: 'red',
        customMapping: {
            primaryUI: 'blue',
            rangeTotal: 'cyan',
            appsUsed: 'pink',
            tasksLeft: 'green',
            productive: 'yellow'
        }
    },
    cpuUsage: 'default',
    clockFormat: '12h',
    startWithOS: false,
    startMinimized: false
};

const STORAGE_KEY = 'lockin_settings';
const PERSIST_DEBOUNCE_MS = 300;

function clampInterval(n: number): number {
    if (!Number.isFinite(n)) return defaultSettings.interval;
    return Math.max(5, Math.min(300, Math.round(n)));
}

function sanitize(parsed: Partial<Settings>): Settings {
    return {
        ...defaultSettings,
        ...parsed,
        interval: clampInterval(parsed.interval ?? defaultSettings.interval),
        lockinMode: parsed.lockinMode === true,
        theme: {
            ...defaultSettings.theme,
            ...(parsed.theme || {}),
            customMapping: {
                ...defaultSettings.theme.customMapping,
                ...(parsed.theme?.customMapping || {})
            }
        },
        cpuUsage: (parsed.cpuUsage === 'default' || parsed.cpuUsage === 'medium' || parsed.cpuUsage === 'low') ? parsed.cpuUsage : 'default',
        clockFormat: (parsed.clockFormat === '12h' || parsed.clockFormat === '24h') ? parsed.clockFormat : '12h',
        startWithOS: parsed.startWithOS === true,
        startMinimized: parsed.startMinimized === true
    };
}

function createSettingsStore() {
    const { subscribe, set, update } = writable<Settings>(defaultSettings);
    let isInitialized = false;
    let writeTimer: ReturnType<typeof setTimeout> | null = null;
    let pendingValue: Settings | null = null;

    const flush = () => {
        writeTimer = null;
        if (pendingValue && typeof localStorage !== 'undefined') {
            try {
                localStorage.setItem(STORAGE_KEY, JSON.stringify(pendingValue));
            } catch (e) {
                console.error("Failed to persist settings:", e);
            }
            pendingValue = null;
        }
    };

    subscribe((val) => {
        if (!isInitialized || typeof localStorage === 'undefined') return;
        pendingValue = val;
        if (writeTimer !== null) clearTimeout(writeTimer);
        writeTimer = setTimeout(flush, PERSIST_DEBOUNCE_MS);
    });

    return {
        subscribe,
        set,
        update,
        init: () => {
            if (typeof localStorage !== 'undefined') {
                const saved = localStorage.getItem(STORAGE_KEY);
                if (saved) {
                    try {
                        const parsed = JSON.parse(saved) as Partial<Settings>;
                        set(sanitize(parsed));
                    } catch (e) {
                        console.error("Failed to parse settings", e);
                    }
                }
            }
            isInitialized = true;
        },
        flush: () => {
            if (writeTimer !== null) {
                clearTimeout(writeTimer);
                flush();
            }
        }
    };
}

export const settings = createSettingsStore();
