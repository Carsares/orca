# Shared by both macOS commands.
directory() {
    [[ -d $1 && -r $1 && -x $1 && $(cd -P "$1" && pwd -P) == "$1" ]] ||
        stop "目录不可用或经过符号链接：$1"
}
regular() {
    [[ -f $1 && ! -L $1 && -r $1 ]] || stop "文件异常 $1"
}
read_pin() {
    regular "$1"
    /usr/bin/perl -0777 -e '
        my $n = shift; my $s = <>;
        defined $s && $s =~ /\A([a-fA-F0-9]{$n})\n?\z/ or exit 1;
        print lc $1;
    ' "$2" "$1" || stop "指纹格式错误 $1"
}
digest() {
    /usr/bin/openssl dgst "-$1" -binary < "$2" | /usr/bin/od -v -An -tx1 | /usr/bin/tr -d ' \n'
}
certificate() {
    directory "$root"
    local cert="$root/personal.cer" fields
    regular "$cert"
    fingerprint=$(read_pin "$root/personal.sha256" 64)
    [[ $(digest sha256 "$cert") == "$fingerprint" ]] || stop "证书 SHA256 不匹配"
    /usr/bin/openssl x509 -inform DER -in "$cert" -outform DER -out "$tmp/leaf.der"
    /usr/bin/cmp -s "$cert" "$tmp/leaf.der" || stop "需要单张 DER 证书"
    fields=$(/usr/bin/openssl x509 -inform DER -in "$tmp/leaf.der" -noout -subject -issuer -nameopt RFC2253)
    [[ $(printf '%s\n' "$fields" | /usr/bin/sed -n 's/^subject= *//p') == "$(printf '%s\n' "$fields" | /usr/bin/sed -n 's/^issuer= *//p')" &&
       $fields == subject=* && $fields != *'Developer ID Application:'* ]] || stop "需要个人自签证书"
    identity=$(digest sha1 "$tmp/leaf.der")
    [[ $identity =~ ^[0-9a-f]{40}$ ]] || stop "证书 SHA1 异常"
}
feed() {
    local yaml="$1/Contents/Resources/app-update.yml"
    local owner
    owner=$(/usr/bin/sed -n "s/.*feed\.owner !== '\([a-zA-Z0-9-]*\)'.*/\1/p" "$here/../../electron-builder.config.cjs")
    [[ $owner =~ ^[a-zA-Z0-9-]+$ ]] || stop "无法读取仓库更新配置"
    directory "$1/Contents/Resources"
    regular "$yaml"
    EXPECTED_OWNER=$owner /usr/bin/perl -ne '
        chomp; next if /^ *$/;
        /\A([A-Za-z]+): +([A-Za-z0-9._-]+) *\z/ or die "unsupported YAML\n";
        die "duplicate key\n" if exists $v{$1}; $v{$1}=$2;
        END {
            exit 1 unless delete($v{provider}) eq "github" && delete($v{owner}) eq $ENV{EXPECTED_OWNER} && delete($v{repo}) eq "orca";
            exit 1 unless delete($v{updaterCacheDirName}) eq "orca-personal-updater";
            delete $v{releaseType} if $v{releaseType} =~ /^(draft|release|prerelease)$/;
            exit 1 if keys %v;
        }
    ' "$yaml" || stop "更新配置必须是仓库指定的标准 GitHub 配置"
}
field() {
    printf '%s\n' "$1" | /usr/bin/sed -n "s/^$2=//p"
}
requirement() {
    printf 'identifier "%s" and certificate leaf = H"%s"' "$1" "$identity"
}
personal_signature() {
    local path=$1 ident=$2 sig dr req team
    req=$(requirement "$ident")
    /usr/bin/codesign --verify --strict --all-architectures -R="$req" "$path" || stop "证书或标识不符 $path"
    /bin/rm -f "$tmp/cert0"
    sig=$(/usr/bin/codesign -d --verbose=4 --extract-certificates="$tmp/cert" "$path" 2>&1) || stop "提取签名失败 $path"
    regular "$tmp/cert0"
    team=$(field "$sig" TeamIdentifier)
    [[ $(digest sha256 "$tmp/cert0") == "$fingerprint" && $(field "$sig" Identifier) == "$ident" &&
       $sig != *Signature=adhoc* && $sig != *'Authority=Developer ID Application:'* &&
       ( -z $team || $team == 'not set' ) ]] || stop "不是指定个人签名 $path"
    dr=$(/usr/bin/codesign -d -r- "$path" 2>&1) || stop "无法读取指定要求"
    dr=$(printf '%s\n' "$dr" | /usr/bin/sed -n 's/^designated => //p' | /usr/bin/sed -E 's/certificate 0 = /certificate leaf = /;s/identifier ([a-zA-Z0-9_.-]+) and/identifier "\1" and/')
    [[ $dr == "$req" || $dr == "$(requirement "$ident" | /usr/bin/awk -F 'H"' '{print $1 "H\"" toupper($2)}')" ]] || stop "指定要求不匹配 $path"
}
