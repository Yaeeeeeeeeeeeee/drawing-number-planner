# 图号规划器

用于包材图号规划、产品档案、BOM、PDF 文件整理、二维码和外发资料打包的 Windows 桌面工具。所有业务数据保存在用户选择的本地数据目录。

## 图号规划器 V1.7 正式版

程序版本 `1.7.0`，数据库 Schema `27`。Windows 自动化安装与业务回归已通过，**已于 2026-12-01 通过用户验收**。

- [直接下载 Windows x64 安装程序](https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/releases/download/v1.7.0-validation-e49a232/DrawingNumberPlanner-1.7.0-Windows-x64-Setup.exe)
- [SHA256 校验文件](https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/releases/download/v1.7.0-validation-e49a232/SHA256SUMS.txt)
- [V1.7 版本变更](https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/blob/edd3df8396611ddd4e239e8573322884355b711e/docs/release-1.7.0.md) · [开发与验收报告](https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/blob/edd3df8396611ddd4e239e8573322884355b711e/docs/v1.7.0-development-and-acceptance.md) · [Windows 验证记录](https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/actions/runs/46671782076)

V1.7 在 PDF 文件中心保存全局产品排序，图号规划、产品档案和图号库共用。产品档案整合二维码用途、文件操作和右侧抽屉，并优化人工确认区的窄窗口布局。Q-07 采用手动备份，可通过「应用 → 备份当前数据库…」选择保存目录。

## 历史版本

- [V1.6.2 发行记录](https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/releases/tag/v1.6.2)

### V1.6.1 本地服务启动修复

- [下载 Windows 中文安装包](https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/releases/download/v1.6.1/DrawingNumberPlanner-1.6.1-Windows-x64-Setup.exe)
- [版本说明、校验文件及运行报告](https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/releases/tag/v1.6.1)
- [安装、升级和恢复说明](https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/blob/f2df505d6406beae213b804dd871224584868eef/docs/install-and-upgrade.md)
- [维护和发布方式](https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/blob/f2df505d6406beae213b804dd871224584868eef/docs/maintenance.md)
- [上一版 v1.3.0（Schema23）](https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/releases/tag/v1.3.0)
- [v1.2.0（Schema22，回退须配套旧库备份）](https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/releases/tag/v1.2.0)
- [V5.1 邮件导入与草稿实现、验证和限制](https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/blob/f2df505d6406beae213b804dd871224584868eef/docs/v51-mail-delivery-20261027.md)
- [V5 修改记录](https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/blob/f2df505d6406beae213b804dd871224584868eef/docs/v5-delivery-20261026.md)

Windows 10 1809 及以上、x64；中文向导支持自定义路径，包括桌面下的中文文件夹。选择桌面根目录时安装至其中独立的 `DrawingNumberPlanner` 文件夹。安装目录只存程序，安装包不包含示例业务数据库或 PDF。

#### V1.6.1 修复记录

修复大数据库初始化被15秒统一限额中断，以及停止期间再次启动的进程竞态。现在分阶段等待并保留总时限，就绪前验证实际HTTP健康；失败提示显示阶段、数据库路径及日志位置。不会自动切换、重建或合并数据库。Windows安装版约1GB测试首次启动29.3秒、重启3.4秒，完整1981项、浏览器18项及原生安装/升级验证通过。详见[v1.6.1说明](https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/blob/f2df505d6406beae213b804dd871224584868eef/docs/release-1.6.1.md)及[验证记录](https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/blob/f2df505d6406beae213b804dd871224584868eef/docs/startup-repair-verification-20261110.md)。

## v1.6.0 工作台与任务安全结束

图号规划改为四步工作台，单型号与多型号批量规划各自保存草稿，按型号和项目独立查重及确认。共用颜色只引用本产品真实白色图号。制图任务可明确「保留文件并结束任务」，图号删除或旧PDF强制脱钩不再要求重新关联后才能结束；实际文件操作未结束时继续保护任务锁。

所有启用产品的02/03目录参与监听，支持当前型号、类别及全库扫描；PDF列表保留上次扫描状态，单文件详情另行实时核实。超过500条的管理操作自动分批并保留结果/失败重试。安全恢复及原生菜单可重新选择已有数据库，先验证与备份，切换失败保留原配置。Schema仍25，不清空旧库，不自动归并或释放号码。

详见[v1.6.0说明](https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/blob/f2df505d6406beae213b804dd871224584868eef/docs/release-1.6.0.md)。旧版[v1.5.0及安装包](https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/releases/tag/v1.5.0)保留供配套备份回退。

## 包材模板与制图任务

「数据来源 → 包材模板」维护 AIT 原件、完整图号映射、简化的尺寸匹配规则和项目生成方式。图号规划只负责预览与确认占号，已保存图号直接进入独立「制图任务」，在任务中配置尺寸、匹配模板和制作文件。支持人工PDF监听关联、逐项重试、统一检查归档、正式文件副本修改与备份；新任务直接使用00，旧任务继续原路径，删除记录保留文件及历史。PDF列表筛选不限制指定型号的正式扫描范围。

Windows 本机通过 Illustrator COM/JSX 用模板副本导出保留编辑能力的 PDF。**没有用户真实AIT及授权Illustrator的开发/CI环境，尚未验证真实字体、版式或PDF重开编辑；本机需配置对象映射与字体并检查实际成果。** 详见[版本说明](https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/blob/f2df505d6406beae213b804dd871224584868eef/docs/release-1.5.0.md)与[实现、使用及验收范围](https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/blob/f2df505d6406beae213b804dd871224584868eef/docs/packaging-ui-delivery-20261102.md)。

Schema25为增量升级，保留旧业务记录和备份，不改占号/BOM/历史快照或当前资料根目录。[v1.3.1（回退需配套升级前Schema23备份）](https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/releases/tag/v1.3.1)保留。

## V5.2 增量修正与邮件流程

在「迁移检查 → 导入邮件模板」选择现有 XLSX，核对厂家、场景、正文及历史示例后确认。模板、联系人和签名统一在「外发资料 → 邮件配置」维护。ZIP 成功后点击「生成邮件草稿」，填写实际修改原因、调整收件人和正文，再复制使用；程序不自动发送邮件。

已使用本轮上传的原始 Excel 验证：5 家供应商、20 个首批场景和 5 个更新案例独立解析，正文、签名和联系人分开处理；原始案例及单元格来源保存后仍可查看。实际历史内容始终先预览核对。Schema23 仅增量补充邮件配置关联，不清空旧库。详见 [V5.2说明](https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/blob/f2df505d6406beae213b804dd871224584868eef/docs/release-1.3.0.md)。v1.3.1进一步修复单条导入共享抄送及底部反馈，见[此前说明](https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/blob/f2df505d6406beae213b804dd871224584868eef/docs/release-1.3.1.md)。

## 主要功能

| 分组 | 页面 | 用途 |
|---|---|---|
| 日常工作 | 图号规划 / 更新包材 | 编码预览、查重和事务批量占号，关联所选产品 |
| 日常工作 | 制图任务 | 从已占号项目制作PDF、监听人工文件、确认检查、统一归档和历史记录 |
| 日常工作 | BOM 管理 | 当前关系、历史记录、差异和受保护的附件 |
| 日常工作 | 外发资料 | 选择批次、核对范围和文件、生成 ZIP、邮件草稿及历史快照 |
| 产品明细 | 产品档案 | SKU、型号、品牌、类别和二维码用途。支持二维码校验、关联、更换或解除 PDF，以及网址打开和复制 |
| 产品明细 | 图号库 | 产品/编码主类别导航、颜色和来源、状态切换、关联诊断及纠正 |
| 数据来源 | PDF 文件中心 | 扫描索引、产品/批次导航、人工归纳、排除/恢复和安全移除记录 |
| 数据来源 | 包材模板 | AIT原件、图号映射、尺寸匹配规则和项目生成配置 |
| 数据来源 | 编码字典 | 维护实际编码名称及停用、受保护删除 |
| 数据来源 | 迁移检查 | 编码字典及邮件模板 Excel 识别、编辑预览和确认导入 |

表格总宽度跟随可用窗口，拖动在列间重新分配宽度；支持表头换序及恢复默认布局；设置只保存在本机，不修改业务数据。产品、图号、PDF 和二维码长列表使用分块或虚拟滚动。

## 核心业务规则

- 完整图号按现有 Excel 编码契约和字典生成；外观码、颜色码分开解析，流水号按完整编码前缀检查占用。
- 正式规划、可靠历史扫描、删除但保留占号的记录共同参与查重。停用和删除记录都不等于释放号码。
- SKU、型号允许重复，数据库使用内部产品 ID 关联。一个产品可以引用多个外观编码；默认外观仅用于新规划，不恢复独立外观维护页面，不自动归并产品。
- PDF 的产品归属、图号匹配、转曲角色和磁盘存在是不同事实。按明确目录/业务规则识别；人工归纳记录在重扫后保留。相同名称不代表相同批次，相同图号的不同 PDF 实例保持独立。
- BOM 保留实际当前关系与历史快照。外发按明确选择的资料批次及打包范围核对文件，BOM 提供辅助依据；不隐式混入其他批次。
- 二维码是独立记录，不参与正式图号占号。文件关联不会自动改变二维码启停状态。

本版新扫描仅进入产品目录下的 `02.未转曲源文件` 与 `03.量产后的变更文件（已量产的产品看最新日期）`。范围外既存索引和历史引用保留，不因未扫描而标为缺失。源文件使用独立节点，不作为生产批次；二维码手动关联不受此限制。图号详情只读核实文件，展示全部对应批次，不再使用批次选择框。

详见 [项目 Skill](https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/blob/f2df505d6406beae213b804dd871224584868eef/.agents/skills/drawing-number-planner/SKILL.md) 及其业务、安全和模型参考。

## 数据安全与升级

每次安装或升级后首次启动先选择旧库或新库，日常重启沿用选择。新库自动创建在独立目录，无需选择文件，原库保留。升级前关闭旧程序并备份完整数据目录，再选择原 `planner.db`，核对资料根目录及外发输出目录。V1.7 将旧库按事务升级到 Schema 27，失败时回滚事务。数据库备份由用户手动执行，回退时使用升级前手动保存的副本。

移除 PDF 记录或删除内部空批次不会删除原始文件及磁盘文件夹。已用图号、BOM、产品归并及外发历史的引用继续受保护。普通取消占号继续执行原资格检查。新增的「强制取消占号并删除图号」是独立危险操作：显示真实影响后确认，释放当前占用但保留原身份、历史快照和审计；原 PDF 不删除，重扫旧同号文件不会自动关联到重新占用的号码。用户正式数据库及实际显示器 DPI 仍应在本地核对。

## 开发与验证

```sh
git fetch --tags
git switch --detach e49a2322a811b3076b705746944ae3fa8750fa37
pnpm install
pnpm typecheck
pnpm test
pnpm build
```

`pnpm dev:web` 启动本机浏览器开发预览，`pnpm dev:desktop` 启动 Electron 开发窗口。两者共用业务服务和 React 页面；开发数据默认位于被忽略的 `work/runtime-data`。不得将生产数据库放入测试目录。

正式交付以 Release 中的 EXE 和对应 Tag 为准。历史开发记录留在 Git 和必要兼容文档中，旧测试数量不作为当前版本验收结果。
