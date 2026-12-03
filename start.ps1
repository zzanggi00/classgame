param([int]$Port = 8080, [switch]$Lan)
$ErrorActionPreference = "Stop"
Add-Type -Path (Join-Path $PSScriptRoot "ArcadeServer.cs") -ReferencedAssemblies System.Web.Extensions,System.Core
[ArcadeServer]::Run($PSScriptRoot, $Port, $Lan.IsPresent)
