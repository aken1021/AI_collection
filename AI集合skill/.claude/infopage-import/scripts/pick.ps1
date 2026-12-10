#requires -Version 5.1
<#
  infopage-import 用:跳出 Windows 的選檔 / 選資料夾視窗,或列出候選項目(彈窗不能用時的備援)。
  不需要 Node.js / Python。

  用法(一律加 -STA,選檔視窗要在 STA 執行緒):
    選 zip:     powershell -NoProfile -STA -ExecutionPolicy Bypass -File pick.ps1 -Kind zip    -Out <結果.json>
    選專案:     powershell -NoProfile -STA -ExecutionPolicy Bypass -File pick.ps1 -Kind folder -Out <結果.json>
    候選 zip:   ... -Kind zip    -Candidates -Out <結果.json>
    候選專案:   ... -Kind folder -Candidates -Out <結果.json>
    -InitialDir <資料夾>  視窗一開始停在哪裡(預設:上次選的位置;沒有的話 zip 是「下載」、專案是 G:\AceWin2)
    -TimeoutSec <秒>      幾秒沒選完就自動關掉;預設 0 = 不會自動關,只能按右上角 X 關掉。逾時結果是 timeout
                          視窗開著時每 0.5 秒釘回最上層,使用者點到別的視窗也不會被蓋住
    預設先跳一個只有一顆按鈕(「📂 選擇 zip 檔」/「📂 選擇遊戲專案資料夾」)的小視窗,
    使用者按下按鈕,選檔視窗才打開;選檔視窗按取消會回到小視窗,關掉小視窗 = 取消。
    -Direct               不要小視窗,直接跳選檔視窗(舊做法)
    記住路徑:   ... -Kind zip|folder -Remember <路徑> -Out <結果.json>
                (用選項卡或對話裡給的路徑時呼叫;用視窗選的會自動記)

  記住上一次:視窗選到的 zip / 專案會記在 %LOCALAPPDATA%\infopage-import\last.json。
    下次選 zip 的視窗停在上次那個 zip 的資料夾、預先選好上次的檔名;
    選專案的視窗停在上次專案的上一層、預先選好上次的專案;候選清單第一個放上次用的。

  結果 JSON:
    彈窗:  { status: 'ok' | 'cancel' | 'timeout' | 'error', path, message }
    候選:  { status: 'ok', candidates: [ { path, label, time } ] }   最近的排前面
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][ValidateSet('zip', 'folder')][string]$Kind,
  [switch]$Candidates,
  [string]$InitialDir = '',
  [int]$Max = 3,
  [int]$TimeoutSec = 0,
  [string]$Remember = '',
  [switch]$Direct,
  [Parameter(Mandatory = $true)][string]$Out
)
$ErrorActionPreference = 'Stop'
$Out = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Out)

function Write-Result($obj) {
  [IO.File]::WriteAllText($Out, ($obj | ConvertTo-Json -Depth 5), (New-Object Text.UTF8Encoding($false)))
}

function Get-Downloads {
  try { $p = (New-Object -ComObject Shell.Application).NameSpace('shell:Downloads').Self.Path; if ($p -and (Test-Path -LiteralPath $p)) { return $p } } catch {}
  Join-Path $env:USERPROFILE 'Downloads'
}

function Get-ProjectsRoot {
  if (Test-Path -LiteralPath 'G:\AceWin2') { return 'G:\AceWin2' }
  $null
}

# ---- 記住上一次選的路徑(每台電腦、每個 Windows 使用者各自一份)----
$LAST_FILE = Join-Path $env:LOCALAPPDATA 'infopage-import\last.json'
function Get-Last([string]$k) {
  try {
    $o = Get-Content -LiteralPath $LAST_FILE -Raw -Encoding UTF8 | ConvertFrom-Json
    $p = [string]$o.$k
    if ($p -and (Test-Path -LiteralPath $p)) { return $p }
  } catch {}
  $null
}
function Save-Last([string]$k, [string]$path) {
  try {
    $o = [ordered]@{ zip = (Get-Last 'zip'); folder = (Get-Last 'folder') }
    $o[$k] = $path
    $o['time'] = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss')
    [void][IO.Directory]::CreateDirectory((Split-Path -Parent $LAST_FILE))
    [IO.File]::WriteAllText($LAST_FILE, ($o | ConvertTo-Json), (New-Object Text.UTF8Encoding($false)))
  } catch {}
}

if ($Remember) {
  $p = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Remember)
  if (Test-Path -LiteralPath $p) { Save-Last $Kind $p; Write-Result ([ordered]@{ status = 'ok'; path = $p }) }
  else { Write-Result ([ordered]@{ status = 'error'; path = $p; message = '路徑不存在,沒有記住' }) }
  return
}

# 遊戲專案根目錄的特徵(跟 info-write.ps1 / deploy.js 相同的一部分)
$REPO_MARKERS = @('assets', 'settings', 'library', 'Plugin', '.gitmodules', 'gameInfo')

# ============================================================
# 候選清單
# ============================================================
if ($Candidates) {
  Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
  $list = New-Object System.Collections.ArrayList
  if ($Kind -eq 'zip') {
    # 「下載」和桌面裡 60 天內的 zip,只收裡面有 tool-backup/spec.json(工具匯出)的
    $lastZip = Get-Last 'zip'
    $lastDir = if ($lastZip) { Split-Path -Parent $lastZip } else { $null }
    $dirs = @(if ($InitialDir) { $InitialDir } else { $lastDir; Get-Downloads; [Environment]::GetFolderPath('Desktop') }) | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -Unique
    $since = (Get-Date).AddDays(-60)
    $zips = @(foreach ($d in $dirs) { Get-ChildItem -LiteralPath $d -Filter *.zip -File -ErrorAction SilentlyContinue | Where-Object { $_.LastWriteTime -ge $since } }) |
      Sort-Object FullName -Unique | Sort-Object LastWriteTime -Descending
    # 上次用的 zip 排第一個(不管多久以前)
    if ($lastZip -and -not $InitialDir) { $zips = @(Get-Item -LiteralPath $lastZip) + @($zips | Where-Object { $_.FullName -ne $lastZip }) }
    foreach ($z in $zips) {
      if ($list.Count -ge $Max) { break }
      try {
        $za = [IO.Compression.ZipFile]::OpenRead($z.FullName)
        try { $ok = @($za.Entries | Where-Object { $_.FullName.Replace('\', '/') -match '(^|/)tool-backup/spec\.json$' }).Count -gt 0 } finally { $za.Dispose() }
      } catch { $ok = $false }
      if ($ok) { [void]$list.Add([ordered]@{ path = $z.FullName; label = $z.Name; time = $z.LastWriteTime.ToString('yyyy-MM-dd HH:mm'); last = ($z.FullName -eq $lastZip) }) }
    }
  } else {
    # 專案資料夾底下有 gameInfo、或看起來是遊戲專案根目錄的資料夾,最近改過的排前面
    $root = if ($InitialDir) { $InitialDir } else { Get-ProjectsRoot }
    if ($root -and (Test-Path -LiteralPath $root)) {
      $dirs = Get-ChildItem -LiteralPath $root -Directory -ErrorAction SilentlyContinue | ForEach-Object {
        $d = $_
        $gi = Join-Path $d.FullName 'gameInfo'
        $isRepo = Test-Path -LiteralPath $gi
        if (-not $isRepo) { $isRepo = @($REPO_MARKERS | Where-Object { Test-Path -LiteralPath (Join-Path $d.FullName $_) }).Count -ge 2 }
        if ($isRepo) {
          $t = if (Test-Path -LiteralPath $gi) { (Get-Item -LiteralPath $gi).LastWriteTime } else { $d.LastWriteTime }
          [pscustomobject]@{ Dir = $d; Time = $t }
        }
      } | Sort-Object Time -Descending | Select-Object -First $Max
      foreach ($x in $dirs) { [void]$list.Add([ordered]@{ path = $x.Dir.FullName; label = $x.Dir.Name; time = $x.Time.ToString('yyyy-MM-dd HH:mm'); last = $false }) }
    }
    # 上次用的專案排第一個
    $lastFolder = Get-Last 'folder'
    if ($lastFolder -and -not $InitialDir) {
      $keep = @($list | Where-Object { $_.path -ne $lastFolder })
      $list = New-Object System.Collections.ArrayList
      [void]$list.Add([ordered]@{ path = $lastFolder; label = (Split-Path -Leaf $lastFolder); time = (Get-Item -LiteralPath $lastFolder).LastWriteTime.ToString('yyyy-MM-dd HH:mm'); last = $true })
      foreach ($x in $keep) { if ($list.Count -lt $Max) { [void]$list.Add($x) } }
    }
  }
  Write-Result ([ordered]@{ status = 'ok'; candidates = @($list) })
  return
}

# ============================================================
# 彈窗
# ============================================================
try {
  Add-Type -AssemblyName System.Windows.Forms
  if (-not ('InfoPickFolder' -as [type])) {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
// 新版(Vista 之後)的「選擇資料夾」視窗;舊的 FolderBrowserDialog 是樹狀的,很難用
public static class InfoPickFolder {
  [ComImport, Guid("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7")] class FileOpenDialogRCW { }
  [ComImport, Guid("42f85136-db7e-439c-85f1-e4075d135fc8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IFileDialog {
    [PreserveSig] int Show(IntPtr parent);
    void SetFileTypes(uint cFileTypes, IntPtr rgFilterSpec);
    void SetFileTypeIndex(uint iFileType);
    void GetFileTypeIndex(out uint piFileType);
    void Advise(IntPtr pfde, out uint pdwCookie);
    void Unadvise(uint dwCookie);
    void SetOptions(uint fos);
    void GetOptions(out uint pfos);
    void SetDefaultFolder(IShellItem psi);
    void SetFolder(IShellItem psi);
    void GetFolder(out IShellItem ppsi);
    void GetCurrentSelection(out IShellItem ppsi);
    void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string pszName);
    void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string pszName);
    void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string pszTitle);
    void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string pszText);
    void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string pszLabel);
    void GetResult(out IShellItem ppsi);
  }
  [ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IShellItem {
    void BindToHandler(IntPtr pbc, [MarshalAs(UnmanagedType.LPStruct)] Guid bhid, [MarshalAs(UnmanagedType.LPStruct)] Guid riid, out IntPtr ppv);
    void GetParent(out IShellItem ppsi);
    void GetDisplayName(uint sigdnName, [MarshalAs(UnmanagedType.LPWStr)] out string ppszName);
    void GetAttributes(uint sfgaoMask, out uint psfgaoAttribs);
    void Compare(IShellItem psi, uint hint, out int piOrder);
  }
  [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
  static extern void SHCreateItemFromParsingName(string pszPath, IntPtr pbc, [MarshalAs(UnmanagedType.LPStruct)] Guid riid, out IShellItem ppv);

  // 回傳選到的路徑;取消回 null
  public static string Pick(IntPtr owner, string title, string okLabel, string initialDir, string preselect) {
    IFileDialog dlg = (IFileDialog)new FileOpenDialogRCW();
    uint opt; dlg.GetOptions(out opt);
    dlg.SetOptions(opt | 0x20 | 0x40);   // FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM
    dlg.SetTitle(title);
    if (!string.IsNullOrEmpty(okLabel)) dlg.SetOkButtonLabel(okLabel);
    if (!string.IsNullOrEmpty(initialDir)) {
      try {
        IShellItem folder;
        SHCreateItemFromParsingName(initialDir, IntPtr.Zero, typeof(IShellItem).GUID, out folder);
        dlg.SetFolder(folder);
      } catch { }
    }
    if (!string.IsNullOrEmpty(preselect)) dlg.SetFileName(preselect);   // 預先選好上次的資料夾名稱
    int hr = dlg.Show(owner);
    if (hr == unchecked((int)0x800704C7)) return null;   // 使用者按取消
    if (hr != 0) Marshal.ThrowExceptionForHR(hr);
    IShellItem item; dlg.GetResult(out item);
    string path; item.GetDisplayName(0x80058000, out path);   // SIGDN_FILESYSPATH
    return path;
  }
}
'@
  }

  if (-not ('InfoPickWin' -as [type])) {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class InfoPickWin {
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumThreadWindows(uint tid, EnumProc fn, IntPtr l);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, IntPtr pid);
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint cmd);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);

  // 找出「主人是 owner」而且看得到的視窗(就是選檔視窗);沒焦點時也找得到
  static IntPtr FindDialog(IntPtr owner) {
    IntPtr found = IntPtr.Zero;
    uint tid = GetWindowThreadProcessId(owner, IntPtr.Zero);
    EnumThreadWindows(tid, delegate(IntPtr h, IntPtr l) {
      if (h != owner && IsWindowVisible(h) && GetWindow(h, 4) == owner) { found = h; return false; }   // GW_OWNER
      return true;
    }, IntPtr.Zero);
    return found;
  }

  // 背景執行緒計時器(選檔視窗開著時 PowerShell 的事件不會跑,所以整段放在 C#):
  // 每 0.5 秒把視窗釘回最上層(不搶焦點);timeoutSec > 0 時,超過那麼多秒就關掉並記下逾時(0 = 不逾時)
  static volatile bool timedOut;
  public static bool IsTimedOut() { return timedOut; }
  static System.Threading.Timer watch;
  public static void StartWatch(IntPtr owner, int timeoutSec) {
    timedOut = false;
    DateTime start = DateTime.Now;
    watch = new System.Threading.Timer(delegate(object st) {
      try {
        IntPtr dlg = FindDialog(owner);
        if (dlg == IntPtr.Zero) return;
        if (timeoutSec > 0 && (DateTime.Now - start).TotalSeconds >= timeoutSec) {
          timedOut = true;
          PostMessage(dlg, 0x0010, IntPtr.Zero, IntPtr.Zero);   // WM_CLOSE;每次都送,直到真的關掉
        } else {
          SetWindowPos(dlg, new IntPtr(-1), 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0010);   // HWND_TOPMOST;NOSIZE|NOMOVE|NOACTIVATE
        }
      } catch { }
    }, null, 100, 150);   // 每 0.15 秒檢查:剛跳出來被正在點的視窗蓋住時,很快拉回來
  }
  public static void StopWatch() { if (watch != null) { watch.Dispose(); watch = null; } }
}
'@
  }

  # 開一次選檔視窗:選到回傳路徑,取消回 $null(owner = 選檔視窗的主人)
  $openDialog = {
    param($owner)
    if ($Kind -eq 'zip') {
      $dlg = New-Object System.Windows.Forms.OpenFileDialog -Property @{
        Title = '選擇 GameInfo 工具匯出的 zip'
        Filter = '工具匯出的 zip (*.zip)|*.zip'
        Multiselect = $false; CheckFileExists = $true
      }
      $lastZip = Get-Last 'zip'
      if ($InitialDir) { $dlg.InitialDirectory = $InitialDir }
      elseif ($lastZip) { $dlg.InitialDirectory = Split-Path -Parent $lastZip; $dlg.FileName = Split-Path -Leaf $lastZip }
      else { $dlg.InitialDirectory = Get-Downloads }
      if ($dlg.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) { return $dlg.FileName }
      return $null
    }
    $lastFolder = Get-Last 'folder'
    $init = $InitialDir; $pre = ''
    if (-not $init -and $lastFolder) { $init = Split-Path -Parent $lastFolder; $pre = Split-Path -Leaf $lastFolder }
    if (-not $init) { $init = Get-ProjectsRoot }
    return [InfoPickFolder]::Pick($owner.Handle, '選擇遊戲專案資料夾(專案根目錄或 gameInfo)', '選擇這個資料夾', $init, $pre)
  }

  $result = $null   # 選到的路徑
  if ($Direct) {
    # 舊做法:直接跳選檔視窗。一個看不見、永遠在最上層的視窗當主人,選檔視窗才不會被蓋住
    # 主人視窗在工作列有按鈕(選檔視窗本身沒有):萬一找不到選檔視窗,點工作列按鈕就會叫出來
    $owner = New-Object System.Windows.Forms.Form -Property @{
      TopMost = $true; ShowInTaskbar = $true; StartPosition = 'Manual'
      Text = $(if ($Kind -eq 'zip') { '選擇 zip 檔(寫入遊戲專案)' } else { '選擇遊戲專案資料夾(寫入遊戲專案)' })
      Location = New-Object System.Drawing.Point(-32000, -32000); Size = New-Object System.Drawing.Size(1, 1)
      FormBorderStyle = 'None'; Opacity = 0
    }
    try {
      if (-not ('InfoPickIcon' -as [type])) {
        Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
public static class InfoPickIcon {
  [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
  static extern uint ExtractIconEx(string file, int index, IntPtr[] large, IntPtr[] small, uint n);
  public static IntPtr Large(int index) { IntPtr[] l = new IntPtr[1], s = new IntPtr[1]; ExtractIconEx("shell32.dll", index, l, s, 1); return l[0]; }
}
'@
      }
      $hIcon = [InfoPickIcon]::Large(4)
      if ($hIcon -ne [IntPtr]::Zero) { $owner.Icon = [System.Drawing.Icon]::FromHandle($hIcon) }
    } catch { }
    $owner.Show(); $owner.Activate()
    [InfoPickWin]::StartWatch($owner.Handle, $TimeoutSec)
    try { $result = & $openDialog $owner } finally { [InfoPickWin]::StopWatch(); $owner.Close(); $owner.Dispose() }
    $timedOut = [InfoPickWin]::IsTimedOut()
  } else {
    # 預設:先跳一個只有一顆按鈕的小視窗,使用者自己按下去,選檔視窗才打開(時機由使用者決定,不會突然冒出來)。
    # 選檔視窗按取消會回到這顆按鈕;按右上角 X 關掉小視窗 = 取消。預設不會自動關閉(-TimeoutSec 大於 0 才會)
    $C = { param($hex) [System.Drawing.ColorTranslator]::FromHtml($hex) }
    $what = if ($Kind -eq 'zip') { 'GameInfo 工具匯出的 zip 檔' } else { '遊戲專案資料夾(專案根目錄或 gameInfo)' }
    # 按鈕上的資料夾圖示用 Windows 內建的(shell32.dll 第 4 個 = 打開的黃色資料夾);
    # 視窗元件畫不出彩色 emoji(📂 會變方框)
    $btnText = if ($Kind -eq 'zip') { '  選擇 zip 檔' } else { '  選擇遊戲專案資料夾' }
    $folderIcon = $null
    try {
      if (-not ('InfoPickIcon' -as [type])) {
        Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
public static class InfoPickIcon {
  [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
  static extern uint ExtractIconEx(string file, int index, IntPtr[] large, IntPtr[] small, uint n);
  public static IntPtr Large(int index) { IntPtr[] l = new IntPtr[1], s = new IntPtr[1]; ExtractIconEx("shell32.dll", index, l, s, 1); return l[0]; }
}
'@
      }
      $hIcon = [InfoPickIcon]::Large(4)
      if ($hIcon -ne [IntPtr]::Zero) { $folderIcon = New-Object System.Drawing.Bitmap ([System.Drawing.Icon]::FromHandle($hIcon).ToBitmap()), 28, 28 }
    } catch { $folderIcon = $null }
    if (-not $folderIcon) { $btnText = '▸' + $btnText }
    $limit = if ($TimeoutSec -le 0) { '' } elseif ($TimeoutSec -ge 120) { "$([int][math]::Round($TimeoutSec / 60)) 分鐘沒選完會自動關閉。" } else { "$TimeoutSec 秒沒選完會自動關閉。" }
    $font = { param($size, $style = 'Regular') New-Object System.Drawing.Font('Microsoft JhengHei UI', $size, [System.Drawing.FontStyle]$style) }

    $win = New-Object System.Windows.Forms.Form -Property @{
      Text = '寫入遊戲專案'; TopMost = $true; StartPosition = 'CenterScreen'
      FormBorderStyle = 'FixedDialog'; MaximizeBox = $false; MinimizeBox = $false
      ClientSize = New-Object System.Drawing.Size(520, 196); BackColor = (& $C '#1e1f33'); ShowInTaskbar = $true
    }
    $lab = New-Object System.Windows.Forms.Label -Property @{
      Text = "請選擇$what"; ForeColor = (& $C '#c9cbe0'); Font = (& $font 10.5)
      AutoSize = $false; TextAlign = 'MiddleCenter'
      Location = New-Object System.Drawing.Point(20, 18); Size = New-Object System.Drawing.Size(480, 28)
    }
    $btn = New-Object System.Windows.Forms.Button -Property @{
      Text = $btnText; ForeColor = (& $C '#e8e9f5'); BackColor = (& $C '#34354f'); Font = (& $font 12 'Bold')
      FlatStyle = 'Flat'; Cursor = [System.Windows.Forms.Cursors]::Hand
      Location = New-Object System.Drawing.Point(20, 56); Size = New-Object System.Drawing.Size(480, 56)
    }
    if ($folderIcon) { $btn.Image = $folderIcon; $btn.TextImageRelation = 'ImageBeforeText'; $btn.ImageAlign = 'MiddleCenter'; $btn.TextAlign = 'MiddleCenter' }
    $btn.FlatAppearance.BorderColor = (& $C '#5a5c80'); $btn.FlatAppearance.BorderSize = 1
    $btn.FlatAppearance.MouseOverBackColor = (& $C '#40426a'); $btn.FlatAppearance.MouseDownBackColor = (& $C '#4b4e7c')
    $note = New-Object System.Windows.Forms.Label -Property @{
      Text = "按下按鈕才會打開選檔視窗。`n不選了就按右上角的 X 關閉這個視窗。$(if ($limit) { "`n$limit" })"
      ForeColor = (& $C '#8a8ca8'); Font = (& $font 9); AutoSize = $false; TextAlign = 'MiddleCenter'
      Location = New-Object System.Drawing.Point(20, 124); Size = New-Object System.Drawing.Size(480, 52)
    }
    $win.Controls.AddRange(@($lab, $btn, $note))

    $state = @{ path = $null; timedOut = $false; start = Get-Date }
    $btn.Add_Click({
      $btn.Enabled = $false
      try { $p = & $openDialog $win } finally { $btn.Enabled = $true }
      if ([InfoPickWin]::IsTimedOut()) { $state.timedOut = $true; $win.Close(); return }
      if ($p) { $state.path = $p; $win.Close() }   # 取消 = 留在小視窗,可以再按一次
    })
    # 小視窗本身的逾時(選檔視窗開著時由 InfoPickWin 的計時器負責關)
    $tick = New-Object System.Windows.Forms.Timer -Property @{ Interval = 1000 }
    $tick.Add_Tick({ if ($TimeoutSec -gt 0 -and ((Get-Date) - $state.start).TotalSeconds -ge $TimeoutSec) { $state.timedOut = $true; $win.Close() } })
    $win.Add_Shown({ $win.Activate(); $btn.Focus(); if ($TimeoutSec -gt 0) { $tick.Start() } })

    [InfoPickWin]::StartWatch($win.Handle, $TimeoutSec)   # 選檔視窗開著時釘在最上層、逾時關掉
    try { [void]$win.ShowDialog() } finally { $tick.Stop(); $tick.Dispose(); [InfoPickWin]::StopWatch(); $win.Dispose() }
    $result = $state.path
    $timedOut = $state.timedOut -and -not $result
  }

  if ($result) { Save-Last $Kind $result; Write-Result ([ordered]@{ status = 'ok'; path = $result }) }
  elseif ($timedOut) { Write-Result ([ordered]@{ status = 'timeout'; path = $null; message = "選檔視窗開了 $TimeoutSec 秒沒有選完,已自動關閉" }) }
  else { Write-Result ([ordered]@{ status = 'cancel'; path = $null }) }
} catch {
  Write-Result ([ordered]@{ status = 'error'; path = $null; message = $_.Exception.Message })
}
