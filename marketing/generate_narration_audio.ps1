# Generates the LuulScan Somali narration audio (so-SO-MuuseNeural) via Azure
# Speech's REST TTS endpoint, using the SSML in narration_azure_tts.ssml.
#
# Usage:
#   $env:AZURE_SPEECH_KEY = "<your key>"
#   $env:AZURE_SPEECH_REGION = "<your region, e.g. eastus>"
#   .\generate_narration_audio.ps1
#
# Get a free key at https://portal.azure.com -> create a "Speech" resource
# (free F0 tier: 500,000 characters/month, plenty for one narration).

$ErrorActionPreference = "Stop"

if (-not $env:AZURE_SPEECH_KEY -or -not $env:AZURE_SPEECH_REGION) {
    Write-Error "Set `$env:AZURE_SPEECH_KEY and `$env:AZURE_SPEECH_REGION first."
    exit 1
}

$ssmlPath = Join-Path $PSScriptRoot "narration_azure_tts.ssml"
$outPath = Join-Path $PSScriptRoot "narration_muuse.mp3"
$ssml = Get-Content -Raw -Encoding UTF8 $ssmlPath

$endpoint = "https://$($env:AZURE_SPEECH_REGION).tts.speech.microsoft.com/cognitiveservices/v1"

$headers = @{
    "Ocp-Apim-Subscription-Key" = $env:AZURE_SPEECH_KEY
    "Content-Type"              = "application/ssml+xml"
    "X-Microsoft-OutputFormat"  = "audio-16khz-128kbitrate-mono-mp3"
    "User-Agent"                = "LuulScanCommercial"
}

Write-Output "Calling Azure Speech ($($env:AZURE_SPEECH_REGION))..."
Invoke-WebRequest -Uri $endpoint -Method Post -Headers $headers -Body ([System.Text.Encoding]::UTF8.GetBytes($ssml)) -OutFile $outPath

$size = (Get-Item $outPath).Length
Write-Output "Done: $outPath ($size bytes)"
