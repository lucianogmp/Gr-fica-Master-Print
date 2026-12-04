# Instalador do coletor (precisa de Administrador)
$ErrorActionPreference = 'Stop'
$pasta = Join-Path $env:ProgramData 'MasterPrintColetor'
$tarefa = 'MasterPrint Coletor de Impressoras'
$url = 'https://qrgdcyceqsrtmerqazgp.supabase.co/functions/v1/coletor-impressoras'
$logNome = 'Microsoft-Windows-PrintService/Operational'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$token = (Read-Host 'Cole o codigo do coletor (gerado no ERP)').Trim()
$principal = (Read-Host 'Este e o computador PRINCIPAL, que consulta as impressoras pela rede? (S/N)').Trim() -match '^[sS]'

Write-Host 'Testando o codigo...'
$teste = @{ computador = $env:COMPUTERNAME; consulta_rede = [bool]$principal; fila = @(); trabalhos = @(); leituras = @() } | ConvertTo-Json
Invoke-RestMethod -Uri $url -Method Post -Headers @{ 'x-coletor-token' = $token } -ContentType 'application/json' -Body $teste | Out-Null

Stop-ScheduledTask -TaskName $tarefa -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force $pasta | Out-Null
# somente o Sistema e Administradores acessam a pasta (guarda o codigo)
& takeown.exe /f $pasta /a /r /d S | Out-Null
& icacls.exe $pasta /reset /t /q | Out-Null
& icacls.exe $pasta /inheritance:r /grant '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' /q | Out-Null
Copy-Item (Join-Path $PSScriptRoot 'coletor.ps1') $pasta -Force
@{ token = $token; consulta_rede = [bool]$principal } | ConvertTo-Json | Set-Content (Join-Path $pasta 'config.json')

Write-Host 'Ligando o registro de impressao do Windows (com nome dos arquivos)...'
& wevtutil.exe sl $logNome /e:true /ms:20971520
$chave = 'HKLM:\SOFTWARE\Policies\Microsoft\Windows NT\Printers'
if (-not (Test-Path $chave)) { New-Item -Path $chave | Out-Null }
New-ItemProperty -Path $chave -Name 'ShowJobTitleInEventLogs' -PropertyType DWord -Value 1 -Force | Out-Null
Restart-Service Spooler -Force

$pos = 0
try { $pos = (Get-WinEvent -LogName $logNome -MaxEvents 1).RecordId } catch {}
$arqPos = Join-Path $pasta 'posicao.txt'
if (-not (Test-Path $arqPos)) { Set-Content $arqPos $pos }

$acao = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$pasta\coletor.ps1`""
$gatilho = New-ScheduledTaskTrigger -AtStartup
$conta = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
$op = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1)
Register-ScheduledTask -TaskName $tarefa -Action $acao -Trigger $gatilho -Principal $conta -Settings $op -Force | Out-Null
Start-ScheduledTask -TaskName $tarefa

Write-Host ''
Write-Host 'Instalado! Em ate 1 minuto este computador aparece no ERP.' -ForegroundColor Green
