# AtkkPing HeroUI - single-file build script
# Requires: Node.js 18+ (run pnpm install or npm install first) + .NET Framework 4.x csc (Windows built-in)
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$lib = Join-Path $root 'lib'
$framework = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'
$csc = Join-Path $framework 'csc.exe'

$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCmd) { throw 'node not found. Please install Node.js 18+ and add it to PATH.' }
$node = $nodeCmd.Source
$vite = Join-Path $root 'node_modules\vite\bin\vite.js'
if (-not (Test-Path $vite)) { throw 'vite not found. Please run pnpm install or npm install first.' }

Push-Location $root
try {
  Write-Host '[1/3] Building renderer (Vite)...' -ForegroundColor Cyan
  & $node $vite build
  if ($LASTEXITCODE -ne 0) { throw 'Vite build failed' }

  $out = Join-Path $root 'dist'
  New-Item -ItemType Directory -Force $out | Out-Null

  Write-Host '[2/3] Compiling C# WebView2 host (app.dll)...' -ForegroundColor Cyan
  $appExe = Join-Path $out 'AtkkPingApp.exe'
  $manifest = Join-Path $root 'host\app.manifest'
  if (-not (Test-Path $manifest)) { throw "DPI manifest not found: $manifest" }
  & $csc /nologo /target:winexe /platform:x64 /optimize+ "/win32icon:`"$(Join-Path $root 'assets\icon.ico')`"" "/win32manifest:`"$manifest`"" "/out:`"$appExe`"" `
    "/r:`"$(Join-Path $framework 'System.dll')`"" `
    "/r:`"$(Join-Path $framework 'System.Core.dll')`"" `
    "/r:`"$(Join-Path $framework 'System.Drawing.dll')`"" `
    "/r:`"$(Join-Path $framework 'System.Windows.Forms.dll')`"" `
    "/r:`"$(Join-Path $framework 'System.Web.Extensions.dll')`"" `
    "/r:`"$(Join-Path $lib 'Microsoft.Web.WebView2.Core.dll')`"" `
    "/r:`"$(Join-Path $lib 'Microsoft.Web.WebView2.WinForms.dll')`"" `
    (Join-Path $root 'host\Program.cs')
  if ($LASTEXITCODE -ne 0) { throw 'Host compile failed' }

  Write-Host '[3/3] Packing single-file exe...' -ForegroundColor Cyan
  $resources = New-Object System.Collections.Generic.List[string]
  $resources.Add("/resource:`"$appExe`",`"res/app.dll`"")
  $resources.Add("/resource:`"$(Join-Path $lib 'Microsoft.Web.WebView2.Core.dll')`",`"res/Microsoft.Web.WebView2.Core.dll`"")
  $resources.Add("/resource:`"$(Join-Path $lib 'Microsoft.Web.WebView2.WinForms.dll')`",`"res/Microsoft.Web.WebView2.WinForms.dll`"")
  $resources.Add("/resource:`"$(Join-Path $lib 'WebView2Loader.dll')`",`"res/WebView2Loader.dll`"")
  $resources.Add("/resource:`"$(Join-Path $root 'helper\icmp.ps1')`",`"res/helper/icmp.ps1`"")
  $resources.Add("/resource:`"$(Join-Path $root 'assets\icon.ico')`",`"res/app.ico`"")
  Get-ChildItem -Recurse -File (Join-Path $root 'wwwroot') | ForEach-Object {
    $rel = $_.FullName.Substring((Join-Path $root 'wwwroot').Length + 1).Replace('\', '/')
    $resources.Add("/resource:`"$($_.FullName)`",`"res/wwwroot/$rel`"")
  }

  $singleExe = Join-Path $out 'AtkkPing-HeroUI.exe'
  $bsArgs = @('/nologo', '/target:winexe', '/platform:x64', '/optimize+', "/out:`"$singleExe`"", "/win32icon:`"$(Join-Path $root 'assets\icon.ico')`"", "/win32manifest:`"$manifest`"")
  $bsArgs += $resources
  $bsArgs += (Join-Path $root 'single\Bootstrap.cs')
  & $csc @bsArgs
  if ($LASTEXITCODE -ne 0) { throw 'Bootstrap compile failed' }

  Write-Host ("BUILD OK: {0} ({1:N0} bytes, {2} embedded resources)" -f $singleExe, (Get-Item $singleExe).Length, $resources.Count) -ForegroundColor Green
} finally {
  Pop-Location
}
