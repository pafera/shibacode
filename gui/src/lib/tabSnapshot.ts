// Live text-thumbnail registry keyed by tab id; panes (terminal or conversation)
// register a snapshot fn on mount and delete it on unmount, read by the Overview.
// A plain Map, not a store: values are imperative closures over live component
// state, not serializable data.
export const tabSnapshotRegistry = new Map<string, () => string[]>();
