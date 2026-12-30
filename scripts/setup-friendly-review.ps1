# Private local Hush review provisioning. No API key is copied or entered in Hush.
# Run after loading the exact friendly review extension and observing its actual origin.
[CmdletBinding()]
param(
  [Parameter(Mandatory=$true)][string]$Bundle,
  [Parameter(Mandatory=$true)][ValidatePattern('^chrome-extension://[a-p]{32}$')][string]$Origin,
  [Parameter(Mandatory=$true)][string]$WhisperModel,
  [Parameter(Mandatory=$true)][string]$VadModel,
  [string]$AutoMLConfig,
  [string]$FreeGroqModel,
  [ValidateRange(5,60)][int]$Minutes=45
)
$ErrorActionPreference='Stop'
$bundlePath=(Resolve-Path -LiteralPath $Bundle).Path
$ext=Join-Path $bundlePath 'extension'
$manifest=Get-Content -LiteralPath (Join-Path $ext 'manifest.json') -Raw | ConvertFrom-Json
if($manifest.name -ne 'Hush Lite — Friendly Review' -or $manifest.web_accessible_resources){throw 'Not the private friendly review package.'}
$connection=Join-Path $ext 'managed-connection.json'
if(Test-Path -LiteralPath $connection){throw 'A review connection already exists. Close the previous review session first.'}
$python=(Get-Command python -ErrorAction Stop).Source
$voice=(Resolve-Path -LiteralPath (Join-Path $bundlePath 'speech-companion\speech_server.py')).Path
$actions=(Resolve-Path -LiteralPath (Join-Path $bundlePath 'sidecar\action_engine.py')).Path
$modelPath=(Resolve-Path -LiteralPath $WhisperModel).Path
$vadPath=(Resolve-Path -LiteralPath $VadModel).Path
if(($AutoMLConfig -and -not $FreeGroqModel) -or ($FreeGroqModel -and -not $AutoMLConfig)){throw 'Supply only a verified free account and exact configured model together.'}
if($FreeGroqModel -and $FreeGroqModel -notmatch '^[A-Za-z0-9_./:@-]{1,180}$'){throw 'Invalid verified model name.'}
if($AutoMLConfig){$AutoMLConfig=(Resolve-Path -LiteralPath $AutoMLConfig).Path}
function New-Token {
  $buf=New-Object byte[] 32
  $rng=[Security.Cryptography.RandomNumberGenerator]::Create()
  try{$rng.GetBytes($buf)}finally{$rng.Dispose()}
  return [Convert]::ToBase64String($buf).TrimEnd('=').Replace('+','-').Replace('/','_')
}
function Quote-Arg([string]$arg){
  if($arg.Contains('"')){throw 'Unexpected quote in argument.'}
  return '"'+$arg+'"'
}
# Never stop an existing unrelated process or hijack an occupied loopback port.
foreach($port in @(8878,9138)){
  $probe=[Net.Sockets.TcpClient]::new()
  try{$pending=$probe.BeginConnect('127.0.0.1',$port,$null,$null)
    if($pending.AsyncWaitHandle.WaitOne(400)){
      try{$probe.EndConnect($pending)}catch{}
      if($probe.Connected){throw "The local review port $port is already in use."}
    }
  }finally{$probe.Dispose()}
}
$speechPair=New-Token
$actionPair=New-Token
$knownOrigin=$Origin.Substring(19)
$expiry=[DateTimeOffset]::UtcNow.AddMinutes($Minutes).ToUnixTimeMilliseconds()
$previousPair=$env:HUSH_MANAGED_PAIR
$previousFree=$env:HUSH_FREE_GROQ_MODEL
$voiceProcess=$null
$actionProcess=$null
try {
  $env:HUSH_MANAGED_PAIR=$speechPair
  $voiceArgs=@('-u',(Quote-Arg $voice),'--extension-origin',$Origin,'--model',(Quote-Arg $modelPath),'--vad-model',(Quote-Arg $vadPath),'--min-free-mib','500','--minutes',"$Minutes",'--managed-pair')
  $voiceProcess=Start-Process -FilePath $python -ArgumentList $voiceArgs -WorkingDirectory (Split-Path -Parent $voice) -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $bundlePath 'voice-session.log') -RedirectStandardError (Join-Path $bundlePath 'voice-session.err')
  $env:HUSH_MANAGED_PAIR=$actionPair
  $actionArgs=@('-u',(Quote-Arg $actions),'--extension-id',$knownOrigin,'--managed-pair','--managed-minutes',"$Minutes")
  if($AutoMLConfig){
    $env:HUSH_FREE_GROQ_MODEL=$FreeGroqModel
    $actionArgs+=@('--dev-provider-group','groq','--automl-config',(Quote-Arg $AutoMLConfig))
  }else{$actionArgs+='--research-only'}
  $actionProcess=Start-Process -FilePath $python -ArgumentList $actionArgs -WorkingDirectory (Split-Path -Parent $actions) -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $bundlePath 'action-session.log') -RedirectStandardError (Join-Path $bundlePath 'action-session.err')
  # Only provision after both owned processes are actually listening. No speech/inference here.
  $ready=$false
  for($i=0;$i -lt 40;$i++){
    if($voiceProcess.HasExited -or $actionProcess.HasExited){throw 'A local Hush companion could not start. See sanitized local startup logs.'}
    $voiceLog=Get-Content -LiteralPath (Join-Path $bundlePath 'voice-session.log') -Raw -ErrorAction SilentlyContinue
    $actionLog=Get-Content -LiteralPath (Join-Path $bundlePath 'action-session.log') -Raw -ErrorAction SilentlyContinue
    if($voiceLog -match 'Managed voice connection ready' -and $actionLog -match 'Hush Action Engine READY'){$ready=$true;break}
    Start-Sleep -Milliseconds 250
  }
  if(-not $ready){throw 'Hush connection did not start within the setup deadline.'}
  $private=@{version=1;origin=$Origin;expiresAt=$expiry;speech=$speechPair;action=$actionPair}|ConvertTo-Json -Compress
  [IO.File]::WriteAllText($connection,$private,[Text.UTF8Encoding]::new($false))
  @{voicePid=$voiceProcess.Id;actionPid=$actionProcess.Id;expiresAt=$expiry;answerService=if($AutoMLConfig){'verified-free Groq (requires explicit message approval)'}else{'public research only'}} | ConvertTo-Json -Compress
} catch {
  # Stop only the two process objects started in this setup. No external processes touched.
  foreach($process in @($voiceProcess,$actionProcess)){if($process -and -not $process.HasExited){Stop-Process -Id $process.Id}}
  throw
}finally{
  $env:HUSH_MANAGED_PAIR=$previousPair
  $env:HUSH_FREE_GROQ_MODEL=$previousFree
}
