import { definePluginApp } from "@get-bb/plugin-sdk/app";
import { AttentionThreadList } from "./sidebar/components/thread-list";
import { ProjectAttentionOverlay } from "./project-attention";
import { mountProviderLimits, providerLimitsStyles } from "./provider-limits";

const projectCardStyles = `
  /* The built-in Thread list already spaces its project groups. */
  [data-bb-plugin="thread-list"] [data-sidebar-visibility-group^="project:"] > [data-sidebar-sticky-project-item][data-sidebar-project-id],
  :is([data-bb-plugin="attention-sidebar"], [data-bb-plugin="project-cards"]) [data-block="folders"] > [data-folder],
  :is([data-bb-plugin="attention-sidebar"], [data-bb-plugin="project-cards"]) :is([data-block="attention"], [data-block="working"]) {
    --project-cards-background: color-mix(in oklab, var(--sidebar) 55%, var(--card) 45%);
    min-inline-size: 0;
    padding: 2px;
    border: 1px solid var(--sidebar-border);
    border-radius: 10px;
    background-color: var(--sidebar);
    background-color: var(--project-cards-background);
  }

  :is([data-bb-plugin="attention-sidebar"], [data-bb-plugin="project-cards"]) :is([data-block="attention"], [data-block="working"]) {
    padding: 1px;
    border-width: 2px;
    border-color: color-mix(in oklab, var(--sidebar-border) 97%, black);
    background-color: oklch(from var(--project-cards-background) calc(l + 0.02) c h);
  }

  /* Keep native sticky headers opaque as rows scroll underneath. */
  [data-bb-plugin="thread-list"] [data-sidebar-visibility-group^="project:"]
    > [data-sidebar-sticky-project-item][data-sidebar-project-id]
    > [data-sidebar-sticky-group]
    > [data-sidebar-sticky-tier="label"][data-sidebar="group-label"] {
    background-color: var(--sidebar);
    background-color: color-mix(in oklab, var(--sidebar) 65%, var(--sidebar-accent) 35%);
  }

  :is([data-bb-plugin="attention-sidebar"], [data-bb-plugin="project-cards"]) [data-block="folders"] {
    gap: 8px;
  }

  :is([data-bb-plugin="attention-sidebar"], [data-bb-plugin="project-cards"]) [data-block="folders"] > [data-folder]
    > div > button[aria-expanded][aria-controls] {
    font-weight: 600;
  }

  :is([data-bb-plugin="attention-sidebar"], [data-bb-plugin="project-cards"]) [data-block="folders"] > [data-folder]
    > div > button[aria-expanded][aria-controls] > span.truncate {
    flex: 1;
    min-inline-size: 0;
    text-align: start;
  }

  :is([data-bb-plugin="attention-sidebar"], [data-bb-plugin="project-cards"]) [data-block="folders"] > [data-folder]
    > div > button[aria-expanded][aria-controls] > span.ml-auto {
    margin-inline: 0;
  }

  :is([data-bb-plugin="attention-sidebar"], [data-bb-plugin="project-cards"]) [data-block="folders"] > [data-folder]
    > div > button[aria-expanded][aria-controls] > span.ml-auto:empty {
    display: none;
  }

  :is([data-bb-plugin="attention-sidebar"], [data-bb-plugin="project-cards"]) [data-block="folders"] > [data-folder]
    > div :is(button[aria-expanded][aria-controls] > span.tabular-nums, [data-bb-project-thread-count]) {
    order: 1;
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    block-size: 16px;
    min-inline-size: 18px;
    padding-inline: 5px;
    border-radius: 999px;
    background-color: var(--sidebar-accent);
    color: var(--sidebar-accent-foreground);
    font-size: 10px;
    line-height: 1;
  }

  :is([data-bb-plugin="attention-sidebar"], [data-bb-plugin="project-cards"]) [data-block="folders"] > [data-folder][data-bb-project-attention]
    > div :is(button[aria-expanded][aria-controls] > span.tabular-nums, [data-bb-project-thread-count]) {
    background-color: color-mix(in oklab, var(--warning, var(--sidebar-primary)) 30%, var(--sidebar-accent));
    box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--warning, var(--sidebar-primary)) 55%, transparent);
    color: var(--sidebar-foreground);
  }
`;

export default definePluginApp((app) => {
  app.slots.experimental_threadList({
    id: "attention",
    title: "Карточки проектов",
    description: "Работающие треды и архив внутри карточек проектов.",
    component: AttentionThreadList,
  });

  app.slots.experimental_appOverlay({
    id: "project-attention",
    component: ProjectAttentionOverlay,
  });

  app.contentScripts.register({
    id: "project-cards",
    mount() {
      // Bundled plugin styles are scoped to the plugin's own DOM. This
      // stylesheet targets the two existing sidebar list providers.
      const stylesheet = document.createElement("style");
      stylesheet.dataset.bbProjectCards = "";
      stylesheet.textContent = projectCardStyles + providerLimitsStyles;
      document.head.append(stylesheet);
      return () => stylesheet.remove();
    },
  });

  app.contentScripts.register({
    id: "provider-limits",
    mount({ pluginId, signal }) {
      return mountProviderLimits(pluginId, signal);
    },
  });
});
