/**
 * Live current-session state shared between the layout (writer) and any
 * page that wants to display "you're on X for Y minutes now" (reader).
 *
 * - `start`: epoch ms when the user switched to the current app
 * - `appName`: original (un-renamed) app name as reported by the OS
 * - `appNameAt` mirrors `appName` but is also written so $derived in
 *   consumers re-fires when the displayed name would change due to renames.
 *
 * The store never writes to the DB — it is pure UI state driven by the
 * `window-switch` event from the Rust tracker.
 */
class LiveSessionStore {
    start = $state<number>(0);
    appName = $state<string>('');

    /** ms tick updated by a 1s setInterval in the layout. */
    now = $state<number>(Date.now());

    /** Seconds elapsed on the current session (0 if no session). */
    elapsed = $derived(this.start > 0 ? Math.max(0, Math.floor((this.now - this.start) / 1000)) : 0);

    /** Returns true once a session has been recorded. */
    get hasSession(): boolean { return this.start > 0 && this.appName.length > 0; }
}

export const liveSession = new LiveSessionStore();
