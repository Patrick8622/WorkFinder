# 发布到 GitHub 清单

> 当前状态（2026-12-07）：已发布到 https://github.com/Patrick8622/WorkFinder ，`main` 与 `v0.1.0` 标签均已推送。以下是流程留档，后续发新版时照做即可。

## 一、上传前自检

```bash
cd F:\WorkFinder
git status --short          # 应为空
git ls-files | Select-String -Pattern "data/|profile/|\.env$|archive/|tools/"
```

上面第四条命令应该**没有任何输出**。如果出现了 `data/`、`profile/`、`.env`、`archive/`、`tools/`，说明忽略规则没生效，别推。

`.env` 里有你的 DeepSeek Key，`data/` 里有你的投递记录和岗位库，`profile/` 里有四个招聘网站的登录态 —— 这三样一旦推上去就是不可撤销的泄露。

## 二、创建仓库并推送

在 GitHub 新建仓库（**不要**勾选初始化 README，否则会冲突），然后：

```bash
cd F:\WorkFinder
git remote add origin https://github.com/<你的用户名>/WorkFinder.git
git branch -M main
git push -u origin main
```

已有 `upstream` 指向原作者仓库，方便以后 `git fetch upstream` 同步上游改动：

```bash
git fetch upstream
git log --oneline upstream/main -5
```

## 三、仓库信息填法

**About 描述（一句话）**

```
把 BOSS直聘/猎聘/前程无忧/智联 的搜索结果，变成「该投哪几条、为什么、差什么」的本地求职决策台。基于 mergedao/mcp-jobs 二创。
```

**Topics**

```
job-search  resume  llm  deepseek  mcp  web-scraping  career  nodejs  boss-zhipin  liepin  local-first
```

**网站**：可不填，或填 `http://127.0.0.1:8787`

## 四、开源归属（必须有）

已经在仓库里做好的：

| 位置 | 内容 |
|---|---|
| `NOTICE.md` | 上游项目名、作者 `mergedao`、仓库链接、ISC 许可、上游自身的 `diverseforest/mcp-jobs` 来源、本仓库改了哪些文件 |
| `README.md` 顶部 | 引用块致谢 + 链接到 NOTICE |
| `LICENSE` | 保留上游 `Copyright (c) 2025-2026 mergedao` 原文 |
| `git remote upstream` | 指向上游仓库 |
| 首个 commit message | 末尾写明 `Upstream:` 与 `Derived from:` |

如果 GitHub 仓库设置里有 "Include this repository in the fork network" 之类的选项，用它能把血缘关系显示在页面上；直接 fork 上游再改也可以，那样 GitHub 会自动标注 "forked from mergedao/mcp-jobs"，是最省事的归属方式。

## 五、打版本标签

```bash
cd F:\WorkFinder
git tag -a v0.1.0 -m "v0.1.0 首个可用版本：四平台采集 + AI 判断 + 简历诊断 + 投递台账 + 每日巡检"
git push origin v0.1.0
```

然后在 GitHub 的 Releases 页面用这个 tag 建一个 Release，正文可以直接贴下面的说明。

## 六、Release 说明模板

```markdown
## WorkFinder v0.1.0

本地求职决策台：多平台采集 → 规则预筛 → 大模型判断 → 看板筛选 → 投递台账 → 每日巡检。

### 主要能力
- BOSS直聘 / 猎聘 / 前程无忧 / 智联 四平台采集，城市编码按平台原生参数传递
- 每条岗位给出 强推 / 可试 / 别投 三档结论 + 理由 + 缺口 + 一句实话
- 简历上传（PDF/DOCX）10 秒内出诊断：定位、可行方向、硬伤、薪资定位、建议搜索词
- 投递台账：状态流转 + 时间线 + 备注
- 每日 08:30 自动巡检，只提示新出现的强推

### 已知限制
- 岗位正文在 CDP 下拿不到（平台反爬），判断只用结构化字段
- 不做自动投递，不绕过验证码
- 城市码表覆盖珠三角为主，其他城市回退全国检索

### 归属
本项目基于 [mergedao/mcp-jobs](https://github.com/mergedao/mcp-jobs)（ISC）二创，详见 NOTICE.md。
```

## 七、后续维护

- 上游更新：`git fetch upstream && git merge upstream/main`，注意 `src/platforms/` 的改动容易冲突
- 别把 `.env` 的示例值改成真实值再提交，`.env.example` 只放占位符
- 想加截图到 README，放 `docs/images/`，别直接引 `data/` 下的图（后者不进仓库）
