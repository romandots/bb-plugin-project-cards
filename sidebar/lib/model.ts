/**
 * Pure grouping and sorting for the sidebar. The React layer only renders
 * what `buildSidebarModel` returns; every rule about which thread goes where
 * lives here and is unit-tested.
 */

/** The fields of bb's `PluginSidebarThread` this module reads. */
export interface SidebarThreadInput {
  id: string;
  projectId: string;
  displayTitle: string;
  titleFallback?: string | null;
  parentThreadId: string | null;
  originKind?: string | null;
  sourceThreadId?: string | null;
  status: string;
  runtimeStatus: string;
  queuedWork: string;
  hasPendingInteraction: boolean;
  indicator: string;
  isUnread: boolean;
  isPinned: boolean;
  pinnedAt: number | null;
  pinSortKey: string | null;
  isArchived: boolean;
  archivedAt: number | null;
  isHidden: boolean;
  updatedAt: number;
  latestAttentionAt: number;
}

export interface SidebarProjectInput {
  id: string;
  name: string;
  isPersonal: boolean;
}

export type AttentionReason = "question" | "error" | "done";
export type ThreadGroup = "attention" | "working" | "pinned" | "folder";

export interface Placement {
  group: ThreadGroup;
  /** Set only for the "attention" group. */
  reason: AttentionReason | null;
}

const KNOWN_INDICATORS = new Set([
  "background-agent",
  "background-command",
  "draft",
  "none",
  "plan-mode",
  "queued-failed",
  "queued-waiting",
  "runtime",
  "unread-error",
  "unread-success",
  "waiting-for-input",
  "workflow",
  "working-draft",
]);
const BUSY_STATUSES = new Set(["starting", "active", "stopping"]);
const BUSY_RUNTIME_STATUSES = new Set(["provisioning", "waiting-for-host"]);
const WORKING_INDICATORS = new Set([
  "runtime",
  "workflow",
  "background-agent",
  "background-command",
  "plan-mode",
  "queued-waiting",
]);

/** Unknown indicator values (bb adds kinds over time) count as "none". */
export function normalizeIndicator(indicator: string): string {
  return KNOWN_INDICATORS.has(indicator) ? indicator : "none";
}

export function isThreadWorking(thread: SidebarThreadInput): boolean {
  return (
    BUSY_STATUSES.has(thread.status) ||
    BUSY_RUNTIME_STATUSES.has(thread.runtimeStatus) ||
    WORKING_INDICATORS.has(normalizeIndicator(thread.indicator))
  );
}

/** Where a thread goes, by its own state only (rules 1–6 of the spec). */
export function classifyThread(thread: SidebarThreadInput): Placement {
  const indicator = normalizeIndicator(thread.indicator);
  if (thread.hasPendingInteraction || indicator === "waiting-for-input") {
    return { group: "attention", reason: "question" };
  }
  if (
    indicator === "unread-error" ||
    indicator === "queued-failed" ||
    thread.queuedWork === "failed"
  ) {
    return { group: "attention", reason: "error" };
  }
  if (indicator === "unread-success" || thread.isUnread) {
    return { group: "attention", reason: "done" };
  }
  if (isThreadWorking(thread)) return { group: "working", reason: null };
  if (thread.isPinned) return { group: "pinned", reason: null };
  return { group: "folder", reason: null };
}

/**
 * The active thread's group and sort keys, captured when it became active. It
 * keeps the thread in that group (and position) until the user opens another
 * one or changes its pin. The reason glyph always follows the live thread.
 */
export interface FrozenThread {
  threadId: string;
  placement: Placement;
  isPinned: boolean;
  updatedAt: number;
  latestAttentionAt: number;
}

export function freezeThread(thread: SidebarThreadInput): FrozenThread {
  return {
    threadId: thread.id,
    placement: classifyThread(thread),
    isPinned: thread.isPinned,
    updatedAt: thread.updatedAt,
    latestAttentionAt: thread.latestAttentionAt,
  };
}

/** The active-thread freeze as kept by the `useFrozenActiveThread` hook. */
export interface FrozenState {
  id: string | null;
  frozen: FrozenThread | null;
}

/**
 * Pure step of the freeze: given the previous state, the active thread, the
 * current threads and the threads as the list last rendered them (before the
 * open marked the thread read), returns the next state — the same object when
 * nothing changes.
 */
export function nextFrozenState(
  state: FrozenState,
  activeThreadId: string | null,
  threads: readonly SidebarThreadInput[],
  previousThreads: readonly SidebarThreadInput[],
): FrozenState {
  if (state.id !== activeThreadId) {
    const seen = previousThreads.find((thread) => thread.id === activeThreadId);
    return {
      id: activeThreadId,
      frozen: seen !== undefined && isThreadVisible(seen) ? freezeThread(seen) : null,
    };
  }
  if (activeThreadId !== null) {
    const current = threads.find((thread) => thread.id === activeThreadId);
    if (current !== undefined && isThreadVisible(current)) {
      if (state.frozen === null) return { id: activeThreadId, frozen: freezeThread(current) };
      if (state.frozen.isPinned !== current.isPinned) {
        return {
          id: activeThreadId,
          frozen: { ...state.frozen, placement: classifyThread(current), isPinned: current.isPinned },
        };
      }
    }
  }
  return state;
}

export interface TopRow<T extends SidebarThreadInput> {
  thread: T;
  /**
   * Live reason, set only for rows in «Ждут вас». A frozen active thread that
   * no longer needs attention (a question was answered) sits in the block
   * with `reason: null`.
   */
  reason: AttentionReason | null;
  /** Title of the parent thread, for the "↳ parent" caption; null at the root. */
  parentTitle: string | null;
}

export interface FolderRow<T extends SidebarThreadInput> {
  thread: T;
  /** Indentation level: 0 for a root, 1 for its child, and so on. */
  depth: number;
  /** Effective parent in this tree, after excluding unavailable links and cycles. */
  parentId: string | null;
  hasChildren: boolean;
  /** Set when the thread is a child shown as a root (its parent is elsewhere). */
  parentTitle: string | null;
  /** Current reason for attention, independent of the quick-link placement. */
  reason: AttentionReason | null;
}

export interface ProjectFolder<T extends SidebarThreadInput> {
  projectId: string;
  name: string;
  isPersonal: boolean;
  isPinned: boolean;
  /** Rows in display order (parents before their indented children). */
  rows: FolderRow<T>[];
  workingCount: number;
  /** Loaded visible archived threads, even when their display is disabled. */
  archivedCount: number;
  /** max(updatedAt) of the folder's active threads. */
  lastActivityAt: number;
  /** Threads of the whole project currently in «Ждут вас». */
  attentionCount: number;
}

export interface SidebarModel<T extends SidebarThreadInput> {
  attention: TopRow<T>[];
  working: TopRow<T>[];
  folders: ProjectFolder<T>[];
}

export interface BuildSidebarModelInput<T extends SidebarThreadInput> {
  threads: readonly T[];
  projects: readonly SidebarProjectInput[];
  frozen?: FrozenThread | null;
  showsArchive?: (projectId: string) => boolean;
  isProjectPinned?: (projectId: string) => boolean;
}

const REASON_ORDER: Record<AttentionReason, number> = {
  question: 0,
  error: 1,
  done: 2,
};

const byDesc = (a: number, b: number) => b - a;

export function isThreadVisible(thread: SidebarThreadInput): boolean {
  return !thread.isHidden && !thread.isArchived;
}

/** bb's pin order: keyed pins by key, then unkeyed pins newest first. */
function comparePinned(a: SidebarThreadInput, b: SidebarThreadInput): number {
  if (a.pinSortKey !== null && b.pinSortKey !== null) {
    if (a.pinSortKey !== b.pinSortKey) return a.pinSortKey < b.pinSortKey ? -1 : 1;
  } else if (a.pinSortKey !== null) {
    return -1;
  } else if (b.pinSortKey !== null) {
    return 1;
  }
  const byPinnedAt = byDesc(a.pinnedAt ?? 0, b.pinnedAt ?? 0);
  return byPinnedAt !== 0 ? byPinnedAt : a.id.localeCompare(b.id);
}

function referencedParentId(thread: SidebarThreadInput): string | null {
  if (thread.parentThreadId !== null) return thread.parentThreadId;
  if (thread.originKind === "fork") return thread.sourceThreadId ?? null;
  if (thread.originKind != null || thread.sourceThreadId != null) return null;

  // BB's Continue action starts the raw fallback title with the source mention.
  return /^Continue from @thread:(thr_[a-z0-9]+)(?= |$)/.exec(thread.titleFallback ?? "")?.[1] ?? null;
}

/** Remove only cycle members' parent links, retaining their valid descendants. */
function removeCycles(parents: Map<string, string>): void {
  const visited = new Set<string>();
  for (const id of parents.keys()) {
    const path = new Set<string>();
    let cursor: string | undefined = id;
    while (cursor !== undefined && !visited.has(cursor)) {
      visited.add(cursor);
      path.add(cursor);
      cursor = parents.get(cursor);
    }
    while (cursor !== undefined && path.has(cursor)) {
      const parent = parents.get(cursor);
      parents.delete(cursor);
      cursor = parent;
    }
  }
}

export function buildSidebarModel<T extends SidebarThreadInput>({
  threads,
  projects,
  frozen = null,
  showsArchive = () => false,
  isProjectPinned = () => false,
}: BuildSidebarModelInput<T>): SidebarModel<T> {
  const loadedById = new Map<string, T>();
  for (const thread of threads) {
    if (thread.isHidden) continue;
    const loaded = loadedById.get(thread.id);
    // The active and archived feeds may briefly disagree during transitions.
    if (!loaded || (loaded.isArchived && !thread.isArchived)) loadedById.set(thread.id, thread);
  }
  const loaded = [...loadedById.values()];
  const visible = loaded.filter(isThreadVisible);
  const byId = new Map(visible.map((thread) => [thread.id, thread]));

  // Effective placement and sort keys (the frozen active thread keeps its own).
  const placement = new Map<string, Placement>();
  const liveReason = new Map<string, AttentionReason | null>();
  const updatedAt = new Map<string, number>();
  const attentionAt = new Map<string, number>();
  const lastActivityByProject = new Map<string, number>();
  const attentionByProject = new Map<string, number>();
  const workingByProject = new Map<string, number>();
  const archivedByProject = new Map<string, number>();
  const bump = (counts: Map<string, number>, projectId: string) =>
    counts.set(projectId, (counts.get(projectId) ?? 0) + 1);
  for (const thread of visible) {
    const isFrozen = frozen?.threadId === thread.id;
    const live = classifyThread(thread);
    const effective = isFrozen && frozen.isPinned === thread.isPinned ? frozen.placement : live;
    const updated = isFrozen ? frozen.updatedAt : thread.updatedAt;
    placement.set(thread.id, effective);
    liveReason.set(thread.id, live.group === "attention" ? live.reason : null);
    updatedAt.set(thread.id, updated);
    attentionAt.set(
      thread.id,
      isFrozen ? frozen.latestAttentionAt : thread.latestAttentionAt,
    );
    lastActivityByProject.set(
      thread.projectId,
      Math.max(lastActivityByProject.get(thread.projectId) ?? 0, updated),
    );
    if (effective.group === "attention") bump(attentionByProject, thread.projectId);
    if (live.group === "working") bump(workingByProject, thread.projectId);
  }
  const groupOf = (thread: T) => placement.get(thread.id)!.group;
  const updated = (thread: T) => updatedAt.get(thread.id) ?? thread.updatedAt;
  const newestFirst = (a: T, b: T) => byDesc(updated(a), updated(b)) || a.id.localeCompare(b.id);
  const compareFolderThreads = (a: T, b: T) => {
    if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
    return a.isPinned ? comparePinned(a, b) : newestFirst(a, b);
  };
  const parentOf = (thread: T): T | null =>
    thread.parentThreadId === null ? null : (byId.get(thread.parentThreadId) ?? null);

  const topRow = (thread: T): TopRow<T> => ({
    thread,
    reason: groupOf(thread) === "attention" ? liveReason.get(thread.id)! : null,
    parentTitle: parentOf(thread)?.displayTitle ?? null,
  });

  const attention = visible
    .filter((thread) => groupOf(thread) === "attention")
    .sort((a, b) => {
      const reasonA = REASON_ORDER[placement.get(a.id)!.reason!];
      const reasonB = REASON_ORDER[placement.get(b.id)!.reason!];
      if (reasonA !== reasonB) return reasonA - reasonB;
      const byTime = byDesc(attentionAt.get(a.id)!, attentionAt.get(b.id)!);
      return byTime !== 0 ? byTime : a.id.localeCompare(b.id);
    })
    .map(topRow);

  const working = visible
    .filter((thread) => groupOf(thread) === "working")
    .sort(newestFirst)
    .map(topRow);

  // Every visible thread belongs to its project tree regardless of its quick link.
  const folderThreads = loaded.filter(thread => {
    if (!thread.isArchived) return true;
    bump(archivedByProject, thread.projectId);
    return showsArchive(thread.projectId);
  });
  const folderById = new Map(folderThreads.map(thread => [thread.id, thread]));
  const parents = new Map<string, string>();
  for (const thread of folderThreads) {
    const parentId = referencedParentId(thread);
    const parent = parentId === null ? undefined : folderById.get(parentId);
    if (parent?.projectId === thread.projectId) parents.set(thread.id, parent.id);
  }
  removeCycles(parents);

  const childrenOf = new Map<string, T[]>();
  const rootsByProject = new Map<string, T[]>();
  // Build all sibling buckets in display order in a single pass.
  for (const thread of folderThreads.sort(compareFolderThreads)) {
    const parentId = parents.get(thread.id);
    const key = parentId ?? thread.projectId;
    const bucket = parentId === undefined ? rootsByProject : childrenOf;
    const list = bucket.get(key) ?? [];
    list.push(thread);
    bucket.set(key, list);
  }

  const projectById = new Map(projects.map((project) => [project.id, project]));
  // Keep a card available for projects whose only threads are in the archive.
  const projectIds = new Set([...projectById.keys(), ...lastActivityByProject.keys(), ...archivedByProject.keys()]);
  const folders: ProjectFolder<T>[] = [];
  for (const projectId of projectIds) {
    const rows: FolderRow<T>[] = [];
    const pending = (rootsByProject.get(projectId) ?? [])
      .map(thread => ({ thread, depth: 0 })).reverse();
    // Iterative preorder handles deep branches without exhausting the call stack.
    while (pending.length > 0) {
      const { thread, depth } = pending.pop()!;
      const children = childrenOf.get(thread.id);
      const parentId = parents.get(thread.id) ?? null;
      rows.push({
        thread,
        depth,
        parentId,
        hasChildren: children !== undefined,
        parentTitle: depth === 0 ? (parentOf(thread)?.displayTitle ?? null) : null,
        reason: liveReason.get(thread.id) ?? null,
      });
      if (children) {
        for (let i = children.length - 1; i >= 0; i--) {
          pending.push({ thread: children[i], depth: depth + 1 });
        }
      }
    }

    const project = projectById.get(projectId);
    folders.push({
      projectId,
      name: project?.name ?? "Без проекта",
      isPersonal: project?.isPersonal ?? false,
      isPinned: isProjectPinned(projectId),
      rows,
      workingCount: workingByProject.get(projectId) ?? 0,
      archivedCount: archivedByProject.get(projectId) ?? 0,
      lastActivityAt: lastActivityByProject.get(projectId) ?? 0,
      attentionCount: attentionByProject.get(projectId) ?? 0,
    });
  }

  folders.sort((a, b) => {
    if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
    return byDesc(a.lastActivityAt, b.lastActivityAt) || a.projectId.localeCompare(b.projectId);
  });

  return { attention, working, folders };
}

/** Folders start collapsed, except the active project's. */
export function isFolderCollapsed(
  stored: boolean | null,
  projectId: string,
  activeProjectId: string | null,
): boolean {
  return stored ?? projectId !== activeProjectId;
}

export function collapsedStorageKey(projectId: string): string {
  return `attention-sidebar:collapsed:${projectId}`;
}

/** The folder that holds an active or archived row, when shown. */
export function folderOfThread<T extends SidebarThreadInput>(
  model: SidebarModel<T>,
  threadId: string | null,
): string | null {
  if (threadId === null) return null;
  const folder = model.folders.find((candidate) =>
    candidate.rows.some((row) => row.thread.id === threadId),
  );
  return folder?.projectId ?? null;
}
