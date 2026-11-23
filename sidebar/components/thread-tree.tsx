import { useMemo } from "react";
import type { PluginSidebarThread } from "@get-bb/plugin-sdk/app";
import type { FolderRow } from "../lib/model";
import type { useStoredFlags } from "./hooks";
import { ThreadRow } from "./thread-row";

type Row = FolderRow<PluginSidebarThread>;

type TreeState = {
  flags: ReturnType<typeof useStoredFlags>;
  activeThreadId: string | null;
  primaryHostId: string | null;
  topThreadIds: ReadonlySet<string>;
  onNavigate: (threadId: string) => void;
};

export const branchStorageKey = (threadId: string) => `attention-sidebar:collapsed:branch:${threadId}`;

function ThreadBranch({
  row,
  childrenByParent,
  state,
}: {
  row: Row;
  childrenByParent: ReadonlyMap<string | null, Row[]>;
  state: TreeState;
}) {
  const { thread, depth, hasChildren, reason, parentTitle } = row;
  const key = branchStorageKey(thread.id);
  const expanded = hasChildren && state.flags.get(key) !== true;
  const branchId = `attention-sidebar-branch-${encodeURIComponent(thread.id)}`;

  return (
    <div role="listitem" data-bb-project-thread-depth={depth}>
      <ThreadRow
        thread={thread}
        primaryHostId={state.primaryHostId}
        isActive={thread.id === state.activeThreadId}
        depth={depth + 1}
        reason={reason}
        parentTitle={parentTitle}
        project={null}
        onNavigate={state.onNavigate}
        shortcutTarget={!state.topThreadIds.has(thread.id)}
        branch={hasChildren ? {
          expanded,
          controls: branchId,
          onToggle: () => state.flags.set(key, expanded),
        } : undefined}
      />
      {hasChildren ? (
        <div id={branchId} role="list" hidden={!expanded} className={expanded ? "flex flex-col gap-px" : undefined}>
          {expanded && childrenByParent.get(thread.id)?.map((child) =>
            <ThreadBranch key={child.thread.id} row={child} childrenByParent={childrenByParent} state={state} />,
          )}
        </div>
      ) : null}
    </div>
  );
}

export function ThreadTree({ rows, state }: { rows: readonly Row[]; state: TreeState }) {
  const childrenByParent = useMemo(() => {
    const branches = new Map<string | null, Row[]>();
    for (const row of rows) {
      const siblings = branches.get(row.parentId);
      if (siblings) {
        siblings.push(row);
      } else {
        branches.set(row.parentId, [row]);
      }
    }
    return branches;
  }, [rows]);

  return (
    <div role="list" aria-label="Треды проекта" data-bb-project-thread-tree className="flex flex-col gap-px">
      {childrenByParent.get(null)?.map((row) =>
        <ThreadBranch key={row.thread.id} row={row} childrenByParent={childrenByParent} state={state} />,
      )}
    </div>
  );
}
