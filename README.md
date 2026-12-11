# 图号规划器

![图号规划器 Drawing Number Planner。让包材设计、图号规划与产品资料管理井然有序。V1.7.0](docs/assets/branding/banner-v1.7.png)

**V1.7.0 · 生命周期 V3.0** · **Windows x64** · **SQLite Schema 30** · **2026-12-09 正式发布**

面向包材设计和资料管理的 Windows 桌面工具。用同一份本地产品档案规划图号、核对设计文件、维护 BOM，并整理可追溯的外发资料。

## 桌面版 Web 试用数据导出

在「数据管理 → 导出 Web 试用数据包」选择本地 ZIP 保存位置。包内包括 SQLite 快照、四类已登记业务文件和 SHA-256 清单。历史外发 ZIP 只保留数据库元数据。缺失文件可在包内校验清单核对。

## 产品档案 UI 专项

- 「识别历史产品」集中在右侧抽屉，按待确认和有歧义查看候选。建档使用现有接口和编码字典。
- 产品档案的二维码子表共享列宽。调整列宽后，可在标题栏同时恢复主表和子表布局。

## V1.8.1 图号规划候选版

- 一个图号规划入口，支持选择一个或多个型号。产品档案卡片切换配置，项目表格沿用批量规划样式。
- 统一按型号检查、查看占号汇总，并通过勾选清单明确确认占号。
- 兼容旧单个及批量草稿。正式版本与下载入口仍为 V1.7.0。

## V1.8.0 桌面候选版

- 图号规划直接读取产品档案的固定外观。新建及批量规划均在同一页选择产品和项目。
- BOM 录入按核心标识、规格属性、图片与变更信息组织项目卡片。
- 外发资料按范围、清单、结果和邮件草稿组织。草稿将生成设置与收件人、抄送、主题、正文分栏呈现。

当前正式下载仍为 V1.7.0。V1.8.0 须经 Windows 安装验收后才能更新正式基线。

## 下载当前正式版

**[下载 Windows x64 安装程序][exe]**

[最新正式 Release][latest] · [SHA-256 校验文件][sha] · [开发与验收报告][accept] · [截图和测试证据][evidence]

## 本次更新 · 生命周期 V3.0

- 图号详情统一顶部摘要和 01～05 板块对齐。03 时间轴按实际批次展示首次投入、沿用、替代、恢复与取消使用，定稿 PDF 可按批次展开。
- 图号库按查询结果中的项目图号数量降序分组，组内按完整图号降序排列。列设置支持逐列显隐及恢复默认布局。
- 文件名默认隐藏格式后缀，原始文件名、路径及关联保留。统一图号库和时间轴的状态颜色，支持宽、中、窄窗口。

## 操作演示

![在 V1.7 中规划图号、切换 PDF 批次、查看二维码用途、核对外发文件和编辑草稿](docs/assets/demo/overview-v1.7.gif)

以下演示与四个工作区截图来自 2026-12-01 的 V1.7 基线，使用模拟产品、PDF 和邮件数据。生命周期 V3.0 的抽屉与图号库实测截图见[截图和测试证据][evidence]。

## 四个核心工作区

<table>
  <tr>
    <td width="50%" valign="top">
      <strong>图号规划 / 更新包材</strong><br>
      <a href="docs/assets/screenshots/planning-v1.7.png"><img src="docs/assets/screenshots/planning-v1.7.png" alt="图号规划检查结果及完整图号编码预览"></a><br>
      选择型号、外观和项目，预览完整图号并查重，再确认占号。
    </td>
    <td width="50%" valign="top">
      <strong>PDF 文件中心</strong><br>
      <a href="docs/assets/screenshots/pdf-center-v1.7.png"><img src="docs/assets/screenshots/pdf-center-v1.7.png" alt="PDF 文件中心的产品、资料批次、文件状态及展开详情"></a><br>
      按类目、型号和批次筛选，维护产品排序，查看扫描记录与文件详情。
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong>产品档案</strong><br>
      <a href="docs/assets/screenshots/product-archive-v1.7.png"><img src="docs/assets/screenshots/product-archive-v1.7.png" alt="产品档案中的二维码用途子表和说明书详情抽屉"></a><br>
      在产品行内展开二维码用途，在右侧抽屉核对并管理关联文件。
    </td>
    <td width="50%" valign="top">
      <strong>外发资料</strong><br>
      <a href="docs/assets/screenshots/outbound-v1.7.png"><img src="docs/assets/screenshots/outbound-v1.7.png" alt="外发资料中的批次选择与待打包文件核对列表"></a><br>
      按所选批次核对文件，使用 Windows 桌面版生成 ZIP，再编辑邮件草稿。
    </td>
  </tr>
</table>

点击截图查看原图。

## V1.7 亮点

- **统一产品顺序。** 在 PDF 文件中心调整产品类目及类内型号顺序，图号规划、产品档案、图号库共用，顺序保存到本地数据库。
- **在产品档案管理二维码。** 汇总说明书、售后卡与菜谱，在产品行内查看用途和状态。编辑、关联与更换文件使用右侧抽屉。
- **更快找到指定文件。** PDF 列表按类目、型号和资料批次三级筛选，复用有效查询结果。扫描范围独立，详情按需实时核实。
- **宽窄窗口都能工作。** 规划首步可并排或上下排列，导航可停靠或收入抽屉，历史产品确认表单随宽度调整。
- **由用户管理数据库备份。** 从「应用 → 备份当前数据库…」选择存放位置。

## 功能一览

| 工作区 | 功能 |
| --- | --- |
| 日常工作 | **图号规划 / 更新包材**预览、查重、确认占号。**制图任务**制作、核对和归档包材文件。**BOM 管理**维护当前关系、历史、差异和附件。**外发资料**按选定范围核对、打包及整理邮件草稿。 |
| 产品明细 | **产品档案**管理 SKU、型号、品牌及二维码用途。**图号库**查询正式与历史图号，检查颜色、状态、产品和批次关联。 |
| 数据来源 | **PDF 文件中心**扫描和管理索引，支持人工归纳、排除和恢复。**包材模板**维护 AIT、匹配规则及项目设置。**编码字典**维护编码和项目明细。**迁移检查**预览及确认导入。 |

## 典型工作流程

![典型工作流程：产品与资料配置、图号规划、制图任务、文件管理与归档、外发资料。产品档案、编码字典和 BOM 提供相关管理能力。](docs/assets/branding/workflow-v1.7.svg)

各模块可独立打开。箭头表示常见的资料流转。

## 安装与本地数据

1. 系统须为 Windows 10 版本 1809（Build 17763）或更高版本，x64 架构。下载 [当前正式版安装程序][exe]，对照 [SHA-256 文件][sha] 校验后运行。
2. 第一次使用可创建空数据库。升级前先由用户备份，首次启动选择原数据目录中的 `planner.db`，然后检查资料根目录和外发输出路径。
3. 当前正式版使用 Schema 30。回退旧版应选用升级前保存的独立副本。

数据库保存在用户选择的本机目录。V1.7 不安排日常自动数据库备份。手动备份保存 SQLite 副本，原始 PDF、图片、AIT、设置和附件按各自位置另行保留。高风险操作前由用户确认备份可读、完整且有回退方案。AI 代为执行需获得针对该次操作的明确授权。 [V1.7 基线版备份与恢复指南][legacy-install]

## 当前版本测试与验收

| 验证 | 结果 |
| --- | --- |
| TypeScript 类型检查与正式构建 | 通过 |
| Vitest 全量 | 2234 项通过，1 项监听器时序断言失败。该文件独立复跑 16 项通过。 |
| Chromium 全量 | 35 项通过，4 项阶段4已知失败。 |
| Windows CI | x64 安装、安装文件校验、已安装应用启动及独立空库 Schema 30 验证通过。 |

当前结果对应构建提交 `415a946`。用户本机验收及 T40 八批原始目录全量遍历待核验。2026-12-01 的用户整体验收对应 V1.7 基线版。 [当前验收报告][accept] · [Windows Actions][ci] · [V1.7 基线验收记录][legacy-accept]

## 版本与文档

- [完整更新日志](CHANGELOG.md) · [历史 Releases](https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/releases) · [改版前项目档案][archived]
- [V1.6.2](https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/releases/tag/v1.6.2)延续四步规划、制图任务安全结束及 PDF 阅读器，并交付 Schema 26。
- [当前构建源码][build] · [当前版本说明][release] · [V1.7 基线版说明](docs/release-1.7.0.md)
- [V1.7 基线版安装与升级回退记录][legacy-install] · [生命周期第二轮历史候选版](https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/releases/tag/v1.7.0-lifecycle-2b61918)

技术栈为 Electron、React、TypeScript 和 SQLite。

[latest]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/releases/latest
[release]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/releases/tag/v1.7.0-lifecycle-v3.0-415a946
[exe]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/releases/download/v1.7.0-lifecycle-v3.0-415a946/DrawingNumberPlanner-1.7.0-Lifecycle-V3-415a946-Windows-x64-Setup.exe
[sha]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/releases/download/v1.7.0-lifecycle-v3.0-415a946/SHA256SUMS.txt
[accept]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/releases/download/v1.7.0-lifecycle-v3.0-415a946/Acceptance-Report.md
[evidence]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/releases/download/v1.7.0-lifecycle-v3.0-415a946/DrawingNumberPlanner-Lifecycle-V3-415a946-Evidence.zip
[ci]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/actions/runs/48245909158
[build]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/commit/415a946be4a5597fb8f08f32a81b78d7f1c71b1f
[legacy-accept]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/blob/edd3df8396611ddd4e239e8573322884355b711e/docs/v1.7.0-development-and-acceptance.md
[legacy-install]: docs/install-and-upgrade.md
[archived]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/blob/c30fc224cf213d779d6518db39171582a15fb41a/README.md
