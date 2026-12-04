# V1.7 安装、升级与恢复

[下载 V1.7 安装程序][exe] · [SHA256 文件][sha] · [版本说明](release-1.7.0.md)

## 系统要求

V1.7 最低系统要求为 **Windows 10 版本 1809（Build 17763）或更高版本，x64 架构**。两个安装脚本均将最低版本设为 `MinVersion=10.0.17763`。Windows CI 验证了 x64 安装、中文目录、旧库升级及隔离业务流程。使用 Illustrator 自动制作时，需在本机准备相应 Illustrator、字体和已核对的模板。 [P4 安装脚本][min-p4] · [交付安装脚本][min-comprehensive]

## 第一次安装

1. 下载 `DrawingNumberPlanner-1.7.0-Windows-x64-Setup.exe` 及同页 SHA256 文件。在下载目录运行以下 PowerShell 命令。
   ~~~powershell
   Get-FileHash .\DrawingNumberPlanner-1.7.0-Windows-x64-Setup.exe -Algorithm SHA256
   ~~~
   校验值为 `72aa7f935be5c17d2f9b38313f2a012c8d78170c6992ada09d4a31e2a9a1e808`。
2. 运行安装程序，在中文向导中选择程序位置。可以选择中文子目录。直接选择桌面根时，安装器会使用桌面下的独立 `DrawingNumberPlanner` 子目录。
3. 启动后选择「创建新数据库」开始全新使用。新库创建在独立目录。已有数据则选择「使用旧数据库」并指定原目录下的 `planner.db`。
4. 核对数据库、资料根目录和外发输出位置。安装目录存放程序，业务数据保存在所选数据目录，原始资料继续留在实际资料根目录。

## 从已有版本升级

1. 从 `%APPDATA%\DrawingNumberPlanner\profile.json` 的 `dataDir` 确认正在使用的数据目录。在关闭旧程序后保全整个目录，包括 `planner.db`、存在的 WAL/SHM、`settings.json`、有效草稿、托管附件和已有备份。
2. 按实际位置另行备份原始 PDF、图片、AIT 模板、外发资料及其他工作文件。验证备份可读、完整，并记下原路径和回退位置。
3. 安装 V1.7，首次启动选择原 `planner.db`。程序校验库结构与完整性，按事务升级到 Schema 27。请等待启动页交接至主界面。
4. 核对原有产品、图号、BOM、二维码、任务记录、资料根目录和外发目录。日常重启沿用已选库。

## 手动备份与数据库切换

- **手动备份。** 在「应用 → 备份当前数据库…」选存放目录。程序保存单个经完整性校验的 SQLite 快照。Q-07 规定由用户主动执行，日常启动和切换不产生自动持久备份。原始资料、设置和附件需要另行保留。
- **切换。** 先备份，再从「应用 → 安全恢复 → 重新选择数据库」选目标 `planner.db`。应用会检查候选库、验证服务并保存成功选择。取消或失败时保留原配置。两个库有各自的业务历史。
- **高风险操作。** 在升级、迁移、恢复、重选或改变重要业务关系前，由用户准备可用备份、核实完整性和回退路径。AI 代做任何一次备份或正式数据操作均需取得该次明确授权。

## 升级失败与旧版回退

| 情况 | 处理 |
| --- | --- |
| 检查或升级失败 | 保留错误提示、当前数据目录及日志。事务失败时回滚。实际使用的数据目录下 `logs/service-startup.jsonl` 可用于排查。 |
| 必须恢复 | 先关闭程序并单独留存失败现场，并在独立目录恢复升级前可读的备份与配套文件，再通过安全恢复入口选择恢复库。 |
| 退回 V1.6.2 或更早 | V1.6.2 最高支持 Schema 26，V1.6.1 最高支持 25。用旧版配套的升级前独立副本，保留 V1.7 当前库及升级后新增业务。 |
| 安装后找不到旧业务 | 从安全恢复重新选择已核实的原库。先核对实际数据目录和资料根。 |

## 常见问题

**为什么重装又要求选库？** 每次安装有独立标识。重装后重新确认，常规启动沿用现有选择。

**卸载如何处理业务文件？** 业务数据库、手动备份和原始资料保存在各自目录。交互卸载可在用户确认后清理默认 AppData 目录中可识别的旧版自动备份，默认保留。静默卸载跳过该流程。

**从 PDF 列表移除索引会影响原文件吗？** 索引管理与原文件分离。图号、BOM、产品归并和外发历史引用继续受相应保护。迁移、归并和原件操作前先核对具体资料与授权。

**旧版指南为何写自动备份？** 那是历史版本行为。V1.7 按 2026-12-01 的 Q-07 执行手动备份。 [历史安装、升级与恢复记录][legacy]

[exe]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/releases/download/v1.7.0-validation-e49a232/DrawingNumberPlanner-1.7.0-Windows-x64-Setup.exe
[sha]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/releases/download/v1.7.0-validation-e49a232/SHA256SUMS.txt
[legacy]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/blob/edd3df8396611ddd4e239e8573322884355b711e/docs/install-and-upgrade.md
[min-p4]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/blob/e49a2322a811b3076b705746944ae3fa8750fa37/scripts/p4-windows-installer.iss#L20
[min-comprehensive]: https://github.com/Yaeeeeeeeeeeeee/drawing-number-planner/blob/e49a2322a811b3076b705746944ae3fa8750fa37/scripts/comprehensive-windows-installer.iss#L24
