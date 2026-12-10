#requires -Version 5.1
<#
  寫入遊戲專案:把 GameInfo 工具匯出的 zip 照規則放進遊戲專案的 gameInfo 資料夾。
  不需要 Node.js / Python,Windows 內建的 PowerShell 5.1 就能跑。
  判斷規則跟工具網頁【寫入遊戲專案】(tool/deploy.js)相同,改規則時兩邊要一起改。

  用法:
    分析(不動任何檔案):
      info-write.ps1 -Zip <zip> -Target <遊戲專案根目錄或 gameInfo> -Out <結果.json>
    寫入:
      info-write.ps1 -Zip <zip> -Target <同上> -Action apply -Mode update|replace|new [選項] -Out <結果.json>
        -Book1Dst <相對路徑>   更新模式、專案有多個 Book1.xlsx 時,新的蓋到哪一個(預設最淺的那個)
        -WriteConvert yes|no   更新模式:Book1 旁邊要不要放工具附的第二代 convert.py(預設照分析建議)
        -CreateGameInfo        選的是遊戲專案根目錄、還沒有 gameInfo 時,允許建立
        -AllowUnknown          選的資料夾不像 gameInfo 時,仍然寫入(只能更新)
        -ConfirmWord 砍掉重練  砍掉重練一定要帶這個字
        -BackupDir <資料夾>    砍掉重練前的舊內容備份 zip 放哪(預設跟 zip 同一個資料夾)
        -NoBackup              砍掉重練不備份(不建議)

  安全規則:
    - 刪除只會發生在砍掉重練,而且只刪 gameInfo 資料夾「裡面」的東西;node_modules、.next、.git 保留。
    - 砍掉重練前硬性檢查:資料夾名稱是 gameInfo、裡面沒有遊戲專案根目錄的特徵(assets、.gitmodules…),
      刪之前再檢查一次。gameInfo 外面的東西一律不動。
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][string]$Zip,
  [string]$Target = '',
  [ValidateSet('analyze', 'apply', 'aoa')][string]$Action = 'analyze',
  [ValidateSet('', 'new', 'update', 'replace')][string]$Mode = '',
  [string]$Book1Dst = '',
  [ValidateSet('', 'yes', 'no')][string]$WriteConvert = '',
  [switch]$CreateGameInfo,
  [switch]$AllowUnknown,
  [string]$ConfirmWord = '',
  [string]$BackupDir = '',
  [switch]$NoBackup,
  [string]$Out = ''
)

$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch {}
$OutputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem, System.Web.Extensions
# 相對路徑以 PowerShell 目前位置為準(.NET 的目前目錄可能不一樣)
if ($Out) { $Out = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Out) }
if ($BackupDir) { $BackupDir = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($BackupDir) }

if (-not ('InfoWriteHelper' -as [type])) {
  Add-Type -TypeDefinition @'
using System;
public static class InfoWriteHelper {
  // 跟 codegen.js 的 fingerprintHash 相同(cyrb53;文字檔把 CRLF 當 LF 算)
  public static string Cyrb53(byte[] bytes, bool text) {
    uint h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    unchecked {
      for (int i = 0; i < bytes.Length; i++) {
        byte b = bytes[i];
        if (text && b == 13 && i + 1 < bytes.Length && bytes[i + 1] == 10) continue;
        h1 = (h1 ^ b) * 2654435761u;
        h2 = (h2 ^ b) * 1597334677u;
      }
      h1 = (h1 ^ (h1 >> 16)) * 2246822507u;
      h1 ^= (h2 ^ (h2 >> 13)) * 3266489909u;
      h2 = (h2 ^ (h2 >> 16)) * 2246822507u;
      h2 ^= (h1 ^ (h1 >> 13)) * 3266489909u;
    }
    ulong v = 4294967296UL * (2097151UL & h2) + h1;
    return v.ToString("x").PadLeft(14, '0');
  }
  public static bool Same(byte[] a, byte[] b) {
    if (a == null || b == null || a.Length != b.Length) return false;
    for (int i = 0; i < a.Length; i++) if (a[i] != b[i]) return false;
    return true;
  }
}
'@
}

# ---- 跟 deploy.js / codegen.js 相同的常數 ----
$EXPORT_BOOK1_PATH = 'convertTranslate/convertTranslate/Book1.xlsx'
$EXPORT_CONVERT_PY_PATH = 'convertTranslate/convertTranslate/convert.py'
$SPEC_BACKUP_PATH = 'tool-backup/spec.json'
$FP_ALGO = 'cyrb53-lf'
$FP_BINARY_EXT = '\.(xlsx|xls|png|jpe?g|gif|webp|ico|ttf|otf|woff2?|mp3|ogg|wav)$'
$KEEP_TOP = @('node_modules', '.next', '.git')
$SKIP_DIRS = @('node_modules', '.next', '.git')
$REPO_MARKERS = @('assets', 'library', 'settings', 'profiles', 'extensions', 'temp', 'Plugin',
  '.creator', '.gitmodules', 'creator.d.ts', 'gameInfo', 'preview-template')
$XLSX_TYPE = 'GameLoadingPage'
$CONFIRM_WORD = '砍掉重練'

function Say([string]$msg) { Write-Host $msg }
function NewList { , (New-Object System.Collections.ArrayList) }   # 不用 List[object]:PowerShell 5.1 對它用 @() 會出錯
function NewDict { , (New-Object 'System.Collections.Generic.Dictionary[string,object]') }   # 分大小寫

function Write-Result($obj) {
  $json = $obj | ConvertTo-Json -Depth 10
  if ($Out) {
    [IO.File]::WriteAllText($Out, $json, (New-Object Text.UTF8Encoding($false)))
    Say "結果已寫到 $Out"
  } else {
    Say '===JSON==='
    $json
  }
}

function DirOf([string]$rel) { if ($rel.Contains('/')) { $rel -creplace '[^/]+$', '' } else { '' } }
function Depth([string]$rel) { ($rel -split '/').Count - 1 }
function SortOrdinal($arr) { $a = [string[]]@($arr); [Array]::Sort($a, [StringComparer]::Ordinal); , $a }

# ============================================================
# 純邏輯(對照 deploy.js)
# ============================================================
function Get-RepoMarkers($names) {
  $lower = @{}
  foreach ($n in @($names)) { $lower[([string]$n).ToLowerInvariant()] = 1 }
  , @($REPO_MARKERS | Where-Object { $lower.ContainsKey($_.ToLowerInvariant()) })
}

function Get-FolderKind($tops) {
  if ((Get-RepoMarkers @($tops | ForEach-Object { $_.Name })).Count) { return 'repo' }
  if (@($tops | Where-Object { $_.Name -ceq 'pages' -and $_.IsDir }).Count) { return 'gameinfo' }
  if (-not @($tops | Where-Object { $SKIP_DIRS -cnotcontains $_.Name }).Count) { return 'empty' }
  'unknown'
}

function Get-ReplaceBlocked([string]$dirName, $topNames) {
  if ($dirName.ToLowerInvariant() -ne 'gameinfo') {
    return "選的資料夾叫「$dirName」,不是 gameInfo。砍掉重練只能用在名稱是 gameInfo 的資料夾。"
  }
  $hit = Get-RepoMarkers $topNames
  if ($hit.Count) { return "資料夾裡有 $($hit -join '、'),看起來是遊戲專案的根目錄,不是 gameInfo。" }
  $null
}

function Test-Junk([string]$r) {
  ($r -cmatch '(^|/)(__MACOSX|node_modules|\.git)/') -or ($r -cmatch '(^|/)(\._[^/]*|\.DS_Store|~\$[^/]*)$')
}

function Get-ZipLayout($names) {
  $ns = @($names | Where-Object { $_ -and -not $_.EndsWith('/') })
  $spec = @($ns | Where-Object { $_ -ceq $SPEC_BACKUP_PATH -or $_.EndsWith('/' + $SPEC_BACKUP_PATH, [StringComparison]::Ordinal) } |
      Sort-Object @{ e = { ($_ -split '/').Count } }, @{ e = { $_.Length } }) | Select-Object -First 1
  $root = ''
  if ($spec) { $root = $spec.Substring(0, $spec.Length - $SPEC_BACKUP_PATH.Length) }
  else {
    $idx = @($ns | Where-Object { $_ -cmatch '(^|/)pages/index\.tsx$' } |
        Sort-Object @{ e = { ($_ -split '/').Count } }, @{ e = { $_.Length } }) | Select-Object -First 1
    if ($idx) { $root = $idx -creplace 'pages/index\.tsx$', '' }
  }
  $rels = @($ns | Where-Object { $_.StartsWith($root, [StringComparison]::Ordinal) } | ForEach-Object { $_.Substring($root.Length) })
  $book1Rel = $null
  if ($rels -ccontains $EXPORT_BOOK1_PATH) { $book1Rel = $EXPORT_BOOK1_PATH }
  else {
    $c = SortOrdinal @($rels | Where-Object { $_ -match '^i18n-excel/[^/]+\.xlsx$' -and -not (Test-Junk $_) })
    if ($c.Count) { $book1Rel = $c[0] }
  }
  $convertRel = if ($rels -ccontains $EXPORT_CONVERT_PY_PATH) { $EXPORT_CONVERT_PY_PATH } else { $null }
  $copy = @($rels | Where-Object {
      -not (Test-Junk $_) -and $_ -cne $book1Rel -and $_ -cne $convertRel -and
      $_ -cnotmatch '^(tool-backup|i18n-excel)/' -and $_ -cne 'DEPLOY-README.md' })
  @{ root = $root; specRel = $(if ($spec) { $SPEC_BACKUP_PATH } else { $null }); book1Rel = $book1Rel
    convertRel = $convertRel; copy = $copy; hasIndex = ($rels -ccontains 'pages/index.tsx') }
}

function Get-Book1Candidates($dstRels) {
  , @(@($dstRels | Where-Object { $_ -cmatch '(^|/)Book1\.xlsx$' -and $_ -cnotmatch '(^|/)node_modules/' }) |
      Sort-Object @{ e = { ($_ -split '/').Count } }, @{ e = { $_ } })
}

function Get-ConvertPyGen([string]$text) {
  if ($text -cmatch 'USE_SECOND_TYPES') { return 2 }
  if ($text -cmatch 'read_excel' -and $text -cmatch 'iloc\[:, *0\]') { return 1 }
  0
}

function Get-ConvertAdvice([string]$book1Dst, $gen) {
  $where = DirOf $book1Dst
  if (-not $where) { $where = '(gameInfo 根目錄)' }
  if ($gen -eq 2) { return @{ offer = $false; def = $false; warn = $false; note = "專案的 convert.py 已經是第二代($where),維持原樣。" } }
  if ((Depth $book1Dst) -ne 2) {
    $n = "專案的 Book1 在 $where,不是 gameInfo 下兩層,第二代 convert.py 放這裡會寫錯位置,所以不放。"
    if ($gen -eq 1) { $n += '這裡原本的 convert.py 是第一代,讀不了工具的 Book1 格式,' }
    $n += '要統一成新結構請改用【砍掉重練】。'
    return @{ offer = $false; def = $false; warn = $true; note = $n }
  }
  if ($gen -eq 1) { return @{ offer = $true; def = $true; warn = $true; note = "專案的 convert.py 是第一代($where),讀不了工具的 Book1 格式(會把 type 欄當成 key)。建議換成第二代。" } }
  if ($gen -eq 0) { return @{ offer = $true; def = $false; warn = $true; note = "專案的 convert.py 認不出是第幾代($where),預設不換;確定要換成工具附的第二代再選放。" } }
  @{ offer = $true; def = $true; warn = $false; note = "專案的 Book1 旁邊沒有 convert.py($where),一起放工具附的第二代。" }
}

function Get-Plan([string]$mode, $layout, $dstRels, [string]$book1Dst, [bool]$writeConvert) {
  $book1To = if ($layout.book1Rel) { $EXPORT_BOOK1_PATH } else { $null }
  $convertTo = if ($layout.convertRel) { $EXPORT_CONVERT_PY_PATH } else { $null }
  if ($mode -eq 'update' -and $book1Dst -and $layout.book1Rel) {
    $book1To = $book1Dst
    $convertTo = if ($layout.convertRel -and $writeConvert) { (DirOf $book1To) + 'convert.py' } else { $null }
  }
  $writes = NewList
  foreach ($r in $layout.copy) { [void]$writes.Add(@{ rel = $r; from = $r }) }
  if ($book1To) { [void]$writes.Add(@{ rel = $book1To; from = $layout.book1Rel }) }
  if ($convertTo) { [void]$writes.Add(@{ rel = $convertTo; from = $layout.convertRel }) }
  $have = @{}; foreach ($r in $dstRels) { $have[$r.ToLowerInvariant()] = 1 }
  $writing = @{}; foreach ($w in $writes) { $writing[$w.rel.ToLowerInvariant()] = 1 }
  foreach ($w in $writes) { $w.exists = $have.ContainsKey($w.rel.ToLowerInvariant()) }
  $del = @()
  if ($mode -eq 'replace') {
    $del = @($dstRels | Where-Object { -not $writing.ContainsKey($_.ToLowerInvariant()) -and $KEEP_TOP -cnotcontains ($_ -split '/')[0] })
  }
  @{ writes = $writes; del = $del; book1To = $book1To; convertTo = $convertTo }
}

function Get-TopEntries($dstRels) {
  SortOrdinal @(@($dstRels | ForEach-Object { ($_ -split '/')[0] }) | Select-Object -Unique | Where-Object { $KEEP_TOP -cnotcontains $_ })
}

# ---- Book1(對照 archive.js xlsxParse + codegen.js book1ExtraFromAoa)----
function Read-XlsxAoa([byte[]]$bytes) {
  $ms = New-Object IO.MemoryStream(, $bytes)
  $xz = New-Object IO.Compression.ZipArchive($ms, [IO.Compression.ZipArchiveMode]::Read)
  try {
    $byName = NewDict
    foreach ($e in $xz.Entries) { $byName[$e.FullName] = $e }
    $readXml = {
      param($n)
      $s = $byName[$n].Open()
      try { $sr = New-Object IO.StreamReader($s, [Text.Encoding]::UTF8); $txt = $sr.ReadToEnd() } finally { $s.Dispose() }
      $txt = $txt.Replace("`r`n", "`n").Replace("`r", "`n")   # XML 規範的換行正規化(瀏覽器 DOMParser 會做,.NET 這裡不會)
      $x = New-Object Xml.XmlDocument
      $x.PreserveWhitespace = $true
      $x.XmlResolver = $null
      $x.LoadXml($txt)
      , $x
    }
    $shared = NewList
    if ($byName.ContainsKey('xl/sharedStrings.xml')) {
      $doc = & $readXml 'xl/sharedStrings.xml'
      foreach ($si in $doc.GetElementsByTagName('si')) {
        $sb = New-Object Text.StringBuilder
        foreach ($t in $si.GetElementsByTagName('t')) { [void]$sb.Append($t.InnerText) }
        [void]$shared.Add($sb.ToString())
      }
    }
    $sheet = if ($byName.ContainsKey('xl/worksheets/sheet1.xml')) { 'xl/worksheets/sheet1.xml' } else {
      (SortOrdinal @($byName.Keys | Where-Object { $_ -cmatch '^xl/worksheets/sheet\d+\.xml$' })) | Select-Object -First 1 }
    if (-not $sheet) { throw 'xlsx 裡找不到工作表' }
    $doc = & $readXml $sheet
    $rows = @{}; $maxR = -1
    foreach ($row in $doc.GetElementsByTagName('row')) {
      $r = [int]$row.GetAttribute('r') - 1
      if ($r -lt 0) { continue }
      if (-not $rows.ContainsKey($r)) { $rows[$r] = @{} }
      if ($r -gt $maxR) { $maxR = $r }
      foreach ($c in $row.GetElementsByTagName('c')) {
        $ref = $c.GetAttribute('r'); $ci = 0
        foreach ($ch in $ref.ToCharArray()) { if ($ch -cge 'A' -and $ch -cle 'Z') { $ci = $ci * 26 + ([int]$ch - 64) } else { break } }
        $ci--
        if ($ci -lt 0) { continue }
        $t = $c.GetAttribute('t'); $v = ''
        if ($t -ceq 'inlineStr') {
          $sb = New-Object Text.StringBuilder
          foreach ($x in $c.GetElementsByTagName('t')) { [void]$sb.Append($x.InnerText) }
          $v = $sb.ToString()
        } else {
          $vEl = $c.GetElementsByTagName('v').Item(0)
          if ($null -ne $vEl) {
            if ($t -ceq 's') { $i = [int]$vEl.InnerText; $v = if ($i -ge 0 -and $i -lt $shared.Count) { $shared[$i] } else { '' } }
            else { $v = $vEl.InnerText }
          }
        }
        $rows[$r][$ci] = $v
      }
    }
    $aoa = NewList
    for ($r = 0; $r -le $maxR; $r++) {
      $cells = $rows[$r]
      if (-not $cells -or -not $cells.Count) { [void]$aoa.Add([string[]]@()); continue }
      $n = ($cells.Keys | Measure-Object -Maximum).Maximum + 1
      $arr = New-Object string[] $n
      foreach ($k in $cells.Keys) { $arr[$k] = $cells[$k] }
      [void]$aoa.Add($arr)
    }
    , $aoa
  } finally { $xz.Dispose(); $ms.Dispose() }
}

function Get-Book1Extra($aoa, [string]$source) {
  if (-not $aoa -or -not $aoa.Count) { return $null }
  $cell = { param($row, $i) if ($row -and $i -lt $row.Length -and $null -ne $row[$i]) { [string]$row[$i] } else { '' } }
  $row0 = $aoa[0]
  $head = @(for ($i = 0; $i -lt $row0.Length; $i++) { (& $cell $row0 $i).Trim() })
  $h0 = if ($head.Count -gt 0) { $head[0] } else { '' }
  $h1 = if ($head.Count -gt 1) { $head[1] } else { '' }
  if ($h0.ToLowerInvariant() -ne 'type' -or $h1.ToLowerInvariant() -ne 'key') { return $null }
  $colIdx = @(for ($i = 2; $i -lt $head.Count; $i++) { if ($head[$i]) { $i } })
  if (-not $colIdx.Count) { return $null }
  $low = { param($row, $i) (& $cell $row $i).Trim().ToLowerInvariant() }
  $allCodes = { param($row) foreach ($i in $colIdx) { if ((& $cell $row $i).Trim() -cnotmatch '^[A-Za-z]{2}(?:-[A-Za-z]{2})?$') { return $false } }; $true }
  $codeRow = -1
  for ($r = 1; $r -lt $aoa.Count; $r++) { if ((& $low $aoa[$r] 0) -ceq 'lang' -or (& $low $aoa[$r] 1) -ceq 'lang2') { $codeRow = $r; break } }
  if ($codeRow -lt 0) { for ($r = 1; $r -lt $aoa.Count; $r++) { if ((& $allCodes $aoa[$r]) -and (-not (& $low $aoa[$r] 0) -or -not (& $low $aoa[$r] 1))) { $codeRow = $r; break } } }
  if ($codeRow -lt 0) { for ($r = 1; $r -lt $aoa.Count; $r++) { if (& $allCodes $aoa[$r]) { $codeRow = $r; break } } }
  $columns = @(foreach ($i in $colIdx) { @{ name = $head[$i]; lang2 = $(if ($codeRow -gt 0) { (& $cell $aoa[$codeRow] $i).Trim() } else { '' }) } })
  $rows = NewList
  for ($r = 1; $r -lt $aoa.Count; $r++) {
    if ($r -eq $codeRow) { continue }
    $row = $aoa[$r]
    $type = (& $cell $row 0).Trim(); $key = (& $cell $row 1).Trim()
    if (-not $type -or -not $key) { continue }
    if ($type.ToLowerInvariant() -ceq 'lang') { continue }
    if ($type -ceq $XLSX_TYPE) { continue }
    if ($type -ceq 'GameName' -and $key -ceq 'game-name') { continue }
    [void]$rows.Add(@{ type = (& $cell $row 0); key = (& $cell $row 1); cells = @(foreach ($i in $colIdx) { & $cell $row $i }) })
  }
  if (-not $rows.Count) { return $null }
  @{ source = $source; columns = $columns; rows = $rows }
}

function Get-LostBook1Rows($oldExtra, $newExtra) {
  $has = New-Object System.Collections.Generic.HashSet[string]
  if ($newExtra) { foreach ($r in $newExtra.rows) { [void]$has.Add(([string]$r.type).Trim() + [char]0 + ([string]$r.key).Trim()) } }
  $outRows = NewList
  if ($oldExtra) {
    foreach ($r in $oldExtra.rows) {
      $t = ([string]$r.type).Trim(); $k = ([string]$r.key).Trim()
      if (-not $has.Contains($t + [char]0 + $k)) { [void]$outRows.Add(@{ type = $t; key = $k }) }
    }
  }
  , $outRows
}

function Get-RowSummary($rows) {
  $order = NewList; $n = @{}
  foreach ($r in $rows) { $t = ([string]$r.type).Trim(); if (-not $n.ContainsKey($t)) { $n[$t] = 0; [void]$order.Add($t) }; $n[$t]++ }
  (@($order | ForEach-Object { "$_ $($n[$_])" })) -join '、'
}

# ============================================================
# 檔案系統
# ============================================================
function Get-Tops([string]$dir) {
  , @(Get-ChildItem -LiteralPath $dir -Force | ForEach-Object { @{ Name = $_.Name; IsDir = $_.PSIsContainer } })
}

function Get-DstFiles([string]$root) {
  $outList = New-Object System.Collections.Generic.List[string]
  $stack = New-Object System.Collections.Generic.Stack[string]
  $stack.Push('')
  $lastSay = 0
  while ($stack.Count) {
    $rel = $stack.Pop()
    $full = if ($rel) { Join-Path $root ($rel.TrimEnd('/').Replace('/', '\')) } else { $root }
    foreach ($f in [IO.Directory]::GetFiles($full)) { $outList.Add($rel + [IO.Path]::GetFileName($f)) }
    $subs = [IO.Directory]::GetDirectories($full)
    [Array]::Reverse($subs)
    foreach ($d in $subs) {
      $name = [IO.Path]::GetFileName($d)
      if ($SKIP_DIRS -ccontains $name) { continue }
      $stack.Push($rel + $name + '/')
    }
    if ($outList.Count - $lastSay -ge 2000) { $lastSay = $outList.Count; Say "  讀取專案資料夾:已找到 $($outList.Count) 個檔案,目前在 $rel" }
  }
  , $outList.ToArray()
}

function FullOf([string]$root, [string]$rel) { [IO.Path]::Combine($root, $rel.Replace('/', '\')) }

# ============================================================
# aoa:測試用,把 xlsx 第一張表輸出成 JSON
# ============================================================
if ($Action -eq 'aoa') {
  $aoa = Read-XlsxAoa ([IO.File]::ReadAllBytes((Resolve-Path -LiteralPath $Zip).Path))
  $o = @{ aoa = @($aoa | ForEach-Object { , @($_ | ForEach-Object { if ($null -eq $_) { '' } else { $_ } }) }); extra = (Get-Book1Extra $aoa 'test') }
  Write-Result $o
  return
}

# ============================================================
# 讀 zip
# ============================================================
if (-not $Target) { throw '要給 -Target(遊戲專案根目錄或 gameInfo 資料夾)' }
$zipPath = (Resolve-Path -LiteralPath $Zip).Path
Say "讀取 zip:$zipPath"
$za = [IO.Compression.ZipFile]::Open($zipPath, [IO.Compression.ZipArchiveMode]::Read, [Text.Encoding]::UTF8)
try {
  $entry = NewDict
  foreach ($e in $za.Entries) { $entry[$e.FullName.Replace('\', '/')] = $e }
  function ZipBytes([string]$rel) {
    $e = $entry[$layout.root + $rel]
    $s = $e.Open()
    try { $ms = New-Object IO.MemoryStream; $s.CopyTo($ms); , $ms.ToArray() } finally { $s.Dispose() }
  }
  $layout = Get-ZipLayout @($entry.Keys)
  if (-not $layout.hasIndex) { throw "$([IO.Path]::GetFileName($zipPath)) 裡找不到 pages/index.tsx,不是工具匯出的 zip。" }

  # ---- zip 本身:設定備份、指紋、Book1 的遊戲端列 ----
  $spec = $null; $fp = $null
  if ($layout.specRel) {
    Say '檢查 zip 內容:讀設定備份 tool-backup/spec.json'
    $ser = New-Object Web.Script.Serialization.JavaScriptSerializer
    $ser.MaxJsonLength = [int]::MaxValue
    $spec = $ser.DeserializeObject([Text.Encoding]::UTF8.GetString((ZipBytes $layout.specRel)).TrimStart([char]0xFEFF))
    if ($spec.ContainsKey('exportFingerprint') -and $spec['exportFingerprint']) {
      $f = $spec['exportFingerprint']
      $changed = NewList; $missing = NewList
      if ($f['algo'] -cne $FP_ALGO -or -not $f['files']) { $fp = @{ status = 'unknown'; changed = @(); missing = @() } }
      else {
        Say "檢查 zip 內容:比對匯出指紋($($f['files'].Count) 個檔案)"
        foreach ($p in $f['files'].Keys) {
          if (-not $entry.ContainsKey($layout.root + $p)) { [void]$missing.Add($p); continue }
          $h = [InfoWriteHelper]::Cyrb53((ZipBytes $p), ($p -notmatch $FP_BINARY_EXT))
          if ($h -cne $f['files'][$p]) { [void]$changed.Add($p) }
        }
        $fp = @{ status = $(if ($changed.Count -or $missing.Count) { 'changed' } else { 'ok' }); changed = $changed; missing = $missing }
      }
    }
  }
  $newExtra = $null
  if ($layout.book1Rel) { Say "檢查 zip 內容:讀 $($layout.book1Rel)"; $newExtra = Get-Book1Extra (Read-XlsxAoa (ZipBytes $layout.book1Rel)) $layout.book1Rel }
  $gameName = [IO.Path]::GetFileName($zipPath); $gameCode = ''
  if ($spec -and $spec.ContainsKey('meta') -and $spec['meta']) {
    $m = $spec['meta']; $nm = ''
    if ($m.ContainsKey('name') -and $m['name']) { $nm = if ($m['name']['cht']) { $m['name']['cht'] } else { [string]$m['name']['en'] } }
    $gameCode = ([string]$m['code']).ToUpperInvariant()
    $gameName = "$nm($gameCode)"
  }

  # ---- 目的資料夾 ----
  $targetPath = (Resolve-Path -LiteralPath $Target).Path.TrimEnd('\')
  if (-not (Test-Path -LiteralPath $targetPath -PathType Container)) { throw "-Target 不是資料夾:$targetPath" }
  $tops = Get-Tops $targetPath
  $kind = Get-FolderKind $tops
  $resolve = ''; $gi = $targetPath; $needCreate = $false
  if ($kind -eq 'repo') {
    $sub = @($tops | Where-Object { $_.IsDir -and $_.Name.ToLowerInvariant() -eq 'gameinfo' }) | Select-Object -First 1
    if ($sub) { $resolve = 'repo-sub'; $gi = Join-Path $targetPath $sub.Name }
    else { $resolve = 'repo-create'; $gi = Join-Path $targetPath 'gameInfo'; $needCreate = $true }
  } elseif ($kind -eq 'unknown') { $resolve = 'unknown' }
  else { $resolve = $kind }
  $repoMarkers = Get-RepoMarkers @($tops | ForEach-Object { $_.Name })

  $dstRels = @()
  if (-not $needCreate) {
    Say "讀取專案資料夾:$gi(node_modules、.next、.git 不讀)"
    $dstRels = Get-DstFiles $gi
  }
  $giName = [IO.Path]::GetFileName($gi)
  $giTops = if ($needCreate) { @() } else { Get-Tops $gi }
  $topNames = @(@($dstRels | ForEach-Object { ($_ -split '/')[0] }) + @($giTops | ForEach-Object { $_.Name }) | Select-Object -Unique)
  $blocked = Get-ReplaceBlocked $giName $topNames
  if (-not $blocked -and $resolve -eq 'unknown') { $blocked = '選的資料夾裡沒有 pages/,看起來不是 gameInfo,只能用更新。' }
  $cands = Get-Book1Candidates $dstRels
  $modesAllowed = if ($dstRels.Count) { @('update', 'replace') } else { @('new') }

  # ---- 各模式的清單 ----
  $readDst = { param($rel) , [IO.File]::ReadAllBytes((FullOf $gi $rel)) }
  $dstByKey = @{}   # 小寫 → 專案裡實際的相對路徑(Windows 檔名不分大小寫)
  foreach ($r in $dstRels) { $dstByKey[$r.ToLowerInvariant()] = $r }
  $extraCache = @{}
  $oldExtraOf = {
    param($rel)
    if (-not $extraCache.ContainsKey($rel)) {
      Say "檢查專案原本的 Book1:讀 $rel"
      try { $extraCache[$rel] = Get-Book1Extra (Read-XlsxAoa (& $readDst $rel)) $rel }
      catch { Say "  讀不了舊 Book1:$rel($($_.Exception.Message))"; $extraCache[$rel] = $null }
    }
    $extraCache[$rel]
  }
  $lostOf = {
    param($books)
    $l = NewList
    foreach ($b in $books) { foreach ($r in (Get-LostBook1Rows (& $oldExtraOf $b) $newExtra)) { $r.book = $b; [void]$l.Add($r) } }
    , $l
  }

  # ---- git 裡最後一次 commit(HEAD)的 Book1 ----
  # 上次寫入還沒 commit 時,磁碟上的 Book1 可能已經被換掉(遊戲端文字列已經不見);
  # 只跟磁碟比對會抓不到,所以也跟 HEAD 的 Book1 比
  $gitInfo = [ordered]@{ ok = $false; root = $null; branch = $null; prefix = ''; headBook1 = @(); note = '' }
  $headExtra = @{}
  function Invoke-GitBytes([string]$dir, [string[]]$gitArgs) {
    $psi = New-Object Diagnostics.ProcessStartInfo
    $psi.FileName = 'git'
    $psi.Arguments = (@($gitArgs | ForEach-Object { if ($_ -match '[\s"]') { '"' + $_.Replace('"', '\"') + '"' } else { $_ } })) -join ' '
    $psi.WorkingDirectory = $dir
    $psi.UseShellExecute = $false; $psi.RedirectStandardOutput = $true; $psi.RedirectStandardError = $true; $psi.CreateNoWindow = $true
    $pr = [Diagnostics.Process]::Start($psi)
    $errTask = $pr.StandardError.ReadToEndAsync()
    $ms = New-Object IO.MemoryStream
    $pr.StandardOutput.BaseStream.CopyTo($ms)
    $pr.WaitForExit()
    if ($pr.ExitCode -ne 0) { throw "git $($gitArgs -join ' ') 失敗:$($errTask.Result.Trim())" }
    , $ms.ToArray()
  }
  function Invoke-GitText([string]$dir, [string[]]$gitArgs) { [Text.Encoding]::UTF8.GetString((Invoke-GitBytes $dir $gitArgs)).Trim() }
  if (Get-Command git -ErrorAction SilentlyContinue) {
    try {
      $gitDir = if (Test-Path -LiteralPath $gi) { $gi } else { $targetPath }
      $top = Invoke-GitText $gitDir @('rev-parse', '--show-toplevel')
      $gitInfo.root = $top
      $gitInfo.branch = Invoke-GitText $gitDir @('rev-parse', '--abbrev-ref', 'HEAD')
      $topFull = [IO.Path]::GetFullPath($top.Replace('/', '\')).TrimEnd('\')
      $giFull = [IO.Path]::GetFullPath($gi).TrimEnd('\')
      if ($giFull -ieq $topFull) { $prefix = '' }
      elseif ($giFull.StartsWith($topFull + '\', [StringComparison]::OrdinalIgnoreCase)) { $prefix = $giFull.Substring($topFull.Length + 1).Replace('\', '/') + '/' }
      else { throw 'gameInfo 不在這個 git 倉庫裡' }
      $gitInfo.prefix = $prefix
      Say "檢查 git 最後一次 commit 的 Book1($top,$($gitInfo.branch))"
      $all = (Invoke-GitText $top @('-c', 'core.quotePath=false', 'ls-tree', '-r', '--name-only', 'HEAD')) -split "`n"
      foreach ($full in $all) {
        $full = $full.TrimEnd("`r")
        if (-not $full.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase)) { continue }
        $h = $full.Substring($prefix.Length)
        if ($h -cnotmatch '(^|/)Book1\.xlsx$' -or $h -cmatch '(^|/)node_modules/') { continue }
        try { $headExtra[$h] = Get-Book1Extra (Read-XlsxAoa (Invoke-GitBytes $top @('show', "HEAD:$full"))) "HEAD:$full" }
        catch { Say "  讀不了 HEAD 的 Book1:$full($($_.Exception.Message))" }
      }
      $gitInfo.headBook1 = @($headExtra.Keys | Sort-Object)
      $gitInfo.ok = $true
    } catch { $gitInfo.note = $_.Exception.Message }
  } else { $gitInfo.note = '這台電腦沒有 git' }

  function Get-ModeDetail([string]$mode) {
    $book1 = $null; $advice = $null; $gen = $null
    if ($mode -eq 'update' -and $cands.Count -and $layout.book1Rel) {
      $book1 = $cands[0]
      if ($Book1Dst) {
        $book1 = @($cands | Where-Object { $_.ToLowerInvariant() -eq $Book1Dst.Replace('\', '/').ToLowerInvariant() }) | Select-Object -First 1
        if (-not $book1) { throw "-Book1Dst $Book1Dst 不在專案的 Book1.xlsx 清單裡:$($cands -join '、')" }
      }
    }
    if ($mode -eq 'update' -and $book1 -and $layout.convertRel) {
      $cp = (DirOf $book1) + 'convert.py'
      $cpHit = $dstByKey[$cp.ToLowerInvariant()]
      if ($cpHit) { $gen = Get-ConvertPyGen ([Text.Encoding]::UTF8.GetString((& $readDst $cpHit))) }
      $advice = Get-ConvertAdvice $book1 $gen
    }
    $wc = $true
    if ($advice) { $wc = if ($advice.offer -and $WriteConvert) { $WriteConvert -eq 'yes' } else { [bool]$advice.def } }
    $plan = Get-Plan $mode $layout $dstRels $book1 $wc
    $same = NewList
    if ($mode -eq 'update') {
      $ex = @($plan.writes | Where-Object { $_.exists })
      $i = 0
      foreach ($w in $ex) {
        $i++
        if ($i % 200 -eq 0) { Say "比對檔案內容(一樣的就不寫):$i / $($ex.Count)" }
        $hit = $dstByKey[$w.rel.ToLowerInvariant()]
        if ([InfoWriteHelper]::Same((ZipBytes $w.from), (& $readDst $hit))) { [void]$same.Add($w.rel) }
      }
    }
    $books = if ($mode -eq 'replace') { $cands } elseif ($book1) { @($book1) } else { @() }
    $lost = & $lostOf $books
    # HEAD 的 Book1:這次會被蓋掉/刪掉的、或磁碟上已經不見的,裡面有、新 Book1 沒有、上面也還沒報過的列
    $seen = New-Object System.Collections.Generic.HashSet[string]
    foreach ($r in $lost) { [void]$seen.Add($r.type + [char]0 + $r.key) }
    $headLost = NewList
    foreach ($h in @($headExtra.Keys | Sort-Object)) {
      $hk = $h.ToLowerInvariant()
      $touched = ($mode -eq 'replace') -or (-not $dstByKey.ContainsKey($hk)) -or ($book1 -and $hk -eq $book1.ToLowerInvariant())
      if (-not $touched) { continue }
      foreach ($r in (Get-LostBook1Rows $headExtra[$h] $newExtra)) {
        if ($seen.Add($r.type + [char]0 + $r.key)) { $r.book = $h; [void]$headLost.Add($r) }
      }
    }
    $delTop = [object[]]@()
    if ($mode -eq 'replace') { $delTop = [object[]](Get-TopEntries $dstRels) }
    @{
      mode = $mode
      add = @($plan.writes | Where-Object { -not $_.exists } | ForEach-Object { $_.rel })
      overwrite = @($plan.writes | Where-Object { $_.exists -and -not $same.Contains($_.rel) } | ForEach-Object { $_.rel })
      same = @($same)
      del = @($plan.del)
      delTop = $delTop
      book1To = $plan.book1To; convertTo = $plan.convertTo; book1Dst = $book1
      convertAdvice = $advice; writeConvert = $wc
      lost = @($lost); lostSummary = (Get-RowSummary $lost)
      headLost = @($headLost); headLostSummary = (Get-RowSummary $headLost)
      writes = $plan.writes
    }
  }

  $zipInfo = [ordered]@{
    path = $zipPath; gameName = $gameName; code = $gameCode
    fileCount = $layout.copy.Count + [int][bool]$layout.book1Rel + [int][bool]$layout.convertRel
    root = $layout.root; hasSpec = [bool]$spec
    fingerprint = $(if (-not $spec) { 'nospec' } elseif (-not $fp) { 'none' } else { $fp.status })
    fpChanged = [object[]]@(if ($fp) { $fp.changed }); fpMissing = [object[]]@(if ($fp) { $fp.missing })
    book1Rel = $layout.book1Rel; convertRel = $layout.convertRel
    extraRows = $(if ($newExtra) { $newExtra.rows.Count } else { 0 }); extraSummary = $(if ($newExtra) { Get-RowSummary $newExtra.rows } else { '' })
  }
  $targetInfo = [ordered]@{
    input = $targetPath; kind = $kind; resolve = $resolve; gameInfo = $gi; needCreate = $needCreate
    repoMarkers = @($repoMarkers); fileCount = $dstRels.Count
    replaceBlocked = $blocked; book1Candidates = @($cands); modesAllowed = @($modesAllowed)
    git = $gitInfo
  }

  # ============================================================
  # 分析
  # ============================================================
  if ($Action -eq 'analyze') {
    $modes = [ordered]@{}
    foreach ($m in $modesAllowed) {
      $d = Get-ModeDetail $m
      $d.Remove('writes')
      $modes[$m] = $d
    }
    Write-Result ([ordered]@{ action = 'analyze'; zip = $zipInfo; target = $targetInfo; modes = $modes })
    return
  }

  # ============================================================
  # 寫入
  # ============================================================
  if (-not $Mode) { throw '寫入要指定 -Mode(new / update / replace)' }
  if ($modesAllowed -notcontains $Mode) { throw "這個資料夾不能用 $Mode 模式,能用的是:$($modesAllowed -join '、')" }
  if ($resolve -eq 'unknown' -and -not $AllowUnknown) { throw "「$gi」看起來不是 gameInfo(沒有 pages/)。確定要寫入請加 -AllowUnknown(只能更新)。" }
  if ($needCreate -and -not $CreateGameInfo) { throw "「$targetPath」是遊戲專案根目錄,還沒有 gameInfo。要建立請加 -CreateGameInfo。" }
  if ($Mode -eq 'replace') {
    if ($blocked) { throw "不能砍掉重練,沒有刪任何檔案:$blocked" }
    if ($ConfirmWord -cne $CONFIRM_WORD) { throw "砍掉重練要帶 -ConfirmWord $CONFIRM_WORD,沒有刪任何檔案。" }
  }
  $d = Get-ModeDetail $Mode
  $failed = NewList
  $backupPath = $null
  if ($needCreate) { Say "建立 $gi"; [void][IO.Directory]::CreateDirectory($gi) }

  if ($Mode -eq 'replace') {
    # 動手前再擋一次(重新讀磁碟上的最上層):就算前面哪裡判斷錯,也絕不刪 gameInfo 以外的東西
    $nowTops = @(Get-Tops $gi | ForEach-Object { $_.Name })
    $again = Get-ReplaceBlocked ([IO.Path]::GetFileName($gi)) $nowTops
    if (-not $again -and (Get-RepoMarkers @(Get-Tops (Split-Path -Parent $gi) | ForEach-Object { $_.Name })).Count -eq 0 -and $resolve -eq 'repo-sub') {
      $again = '上一層看起來不是遊戲專案根目錄,跟分析時不一樣。'
    }
    if ($again) { throw "取消砍掉重練,沒有刪任何檔案:$again" }
    if (-not $NoBackup) {
      $bdir = if ($BackupDir) { $BackupDir } else { Split-Path -Parent $zipPath }
      [void][IO.Directory]::CreateDirectory($bdir)
      $repoName = [IO.Path]::GetFileName((Split-Path -Parent $gi))
      $backupPath = Join-Path $bdir ("gameInfo舊內容備份_{0}_{1}.zip" -f $repoName, (Get-Date -Format 'yyyyMMdd_HHmmss'))
      Say "打包舊內容備份($($dstRels.Count) 個檔案,不含 node_modules、.next):$backupPath"
      $bz = [IO.Compression.ZipFile]::Open($backupPath, [IO.Compression.ZipArchiveMode]::Create, [Text.Encoding]::UTF8)
      try {
        $i = 0
        foreach ($r in $dstRels) {
          $i++
          if ($i % 500 -eq 0) { Say "  備份 $i / $($dstRels.Count)" }
          [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($bz, (FullOf $gi $r), $r, [IO.Compression.CompressionLevel]::Optimal)
        }
      } finally { $bz.Dispose() }
      $chk = [IO.Compression.ZipFile]::OpenRead($backupPath)
      try { $n = $chk.Entries.Count } finally { $chk.Dispose() }
      if ($n -ne $dstRels.Count) { throw "備份 zip 只有 $n 個檔案(應該 $($dstRels.Count) 個),沒有刪任何檔案。" }
    }
    $i = 0
    foreach ($t in $d.delTop) {
      $i++
      Say "清除舊內容 $i / $($d.delTop.Count):$t"
      $p = FullOf $gi $t
      # 最後一道:要刪的東西一定在 gameInfo 裡面
      if (-not ([IO.Path]::GetFullPath($p)).StartsWith(([IO.Path]::GetFullPath($gi)).TrimEnd('\') + '\', [StringComparison]::OrdinalIgnoreCase)) {
        [void]$failed.Add("略過 ${t}:不在 gameInfo 裡面"); continue
      }
      try { Remove-Item -LiteralPath $p -Recurse -Force } catch { [void]$failed.Add("刪除 ${t}:$($_.Exception.Message)") }
    }
  }

  $todo = @($d.writes | Where-Object { $d.same -notcontains $_.rel })
  $i = 0
  foreach ($w in $todo) {
    $i++
    if ($i % 100 -eq 0 -or $i -eq $todo.Count) { Say "寫入檔案 $i / $($todo.Count)" }
    try {
      $p = FullOf $gi $w.rel
      [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($p))
      [IO.File]::WriteAllBytes($p, (ZipBytes $w.from))
    } catch { [void]$failed.Add("寫入 $($w.rel):$($_.Exception.Message)") }
  }
  Say "檢查寫入結果(逐檔讀回來比對 $($d.writes.Count) 個)"
  $bad = NewList
  foreach ($w in $d.writes) {
    try { if (-not [InfoWriteHelper]::Same((ZipBytes $w.from), [IO.File]::ReadAllBytes((FullOf $gi $w.rel)))) { [void]$bad.Add($w.rel) } }
    catch { [void]$bad.Add($w.rel) }
  }
  $d.Remove('writes')
  Write-Result ([ordered]@{
      action = 'apply'; ok = (-not $failed.Count -and -not $bad.Count); zip = $zipInfo; target = $targetInfo
      mode = $Mode; written = $todo.Count; skippedSame = $d.same.Count; deleted = $d.del.Count
      backup = $backupPath; failed = @($failed); bad = @($bad); detail = $d
    })
} finally { $za.Dispose() }
