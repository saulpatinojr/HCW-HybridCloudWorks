param([Parameter(Mandatory)][ValidateSet('Protect', 'Unprotect')][string]$Mode)
$ErrorActionPreference = 'Stop'
try {
    Add-Type -AssemblyName System.Security
    $utf8 = New-Object Text.UTF8Encoding $false
    $reader = New-Object IO.StreamReader ([Console]::OpenStandardInput()), $utf8
    $value = $reader.ReadToEnd()
    $scope = [System.Security.Cryptography.DataProtectionScope]::CurrentUser
    if ($Mode -eq 'Protect') {
        $result = [Convert]::ToBase64String([System.Security.Cryptography.ProtectedData]::Protect($utf8.GetBytes($value), $null, $scope))
    }
    else {
        $result = $utf8.GetString([System.Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromBase64String($value), $null, $scope))
    }
    $out = [Console]::OpenStandardOutput()
    $bytes = $utf8.GetBytes($result)
    $out.Write($bytes, 0, $bytes.Length)
    $out.Flush()
}
catch { exit 3 }
