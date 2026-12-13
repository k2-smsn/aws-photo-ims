# Stops the portable MySQL 8.4 server with a clean shutdown, so InnoDB does not need crash recovery.
param([string]$MysqlHome = "C:\webDev\tools\mysql")

$mysqladmin = Join-Path $MysqlHome "bin\mysqladmin.exe"
& $mysqladmin --host=127.0.0.1 --port=3306 --user=root shutdown
Write-Output "MySQL stopped."
