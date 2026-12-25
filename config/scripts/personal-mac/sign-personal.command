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
id=com.stablyai.orca
stop() { printf '停止签名：%s\n' "$*" >&2; exit 1; }
source "$here/signature.sh"
repo=$(cd -P "$here/../../.." && pwd -P)
[[ $root != "$repo" && $root != "$repo/"* ]] || stop "ORCA_SLOT_ROOT 不能位于仓库内"
(( $# == 2 )) && [[ $1 == sign && $2 =~ ^[0-9a-fA-F]{40}$ ]] || stop "用法：sign-personal.command sign <源CDHash>"
[[ $(/usr/bin/uname -s) == Darwin && $HOME == /* && $EUID != 0 ]] || stop "仅限 Mac 普通用户"
expected=$(printf '%s' "$2" | /usr/bin/tr A-F a-f)
directory "$root"
source_app="$root/incoming/Orca.app"
directory "$source_app"
stage=$(/usr/bin/mktemp -d "$root/sign.XXXXXXXX")
directory "$stage"
app="$stage/Orca.app"
tmp=$(/usr/bin/mktemp -d "$stage/.work.XXXXXXXX")
trap '/bin/rm -rf "$tmp"' EXIT
printf '工作目录 %s，只有最终验证通过的副本可用。\n' "$stage"
certificate
/usr/bin/security find-identity -v -p codesigning | /usr/bin/awk -v h="$identity" 'tolower($2)==h {ok=1} END {exit !ok}' || stop "未找到有效签名身份"
inspect_tree() {
    /usr/bin/perl -MFile::Find -MCwd=abs_path -e '
        use strict;
        $SIG{__WARN__}=sub {die @_};
        my $root=shift;
        my $copy=shift;
        my $dev=(stat $root)[0];
        finddepth({no_chdir=>1,wanted=>sub {
            my $p=$File::Find::name;
            my @s=lstat $p;
            die "$p\n" unless @s && $s[0]==$dev && $p !~ /[\r\n]/;
            if (-l _) {
                my $t=readlink $p;
                die "$p\n" unless defined $t && $t !~ m{^/} && index(abs_path($p),"$root/")==0;
            } elsif (-d _) {
                if ($p =~ /\.(app|framework|xpc|appex|plugin)$/i || ($p =~ /\.bundle$/i && -d "$p/Contents/MacOS")) {
                    if ($p =~ /\.framework$/i && -d "$p/Versions") {
                        opendir my $dh,"$p/Versions" or die;
                        my @v=grep { !/^\./ && !-l "$p/Versions/$_" && -d "$p/Versions/$_" } readdir $dh;
                        die "$p\n" unless @v==1 && abs_path("$p/Versions/Current") eq "$p/Versions/$v[0]";
                    }
                    print "B$p\0";
                }
            } elsif (-f _) {
                die "$p\n" if ($copy && $s[3]!=1) || ($s[2]&06000);
                return unless $copy && $s[7]>=4;
                open my $f,"<",$p or die;
                read($f,my $buf,8)>=4 or die;
                my $magic=unpack "H8",$buf;
                if ($magic =~ /^(feedface|feedfacf|cefaedfe|cffaedfe|cafebabe|cafebabf|bebafeca|bfbafeca)$/) {
                    return if $magic eq "cafebabe" && $p =~ /\.class$/ && unpack("x4N",$buf)>32;
                    print "M$p\0";
                }
            } else {die "$p\n"}
        }},$root);
    ' "$1" "$2" || stop "应用树不安全或结构不支持"
}
source_check() {
    local sig plist
    plist="$1/Contents/Info.plist"
    directory "$1/Contents/MacOS"
    regular "$plist"
    regular "$1/Contents/MacOS/Orca"
    [[ -x $1/Contents/MacOS/Orca && $(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$plist") == "$id" &&
       $(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$plist") == Orca ]] || stop "不是 Orca"
    /usr/bin/codesign --verify --strict --deep --all-architectures "$1"
    sig=$(/usr/bin/codesign -dv --verbose=4 "$1" 2>&1)
    [[ $(field "$sig" Signature) == adhoc && $(field "$sig" CDHash) == "$expected" &&
       $(field "$sig" Identifier) == "$id" && $(field "$sig" Format) != *universal* ]] || stop "需要精确匹配的单架构 adhoc 源"
    feed "$1"
}
inspect_tree "$source_app" 0 >/dev/null
source_check "$source_app"
/usr/bin/ditto "$source_app" "$app"
directory "$app"
inspect_tree "$app" 1 > "$tmp/plan"
source_check "$app"
version=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$app/Contents/Info.plist")
[[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+-local\.[0-9]+\.[a-f0-9]+$ ]] || stop "版本格式异常"
: > "$tmp/mains"
while IFS= read -r -d '' item; do
    [[ $item == B* ]] || continue
    info=$(/usr/bin/codesign -d --verbose=4 "${item#?}" 2>&1) || stop "无法读取嵌套包 $item"
    main=$(field "$info" Executable)
    [[ $main == "${item#?}/"* && -f $main ]] || stop "包入口异常 $item"
    /usr/bin/perl -MCwd=abs_path -e 'my $m=abs_path(shift); defined $m && index($m,shift()."/")==0 or die; print "$m\n"' "$main" "${item#?}" >> "$tmp/mains"
done < "$tmp/plan"
sign_one() {
    local path=$1 meta ident req
    local -a opts
    opts=(--force --sign "$identity" --timestamp=none)
    if meta=$(/usr/bin/codesign -d --verbose=4 "$path" 2>&1); then
        ident=$(field "$meta" Identifier)
        opts+=(--preserve-metadata=entitlements,flags,runtime)
        /usr/bin/codesign -d --entitlements :- "$path" > "$tmp/before"
    else
        [[ $meta == *'code object is not signed at all'* && -f $path ]] || stop "无法读取签名 $path"
        ident="com.stablyai.orca.native.$(digest sha256 "$path")"
        : > "$tmp/before"
    fi
    [[ $ident =~ ^[a-zA-Z0-9_.-]+$ ]] || stop "不支持的标识 $ident"
    req=$(requirement "$ident")
    /usr/bin/codesign "${opts[@]}" --identifier "$ident" -r="designated => $req" "$path"
    /usr/bin/codesign -d --entitlements :- "$path" > "$tmp/after"
    /usr/bin/cmp -s "$tmp/before" "$tmp/after" || stop "授权变化 $path"
    personal_signature "$path" "$ident"
}
verify_signed_binary() {
    local bin=$1 meta ident
    regular "$bin"
    [[ -x $bin ]] || stop "二进制不可执行 $bin"
    meta=$(/usr/bin/codesign -d --verbose=4 "$bin" 2>&1) || stop "无法读取二进制签名 $bin"
    ident=$(field "$meta" Identifier)
    [[ -n $ident ]] || stop "缺少二进制标识 $bin"
    personal_signature "$bin" "$ident"
}
while IFS= read -r -d '' item; do
    path=${item#?}
    if [[ $item == M* ]]; then
        if /usr/bin/grep -Fxq "$path" "$tmp/mains"; then continue; else rc=$?; [[ $rc == 1 ]] || stop "入口检查失败"; fi
    fi
    sign_one "$path"
done < "$tmp/plan"
/usr/bin/codesign --verify --deep --strict --all-architectures "$app"
personal_signature "$app" "$id"
verify_signed_binary "$app/Contents/MacOS/orca-process-query"
verify_signed_binary "$app/Contents/Helpers/Orca Agents.app/Contents/MacOS/orca-process-query"
bun_aot="$app/Contents/Resources/runtime/bun-aot/orca-runtime"
bun_aot_sqlite="$bun_aot.libsqlite3.dylib"
if [[ -e $bun_aot || -L $bun_aot || -e $bun_aot_sqlite || -L $bun_aot_sqlite ]]; then
    verify_signed_binary "$bun_aot"
    verify_signed_binary "$bun_aot_sqlite"
fi
daemon_jit="$app/Contents/Resources/runtime/bun-aot/orca-daemon-runtime"
if [[ -e $daemon_jit || -L $daemon_jit ]]; then
    verify_signed_binary "$daemon_jit"
fi
feed "$app"
info=$(/usr/bin/codesign -dv --verbose=4 "$app" 2>&1)
hash=$(field "$info" CDHash)
[[ $hash =~ ^[0-9a-f]{40}$ ]] || stop "无法读取结果"
printf '验签通过 %s\npersonal.version %s\npersonal.cdhash %s\n个人自签未经公证，系统可能拒绝启动。\n' "$app" "$version" "$hash"
