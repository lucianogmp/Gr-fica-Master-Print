# Coletor de impressoras - Grafica Master Print
$ErrorActionPreference = 'Stop'
$versao = '1.2'
$pasta = Split-Path -Parent $MyInvocation.MyCommand.Path
$cfg = Get-Content (Join-Path $pasta 'config.json') -Raw | ConvertFrom-Json
$url = 'https://qrgdcyceqsrtmerqazgp.supabase.co/functions/v1/coletor-impressoras'
$arqPos = Join-Path $pasta 'posicao.txt'
$arqLog = Join-Path $pasta 'coletor.log'
$logNome = 'Microsoft-Windows-PrintService/Operational'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

function Anotar($t) {
  try {
    if ((Test-Path $arqLog) -and (Get-Item $arqLog).Length -gt 1MB) { Remove-Item $arqLog }
    Add-Content $arqLog "$(Get-Date -Format s) $t"
  } catch {}
}

function IpDaImpressora($nome) {
  try {
    $p = Get-Printer -Name $nome
    $h = (Get-PrinterPort -Name $p.PortName).PrinterHostAddress
    if ($h -match '^\d+\.\d+\.\d+\.\d+$') { return $h }
  } catch {}
  return $null
}

function LerFila {
  $itens = @()
  foreach ($p in @(Get-Printer)) {
    try {
      foreach ($j in @(Get-PrintJob -PrinterName $p.Name)) {
        $itens += @{ impressora = $p.Name; ip = (IpDaImpressora $p.Name); documento = $j.DocumentName
          usuario = $j.UserName; paginas = $j.TotalPages; status = "$($j.JobStatus)" }
      }
    } catch {}
  }
  return ,$itens
}

function LerTrabalhos([long]$depois) {
  $filtro = "*[System[(EventID=307) and (EventRecordID>$depois)]]"
  try { $eventos = @(Get-WinEvent -LogName $logNome -FilterXPath $filtro -Oldest -MaxEvents 100) }
  catch { return ,@() }
  $itens = @()
  foreach ($e in $eventos) {
    $v = $e.Properties
    $nome = "$($v[4].Value)"
    $itens += @{ registro_id = $e.RecordId; impresso_em = $e.TimeCreated.ToUniversalTime().ToString('o')
      documento = "$($v[1].Value)"; usuario = "$($v[2].Value)"; impressora = $nome; ip = (IpDaImpressora $nome)
      tamanho_bytes = $v[6].Value; paginas = $v[7].Value }
  }
  return ,$itens
}

function Ler($s, $oid) { try { return $s.Get($oid) } catch { return $null } }

# Lista os contadores/OIDs da impressora (padrao Printer-MIB e Konica Minolta) para voce escolher no ERP
function NormOid($o) {
  # a biblioteca devolve o inicio por extenso (.iso.org.dod.internet.private.enterprises) - volta para numeros
  return ($o -replace '^\.?iso\.org\.dod\.internet\.private\.enterprises', '.1.3.6.1.4.1' -replace '^\.?iso\.org\.dod\.internet\.mgmt\.mib-2', '.1.3.6.1.2.1')
}

function Despejar($s) {
  $d = @{}
  foreach ($raiz in @('.1.3.6.1.2.1.43.10.2', '.1.3.6.1.4.1.18334.1.1.1.5.7', '.1.3.6.1.4.1.18334.1.1.1.3')) {
    try {
      $a = $s.GetTree($raiz)
      if ($a -is [Array] -and $a.Rank -eq 2) {
        $b0 = $a.GetLowerBound(0); $b1 = $a.GetLowerBound(1)
        $n0 = $a.GetLength(0); $n1 = $a.GetLength(1)
        if ($n0 -eq 2) { for ($i = 0; $i -lt $n1; $i++) { $d[(NormOid "$($a.GetValue($b0, $b1 + $i))")] = "$($a.GetValue($b0 + 1, $b1 + $i))" } }
        elseif ($n1 -eq 2) { for ($i = 0; $i -lt $n0; $i++) { $d[(NormOid "$($a.GetValue($b0 + $i, $b1))")] = "$($a.GetValue($b0 + $i, $b1 + 1))" } }
      }
    } catch {}
    if ($d.Count -gt 3000) { break }
  }
  return $d
}

function LerRede($alvo) {
  $r = @{ id = $alvo.id; online = $false; suprimentos = @() }
  try {
    $s = New-Object -ComObject olePrn.OleSNMP
    $s.Open($alvo.ip, 'public', 2, 2000)
    if ($null -ne (Ler $s '.1.3.6.1.2.1.1.1.0')) {
      $r.online = $true
      $r.modelo = Ler $s '.1.3.6.1.2.1.25.3.2.1.3.1'
      $r.status_codigo = Ler $s '.1.3.6.1.2.1.25.3.5.1.1.1'
      $r.contador_total = Ler $s '.1.3.6.1.2.1.43.10.2.1.4.1.1'
      $r.mensagem = Ler $s '.1.3.6.1.2.1.43.16.5.1.2.1.1'
      $sup = @()
      foreach ($n in 1..15) {
        $nome = Ler $s ".1.3.6.1.2.1.43.11.1.1.6.1.$n"
        if ($null -ne $nome) {
          $sup += @{ nome = "$nome"; nivel = (Ler $s ".1.3.6.1.2.1.43.11.1.1.9.1.$n"); maximo = (Ler $s ".1.3.6.1.2.1.43.11.1.1.8.1.$n") }
        }
      }
      $r.suprimentos = $sup
      # contadores detalhados (preto/cor) pelos OIDs que voce mapeou no ERP
      $det = @{}
      if ($alvo.oids) { foreach ($p in $alvo.oids.PSObject.Properties) { if ($p.Value) { $v = Ler $s "$($p.Value)"; if ($null -ne $v) { $det[$p.Name] = $v } } } }
      if ($det.Count -gt 0) { $r.det = $det }
      if ($alvo.dump) { $r.dump = (Despejar $s) }
    }
    $s.Close()
  } catch {}
  return $r
}

function Enviar($corpo) {
  $bytes = [Text.Encoding]::UTF8.GetBytes(($corpo | ConvertTo-Json -Depth 6 -Compress))
  return Invoke-RestMethod -Uri $url -Method Post -Headers @{ 'x-coletor-token' = $cfg.token } -ContentType 'application/json; charset=utf-8' -Body $bytes -TimeoutSec 30
}

$alvos = @()
$proximaRede = Get-Date
Anotar "Coletor iniciado (consulta rede: $($cfg.consulta_rede))"
while ($true) {
  try {
    [long]$pos = Get-Content $arqPos
    try { $ultimo = (Get-WinEvent -LogName $logNome -MaxEvents 1).RecordId; if ($ultimo -lt $pos) { $pos = 0 } } catch {}
    $trabalhos = LerTrabalhos $pos
    $corpo = @{ computador = $env:COMPUTERNAME; versao = $versao; consulta_rede = [bool]$cfg.consulta_rede
      fila = (LerFila); trabalhos = $trabalhos; leituras = @() }
    if ($cfg.consulta_rede -and (Get-Date) -ge $proximaRede -and $alvos.Count -gt 0) {
      $corpo.leituras = @($alvos | ForEach-Object { LerRede $_ })
      $proximaRede = (Get-Date).AddSeconds(60)
    }
    $resp = Enviar $corpo
    $alvos = @($resp.impressoras)
    if ($trabalhos.Count -gt 0) { Set-Content $arqPos $trabalhos[-1].registro_id } else { Set-Content $arqPos $pos }
  } catch { Anotar "Erro: $($_.Exception.Message)"; Start-Sleep 30 }
  Start-Sleep 15
}
