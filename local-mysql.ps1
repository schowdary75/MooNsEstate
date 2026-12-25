param([string]$Root = $PSScriptRoot, [switch]$Stop)
$ErrorActionPreference = "Stop"
$state = Join-Path $Root ".moonestates"
$envFile = Join-Path $Root "server\.env"
$bin = Join-Path $env:ProgramFiles "MySQL\MySQL Server 8.4\bin"
$server = Join-Path $bin "mysqld.exe"
$data = Join-Path $state "mysql-data"
$init = Join-Path $state "first-run.sql"
$marker = Join-Path $state "native-mysql"
$pidFile = Join-Path $state "mysql.pid"
$port = 33316
function Test-EstateDatabase {
  & "$bin\mysqladmin.exe" --no-defaults --host=127.0.0.1 --port=$port --connect-timeout=1 --silent ping *> $null
  return $LASTEXITCODE -eq 0
}
function New-EstateToken {
  $bytes = New-Object byte[] 32
  $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
  try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
  return [BitConverter]::ToString($bytes).Replace("-","").ToLowerInvariant()
}
if (!(Test-Path $server)) { throw "Local MySQL 8.4 binaries missing" }
if (!(Test-Path $marker) -and (Test-Path $envFile)) { throw "Existing server configuration preserved" }
if (Test-Path $pidFile) {
  [int]$runningId = Get-Content $pidFile -First 1
  $instance = Get-CimInstance Win32_Process -Filter "Name='mysqld.exe'" | Where-Object {
    $_.ProcessId -eq $runningId -and $_.CommandLine -and $_.CommandLine.Contains($data)
  }
  if ($instance -and (Test-EstateDatabase)) {
    if ($Stop) {
      & "$bin\mysqladmin.exe" "--defaults-file=$state\mysql-client.ini" shutdown
      if ($LASTEXITCODE) {throw "Local database shutdown failed"}
    }
    return
  }
}
if ($Stop) { return }
if (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue) { throw "Port $port is occupied" }
if (!(Test-Path $marker)) {
  if (Test-Path $data) {throw "Preserving existing data folder. Check local configuration."}
  New-Item -ItemType Directory -Path $state -Force | Out-Null
  $userSid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  & icacls.exe $state /inheritance:r /grant:r "*$($userSid):(OI)(CI)F" "*S-1-5-18:(OI)(CI)F" | Out-Null
  if ($LASTEXITCODE) {throw "Could not secure local state"}
  $rootPass = New-EstateToken
  $dbPass = New-EstateToken
  $admin = (New-EstateToken).Substring(0,24)
  @"
ALTER USER 'root'@'localhost' IDENTIFIED BY '$rootPass';
CREATE DATABASE IF NOT EXISTS moonestates CHARACTER SET utf8mb4;
CREATE USER IF NOT EXISTS 'moonestates'@'127.0.0.1' IDENTIFIED BY '$dbPass';
GRANT ALL PRIVILEGES ON moonestates.* TO 'moonestates'@'127.0.0.1';
"@ | Set-Content -LiteralPath $init -Encoding Ascii
  @"
[client]
user=root
password=$rootPass
host=127.0.0.1
port=$port
"@ | Set-Content -LiteralPath "$state\mysql-client.ini" -Encoding Ascii
  @"
DATABASE_URL="mysql://moonestates:$dbPass@127.0.0.1:$port/moonestates"
JWT_SECRET="$(New-EstateToken)"
INTEGRATION_ENCRYPTION_KEY="$(New-EstateToken)"
NODE_ENV="development"
PORT=5001
HOST="127.0.0.1"
SEED_ADMIN_EMAIL="admin@moonestates.local"
SEED_ADMIN_PASSWORD="$admin"
"@ | Set-Content -LiteralPath $envFile -Encoding Ascii
  & icacls.exe $envFile /inheritance:r /grant:r "*$($userSid):F" "*S-1-5-18:F" | Out-Null
  if ($LASTEXITCODE) {throw "Could not secure local configuration"}
  @("Email: admin@moonestates.local","Password: $admin") | Set-Content "$state\admin-credentials.txt" -Encoding Ascii
  New-Item -ItemType File -Path $marker | Out-Null
}
if (!(Test-Path $envFile) -or !(Select-String -Path $envFile -SimpleMatch "@127.0.0.1:$port/moonestates")) { throw "Native database configuration changed" }
if (!(Test-Path $data) -and (Test-Path $init)) {
  & $server --no-defaults --initialize-insecure "--datadir=$data" "--log-error=$state\mysql.log"
  if ($LASTEXITCODE) {throw "Check .moonestates\mysql.log for database setup errors"}
}
if (!(Test-Path "$data\mysql")) { throw "Local database is missing. Check .moonestates\mysql.log" }
$arguments = "--no-defaults --datadir=""$data"" --bind-address=127.0.0.1 --port=$port --mysqlx=OFF --skip-log-bin --pid-file=""$pidFile"" --log-error=""$state\mysql.log"""
if (Test-Path $init) { $arguments += " --init-file=""$init""" }
$dbProcess = Start-Process -FilePath $server -ArgumentList $arguments -WindowStyle Hidden -PassThru
for ($i=0; $i -lt 60; $i++) {
  Start-Sleep -Seconds 1
  if ($dbProcess.HasExited) {break}
  if (Test-EstateDatabase) {
    & "$bin\mysql.exe" "--defaults-file=$state\mysql-client.ini" moonestates --execute="SELECT 1" | Out-Null
    if ($LASTEXITCODE) {throw "Cannot verify private database"}
    if (Test-Path $init) { Remove-Item -LiteralPath $init }
    Write-Output "Private MySQL ready on loopback port $port"
    return
  }
}
throw "MySQL did not start. Check .moonestates\mysql.log"
