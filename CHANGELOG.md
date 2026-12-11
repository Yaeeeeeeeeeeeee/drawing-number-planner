# 更新日志

记录正式版本和可追溯的历史验证包。发行标签、验收和安装包的信息以各自链接为准。历史需求、审计及专项验证留在原路径。

## V1.8.1 · 2026-12-11

- 单个与批量规划合为一个入口，兼容历史草稿，保留按型号检查及明确确认占号。
- 更新 BOM、外发和产品档案工作台。历史产品识别使用右侧抽屉，二维码用途子表共享列宽。
- 新增本地 Web 试用数据导出，包含数据库快照、业务文件和 SHA-256 校验清单。
- 保持当前 V1.7 生命周期版已有的 Schema 30。

[发行说明与下载](https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/releases/tag/v1.8.1)

## V1.7.0 · 2026-12-01

软件正式版，用户整体验收通过。GitHub 发行标签沿用当时的预发行标记。

| 类别 | 变化 |
| --- | --- |
| 新增 | 在 PDF 文件中心保存全局产品顺序，图号库增加真实批次筛选，BOM 支持所选版本 PDF 导出。 |
| 优化 | 产品档案整合二维码及右侧抽屉。图号规划首步分栏、PDF 三级筛选、状态入口、查询缓存和窗口适配。 |
| 修复 | 改进扫描状态与恢复、历史产品人工确认布局、启动窗口交接。明确区分列表扫描状态与详情实时核实。 |
| 数据结构 | Schema 26 → 27，新增独立排序表。Q-07 改为用户主动备份，保留升级检查及事务回滚。 |

[版本说明](docs/release-1.7.0.md) · [安装与升级](docs/install-and-upgrade.md) · [固定发行标签][v17] · [技术验证][validation]

## 历史正式发行

| 版本 | 发布记录中的主要变更 | 资料 |
| --- | --- | --- |
| V1.6.2 | 四步规划和独立草稿、制图任务安全结束、只读 PDF 阅读、BOM 像素比较及邮件草稿。Schema 26。 | [Release][v162] · [详情][note162] |
| V1.6.1 | 本地服务分阶段启动，增加健康检查及日志，延续 Schema 25。 | [Release][v161] · [详情][note161] |
| V1.6.0 | 安全结束制图任务、两种规划模式、类别扫描、分批操作、SQLite 重选。Schema 25。 | [Release][v160] · [详情][note160] |
| V1.5.0 | 包材模板、独立制图任务、新任务直接使用产品 00 临时目录、受保护归档。Schema 25。 | [Release][v150] · [详情][note150] |
| V1.4.0 | 包材模板配置、任务与归档。Schema 24。 | [Release][v140] · [详情][note140] |
| V1.3.1 | 修复邮件模板导入的共享抄送及结果反馈。Schema 23。 | [Release][v131] · [详情][note131] |
| V1.3.0 | PDF 批次与资料操作、邮件矩阵及共享联系人关系。Schema 23。 | [Release][v130] · [详情][note130] |
| V1.2.0 | 邮件模板导入与草稿。Schema 22。 | [Release][v120] · [详情][note120] |
| V1.1.2 | 改正 PDF 源文件与生产批次的显示归类。Schema 22。 | [Release][v112] · [详情][note112] |
| V1.1.1 | 扫描兼容说明不同的生产目录名称，继续保护范围外索引。Schema 22。 | [Release][v111] · [详情][note111] |
| V1.1.0 | 图号强制释放的独立确认与审计、邮件模板字段扩展。 | [Release][v110] · [详情][note110] |
| V1.0.0 | 图号库与 PDF 批次管理、共享表格、Windows 中文安装器。Schema 20。 | [Release][v100] · [详情][note100] |

## 历史预发行与验收资产

- V1.6.2 手动备份衍生安装包及 PDF 第二轮验收包独立保留。 [手动备份][manual] · [PDF 第二轮][pdf2]
- 更早的阶段交付、验收版本、回退基准和 UI 验证记录可按原标签查阅。 [全部 Tags][tags] · [全部 Releases][releases]
- 改版前 README 和原安装说明留作追溯。 [原项目主页][archived] · [历史安装文档][historical-install]

[v17]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/releases/tag/v1.7.0-validation-e49a232
[validation]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/actions/runs/46671782076
[manual]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/releases/tag/manual-backup-1aa13b9
[pdf2]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/releases/tag/pdf-round2-b39d38d
[tags]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/tags
[releases]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/releases
[archived]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/blob/c30fc224cf213d779d6518db39171582a15fb41a/README.md
[historical-install]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/blob/edd3df8396611ddd4e239e8573322884355b711e/docs/install-and-upgrade.md
[v162]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/releases/tag/v1.6.2
[note162]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/blob/edd3df8396611ddd4e239e8573322884355b711e/docs/release-1.6.2.md
[v161]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/releases/tag/v1.6.1
[note161]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/blob/edd3df8396611ddd4e239e8573322884355b711e/docs/release-1.6.1.md
[v160]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/releases/tag/v1.6.0
[note160]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/blob/edd3df8396611ddd4e239e8573322884355b711e/docs/release-1.6.0.md
[v150]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/releases/tag/v1.5.0
[note150]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/blob/edd3df8396611ddd4e239e8573322884355b711e/docs/release-1.5.0.md
[v140]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/releases/tag/v1.4.0
[note140]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/blob/edd3df8396611ddd4e239e8573322884355b711e/docs/release-1.4.0.md
[v131]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/releases/tag/v1.3.1
[note131]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/blob/edd3df8396611ddd4e239e8573322884355b711e/docs/release-1.3.1.md
[v130]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/releases/tag/v1.3.0
[note130]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/blob/edd3df8396611ddd4e239e8573322884355b711e/docs/release-1.3.0.md
[v120]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/releases/tag/v1.2.0
[note120]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/blob/edd3df8396611ddd4e239e8573322884355b711e/docs/release-1.2.0.md
[v112]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/releases/tag/v1.1.2
[note112]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/blob/edd3df8396611ddd4e239e8573322884355b711e/docs/release-1.1.2.md
[v111]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/releases/tag/v1.1.1
[note111]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/blob/edd3df8396611ddd4e239e8573322884355b711e/docs/release-1.1.1.md
[v110]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/releases/tag/v1.1.0
[note110]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/blob/edd3df8396611ddd4e239e8573322884355b711e/docs/release-1.1.0.md
[v100]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/releases/tag/v1.0.0
[note100]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/blob/edd3df8396611ddd4e239e8573322884355b711e/docs/release-1.0.0.md
