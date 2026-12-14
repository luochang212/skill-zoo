import { basePath } from '../lib/paths';

export type Lang = 'en' | 'zh';

export const messages = {
  "menu-label": { "zh": "菜单", "en": "Menu" },
  "close-label": { "zh": "关闭", "en": "Close" },
  "agents-label": { "zh": "支持的编程助手", "en": "Supported coding agents" },
  "atlas-label": { "zh": "架构决策图谱", "en": "Decision atlas" },
  "hero-subtitle": {
    "zh": "为 AI 编程助手打造的 Skill 桌面管理工具",
    "en": "Desktop skill manager for AI coding assistants"
  },
  "scroll": {
    "zh": "向下浏览",
    "en": "Scroll"
  },
  "arch-eyebrow": {
    "zh": "架构",
    "en": "Architecture"
  },
  "arch-title": {
    "zh": "技术架构",
    "en": "Technical Architecture"
  },
  "arch-lead": {
    "zh": "三层结构：React 前端通过 Tauri IPC 与 Rust 后端通信。前端零文件系统、零网络访问，所有交互走类型化 Rust 命令；后端管理文件系统与外部服务。",
    "en": "Three-layer structure: React frontend communicates with Rust backend via Tauri IPC. Zero filesystem and network access from the frontend. All interactions go through typed Rust commands; the backend manages filesystem and external services."
  },
  "stat-platforms": {
    "zh": "桌面平台",
    "en": "Desktop Platforms"
  },
  "stat-langs": {
    "zh": "平台语言 (TS + Rust)",
    "en": "Languages (TS + Rust)"
  },
  "stat-agents": {
    "zh": "编程工具类型支持",
    "en": "Coding Agent Types"
  },
  "stat-shell": {
    "zh": "外部 shell 依赖",
    "en": "External Shell Deps"
  },
  "feat-eyebrow": {
    "zh": "功能",
    "en": "Features"
  },
  "feat-title": {
    "zh": "功能体系",
    "en": "Feature System"
  },
  "feat-lead": {
    "zh": "覆盖 Skill 的完整生命周期，从发现、安装到编辑、维护。6 大功能模块提供完整管理体验。",
    "en": "Covering the full Skill lifecycle: discover, install, edit, and maintain. Six modules for a complete management experience."
  },
  "feat-discover": {
    "zh": "发现与浏览",
    "en": "Discover & Browse"
  },
  "feat-discover-d": {
    "zh": "按关键词搜索技能，浏览社区热门与趋势榜单，或从精选仓库开始探索。粘贴 GitHub 子目录链接，可直接定位该目录中的技能。",
    "en": "Search by keyword, browse popular and trending community skills, or start with a curated repository. Paste a GitHub folder URL to jump straight to the skills in that folder."
  },
  "feat-install": {
    "zh": "仓库详情与安装",
    "en": "Repo Details & Install"
  },
  "feat-install-d": {
    "zh": "安装前预览 SKILL.md，可按文件夹批量选择技能和目标编程工具。已安装状态和同名冲突会在安装前显示。",
    "en": "Preview SKILL.md before installing. Select skills by folder and choose which coding agents to install them for. See installed skills and name conflicts up front."
  },
  "feat-local": {
    "zh": "本地 Skill 管理",
    "en": "Local Skill Management"
  },
  "feat-local-d": {
    "zh": "按编程工具或仓库筛选技能，支持收藏、归档、批量操作和一致性检查。可集中更新来自 GitHub 的技能。",
    "en": "Filter by agent or repo. Star, archive, and check skills for inconsistencies. Update GitHub skills in one place."
  },
  "feat-editor": {
    "zh": "Skill 编辑器",
    "en": "Skill Editor"
  },
  "feat-editor-d": {
    "zh": "新建 Skill，或从文件树打开现有的 SKILL.md 和辅助文件。分屏编辑时，可以同步查看 Markdown 预览。",
    "en": "Create a skill from scratch or open an existing SKILL.md and its supporting files from the file tree. Use split view to edit alongside a live Markdown preview."
  },
  "feat-translation": {
    "zh": "技能翻译",
    "en": "Skill Translation"
  },
  "feat-translation-d": {
    "zh": "配置 AI 模型后，可按需将技能内容翻译成你选择的语言。阅读时可以切回原文，已生成的译文也可从缓存中再次打开。",
    "en": "Configure an AI model to translate skill content into your chosen language on demand. Switch back to the original while reading, or reopen a cached translation later."
  },
  "feat-settings": {
    "zh": "使用习惯",
    "en": "Skill Usage"
  },
  "feat-settings-d": {
    "zh": "按编程工具回顾最近一周或一月的技能调用，查看使用趋势和技能排名，了解哪些技能最常用。",
    "en": "Review the past week or month of skill usage for a supported coding agent. Explore usage trends and rankings to see which skills you use most."
  },
  "design-eyebrow": {
    "zh": "设计哲学",
    "en": "Design Philosophy"
  },
  "design-title": {
    "zh": "核心产品设计决策",
    "en": "Core Design Decisions"
  },
  "design-lead": {
    "zh": "三项核心原则定义了 Skill Zoo 的架构方向与实现边界。",
    "en": "Three core principles define Skill Zoo's architectural direction and implementation boundaries."
  },
  "d1-title": {
    "zh": "文件系统是唯一的真实来源",
    "en": "Filesystem is the single source of truth"
  },
  "d1-desc": {
    "zh": "缓存从文件系统重建，而非反过来。用户拖入文件夹即发现，rm 即感知。notify crate 实时监听变化，1.5 秒防抖后自动重建缓存并推送事件至前端。",
    "en": "Cache is rebuilt from filesystem, not the other way around. Drag in a folder to discover, rm to remove. The notify crate watches for changes, rebuilds cache after 1.5s debounce, and pushes events to the frontend."
  },
  "d2-title": {
    "zh": "集中存放，共享文件",
    "en": "Shared Skill Files"
  },
  "d2-desc": {
    "zh": "从 GitHub 安装的技能集中存放在 ~/.agents/skills/。已有的本地技能留在原目录。为其他编程工具启用技能时，Skill Zoo 创建目录链接，让各工具使用同一份文件。",
    "en": "Skills installed from GitHub live in ~/.agents/skills/. Existing local skills stay in their original folders. Skill Zoo creates directory links so enabled coding agents share the same files."
  },
  "d3-title": {
    "zh": "Tauri IPC 是唯一桥梁",
    "en": "Tauri IPC is the only bridge"
  },
  "d3-desc": {
    "zh": "前端零文件系统访问、零 GitHub API 调用、零 git 执行。所有外部交互通过类型化 Rust Tauri 命令完成。路径遍历严格验证，拒绝绝对路径与父目录引用。",
    "en": "Zero filesystem access, zero GitHub API calls, zero git execution from the frontend. All external interaction goes through typed Rust Tauri commands. Path traversal is strictly validated, and absolute paths and parent directory references are rejected."
  },
  "ux-eyebrow": {
    "zh": "用户体验",
    "en": "User Experience"
  },
  "ux-title": {
    "zh": "用户体验优化",
    "en": "UX Optimizations"
  },
  "ux-lead": {
    "zh": "下载时可以继续工作，加载时能看清进度，本地文件一有变化就会同步到界面。",
    "en": "Keep working while repositories download, see what is loading, and get local file changes reflected in the app automatically."
  },
  "ux-tasks-title": {
    "zh": "仓库在后台加载",
    "en": "Repository Loading in the Background"
  },
  "ux-tasks-desc": {
    "zh": "打开大型 GitHub 仓库后，可以切回本地技能库继续工作。顶部的任务菜单会显示下载进度和当前阶段，你可以随时取消，也可以在完成后从菜单回到仓库。",
    "en": "Open a large GitHub repository and switch back to your local library while it loads. The task menu shows download progress and the current stage. Cancel a load in progress or return to the repository from the menu when it is ready."
  },
  "ux-cache-title": {
    "zh": "多级缓存策略",
    "en": "Multi-level Caching"
  },
  "ux-cache-desc": {
    "zh": "ZIP 24h TTL、SHA-256 按 mtime 缓存、React Query staleTime/gcTime，层层减少不必要网络请求。",
    "en": "ZIP 24h TTL, SHA-256 cache by mtime, and React Query staleTime/gcTime form layers of caching to reduce unnecessary network requests."
  },
  "ux-skeleton-title": {
    "zh": "精确骨架屏",
    "en": "Precise Skeleton Screens"
  },
  "ux-skeleton-desc": {
    "zh": "本地页和设置页加载时用与真实布局对应的占位，内容就绪后可直接接续操作。",
    "en": "The local library and settings use placeholders that follow the actual layouts, so controls appear where you expect them once loading finishes."
  },
  "ux-sync-title": {
    "zh": "文件系统实时同步",
    "en": "Real-time FS Sync"
  },
  "ux-sync-desc": {
    "zh": "后端 notify crate 监听文件变化，1.5s 防抖后推送 events。用户在终端修改 Skill 文件后无需手动刷新。",
    "en": "Backend notify crate watches file changes, pushes events after 1.5s debounce. No manual refresh needed after editing skill files in the terminal."
  },
  "ux-min-title": {
    "zh": "最低可见时长",
    "en": "Minimum Visible Duration"
  },
  "ux-min-desc": {
    "zh": "重新扫描的加载状态经过稳定处理，避免一闪而过，让每次操作都有清晰的反馈。",
    "en": "Rescan loading states are stabilized to avoid flickers, so every operation gives clear feedback."
  },
  "agents-eyebrow": {
    "zh": "生态",
    "en": "Ecosystem"
  },
  "agents-title": {
    "zh": "覆盖主流 Coding Agent",
    "en": "Across Major Coding Agents"
  },
  "agents-lead": {
    "zh": "从 CLI 到 IDE，从终端到桌面，覆盖主流 AI 编程工具。",
    "en": "From CLI to IDE, and from terminal to desktop, we cover the full spectrum of AI coding tools."
  },
  "overview-eyebrow": {
    "zh": "产品概览 · 2026",
    "en": "Product Overview · 2026"
  },
  "overview-lead": {
    "zh": "为 AI 编程助手打造的 Skill 桌面管理工具，覆盖发现、安装、编辑到维护的完整工作流。基于 Tauri v2 构建，轻量、本地优先、安全。",
    "en": "Desktop skill manager for AI coding assistants, covering the full workflow from discovery and installation to editing and maintenance. Built on Tauri v2, which keeps it lightweight, local-first, and secure."
  },
  "screenshot-local": {
    "zh": "本地技能库，显示编程工具筛选、收藏、归档和仓库",
    "en": "Local skill library with agent filters, favorites, archives, and repositories"
  },
  "screenshot-discover": {
    "zh": "发现页，显示推荐横幅和精选仓库",
    "en": "Discover view with featured banners and curated repositories"
  },
  "screenshot-editor": {
    "zh": "技能编辑器，显示文件树和分屏 Markdown 预览",
    "en": "Skill editor with a file tree and split Markdown preview"
  },
  "dl-download": {
    "zh": "下载",
    "en": "Download"
  },
  "dl-source": {
    "zh": "查看源码",
    "en": "View Source"
  },
  "install-title": {
    "zh": "安装 Skill Zoo",
    "en": "Installing Skill Zoo"
  },
  "install-os-macos": {
    "zh": "macOS",
    "en": "macOS"
  },
  "install-os-windows": {
    "zh": "Windows",
    "en": "Windows"
  },
  "install-os-linux": {
    "zh": "Linux",
    "en": "Linux"
  },
  "install-retry": {
    "zh": "下载未开始？",
    "en": "Download didn't start?"
  },
  "install-manual-click": {
    "zh": "点此手动下载",
    "en": "Click here"
  },
  "install-all-releases": {
    "zh": "在 GitHub 查看所有版本",
    "en": "View all releases on GitHub"
  },
  "install-mac-step1": {
    "zh": "确认系统为 macOS 14 或更新版本，打开下载的 <code>.dmg</code> 文件",
    "en": "On macOS 14 or later, open the downloaded <code>.dmg</code> file"
  },
  "install-mac-step2": {
    "zh": "将 <strong>Skill Zoo</strong> 拖入 <code>Applications</code> 文件夹",
    "en": "Drag <strong>Skill Zoo</strong> into the <code>Applications</code> folder"
  },
  "install-mac-step3": {
    "zh": "首次打开：若提示「无法验证开发者」，请在 Finder 中右键 (或 Ctrl-单击) 选择<strong>打开</strong>，然后再次点击打开",
    "en": "First launch: if you see \"unidentified developer\", <strong>right-click</strong> (or Ctrl-click) the app in Finder, select <strong>Open</strong>, then click Open again"
  },
  "install-mac-alt-title": {
    "zh": "或通过 Homebrew 安装",
    "en": "Or install via Homebrew"
  },
  "install-win-step1": {
    "zh": "运行下载的 <code>.exe</code> 安装程序",
    "en": "Run the downloaded <code>.exe</code> installer"
  },
  "install-win-step2": {
    "zh": "按安装向导完成安装",
    "en": "Follow the installation wizard"
  },
  "install-win-step3": {
    "zh": "若 SmartScreen 警告，点击「更多信息」→「仍要运行」",
    "en": "If SmartScreen warns, click <strong>More info</strong> → <strong>Run anyway</strong>"
  },
  "install-win-alt-title": {
    "zh": "或使用便携版",
    "en": "Or use the portable version"
  },
  "install-win-alt-desc": {
    "zh": "下载便携版 .zip，解压到任意文件夹，双击 <code>skill-zoo.exe</code> 即可运行，无需安装。",
    "en": "Download the portable .zip, extract anywhere, and run <code>skill-zoo.exe</code> with no installation needed."
  },
  "install-linux-step1": {
    "zh": "下载与你 CPU 架构匹配的 <code>AppImage</code> 文件",
    "en": "Download the <code>AppImage</code> file for your CPU architecture"
  },
  "install-linux-step2": {
    "zh": "运行 <code>chmod +x Skill-Zoo-*-Linux-*.AppImage</code> 添加可执行权限",
    "en": "Run <code>chmod +x Skill-Zoo-*-Linux-*.AppImage</code> to make it executable"
  },
  "install-linux-step3": {
    "zh": "双击 AppImage，或在终端中执行它",
    "en": "Double-click the AppImage, or run it from your terminal"
  },
  "install-linux-alt-title": {
    "zh": "Linux 下载选项",
    "en": "Linux download options"
  },
  "install-linux-alt-desc": {
    "zh": "提供 x86_64 和 ARM64 AppImage；Debian 系发行版也可安装对应的 .deb 包。",
    "en": "x86_64 and ARM64 AppImages are available. Debian-based distributions can alternatively install the matching .deb package."
  },
  "demo-discover": { "zh": "发现", "en": "Discover" },
  "demo-local": { "zh": "本地", "en": "Local" },
  "demo-settings": { "zh": "设置", "en": "Settings" },
  "demo-skills": { "zh": "技能", "en": "Skills" },
  "demo-all": { "zh": "全部", "en": "All" },
  "demo-favorites": { "zh": "收藏", "en": "Favorites" },
  "demo-mine": { "zh": "我的", "en": "Mine" },
  "demo-archive": { "zh": "归档", "en": "Archive" },
  "demo-unassigned": { "zh": "Unassigned", "en": "Unassigned" },
  "demo-repos": { "zh": "仓库", "en": "Repositories" },
  "demo-search": { "zh": "搜索已安装技能…", "en": "Search installed skills\u2026" },
  "demo-grid": { "zh": "网格视图", "en": "Grid view" },
  "demo-list": { "zh": "列表视图", "en": "List view" },
  "demo-empty": { "zh": "没有匹配的技能", "en": "No matching skills" },
  "cta-title": {
    "zh": "准备好整理你的技能库了吗？",
    "en": "Ready to organize your skill library?"
  },
  "cta-desc": {
    "zh": "支持 Claude Code、Codex、Cursor、OpenCode 等 20 多款编程工具，也可添加自定义工具。通过桌面 App、npm CLI 或本地 Web UI，管理同一份技能文件。",
    "en": "Supports 20+ coding agents including Claude Code, Codex, Cursor, and OpenCode, plus custom agents. Manage the same skill files through the desktop app, npm CLI, or local Web UI."
  },
  "meta-title": {
    "zh": "Skill Zoo · 产品概览",
    "en": "Skill Zoo · Product Overview"
  },
  "meta-description": {
    "zh": "发现、安装、编辑和维护 AI 编程助手的 Skill。Skill Zoo 支持 20 多款编程工具，提供本地技能管理、归档与更新。",
    "en": "Discover, install, edit, and maintain skills for 20+ AI coding agents. Skill Zoo brings local skill management, archives, and updates to your desktop."
  }
} as const;

export type UiKey = keyof typeof messages;

export function useTranslations(lang: Lang) {
  return (key: UiKey): string => messages[key][lang];
}

export function langPath(lang: Lang) {
  return basePath + (lang === 'zh' ? 'zh/' : '');
}
