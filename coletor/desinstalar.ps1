$tarefa = 'MasterPrint Coletor de Impressoras'
Stop-ScheduledTask -TaskName $tarefa -ErrorAction SilentlyContinue
Unregister-ScheduledTask -TaskName $tarefa -Confirm:$false -ErrorAction SilentlyContinue
Remove-Item (Join-Path $env:ProgramData 'MasterPrintColetor') -Recurse -Force -ErrorAction SilentlyContinue
Write-Host 'Coletor removido.'
