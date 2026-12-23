import { create } from "zustand";
import { immer } from "zustand/middleware/immer";
import {
  listProjects,
  listRecentSessions,
  listSessionsPaginated,
  searchRecentSessions as searchRecentSessionsCmd,
  searchSessions as searchSessionsCmd,
} from "../bridge/commands";
import { Project, SessionInfo } from "../types";

export interface DomainState {
  projects: Project[];
  recentSessions: SessionInfo[];
  sessionsByCwd: Record<string, SessionInfo[]>;
  sessionTotalCounts: Record<string, number>;
  recentSessionsLoading: boolean;
  loadProjects(): Promise<void>;
  loadRecentSessions(limit: number): Promise<void>;
  loadSessions(cwd: string): Promise<void>;
  loadMoreSessions(cwd: string): Promise<void>;
  searchSessions(cwd: string, query: string): Promise<SessionInfo[]>;
  searchRecentSessions(query: string, limit: number): Promise<SessionInfo[]>;
}

export const useDomainStore = create<DomainState>()(
  immer((set) => ({
    projects: [],
    recentSessions: [],
    sessionsByCwd: {},
    sessionTotalCounts: {},
    recentSessionsLoading: false,

    loadProjects: async () => {
      const projects = await listProjects();
      set((s) => {
        s.projects = projects;
      });
    },

    loadRecentSessions: async (limit: number) => {
      set((s) => {
        s.recentSessionsLoading = true;
      });
      try {
        const sessions = await listRecentSessions(limit);
        set((s) => {
          s.recentSessions = sessions;
        });
      } finally {
        set((s) => {
          s.recentSessionsLoading = false;
        });
      }
    },

    loadSessions: async (cwd: string) => {
      const { sessions, total_count } = await listSessionsPaginated(cwd, 10, 0);
      set((s) => {
        s.sessionsByCwd[cwd] = sessions;
        s.sessionTotalCounts[cwd] = total_count;
      });
    },

    loadMoreSessions: async (cwd: string) => {
      const offset = useDomainStore.getState().sessionsByCwd[cwd]?.length ?? 0;
      const { sessions } = await listSessionsPaginated(cwd, 10, offset);
      set((s) => {
        s.sessionsByCwd[cwd].push(...sessions);
      });
    },

    // Transient: results are returned to the caller, not cached in the store.
    searchSessions: (cwd: string, query: string) => searchSessionsCmd(cwd, query),

    searchRecentSessions: (query: string, limit: number) => searchRecentSessionsCmd(query, limit),
  })),
);

// Cwd of the most recently updated project, or undefined if none.
export function mostRecentProjectCwd(): string | undefined {
  const projects = useDomainStore.getState().projects;
  if (projects.length === 0) return undefined;
  return projects.reduce((a, b) =>
    a.last_updated_unix > b.last_updated_unix ? a : b
  ).cwd;
}
