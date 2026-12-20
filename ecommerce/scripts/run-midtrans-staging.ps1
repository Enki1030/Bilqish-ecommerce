param(
  [string] $Cli=$env:BALLQISH_STAGING_CLI,
  [string] $Playwright=$env:BALLQISH_PLAYWRIGHT_MODULE,
  [string] $Browser=$env:BALLQISH_BROWSER_EXECUTABLE,
  [ValidateSet('bca','qris','gopay')] [string] $Channel='bca',
  [ValidateSet('settlement','expire','cancel')] [string] $Scenario='settlement',
  [switch] $Manual,
  [switch] $Dev,
  [switch] $Storefront,
  [switch] $BlogMedia
)

$ErrorActionPreference='Stop'
$root=(Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).Path
if (!$Cli) {
  # npm prepends .bin folders to PATH. Their extensionless Supabase shim is a shell script.
  $installedCli=Get-Command supabase.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  $Cli=if ($installedCli) { $installedCli.Source } else { Join-Path $env:LOCALAPPDATA 'Temp/Ballqish-Supabase-CLI/node_modules/@supabase/cli-windows-x64/bin/supabase.exe' }
}
if ([IO.Path]::GetExtension($Cli) -ne '.exe') {
  throw 'BALLQISH_STAGING_CLI harus menunjuk ke supabase.exe. Runner PowerShell dan Node memerlukan executable Windows.'
}
if (!$Playwright) { $Playwright=Join-Path $env:LOCALAPPDATA 'Temp/Ballqish-discovery-playwright-11e3b04/node_modules/playwright-core/index.mjs' }
if (!$Browser) { $Browser=Join-Path $env:ProgramFiles 'Google/Chrome/Application/chrome.exe' }
foreach ($tool in @{Supabase=$Cli; Playwright=$Playwright; Chrome=$Browser}.GetEnumerator()) {
  if (!(Test-Path -LiteralPath $tool.Value -PathType Leaf)) { throw "Tool Sandbox belum ditemukan: $($tool.Key). Lihat konfigurasi di README." }
}
$Cli=(Resolve-Path -LiteralPath $Cli).Path
$keyResponse=& $Cli projects api-keys --remote=cwwcatlrwhbrkufeascd --reveal --output-format json
if ($LASTEXITCODE -ne 0) { throw 'Supabase CLI gagal membaca konfigurasi Ballqish-staging. Periksa login CLI dan izin proyek.' }
$result=$keyResponse | ConvertFrom-Json
if ($result.target.project_ref -ne 'cwwcatlrwhbrkufeascd') { throw 'Target Supabase tidak cocok dengan Ballqish-staging.' }
$names=@('BALLQISH_STAGING_CLI','BALLQISH_STAGING_PUBLISHABLE_KEY','BALLQISH_STAGING_SERVICE_ROLE_KEY',
  'BALLQISH_STAGING_SHIPPING','BALLQISH_STAGING_SHIPPING_FIXTURE','BALLQISH_STAGING_FIXTURE_PAYMENT',
  'BALLQISH_SANDBOX_TEST_CHANNEL','BALLQISH_SANDBOX_TEST_SCENARIO','BALLQISH_SANDBOX_TEST_MANUAL','BALLQISH_PLAYWRIGHT_MODULE',
  'BALLQISH_BROWSER_EXECUTABLE','MIDTRANS_SANDBOX_SERVER_KEY','MIDTRANS_SANDBOX_SIGNATURE_SECRET_KEY','SHIPPING_ORIGIN_ID',
  'SHIPPING_PACKAGING_WEIGHT_GRAMS','SHIPPING_QUOTE_SECRET','BALLQISH_STAGING_STOREFRONT_ORIGIN','BALLQISH_STAGING_RUNTIME','HOST','PORT')
$saved=@{}
foreach ($name in $names) { $saved[$name]=[Environment]::GetEnvironmentVariable($name,'Process') }
$nodeExe=(Get-Command node).Source
$runtime=$null
Push-Location $root
try {
  $env:BALLQISH_STAGING_CLI=$Cli
  $env:BALLQISH_PLAYWRIGHT_MODULE=$Playwright
  $env:BALLQISH_BROWSER_EXECUTABLE=$Browser
  $env:BALLQISH_SANDBOX_TEST_CHANNEL=$Channel
  $env:BALLQISH_SANDBOX_TEST_SCENARIO=$Scenario
  $env:BALLQISH_SANDBOX_TEST_MANUAL=if ($Manual) {'1'} else {'0'}
  $env:BALLQISH_STAGING_PUBLISHABLE_KEY=($result.keys | Where-Object type -eq 'publishable' | Select-Object -First 1).api_key
  $env:BALLQISH_STAGING_SERVICE_ROLE_KEY=($result.keys | Where-Object name -eq 'service_role' | Select-Object -First 1).api_key
  $midLine=@(Get-Content -LiteralPath ecommerce/.env | Where-Object { $_ -match '^\s*MIDTRANS_SANDBOX_SERVER_KEY\s*=' })[-1]
  $env:MIDTRANS_SANDBOX_SERVER_KEY=(($midLine -split '=',2)[1]).Trim().Trim('"',"'")
  $signatureLine=@(Get-Content -LiteralPath ecommerce/.env | Where-Object { $_ -match '^\s*MIDTRANS_SANDBOX_SIGNATURE_SECRET_KEY\s*=' })[-1]
  $env:MIDTRANS_SANDBOX_SIGNATURE_SECRET_KEY=(($signatureLine -split '=',2)[1]).Trim().Trim('"',"'")
  if ($env:MIDTRANS_SANDBOX_SERVER_KEY -notmatch '^SB-Mid-server-') { throw 'Expected a Sandbox server key' }
  $env:BALLQISH_STAGING_SHIPPING='1'
  $env:BALLQISH_STAGING_SHIPPING_FIXTURE='1'
  $env:BALLQISH_STAGING_FIXTURE_PAYMENT='1'
  $env:SHIPPING_ORIGIN_ID='1'
  $env:SHIPPING_PACKAGING_WEIGHT_GRAMS='200'
  $env:SHIPPING_QUOTE_SECRET=[Guid]::NewGuid().ToString('N')+[Guid]::NewGuid().ToString('N')
  $env:HOST='127.0.0.1'
  $env:PORT='4216'
  $env:BALLQISH_STAGING_STOREFRONT_ORIGIN='http://localhost:4216'
  $ecommerce=Join-Path $root 'ecommerce'
  $entry=Join-Path $ecommerce 'dist/server/entry.mjs'
  $runtimeArgs=@('"'+$entry+'"')
  if ($Dev) {
    $env:BALLQISH_STAGING_RUNTIME='1'
    $astro=Join-Path $ecommerce 'node_modules/astro/bin/astro.mjs'
    $runtimeArgs=@('"'+$astro+'"','dev','--ignore-lock','--mode','staging','--host','127.0.0.1','--port','4216')
  }
  $runtime=Start-Process -FilePath $nodeExe -ArgumentList $runtimeArgs -WorkingDirectory $ecommerce -WindowStyle Hidden -PassThru
  $ready=$false
  for ($attempt=0;$attempt -lt 25;$attempt++) {
    try {
      $checkout=Invoke-WebRequest "$env:BALLQISH_STAGING_STOREFRONT_ORIGIN/checkout" -UseBasicParsing -TimeoutSec 3
      $ready=$checkout.StatusCode -eq 200 -and ($BlogMedia -or $checkout.Content.Contains('data-sandbox-payment="enabled"'))
    } catch {}
    if ($runtime.HasExited) { throw 'Astro staging runtime exited' }
    if ($ready) { break }
    Start-Sleep -Milliseconds 300
  }
  if (!$ready) { throw 'Checkout Sandbox tidak tersedia di localhost:4216. Periksa port dan konfigurasi Client Key staging.' }
  Write-Host "Checkout Sandbox tersedia di $env:BALLQISH_STAGING_STOREFRONT_ORIGIN/checkout"
  $testArgs=@('--shipping-http','--ssr')
  if (!$BlogMedia) { $testArgs+='--midtrans' }
  if ($Storefront) { $testArgs+='--storefront-payment' }
  if ($BlogMedia) { $testArgs+='--blog-media' }
  & $nodeExe ecommerce/scripts/staging-acceptance.mjs @testArgs
  $runExit=$LASTEXITCODE
} finally {
  if ($runtime -and !$runtime.HasExited) { Stop-Process -Id $runtime.Id }
  foreach ($name in $names) { [Environment]::SetEnvironmentVariable($name,$saved[$name],'Process') }
  Pop-Location
}
exit $runExit
