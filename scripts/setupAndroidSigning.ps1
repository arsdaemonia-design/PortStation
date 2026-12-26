# Creates the permanent Android signing key and shows how to store it in GitHub.
# Run it once. Losing the key means users must uninstall the app to update it.
param([string]$OutputDirectory = (Join-Path $HOME 'PortStation-signing'))

$ErrorActionPreference = 'Stop'
$keystore = Join-Path $OutputDirectory 'portstation-release.keystore'
if (Test-Path -LiteralPath $keystore) {
  throw "A signing key already exists at $keystore. It was not replaced."
}
$keytool = (Get-Command keytool -ErrorAction SilentlyContinue).Source
if (-not $keytool) { throw 'keytool was not found. Install a JDK (for example Eclipse Temurin) first.' }

New-Item -ItemType Directory -Force -Path $OutputDirectory | Out-Null
$bytes = New-Object byte[] 24
$random = [System.Security.Cryptography.RandomNumberGenerator]::Create()
$random.GetBytes($bytes)
$random.Dispose()
$env:PORTSTATION_KEY_PASSWORD = ($bytes | ForEach-Object { $_.ToString('x2') }) -join ''

try {
  & $keytool -genkeypair -keystore $keystore -storetype PKCS12 -alias portstation `
    -storepass:env PORTSTATION_KEY_PASSWORD -keyalg RSA -keysize 4096 -validity 10950 `
    -dname 'CN=PortStation'
  if ($LASTEXITCODE -ne 0) { throw 'keytool could not create the key.' }

  $base64File = Join-Path $OutputDirectory 'ANDROID_KEYSTORE_BASE64.txt'
  $passwordFile = Join-Path $OutputDirectory 'ANDROID_KEYSTORE_PASSWORD.txt'
  [IO.File]::WriteAllText($base64File, [Convert]::ToBase64String([IO.File]::ReadAllBytes($keystore)))
  [IO.File]::WriteAllText($passwordFile, $env:PORTSTATION_KEY_PASSWORD)
} finally {
  Remove-Item Env:PORTSTATION_KEY_PASSWORD -ErrorAction SilentlyContinue
}

Write-Host "Key created in $OutputDirectory"
Write-Host ''
Write-Host 'Add these repository secrets (GitHub > Settings > Secrets and variables > Actions):'
Write-Host '  ANDROID_KEYSTORE_BASE64    contents of ANDROID_KEYSTORE_BASE64.txt'
Write-Host '  ANDROID_KEYSTORE_PASSWORD  contents of ANDROID_KEYSTORE_PASSWORD.txt'
Write-Host '  ANDROID_KEY_ALIAS          portstation'
Write-Host ''
Write-Host 'Then back up the folder somewhere safe, and never commit it.'
