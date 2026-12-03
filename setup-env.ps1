$ErrorActionPreference = 'Stop'

Write-Host ''
Write-Host '=== PENGATURAN KONEKSI KANTINHIJAU ===' -ForegroundColor Cyan
Write-Host 'Masukkan nilai dari Supabase. Input rahasia tidak akan ditampilkan.'
Write-Host ''

function Read-SecretPlain([string]$Prompt) {
    $secure = Read-Host $Prompt -AsSecureString
    $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
}

$databaseUrl = Read-SecretPlain 'Paste DATABASE_URL (Transaction Pooler)'
$supabaseUrl = Read-Host 'Paste SUPABASE_URL (Project URL)'
$serviceKey = Read-SecretPlain 'Paste SUPABASE_SERVICE_ROLE_KEY (Secret key)'

if ([string]::IsNullOrWhiteSpace($databaseUrl) -or
    [string]::IsNullOrWhiteSpace($supabaseUrl) -or
    [string]::IsNullOrWhiteSpace($serviceKey)) {
    throw 'Ada nilai wajib yang kosong. Jalankan ulang script.'
}

if ($databaseUrl -notmatch '^postgres(ql)?://') {
    throw 'DATABASE_URL tidak terlihat seperti URI PostgreSQL. Pastikan memilih Transaction Pooler.'
}
if ($supabaseUrl -notmatch '^https://[^/]+\.supabase\.co/?$') {
    throw 'SUPABASE_URL tidak sesuai format Project URL Supabase.'
}

$randomBytes = New-Object byte[] 32
$rng = [Security.Cryptography.RandomNumberGenerator]::Create()
$rng.GetBytes($randomBytes)
$sessionSecret = [Convert]::ToBase64String($randomBytes)
$rng.Dispose()
$adminKey = [guid]::NewGuid().ToString("N") + [guid]::NewGuid().ToString("N")

$lines = @(
    "DATABASE_URL=$databaseUrl"
    "SESSION_SECRET=$sessionSecret"
    "ADMIN_KEY=$adminKey"
    'NODE_ENV=development'
    "SUPABASE_URL=$supabaseUrl"
    "SUPABASE_SERVICE_ROLE_KEY=$serviceKey"
    'SUPABASE_STORAGE_BUCKET=kantinhijau-uploads'
    'PG_POOL_MAX=5'
)

$envPath = Join-Path $PSScriptRoot '.env'
[System.IO.File]::WriteAllLines($envPath, $lines, [System.Text.UTF8Encoding]::new($false))

$gitignorePath = Join-Path $PSScriptRoot '.gitignore'
if (Test-Path $gitignorePath) {
    $gitignore = Get-Content $gitignorePath -Raw
    if ($gitignore -notmatch '(?m)^\.env$') {
        Add-Content $gitignorePath "`n.env"
    }
}

Write-Host ''
Write-Host 'BERHASIL: file .env sudah dibuat di folder proyek.' -ForegroundColor Green
Write-Host 'Nilai rahasia tidak ditampilkan. Jangan kirim file .env ke siapa pun atau upload ke GitHub.' -ForegroundColor Yellow
Write-Host 'Tekan Enter untuk menutup.'
[void](Read-Host)
