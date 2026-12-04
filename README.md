# 图号规划器

![图号规划器 Drawing Number Planner。让包材设计、图号规划与产品资料管理井然有序。V1.7.0](docs/assets/branding/banner-v1.7.png)

**V1.7.0** · **Windows x64** · **SQLite Schema 27** · **2026-12-01 用户整体验收通过**

面向包材设计和资料管理的 Windows 桌面工具。用同一份本地产品档案规划图号、核对设计文件、维护 BOM，并整理可追溯的外发资料。

## 图号库生命周期第二轮候选版

[下载 Windows x64 安装程序（2b61918）](https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/releases/download/v1.7.0-lifecycle-2b61918/DrawingNumberPlanner-1.7.0-2b61918-Windows-x64-Setup.exe)

此安装程序用于生命周期专项验收，使用 Schema 28。Windows 实机验收仍待完成。升级前请手动备份数据库，回退旧版时使用升级前的副本。

## 下载 V1.7

**[下载 Windows x64 安装程序][exe]**

[版本说明](docs/release-1.7.0.md) · [安装与升级](docs/install-and-upgrade.md) · [SHA256 校验文件][sha]

## 操作演示

![在 V1.7 中规划图号、切换 PDF 批次、查看二维码用途、核对外发文件和编辑草稿](docs/assets/demo/overview-v1.7.gif)

演示与截图采集自 V1.7 交付源码的隔离运行环境，使用模拟产品、PDF 和邮件数据。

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

1. 系统须为 Windows 10 版本 1809（Build 17763）或更高版本，x64 架构。下载 [V1.7 安装程序][exe]，对照 [SHA256 文件][sha] 校验后运行。
2. 第一次使用可创建空数据库。升级前先由用户备份，首次启动选择原数据目录中的 `planner.db`，然后检查资料根目录和外发输出路径。
3. 升级后数据库使用 Schema 27。回退旧版应选用升级前保存的独立副本。

数据库保存在用户选择的本机目录。V1.7 不安排日常自动数据库备份。手动备份保存 SQLite 副本，原始 PDF、图片、AIT、设置和附件按各自位置另行保留。高风险操作前由用户确认备份可读、完整且有回退方案。AI 代为执行需获得针对该次操作的明确授权。 [查看安装、升级与恢复步骤](docs/install-and-upgrade.md)

## 测试与验收

| 243 个测试文件 | 2,177 项测试通过 | 10 项 Chromium 回归通过 | Windows 安装验证通过 |
| :---: | :---: | :---: | :---: |
| Vitest | Vitest | 最终失败 0 项 | GitHub Actions |

Typecheck 与 Build 通过。Vitest 允许一次重试，最终失败 0 项。Windows CI 使用隔离测试库。用户于 2026-12-01 通过版本整体验收，各历史需求及用户现场环境的证据范围见报告。 [开发与验收报告][accept] · [Windows Actions][ci]

## 版本与文档

- [完整更新日志](CHANGELOG.md) · [历史 Releases](https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/releases) · [改版前项目档案][archived]
- [V1.6.2](https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/releases/tag/v1.6.2)延续四步规划、制图任务安全结束及 PDF 阅读器，并交付 Schema 26。
- [V1.7 构建源码][build] · [安装与升级指南](docs/install-and-upgrade.md) · [版本说明](docs/release-1.7.0.md)

技术栈为 Electron、React、TypeScript 和 SQLite。V1.7 安装包对应 `codex/dec01-ui` 的固定构建提交。GitHub Release 仍使用原有预发行标记。 [版本说明](docs/release-1.7.0.md)

[exe]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/releases/download/v1.7.0-validation-e49a232/DrawingNumberPlanner-1.7.0-Windows-x64-Setup.exe
[sha]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/releases/download/v1.7.0-validation-e49a232/SHA256SUMS.txt
[accept]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/blob/edd3df8396611ddd4e239e8573322884355b711e/docs/v1.7.0-development-and-acceptance.md
[ci]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/actions/runs/46671782076
[build]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/commit/e49a2322a811b3076b705746944ae3fa8750fa37
[archived]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/blob/c30fc224cf213d779d6518db39171582a15fb41a/README.md
