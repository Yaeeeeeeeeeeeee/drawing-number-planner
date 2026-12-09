# 图号规划器 V1.7 正式版

[下载 Windows x64 安装程序][exe] · [SHA256][sha] · [安装、升级与恢复](install-and-upgrade.md) · [更新日志](../CHANGELOG.md)

| 交付信息 | 记录 |
| --- | --- |
| 应用版本 | 1.7.0 |
| 平台与数据库 | Windows x64 · SQLite Schema 27 |
| 发布记录 | 2026-12-01 交付，固定标签 `v1.7.0-validation-e49a232` |
| 用户整体验收 | 2026-12-01 通过 |
| 构建分支 | `codex/dec01-ui` |
| 构建提交 | [`e49a2322a811b3076b705746944ae3fa8750fa37`][build] |
| 验收文档提交 | [`edd3df8396611ddd4e239e8573322884355b711e`][accept] |

GitHub Release 页面保留发布时的 Pre-release 标记和「待用户验收」文字。用户随后确认 V1.7 通过整体验收。Q-21 仍记录 Release 元数据和默认分支源码与交付构建的差异。 [发行记录][release] · [开发与验收报告][accept]

## 版本亮点

用户从 PDF 文件中心管理类目及类内型号的顺序，其他相关模块同步读取。产品档案整合二维码用途列表、状态与右侧管理抽屉。

### 新增与数据结构

- 产品排序保存在独立的 `product_catalog_order` 表，产品归属、SKU、图号及资料批次关联沿用原记录。
- 图号库可按当前或历史批次的真实引用筛选，同时命中时归入当前。
- **导出所选 BOM 版本。** 在「BOM 管理」打开所选记录，点击「导出此 BOM」。Windows 桌面版生成 A4 PDF，并由用户选择保存位置。导出按所选记录 ID 和编辑修订号读取，修订不一致时提示重新打开记录。程序在字体和图片就绪后生成 PDF，图片缺失或无法解码会提示错误，保存时保护同名文件。导出过程保持当前及历史 BOM 记录不变。 [导出入口][bom-ui] · [导出服务][bom-service] · [图片检查][bom-readiness] · [桌面保存][bom-desktop]

### 界面优化与修复

- 图号规划首步分为产品选择和资料配置。新建图号单选，批量规划多选，四步流程继续使用原有占号规则。
- PDF 文件中心使用类目、型号和资料批次三级筛选，紧凑工具栏集中扫描与状态入口。
- 产品编辑、二维码详情、关联及更换通过右侧抽屉操作。人工确认区在窄窗重新排列，取消和确认按钮随表单伸缩。
- PDF 文件状态列显示最近扫描结果，详情按需实时核实。成功提示支持关闭和五秒后消失。

### 性能与稳定性

- PDF 范围切换使用限量查询缓存，合并相同在途请求。扫描、记录修改和手动刷新更新或失效缓存。
- 文件扫描维护活动进度和停止状态。旧库启动减少重复检查副本，启动窗口保持可见直到主界面接替。

### 数据安全

Q-07 自 2026-12-01 按手动备份执行。「应用 → 备份当前数据库…」保存经过完整性校验的数据库副本。SQLite 快照和原始 PDF、图片、AIT、设置与附件分别备份。高风险操作前由用户确认备份、完整性及回退方案。AI 代为执行须获得针对该次操作的明确授权。

## 安装与升级

最低系统要求为 Windows 10 版本 1809（Build 17763）或更高版本，x64 架构。运行固定版本安装程序后，首次可创建空库。继续现有业务时先备份，再选择原 `planner.db`。旧库按事务升级至 Schema 27，失败时回滚。回退需配套升级前副本。 [完整安装指南](install-and-upgrade.md)

## 验证与已知限制

| 环节 | 结果 |
| --- | --- |
| Vitest | 243 文件、2177 项通过，允许一次重试，最终失败 0 项 |
| Chromium | 10 项通过，最终失败 0 项 |
| Typecheck / Build | 通过 |
| Windows x64 安装和回归 | 隔离测试库和模拟资料通过，含安装版本核对、空库/旧库、大库启动和关键业务回归 |
| 用户整体验收 | 2026-12-01 通过 |

### BOM PDF 导出专项证据

- 本次文档返修在固定交付源码上复跑了两项既有测试，均通过。服务端用例核对所选版本的 A4 文档、附件角色、过期修订拒绝，并比较导出前后的两条 BOM 记录。界面用例核对传入的记录 ID 和编辑修订号，验证附件错误提示及无保存请求。 [服务端测试][bom-api-test] · [界面测试][bom-ui-test]
- 原 Windows 交付 CI 的已安装 Electron 回归步骤通过。其 BOM 流程点击导出、以模拟保存对话框返回隔离路径，验证输出包含 PDF 文件头和页对象，并比较导出前后的所选记录。本次未重跑该 Windows 步骤。 [Windows 交付验证][ci-bom-job] · [安装版专项脚本][bom-installed-test]

### 已知限制

- PDF 已访问范围可复用列表与仍有效的选择。逐范围精确滚动位置保存和恢复尚未实现（B-12）。
- B-04、B-06 和 B-16 待逐项核实。用户现场安装资产的散列和正式库 Schema 未随整体验收提供。
- 真实 Illustrator 字体、版式和可编辑 PDF、物理触屏、实际打印机与用户生产库仍缺现场专项证据。

[开发与验收报告][accept] · [Windows Actions][ci] · [历史 V1.6.2](https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/releases/tag/v1.6.2)

[exe]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/releases/download/v1.7.0-validation-e49a232/DrawingNumberPlanner-1.7.0-Windows-x64-Setup.exe
[sha]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/releases/download/v1.7.0-validation-e49a232/SHA256SUMS.txt
[release]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/releases/tag/v1.7.0-validation-e49a232
[build]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/commit/e49a2322a811b3076b705746944ae3fa8750fa37
[accept]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/blob/edd3df8396611ddd4e239e8573322884355b711e/docs/v1.7.0-development-and-acceptance.md
[ci]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/actions/runs/46671782076
[bom-ui]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/blob/e49a2322a811b3076b705746944ae3fa8750fa37/src/renderer/pages/bom/bom-export.ts
[bom-service]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/blob/e49a2322a811b3076b705746944ae3fa8750fa37/src/core/bom/bom-service.ts#L110
[bom-readiness]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/blob/e49a2322a811b3076b705746944ae3fa8750fa37/src/core/bom/bom-export-ready.ts
[bom-desktop]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/blob/e49a2322a811b3076b705746944ae3fa8750fa37/src/main/bom-pdf-export.ts
[bom-api-test]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/blob/e49a2322a811b3076b705746944ae3fa8750fa37/tests/server/boms-api.test.ts#L175
[bom-ui-test]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/blob/e49a2322a811b3076b705746944ae3fa8750fa37/tests/renderer/bom-page.test.tsx#L555
[ci-bom-job]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/actions/runs/46671782076/job/142728671054
[bom-installed-test]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/blob/e49a2322a811b3076b705746944ae3fa8750fa37/scripts/verify-v52-installed.cjs#L94
