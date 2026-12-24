$env:PATH = [System.Environment]::GetEnvironmentVariable('PATH','Machine') + ';' + [System.Environment]::GetEnvironmentVariable('PATH','User')
Set-Location d:\fileconvterbymano-main
$output = & 'C:\Program Files\nodejs\npm.cmd' run build 2>&1
$output | Out-File -FilePath 'd:\fileconvterbymano-main\build_output.txt' -Encoding UTF8
Write-Output "EXIT:$LASTEXITCODE"
