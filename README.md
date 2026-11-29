# Queue send indicator

[简体中文](README.zh.md)

While the agent is busy, an arrow above two stacked lines on **Send** means clicking will queue the draft.
Hold Cmd or Ctrl to switch the icon and mouse click to the complementary **Mod+Enter** action.
Release the key to restore the default action.
Keyboard shortcuts are unchanged, and the native tooltip still names the default action.

Requires the Web client on DeepSeek Harness `0.2.2-rc.5`.
Enable **Queue send indicator** in **Session Modular Improvement Plan**.
To install it on its own, run `pnpm install` in this checkout and choose the directory in **Plugins → Add plugin**.
Use one installation route so the plugin has only one entry.

## Screenshots

While the agent is busy, the queued message appears above the draft and the send button shows the queue icon.
The screenshots show the Chinese interface.

| | Light | Dark |
| --- | --- | --- |
| Composer during generation | ![Composer with a queued message and a queue icon on Send in the light theme](docs/assets/screenshots/main-light.png) | ![Composer with a queued message and a queue icon on Send in the dark theme](docs/assets/screenshots/main-dark.png) |

[Project documentation](docs/README.md)
