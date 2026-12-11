## 个人通用规则继承

本项目必须同时遵守用户的个人通用 AGENTS.md 和本项目 AGENTS.md。

开始任务前：
1. 读取[个人通用 AGENTS.md](https://github.com/Yaeeeeeeeeeeeee/personal-ai-knowledge/blob/main/AGENTS.md)。
2. 读取本项目 AGENTS.md。
3. 同时应用两份规则。

本文件负责补充图号规划器的项目专属要求，
不得擅自降低个人通用规则中的安全、授权、
事实准确性和质量要求。

如果个人通用文件不可访问，应明确报告，
不得声称已经完成双规则加载。

项目需求基线、任务书和验收记录仍是项目事实依据。

# 本分支开发进度管理

## 默认使用 Stop That Shit（用户于 2026-10-24 要求）

后续所有本项目任务先读取并应用 `.agents/skills/stop-that-shit/SKILL.md`（原作者 0.2.5）。完成用户要求及其必要连带修改，保留实际需要的数据安全和验收；避免擅自扩展范围、重复验证及无价值的流程。按当前请求区分回答、审查和修改，不将普通开发任务默认锁成只读。此处安装的是 Skill 本体，不宣称已启用 Guard hooks。

每次开始/恢复工作，先读取 PROGRESS.md、NEXT_STEPS.md、docs/progress.json 和 docs/superpowers/plans/2026-09-22-second-acceptance-corrections.md，再核对 git 状态及对应代码测试。不得只凭聊天摘要决定进度。

每完成有意义的实施或测试步骤，更新 docs/progress.json 的逐项状态/证据/时间和任务日志，再执行 `node node_modules/tsx/dist/cli.mjs scripts/update-progress.ts` 生成 PROGRESS.md 与 progress.html。同步维护 NEXT_STEPS.md。

30项编号和名称必须与 docs/second-acceptance-requirements.txt 一一对应。仅整项验收通过并记录证据才标记已完成，不以提交/测试数量估算完成率。静态页面只报告上次保存状态，不声明执行器在线。

看板是独立开发工具，不入业务菜单、不读写业务数据库。不改原始 PDF，不扩大二维码业务模型。默认不合并 master；仅在用户对具体分支、提交或 PR 明确授权时才可合并。一次授权不延伸至其他分支、版本或发布行为。

## 2026-10-17 用户明确合并授权

以下为单次授权的历史记录，仅适用于当时已确认的版本，不作为当前持续授权。

用户在确认 P4 Windows 验收版后明确要求“合并到master”。本次允许将 codex/p4-integrated-ui-20261017 的已确认版本合入远端 master；上述及历史文档的“不合并master”仅是此前未授权时的限制，已由本次明确指令替代。保留所有业务数据、文件、Schema、历史快照保护；本次合并授权不等于授权生产数据操作或宣称所有既有测试失败已关闭。

## Web UI 开发 Skills

- 开发或修改 HTML、CSS、Electron Renderer、React UI 或浏览器端 JavaScript 前，先读取 `.agents/skills/modern-web-guidance-project/SKILL.md`，按任务执行 search → retrieve → implementation → verification。
- 动画设计、动效实现、动画审查或录屏复刻时，读取 `.agents/skills/ui-animation/SKILL.md`，按需读取相关 references。
- Codex Cloud 未自动列出项目 Skills 时，按以上路径直接读取 SKILL.md。需要 npm 或外部网络时先按环境权限要求申请，遇到拒绝应记录原因，避免反复重试。
- 动效优先使用 CSS transitions 和 WAAPI，确有需要才评估引入 Motion。处理 prefers-reduced-motion、键盘操作、触屏交互和性能。
- 纯后端、数据库、SQLite 和 PDF 扫描等非网页前端任务无需强制调用这两个 Skill。

## 界面设计与实现质量

- 界面精简原则：删除多余的标语、说明文字和次要标签。若删除后用户无法理解页面或完成操作，应重新设计布局和交互。
- 三方体验原则：每次修改同时改善用户体验、开发体验和 AI Agent 使用体验。验证用户操作清晰、实现易维护、代码与测试易定位，并保护现有功能。
