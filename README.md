# Project Cards

Project Cards gives the BB thread sidebar collapsible project cards with nested threads, per-project archives, and provider usage limits.

## Install from source

Requires BB 0.50.1 or later. With npm and the BB CLI available, run these commands from the plugin directory:

```sh
npm ci
bb plugin install .
```

In BB, open **Settings → Appearance → Sidebar thread list** and select **Карточки проектов** (Project Cards). The plugin's sidebar labels are in Russian.

## Use the sidebar

- Each card contains the project's thread tree. Expand or collapse branches, pin a project to move it above unpinned projects, or use BB's thread menu to pin a thread among its siblings.
- Click **+** to open BB's new-thread flow for that project. Use **Архив** (Archive) to show archived threads in the same tree.
- **Ждут вас** (Waiting for you) and **В работе** (In progress) link to threads across projects. A highlighted count marks a project with threads that need attention.
- The optional usage panel below the list shows used percentages and reset times when available for providers that report limits through BB on its primary host. BB handles provider setup and sign-in.

With BB's built-in **Thread list**, select **Organize → By project** to apply card styling to its project groups.

## Development

```sh
npm run typecheck
bb plugin build .
```

## License and credit

Project Cards is available under the [MIT License](LICENSE). The project sidebar incorporates code from [Attention sidebar by nosenss](https://github.com/nosenss/bb-plugin-attention-sidebar), which retains its [MIT notice](sidebar/LICENSE).
