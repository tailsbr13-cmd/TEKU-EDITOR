# Cria a chave de assinatura do TEKU EDITOR no seu computador. A senha é digitada por você e não sai daqui.
# Uso: powershell -ExecutionPolicy Bypass -File scripts\criar-chave.ps1
param([string]$Pasta = (Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'TEKU-chave'))
$ErrorActionPreference = 'Stop'
function Achar-Keytool {
  $c = Get-Command keytool -ErrorAction SilentlyContinue; if ($c) { return $c.Source }
  foreach ($r in @("$env:JAVA_HOME", "$env:ProgramFiles\Microsoft", "$env:ProgramFiles\Java", "$env:ProgramFiles\Eclipse Adoptium", "$env:ProgramFiles\Android\Android Studio")) {
    if ($r -and (Test-Path $r)) { $f = Get-ChildItem $r -Recurse -Filter keytool.exe -ErrorAction SilentlyContinue | Select-Object -First 1; if ($f) { return $f.FullName } }
  }
}
$chave = Join-Path $Pasta 'teku.keystore'; $texto = Join-Path $Pasta 'para-o-github.txt'
if (Test-Path $chave) { Write-Host "Já existe uma chave em $Pasta. Nada foi alterado: não crie outra para o mesmo aplicativo." -ForegroundColor Yellow; exit 1 }
$k = Achar-Keytool
if (-not $k) {
  Write-Host 'Falta o Java, que traz a ferramenta de chaves. Ele é gratuito. Para instalar, execute:' -ForegroundColor Yellow
  Write-Host '  winget install Microsoft.OpenJDK.21'; Write-Host 'Depois feche esta janela, abra outra e execute este arquivo de novo.'; exit 1
}
New-Item -ItemType Directory -Force $Pasta | Out-Null
$a = @('-genkeypair', '-storetype', 'PKCS12', '-keystore', $chave, '-alias', 'teku', '-keyalg', 'RSA', '-keysize', '4096', '-validity', '10950', '-dname', 'CN=TEKU EDITOR, C=BR')
if ($env:TEKU_TESTE_SENHA) { $a += @('-storepass:env', 'TEKU_TESTE_SENHA') }
else { Write-Host 'Crie uma senha longa, com pelo menos 12 caracteres. Ela não aparece enquanto você digita.' -ForegroundColor Cyan }
$ErrorActionPreference = 'Continue'; & $k @a
if ($LASTEXITCODE -ne 0 -or -not (Test-Path $chave)) { Write-Host 'A chave não foi criada. Tente de novo.' -ForegroundColor Red; exit 1 }
[IO.File]::WriteAllText($texto, [Convert]::ToBase64String([IO.File]::ReadAllBytes($chave)))
Write-Host ''; Write-Host "Pronto! A chave está em $Pasta" -ForegroundColor Green
Write-Host '1. Copie teku.keystore para um pendrive ou outro lugar seguro, e guarde a senha separada.'
Write-Host '2. Cole o conteúdo de para-o-github.txt no segredo TEKU_KEYSTORE_BASE64 e depois apague esse arquivo.'
Write-Host '3. Não envie a chave nem a senha para ninguém, nem por conversa.'
exit 0
