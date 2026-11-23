import { memo, useMemo } from "react";
import {
  experimental_Icon as Icon,
  experimental_resolveThreadStatus as resolveThreadStatus,
  experimental_ThreadActionsContextMenu as ThreadActionsContextMenu,
  experimental_ThreadActionsMenu as ThreadActionsMenu,
  experimental_ThreadStatusGlyph as ThreadStatusGlyph,
  experimental_useSidebarThreadSplit as useSidebarThreadSplit,
  useSidebarThreadDraft,
  useSidebarThreadRowStatus,
  useSidebarThreadShortcut,
  type PluginSidebarThread,
  type PluginThreadActionTarget,
} from "@get-bb/plugin-sdk/app";
import type { AttentionReason } from "../lib/model";
import { formatRelativeTime } from "../lib/time";
import { useNow } from "./hooks";
import { ProjectAvatar } from "./project-avatar";

const REASON_GLYPH: Record<
  AttentionReason,
  { symbol: string; label: string; className: string }
> = {
  question: {
    symbol: "?",
    label: "Ждёт ответа: вопрос или подтверждение",
    className: "text-[var(--warning-text)] bg-[color-mix(in_oklab,var(--warning)_22%,transparent)]",
  },
  error: {
    symbol: "!",
    label: "Ошибка",
    className: "text-destructive bg-[color-mix(in_oklab,var(--destructive)_18%,transparent)]",
  },
  done: {
    symbol: "✓",
    label: "Готово, не прочитано",
    className:
      "text-[var(--success-foreground)] bg-[color-mix(in_oklab,var(--success)_20%,transparent)]",
  },
};

function cx(...values: (string | false | null | undefined)[]): string {
  return values.filter(Boolean).join(" ");
}

export interface ThreadRowProps {
  thread: PluginSidebarThread;
  primaryHostId: string | null;
  isActive: boolean;
  /** Indentation level inside a project folder; 0 elsewhere. */
  depth: number;
  /** Current attention reason, when drawn in place of bb's status glyph. */
  reason: AttentionReason | null;
  /** "↳ parent" caption for a child shown outside its parent. */
  parentTitle: string | null;
  /** Project avatar for top-block rows; null in project folders. */
  project: { id: string; name: string; isPersonal: boolean } | null;
  onNavigate: (threadId: string) => void;
  shortcutTarget?: boolean;
  branch?: {
    expanded: boolean;
    controls: string;
    onToggle: () => void;
  };
}

/** The fields bb's thread menu reads, from a sidebar thread. */
function toActionTarget(thread: PluginSidebarThread): PluginThreadActionTarget {
  const environmentId = thread.environment?.id ?? null;
  return {
    id: thread.id,
    projectId: thread.projectId,
    parentThreadId: thread.parentThreadId,
    parentNotifications: thread.parentNotifications,
    archivedAt: thread.archivedAt,
    pinnedAt: thread.pinnedAt,
    sectionId: thread.sectionId,
    isUnread: thread.isUnread,
    status: thread.status,
    environment:
      environmentId === null
        ? null
        : { id: environmentId, path: thread.environment?.path ?? null },
  };
}

function ReasonGlyph({ reason }: { reason: AttentionReason }) {
  const glyph = REASON_GLYPH[reason];
  return (
    <span
      role="img"
      aria-label={glyph.label}
      title={glyph.label}
      data-attention-reason={reason}
      className={cx(
        "inline-flex size-4 shrink-0 items-center justify-center rounded-full text-[10px] font-bold leading-none",
        glyph.className,
      )}
    >
      {glyph.symbol}
    </span>
  );
}

/**
 * bb's own status for the row, plus a status another plugin set on it. In
 * «Ждут вас» the reason glyph replaces bb's indicator (it is the same
 * information), but another plugin's row status stays beside it.
 */
function StatusGlyphs({
  thread,
  reason,
}: {
  thread: PluginSidebarThread;
  reason: AttentionReason | null;
}) {
  const { hasUnsubmittedDraft } = useSidebarThreadDraft(thread.id);
  const rowStatus = useSidebarThreadRowStatus(thread.id);
  const status = resolveThreadStatus({
    thread,
    hiddenThreads: [],
    hasUnsubmittedDraft,
    rowStatus,
  });

  if (thread.isArchived) {
    return (
      <span title="В архиве" className="flex size-4 shrink-0 items-center justify-center">
        <ThreadStatusGlyph indicator={status.indicator} rowStatus={status.rowStatus} archived size="compact" />
      </span>
    );
  }

  if (reason !== null) {
    return (
      <>
        {rowStatus !== null ? (
          <span
            className="flex size-4 shrink-0 items-center justify-center"
            data-row-status=""
            title={rowStatus.label}
          >
            <ThreadStatusGlyph indicator="none" rowStatus={rowStatus} size="compact" />
          </span>
        ) : null}
        <ReasonGlyph reason={reason} />
      </>
    );
  }
  if (status.indicator === "none" && status.rowStatus === null) return null;
  return (
    <span className="flex size-4 shrink-0 items-center justify-center" title={status.label ?? undefined}>
      <ThreadStatusGlyph indicator={status.indicator} rowStatus={status.rowStatus} size="compact" />
    </span>
  );
}

export const ThreadRow = memo(function ThreadRow({
  thread,
  primaryHostId,
  isActive,
  depth,
  reason,
  parentTitle,
  project,
  onNavigate,
  shortcutTarget = true,
  branch,
}: ThreadRowProps) {
  const now = useNow();
  const assignedShortcut = useSidebarThreadShortcut(thread.id);
  const shortcut = shortcutTarget ? assignedShortcut : null;
  const { splitProps } = useSidebarThreadSplit(thread.id);
  const title = thread.displayTitle || thread.titleFallback || "Без названия";
  const showPin = depth > 0 && thread.isPinned;
  const host = thread.host;
  const isLocal = host?.id === primaryHostId;
  const hostLabel = host && primaryHostId
    ? `${isLocal ? "Локальная машина" : "Удалённая машина"} — ${host.name}`
    : null;
  const time = formatRelativeTime(thread.updatedAt, now);
  const actionTarget = useMemo(() => toActionTarget(thread), [thread]);

  return (
    <ThreadActionsContextMenu thread={actionTarget}>
      <div
        data-thread-row={thread.id}
        data-active={isActive ? "true" : undefined}
        className={cx(
          "group/row relative flex w-full min-w-0 items-center rounded-md text-sm text-sidebar-foreground transition-colors",
          "h-[var(--bb-sidebar-row-height)] max-md:pointer-coarse:h-[var(--bb-sidebar-row-height-coarse)]",
          "has-[[data-state=open]]:bg-sidebar-accent",
          isActive
            ? "bg-state-active"
            : "hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
        )}
        style={depth > 1
          ? { paddingInlineStart: `clamp(0px, calc(100% - 194px), ${Math.min(depth - 1, 8) * 14}px)` }
          : undefined}
      >
        {branch === undefined ? (
          depth > 0 ? <span aria-hidden className="w-6 shrink-0" /> : null
        ) : (
          <button
            type="button"
            data-bb-thread-branch
            aria-label={`${branch.expanded ? "Свернуть" : "Развернуть"} ветку «${title}»`}
            aria-expanded={branch.expanded}
            aria-controls={branch.controls}
            onClick={branch.onToggle}
            className="flex w-6 shrink-0 items-center justify-center self-stretch rounded-md text-muted-foreground outline-none hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sidebar-ring"
          >
            <Icon
              name="ChevronRight"
              aria-hidden
              className={cx("size-3 transition-transform duration-150", branch.expanded && "rotate-90")}
            />
          </button>
        )}
        <a
          {...splitProps}
          href={thread.href}
          data-sidebar-thread-shortcut-target={shortcutTarget ? "" : undefined}
          data-sidebar-thread-id={thread.id}
          aria-current={isActive ? "page" : undefined}
          aria-keyshortcuts={shortcut?.ariaKeyshortcuts}
          onClick={() => onNavigate(thread.id)}
          className={cx(
            "flex min-w-0 flex-1 items-center gap-2 self-stretch rounded-md pe-2 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sidebar-ring",
            depth === 0 && "ps-2",
          )}
        >
          {project !== null ? (
            <ProjectAvatar projectId={project.id} name={project.name} isPersonal={project.isPersonal} />
          ) : null}
          <span className="flex min-w-0 flex-1 items-baseline gap-1.5">
            {hostLabel ? (
              <span role="img" aria-label={hostLabel} title={hostLabel} className="flex shrink-0 self-center text-muted-foreground">
                <Icon name={isLocal ? "Laptop" : "Cloud"} className="size-3.5" aria-hidden />
              </span>
            ) : null}
            {showPin ? (
              <span
                data-bb-thread-pinned
                role="img"
                aria-label="Закреплённый тред"
                title="Закреплённый тред"
                className="flex shrink-0 self-center text-muted-foreground"
              >
                <Icon name="Pin" className="size-3" aria-hidden />
              </span>
            ) : null}
            <span className="min-w-0 shrink truncate">{title}</span>
            {parentTitle !== null ? (
              <span
                className="min-w-0 max-w-[45%] shrink-[2] truncate text-xs text-muted-foreground"
                title={`Дочерний тред: ${parentTitle}`}
              >
                ↳ {parentTitle}
              </span>
            ) : null}
          </span>
          {/* Shifts left on hover/focus/open to make room for the «⋯» button. */}
          <span className="flex shrink-0 items-center gap-2 group-hover/row:me-6 group-focus-within/row:me-6 group-has-[[data-state=open]]/row:me-6">
            {shortcut !== null ? (
              <kbd className="pointer-events-none shrink-0 rounded-sm bg-state-hover px-1.5 py-0.5 font-sans text-xs leading-none text-subtle-foreground">
                {shortcut.label}
              </kbd>
            ) : (
              <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{time}</span>
            )}
            <StatusGlyphs thread={thread} reason={reason} />
          </span>
        </a>
        <ThreadActionsMenu
          thread={actionTarget}
          align="start"
          side="right"
          trigger={(props) => (
            <button
              {...props}
              type="button"
              aria-label={`Действия с тредом «${title}»`}
              className={cx(
                props.className,
                "absolute top-1/2 flex size-5 -translate-y-1/2 items-center justify-center rounded-sm text-muted-foreground",
                "opacity-0 hover:text-sidebar-foreground focus-visible:opacity-100 group-hover/row:opacity-100 data-[state=open]:opacity-100",
                "outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring",
                "end-2",
              )}
            >
              <Icon name="MoreHorizontal" className="size-3.5" aria-hidden />
            </button>
          )}
        />
      </div>
    </ThreadActionsContextMenu>
  );
});
