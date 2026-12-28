param(
  [string]$ConfigDir = (Join-Path $HOME '.config\opencode'),
  [string]$LocalDir = (Join-Path $env:LOCALAPPDATA 'OpenCode-Plugins'),
  [string]$WorkDir = $HOME
)
$ErrorActionPreference = 'Stop'
$utf8 = New-Object System.Text.UTF8Encoding($false)
$root = $PSScriptRoot
$ConfigDir = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($ConfigDir)
$LocalDir = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($LocalDir)
$WorkDir = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($WorkDir)
function Fwd([string]$p) { $p.Replace('\', '/') }

# 1. 核對 SHA256
$listFile = Join-Path $root '內容清單.json'
$fromSource = -not (Test-Path -LiteralPath $listFile)
if ($fromSource) {
  # 從原始碼資料夾安裝：直接讀 plugins，沒有雜湊可核對
  $src = Join-Path $root 'plugins'
  $local = @('agent-parity', 'project-tools')
  $names = @(Get-ChildItem -LiteralPath $src -Directory | ForEach-Object { $_.Name })
  $manifest = [pscustomobject]@{
    plugins = @($names | ForEach-Object { [pscustomobject]@{ name = $_; group = $(if ($local -contains $_) { 'local-plugins' } else { 'config-plugins' }) } })
    files = @(Get-ChildItem -LiteralPath $src -Recurse -File | Where-Object { $_.FullName -notmatch '\\__pycache__\\' } | ForEach-Object { [pscustomobject]@{ path = 'plugins/' + (Fwd $_.FullName.Substring($src.Length + 1)); sha256 = '' } })
  }
} else {
  $manifest = Get-Content -LiteralPath $listFile -Raw -Encoding UTF8 | ConvertFrom-Json
}
foreach ($f in $manifest.files) {
  $p = Join-Path $root $f.path
  if (-not (Test-Path -LiteralPath $p)) { throw "缺少檔案：$($f.path)，停止安裝。" }
  if (-not $fromSource -and (Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash -ne $f.sha256) { throw "檔案內容不符：$($f.path)，停止安裝。" }
}

# 2. 備份後複製（只複製清單內的檔案）
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss-fff'
$backup = Join-Path $ConfigDir "plugin-backups\$stamp"
foreach ($pl in $manifest.plugins) {
  if ($pl.group -eq 'config-plugins') { $base = Join-Path $ConfigDir 'plugins' } else { $base = $LocalDir }
  $dest = Join-Path $base $pl.name
  if (Test-Path -LiteralPath $dest) {
    $b = Join-Path $backup $pl.group
    New-Item -ItemType Directory -Force $b | Out-Null
    Copy-Item -LiteralPath $dest -Destination $b -Recurse -Force
  }
  if ($fromSource) { $prefix = "plugins/$($pl.name)/" } else { $prefix = "$($pl.group)/$($pl.name)/" }
  foreach ($f in $manifest.files) {
    if (-not $f.path.StartsWith($prefix)) { continue }
    $target = Join-Path $dest $f.path.Substring($prefix.Length)
    New-Item -ItemType Directory -Force (Split-Path $target) | Out-Null
    Copy-Item -LiteralPath (Join-Path $root $f.path) -Destination $target -Force
  }
  Write-Host "已安裝外掛：$($pl.name)"
}

# 3. 尋找 Python 並代換路徑
function Find-Python {
  $tries = @()
  foreach ($c in @(Get-Command py -CommandType Application -ErrorAction SilentlyContinue)) { $tries += ,@($c.Source, '-3') }
  foreach ($c in @(Get-Command python -CommandType Application -All -ErrorAction SilentlyContinue)) { $tries += ,@($c.Source) }
  $env:PYTHONIOENCODING = 'utf-8'
  try { [Console]::OutputEncoding = $utf8 } catch {}
  foreach ($t in $tries) {
    if ($t[0] -like '*\WindowsApps\*') { continue }
    $pre = @($t | Select-Object -Skip 1)
    try {
      $exe = & $t[0] @pre -c "import sys;print(sys.executable if sys.version_info>=(3,10) else '')"
      if ($LASTEXITCODE -eq 0 -and $exe -and $exe -notlike '*\WindowsApps\*') { return "$exe".Trim() }
    } catch {}
  }
  return $null
}
$init = Join-Path $ConfigDir 'plugins\usageboard\init.ts'
if (Test-Path -LiteralPath $init) {
  $py = Find-Python
  if ($py) { $pyPath = Fwd $py } else { $pyPath = 'python'; Write-Warning '找不到 Python。外掛已安裝，但數據監控需要 Python 3.10 以上；裝好後請重新執行本安裝程式。' }
  $s = [IO.File]::ReadAllText($init, $utf8)
  $s = $s.Replace('__PYTHON__', $pyPath).Replace('__USAGEBOARD__', (Fwd (Join-Path $ConfigDir 'plugins\usageboard')) + '/').Replace('__WORKDIR__', (Fwd $WorkDir))
  [IO.File]::WriteAllText($init, $s, $utf8)
}

# 4. 全域設定的 plugins 陣列（保留註解）
# 只做字元掃描：找最外層的 { 以及 "plugins": [ ... ] 內的字串
function Read-Jsonc([string]$t) {
  $rx = [regex]'"(?:\\.|[^"\\\r\n])*"|//[^\r\n]*|/\*[\s\S]*?\*/|[{}\[\]:,]|\s+|[^\s"{}\[\]:,/]+|[\s\S]'
  $tok = @($rx.Matches($t) | Where-Object { $_.Value -notmatch '^(\s|//|/\*)' })
  $r = @{ ok = $false; root = -1; empty = $false; keys = 0; open = -1; arrEmpty = $false; items = @() }
  if ($tok.Count -lt 2 -or $tok[0].Value -ne '{' -or $tok[-1].Value -ne '}') { return $r }
  $r.root = $tok[0].Index
  $r.empty = $tok[1].Value -eq '}'
  $stack = New-Object System.Collections.Stack
  $inArr = 0
  for ($i = 0; $i -lt $tok.Count; $i++) {
    $v = $tok[$i].Value
    if ($v -eq '"' -or $v -eq '/') { return $r }
    if ($v -eq '{' -or $v -eq '[') { $stack.Push($v) }
    elseif ($v -eq '}' -or $v -eq ']') {
      if ($stack.Count -eq 0) { return $r }
      $o = $stack.Pop()
      if (($v -eq '}') -ne ($o -eq '{')) { return $r }
      if ($inArr -and $stack.Count -lt $inArr) { $inArr = 0 }
      if ($stack.Count -eq 0 -and $i -ne $tok.Count - 1) { return $r }
    }
    elseif ($inArr -and $v.StartsWith('"')) { $r.items += $v.Substring(1, $v.Length - 2).Replace('\\', '/').Replace('\/', '/') }
    if ($stack.Count -eq 1 -and $v -ceq '"plugins"' -and $i + 2 -lt $tok.Count -and $tok[$i + 1].Value -eq ':') {
      $r.keys++
      if ($tok[$i + 2].Value -ne '[') { return $r }
      $r.open = $tok[$i + 2].Index
      $r.arrEmpty = $tok[$i + 3].Value -eq ']'
      $inArr = 2
    }
  }
  $r.ok = ($stack.Count -eq 0 -and $r.keys -le 1)
  return $r
}
$want = @($manifest.plugins | Where-Object { $_.group -eq 'local-plugins' } | ForEach-Object { Fwd (Join-Path $LocalDir $_.name) })
if ($want.Count) {
  $found = @('opencode.jsonc', 'opencode.json' | ForEach-Object { Join-Path $ConfigDir $_ } | Where-Object { Test-Path -LiteralPath $_ })
  $quoted = ($want | ForEach-Object { '"' + $_ + '"' }) -join ', '
  $manual = $null
  if (-not $found.Count) {
    New-Item -ItemType Directory -Force $ConfigDir | Out-Null
    $cfg = Join-Path $ConfigDir 'opencode.jsonc'
    [IO.File]::WriteAllText($cfg, "{`r`n  `"plugins`": [$quoted]`r`n}`r`n", $utf8)
    Write-Host "已建立設定檔：$cfg"
  } else {
    $infos = @($found | ForEach-Object { $t = [IO.File]::ReadAllText($_, $utf8); @{ path = $_; text = $t; r = (Read-Jsonc $t) } })
    $with = @($infos | Where-Object { $_.r.keys -gt 0 })
    if (@($infos | Where-Object { -not $_.r.ok }).Count -or $with.Count -gt 1) { $manual = '設定檔結構無法安全判斷' }
    else {
      if ($with.Count) { $c = $with[0] } else { $c = $infos[0] }
      $have = @($c.r.items | ForEach-Object { $_.TrimEnd('/').ToLower() })
      $add = @($want | Where-Object { $have -notcontains $_.ToLower() })
      $other = @($add | Where-Object { $n = '/' + (Split-Path $_ -Leaf).ToLower(); @($have | Where-Object { $_.EndsWith($n) }).Count })
      if ($other.Count) { $manual = '設定檔已有其他位置的同名外掛' }
      elseif (-not $add.Count) { Write-Host '設定檔已包含外掛路徑，不重複加入。' }
      else {
        $list = ($add | ForEach-Object { '"' + $_ + '"' }) -join ', '
        if ($c.r.keys) {
          if (-not $c.r.arrEmpty) { $list += ', ' }
          $new = $c.text.Insert($c.r.open + 1, $list)
        } else {
          $ins = "`r`n  `"plugins`": [$list]"
          if (-not $c.r.empty) { $ins += ',' } else { $ins += "`r`n" }
          $new = $c.text.Insert($c.r.root + 1, $ins)
        }
        New-Item -ItemType Directory -Force $backup | Out-Null
        Copy-Item -LiteralPath $c.path -Destination $backup -Force
        [IO.File]::WriteAllText($c.path, $new, $utf8)
        Write-Host "已更新設定檔：$($c.path)"
      }
    }
  }
  if ($manual) {
    Write-Warning "$manual，未修改設定檔。請手動把下面的路徑加入 `"plugins`" 陣列："
    Write-Host "  $quoted"
  }
}

Write-Host ''
Write-Host '安裝完成。接下來請：'
Write-Host '  1. 完全關閉 OpenCode（包含系統匣），再重新開啟。'
Write-Host '  2. 出現權限詢問時按同意。'
if (Test-Path -LiteralPath $backup) { Write-Host "舊檔備份位置：$backup" }
