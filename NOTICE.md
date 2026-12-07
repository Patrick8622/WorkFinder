# 归属与致谢 / Attribution

## 上游项目

本仓库（WorkFinder）是下列开源项目的二次创作（fork / derivative work）：

- **mcp-jobs** — https://github.com/mergedao/mcp-jobs
  - 作者：**mergedao**（© 2025-2026）
  - 许可：ISC License
  - 上游说明其本身衍生自 `diverseforest/mcp-jobs`（ISC）

上游提供的是多平台职位采集服务（MCP Server）：BOSS直聘、猎聘、前程无忧、智联的搜索与字段收割、全站登录态复用、原站投递交接。本仓库的采集层直接使用并扩展了这部分代码。

## 本仓库新增

以下模块为二次创作新增，版权归本仓库作者：

- `mcp-jobs/workfinder/` — 应用层：采集编排（`scan.mjs`）、本地库（`store.mjs`）、规则预筛（`prescreen.mjs`）、模型判断（`prompt.mjs` / `judge.mjs` / `llm.mjs`）、简历解析与诊断（`resume.mjs`）、对话（`chat.mjs`）、投递台账（`apps.mjs`）、个人配置（`config.mjs`）、本地服务与页面（`server.mjs` / `public/index.html`）、每日巡检（`scripts/daily.mjs`）
- `mcp-jobs/src/core/cityCodes.ts` — 各平台原生城市编码表（实测所得）
- `mcp-jobs/src/core/cityScope.ts` — 城市兜底过滤
- `docs/`、`bin/`、README 与截图

## 对上游的修改

为适配本仓库目标，对上游源码做了以下改动（均保留原文风格与测试）：

| 文件 | 改动 |
|---|---|
| `src/core/cityScope.ts` | 新增：三态城市判定（在城内 / 城外 / 未知）+ 聚合层过滤 |
| `src/core/cityCodes.ts` | 新增：智联 `jl`、前程无忧 `jobArea`、猎聘 `dqs` 城市码 |
| `src/platforms/zhaopin.ts` | `jl` 由中文城市名改为数字城市码 |
| `src/platforms/job51.ts` | 签名查询与兜底页拼 `jobArea`，支持城市级检索 |
| `src/platforms/liepin.ts` | 支持 `dqs` 城市码；registry 透传 `city` |
| `src/platforms/registry.ts` | 猎聘搜索函数接收 `city` |
| `src/index.ts` | 统一城市过滤，输出 `droppedOutOfCity` / `cityVerified` |
| `src/mcp.ts` | 首行 `import 'dotenv/config'`，让 `.env` 生效 |
| `test/searchSources.test.cjs` | 断言随城市语义调整 |

## 许可

ISC。使用、修改、再分发时请保留上游版权声明（见 `LICENSE`）与本文件。

再次感谢 **mergedao** 与 **diverseforest** 的开源工作。
