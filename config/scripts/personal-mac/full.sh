#!/bin/bash
set -euo pipefail
umask 077
unset CDPATH
export ORCA_BACKGROUND_LAUNCH=1
here=$(cd "$(dirname "$0")" && pwd -P)
cd "$here/../../.."

usage() {
    echo "usage: $0 [--bun-aot /absolute/path/to/orca-runtime] /absolute/new-output" >&2
    exit 2
}

bun_aot_source=''
while (( $# > 0 )); do
    case "$1" in
        --bun-aot)
            (( $# >= 2 )) || usage
            [[ -z $bun_aot_source && $2 == /* ]] || usage
            bun_aot_source=$2
            shift 2
            ;;
        -h|--help)
            usage
            ;;
        --*)
            usage
            ;;
        *)
            break
            ;;
    esac
done
[[ $# == 1 && $1 == /* && ! -e $1 && ! -L $1 ]] || usage
out=$1

[[ $(uname -s) == Darwin && $(uname -m) == arm64 && $EUID != 0 ]] || {
    echo '需要 Apple Silicon Mac 普通用户' >&2
    exit 1
}
node -e 'if(process.platform!=="darwin"||process.arch!=="arm64"||process.versions.node.split(".")[0]!==require("./package.json").engines.node) process.exit(1)' || {
    echo '需要原生 arm64 Node 版本匹配 package.json engines.node' >&2
    exit 1
}
[[ $(pnpm --version) == "$(node -p 'require("./package.json").packageManager.split("@")[1].split("+")[0]')" ]] || {
    echo '需要精确匹配 package.json packageManager 的 pnpm 版本' >&2
    exit 1
}
command -v cargo >/dev/null 2>&1 || { echo '缺少 Rust 工具链 (cargo)，打包 orca-terminal-host 需要原生 Rust' >&2; exit 1; }
command -v python3 >/dev/null 2>&1 || { echo '缺少 python3 (node-gyp 需要)' >&2; exit 1; }
xcrun --find clang >/dev/null 2>&1 || { echo '缺少 Xcode Command Line Tools (clang)' >&2; exit 1; }
xcrun --find swift >/dev/null 2>&1 || { echo '缺少 Xcode Swift 工具链' >&2; exit 1; }

if [[ -n $bun_aot_source ]]; then
    [[ -f $bun_aot_source && ! -L $bun_aot_source && -x $bun_aot_source ]] || {
        echo "Bun AOT 运行时不可执行或不存在: $bun_aot_source" >&2
        exit 1
    }
    [[ -f "$bun_aot_source.libsqlite3.dylib" && ! -L "$bun_aot_source.libsqlite3.dylib" && -s "$bun_aot_source.libsqlite3.dylib" ]] || {
        echo "缺少配套 SQLite 动态库: $bun_aot_source.libsqlite3.dylib" >&2
        exit 1
    }
fi

[[ $(git rev-parse --is-shallow-repository) == false ]] || { echo '需要完整 Git clone（不要使用 --depth）' >&2; exit 1; }
git diff --quiet HEAD -- || { echo '请使用干净的 clone' >&2; exit 1; }
shopt -s nullglob
archives=(dist/*.zip)
(( ! ${#archives[@]} )) || { echo '请先移走 dist 的已有 ZIP' >&2; exit 1; }

out=$(node -e 'const fs=require("fs"),p=require("path"),d=process.argv[1]; console.log(p.join(fs.realpathSync(p.dirname(d)),p.basename(d)))' "$out")
[[ $out != "$PWD/"* ]] || { echo '输出必须在仓库外' >&2; exit 1; }
mkdir "$out"

for key in ${!ORCA_@} ${!CSC_@} ${!APPLE_@}; do unset "$key"; done
unset GH_TOKEN GITHUB_TOKEN
export ORCA_PERSONAL_MAC=1 ORCA_BACKGROUND_LAUNCH=1 CSC_IDENTITY_AUTO_DISCOVERY=false
export NODE_OPTIONS=--max-old-space-size=4096 JOBS=max
if [[ -n $bun_aot_source ]]; then
    export ORCA_BUNDLED_BUN_AOT_RUNTIME="$bun_aot_source"
    export ORCA_REQUIRE_BUNDLED_BUN_AOT_RUNTIME=1
fi

GITHUB_SHA=$(git rev-parse HEAD)
identity=$(node --input-type=module <<'JS'
import { getLocalBuildIdentity } from './config/scripts/desktop-distribution/macos/build-mac-local.mjs'
const { version, commit } = getLocalBuildIdentity()
console.log(version, commit)
JS
)
read -r ORCA_LOCAL_BUILD_VERSION ORCA_BUILD_COMMIT <<< "$identity"
[[ $ORCA_BUILD_COMMIT == "${GITHUB_SHA:0:12}" ]]
export GITHUB_SHA ORCA_LOCAL_BUILD_VERSION ORCA_BUILD_COMMIT

bash .github/scripts/install-desktop-dependencies.sh
(cd mobile && pnpm install --frozen-lockfile)
git diff --exit-code HEAD -- mobile/package.json mobile/pnpm-lock.yaml mobile/pnpm-workspace.yaml
node node_modules/node-gyp/bin/node-gyp.js install --ensure
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON config/scripts/orcad-distribution/prebuilds/pinned-node-downloads.mjs darwin-arm64
pnpm run ensure:electron-runtime
pnpm run build:mac zip --arm64 --publish never -c.mac.identity=- -c.mac.notarize=false

archives=(dist/*.zip)
[[ ${#archives[@]} == 1 ]]
name="Orca-$ORCA_LOCAL_BUILD_VERSION-arm64-local-signing-only.zip"
tmp=$(mktemp -d "$out/.check.XXXXXXXX")
trap '/bin/rm -rf "$tmp"' EXIT
ditto -x -k "${archives[0]}" "$tmp"
app="$tmp/Orca.app"
resources="$app/Contents/Resources"

test "$(lipo -archs "$app/Contents/MacOS/Orca")" = arm64
lipo "$app/Contents/MacOS/orca-process-query" -verify_arch arm64
lipo "$app/Contents/Helpers/Orca Agents.app/Contents/MacOS/orca-process-query" -verify_arch arm64
lipo "$resources/node_modules/node-pty/build/Release/pty.node" -verify_arch arm64
lipo "$resources/Orca Computer Use.app/Contents/MacOS/orca-computer-use-macos" -verify_arch arm64
lipo "$resources/Orca Menu Bar.app/Contents/MacOS/orca-menu-bar" -verify_arch arm64
for helper in orca-notification-status orca-keyboard-layout orca-process-footprint orca-socket-owner; do
    lipo "$app/Contents/MacOS/$helper" -verify_arch arm64
done
if [[ -n $bun_aot_source || -e "$resources/runtime/bun-aot/orca-runtime" ]]; then
    bun_aot="$resources/runtime/bun-aot/orca-runtime"
    lipo "$bun_aot" -verify_arch arm64
    lipo "$bun_aot.libsqlite3.dylib" -verify_arch arm64
    "$bun_aot" --orca-internal-child sqlite-probe >/dev/null
fi
codesign --verify --deep --strict --verbose=2 "$app"
codesign -dv "$app" 2>&1 | grep -Fx 'Signature=adhoc'
test "$(plutil -extract CFBundleShortVersionString raw "$app/Contents/Info.plist")" = "$ORCA_LOCAL_BUILD_VERSION"

asar_hash=$(plutil -convert json -o - "$app/Contents/Info.plist" | node -e 'const p = JSON.parse(require("node:fs").readFileSync(0, "utf8")); const h = p.ElectronAsarIntegrity?.["Resources/app.asar"]?.hash; if (!h) process.exit(1); process.stdout.write(h)')
verify_args=(
    "$app"
    --expected-version "$ORCA_LOCAL_BUILD_VERSION"
    --expected-commit "$GITHUB_SHA"
    --expected-asar-hash "$asar_hash"
)
if [[ -n $bun_aot_source ]]; then
    verify_args+=(--require-bun-aot)
fi
node "$here/verify.cjs" "${verify_args[@]}"

mv "${archives[0]}" "$out/$name"
(cd "$out" && shasum -a 256 "$name" > SHA256SUMS && shasum -a 256 -c SHA256SUMS)
printf '仅供本地签名，请勿安装或发布 %s\n' "$out/$name"
