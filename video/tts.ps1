param(
  [Parameter(Mandatory = $true)][string]$JsonPath,   # [{ "id": "s01", "text": "..." }, ...]
  [Parameter(Mandatory = $true)][string]$OutDir,
  [string]$Voice = 'Heera',
  [double]$Rate = 1.0
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
[void][Windows.Media.SpeechSynthesis.SpeechSynthesizer, Windows.Media.SpeechSynthesis, ContentType = WindowsRuntime]
[void][Windows.Storage.Streams.DataReader, Windows.Storage.Streams, ContentType = WindowsRuntime]
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Wait-WinRt($op, [Type]$type) {
  $t = $asTaskGeneric.MakeGenericMethod($type).Invoke($null, @($op))
  $t.Wait(-1) | Out-Null
  return $t.Result
}
$synth = New-Object Windows.Media.SpeechSynthesis.SpeechSynthesizer
$v = [Windows.Media.SpeechSynthesis.SpeechSynthesizer]::AllVoices | Where-Object { $_.DisplayName -like "*$Voice*" } | Select-Object -First 1
if ($v) { $synth.Voice = $v }
try { $synth.Options.SpeakingRate = $Rate } catch { }
$items = Get-Content -Raw -Encoding UTF8 $JsonPath | ConvertFrom-Json
New-Item -ItemType Directory -Force $OutDir | Out-Null
foreach ($it in $items) {
  $stream = Wait-WinRt ($synth.SynthesizeTextToStreamAsync($it.text)) ([Windows.Media.SpeechSynthesis.SpeechSynthesisStream])
  $size = [uint32]$stream.Size
  $reader = New-Object Windows.Storage.Streams.DataReader($stream.GetInputStreamAt(0))
  [void](Wait-WinRt ($reader.LoadAsync($size)) ([uint32]))
  $bytes = New-Object byte[] $size
  $reader.ReadBytes($bytes)
  [IO.File]::WriteAllBytes((Join-Path $OutDir ($it.id + '.wav')), $bytes)
  $reader.Dispose(); $stream.Dispose()
  Write-Output ("{0} {1} bytes" -f $it.id, $size)
}
Write-Output ("voice: " + $synth.Voice.DisplayName)
