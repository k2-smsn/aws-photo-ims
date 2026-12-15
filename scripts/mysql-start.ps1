# Starts the portable MySQL 8.4 server used for local development.
# The server runs in the background and listens on 127.0.0.1:3306 only.
# MysqlHome defaults to a tools\mysql folder next to the repository folder.
param([string]$MysqlHome = (Join-Path $PSScriptRoot "..\..\tools\mysql"))

$mysqld = Join-Path $MysqlHome "bin\mysqld.exe"
$config = Join-Path $MysqlHome "my.ini"

if (Get-Process mysqld -ErrorAction SilentlyContinue) {
    Write-Output "MySQL is already running."
    exit 0
}

Start-Process -FilePath $mysqld -ArgumentList "--defaults-file=`"$config`"" -WindowStyle Hidden
Write-Output "MySQL started from $MysqlHome. The log is in mysqld.err in that folder."
