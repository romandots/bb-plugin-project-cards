import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  experimental_Icon as Icon,
  experimental_useSidebarThreads as useSidebarThreads,
  useBbNavigate,
  useSdk,
  type PluginSidebarThread,
  type PluginThreadListProps,
} from "@get-bb/plugin-sdk/app";
import {
  buildSidebarModel,
  collapsedStorageKey,
  isFolderCollapsed,
  type ProjectFolder,
  type SidebarModel,
  type TopRow,
} from "../lib/model";
import { useFrozenActiveThread, useStoredFlags } from "./hooks";
import { ProjectAvatar } from "./project-avatar";
import { ThreadRow } from "./thread-row";
import { branchStorageKey, ThreadTree } from "./thread-tree";

type BlockId = "attention" | "working";

const BLOCK_TITLES: Record<BlockId, string> = {
  attention: "Ждут вас",
  working: "В работе",
};

type TopRowProject = { id: string; name: string; isPersonal: boolean };

const blockStorageKey = (block: BlockId) => `attention-sidebar:collapsed:block:${block}`;
const archiveStorageKey = (projectId: string) => `attention-sidebar:archive:${projectId}`;
const projectPinStorageKey = (projectId: string) => `project-cards:pinned:project:${projectId}`;
const activeLifecycles = { experimental_lifecycles: ["active"] } as const;
const archivedLifecycle = { experimental_lifecycles: ["archived"] } as const;
const dividerClass = "mx-2 my-1 border-0 border-t border-sidebar-border";

function Chevron({ expanded }: { expanded: boolean }) {
  return (
    <Icon
      name="ChevronRight"
      aria-hidden
      className={`size-3 shrink-0 transition-transform duration-150 ${expanded ? "rotate-90" : ""}`}
    />
  );
}

const headerButtonClass =
  "flex h-7 w-full min-w-0 select-none items-center gap-1.5 rounded-md px-2 text-xs font-medium text-sidebar-foreground/75 outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sidebar-ring max-md:pointer-coarse:h-9";
const headerIconButtonClass =
  "flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sidebar-ring max-md:pointer-coarse:h-9";

function Block({
  id,
  count,
  collapsed,
  onToggle,
  children,
}: {
  id: BlockId;
  count: number;
  collapsed: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const listId = `attention-sidebar-block-${id}`;
  return (
    <section aria-label={BLOCK_TITLES[id]} data-block={id} className="flex flex-col">
      <button
        type="button"
        className={headerButtonClass}
        aria-expanded={!collapsed}
        aria-controls={listId}
        onClick={onToggle}
      >
        <Chevron expanded={!collapsed} />
        <span className="truncate">{BLOCK_TITLES[id]}</span>
        <span className="ml-auto tabular-nums text-muted-foreground">{count}</span>
      </button>
      {collapsed ? null : (
        <div id={listId} role="list" className="flex flex-col gap-px">
          {children}
        </div>
      )}
    </section>
  );
}

/**
 * Dot in a collapsed folder's header: the project has threads in «Ждут вас»
 * (accent) or «В работе» (muted) — counted over the whole project.
 */
function FolderIndicator({ folder }: { folder: ProjectFolder<PluginSidebarThread> }) {
  const kind =
    folder.attentionCount > 0 ? "attention" : folder.workingCount > 0 ? "working" : null;
  if (kind === null) return null;
  const label =
    kind === "attention"
      ? `Есть треды в «${BLOCK_TITLES.attention}»: ${folder.attentionCount}`
      : `Есть треды в «${BLOCK_TITLES.working}»: ${folder.workingCount}`;
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      data-folder-indicator={kind}
      className="flex size-4 shrink-0 items-center justify-center"
    >
      <span
        className={
          kind === "attention"
            ? "size-2 rounded-full bg-[var(--warning)]"
            : "size-2 animate-pulse rounded-full bg-muted-foreground"
        }
      />
    </span>
  );
}

function Skeleton() {
  return (
    <div aria-busy="true" aria-label="Загрузка тредов" className="flex flex-col gap-px px-2 pt-1">
      {[72, 55, 64, 48].map((width) => (
        <div key={width} className="flex h-[var(--bb-sidebar-row-height)] items-center gap-2">
          <span className="size-[18px] shrink-0 animate-pulse rounded-full bg-sidebar-accent" />
          <span
            className="h-3 animate-pulse rounded bg-sidebar-accent"
            style={{ width: `${width}%` }}
          />
        </div>
      ))}
    </div>
  );
}

function Message({ children }: { children: ReactNode }) {
  return <p className="px-3 py-2 text-xs text-muted-foreground">{children}</p>;
}

type ThreadPath = {
  threadId: string;
  projectId: string;
  ancestors: string[];
};

function threadPath(model: SidebarModel<PluginSidebarThread>, threadId: string | null): ThreadPath | null {
  if (threadId === null) return null;
  const folder = model.folders.find((candidate) => candidate.rows.some((row) => row.thread.id === threadId));
  if (!folder) return null;

  const parents = new Map(folder.rows.map((row) => [row.thread.id, row.parentId]));
  const ancestors: string[] = [];
  for (let parent = parents.get(threadId); parent != null; parent = parents.get(parent)) {
    ancestors.push(parent);
  }
  return { threadId, projectId: folder.projectId, ancestors };
}

export function AttentionThreadList({
  activeThreadId,
  activeProjectId,
  onNavigate,
}: PluginThreadListProps) {
  const sdk = useSdk();
  const bbNavigate = useBbNavigate();
  const [primaryHostId, setPrimaryHostId] = useState<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void sdk.system.config({ signal: controller.signal }).then(
      ({ primaryHostId }) => {
        if (!controller.signal.aborted) setPrimaryHostId(primaryHostId);
      },
      () => {},
    );
    return () => controller.abort();
  }, [sdk]);

  const flags = useStoredFlags();
  const archiveFlags = useStoredFlags();
  const pinFlags = useStoredFlags();
  const showsArchive = useCallback(
    (projectId: string) => archiveFlags.get(archiveStorageKey(projectId)) === true,
    [archiveFlags.get],
  );
  const isProjectPinned = useCallback(
    (projectId: string) => pinFlags.get(projectPinStorageKey(projectId)) === true,
    [pinFlags.get],
  );
  const initial = useSidebarThreads();
  const includeArchive = initial.projects.some((project) => showsArchive(project.id)) ||
    initial.threads.some((thread) => showsArchive(thread.projectId));
  const { threads: archivedThreads, experimental_archived: archive } = useSidebarThreads(
    includeArchive ? archivedLifecycle : activeLifecycles,
  );
  const { status, projects, threads: activeThreads } = initial;
  const frozen = useFrozenActiveThread(activeThreadId, activeThreads);

  const model = useMemo(
    () => buildSidebarModel<PluginSidebarThread>({
      threads: includeArchive ? [
        ...activeThreads.filter((thread) => !thread.isArchived),
        ...archivedThreads.filter((thread) => thread.isArchived),
      ] : activeThreads,
      projects,
      frozen,
      showsArchive,
      isProjectPinned,
    }),
    [activeThreads, archivedThreads, includeArchive, projects, frozen, showsArchive, isProjectPinned],
  );
  // Reordering keyed cards can blur the focused pin button when its DOM node moves.
  const focusedPin = useRef<HTMLButtonElement | null>(null);
  useLayoutEffect(() => {
    const button = focusedPin.current;
    focusedPin.current = null;
    if (button?.isConnected && document.activeElement === document.body) button.focus();
  }, [model.folders]);
  // Stable per-project objects, so memoized rows are not re-rendered by a new
  // `project` prop on every list render.
  const projectLookup = useMemo(() => {
    const byId = new Map<string, TopRowProject>();
    for (const project of projects) {
      byId.set(project.id, { id: project.id, name: project.name, isPersonal: project.isPersonal });
    }
    return (projectId: string): TopRowProject => {
      let entry = byId.get(projectId);
      if (entry === undefined) {
        entry = { id: projectId, name: "", isPersonal: false };
        byId.set(projectId, entry);
      }
      return entry;
    };
  }, [projects]);

  const { get, setTemporary } = flags;
  const revealPath = useCallback(({ projectId, ancestors }: ThreadPath) => {
    const collapsed = ancestors.map(branchStorageKey).filter((key) => get(key) === true);
    const folderKey = collapsedStorageKey(projectId);
    if (isFolderCollapsed(get(folderKey), projectId, activeProjectId)) {
      collapsed.push(folderKey);
    }
    if (collapsed.length > 0) setTemporary(collapsed, false);
  }, [activeProjectId, get, setTemporary]);

  // Clicks on shortcuts also reveal the path when the target is already active.
  const navigate = (threadId: string) => {
    const path = threadPath(model, threadId);
    if (path) revealPath(path);
    onNavigate();
  };
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  const handleNavigate = useCallback((threadId: string) => navigateRef.current(threadId), []);

  // Route changes reveal the path once. Explicitly collapsing it afterwards remains possible.
  const activePath = useMemo(() => threadPath(model, activeThreadId), [model, activeThreadId]);
  const revealed = useRef<string | null>(null);
  useEffect(() => {
    const pathKey = activePath ? JSON.stringify(activePath) : null;
    if (revealed.current === pathKey) return;
    revealed.current = pathKey;
    if (activePath) revealPath(activePath);
  }, [activePath, revealPath]);

  if (status === "loading" && activeThreads.length === 0) return <Skeleton />;
  if (status === "error" && activeThreads.length === 0) {
    return <Message>Не удалось загрузить треды.</Message>;
  }
  if (model.folders.length === 0) return <Message>Тредов пока нет</Message>;

  const renderTopRows = (rows: TopRow<PluginSidebarThread>[]) =>
    rows.map((row) => {
      return (
        <div role="listitem" key={row.thread.id}>
          <ThreadRow
            thread={row.thread}
            primaryHostId={primaryHostId}
            isActive={row.thread.id === activeThreadId}
            depth={0}
            reason={row.reason}
            parentTitle={row.parentTitle}
            project={projectLookup(row.thread.projectId)}
            onNavigate={handleNavigate}
          />
        </div>
      );
    });

  const blocks: { id: BlockId; rows: TopRow<PluginSidebarThread>[] }[] = [
    { id: "attention", rows: model.attention },
    { id: "working", rows: model.working },
  ];
  const topThreadIds = new Set(blocks.flatMap(({ id, rows }) =>
    flags.get(blockStorageKey(id)) === true ? [] : rows.map(({ thread }) => thread.id),
  ));
  const treeState = { activeThreadId, primaryHostId, topThreadIds, flags, onNavigate: handleNavigate };

  return (
    <nav aria-label="Треды" className="flex flex-col gap-2 px-2 pb-2">
      {blocks.map(({ id, rows }) =>
        rows.length === 0 ? null : (
          <Block
            key={id}
            id={id}
            count={rows.length}
            collapsed={flags.get(blockStorageKey(id)) ?? false}
            onToggle={() =>
              flags.set(blockStorageKey(id), !(flags.get(blockStorageKey(id)) ?? false))
            }
          >
            {renderTopRows(rows)}
          </Block>
        ),
      )}
      {model.folders.length > 0 ? (
        <section aria-label="Проекты" data-block="folders" className="flex flex-col gap-px">
          {model.folders.map((folder) => {
            const key = collapsedStorageKey(folder.projectId);
            const collapsed = isFolderCollapsed(flags.get(key), folder.projectId, activeProjectId);
            const listId = `attention-sidebar-folder-${folder.projectId}`;
            const archiveEnabled = showsArchive(folder.projectId);
            const newThreadLabel = `Новый тред в проекте «${folder.name}»`;
            return (
              <div
                key={folder.projectId}
                data-folder={folder.projectId}
                data-bb-project-pinned={folder.isPinned ? "" : undefined}
                className="flex flex-col"
              >
                <div className="flex items-center pr-2">
                  <button
                    type="button"
                    className={headerButtonClass}
                    aria-expanded={!collapsed}
                    aria-controls={listId}
                    aria-describedby={`${listId}-count`}
                    onClick={() => flags.set(key, !collapsed)}
                  >
                    <Chevron expanded={!collapsed} />
                    <ProjectAvatar
                      projectId={folder.projectId}
                      name={folder.name}
                      isPersonal={folder.isPersonal}
                    />
                    <span className="truncate text-sidebar-foreground">{folder.name}</span>
                    <span className="ml-auto flex shrink-0 items-center">
                      {collapsed ? <FolderIndicator folder={folder} /> : null}
                    </span>
                  </button>
                  <button
                    type="button"
                    data-bb-project-new-thread
                    aria-label={newThreadLabel}
                    title={newThreadLabel}
                    onClick={() => {
                      onNavigate();
                      if (folder.isPersonal) {
                        bbNavigate.toCompose({ projectId: folder.projectId, focusPrompt: true });
                      } else {
                        bbNavigate.toProject(folder.projectId);
                      }
                    }}
                    className={headerIconButtonClass}
                  >
                    <Icon name="Plus" aria-hidden className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    data-bb-project-pin
                    aria-pressed={folder.isPinned}
                    aria-label={`Закрепление проекта «${folder.name}»`}
                    title={folder.isPinned ? "Открепить проект" : "Закрепить проект"}
                    onClick={({ currentTarget }) => {
                      if (document.activeElement === currentTarget) focusedPin.current = currentTarget;
                      pinFlags.set(projectPinStorageKey(folder.projectId), !folder.isPinned);
                    }}
                    className={`${headerIconButtonClass} aria-pressed:bg-sidebar-accent aria-pressed:text-sidebar-accent-foreground`}
                  >
                    <Icon name="Pin" aria-hidden className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={archiveEnabled}
                    aria-label={`Архив — ${folder.name}`}
                    title="Архив"
                    onClick={() => {
                      archiveFlags.set(archiveStorageKey(folder.projectId), !archiveEnabled);
                      if (!archiveEnabled && collapsed) flags.set(key, false);
                    }}
                    className="flex min-h-7 shrink-0 items-center rounded-md px-1.5 outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sidebar-ring max-md:pointer-coarse:min-h-9"
                  >
                    <span
                      aria-hidden
                      className={`flex h-2.5 w-4 items-center rounded-full px-0.5 ${archiveEnabled ? "justify-end bg-primary" : "bg-muted-foreground/35"}`}
                    >
                      <span className="size-1.5 rounded-full bg-sidebar" />
                    </span>
                  </button>
                  <span id={`${listId}-count`} data-bb-project-thread-count className="tabular-nums">
                    {folder.rows.length}
                  </span>
                </div>
                {collapsed ? null : (
                  <div id={listId} className="flex flex-col gap-px">
                    {folder.rows.length > 0 ? (
                      <ThreadTree rows={folder.rows} state={treeState} />
                    ) : null}
                    {archiveEnabled ? (
                      <>
                        {folder.rows.length > 0 && (archive?.status !== "ready" || archive.hasNextPage || folder.archivedCount === 0)
                          ? <hr className={dividerClass} /> : null}
                        {archive?.status === "loading" ? <Message>Загрузка архива…</Message> : null}
                        {archive?.status === "error" ? <Message>Не удалось загрузить архив.</Message> : null}
                        {archive?.hasNextPage ? (
                          <button
                            type="button"
                            disabled={archive.isFetchingNextPage}
                            onClick={() => void archive.fetchNextPage()}
                            className={headerButtonClass}
                          >
                            {archive.isFetchingNextPage ? "Загрузка архива…" :
                              archive.isFetchNextPageError ? "Повторить загрузку" : "Загрузить ещё из архива"}
                          </button>
                        ) : archive?.status === "ready" && folder.archivedCount === 0 ? <Message>Архив пуст</Message> : null}
                      </>
                    ) : null}
                  </div>
                )}
              </div>
            );
          })}
        </section>
      ) : null}
    </nav>
  );
}
