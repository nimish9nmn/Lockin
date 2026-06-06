// Reactive store for "Special Apps" (app-split rules).
//
// A SplitRule says: "when the tracker reports (source_app, title
// contains match_tag), bucket that time under virtual_app instead
// of source_app". The Rust tracker re-queries the rules table every
// second, so newly-added rules take effect on the very next
// foreground-window poll. The frontend store mirrors the DB so the
// Settings UI can list/manage them without a second round-trip.

import { invoke } from "@tauri-apps/api/core";

export type SplitRule = {
  id: number;
  source_app: string;
  match_tag: string;
  virtual_app: string;
  target_seconds: number;
  created_at: string | null;
};

class SplitsStore {
  rules: SplitRule[] = $state([]);

  async load() {
    try {
      this.rules = await invoke<SplitRule[]>("get_split_rules");
    } catch (e) {
      console.error("splitsStore.load failed:", e);
      this.rules = [];
    }
  }

  async add(input: {
    source_app: string;
    match_tag: string;
    virtual_app: string;
    target_seconds?: number;
  }) {
    const id = await invoke<number>("add_split_rule", {
      sourceApp: input.source_app,
      matchTag: input.match_tag,
      virtualApp: input.virtual_app,
      targetSeconds: input.target_seconds ?? 0,
    });
    await this.load();
    return id;
  }

  async remove(id: number) {
    await invoke("delete_split_rule", { id });
    await this.load();
  }
}

export const splits = new SplitsStore();
