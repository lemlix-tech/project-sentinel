# PROJECT SENTINEL: Automated Logical Backup Routine (Windows / PowerShell)
# COMP 018 - Database Administration | PUP Unisan Campus
# Backs up the Supabase database via pg_dump. Never prints passwords.
# Refuses to run twice at once (lockfile). Keeps the latest 7 verified
# backups plus sentinel_backup_plan0.dump. Writes a manifest per backup.
# Usage: from the repo root:  powershell -ExecutionPolicy Bypass -File .\backups\backup_routine.ps1

$ErrorActionPreference = 'Stop'

$RepoRoot = Split-Path -Parent $PSScriptRoot
$BackupDir = Join-Path $RepoRoot 'backups'
$EnvFile = Join-Path $RepoRoot '.env'
$LockFile = Join-Path $BackupDir '.backup.lock'
$FailureLog = Join-Path $BackupDir 'backup_failures.log'

function Get-DotEnvValue {
    param([string]$Name)
    if (-not (Test-Path $EnvFile)) { return $null }
    foreach ($line in (Get-Content $EnvFile)) {
        $t = $line.Trim()
        if ($t -eq '' -or $t.StartsWith('#')) { continue }
        if ($t -match "^$Name\s*=\s*(.*)$") { return $Matches[1].Trim() }
    }
    return $null
}

$DbHost = Get-DotEnvValue 'DB_HOST'
$DbPort = Get-DotEnvValue 'DB_PORT'
$DbName = Get-DotEnvValue 'DB_NAME'
$DbUser = Get-DotEnvValue 'DB_USER'
$DbPassword = Get-DotEnvValue 'DB_PASSWORD'

foreach ($pair in @(@('DB_HOST', $DbHost), @('DB_PORT', $DbPort), @('DB_NAME', $DbName), @('DB_USER', $DbUser), @('DB_PASSWORD', $DbPassword))) {
    if ([string]::IsNullOrWhiteSpace($pair[1])) { Write-Error "Missing $($pair[0]) in .env. Backup refused."; exit 1 }
}

if (Test-Path $LockFile) { Write-Error "Backup already running or a previous run crashed. Lock file exists: $LockFile. Remove it only after checking no backup is running."; exit 2 }
New-Item -ItemType File -Path $LockFile -Force | Out-Null

$Timestamp = Get-Date -Format 'yyyyMMdd_HHmmss'
$BackupFile = Join-Path $BackupDir "sentinel_backup_$Timestamp.dump"
$ChecksumFile = "$BackupFile.sha256"
$ManifestFile = "$BackupFile.manifest.json"

try {
    Write-Host "PROJECT SENTINEL: Automated Logical Backup"
    Write-Host "Timestamp: $Timestamp"
    Write-Host "Target: $BackupFile"

    $env:PGPASSWORD = $DbPassword
    & pg_dump --format=custom --compress=9 --schema=public --host=$DbHost --port=$DbPort --username=$DbUser --dbname=$DbName --file=$BackupFile
    if ($LASTEXITCODE -ne 0) { throw "pg_dump failed with exit code $LASTEXITCODE." }

    $hash = (Get-FileHash -Algorithm SHA256 -Path $BackupFile).Hash.ToLowerInvariant()
    "$hash  $(Split-Path -Leaf $BackupFile)" | Set-Content -Path $ChecksumFile -Encoding ascii

    $recheck = (Get-FileHash -Algorithm SHA256 -Path $BackupFile).Hash.ToLowerInvariant()
    if ($recheck -ne $hash) { throw "Checksum verification failed for $BackupFile." }

    $toc = & pg_restore --list $BackupFile
    if ($LASTEXITCODE -ne 0) { throw "pg_restore --list verification failed." }
    $tocEntries = @($toc).Count

    $manifest = [ordered]@{
        timestamp = $Timestamp; host = $DbHost; port = $DbPort; database = $DbName; user = $DbUser
        file = (Split-Path -Leaf $BackupFile); sha256 = $hash
        size_bytes = (Get-Item $BackupFile).Length; toc_entries = $tocEntries; verified = $true
        restore_prerequisite = "Target database must have schema extensions plus uuid-ossp and pgcrypto before pg_restore, or tables using extensions.uuid_generate_v4() fail."
    }
    ($manifest | ConvertTo-Json) | Set-Content -Path $ManifestFile -Encoding utf8

    # Retention: keep the latest 7 verified sentinel_backup_*.dump files, plus the Plan 0 restore point.
    $all = Get-ChildItem -Path $BackupDir -Filter 'sentinel_backup_*.dump' | Sort-Object Name -Descending
    $keep = $all | Select-Object -First 7
    foreach ($old in $all) {
        if (($keep -contains $old) -or ($old.Name -eq 'sentinel_backup_plan0.dump')) { continue }
        Remove-Item -Path $old.FullName -Force -ErrorAction SilentlyContinue
        Remove-Item -Path "$($old.FullName).sha256" -Force -ErrorAction SilentlyContinue
        Remove-Item -Path "$($old.FullName).manifest.json" -Force -ErrorAction SilentlyContinue
    }

    Write-Host "Backup successfully created and verified. TOC entries: $tocEntries"
}
catch {
    $msg = "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') BACKUP FAILED: $($_.Exception.Message)"
    Add-Content -Path $FailureLog -Value $msg
    if (Test-Path $BackupFile) { Remove-Item $BackupFile -Force -ErrorAction SilentlyContinue }
    if (Test-Path $ChecksumFile) { Remove-Item $ChecksumFile -Force -ErrorAction SilentlyContinue }
    if (Test-Path $ManifestFile) { Remove-Item $ManifestFile -Force -ErrorAction SilentlyContinue }
    Write-Error $msg
    exit 1
}
finally {
    Remove-Item $env:PGPASSWORD -ErrorAction SilentlyContinue
    if (Test-Path $LockFile) { Remove-Item $LockFile -Force }
}