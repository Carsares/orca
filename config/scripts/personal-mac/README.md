# 在 Apple Silicon Mac 上打包与切换 Orca（`personal/enhanced*`）

本目录提供面向个人分支 **`personal/enhanced`** 与 **`personal/enhanced-*`**（基于上游 `main`）的全量打包、验包、个人自签与双槽位切换工具。无需旧基包、Apple 开发者账号、签名证书或私钥即可在新 Apple Silicon Mac 上完成全量构建。产物为本机临时签名（ad hoc）的 arm64 ZIP，仅供本地验包与后续签名；脚本不发布、不公证、不自动安装。

克隆后请在仓库根目录用 Bash 逐步执行。任一步骤报错立即停止，不要继续使用不完整的输出。始终使用普通用户、可信的干净 clone 和仓库外的私有目录。不要把证书、密钥、指纹、锁文件、应用、日志或备份放进 Git、CI 或共享目录。**私钥只留在本机钥匙串，换机可另建自签身份，切勿上传或导出私钥。**

## 1. 环境要求与全量构建（`full.sh`）

参照 [GitHub Actions 工作流](../../../.github/workflows/adhoc-mac-build.yml) 的 macOS 26 环境，准备以下原生 `arm64` 工具链（版本以根目录 `package.json` 的 `engines` / `packageManager` 为准）：

- **macOS（Apple Silicon `arm64`，关闭 Rosetta）**：Electron `45.8.2`（以 `package.json` 为准），原生构建目标兼容 macOS `13.4+`
- **Xcode 与命令行工具**：需可用 `xcrun clang`（编译 `orca-process-query` 与 macOS 原生插件）与 `xcrun swift`（编译菜单栏 / 键位 / 计算机辅助组件）
- **Rust 工具链（`cargo` / `rustc`，`aarch64-apple-darwin`）**：编译必选原生终端宿主 `orca-terminal-host`
- **Git**（完整 clone，禁止 `--depth`）、**Python 3**（`node-gyp`）、**Node 24**（原生 `arm64`）、**pnpm 12.18.0**

请使用未注入签名、发布或遥测变量的干净终端，且不要在同一 clone 内并发执行多个打包任务。

```bash
# 将占位分支与地址替换成要打包的个人分支和公开 Fork 地址，不要加 --depth
git clone --branch '<personal/enhanced 或 personal/enhanced-*>' '<Fork URL>' orca-build
cd orca-build
export ORCA_BACKGROUND_LAUNCH=1
tools="$PWD/config/scripts/personal-mac"
work=$(mktemp -d "$HOME/orca-build.XXXXXXXX")
"$tools/full.sh" "$work/full"
(cd "$work/full" && shasum -a 256 -c SHA256SUMS)
```

### 全量构建说明（`ORCA_PERSONAL_MAC=1` 与产物校验）

- 输出参数必须是仓库外尚不存在的绝对路径（父目录须已存在）；构建前请移走 `dist/` 下已有 ZIP。
- `full.sh` 自动清理 `ORCA_*` / `CSC_*` / `APPLE_*` / `GH_TOKEN` / `GITHUB_TOKEN`，设置 **`ORCA_PERSONAL_MAC=1`**、`ORCA_BACKGROUND_LAUNCH=1` 与 `CSC_IDENTITY_AUTO_DISCOVERY=false`，通过 `getLocalBuildIdentity()` 按根目录 `package.json` 版本号与当前提交生成 `<version>-local.<ts>.<commit12>` 版本号。
- 依次安装桌面依赖与 `mobile/` 锁定依赖、准备 `node-gyp` 头文件、固定 Node 运行时（`darwin-arm64`）与 Electron 原生模块，再执行 `pnpm run build:mac zip --arm64 --publish never -c.mac.identity=- -c.mac.notarize=false`（内部包含 `build:wsl-guest`、`build:cli`、`build:mobile-web`、`orca-process-query` 与全部原生助手）。
- 在 `ORCA_PERSONAL_MAC=1` 下，全部 macOS Swift 原生助手（`Orca Computer Use.app`、`Orca Menu Bar.app` 及通知/键位/内存/套接字 CLI 助手）均以单架构 `arm64` 直接调用 `swiftc` 编译，不依赖通用的 `x86_64` Swift 兼容库或 SwiftPM 清单链接。
- 打包完成后自动解压 ZIP，执行 `lipo` 架构检查、`codesign --verify --deep --strict`、`Signature=adhoc` 检查，并调用 `verify.cjs` 核验：
  - `app-update.yml` 指向本仓库个人更新源及隔离缓存目录 `orca-personal-updater`；
  - `orca-local-build.json` 与 `app.asar` 内 `package.json`（`name: "orca-personal"`、`orcaPersonalMac: true`）及 `Info.plist` `ElectronAsarIntegrity` 头哈希一致；
  - `mobile-web` 资源清单、未打包主进程 chunk 预算与相对依赖；
  - 浏览器中继资源 `Contents/Resources/relay/wsl/`（`wsl-browser-network-relay.js` + `.browser-network-version`，且不包含 Windows 专用 `wsl-agent-hook-relay.js`）；
  - `Contents/MacOS/orca-process-query` 与 `Contents/Helpers/Orca Agents.app/Contents/MacOS/orca-process-query`；
  - 若使用可选参数 `--bun-aot /绝对路径/orca-runtime` 打包独立 Bun AOT 运行时，则会同时校验配套 `orca-runtime.libsqlite3.dylib` 及 `sqlite-probe` 冒烟探针。

仅在 `full.sh` 成功退出后使用产物。如只需本地 ad hoc 验证包，到此即可结束。

### 离线复核已解压的应用（`verify.cjs`）

也可在 macOS 或 Linux 上对解压后的 `Orca.app` 单独复核打包元数据与资源契约：

```bash
node "$tools/verify.cjs" "$root/incoming/Orca.app"
```

## 2. 准备私有槽位目录并解压

在仓库外准备与用户数据同一 APFS 卷的私有真实路径，避开符号链接、云同步和共享目录：

```bash
export ORCA_SLOT_ROOT="$HOME/Library/Application Support/OrcaSlots"
root="$ORCA_SLOT_ROOT"
mkdir -m 700 "$root"
mkdir "$root/incoming"
ditto -x -k "$work/full/"*.zip "$root/incoming"
```

不要向已有 `incoming` 目录合并解压。

## 3. 可选的个人自签（`sign-personal.command`）

本步骤需要本机钥匙串内已有有效的个人自签代码签名身份。将对应的单张 **DER 公共证书** 放至 `$root/personal.cer`，核对钥匙串中的 SHA-256 指纹后，将 64 位十六进制摘要（单行无冒号）写入 `$root/personal.sha256`。切勿盲目信任未知证书。

```bash
shasum -a 256 "$root/personal.cer"
codesign --verify --deep --strict "$root/incoming/Orca.app"
codesign -dv --verbose=4 "$root/incoming/Orca.app" 2>&1
# 核实来源与上方显示的 Signature=adhoc、CDHash 后替换占位符
"$tools/sign-personal.command" sign '<源 CDHash>'
```

工具会先校验源 CDHash、更新源与证书，再用 `ditto` 复制到全新的 `$root/sign.*` 临时目录，按自底向上顺序对全部嵌套 Bundle 与 Mach-O 文件（含 `Contents/MacOS/orca-process-query`、`Orca Agents.app` 内助手、`*.node` 原生插件，以及若存在时的 `runtime/bun-aot/orca-runtime` 与 `orca-runtime.libsqlite3.dylib`）逐一重签，保留原有授权（entitlements）并写入指定要求，最后深度验签。

仅使用成功输出的副本：用 `ditto` 复制到新建的 `$root/personal/Orca.app`，并把输出的 `personal.version` 与 `personal.cdhash` 的值分别单行写入 `$root/personal.version` 与 `$root/personal.cdhash`。签名身份变更可能影响钥匙串与隐私权限；自签包未经公证，系统通常会拒绝分发评估。

## 4. 切换与官方回退（`orca-slot.command`）

保留可信官方版 `/Applications/Orca.app`。首次使用前独立核实官方版来源、Developer ID、团队标识与系统评估，并将版本号（三段数字）与 CDHash（40 位十六进制）单行写入 `$root/official.version` 与 `$root/official.cdhash`。任一版本更新后都需重新核实并更新锁文件。

```bash
official=/Applications/Orca.app
codesign --verify --deep --strict "$official"
codesign -dv --verbose=4 "$official" 2>&1
plutil -extract CFBundleShortVersionString raw "$official/Contents/Info.plist"
spctl --assess --type execute --verbose=2 "$official"
"$tools/orca-slot.command" status
```

`status` 仅只读检查。切换前请先完成独立备份、收尾任务并正常退出 Orca，确保数据库空闲且所在卷可用空间不少于 80 GB，再在交互终端中按提示确认执行：

- `"$tools/orca-slot.command" upgrade`：校验官方版与个人版并备份后，请求后台启动个人版。
- `"$tools/orca-slot.command" rollback`：仅依赖官方版与官方锁（不要求个人包或证书可用），备份后请求后台启动官方版。

切换以系统评估为准（备份前与启动前各执行一次 `spctl`，存在 `syspolicy_check` 时一并要求通过）；若被拒绝请立即停止，切勿移除隔离属性或关闭系统保护。两版共用用户数据；工具会在 `$root/backup-*` 下克隆应用数据及 `~/.orca`、`~/.orca-projects` 与偏好设置（跳过运行期锁与套接字），并对主库 `agent-session-domain.db` 及全部配置库 `profile-state.db` 执行 SQLite `PRAGMA quick_check`。**`rollback` 只启动官方版，不还原数据或逆转数据库迁移。** 若旧版不兼容新数据，请停止操作并基于独立备份评估。
