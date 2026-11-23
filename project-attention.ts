import { createElement, useEffect, useId, useMemo, useRef } from "react";
import {
  experimental_useSidebarThreads as useSidebarThreads,
  type PluginSidebarThread,
} from "@get-bb/plugin-sdk/app";

const foldersSelector = '[data-testid="app-sidebar-body"] :is([data-bb-plugin="attention-sidebar"], [data-bb-plugin="project-cards"]) [data-block="folders"]';
const headerSelector = ":scope > div > button[aria-expanded][aria-controls]";
const attentionAttribute = "data-bb-project-attention";

type AttentionThread = Pick<PluginSidebarThread,
  "projectId" | "isHidden" | "isArchived" | "hasPendingInteraction" | "indicator" | "queuedWork" | "isUnread">;

export function attentionProjects(threads: readonly AttentionThread[]): ReadonlySet<string> {
  const projects = new Set<string>();
  for (const thread of threads) {
    if (thread.isHidden || thread.isArchived) continue;
    if (
      thread.hasPendingInteraction || thread.indicator === "waiting-for-input" ||
      thread.indicator === "unread-error" || thread.indicator === "queued-failed" ||
      thread.queuedWork === "failed" || thread.indicator === "unread-success" || thread.isUnread
    ) {
      projects.add(thread.projectId);
    }
  }
  return projects;
}

function setDescription(button: Element, descriptionId: string, present: boolean): void {
  const previous = button.getAttribute("aria-describedby");
  const references = previous?.trim().split(/\s+/).filter(Boolean) ?? [];
  if (references.includes(descriptionId) === present) return;

  const updated = present
    ? [...references, descriptionId]
    : references.filter((reference) => reference !== descriptionId);
  if (updated.length === 0) {
    button.removeAttribute("aria-describedby");
  } else {
    button.setAttribute("aria-describedby", updated.join(" "));
  }
}

function containsFolders(node: Node): boolean {
  return node instanceof Element &&
    (node.matches(foldersSelector) || node.querySelector(foldersSelector) !== null);
}

function trackProjectCards(descriptionId: string) {
  let folders = document.querySelector(foldersSelector);
  let projects: ReadonlySet<string> = new Set();
  let highlighted = new Map<Element, Element>();

  function clearCard(card: Element, button: Element): void {
    card.removeAttribute(attentionAttribute);
    setDescription(button, descriptionId, false);
  }

  function syncCards(): void {
    const next = new Map<Element, Element>();
    for (const card of Array.from(folders?.children ?? [])) {
      const projectId = card.getAttribute("data-folder");
      if (projectId === null || !projects.has(projectId)) continue;

      const button = card.querySelector(headerSelector);
      if (button) next.set(card, button);
    }

    for (const [card, button] of highlighted) {
      if (next.get(card) !== button) clearCard(card, button);
    }
    for (const [card, button] of next) {
      if (highlighted.get(card) === button) continue;
      card.setAttribute(attentionAttribute, "");
      setDescription(button, descriptionId, true);
    }
    highlighted = next;
  }

  const observer = new MutationObserver((records) => {
    if (!folders?.isConnected || !folders.matches(foldersSelector)) {
      if (folders || records.some(({ target, type, addedNodes }) =>
        (type === "attributes" && containsFolders(target)) || Array.from(addedNodes).some(containsFolders))) {
        folders = document.querySelector(foldersSelector);
        syncCards();
      }
      return;
    }

    // Only shallow changes within the known folders container can replace a card or header.
    if (records.some(({ target }) =>
      target === folders || target.parentNode === folders || target.parentNode?.parentNode === folders)) {
      syncCards();
    }
  });

  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["data-bb-plugin", "data-block", "data-folder"],
  });

  return {
    update(next: ReadonlySet<string>): void {
      if (projects.size === next.size && [...next].every((id) => projects.has(id))) return;
      projects = next;
      syncCards();
    },
    dispose(): void {
      observer.disconnect();
      for (const [card, button] of highlighted) clearCard(card, button);
    },
  };
}

export function ProjectAttentionOverlay() {
  const { status, threads } = useSidebarThreads();
  const projects = useMemo(() => attentionProjects(status === "ready" ? threads : []), [status, threads]);
  const descriptionId = useId();
  const controller = useRef<ReturnType<typeof trackProjectCards> | null>(null);

  useEffect(() => {
    const tracker = trackProjectCards(descriptionId);
    controller.current = tracker;
    return () => {
      tracker.dispose();
      controller.current = null;
    };
  }, [descriptionId]);

  useEffect(() => {
    controller.current?.update(projects);
  }, [descriptionId, projects]);

  return createElement("span", { id: descriptionId, hidden: true }, "Есть треды, требующие внимания");
}
