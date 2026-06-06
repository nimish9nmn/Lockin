import { getAllRenames, renameApp, resetAppName } from "./db";

class RenamesStore {
  map = $state<Record<string, string>>({});

  async load() {
    try {
      const all = await getAllRenames();
      const next: Record<string, string> = {};
      for (const r of all) next[r.app_name] = r.display_name;
      this.map = next;
    } catch (e) {
      console.error("RenamesStore: load failed:", e);
    }
  }

  displayName(appName: string): string {
    return this.map[appName] || appName;
  }

  isRenamed(appName: string): boolean {
    return !!this.map[appName];
  }

  async set(original: string, displayName: string) {
    const trimmed = displayName.trim();
    if (!trimmed || trimmed === original) {
      await this.reset(original);
      return;
    }
    this.map = { ...this.map, [original]: trimmed };
    await renameApp(original, trimmed);
  }

  async reset(original: string) {
    if (!this.map[original]) return;
    const next = { ...this.map };
    delete next[original];
    this.map = next;
    await resetAppName(original);
  }
}

export const renames = new RenamesStore();
