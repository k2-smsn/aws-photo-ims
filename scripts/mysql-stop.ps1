# Stops the portable MySQL 8.4 server with a clean shutdown, so InnoDB does not need crash recovery.
# MysqlHome defaults to a tools\mysql folder next to the repository folder.
param([string]$MysqlHome = (Join-Path $PSScriptRoot "..\..\tools\mysql"))

$mysqladmin = Join-Path $MysqlHome "bin\mysqladmin.exe"
& $mysqladmin --host=127.0.0.1 --port=3306 --user=root shutdown
Write-Output "MySQL stopped."
