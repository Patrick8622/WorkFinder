# WorkFinder

**把招聘网站上的一堆岗位，变成「该投哪几条、为什么、差什么」的本地求职决策台。**
A local, LLM-assisted job-hunting workspace: aggregate jobs from BOSS直聘 / 猎聘 / 前程无忧 / 智联, judge each one against your resume, and keep a ledger of what you applied to.

> 本项目基于开源项目 [mergedao/mcp-jobs](https://github.com/mergedao/mcp-jobs)（ISC）二创，后端采集能力来自上游，本仓库补上了「判断层 + 本地工作台 + 每日巡检」。原项目与作者已在 [NOTICE.md](NOTICE.md) 中致谢。
>
> 仓库地址：https://github.com/Patrick8622/WorkFinder

![看板](docs/images/kanban.png)

## 为什么做这个

投递最费劲的不是投，是筛。一次搜索几十条，标题都差不多，判断「这个岗位是不是我要的、我够不够得着、有没有坑」要靠一条条点开看。

WorkFinder 把这件事拆成四步，每步都能自己跑：

1. **采集**：复用你真实登录的 Chrome，四个平台一起搜，城市、关键词随便换
2. **预筛**：规则层先扔掉明显不合适的（薪资过低、兼职实习、外派、销售性质）
3. **判断**：大模型逐条读岗位字段，给你「强推 / 可试 / 别投」+ 理由 + 缺口 + 一句实话
4. **沉淀**：本地页面多条件筛选，记入投递台账，每天自动巡检出新岗位

它不预设你的赛道。你说想转行、想跨城市、想看某个细分方向，改关键词和城市就行，不用改代码。

## 功能

| 模块 | 做什么 |
|---|---|
| 多平台采集 | BOSS直聘 / 猎聘 / 前程无忧 / 智联，CDP 被动旁听 + SSR 文档解析，不模拟点击、不绕验证码 |
| 城市精准过滤 | 三平台各自的原生城市编码（智联 `jl`、前程无忧 `jobArea`、猎聘 `dqs`），加城市兜底过滤，跨城岗位直接丢 |
| AI 判断 | 每条岗位给三档结论 + 推荐理由 + 能力缺口 + 一句实话；有 JD 正文时以正文为准；按 URL 缓存，不重复计费 |
| JD 正文 | 用本地 Chrome 抓岗位详情（BOSS 走详情接口，智联/猎聘走页面解析），判断和看板都能看到职责原文；前程无忧常被滑块拦住，会标记为未抓到 |
| 跨平台去重 | 同公司 + 同标题 + 同城市的岗位只展示一条，卡片上标「其他 N 个平台也有」并可跳转；默认隐藏重复，可一键切换查看 |
| 时效筛选 | 近 3 / 7 天新增筛选；超过 21 天没再出现的岗位标「N 天没更新」，提示可能已招满 |
| 本地看板 | 城市 / 来源 / 判定 / 经验门槛 / 起薪 / 时效 / 关键词多条件筛选，按 AI 分排序，点卡片看 JD 正文 |
| 材料诊断 | 上传 PDF / DOCX / TXT / MD，一次可选多份（最多 8 份），每份给出定位、可行方向、硬伤与改法、薪资定位、建议搜索词 |
| AI 对话 | 多轮上下文（历史落盘，刷新不丢），按你的多份材料 + 库里真实岗位回答，给具体公司和薪资，不编岗位 |
| 一键采集 | 对话里聊出的城市和关键词会生成建议采集卡，点「填入并开始采集」先确认范围再跑，不用手抄 |
| 模型面板 | 右上角「模型」：看哪些供应商已接入 key、今日/累计请求与 token、能查到的余额，点一下当场切换，不用重启 |
| 投递台账 | 一键记入，状态流转（已投 / 面试中 / 已通过 / 已拒 / 放弃）带时间线，可写备注 |
| 每日巡检 | 计划任务每天定时采集 + 判断新增 + 出 Markdown 日报，只提示新出现的强推 |

<table>
<tr>
<td width="50%"><img src="docs/images/assistant.png" alt="材料诊断、多轮对话与一键采集"></td>
<td width="50%"><img src="docs/images/ledger.png" alt="投递台账"></td>
</tr>
</table>

## 架构

```
┌──────────────────────────────────────────────────────────┐
│  本地页面  public/index.html                              │
│  看板 · 简历诊断 · AI 对话 · 投递台账                       │
└───────────────┬──────────────────────────────────────────┘
                │ HTTP + SSE
┌───────────────▼──────────────────────────────────────────┐
│  server.mjs   静态页 + /api/jobs /api/scan /api/resume     │
│               /api/chat /api/apps                         │
└───────────────┬──────────────────────────────────────────┘
                │
   ┌────────────┼─────────────┬──────────────┐
   ▼            ▼             ▼              ▼
scan.mjs    prescreen.mjs  judge/prompt   store.mjs
多城多词编排  规则预筛       大模型判断      JSON 原子写
   │
   ▼
mcp-jobs（上游 TS 服务，stdio MCP）
BOSS · 猎聘 · 前程无忧 · 智联
```

数据全部在本地 `data/`，不上云：

- `jobs.json` — 岗位库（按 URL 去重合并）
- `analysis.json` — AI 判定结果（按 URL 缓存）
- `applications.json` — 投递台账
- `resume.json` — 上传的简历与诊断结果
- `digest/YYYY-MM-DD.md` — 每日日报

个人偏好单独放在 `mcp-jobs/workfinder/config.json`（不入库）：城市、关键词、关注方向的匹配规则与权重、薪资下限。代码里没有任何硬编码的城市或岗位方向，换个人用只换这份配置就行。

细节见 [docs/架构说明.md](docs/架构说明.md)。

## 快速开始

前置：Node.js ≥ 22、Google Chrome、一个 DeepSeek API Key（或任意 OpenAI 兼容接口）。

```bash
git clone https://github.com/Patrick8622/WorkFinder.git
cd WorkFinder/mcp-jobs
npm install
npm run build
cd .. && cp .env.example mcp-jobs/.env    # Windows: copy .env.example mcp-jobs\.env
# 编辑 mcp-jobs/.env，至少填 DEEPSEEK_API_KEY
```

启动（Windows 双击即可）：

```bat
bin\启动WorkFinder.cmd
```

它会做三件事：起本地服务 → 起一个带调试端口 9223 的 Chrome → 打开 `http://127.0.0.1:8787`。

第一次用需要在弹出的 Chrome 里登录四个招聘网站（登录态会存在 `profile/`，之后不用重复登录）。然后在页面左侧填城市和关键词，点「开始采集」。

**没有任何预设的城市和岗位方向**——仓库里不带任何人的求职偏好。你在页面填过一次，会记到 `mcp-jobs/workfinder/config.json`（不入库）；想固定下来就复制 `config.example.json` 改 `cities` / `keywords` / `targetDirections` / `minPay`。留空的项，程序不会替你猜。

macOS / Linux 手动起：

```bash
node mcp-jobs/workfinder/server.mjs &
google-chrome --user-data-dir=./profile --remote-debugging-port=9223
```

完整部署与排错见 [docs/部署指南.md](docs/部署指南.md)。

### 模型可以不要钱

判断、简历分析、对话都走同一层模型适配（`lib/llm.mjs`），配了几个就按顺序排。前一个欠费、限流、超时，自动切下一个，坏掉的那家进 10 分钟冷却，不会每次都先撞一遍。Claude 走的是原生 Messages 协议，代码里已做转换，接口格式不用你操心。

支持的供应商（都不需要改代码，填 key 就行）：

| 供应商 | 环境变量 | 默认模型 | 备注 |
|---|---|---|---|
| DeepSeek | `DEEPSEEK_API_KEY` | `deepseek-chat` | 便宜，判断质量够用 |
| 智谱 GLM | `ZHIPU_API_KEY` | `glm-4.7-flash` | 免费、200K 上下文 |
| 豆包 · 火山方舟 | `ARK_API_KEY` | `doubao-seed-2-1-pro-260915` | 也可填推理接入点 `ep-xxxx` |
| 通义千问 · 百炼 | `DASHSCOPE_API_KEY` | `qwen-turbo` | 新账号有免费额度 |
| 硅基流动 | `SILICONFLOW_API_KEY` | `Qwen/Qwen3-8B` | 部分开源模型免费 |
| OpenAI | `OPENAI_API_KEY` | `gpt-5.4-mini` | 也可接兼容网关 |
| Gemini | `GEMINI_API_KEY` | `gemini-2.5-flash` | 走官方 OpenAI 兼容端点 |
| Claude | `ANTHROPIC_API_KEY` | `claude-sonnet-4-6` | 原生协议，已适配 |
| 本地 Ollama | `WF_OLLAMA=1` | `qwen2.5:7b` | 完全离线 0 元 |
| 其他 | `CUSTOM_API_KEY` / `CUSTOM_BASE_URL` / `CUSTOM_MODEL` | — | 自建网关、OpenRouter 等 |

顺序自定义：`WF_LLM_ORDER=zhipu,doubao,deepseek,qwen,claude`。个别叫法随便写（`glm`、`ark`、`qwen`、`gpt`、`claude`、`google` 都认），只调用顺序里列了、且配了 key 的那几家。

不想每次改 `.env` 重启：点页面右上角「模型」，面板会列出全部供应商——已接入的直接「切换到这家」，没接入的会告诉你缺哪个环境变量。面板里还有今日/累计请求数与 token（本机自己记的，不联网），DeepSeek、硅基流动这类开放了余额接口的会顺带显示余额。

免费模型的判断质量会明显弱于 DeepSeek / GPT 一档，适合先把流程跑通；界面底部会显示当前用的是哪个模型，每条回答的时间后面也标了模型名。

## 目录结构

```
WorkFinder/
├── bin/                     启动 / 停止 / 每日巡检脚本
├── docs/                    架构、部署、平台能力矩阵、截图
├── mcp-jobs/                上游采集服务（TypeScript，含本仓库的二次改动）
│   └── workfinder/          本仓库的应用层
│       ├── lib/             scan / store / prescreen / prompt / llm / apps / resume / chat / conversation
│       ├── public/          前端单页
│       ├── scripts/         daily.mjs、judge-cli.mjs、诊断脚本
│       ├── config.example.json  个人偏好模板（复制为 config.json，后者不入库）
│       └── server.mjs       本地服务
├── data/                    本地数据（git 忽略）
├── .env.example             配置模板
├── NOTICE.md                上游归属与致谢
└── LICENSE                  ISC
```

## 已知边界

- **岗位正文拿不到**：BOSS / 猎聘在 CDP 下打开详情页会被清空为 `about:blank`，前程无忧触发滑块验证。判断层只用结构化字段（标题、技能标签、经验学历、薪资、公司规模），正文只作加分项
- **不做自动投递**：不做自动填表、不绕过反爬，投递仍然自己去原站完成
- **城市码表有限**：只收录实测过的城市，未收录的城市自动回退「全国检索 + 城市兜底过滤」，宁可少一条也不给错一条
- **依赖登录态**：Chrome 登录失效时采集会静默返回 0 条，看日报发现「今日新增 0」就去检查一下
- **判断不是决策**：模型会看错，强推也可能是个坑，最终判断还是你自己

## 路线图

- [ ] 更多城市码补齐（目前只收录了逐个实测过的城市，欢迎按 `docs/平台能力矩阵.md` 的方法补）
- [ ] 日报推送（邮件 / 飞书 / 企业微信）
- [ ] 面试时间提醒与日历联动
- [ ] 简历多版本管理（一份岗一份简历）

## 贡献

欢迎提 Issue 和 PR。改动上游采集逻辑时请尽量保持 `mcp-jobs/src/platforms/` 的策略注册表风格：一个平台一个文件，失败要能回退到公开页。

## 许可

[ISC](LICENSE)。上游版权归 [mergedao](https://github.com/mergedao) 所有，本项目在其基础上二创，详见 [NOTICE.md](NOTICE.md)。
