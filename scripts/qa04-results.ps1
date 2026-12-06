param([Parameter(Mandatory=$true)][string]$Artifacts)
$ErrorActionPreference='Stop'
$runs=@('etapa04-python-regressao-total.xml','etapa04-fixtures-portaveis.xml','etapa04-ffmpeg-final.xml','etapa04-reteste-pendencias.xml','etapa04-contratos-atualizados.xml','etapa04-referencias-reteste.xml','etapa04-compilador-regressao.xml')
$cases=@{}
$executionSummary=@()
foreach($run in $runs){
  [xml]$document=Get-Content -LiteralPath (Join-Path $Artifacts $run) -Raw
  $nodes=$document.SelectNodes('//testcase')
  $counts=@{passed=0;failed=0;error=0;skipped=0}
  foreach($case in $nodes){
    $issue=$case.SelectSingleNode('failure|error|skipped')
    $status=if(!$issue){'passed'}elseif($issue.Name -eq 'failure'){'failed'}else{$issue.Name}
    $counts[$status]++
    $message=if($issue){[string]$issue.message}else{''}
    $details=if($issue){[string]$issue.InnerText}else{''}
    $category=if($status -eq 'passed'){'aprovado'}elseif($status -eq 'skipped'){'nao-executado'}elseif(($message+$details) -match 'AUDIT_NETWORK_BLOCKED'){'rede-bloqueada-pela-auditoria'}elseif(($message+$details) -match 'legacy_contextual_renderer_replaced|editor_replaced_by_effectcraft|ContextualFFmpegProvider|cannot import name .AlightGraphicsProvider'){'contrato-de-motor-aposentado'}elseif(($message+$details) -match 'external_monthly_budget_required|gemini_video_generation_disabled'){'admissao-financeira-ou-provedor-desabilitado'}elseif(($message+$details) -match 'Unknown encoder.*libx264'){'fixture-exige-encoder-opcional'}elseif(($message+$details) -match 'FileNotFoundError|No such file or directory|cannot find the file'){'arquivo-ou-executavel-ausente'}else{'contrato-ou-comportamento-requer-triagem'}
    # These are declared fixture failures, not responses/credentials from real accounts.
    $safeMessage=$message -replace '(?i)(api[_-]?key|secret|token)\s*[:=]\s*[^\s,}]+','$1=[REDACTED]'
    $key=[string]$case.classname+'::'+[string]$case.name
    $cases[$key]=[pscustomobject]@{id=$key;status=$status;category=$category;latestRun=$run;seconds=[double]$case.time;message=$safeMessage.Substring(0,[Math]::Min(600,$safeMessage.Length))}
  }
  $executionSummary += [pscustomobject]@{run=$run;tests=$nodes.Count;passed=$counts.passed;failed=$counts.failed;errors=$counts.error;skipped=$counts.skipped}
}
$values=@($cases.Values)
$result=[pscustomobject]@{
  generatedAt=[DateTime]::UtcNow.ToString('o');note='Unique pytest IDs, latest targeted rerun overrides the baseline. A mock is not provider homologation.'
  executions=$executionSummary;uniqueTests=$values.Count
  latestStatus=@($values|Group-Object status|ForEach-Object{[pscustomobject]@{status=$_.Name;count=$_.Count}})
  unresolvedCategories=@($values|Where-Object{$_.status -in @('failed','error')}|Group-Object category|ForEach-Object{[pscustomobject]@{category=$_.Name;count=$_.Count}})
  cases=@($values|Sort-Object id)
}
$result|ConvertTo-Json -Depth 8|Set-Content -LiteralPath (Join-Path $Artifacts 'etapa04-python-resultados-consolidados.json') -Encoding utf8
$result|Select-Object executions,uniqueTests,latestStatus,unresolvedCategories|ConvertTo-Json -Depth 7
