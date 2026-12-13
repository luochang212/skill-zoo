<div align="right">
  <a title="English" href="README.md"><img src="https://img.shields.io/badge/-English-A31F34?style=for-the-badge" alt="English" /></a>
  <a title="简体中文" href="README_zh-CN.md"><img src="https://img.shields.io/badge/-%E7%AE%80%E4%BD%93%E4%B8%AD%E6%96%87-545759?style=for-the-badge" alt="简体中文"></a>
  <a title="Türkçe" href="README_tr.md"><img src="https://img.shields.io/badge/-T%C3%BCrk%C3%A7e-0e7490?style=for-the-badge" alt="Türkçe" /></a>
</div>

# Skill Zoo

[![Release](https://img.shields.io/github/v/release/luochang212/skill-zoo?style=flat-square&color=0e7490)](https://github.com/luochang212/skill-zoo/releases)
[![Downloads](https://img.shields.io/github/downloads/luochang212/skill-zoo/total?style=flat-square&color=0e7490)](https://github.com/luochang212/skill-zoo/releases)
[![Platform](https://img.shields.io/badge/platform-macOS%20%7C%20Windows%20%7C%20Linux-0e7490?style=flat-square)]()
[![License](https://img.shields.io/badge/license-MIT-0e7490?style=flat-square)](LICENSE)
[![zread](https://img.shields.io/badge/%E2%80%8B-zread-0e7490?style=flat-square&logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyB3aWR0aD0iMTYiIGhlaWdodD0iMTYiIHZpZXdCb3g9IjAgMCAxNiAxNiIgZmlsbD0ibm9uZSIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj4KPHBhdGggZD0iTTQuOTYxNTYgMS42MDAxSDIuMjQxNTZDMS44ODgxIDEuNjAwMSAxLjYwMTU2IDEuODg2NjQgMS42MDE1NiAyLjI0MDFWNC45NjAxQzEuNjAxNTYgNS4zMTM1NiAxLjg4ODEgNS42MDAxIDIuMjQxNTYgNS42MDAxSDQuOTYxNTZDNS4zMTUwMiA1LjYwMDEgNS42MDE1NiA1LjMxMzU2IDUuNjAxNTYgNC45NjAxVjIuMjQwMUM1LjYwMTU2IDEuODg2NjQgNS4zMTUwMiAxLjYwMDEgNC45NjE1NiAxLjYwMDFaIiBmaWxsPSIjZmZmIi8%2BCjxwYXRoIGQ9Ik00Ljk2MTU2IDEwLjM5OTlIMi4yNDE1NkMxLjg4ODEgMTAuMzk5OSAxLjYwMTU2IDEwLjY4NjQgMS42MDE1NiAxMS4wMzk5VjEzLjc1OTlDMS42MDE1NiAxNC4xMTM0IDEuODg4MSAxNC4zOTk5IDIuMjQxNTYgMTQuMzk5OUg0Ljk2MTU2QzUuMzE1MDIgMTQuMzk5OSA1LjYwMTU2IDE0LjExMzQgNS42MDE1NiAxMy43NTk5VjExLjAzOTlDNS42MDE1NiAxMC42ODY0IDUuMzE1MDIgMTAuMzk5OSA0Ljk2MTU2IDEwLjM5OTlaIiBmaWxsPSIjZmZmIi8%2BCjxwYXRoIGQ9Ik0xMy43NTg0IDEuNjAwMUgxMS4wMzg0QzEwLjY4NSAxLjYwMDEgMTAuMzk4NCAxLjg4NjY0IDEwLjM5ODQgMi4yNDAxVjQuOTYwMUMxMC4zOTg0IDUuMzEzNTYgMTAuNjg1IDUuNjAwMSAxMS4wMzg0IDUuNjAwMUgxMy43NTg0QzE0LjExMTkgNS42MDAxIDE0LjM5ODQgNS4zMTM1NiAxNC4zOTg0IDQuOTYwMVYyLjI0MDFDMTQuMzk4NCAxLjg4NjY0IDE0LjExMTkgMS42MDAxIDEzLjc1ODQgMS42MDAxWiIgZmlsbD0iI2ZmZiIvPgo8cGF0aCBkPSJNNCAxMkwxMiA0TDQgMTJaIiBmaWxsPSIjZmZmIi8%2BCjxwYXRoIGQ9Ik00IDEyTDEyIDQiIHN0cm9rZT0iI2ZmZiIgc3Ryb2tlLXdpZHRoPSIxLjUiIHN0cm9rZS1saW5lY2FwPSJyb3VuZCIvPgo8L3N2Zz4K&logoColor=ffffff)](https://zread.ai/luochang212/skill-zoo)
[![CI](https://github.com/luochang212/skill-zoo/actions/workflows/build.yml/badge.svg)](https://github.com/luochang212/skill-zoo/actions)

![app-screenshot](docs/header-image.webp)

本地 Agent Skills 管理工具：发现、安装、管理 Claude Code、Codex、Cursor、Hermes、OpenClaw、Pi 等 AI 编程工具的技能。

## ✨ 技术栈

| 层级 | 技术 |
|------|------|
| 前端 | React 19 + TypeScript 7 + Vite 8 |
| 后端 | Rust（Tauri v2） |
| 样式 | Tailwind CSS 4 + shadcn/ui |
| 状态 | TanStack React Query |
| 动画 | Framer Motion |
| 国际化 | i18next |
| 代码检查 | oxlint + clippy |
| 格式化 | oxfmt + cargo fmt |
| 测试 | Vitest + Rust tests |
| 包管理 | Bun |

## 🚀 功能

- **探索发现**：搜索并下载 GitHub 上的技能（可粘贴 `owner/name`；带 `/` 的分支名不会从粘贴的 URL 中解析）
- **更新技能**：将技能更新到 GitHub 仓库上的最新版本
- **创作技能**：内置 Markdown 编辑器，随时随地创建技能
- **批量操作**：批量安装、删除、合并重复技能
- **安全审计**：展示来自 skills.sh 社区的审计评分
- **一致性检查**：主动检测三种不一致情形，提醒用户修复问题
- **技能归档**：将技能转到归档区暂存，降低上下文负担
- **技能翻译**：用 AI 将技能内容翻译成阅读语言，可选模型并缓存译文
- **常用指令**：把常用的技能指令放进托盘菜单，点击即复制
- **使用习惯**：回顾技能的历史使用情况
- **CLI + WUI**：为 Coding Agent 与普通用户都提供 Skill Zoo 的控制入口

## 🙌 CLI

当你希望从编程工具、终端或自动化脚本中管理 Skill Zoo 时，可以安装 npm CLI：

```bash
npm i -g skill-zoo
skill-zoo --help

skill-zoo list           # 列出已安装技能
skill-zoo doctor fix     # 诊断并修复常见问题
skill-zoo wui            # 启动本地 Web 管理界面
```

参考：[Skill Zoo CLI](https://www.npmjs.com/package/skill-zoo)

## 📦 安装

从 [Releases](https://github.com/luochang212/skill-zoo/releases) 下载最新版安装包。

### macOS

1. 下载 `.dmg` 文件（需要 macOS 14 或更高版本）。
2. 打开后将 `skill-zoo.app` 拖入 `Applications` 文件夹。

### Windows

1. 下载 `.exe` 安装包。
2. 运行安装包。安装程序会自动创建快捷方式并支持自动更新。

**注意：** 如果 SmartScreen 弹出警告，点击 **“更多信息”**，然后点击 **“仍要运行”**。

### Linux

下载与你 CPU 架构匹配的 AppImage，然后运行：

```bash
chmod +x Skill-Zoo-*-Linux-*.AppImage
./Skill-Zoo-*-Linux-*.AppImage
```

## 😇 信任与安全

- **代码可见**：全部源码开源，构建过程由 GitHub Actions 自动完成，任何人都可以审计
- **按需联网**：不后台轮询，只在用户主动触发操作时请求外部 API（GitHub、skills.sh 与你配置的翻译模型）；例外是应用自身的更新检查（存在缓存更新时启动检查一次，设置页内每日最多一次）
- **操作经你确认**：所有涉及真实文件的操作（删除、移动、覆盖）都会弹出确认，由你拍板

## 💡 贡献代码

开发者请参考 [docs/development.md](docs/development.md)。

发现 bug 或有新功能想法？欢迎提交 [Issue](https://github.com/luochang212/skill-zoo/issues)，也欢迎直接发 Pull Request。

## 📜 开源协议

[MIT](LICENSE)
