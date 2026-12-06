param([Parameter(Mandatory=$true)][string]$Artifacts)
$ErrorActionPreference='Stop'
[xml]$document=Get-Content -LiteralPath (Join-Path $Artifacts 'etapa05-python-completo.xml') -Raw
$previous=Get-Content -LiteralPath (Join-Path $Artifacts 'etapa04-python-resultados-consolidados.json') -Raw | ConvertFrom-Json
$before=@{}; foreach($case in $previous.cases){$before[$case.id]=$case.status}
$cases=@(foreach($case in $document.SelectNodes('//testcase')){
  $issue=$case.SelectSingleNode('failure|error|skipped')
  $status=if(!$issue){'passed'}elseif($issue.Name -eq 'failure'){'failed'}else{$issue.Name}
  $id=[string]$case.classname+'::'+[string]$case.name
  [pscustomobject]@{id=$id;status=$status;previous=$before[$id];seconds=[double]$case.time}
})
[pscustomobject]@{
  note='One complete current run; no historical success substituted. Stubs do not homologate providers.'
  uniqueTests=$cases.Count
  status=@($cases|Group-Object status|ForEach-Object{[pscustomobject]@{status=$_.Name;count=$_.Count}})
  changes=@($cases|Where-Object{$_.status -ne $_.previous})
  cases=$cases
}|ConvertTo-Json -Depth 6
