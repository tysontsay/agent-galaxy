export type ToolUse = { tool: string; arg: string }

/** One file's edits so far: lines added and removed, summed over every edit. */
export type FileEdit = { path: string; add: number; del: number }

export type AgentStat = {
  prompt?: string
  calls: number
  lastTool?: string
  lastArg?: string
  startedAt: number
  recent: ToolUse[]
  /** Files edited, most recent first (tracked for the main agent). */
  files?: FileEdit[]
  /** One plain sentence on what the agent is working on now, written by a small model. */
  summary?: string
  /** The activity the summary was written from, and when: it is rewritten only when that changes. */
  summaryKey?: string
  summaryAt?: number
}

export type AgentStats = Record<string, AgentStat>

declare module 'claude-code' {
  interface PluginState {
    'agent-galaxy': {
      stats: AgentStats
      /** The session's title when it started with one (a resumed session). */
      sessionTitle: string
      /** The session the galaxy pane is zoomed to; empty for all of them. */
      zoom: string
      /** The agent whose card is pinned in the pane; empty for the default. */
      agent: string
    }
  }
}
