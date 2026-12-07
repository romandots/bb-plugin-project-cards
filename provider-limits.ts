const scrollAreaSelector = '[data-testid="app-sidebar-body"] > [data-sidebar="content"]';
const threadListSelector = '[data-bb-plugin-root]:is([data-bb-plugin="thread-list"], [data-bb-plugin="attention-sidebar"], [data-bb-plugin="project-cards"])';
const refreshInterval = 2 * 60_000;

type UsageWindow = {
  label: string;
  kind: string;
  model: string | null;
  usedPercent: number;
  resetsAt: string | null;
};

type ProviderUsage = {
  label: string;
  windows: UsageWindow[];
};

type Usage = Map<string, ProviderUsage>;

export const providerLimitsStyles = `
  [data-bb-provider-limits] {
    box-sizing: border-box;
    position: relative;
    cursor: pointer;
    flex: 0 0 auto;
    min-inline-size: 0;
    max-block-size: min(210px, 36dvh);
    margin: 0 8px 4px;
    padding: 8px 10px;
    overflow-y: auto;
    border: 1px solid var(--sidebar-border);
    border-radius: 10px;
    background-color: var(--sidebar);
    background-color: color-mix(in oklab, var(--sidebar) 55%, var(--card) 45%);
    color: var(--sidebar-foreground);
    font-size: 12px;
    line-height: 1.35;
  }

  [data-bb-provider-limits] > summary {
    display: block;
    list-style: none;
    cursor: pointer;
  }

  [data-bb-provider-limits] > summary::-webkit-details-marker {
    display: none;
  }

  [data-bb-provider-limits][open] > summary {
    position: absolute;
    inline-size: 1px;
    block-size: 1px;
    clip-path: inset(50%);
  }

  [data-bb-provider-limits]:not([open]) > summary::after {
    content: "";
    display: block;
    inline-size: 24px;
    block-size: 3px;
    margin: 2px auto;
    border-radius: 2px;
    background: var(--muted-foreground);
  }

  [data-bb-provider-limits]:has(> summary:focus-visible) {
    outline: 2px solid var(--sidebar-primary, currentColor);
    outline-offset: -2px;
  }

  [data-bb-provider-limits] .bb-limit-provider + .bb-limit-provider {
    border-block-start: 1px solid var(--sidebar-border);
    margin-block-start: 7px;
    padding-block-start: 7px;
  }

  [data-bb-provider-limits] .bb-limit-provider-name {
    margin: 0;
    font-weight: 600;
  }

  [data-bb-provider-limits] .bb-limit-window {
    margin-block-start: 4px;
  }

  [data-bb-provider-limits] .bb-limit-line {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 6px;
    font-size: 11px;
  }

  [data-bb-provider-limits] .bb-limit-label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--muted-foreground);
  }

  [data-bb-provider-limits] .bb-limit-percent {
    flex: none;
    font-variant-numeric: tabular-nums;
  }

  [data-bb-provider-limits] .bb-limit-track {
    height: 4px;
    margin-block-start: 3px;
    overflow: hidden;
    border-radius: 4px;
    background-color: var(--sidebar-border);
  }

  [data-bb-provider-limits] .bb-limit-fill {
    display: block;
    height: 100%;
    border-radius: inherit;
    background-color: var(--sidebar-primary, var(--primary));
  }

  [data-bb-provider-limits] .bb-limit-note {
    display: block;
    margin-block-start: 2px;
    color: var(--muted-foreground);
    font-size: 10px;
  }

`;

function object(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null ? value as Record<string, unknown> : null;
}

function readTimestamp(value: unknown): string | null {
  return typeof value === "string" && Number.isFinite(Date.parse(value)) ? value : null;
}

function readWindow(input: unknown): UsageWindow | null {
  const value = object(input);
  if (!value ||
    typeof value.label !== "string" || typeof value.kind !== "string" ||
    typeof value.usedPercent !== "number" || !Number.isFinite(value.usedPercent) ||
    value.usedPercent < 0) {
    return null;
  }

  return {
    label: value.label,
    kind: value.kind,
    model: typeof value.model === "string" ? value.model : null,
    usedPercent: value.usedPercent,
    resetsAt: readTimestamp(value.resetsAt),
  };
}

function readUsage(payload: unknown): Usage {
  const envelope = object(payload);
  const usage = object(envelope?.result)?.providers;
  if (envelope?.ok !== true || !Array.isArray(usage)) {
    throw new Error("Invalid provider-limits response");
  }

  const output: Usage = new Map();
  for (const entry of usage) {
    const item = object(entry);
    const id = item?.providerId;
    const label = item?.label;
    if (!item || typeof id !== "string" || !id || typeof label !== "string" || !label) {
      continue;
    }

    const windows = Array.isArray(item.windows)
      ? item.windows.map(readWindow).filter((window): window is UsageWindow => window !== null)
      : [];
    if (windows.length > 0) output.set(id, { label, windows });
  }
  return output;
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const result = document.createElement(tag);
  result.className = className;
  if (text !== undefined) result.textContent = text;
  return result;
}

function windowLabel(window: UsageWindow): string {
  const model = window.model?.trim();
  let label = window.label;
  if (window.kind === "weekly") label = "Неделя";
  if (["five_hour", "five-hour", "fiveHour", "5h", "session"].includes(window.kind) || /^5\s*(hours?|h)\s*(limit)?$/i.test(label)) {
    label = "5 часов";
  }
  if (model && !label.toLowerCase().includes(model.toLowerCase())) {
    return `${label} · ${model}`;
  }
  return label;
}

const currentTimeFormat = new Intl.DateTimeFormat("ru", {
  hour: "2-digit",
  minute: "2-digit",
});

const futureTimeFormat = new Intl.DateTimeFormat("ru", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});

function formatTimestamp(timestamp: string): string {
  const value = new Date(timestamp);
  const today = new Date().toDateString() === value.toDateString();
  return (today ? currentTimeFormat : futureTimeFormat).format(value);
}

function renderWindow(provider: string, usage: UsageWindow): HTMLElement {
  const details = element("div", "bb-limit-window");
  const line = element("div", "bb-limit-line");
  const label = windowLabel(usage);
  const labelNode = element("span", "bb-limit-label", label);
  labelNode.title = label;
  const usedPercent = Math.round(usage.usedPercent);
  line.append(labelNode, element("span", "bb-limit-percent", `${usedPercent}%`));

  const track = element("div", "bb-limit-track");
  track.setAttribute("role", "progressbar");
  track.setAttribute("aria-label", `${provider} · ${label}`);
  track.setAttribute("aria-valuemin", "0");
  track.setAttribute("aria-valuemax", "100");
  track.setAttribute("aria-valuenow", String(Math.min(usedPercent, 100)));
  track.setAttribute("aria-valuetext", `Использовано ${usedPercent}%`);
  const fill = element("span", "bb-limit-fill");
  fill.style.width = `${Math.min(usage.usedPercent, 100)}%`;
  track.append(fill);
  details.append(line, track);

  if (usage.resetsAt !== null) {
    const time = element("time", "bb-limit-note", `Сброс ${formatTimestamp(usage.resetsAt)}`);
    time.dateTime = usage.resetsAt;
    details.append(time);
  }
  return details;
}

function renderProvider(id: string, { label, windows }: ProviderUsage): HTMLElement {
  const group = element("div", "bb-limit-provider");
  group.dataset.bbLimitProvider = id;
  group.append(element("p", "bb-limit-provider-name", label));
  for (const window of windows) group.append(renderWindow(label, window));
  return group;
}

export function mountProviderLimits(pluginId: string, signal: AbortSignal): () => void {
  const card = document.createElement("details");
  const storageKey = `${pluginId}.providerLimits.collapsed`;
  card.open = true;
  try {
    card.open = localStorage.getItem(storageKey) !== "true";
  } catch { /* Keep the in-session state when storage is unavailable. */ }
  const content = document.createElement("div");
  const summary = document.createElement("summary");
  summary.setAttribute("aria-label", "Лимиты провайдеров");
  card.append(summary, content);
  card.dataset.bbProviderLimits = "";
  card.setAttribute("aria-label", "Лимиты провайдеров");

  let anchor: Element | null = null;
  let listRoot: Element | null = null;
  let intersecting = false;
  let snapshot: Usage | null = null;
  let loadFailed = false;
  let fetchController: AbortController | null = null;
  let timer: number | undefined;
  let nextRefreshAt = 0;

  function render(): void {
    if (!snapshot?.size) {
      const message = loadFailed ? "Данные недоступны"
        : snapshot === null ? "Загрузка…" : "Нет данных о лимитах";
      content.replaceChildren(element("span", "bb-limit-note", message));
      return;
    }
    content.replaceChildren(...Array.from(snapshot, ([id, usage]) => renderProvider(id, usage)));
  }

  function canRefresh(): boolean {
    return !signal.aborted && document.visibilityState === "visible" &&
      card.open && card.isConnected && intersecting && !card.closest("[inert]");
  }

  async function refresh(): Promise<void> {
    const request = new AbortController();
    fetchController = request;

    try {
      const response = await fetch(`/api/v1/plugins/${encodeURIComponent(pluginId)}/rpc/getProviderLimits`, {
        method: "POST",
        mode: "same-origin",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: "{}",
        signal: AbortSignal.any([signal, request.signal, AbortSignal.timeout(60_000)]),
      });
      if (!response.ok) throw new Error("Provider limits unavailable");
      const latest = readUsage(await response.json());
      if (!signal.aborted && !request.signal.aborted) {
        snapshot = latest;
        loadFailed = false;
        render();
      }
    } catch {
      if (!signal.aborted && !request.signal.aborted) {
        snapshot = null;
        loadFailed = true;
        render();
      }
    } finally {
      fetchController = null;
      if (!request.signal.aborted) nextRefreshAt = Date.now() + refreshInterval;
      syncRefresh();
    }
  }

  function syncRefresh(): void {
    window.clearTimeout(timer);
    timer = undefined;
    if (!canRefresh()) {
      fetchController?.abort();
      return;
    }
    if (fetchController) return;
    const remaining = nextRefreshAt - Date.now();
    if (remaining > 0) {
      timer = window.setTimeout(syncRefresh, remaining);
    } else {
      void refresh();
    }
  }

  const viewportObserver = new IntersectionObserver(([entry]) => {
    intersecting = entry.isIntersecting;
    syncRefresh();
  });

  function syncMount(): void {
    if (!anchor?.isConnected) anchor = document.querySelector(scrollAreaSelector);
    listRoot = anchor?.querySelector(threadListSelector) ?? null;
    if (anchor && listRoot) {
      if (anchor.nextElementSibling !== card) anchor.after(card);
    } else {
      card.remove();
    }
    syncRefresh();
  }

  // BB can replace the scroll area or the list provider without reloading the app shell.
  const layoutObserver = new MutationObserver((records) => {
    const scrollArea = anchor;
    if (!scrollArea?.isConnected) {
      if (scrollArea || records.some(({ addedNodes }) => Array.from(addedNodes).some((node) =>
        node instanceof Element &&
        (node.matches(scrollAreaSelector) || node.querySelector(scrollAreaSelector) !== null)))) {
        syncMount();
      }
      return;
    }

    const needsMount = listRoot
      ? !scrollArea.contains(listRoot) || !listRoot.matches(threadListSelector) || scrollArea.nextElementSibling !== card
      : records.some((record) => scrollArea.contains(record.target));
    if (needsMount) {
      syncMount();
    } else if (records.some((record) => record.attributeName === "inert" && record.target.contains(card))) {
      syncRefresh();
    }
  });

  function onToggle(): void {
    try {
      localStorage.setItem(storageKey, String(!card.open));
    } catch { /* The disclosure still works for this session. */ }
    syncRefresh();
  }

  function onClick(event: MouseEvent): void {
    // The summary handles its own pointer and keyboard activation.
    if (event.target !== summary) card.open = !card.open;
  }

  card.addEventListener("click", onClick);
  card.addEventListener("toggle", onToggle);
  render();
  syncMount();
  viewportObserver.observe(card);
  layoutObserver.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["inert", "data-bb-plugin", "data-bb-plugin-root"],
  });
  document.addEventListener("visibilitychange", syncRefresh);

  return () => {
    card.removeEventListener("click", onClick);
    card.removeEventListener("toggle", onToggle);
    viewportObserver.disconnect();
    layoutObserver.disconnect();
    document.removeEventListener("visibilitychange", syncRefresh);
    window.clearTimeout(timer);
    fetchController?.abort();
    card.remove();
  };
}
