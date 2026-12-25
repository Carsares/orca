#!/bin/bash
set -eu
set -o pipefail
export PATH=/usr/bin:/bin:/usr/sbin:/sbin LC_ALL=C
umask 077
unset CDPATH GLOBIGNORE
shopt -s dotglob nullglob
here=$(cd -P "$(dirname "$0")" && pwd -P)
root="${ORCA_SLOT_ROOT:-$HOME/Library/Application Support/OrcaSlots}"
export ORCA_BACKGROUND_LAUNCH=1
data="$HOME/Library/Application Support/orca"
id=com.stablyai.orca
prefs="$HOME/Library/Preferences/$id.plist"
official=/Applications/Orca.app
personal="$root/personal/Orca.app"

stop() { printf '停止切换：%s\n' "$*" >&2; exit 1; }
source "$here/signature.sh"
repo=$(cd -P "$here/../../.." && pwd -P)
[[ $root != "$repo" && $root != "$repo/"* ]] || stop "ORCA_SLOT_ROOT 不能位于仓库内"
space() {
    local free
    free=$(/bin/df -Pk "$root" | /usr/bin/awk 'NR==2 {print $4}') || stop "无法读取空间"
    [[ $free =~ ^[0-9]+$ && $free -ge 78125000 ]] || stop "可用空间不足 80 GB 或读数异常"
}
verify() {
    local slot=$1 app=$2 version=$3 info sig hash pin team
    directory "$app"
    info="$app/Contents/Info.plist"
    directory "$app/Contents/MacOS"
    regular "$info"
    regular "$app/Contents/MacOS/Orca"
    [[ $(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$info") == "$id" &&
       $(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$info") == "$version" &&
       $(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$info") == Orca &&
       -x "$app/Contents/MacOS/Orca" ]] || stop "$slot 应用标识、版本或入口异常，要求 $version"
    /usr/bin/codesign --verify --deep --strict "$app" || stop "$slot 签名无效"
    sig=$(/usr/bin/codesign -dv --verbose=4 "$app" 2>&1) || stop "$slot 无法读取签名"
    hash=$(printf '%s\n' "$sig" | /usr/bin/sed -n 's/^CDHash=//p')
    pin=$(read_pin "$root/$slot.cdhash" 40)
    [[ $hash =~ ^[0-9a-f]{40}$ && $hash == "$pin" ]] || stop "$slot CDHash 不匹配"
    team=$(field "$sig" TeamIdentifier)
    if [[ $slot == official ]]; then
        [[ $sig == *'Authority=Developer ID Application:'* && $team =~ ^[A-Z0-9]{10}$ ]] || stop "官方签名异常"
    else
        personal_signature "$app" "$id"
        feed "$app"
        team="personal $fingerprint"
    fi
    printf '%s %s  签名 %s  CDHash %s\n' "$slot" "$version" "$team" "$hash"
}
check_apps() {
    local locked
    regular "$root/official.version"
    locked=$(/usr/bin/perl -0777 -ne '/\A([0-9]+\.[0-9]+\.[0-9]+)\n?\z/ or exit 1; print $1' "$root/official.version")
    [[ -n $locked ]] || stop "官方版本锁异常"
    verify official "$official" "$locked"
    if [[ $action != rollback ]]; then
        regular "$root/personal.version"
        version=$(/usr/bin/perl -0777 -ne '/\A([0-9]+\.[0-9]+\.[0-9]+-local\.[0-9]+\.[a-f0-9]+)\n?\z/ or exit 1; print $1' "$root/personal.version") || stop "个人版本格式错误"
        [[ -n $version ]] || stop "个人版本为空"
        certificate
        verify personal "$personal" "$version"
    fi
}
assess() {
    /usr/sbin/spctl --assess --type execute --verbose=2 "$1" || return 1
    if [[ -x /usr/bin/syspolicy_check ]]; then
        /usr/bin/syspolicy_check distribution "$1" || return 1
    fi
}
assess_slots() {
    assess "$official" || stop "官方版分发检查未通过"
    if [[ $action == upgrade ]]; then
        assess "$personal" || stop "个人版分发检查未通过"
    fi
}
desktop() {
    local names commands
    names=$(/bin/ps -Aww -o comm=) || stop "无法读取进程名"
    commands=$(/bin/ps -Aww -o command=) || stop "无法读取进程命令"
    [[ -n $names && -n $commands ]] || stop "进程表为空"
    printf '%s\n' "$names" '' "$commands" | /usr/bin/awk -v app="$personal" '
        /^$/ { args=1; next }
        { sub(/^[[:space:]]+/, "") }
        /^(.*\/)?Orca( Helper( \([^)]+\))?)?[[:space:]]*$/ && !args { found=1 }
        args {
            if (index($0, app "/") == 1) $0=substr($0, length(app)+1)
            else sub(/^\/[^[:space:]]*\/Orca\.app\//, "/")
            if (/^(Orca|\/Contents\/MacOS\/Orca)([[:space:]]|$)/ ||
                /^\/Contents\/Frameworks\/Orca Helper( \([^)]+\))?\.app\/Contents\/MacOS\/Orca Helper([[:space:]]|$)/) found=1
        }
        END { print found ? "running" : "idle" }
    '
}
check_files() {
    local rows rc=0
    rows=$(/usr/sbin/lsof -nP -F p -- "$@" 2>&1) || rc=$?
    [[ $rc == 1 && -z $rows ]] || stop "数据库仍被占用或 lsof 无法完整检查"
}
idle() {
    local file base
    local -a files
    [[ $(desktop) == idle ]] || stop "检测到 Orca 桌面进程或进程检查失败"
    directory "$data/profiles"
    [[ -f $data/agent-session-domain.db ]] || stop "缺少主库"
    /usr/bin/find "$data" \( -type f -o -type l \) -print0 |
    (
        files=()
        while IFS= read -r -d '' file; do
            case "$file" in
                *-wal|*-shm|*-journal) base=${file%-*} ;;
                *) base=$file ;;
            esac
            case "$base" in
                *.db|*.sqlite|*.sqlite3) ;;
                *) continue ;;
            esac
            [[ ! -L $file ]] || stop "数据库路径含链接：$file"
            files+=("$file")
            if (( ${#files[@]} == 128 )); then
                check_files "${files[@]}"
                files=()
            fi
        done
        if (( ${#files[@]} )); then check_files "${files[@]}"; fi
    ) || stop "无法确认数据库空闲"
}
clone_dir() {
    local src=$1 dest=$2 item name
    directory "$src"
    /bin/mkdir -m 700 "$dest"
    for item in "$src"/*; do
        name=${item##*/}
        case "$name" in
            daemon|Singleton*|orcad.lock|orca-runtime.json|*.sock|*.socket|socket) continue ;;
        esac
        if [[ ! -L $item && -S $item ]]; then continue; fi
        /bin/cp -cRp "$item" "$dest/" || stop "克隆失败：$name"
    done
}
quick() (
    local db=$1 result suffix
    [[ -f $db && -s $db && ! -L $db ]] || stop "缺少有效数据库：$db"
    local scratch
    scratch=$(/usr/bin/mktemp -d "$dest/.quick.XXXXXXXX") || stop "无法创建验证目录"
    trap '/bin/rm -rf "$scratch"' EXIT
    for suffix in '' -wal -shm -journal; do
        [[ ! -L $db$suffix ]] || stop "数据库附属文件是链接"
        [[ $suffix != -shm && -e $db$suffix ]] || continue
        [[ -f $db$suffix ]] || stop "数据库文件异常"
        /bin/cp -c "$db$suffix" "$scratch/check.db$suffix" || stop "无法创建验证副本"
        /bin/chmod u+rw "$scratch/check.db$suffix"
    done
    result=$(/usr/bin/sqlite3 -batch -init /dev/null "$scratch/check.db" 'PRAGMA quick_check;') ||
        stop "无法检查副本：$db"
    [[ $result == ok ]] || stop "副本检查未通过：$db"
)
backup() {
    local dest src profile count=0
    dest=$(/usr/bin/mktemp -d "$root/backup-$action.XXXXXXXX") || stop "无法创建备份"
    printf '备份位置（中断时可能不完整） %s\n' "$dest"
    clone_dir "$data" "$dest/orca"
    for src in "$HOME/.orca" "$HOME/.orca-projects"; do
        if [[ -e $src || -L $src ]]; then clone_dir "$src" "$dest/${src##*/}"; fi
    done
    directory "$HOME/Library/Preferences"
    if [[ -e $prefs || -L $prefs ]]; then
        [[ -f $prefs && ! -L $prefs ]] || stop "偏好文件异常"
        /bin/cp -cRp "$prefs" "$dest/"
    fi
    quick "$dest/orca/agent-session-domain.db"
    directory "$dest/orca/profiles"
    for profile in "$dest/orca/profiles"/*; do
        [[ ! -L $profile ]] || stop "配置目录含链接"
        [[ -d $profile ]] || continue
        quick "$profile/profile-state.db"
        count=$((count+1))
    done
    (( count > 0 )) || stop "没有可验证的配置数据库"
    printf '备份检查通过，共 %d 份配置。\n' "$count"
}

action=${1-status}
(( $# <= 1 )) || stop "只接受一个参数"
case "$action" in
    status) ;;
    upgrade) target=$personal ;;
    rollback) target=$official ;;
    *) stop "用法：orca-slot.command [status|upgrade|rollback]" ;;
esac
[[ $(/usr/bin/uname -s) == Darwin && $HOME == /* && $EUID != 0 ]] || stop "请在 Mac 普通用户终端运行"
if [[ $action != rollback ]]; then
    tmp=$(/usr/bin/mktemp -d /private/tmp/orca-verify.XXXXXXXX)
    trap '/bin/rm -rf "$tmp"' EXIT
fi
if [[ $action == status ]]; then
    warning=0
    case "$(desktop)" in
        running) printf 'Orca 桌面正在运行（主进程或 Helper）。\n' ;;
        idle) printf '未发现 Orca 桌面进程。\n' ;;
        *) printf '无法确定桌面运行状态。\n' >&2; warning=1 ;;
    esac
    directory "$root"
    check_apps
    assess "$official" || warning=1
    printf "个人自签版未经公证。status 不请求启动，也不验证本次启动结果。\n"
    assess "$personal" || warning=1
    exit "$warning"
fi
printf '请先收尾任务并正常退出 Orca。脚本不会停止守护进程，也不会恢复旧数据。\n'
directory "$root"
directory "$data"
for tree in "$data" "$HOME/.orca" "$HOME/.orca-projects" "$official"; do
    [[ $root != "$tree" && $root != "$tree/"* ]] || stop "切换目录与备份源或官方应用重叠"
done
space
check_apps
idle
assess_slots
[[ -t 0 && -t 1 ]] || stop "需要交互终端"
printf '将备份当前资料并启动 %s\n两版共用资料，回退也会读取当前数据。请输入「确认%s」继续：' "$target" "$action"
IFS= read -r answer || stop "已取消"
[[ $answer == "确认$action" ]] || stop "已取消"
exec 9<"$root"
/usr/bin/perl -e 'flock(STDIN,6) or exit 1' <&9 || stop "无法独占切换目录"
space
idle
backup
check_apps
space
idle
assess_slots
/usr/bin/open -g -j "$target" 9<&- || stop "启动请求失败，请勿绕过系统保护"
printf '已提交系统启动请求。若系统拒绝或应用未启动，请停止操作，切勿绕过保护。\n'
