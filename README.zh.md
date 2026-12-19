# 排队发送提示

[English](README.md)

智能体运行时，发送按钮显示「上箭头加两道横线」就表示点击会把草稿加入队列。
按住 Cmd 或 Ctrl 时，图标、悬停提示和鼠标点击同步切换为 **Mod+Enter** 的互补动作。
松开修饰键后恢复默认动作和原生提示，快捷键保持不变。

需要 DeepSeek Harness `0.2.2-rc.5` 的 Web 客户端。
在会话模块化改良计划中启用 **排队发送提示** 即可。
若要单独安装，在源码目录运行 `pnpm install` 后，从 **插件 → 添加插件** 选择此目录。
两种安装方式任选其一。

## 实拍截图

智能体运行时，已排队的消息位于草稿上方，发送按钮显示排队图标。

**生成中的输入框**

<picture> <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/main-dark.png"> <img
width="697" alt="输入框上方的已排队消息与发送按钮上的排队图标" src="docs/assets/screenshots/main-light.png"> </picture>

[项目文档](docs/README.md)
