param(
  [string] $BuyerEmail = '',
  [ValidateRange(1, 2147483647)] [int] $ShippingOriginId = 70927,
  [ValidateRange(0, 2147483647)] [int] $PackagingGrams = 200,
  [ValidateRange(1024, 65535)] [int] $Port = 4217,
  [string] $Cli = $env:BALLQISH_STAGING_CLI
)

$ErrorActionPreference = 'Stop'
$ref = 'iajpmjeqgxouqltqrwgp'
$ecommerce = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
if (!$Cli) {
  $installed = Get-Command supabase.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  $Cli = if ($installed) { $installed.Source } else { Join-Path $env:LOCALAPPDATA 'Temp/Ballqish-Supabase-CLI/node_modules/@supabase/cli-windows-x64/bin/supabase.exe' }
}
if ([IO.Path]::GetExtension($Cli) -ne '.exe' -or !(Test-Path -LiteralPath $Cli -PathType Leaf)) {
  throw 'Supabase CLI Windows belum ditemukan. Gunakan path supabase.exe.'
}

function Read-PrivateValue([string] $Name, [string[]] $Files) {
  $pattern = '^\s*' + [regex]::Escape($Name) + '\s*='
  foreach ($file in $Files) {
    $path = Join-Path $ecommerce $file
    if (!(Test-Path -LiteralPath $path -PathType Leaf)) { continue }
    $match = Get-Content -LiteralPath $path | Where-Object { $_ -match $pattern } | Select-Object -Last 1
    if ($match) { return (($match -split '=', 2)[1]).Trim().Trim('"', "'") }
  }
}

$client = Read-PrivateValue 'PUBLIC_MIDTRANS_SANDBOX_CLIENT_KEY' @('.env.staging.local','.env')
$server = Read-PrivateValue 'MIDTRANS_SANDBOX_SERVER_KEY' @('.env')
$shippingKey = $env:RAJAONGKIR_API_KEY
if (!$shippingKey) {
  foreach ($name in 'RAJAONGKIR_API_KEY','SANDBOX_RAJAONGKIR','SANBOX_RAJAONGKIR') {
    $shippingKey = Read-PrivateValue $name @('.env.development.local','.env')
    if ($shippingKey) { break }
  }
}
if (!$shippingKey) { throw 'API key RajaOngkir belum tersedia untuk cek ongkir.' }
if ($client -notlike 'SB-Mid-client-*' -or $server -notlike 'SB-Mid-server-*') {
  throw 'Client Key dan Server Key Midtrans Sandbox harus tersedia di konfigurasi privat lokal.'
}
$keyJson = & $Cli projects api-keys "--remote=$ref" --reveal --output-format json
if ($LASTEXITCODE -ne 0) { throw 'CLI gagal membaca konfigurasi Ballqish-project. Periksa login CLI.' }
$keys = $keyJson | ConvertFrom-Json
if ($keys.target.project_ref -ne $ref) { throw 'Target Supabase bukan Ballqish-project.' }
$publishable = ($keys.keys | Where-Object type -eq 'publishable' | Select-Object -First 1).api_key
$service = ($keys.keys | Where-Object name -eq 'service_role' | Select-Object -First 1).api_key
if (!$publishable -or !$service) { throw 'Key yang diperlukan untuk demo lokal tidak tersedia.' }

$settings = @{
  PUBLIC_SUPABASE_URL = "https://$ref.supabase.co"
  PUBLIC_SUPABASE_ANON_KEY = $publishable
  PUBLIC_MIDTRANS_SANDBOX_CLIENT_KEY = $client
  MIDTRANS_SANDBOX_SERVER_KEY = $server
  BALLQISH_DEMO_CHECKOUT = '1'
  BALLQISH_DEMO_BUYERS = $BuyerEmail
  RAJAONGKIR_API_KEY = $shippingKey
  SHIPPING_ORIGIN_ID = [string]$ShippingOriginId
  SHIPPING_PACKAGING_WEIGHT_GRAMS = [string]$PackagingGrams
  BALLQISH_DEMO_SERVICE_ROLE_KEY = $service
  SHIPPING_QUOTE_SECRET = [Guid]::NewGuid().ToString('N') + [Guid]::NewGuid().ToString('N')
}
$previous = @{}
Push-Location $ecommerce
try {
  foreach ($name in $settings.Keys) {
    $previous[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
    [Environment]::SetEnvironmentVariable($name, [string]$settings[$name], 'Process')
  }
  Write-Host "Demo Ballqish-project: http://localhost:$Port/checkout"
  & node node_modules/astro/bin/astro.mjs dev --ignore-lock --mode production --host 127.0.0.1 --port $Port
  $exitCode = $LASTEXITCODE
} finally {
  foreach ($name in $previous.Keys) { [Environment]::SetEnvironmentVariable($name, $previous[$name], 'Process') }
  Pop-Location
}
exit $exitCode
